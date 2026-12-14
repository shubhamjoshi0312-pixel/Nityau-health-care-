import {
  ConsentPurpose,
  ConsultationEncounterMode,
  ConsultationEncounterStatus,
  PartnerCategory,
  PartnerVerificationStatus,
  Prisma,
} from '@prisma/client';
import jwt from 'jsonwebtoken';
import { isPrismaSerializationError, isPrismaUniqueConstraintError, prisma } from '../../database/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import { UserRole } from '../../common/types/roles.enum.js';
import { env } from '../../config/env.js';
import { getVideoCallTerminalStatus, shouldRetainVideoCallLockForRevocation } from './video-call-lifecycle.js';

const VIDEO_TOKEN_TTL = '10m';

function getLiveKitConfiguration() {
  const serverUrl = env.LIVEKIT_URL;
  const apiKey = env.LIVEKIT_API_KEY;
  const apiSecret = env.LIVEKIT_API_SECRET;
  let parsed: URL | null = null;
  try {
    parsed = new URL(serverUrl);
  } catch {
    parsed = null;
  }
  if (!parsed || parsed.protocol !== 'wss:' || !parsed.hostname || !apiKey || !apiSecret) {
    throw AppError.serviceUnavailable(
      'Secure video consultation is not configured. Please contact AYUVDWAR support.'
    );
  }
  return { serverUrl, apiKey, apiSecret };
}

class VideoConsultationsService {
  async listPatientInvitations(patientUserId: string, role: UserRole) {
    if (role !== UserRole.PATIENT) {
      throw AppError.forbidden('Only the patient can view their video consultation invitations.');
    }
    const patient = await prisma.patient.findUnique({ where: { userId: patientUserId } });
    if (!patient) throw AppError.notFound('Patient profile not found.');
    const encounters = await prisma.consultationEncounter.findMany({
      where: {
        patientId: patient.id,
        mode: ConsultationEncounterMode.VIDEO,
        status: ConsultationEncounterStatus.IN_PROGRESS,
        videoCallStatus: { in: ['REQUESTED', 'ACCEPTED'] },
      },
      include: {
        consent: true,
        doctor: { include: { partnerProfile: true } },
        videoCallLock: true,
      } satisfies Prisma.ConsultationEncounterInclude,
      orderBy: { startedAt: 'desc' },
      take: 10,
    });

    const invitations = encounters.map((encounter) => {
      const consent = encounter.consent;
      const doctor = encounter.doctor;
      const doctorProfile = doctor.partnerProfile;
      if (
        !consent ||
        !consent.isGranted ||
        !consent.grantedAt ||
        consent.revokedAt ||
        consent.id !== encounter.consentId ||
        !encounter.consentGrantedAtSnapshot ||
        consent.grantedAt.getTime() !== encounter.consentGrantedAtSnapshot.getTime() ||
        !doctor?.isActive ||
        !doctorProfile ||
        doctorProfile.partnerCategory !== PartnerCategory.DOCTOR ||
        doctorProfile.verificationStatus !== PartnerVerificationStatus.VERIFIED_APPROVED
      ) return null;

      return {
        encounterId: encounter.id,
        doctorDisplayName: doctor.fullName || 'AYUVDWAR Doctor',
        startedAt: encounter.startedAt,
        callStatus: encounter.videoCallStatus === 'ACCEPTED' && encounter.videoCallLock
          ? 'IN_CALL' as const
          : 'WAITING_FOR_DOCTOR' as const,
      };
    });
    return { items: invitations.filter((item): item is NonNullable<typeof item> => item !== null) };
  }

  async listDoctorInvitations(doctorUserId: string, role: UserRole) {
    if (role !== UserRole.DOCTOR) {
      throw AppError.forbidden('Only the assigned doctor can view incoming video consultations.');
    }
    const [doctor, doctorProfile] = await Promise.all([
      prisma.user.findUnique({ where: { id: doctorUserId } }),
      prisma.partnerProfile.findUnique({ where: { userId: doctorUserId } }),
    ]);
    if (
      !doctor?.isActive ||
      !doctorProfile ||
      doctorProfile.partnerCategory !== PartnerCategory.DOCTOR ||
      doctorProfile.verificationStatus !== PartnerVerificationStatus.VERIFIED_APPROVED
    ) {
      throw AppError.forbidden('An active, verified doctor account is required to view video consultations.');
    }

    const encounters = await prisma.consultationEncounter.findMany({
      where: {
        doctorUserId,
        mode: ConsultationEncounterMode.VIDEO,
        status: ConsultationEncounterStatus.IN_PROGRESS,
        videoCallStatus: { in: ['REQUESTED', 'ACCEPTED'] },
      },
      include: {
        patient: true,
        consent: true,
        videoCallLock: true,
      } satisfies Prisma.ConsultationEncounterInclude,
      orderBy: { startedAt: 'asc' },
      take: 20,
    });

    const invitations = encounters.map((encounter) => {
      const patient = encounter.patient;
      const consent = encounter.consent;
      if (
        !patient ||
        !consent ||
        !consent.isGranted ||
        !consent.grantedAt ||
        consent.revokedAt ||
        consent.id !== encounter.consentId ||
        !encounter.consentGrantedAtSnapshot ||
        consent.grantedAt.getTime() !== encounter.consentGrantedAtSnapshot.getTime()
      ) return null;

      return {
        encounterId: encounter.id,
        patientDisplayName: patient.fullName,
        requestedAt: encounter.startedAt,
        callStatus: encounter.videoCallStatus === 'ACCEPTED' && encounter.videoCallLock
          ? 'IN_CALL' as const
          : 'WAITING_FOR_DOCTOR' as const,
      };
    });
    return { items: invitations.filter((item): item is NonNullable<typeof item> => item !== null) };
  }

  async acceptVideoCall(doctorUserId: string, role: UserRole, encounterId: string) {
    if (role !== UserRole.DOCTOR) {
      throw AppError.forbidden('Only the assigned doctor can accept a video consultation.');
    }
    const encounter = await prisma.consultationEncounter.findUnique({ where: { id: encounterId } });
    if (
      !encounter ||
      encounter.doctorUserId !== doctorUserId ||
      encounter.mode !== ConsultationEncounterMode.VIDEO ||
      encounter.status !== ConsultationEncounterStatus.IN_PROGRESS ||
      !['REQUESTED', 'ACCEPTED'].includes(encounter.videoCallStatus)
    ) {
      throw AppError.conflict('This video consultation is not available for acceptance.');
    }
    const [doctor, profile, patient] = await Promise.all([
      prisma.user.findUnique({ where: { id: doctorUserId } }),
      prisma.partnerProfile.findUnique({ where: { userId: doctorUserId } }),
      prisma.patient.findUnique({ where: { id: encounter.patientId } }),
    ]);
    if (
      !doctor?.isActive ||
      !profile ||
      profile.partnerCategory !== PartnerCategory.DOCTOR ||
      profile.verificationStatus !== PartnerVerificationStatus.VERIFIED_APPROVED ||
      !patient
    ) {
      throw AppError.forbidden('An active, verified doctor and valid patient are required.');
    }
    const consent = await prisma.patientConsent.findUnique({
      where: {
        patientUserId_purpose: {
          patientUserId: patient.userId,
          purpose: ConsentPurpose.CLINICAL_CONSULTATION,
        },
      },
    });
    if (
      !consent ||
      !consent.isGranted ||
      !consent.grantedAt ||
      consent.revokedAt ||
      consent.id !== encounter.consentId ||
      !encounter.consentGrantedAtSnapshot ||
      consent.grantedAt.getTime() !== encounter.consentGrantedAtSnapshot.getTime()
    ) {
      throw AppError.forbidden('Active patient clinical consultation consent is required.');
    }

    try {
      return await prisma.$transaction(async (tx) => {
        // Re-read the encounter inside the serializable transaction. The earlier
        // read only validates the request; it must not authorize accepting a call
        // that the patient cancelled (or the doctor rejected) in the meantime.
        const currentEncounter = await tx.consultationEncounter.findUnique({
          where: { id: encounterId },
        });
        if (
          !currentEncounter ||
          currentEncounter.doctorUserId !== doctorUserId ||
          currentEncounter.mode !== ConsultationEncounterMode.VIDEO ||
          currentEncounter.status !== ConsultationEncounterStatus.IN_PROGRESS ||
          !['REQUESTED', 'ACCEPTED'].includes(currentEncounter.videoCallStatus)
        ) {
          throw AppError.conflict('This video consultation is no longer available for acceptance.');
        }

        const currentConsent = await tx.patientConsent.findUnique({
          where: {
            patientUserId_purpose: {
              patientUserId: patient.userId,
              purpose: ConsentPurpose.CLINICAL_CONSULTATION,
            },
          },
        });
        if (
          !currentConsent ||
          !currentConsent.isGranted ||
          !currentConsent.grantedAt ||
          currentConsent.revokedAt ||
          currentConsent.id !== currentEncounter.consentId ||
          !currentEncounter.consentGrantedAtSnapshot ||
          currentConsent.grantedAt.getTime() !== currentEncounter.consentGrantedAtSnapshot.getTime()
        ) {
          throw AppError.forbidden('Active patient clinical consultation consent is required.');
        }

        const existingForEncounter = await tx.videoConsultationCallLock.findUnique({
          where: { encounterId },
        });
        if (existingForEncounter) {
          if (
            existingForEncounter.doctorUserId === doctorUserId &&
            currentEncounter.videoCallStatus === 'ACCEPTED'
          ) {
            return { encounterId, callStatus: 'IN_CALL' as const, acceptedAt: existingForEncounter.acceptedAt };
          }
          throw AppError.conflict('This consultation has already been accepted.');
        }
        if (currentEncounter.videoCallStatus !== 'REQUESTED') {
          throw AppError.conflict('This video consultation is not waiting for acceptance.');
        }

        const lock = await tx.videoConsultationCallLock.create({
          data: { doctorUserId, encounterId },
        });
        const accepted = await tx.consultationEncounter.updateMany({
          where: {
            id: encounterId,
            doctorUserId,
            mode: ConsultationEncounterMode.VIDEO,
            status: ConsultationEncounterStatus.IN_PROGRESS,
            videoCallStatus: 'REQUESTED',
          },
          data: { videoCallStatus: 'ACCEPTED' },
        });
        if (accepted.count !== 1) {
          throw AppError.conflict('This video consultation changed before it could be accepted.');
        }
        return { encounterId, callStatus: 'IN_CALL' as const, acceptedAt: lock.acceptedAt };
      }, { isolationLevel: 'Serializable' });
    } catch (error) {
      if (isPrismaSerializationError(error)) {
        const [latestEncounter, activeLock] = await Promise.all([
          prisma.consultationEncounter.findUnique({ where: { id: encounterId } }),
          prisma.videoConsultationCallLock.findUnique({ where: { doctorUserId } }),
        ]);
        if (
          latestEncounter?.doctorUserId === doctorUserId &&
          latestEncounter.status === ConsultationEncounterStatus.IN_PROGRESS &&
          latestEncounter.videoCallStatus === 'ACCEPTED' &&
          activeLock?.encounterId === encounterId
        ) {
          return { encounterId, callStatus: 'IN_CALL' as const, acceptedAt: activeLock.acceptedAt };
        }
        if (
          !latestEncounter ||
          latestEncounter.status !== ConsultationEncounterStatus.IN_PROGRESS ||
          !['REQUESTED', 'ACCEPTED'].includes(latestEncounter.videoCallStatus)
        ) {
          throw AppError.conflict('This video consultation is no longer available for acceptance.');
        }
        if (activeLock && activeLock.encounterId !== encounterId) {
          throw AppError.conflict('You are already in another video consultation. Finish it before accepting another patient.');
        }
        throw AppError.conflict('The video consultation changed at the same time. Refresh the invitation list and try again.');
      }
      if (isPrismaUniqueConstraintError(error)) {
        const activeLock = await prisma.videoConsultationCallLock.findUnique({
          where: { doctorUserId },
        });
        if (activeLock?.encounterId === encounterId) {
          return { encounterId, callStatus: 'IN_CALL' as const, acceptedAt: activeLock.acceptedAt };
        }
        throw AppError.conflict('You are already in another video consultation. Finish it before accepting another patient.');
      }
      throw error;
    }
  }

  async endVideoCall(userId: string, role: UserRole, encounterId: string) {
    if (role !== UserRole.DOCTOR && role !== UserRole.PATIENT) {
      throw AppError.forbidden('Only the assigned doctor or patient can end this video consultation.');
    }
    const encounter = await prisma.consultationEncounter.findUnique({ where: { id: encounterId } });
    if (!encounter) throw AppError.notFound('Video consultation not found.');
    const patient = await prisma.patient.findUnique({ where: { id: encounter.patientId } });
    if (
      (role === UserRole.DOCTOR && encounter.doctorUserId !== userId) ||
      (role === UserRole.PATIENT && patient?.userId !== userId)
    ) {
      throw AppError.forbidden('You are not a participant in this video consultation.');
    }
    if (encounter.mode !== ConsultationEncounterMode.VIDEO) {
      throw AppError.conflict('This is not a video consultation.');
    }
    if (['ENDED', 'CANCELLED', 'REJECTED'].includes(encounter.videoCallStatus)) {
      return { encounterId, callStatus: encounter.videoCallStatus };
    }
    // Ending a pending invitation has a different meaning from hanging up an
    // accepted call. Keep both separate from the clinical encounter status.
    const terminalStatus = getVideoCallTerminalStatus(encounter.videoCallStatus, role === UserRole.PATIENT ? 'PATIENT' : 'DOCTOR');
    let result: string;
    try {
      result = await prisma.$transaction(async (tx) => {
        const updated = await tx.consultationEncounter.updateMany({
          where: {
            id: encounterId,
            videoCallStatus: encounter.videoCallStatus,
            status: ConsultationEncounterStatus.IN_PROGRESS,
          },
          data: { videoCallStatus: terminalStatus },
        });
        if (updated.count === 0) {
          const latest = await tx.consultationEncounter.findUnique({ where: { id: encounterId } });
          return latest?.videoCallStatus ?? terminalStatus;
        }
        if (!shouldRetainVideoCallLockForRevocation(encounter.videoCallStatus)) {
          await tx.videoConsultationCallLock.deleteMany({ where: { encounterId } });
        }
        return terminalStatus;
      }, { isolationLevel: 'Serializable' });
    } catch (error) {
      // Accept and end must serialize against each other. If another request won,
      // report its persisted state rather than claiming this request ended the call.
      if (isPrismaSerializationError(error)) {
        const latest = await prisma.consultationEncounter.findUnique({ where: { id: encounterId } });
        if (latest && ['ENDED', 'CANCELLED', 'REJECTED'].includes(latest.videoCallStatus)) {
          return { encounterId, callStatus: latest.videoCallStatus };
        }
        throw AppError.conflict('The video consultation changed at the same time. Please refresh and try again.');
      }
      throw error;
    }
    return { encounterId, callStatus: result };
  }

  async createParticipantToken(userId: string, role: UserRole, encounterId: string) {
    if (role !== UserRole.DOCTOR && role !== UserRole.PATIENT) {
      throw AppError.forbidden('Only the assigned doctor and patient can join a video consultation.');
    }

    // Serialize token issuance against endVideoCall: both operations must write
    // the encounter row. If ending wins first, the conditional update affects
    // zero rows. If token issuance wins, ending waits until this transaction
    // commits and the revocation worker then removes any token just issued.
    try {
      return await prisma.$transaction(async (tx) => {
      const encounter = await tx.consultationEncounter.findUnique({
        where: { id: encounterId },
      });
      if (!encounter) throw AppError.notFound('Video consultation not found.');
      const patient = await tx.patient.findUnique({ where: { id: encounter.patientId } });
      if (!patient) throw AppError.notFound('Video consultation patient profile not found.');
      if (
        encounter.mode !== ConsultationEncounterMode.VIDEO ||
        encounter.status !== ConsultationEncounterStatus.IN_PROGRESS ||
        encounter.videoCallStatus !== 'ACCEPTED'
      ) {
        throw AppError.conflict('This video consultation is not currently active.');
      }
      if (role === UserRole.DOCTOR && encounter.doctorUserId !== userId) {
        throw AppError.forbidden('This video consultation is assigned to another doctor.');
      }
      if (role === UserRole.PATIENT && patient.userId !== userId) {
        throw AppError.forbidden('This video consultation belongs to another patient.');
      }

      const guarded = await tx.consultationEncounter.updateMany({
        where: {
          id: encounter.id,
          doctorUserId: encounter.doctorUserId,
          mode: ConsultationEncounterMode.VIDEO,
          status: ConsultationEncounterStatus.IN_PROGRESS,
          videoCallStatus: 'ACCEPTED',
        },
        // Explicitly preserve the business timestamp while taking a row write
        // lock that conflicts with the end-call update.
        data: { updatedAt: encounter.updatedAt },
      });
      if (guarded.count !== 1) {
        throw AppError.conflict('This video consultation is no longer currently active.');
      }

      const currentEncounter = await tx.consultationEncounter.findUnique({
        where: { id: encounterId },
      });
      if (
        !currentEncounter ||
        currentEncounter.status !== ConsultationEncounterStatus.IN_PROGRESS ||
        currentEncounter.videoCallStatus !== 'ACCEPTED'
      ) {
        throw AppError.conflict('This video consultation is not currently active.');
      }

      const [user, doctor, consent, doctorProfile, acceptedCall] = await Promise.all([
        tx.user.findUnique({ where: { id: userId } }),
        tx.user.findUnique({ where: { id: currentEncounter.doctorUserId } }),
        tx.patientConsent.findUnique({
          where: {
            patientUserId_purpose: {
              patientUserId: patient.userId,
              purpose: ConsentPurpose.CLINICAL_CONSULTATION,
            },
          },
        }),
        tx.partnerProfile.findUnique({ where: { userId: currentEncounter.doctorUserId } }),
        tx.videoConsultationCallLock.findUnique({ where: { encounterId: currentEncounter.id } }),
      ]);
      if (!user?.isActive || !doctor?.isActive) {
        throw AppError.forbidden('The patient or assigned doctor account is not active.');
      }
      if (
        !doctorProfile ||
        doctorProfile.partnerCategory !== PartnerCategory.DOCTOR ||
        doctorProfile.verificationStatus !== PartnerVerificationStatus.VERIFIED_APPROVED
      ) {
        throw AppError.forbidden('The assigned doctor must remain actively verified to join this consultation.');
      }
      if (
        !consent ||
        !consent.isGranted ||
        !consent.grantedAt ||
        consent.revokedAt ||
        consent.id !== currentEncounter.consentId ||
        !currentEncounter.consentGrantedAtSnapshot ||
        consent.grantedAt.getTime() !== currentEncounter.consentGrantedAtSnapshot.getTime()
      ) {
        throw AppError.forbidden('Active patient clinical consultation consent is required to join.');
      }
      if (!acceptedCall || acceptedCall.doctorUserId !== currentEncounter.doctorUserId) {
        throw AppError.conflict('The doctor has not accepted this video consultation yet.');
      }

      const { serverUrl, apiKey, apiSecret } = getLiveKitConfiguration();
      const roomName = `ayu-enc-${currentEncounter.id}`;
      const token = jwt.sign(
        {
          video: {
            roomJoin: true,
            room: roomName,
            canPublish: true,
            canSubscribe: true,
            canPublishData: false,
          },
        },
        apiSecret,
        {
          algorithm: 'HS256',
          issuer: apiKey,
          subject: userId,
          expiresIn: VIDEO_TOKEN_TTL,
        }
      );
      return {
        serverUrl,
        token,
        roomName,
        expiresInSeconds: 600,
        encounterId: currentEncounter.id,
      };
      }, { isolationLevel: 'Serializable' });
    } catch (error) {
      if (isPrismaSerializationError(error)) {
        throw AppError.conflict('The video consultation ended or changed while joining. Refresh the call and try again.');
      }
      throw error;
    }
  }
}

export const videoConsultationsService = new VideoConsultationsService();
