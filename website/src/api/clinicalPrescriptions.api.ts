import { apiRequest } from './client';

export interface PrescriptionContent {
  investigations: Array<{ name: string; code?: string; instructions?: string }>;
  medicines: Array<{
    name: string; strength: string; dosageForm: string; dose: string;
    route: string; frequency: string; duration: string; instructions?: string;
  }>;
  injectables: Array<{
    name: string; strength: string; dose: string; route: string;
    frequency: string; duration: string;
    administrationBy: 'QUALIFIED_HEALTHCARE_PROFESSIONAL';
    setting?: string; instructions?: string;
  }>;
  followUp: {
    required: boolean; reason?: string; facilityName?: string;
    facilityAddress?: string; appointmentAt?: string;
  };
  advice: string;
}

export interface PrescriptionVersion {
  id: string;
  version: number;
  status: 'DRAFT' | 'ISSUED' | 'SUPERSEDED';
  content: PrescriptionContent;
  createdAt: string;
  confirmedAt: string | null;
  amendmentReason: string | null;
}

export interface DoctorPrescription {
  id: string;
  encounterId: string;
  patientDisplayName: string;
  patientCode: string | null;
  status: 'DRAFT' | 'ISSUED' | 'VOIDED';
  currentVersion: number;
  hasIssuedHistory: boolean;
  updatedAt: string;
  version: PrescriptionVersion | null;
}

export interface PatientPrescription {
  id: string;
  encounterId: string;
  status: 'ISSUED' | 'SUPERSEDED';
  isLatestIssuedVersion: boolean;
  version: PrescriptionVersion;
}

export interface PrescriptionNotification {
  id: string;
  type: string;
  title: string;
  message: string;
  prescriptionId: string;
  version: number;
  readAt: string | null;
  createdAt: string;
}

export interface ConsultationPatientMatch {
  patientId: string;
  patientCode: string;
  displayName: string;
  consentActive: true;
}

export interface ConsultationEncounter {
  id: string;
  patientId: string;
  doctorUserId: string;
  mode: 'AUDIO' | 'VIDEO' | 'IN_CLINIC';
  status: 'IN_PROGRESS' | 'COMPLETED';
  startedAt: string;
  patientCode?: string | null;
  patientDisplayName?: string;
}


export interface VideoConsultationInvitation {
  encounterId: string;
  startedAt?: string;
  requestedAt?: string;
  doctorDisplayName?: string;
  patientDisplayName?: string;
  callStatus: 'WAITING_FOR_DOCTOR' | 'IN_CALL';
}

export interface VideoConsultationToken {
  serverUrl: string;
  token: string;
  roomName: string;
  expiresInSeconds: number;
  encounterId: string;
}

export const clinicalPrescriptionsApi = {
  listPatientVideoInvitations(): Promise<{ items: VideoConsultationInvitation[] }> {
    return apiRequest('/patient/video-consultations/invitations', { method: 'GET' });
  },
  listDoctorVideoInvitations(): Promise<{ items: VideoConsultationInvitation[] }> {
    return apiRequest('/doctor/video-consultations/invitations', { method: 'GET' });
  },
  acceptVideoCall(encounterId: string) {
    return apiRequest<{ encounterId: string; callStatus: 'IN_CALL'; acceptedAt: string }>(
      `/doctor/consultations/${encodeURIComponent(encounterId)}/video-call/accept`,
      { method: 'POST' }
    );
  },
  getVideoCallToken(encounterId: string): Promise<VideoConsultationToken> {
    const rolePath = '/doctor/consultations/';
    return apiRequest(`${rolePath}${encodeURIComponent(encounterId)}/video-token`, { method: 'POST' });
  },
  getPatientVideoCallToken(encounterId: string): Promise<VideoConsultationToken> {
    return apiRequest(`/patient/video-consultations/${encodeURIComponent(encounterId)}/video-token`, { method: 'POST' });
  },
  endDoctorVideoCall(encounterId: string) {
    return apiRequest<{ encounterId: string; callStatus: string }>(
      `/doctor/consultations/${encodeURIComponent(encounterId)}/video-call/end`,
      { method: 'POST' }
    );
  },
  endPatientVideoCall(encounterId: string) {
    return apiRequest<{ encounterId: string; callStatus: string }>(
      `/patient/video-consultations/${encodeURIComponent(encounterId)}/video-call/end`,
      { method: 'POST' }
    );
  },
  lookupPatient(patientCode: string): Promise<ConsultationPatientMatch> {
    return apiRequest(`/doctor/patients/${encodeURIComponent(patientCode)}/consultation-access`, { method: 'GET' });
  },
  listActiveEncounters(): Promise<{ items: Array<ConsultationEncounter & { patientCode: string | null; patientDisplayName: string }>; totalCount: number }> {
    return apiRequest('/doctor/consultations/active', { method: 'GET' });
  },
  startEncounter(patientId: string, mode: ConsultationEncounter['mode']): Promise<ConsultationEncounter> {
    return apiRequest('/doctor/consultations', { method: 'POST', body: { patientId, mode } });
  },
  completeEncounter(encounterId: string): Promise<{ id: string; status: 'COMPLETED'; endedAt: string; canCreatePrescriptionDraft: true }> {
    return apiRequest(`/doctor/consultations/${encodeURIComponent(encounterId)}/complete`, { method: 'POST' });
  },
  createDraft(encounterId: string, content: PrescriptionContent): Promise<{ id: string; encounterId: string; status: 'DRAFT'; currentVersion: number; version: PrescriptionVersion; patientNotificationSent: false }> {
    return apiRequest('/doctor/prescriptions/drafts', { method: 'POST', body: { encounterId, content } });
  },
  listDoctor(): Promise<{ items: DoctorPrescription[]; totalCount: number }> {
    return apiRequest('/doctor/prescriptions', { method: 'GET' });
  },
  updateDraft(prescriptionId: string, content: PrescriptionContent, amendmentReason?: string) {
    return apiRequest<DoctorPrescription>(
      `/doctor/prescriptions/${encodeURIComponent(prescriptionId)}`,
      { method: 'PATCH', body: { content, ...(amendmentReason ? { amendmentReason } : {}) } }
    );
  },
  confirm(prescriptionId: string) {
    return apiRequest<{ id: string; status: string; currentVersion: number; patientNotificationCreated: boolean }>(
      `/doctor/prescriptions/${encodeURIComponent(prescriptionId)}/confirm`,
      { method: 'POST' }
    );
  },
  listPatient(): Promise<{ items: PatientPrescription[] }> {
    return apiRequest('/patient/prescriptions', { method: 'GET' });
  },
  listNotifications(): Promise<{ items: PrescriptionNotification[]; unreadCount: number }> {
    return apiRequest('/patient/prescriptions/notifications', { method: 'GET' });
  },
  markNotificationRead(notificationId: string) {
    return apiRequest(
      `/patient/prescriptions/notifications/${encodeURIComponent(notificationId)}/read`,
      { method: 'POST' }
    );
  },
};
