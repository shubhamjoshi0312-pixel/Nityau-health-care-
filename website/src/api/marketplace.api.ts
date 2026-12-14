import { apiRequest, generateIdempotencyKey } from './client';
import type {
  MarketplaceBookingRecord,
  PartnerCategory,
  PublicCatalogItem,
  ServiceDeliveryMode,
} from './types';

function toBackendDeliveryMode(mode?: ServiceDeliveryMode): string | undefined {
  if (!mode) return undefined;
  if (mode === 'CLINIC_VISIT') return 'CLINIC_OR_FACILITY';
  if (mode === 'SAMPLE_COLLECTION') return 'SAMPLE_PICKUP';
  return mode;
}

function fromBackendDeliveryMode(mode: string): ServiceDeliveryMode {
  if (mode === 'CLINIC_OR_FACILITY') return 'CLINIC_VISIT';
  if (mode === 'SAMPLE_PICKUP') return 'SAMPLE_COLLECTION';
  return mode as ServiceDeliveryMode;
}

function normalizeCatalogItem(item: PublicCatalogItem): PublicCatalogItem {
  return {
    ...item,
    service: {
      ...item.service,
      deliveryMode: fromBackendDeliveryMode(String(item.service.deliveryMode)),
    },
  };
}

function normalizeBooking(record: MarketplaceBookingRecord): MarketplaceBookingRecord {
  return {
    ...record,
    deliveryMode: fromBackendDeliveryMode(String(record.deliveryMode)),
    ...(record.serviceSummary
      ? {
          serviceSummary: {
            ...record.serviceSummary,
            deliveryMode: fromBackendDeliveryMode(String(record.serviceSummary.deliveryMode)),
          },
        }
      : {}),
  };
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
    const items = await apiRequest<PublicCatalogItem[]>('/patient/marketplace/catalog', {
      method: 'GET',
      query: {
        category: filters?.category,
        city: filters?.city,
        pincode: filters?.pincode,
        deliveryMode: toBackendDeliveryMode(filters?.deliveryMode),
      },
    });
    return items.map(normalizeCatalogItem);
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
    const booking = await apiRequest<MarketplaceBookingRecord>('/patient/marketplace/bookings', {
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
    return normalizeBooking(booking);
  },

  async listPatientBookings(): Promise<MarketplaceBookingRecord[]> {
    const res = await apiRequest<{ items?: MarketplaceBookingRecord[] } | MarketplaceBookingRecord[]>(
      '/patient/marketplace/bookings',
      { method: 'GET' }
    );
    if (Array.isArray(res)) {
      return res.map(normalizeBooking);
    }
    return (res.items ?? []).map(normalizeBooking);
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
