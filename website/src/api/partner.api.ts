import { apiRequest } from './client';
import type {
  NursingProfileStatus,
  MarketplaceAvailabilitySlot,
  MarketplaceBookingRecord,
  MarketplacePartnerSummary,
  MarketplaceServiceListing,
  PartnerPayoutAccount,
  PartnerWorkspaceOverview,
  ServiceDeliveryMode,
} from './types';

export const partnerApi = {
  async getOwnNursingProfile(): Promise<NursingProfileStatus | null> {
    return apiRequest<NursingProfileStatus | null>('/admin/nursing-profile', { method: 'GET' });
  },

  async submitNursingProfile(input: {
    gender: 'MALE' | 'FEMALE' | 'OTHER' | 'NOT_SPECIFIED';
    qualification: 'ANM' | 'GNM' | 'BSC_NURSING' | 'OTHER';
    qualificationOther?: string;
    registrationAuthority: string;
    registrationNumber: string;
    registrationExpiryDate: string;
    governmentIdFile: { fileName: string; mimeType: 'application/pdf' | 'image/png' | 'image/jpeg'; fileContentBase64: string };
    policeVerificationFile: { fileName: string; mimeType: 'application/pdf' | 'image/png' | 'image/jpeg'; fileContentBase64: string };
  }): Promise<NursingProfileStatus> {
    return apiRequest<NursingProfileStatus>('/admin/nursing-profile', { method: 'POST', body: input });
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
    isActive?: boolean;
    priceChangeReason?: string;
  }): Promise<MarketplaceServiceListing> {
    return apiRequest<MarketplaceServiceListing>(`/partner/marketplace/services/${serviceId}`, {
      method: 'PATCH',
      body: input,
    });
  },

  async saveWeeklySchedule(input: { daysOfWeek: number[]; startTime: string; endTime: string; slotMinutes: 30; capacity: number; timezone: 'Asia/Kolkata' }): Promise<{ generatedSlots: number; horizonDays: number }> {
    return apiRequest('/partner/marketplace/weekly-schedule', { method: 'POST', body: input });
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

  async getLabMasterTests(filters?: {
    category?: string;
    itemType?: string;
    search?: string;
  }): Promise<{
    partnerProfileId: string | null;
    partnerVerificationStatus: string;
    categories: Array<{ code: string; nameEn: string; nameHi: string }>;
    totalMasterTestsCount: number;
    selectedByLabCount: number;
    items: Array<{
      testCode: string;
      standardName: string;
      englishName: string;
      hindiName: string;
      aliases: string[];
      category: string;
      itemType: string;
      sampleType: string;
      preparationInstructions: string;
      preparationInstructionsHindi: string;
      unit: string;
      referenceRangeSummary: string;
      clinicalDisclaimer: string;
      defaultTurnaroundHours: number;
      defaultDurationMinutes: number;
      suggestedBasePricePaise: number;
      suggestedHomeCollectionFeePaise: number;
      homeCollectionSupported: boolean;
      clinicalReviewStatus: 'PENDING_CLINICAL_REVIEW' | 'VERIFIED' | 'REJECTED';
      specimenGuide: {
        status: 'PENDING_CLINICAL_REVIEW' | 'VERIFIED';
        specimenType: string | null;
        vacutainerOrContainer: string | null;
        additive: string | null;
        requiredVolume: string | null;
        collectionMethod: string | null;
        patientPreparation: string | null;
        precautions: string | null;
        storageAndTransport: string | null;
        rejectionCriteria: string | null;
        contraindications: string | null;
        reviewedBy: string | null;
        reviewedAt: string | null;
      };
      labConfiguration: {
        serviceCatalogId: string;
        isSelectedByLab: boolean;
        isEnabled: boolean;
        basePricePaise: number;
        homeVisitFeePaise: number;
        homeCollectionAvailable: boolean;
        centerVisitAvailable: boolean;
        deliveryMode: string;
        durationMinutes: number;
        preparationInstructions: string;
        approvalStatus: string;
        rejectionReason: string | null;
        updatedAt: string;
      } | null;
    }>;
  }> {
    return apiRequest('/partner/marketplace/lab-master-tests', {
      method: 'GET',
      query: {
        category: filters?.category,
        itemType: filters?.itemType,
        search: filters?.search,
      },
    });
  },

  async selectLabMasterTest(input: {
    testCode: string;
    basePricePaise: number;
    homeCollectionAvailable: boolean;
    centerVisitAvailable: boolean;
    homeVisitFeePaise: number;
    turnaroundHours?: number;
    isEnabled?: boolean;
    submitForApproval?: boolean;
  }): Promise<Record<string, unknown>> {
    return apiRequest<Record<string, unknown>>('/partner/marketplace/lab-master-tests', {
      method: 'POST',
      body: input,
    });
  },

  async updateLabMasterTest(
    testCode: string,
    input: {
      basePricePaise?: number;
      homeCollectionAvailable?: boolean;
      centerVisitAvailable?: boolean;
      homeVisitFeePaise?: number;
      turnaroundHours?: number;
      isEnabled?: boolean;
      submitForApproval?: boolean;
      priceChangeReason?: string;
    }
  ): Promise<Record<string, unknown>> {
    return apiRequest<Record<string, unknown>>(
      `/partner/marketplace/lab-master-tests/${encodeURIComponent(testCode)}`,
      {
        method: 'PATCH',
        body: input,
      }
    );
  },
};

