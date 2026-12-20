import { apiRequest } from './client';
import type {
  ConsentPurpose,
  HomeCareBookingRecord,
  HomeCareServiceType,
  HomeCareShiftType,
  PatientConsentRecord,
  PatientProfile,
  PublicPrivacyDocumentsResponse,
} from './types';

export const patientApi = {
  async getPublicPrivacyDocuments(): Promise<PublicPrivacyDocumentsResponse> {
    return apiRequest<PublicPrivacyDocumentsResponse>('/privacy/documents', {
      method: 'GET',
    });
  },

  async getProfile(): Promise<PatientProfile> {
    return apiRequest<PatientProfile>('/patient/profile', {
      method: 'GET',
    });
  },

  async updateProfile(input: {
    firstName?: string;
    lastName?: string;
    dateOfBirth?: string;
    gender?: 'MALE' | 'FEMALE' | 'OTHER' | 'PREFER_NOT_TO_SAY';
    bloodGroup?: string;
    addressLine1?: string;
    city?: string;
    state?: string;
    pincode?: string;
  }): Promise<PatientProfile> {
    return apiRequest<PatientProfile>('/patient/profile', {
      method: 'PATCH',
      body: input,
    });
  },

  async listConsents(): Promise<PatientConsentRecord[]> {
    const res = await apiRequest<PatientConsentRecord[] | { consents?: PatientConsentRecord[] }>(
      '/patient/consents',
      { method: 'GET' }
    );
    if (Array.isArray(res)) {
      return res;
    }
    return res.consents ?? [];
  },

  async updateConsent(input: {
    purpose: ConsentPurpose;
    isGranted: boolean;
    consentVersion?: string;
  }): Promise<PatientConsentRecord> {
    return apiRequest<PatientConsentRecord>('/patient/consents', {
      method: 'PUT',
      body: {
        purpose: input.purpose,
        isGranted: input.isGranted,
        consentVersion: input.consentVersion || '1.0',
      },
    });
  },

  async createHomeCareBooking(input: {
    serviceType: HomeCareServiceType;
    shiftType: HomeCareShiftType;
    genderPreference?: 'ANY' | 'FEMALE' | 'MALE';
    familyMemberPresentAtNight?: boolean;
    serviceDate: string;
    address: string;
    landmark?: string;
    city: string;
    state: string;
    pincode: string;
    patientNotes?: string;
    careRequirements?: string;
  }): Promise<HomeCareBookingRecord> {
    return apiRequest<HomeCareBookingRecord>('/patient/home-care/bookings', {
      method: 'POST',
      body: input,
    });
  },

  async listHomeCareBookings(): Promise<HomeCareBookingRecord[]> {
    const res = await apiRequest<
      HomeCareBookingRecord[] | { bookings?: HomeCareBookingRecord[]; items?: HomeCareBookingRecord[] }
    >('/patient/home-care/bookings', {
      method: 'GET',
    });
    if (Array.isArray(res)) {
      return res;
    }
    return res.bookings ?? res.items ?? [];
  },

  async cancelHomeCareBooking(bookingId: string, reason: string): Promise<HomeCareBookingRecord> {
    return apiRequest<HomeCareBookingRecord>(`/patient/home-care/bookings/${bookingId}/cancel`, {
      method: 'POST',
      body: { reason },
    });
  },
};
