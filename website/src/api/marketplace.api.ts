import { apiRequest, generateIdempotencyKey } from './client';
import type {
  MarketplaceBookingRecord,
  PartnerCategory,
  PublicCatalogItem,
  ServiceDeliveryMode,
} from './types';

async function stablePaymentIdempotencyKey(
  bookingId: string,
  externalReferenceUtr: string
): Promise<string> {
  if (!window.crypto?.subtle) {
    throw new Error('Secure payment retry protection is unavailable in this browser.');
  }
  const material = new TextEncoder().encode(
    `${bookingId.trim()}:${externalReferenceUtr.trim().toUpperCase()}`
  );
  const digest = await window.crypto.subtle.digest('SHA-256', material);
  const hash = Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
  return `web-pay-${hash}`;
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
    fulfillmentMode?: 'HOME_SAMPLE_COLLECTION' | 'CENTER_VISIT';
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
        ...(input.fulfillmentMode ? { fulfillmentMode: input.fulfillmentMode } : {}),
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

  async submitManualUtrPayment(
    bookingId: string,
    input: {
      amountPaise: number;
      externalReferenceUtr: string;
      idempotencyKey?: string;
    }
  ): Promise<Record<string, unknown>> {
    const normalizedUtr = input.externalReferenceUtr.trim().toUpperCase();
    const idempotencyKey =
      input.idempotencyKey?.trim() ||
      (await stablePaymentIdempotencyKey(bookingId, normalizedUtr));
    return apiRequest<Record<string, unknown>>(
      `/patient/marketplace/bookings/${bookingId}/payments`,
      {
        method: 'POST',
        body: {
          idempotencyKey,
          amountPaise: input.amountPaise,
          channelType: 'MANUAL_UTR_VERIFIED',
          externalReferenceUtr: normalizedUtr,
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
