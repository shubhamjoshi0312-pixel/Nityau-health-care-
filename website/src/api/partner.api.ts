import { apiRequest } from './client';
import type {
  MarketplaceAvailabilitySlot,
  MarketplaceBookingRecord,
  LabSampleRecord,
  MarketplacePartnerSummary,
  MarketplaceServiceListing,
  PartnerPayoutAccount,
  PartnerWorkspaceOverview,
  ServiceDeliveryMode,
} from './types';

export const partnerApi = {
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
    upiId: string;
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
    sampleType?: string;
    turnaroundHours?: number;
  }): Promise<MarketplaceServiceListing> {
    return apiRequest<MarketplaceServiceListing>('/partner/marketplace/services', {
      method: 'POST',
      body: input,
    });
  },

  async updateServiceCatalogItem(serviceId: string, input: {
    title?: string;
    titleHindi?: string | null;
    description?: string;
    basePricePaise?: number;
    homeVisitFeePaise?: number;
    durationMinutes?: number;
    preparationInstructions?: string | null;
    sampleType?: string | null;
    turnaroundHours?: number | null;
    isActive?: boolean;
    priceChangeReason?: string;
  }): Promise<MarketplaceServiceListing> {
    return apiRequest<MarketplaceServiceListing>(`/partner/marketplace/services/${serviceId}`, {
      method: 'PATCH',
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

  async updateAvailabilitySlot(slotId: string, input: {
    isBlocked?: boolean;
    maxConcurrentCapacity?: number;
  }): Promise<MarketplaceAvailabilitySlot> {
    return apiRequest<MarketplaceAvailabilitySlot>(`/partner/marketplace/availability-slots/${slotId}`, {
      method: 'PATCH',
      body: input,
    });
  },

  async registerLabSample(bookingId: string, input: { barcode: string; sampleType: string }): Promise<LabSampleRecord> {
    return apiRequest<LabSampleRecord>(`/partner/marketplace/bookings/${encodeURIComponent(bookingId)}/lab-samples`, {
      method: 'POST',
      body: input,
    });
  },

  async updateLabSampleStatus(sampleId: string, input: {
    status: LabSampleRecord['status'];
    note?: string;
  }): Promise<LabSampleRecord> {
    return apiRequest<LabSampleRecord>(`/partner/marketplace/lab-samples/${encodeURIComponent(sampleId)}/status`, {
      method: 'PATCH',
      body: input,
    });
  },

  async createPayoutRequest(input: { idempotencyKey: string; payoutAccountId: string; settlementIds?: string[] }): Promise<Record<string, unknown>> {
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
