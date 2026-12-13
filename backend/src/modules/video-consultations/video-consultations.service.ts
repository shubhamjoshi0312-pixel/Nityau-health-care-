import {
  ConsentPurpose,
  ConsultationEncounterMode,
  ConsultationEncounterStatus,
  PartnerCategory,
  PartnerVerificationStatus,
} from '@prisma/client';
import jwt from 'jsonwebtoken';
import { prisma } from '../../database/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import { UserRole } from '../../common/types/roles.enum.js';
import { env } from '../../config/env.js';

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
      },
      orderBy: { startedAt: 'desc' },
      take: 10,
    });
    const invitations = await Promise.all(encounters.map(async (encounter) => {
      const consent = await prisma.patientConsent.findUnique({
        where: {
          patientUserId_purpose: {
            patientUserId,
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
      ) return null;
      const [doctor, doctorProfile] = await Promise.all([
        prisma.user.findUnique({ where: { id: encounter.doctorUserId } }),
        prisma.partnerProfile.findUnique({ where: { userId: encounter.doctorUserId } }),
      ]);
      if (
        !doctor?.isActive ||
        !doctorProfile ||
        doctorProfile.partnerCategory !== PartnerCategory.DOCTOR ||
        doctorProfile.verificationStatus !== PartnerVerificationStatus.VERIFIED_APPROVED
      ) return null;
      return {
        encounterId: encounter.id,
        doctorDisplayName: doctor.fullName || 'AYUVDWAR Doctor',
        startedAt: encounter.startedAt,
      };
    }));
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
      },
      orderBy: { startedAt: 'asc' },
      take: 20,
    });

    const invitations = await Promise.all(encounters.map(async (encounter) => {
      const [patient, consent] = await Promise.all([
        prisma.patient.findUnique({ where: { id: encounter.patientId } }),
        prisma.patientConsent.findUnique({
          where: {
            patientUserId_purpose: {
              patientUserId: (await prisma.patient.findUnique({ where: { id: encounter.patientId } }))?.userId ?? '',
              purpose: ConsentPurpose.CLINICAL_CONSULTATION,
            },
          },
        }),
      ]);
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
      };
    }));

    return { items: invitations.filter((item): item is NonNullable<typeof item> => item !== null) };
  }

  async createParticipantToken(userId: string, role: UserRole, encounterId: string) {
    if (role !== UserRole.DOCTOR && role !== UserRole.PATIENT) {
      throw AppError.forbidden('Only the assigned doctor and patient can join a video consultation.');
    }
    const encounter = await prisma.consultationEncounter.findUnique({
      where: { id: encounterId },
    });
    if (!encounter) throw AppError.notFound('Video consultation not found.');
    const patient = await prisma.patient.findUnique({ where: { id: encounter.patientId } });
    if (!patient) throw AppError.notFound('Video consultation patient profile not found.');
    if (
      encounter.mode !== ConsultationEncounterMode.VIDEO ||
      encounter.status !== ConsultationEncounterStatus.IN_PROGRESS
    ) {
      throw AppError.conflict('This video consultation is not currently active.');
    }
    if (role === UserRole.DOCTOR && encounter.doctorUserId !== userId) {
      throw AppError.forbidden('This video consultation is assigned to another doctor.');
    }
    if (role === UserRole.PATIENT && patient.userId !== userId) {
      throw AppError.forbidden('This video consultation belongs to another patient.');
    }

    const [user, doctor, consent, doctorProfile] = await Promise.all([
      prisma.user.findUnique({ where: { id: userId } }),
      prisma.user.findUnique({ where: { id: encounter.doctorUserId } }),
      prisma.patientConsent.findUnique({
        where: {
          patientUserId_purpose: {
            patientUserId: patient.userId,
            purpose: ConsentPurpose.CLINICAL_CONSULTATION,
          },
        },
      }),
      prisma.partnerProfile.findUnique({ where: { userId: encounter.doctorUserId } }),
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
      consent.id !== encounter.consentId ||
      !encounter.consentGrantedAtSnapshot ||
      consent.grantedAt.getTime() !== encounter.consentGrantedAtSnapshot.getTime()
    ) {
      throw AppError.forbidden('Active patient clinical consultation consent is required to join.');
    }
    const { serverUrl, apiKey, apiSecret } = getLiveKitConfiguration();
    const roomName = `ayu-enc-${encounter.id}`;
    // LiveKit access tokens are signed JWTs. The API secret stays on the backend;
    // the client receives only a short-lived, room-scoped participant token.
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
      encounterId: encounter.id,
    };
  }
}

export const videoConsultationsService = new VideoConsultationsService();
