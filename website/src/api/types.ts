export type UserRole =
  | 'PATIENT'
  | 'DOCTOR'
  | 'LAB'
  | 'STAFF_NURSE'
  | 'CRITICAL_CARE_NURSE'
  | 'ICU_NURSE'
  | 'GDA'
  | 'PHYSIOTHERAPIST'
  | 'PHLEBOTOMIST'
  | 'PHARMACY'
  | 'DELIVERY'
  | 'HOSPITAL'
  | 'SUPER_ADMIN'
  | 'OPERATIONS_ADMIN'
  | 'FINANCE_ADMIN'
  | 'CLINICAL_ADMIN'
  | 'SUPPORT_ADMIN';

export type PartnerCategory =
  | 'DOCTOR'
  | 'LABORATORY'
  | 'STAFF_NURSE'
  | 'CRITICAL_CARE_NURSE'
  | 'ICU_NURSE'
  | 'GDA_CAREGIVER'
  | 'PHYSIOTHERAPIST'
  | 'PHLEBOTOMIST'
  | 'PHARMACY'
  | 'DELIVERY_PARTNER'
  | 'HOSPITAL_PARTNER';

export type ServiceDeliveryMode =
  | 'HOME_VISIT'
  | 'CLINIC_OR_FACILITY'
  | 'TELECONSULTATION'
  | 'SAMPLE_PICKUP'
  | 'MEDICINE_DELIVERY';

export type ConsentPurpose =
  | 'CARE_RECORD_PROCESSING'
  | 'HOME_CARE_CLINICAL_DELIVERY'
  | 'MARKETPLACE_SERVICE_DELIVERY'
  | 'EMERGENCY_CONTACT_DISCLOSURE';

export interface NursingProfileStatus {
  userId: string;
  gender: string;
  qualification: string;
  qualificationOther?: string | null;
  registrationAuthority: string;
  registrationNumberMasked: string;
  registrationExpiryDate?: string | null;
  governmentIdStatus: string;
  policeVerificationStatus: string;
  verificationStatus: string;
  reviewedAt?: string | null;
  rejectionReason?: string | null;
  hasGovernmentIdDocument: boolean;
  hasPoliceVerificationDocument: boolean;
}

export interface AuthenticatedUser {
  id: string;
  mobile: string;
  fullName: string | null;
  role: UserRole;
  isActive?: boolean;
  lastLoginAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface AuthSessionResponse {
  user: AuthenticatedUser;
  accessToken: string;
  tokenType?: string;
  expiresIn: string;
}

export interface PatientProfile {
  id: string;
  patientId: string;
  userId: string;
  mobile?: string;
  fullName: string;
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
  dateOfBirth?: string | null;
  gender?: 'MALE' | 'FEMALE' | 'OTHER' | 'PREFER_NOT_TO_SAY' | 'NOT_SPECIFIED' | null;
  bloodGroup?: string | null;
  bloodGroupDisplay?: string | null;
  address?: {
    line1?: string | null;
    line2?: string | null;
    city?: string | null;
    state?: string | null;
    pincode?: string | null;
  };
  profileCompletionPercentage?: number;
}

export interface PatientConsentRecord {
  id?: string;
  patientUserId?: string;
  purpose: ConsentPurpose;
  isGranted: boolean;
  consentVersion: string;
  grantedAt?: string | null;
  revokedAt?: string | null;
  updatedAt?: string;
}

export interface MarketplacePartnerSummary {
  id: string;
  userId?: string;
  partnerCategory: PartnerCategory;
  displayName: string;
  legalBusinessName?: string | null;
  licenseNumberMasked?: string;
  registrationNumberMasked?: string;
  licenseAuthority: string;
  licenseExpiryDate: string;
  qualificationSummary: string;
  yearsOfExperience: number;
  serviceCity: string;
  servicePincode: string;
  serviceRadiusKm: number;
  clinicAddress?: string | null;
  verificationStatus:
    | 'DRAFT'
    | 'PENDING_ADMIN_REVIEW'
    | 'CHANGES_REQUESTED'
    | 'VERIFIED_APPROVED'
    | 'REJECTED'
    | 'SUSPENDED';
  isPubliclyListed: boolean;
  isAcceptingBookings: boolean;
  rejectionReason?: string | null;
}

export interface MarketplaceServiceListing {
  id: string;
  partnerProfileId: string;
  serviceCode: string;
  title?: string;
  titleHindi?: string | null;
  serviceNameEn?: string;
  serviceNameHi?: string | null;
  description: string;
  deliveryMode: ServiceDeliveryMode;
  homeCollectionAvailable?: boolean;
  centerVisitAvailable?: boolean;
  basePricePaise: number;
  homeVisitFeePaise: number;
  durationMinutes: number;
  preparationInstructions?: string | null;
  masterTestMetadata?: {
    testCode: string;
    standardName: string;
    englishName: string;
    hindiName: string;
    category: string;
    itemType: string;
    clinicalReviewStatus: 'PENDING_CLINICAL_REVIEW' | 'VERIFIED' | 'REJECTED';
    patientPreparation?: string | null;
    patientPrecautions?: string | null;
    patientInstructionNotice: string;
  };
  approvalStatus: 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'SUSPENDED';
  isActive: boolean;
}

export interface MarketplaceAvailabilitySlot {
  id: string;
  partnerProfileId: string;
  serviceCatalogId?: string | null;
  slotStartTime: string;
  slotEndTime: string;
  maxConcurrentCapacity: number;
  bookedCount: number;
  isBlocked: boolean;
}

export interface PublicCatalogItem {
  service: MarketplaceServiceListing;
  partner: MarketplacePartnerSummary;
  availableSlots: MarketplaceAvailabilitySlot[];
}

export interface MarketplaceBookingRecord {
  id: string;
  idempotencyKey: string;
  patientId: string;
  bookedByUserId: string;
  partnerProfileId: string;
  partnerCategorySnapshot: PartnerCategory;
  serviceCatalogId: string;
  availabilitySlotId: string;
  deliveryMode: ServiceDeliveryMode;
  startDateTime: string;
  endDateTime: string;
  quotedBasePricePaise: number;
  quotedHomeVisitFeePaise: number;
  grossTotalAmountPaise: number;
  platformCommissionPaise: number;
  partnerNetPayablePaise: number;
  bookingStatus: string;
  paymentStatus: string;
  refundStatus: string;
  settlementStatus: string;
  paymentExpiresAt?: string | null;
  patientCompletionOtp?: string | null;
  completionOtpForPatient?: string | null;
  completionOtpPlaintext?: string | null;
  patientAddress?: string | null;
  clinicalNotes?: string | null;
  teleconsultRoomCode?: string | null;
  teleconsultJoinUrl?: string | null;
  teleconsultProvider?: string | null;
  createdAt: string;
  partnerSummary?: {
    id: string;
    displayName: string;
    partnerCategory: PartnerCategory;
    verificationStatus: string;
    serviceCity: string;
    servicePincode: string;
  } | null;
  serviceSummary?: {
    id: string;
    serviceCode: string;
    serviceNameEn?: string;
    serviceNameHi?: string | null;
    title?: string;
    titleHindi?: string | null;
    deliveryMode: ServiceDeliveryMode;
    durationMinutes: number;
  } | null;
  latestPayment?: {
    id: string;
    amountPaise: number;
    channelType: string;
    externalReferenceUtr: string;
    verificationStatus: string;
    rejectionReason?: string | null;
    createdAt: string;
  } | null;
}

export type HomeCareServiceType =
  | 'GDA'
  | 'STAFF_NURSE'
  | 'CRITICAL_CARE_NURSE'
  | 'ICU_NURSE'
  | 'PHYSIOTHERAPY';

export type HomeCareShiftType = 'MORNING' | 'AFTERNOON' | 'NIGHT';
export type HomeCareGenderPreference = 'ANY' | 'FEMALE' | 'MALE';

export interface HomeCareBookingRecord {
  id: string;
  bookingReference: string;
  patientId: string;
  serviceType: HomeCareServiceType;
  serviceTypeLabel: string;
  shiftType: HomeCareShiftType;
  shiftTypeLabel: string;
  genderPreference: HomeCareGenderPreference;
  familyMemberPresentAtNight?: boolean | null;
  serviceDate: string;
  startDateTime: string;
  endDateTime: string;
  shiftDisplay: {
    startTime: string;
    endTime: string;
    durationHours: number;
  };
  address: {
    line: string;
    landmark?: string | null;
    city: string;
    state: string;
    pincode: string;
  };
  patientNotes?: string | null;
  careRequirements?: string | null;
  status: string;
  statusLabel: string;
  cancellationReason?: string | null;
  isCancellable: boolean;
  createdAt: string;
}

export interface PartnerPayoutAccount {
  id: string;
  partnerProfileId: string;
  // BANK_IMPS_NEFT is read-only legacy data; new payout registrations accept UPI_VPA only.
  payoutMethod: 'BANK_IMPS_NEFT' | 'UPI_VPA';
  beneficiaryName: string;
  maskedDestination: string;
  verificationStatus: 'PENDING_VERIFICATION' | 'VERIFIED' | 'REJECTED';
  isActive: boolean;
  createdAt: string;
}

export interface PartnerWorkspaceOverview {
  weeklySchedule?: { daysOfWeek: number[]; startTime: string; endTime: string; slotMinutes: 30; capacity: number; timezone: 'Asia/Kolkata' } | null;
  profile: MarketplacePartnerSummary | null;
  payoutAccounts: PartnerPayoutAccount[];
  services: MarketplaceServiceListing[];
  availabilitySlots: MarketplaceAvailabilitySlot[];
  bookings: MarketplaceBookingRecord[];
  settlements: Array<Record<string, unknown>>;
  payoutRequests: Array<Record<string, unknown>>;
  recoveries: Array<Record<string, unknown>>;
}

export interface LegalDocumentSection {
  sectionId: string;
  title: {
    en: string;
    hi: string;
  };
  body: {
    en: string;
    hi: string;
  };
}

export interface LegalDocumentDefinition {
  version: string;
  lastUpdatedDate: string;
  ownerConfirmationNotice?: {
    en: string;
    hi: string;
  };
  placeholdersRequiringOwnerConfirmation?: string[];
  sections: LegalDocumentSection[];
}

export interface PublicPrivacyDocumentsResponse {
  privacyPolicy?: LegalDocumentDefinition;
  termsAndConditions?: LegalDocumentDefinition;
  termsOfUse?: LegalDocumentDefinition;
}
