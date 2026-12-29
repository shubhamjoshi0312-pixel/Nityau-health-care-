import { apiRequest, generateIdempotencyKey } from './client';
import type {
  MarketplaceBookingRecord,
  PartnerCategory,
  PublicCatalogItem,
  ServiceDeliveryMode,
} from './types';

export interface CashfreeCheckoutOrder {
  orderId: string;
  paymentSessionId: string;
  amountPaise: number;
  currency: string;
  status: string;
  environment: 'test' | 'production';
  expiresAt: string;
}

export const marketplaceApi = {
  /**
   * Queries GET /api/v1/patient/marketplace/catalog.
   * Note: publicCatalogSearchQuerySchema uses Zod .strict() and accepts only:
   * category, partnerCategory, city, pincode, deliveryMode.
   */
  async listCatalog(filters?: {
    category?: PartnerCategory;
    city?: string;
    pincode?: string;
    deliveryMode?: ServiceDeliveryMode;
  }): Promise<PublicCatalogItem[]> {
    return apiRequest<PublicCatalogItem[]>('/patient/marketplace/catalog', {
      method: 'GET',
      query: {
        category: filters?.category,
        city: filters?.city,
        pincode: filters?.pincode,
        deliveryMode: filters?.deliveryMode,
      },
    });
  },

  async grantMarketplaceConsent(): Promise<Record<string, unknown>> {
    return apiRequest<Record<string, unknown>>('/patient/marketplace/consent', {
      method: 'POST',
      body: {
        isGranted: true,
        consentVersion: '1.0',
      },
    });
  },

  async createBooking(input: {
    partnerProfileId: string;
    serviceCatalogId: string;
    availabilitySlotId: string;
    patientAddress?: string;
    clinicalNotes?: string;
  }): Promise<MarketplaceBookingRecord> {
    return apiRequest<MarketplaceBookingRecord>('/patient/marketplace/bookings', {
      method: 'POST',
      body: {
        idempotencyKey: generateIdempotencyKey('web-bkg'),
        partnerProfileId: input.partnerProfileId,
        serviceCatalogId: input.serviceCatalogId,
        availabilitySlotId: input.availabilitySlotId,
        ...(input.patientAddress ? { patientAddress: input.patientAddress } : {}),
        ...(input.clinicalNotes ? { clinicalNotes: input.clinicalNotes } : {}),
      },
    });
  },

  async listPatientBookings(): Promise<MarketplaceBookingRecord[]> {
    const res = await apiRequest<{ items?: MarketplaceBookingRecord[] } | MarketplaceBookingRecord[]>(
      '/patient/marketplace/bookings',
      { method: 'GET' }
    );
    if (Array.isArray(res)) {
      return res;
    }
    return res.items ?? [];
  },

  async createCashfreeCheckoutOrder(bookingId: string): Promise<CashfreeCheckoutOrder> {
    return apiRequest<CashfreeCheckoutOrder>(
      `/patient/marketplace/bookings/${bookingId}/cashfree-checkout`,
      {
        method: 'POST',
        body: {
          idempotencyKey: generateIdempotencyKey('web-cf'),
        },
      }
    );
  },

  async submitManualUtrPayment(
    bookingId: string,
    input: {
      amountPaise: number;
      externalReferenceUtr: string;
    }
  ): Promise<Record<string, unknown>> {
    return apiRequest<Record<string, unknown>>(
      `/patient/marketplace/bookings/${bookingId}/payments`,
      {
        method: 'POST',
        body: {
          idempotencyKey: generateIdempotencyKey('web-pay'),
          amountPaise: input.amountPaise,
          channelType: 'MANUAL_UTR_VERIFIED',
          externalReferenceUtr: input.externalReferenceUtr.trim().toUpperCase(),
        },
      }
    );
  },

  async confirmServiceCompletion(
    bookingId: string,
    input: {
      otp?: string;
      confirmationChannel?: 'PATIENT_APP_DIRECT' | 'OTP_VERIFIED';
    }
  ): Promise<MarketplaceBookingRecord> {
    return apiRequest<MarketplaceBookingRecord>(
      `/patient/marketplace/bookings/${bookingId}/confirm-completion`,
      {
        method: 'POST',
        body: {
          confirmationChannel: input.confirmationChannel || 'PATIENT_APP_DIRECT',
          ...(input.otp ? { otp: input.otp.trim() } : {}),
        },
      }
    );
  },

  async cancelBooking(
    bookingId: string,
    cancellationReason: string
  ): Promise<MarketplaceBookingRecord> {
    return apiRequest<MarketplaceBookingRecord>(
      `/patient/marketplace/bookings/${bookingId}/cancel`,
      {
        method: 'POST',
        body: { cancellationReason },
      }
    );
  },
};
