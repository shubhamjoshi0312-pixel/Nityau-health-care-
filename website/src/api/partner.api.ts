import { apiRequest } from './client';
import type { PatientNotificationInbox } from './patientNotifications.api';
import type {
  MarketplaceAvailabilitySlot,
  MarketplaceBookingRecord,
  MarketplacePartnerSummary,
  MarketplaceServiceListing,
  PartnerPayoutAccount,
  PartnerWorkspaceOverview,
  ServiceDeliveryMode,
} from './types';


export interface PartnerCredentialRecord {
  id: string;
  credentialType: string;
  status: string;
  safeFileName: string;
  mimeType: string;
  fileSizeBytes: number;
  expiresAt?: string | null;
  reviewedAt?: string | null;
  rejectionReason?: string | null;
  supersededAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export const partnerApi = {
  async listNotifications(limit = 20): Promise<PatientNotificationInbox> {
    return apiRequest<PatientNotificationInbox>('/partner/marketplace/notifications', {
      method: 'GET',
      query: { limit: String(Math.min(50, Math.max(1, Math.trunc(limit)))) },
    });
  },

  async markNotificationRead(notificationId: string): Promise<{ updated: boolean }> {
    return apiRequest<{ updated: boolean }>(
      `/partner/marketplace/notifications/${encodeURIComponent(notificationId)}/read`,
      { method: 'PATCH' }
    );
  },

  async markAllNotificationsRead(): Promise<{ updatedCount: number }> {
    return apiRequest<{ updatedCount: number }>('/partner/marketplace/notifications/read-all', {
      method: 'POST',
      body: {},
    });
  },

  async listCredentials(): Promise<{ partnerProfileId: string; totalCount: number; items: PartnerCredentialRecord[] }> {
    return apiRequest('/partner/credentials', { method: 'GET' });
  },

  async uploadCredential(input: { credentialType: string; fileName: string; mimeType: 'application/pdf' | 'image/png' | 'image/jpeg'; fileContentBase64: string; expiresAt?: string }): Promise<PartnerCredentialRecord> {
    return apiRequest('/partner/credentials', { method: 'POST', body: input });
  },
  async getOwnProfile(): Promise<MarketplacePartnerSummary> {
    return apiRequest<MarketplacePartnerSummary>('/partner/marketplace/profile', {
      method: 'GET',
    });
  },

  async updateOwnProfile(input: { isAcceptingBookings?: boolean }): Promise<MarketplacePartnerSummary> {
    return apiRequest<MarketplacePartnerSummary>('/partner/marketplace/profile', {
      method: 'PATCH',
      body: input,
    });
  },

  async getWorkspace(): Promise<PartnerWorkspaceOverview> {
    return apiRequest<PartnerWorkspaceOverview>('/partner/marketplace/workspace', {
      method: 'GET',
    });
  },

  async registerProfile(input: {
    displayName: string;
    legalBusinessName?: string;
    registrationNumber: string;
    licenseAuthority: string;
    licenseExpiryDate: string;
    qualificationSummary: string;
    yearsOfExperience: number;
    serviceCity: string;
    servicePincode: string;
    serviceRadiusKm: number;
    clinicAddress?: string;
    submitForVerification?: boolean;
  }): Promise<MarketplacePartnerSummary> {
    return apiRequest<MarketplacePartnerSummary>('/partner/marketplace/profile', {
      method: 'POST',
      body: {
        ...input,
        submitForVerification: input.submitForVerification ?? true,
      },
    });
  },

  async createPayoutAccount(input: {
    payoutMethod: 'UPI_VPA';
    beneficiaryName: string;
    accountNumber?: string;
    ifscCode?: string;
    upiId?: string;
  }): Promise<PartnerPayoutAccount> {
    return apiRequest<PartnerPayoutAccount>('/partner/marketplace/payout-accounts', {
      method: 'POST',
      body: input,
    });
  },

  async createServiceCatalogItem(input: {
    serviceCode: string;
    title: string;
    titleHindi?: string;
    description: string;
    deliveryMode: ServiceDeliveryMode;
    basePricePaise: number;
    homeVisitFeePaise: number;
    durationMinutes: number;
    preparationInstructions?: string;
  }): Promise<MarketplaceServiceListing> {
    return apiRequest<MarketplaceServiceListing>('/partner/marketplace/services', {
      method: 'POST',
      body: input,
    });
  },

  async createAvailabilitySlot(input: {
    serviceCatalogId?: string;
    slotStartTime: string;
    slotEndTime: string;
    maxConcurrentCapacity: number;
  }): Promise<MarketplaceAvailabilitySlot> {
    return apiRequest<MarketplaceAvailabilitySlot>('/partner/marketplace/availability-slots', {
      method: 'POST',
      body: input,
    });
  },

  async updateAvailabilitySlot(
    slotId: string,
    input: { isBlocked?: boolean; maxConcurrentCapacity?: number }
  ): Promise<MarketplaceAvailabilitySlot> {
    return apiRequest<MarketplaceAvailabilitySlot>(`/partner/marketplace/availability-slots/${slotId}`, {
      method: 'PATCH',
      body: input,
    });
  },

  async createPayoutRequest(input: { idempotencyKey: string; payoutAccountId: string }): Promise<Record<string, unknown>> {
    return apiRequest<Record<string, unknown>>('/partner/marketplace/payout-requests', {
      method: 'POST',
      body: input,
    });
  },

  async respondToBooking(
    bookingId: string,
    input: {
      decision: 'ACCEPT' | 'REJECT';
      rejectionReason?: string;
    }
  ): Promise<MarketplaceBookingRecord> {
    return apiRequest<MarketplaceBookingRecord>(
      `/partner/marketplace/bookings/${bookingId}/respond`,
      {
        method: 'POST',
        body: {
          decision: input.decision,
          ...(input.rejectionReason ? { rejectionReason: input.rejectionReason } : {}),
        },
      }
    );
  },

  async startService(bookingId: string): Promise<MarketplaceBookingRecord> {
    return apiRequest<MarketplaceBookingRecord>(
      `/partner/marketplace/bookings/${bookingId}/start`,
      {
        method: 'POST',
      }
    );
  },

  async completeService(bookingId: string): Promise<MarketplaceBookingRecord> {
    return apiRequest<MarketplaceBookingRecord>(
      `/partner/marketplace/bookings/${bookingId}/complete`,
      {
        method: 'POST',
      }
    );
  },

  async confirmCompletionWithOtp(
    bookingId: string,
    otp: string
  ): Promise<MarketplaceBookingRecord> {
    return apiRequest<MarketplaceBookingRecord>(
      `/partner/marketplace/bookings/${bookingId}/confirm-otp`,
      {
        method: 'POST',
        body: {
          otp: otp.trim(),
          confirmationChannel: 'OTP_VERIFIED',
        },
      }
    );
  },
};
