import { z } from 'zod';
import { BloodGroup, ConsentPurpose, Gender } from '@prisma/client';
import { AppError } from '../../common/errors/app-error.js';
import { AllergyRecord, EmergencyContact } from './patient.types.js';

export interface UpdatePatientProfileInput {
  firstName?: string;
  middleName?: string | null;
  lastName?: string;
  dateOfBirth?: string;
  gender?: Gender;
  bloodGroup?: BloodGroup;
  addressLine1?: string;
  addressLine2?: string | null;
  city?: string;
  state?: string;
  pincode?: string;
  emergencyContacts?: EmergencyContact[];
  allergies?: AllergyRecord[];
  importantMedicalInfo?: {
    conditions: string[];
    surgeries: string[];
    implants: string[];
    alerts: string[];
  };
  preferredLanguage?: string;
}
export const UpdatePatientProfileInput = {};

export interface UpdatePatientConsentInput {
  purpose: ConsentPurpose;
  isGranted: boolean;
  consentVersion?: string;
}
export const UpdatePatientConsentInput = {};

const updatePatientConsentZodSchema = z
  .object({
    purpose: z.nativeEnum(ConsentPurpose),
    isGranted: z.boolean(),
    consentVersion: z.string().trim().min(1).max(20).optional(),
  })
  .strict();

export function validateUpdatePatientConsentInput(raw: unknown): UpdatePatientConsentInput {
  const parsed = updatePatientConsentZodSchema.safeParse(raw);
  if (!parsed.success) {
    const message = parsed.error.issues.map((i) => i.message).join('; ');
    throw AppError.validation(message || 'Invalid consent payload', parsed.error.issues);
  }
  return parsed.data;
}

const ALLOWED_TOP_LEVEL_KEYS = new Set([
  'firstName',
  'middleName',
  'lastName',
  'dateOfBirth',
  'gender',
  'bloodGroup',
  'addressLine1',
  'addressLine2',
  'city',
  'state',
  'pincode',
  'emergencyContacts',
  'allergies',
  'importantMedicalInfo',
  'preferredLanguage',
]);

const ALLOWED_MEDICAL_INFO_KEYS = new Set(['conditions', 'surgeries', 'implants', 'alerts']);

// Bound patient-supplied collections before mapping or persisting them.
const MAX_EMERGENCY_CONTACTS = 5;
const MAX_ALLERGY_RECORDS = 50;
const MAX_MEDICAL_INFO_ITEMS_PER_CATEGORY = 50;

function assertCollectionLimit(value: unknown, field: string, maximum: number): void {
  if (Array.isArray(value) && value.length > maximum) {
    throw AppError.validation(`${field} cannot contain more than ${maximum} items`);
  }
}


const BLOOD_GROUP_MAP: Record<string, BloodGroup> = {
  'A+': BloodGroup.A_POSITIVE,
  'A-': BloodGroup.A_NEGATIVE,
  'B+': BloodGroup.B_POSITIVE,
  'B-': BloodGroup.B_NEGATIVE,
  'AB+': BloodGroup.AB_POSITIVE,
  'AB-': BloodGroup.AB_NEGATIVE,
  'O+': BloodGroup.O_POSITIVE,
  'O-': BloodGroup.O_NEGATIVE,
  A_POSITIVE: BloodGroup.A_POSITIVE,
  A_NEGATIVE: BloodGroup.A_NEGATIVE,
  B_POSITIVE: BloodGroup.B_POSITIVE,
  B_NEGATIVE: BloodGroup.B_NEGATIVE,
  AB_POSITIVE: BloodGroup.AB_POSITIVE,
  AB_NEGATIVE: BloodGroup.AB_NEGATIVE,
  O_POSITIVE: BloodGroup.O_POSITIVE,
  O_NEGATIVE: BloodGroup.O_NEGATIVE,
  UNKNOWN: BloodGroup.UNKNOWN,
  NOT_SPECIFIED: BloodGroup.NOT_SPECIFIED,
};

/**
 * Strictly validates and normalizes patient profile update payloads.
 * Rejects protected immutable fields (userId, role, profileCompletionPercentage, classification).
 */
export function validateUpdatePatientProfileInput(raw: unknown): UpdatePatientProfileInput {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw AppError.validation('Invalid request body');
  }

  const body = raw as Record<string, any>;
  for (const key of Object.keys(body)) {
    if (!ALLOWED_TOP_LEVEL_KEYS.has(key)) {
      throw AppError.validation(
        `Field '${key}' is protected or not permitted in patient profile update`
      );
    }
  }

  const validated: UpdatePatientProfileInput = {};

  if (body.firstName !== undefined) {
    if (typeof body.firstName !== 'string' || body.firstName.trim().length === 0) {
      throw AppError.validation('firstName must be a non-empty string');
    }
    validated.firstName = body.firstName.trim();
  }

  if (body.middleName !== undefined) {
    validated.middleName = body.middleName ? String(body.middleName).trim() : null;
  }

  if (body.lastName !== undefined) {
    if (typeof body.lastName !== 'string' || body.lastName.trim().length === 0) {
      throw AppError.validation('lastName must be a non-empty string');
    }
    validated.lastName = body.lastName.trim();
  }

  if (body.dateOfBirth !== undefined) {
    if (typeof body.dateOfBirth !== 'string' || Number.isNaN(Date.parse(body.dateOfBirth))) {
      throw AppError.validation('Invalid dateOfBirth format');
    }
    validated.dateOfBirth = body.dateOfBirth;
  }

  if (body.gender !== undefined) {
    const validGenders = Object.values(Gender) as string[];
    if (!validGenders.includes(body.gender)) {
      throw AppError.validation('Invalid gender value');
    }
    validated.gender = body.gender as Gender;
  }

  if (body.bloodGroup !== undefined) {
    const mapped = BLOOD_GROUP_MAP[String(body.bloodGroup)];
    if (!mapped) {
      throw AppError.validation('Invalid bloodGroup value');
    }
    validated.bloodGroup = mapped;
  }

  if (body.addressLine1 !== undefined) {
    validated.addressLine1 = String(body.addressLine1).trim();
  }

  if (body.addressLine2 !== undefined) {
    validated.addressLine2 = body.addressLine2 ? String(body.addressLine2).trim() : null;
  }

  if (body.city !== undefined) {
    validated.city = String(body.city).trim();
  }

  if (body.state !== undefined) {
    validated.state = String(body.state).trim();
  }

  if (body.pincode !== undefined) {
    const pin = String(body.pincode).trim();
    if (!/^[1-9][0-9]{5}$/.test(pin)) {
      throw AppError.validation('Invalid Indian pincode format (must be 6 digits)');
    }
    validated.pincode = pin;
  }

  if (body.emergencyContacts !== undefined) {
    if (!Array.isArray(body.emergencyContacts)) {
      throw AppError.validation('emergencyContacts must be an array');
    }
    assertCollectionLimit(body.emergencyContacts, 'emergencyContacts', MAX_EMERGENCY_CONTACTS);
    validated.emergencyContacts = body.emergencyContacts.map((contact: any, idx: number) => {
      if (!contact || typeof contact !== 'object') {
        throw AppError.validation(`Invalid emergency contact at index ${idx}`);
      }
      const mobile = String(contact.mobile || '').trim();
      if (!/^[6-9][0-9]{9}$/.test(mobile)) {
        throw AppError.validation(`Invalid emergency contact mobile number: ${mobile}`);
      }
      if (!contact.name || typeof contact.name !== 'string') {
        throw AppError.validation('Emergency contact name is required');
      }
      return {
        name: contact.name.trim(),
        relationship: String(contact.relationship || 'Family').trim(),
        mobile,
        priority: typeof contact.priority === 'number' ? contact.priority : idx + 1,
        isActive: contact.isActive !== undefined ? Boolean(contact.isActive) : true,
      };
    });
  }

  if (body.allergies !== undefined) {
    if (!Array.isArray(body.allergies)) {
      throw AppError.validation('allergies must be an array');
    }
    assertCollectionLimit(body.allergies, 'allergies', MAX_ALLERGY_RECORDS);
    validated.allergies = body.allergies.map((allergy: any) => ({
      allergen: String(allergy.allergen || '').trim(),
      severity: allergy.severity || 'MILD',
      reaction: allergy.reaction ? String(allergy.reaction).trim() : undefined,
      notes: allergy.notes ? String(allergy.notes).trim() : undefined,
    }));
  }

  if (body.importantMedicalInfo !== undefined) {
    if (
      !body.importantMedicalInfo ||
      typeof body.importantMedicalInfo !== 'object' ||
      Array.isArray(body.importantMedicalInfo)
    ) {
      throw AppError.validation('importantMedicalInfo must be an object');
    }
    for (const k of Object.keys(body.importantMedicalInfo)) {
      if (!ALLOWED_MEDICAL_INFO_KEYS.has(k)) {
        throw AppError.validation(
          `Field 'importantMedicalInfo.${k}' cannot be supplied by patient (classification is server-enforced)`
        );
      }
    }
    for (const category of ['conditions', 'surgeries', 'implants', 'alerts'] as const) {
      assertCollectionLimit(
        body.importantMedicalInfo[category],
        `importantMedicalInfo.${category}`,
        MAX_MEDICAL_INFO_ITEMS_PER_CATEGORY
      );
    }
    validated.importantMedicalInfo = {
      conditions: Array.isArray(body.importantMedicalInfo.conditions)
        ? body.importantMedicalInfo.conditions.map(String)
        : [],
      surgeries: Array.isArray(body.importantMedicalInfo.surgeries)
        ? body.importantMedicalInfo.surgeries.map(String)
        : [],
      implants: Array.isArray(body.importantMedicalInfo.implants)
        ? body.importantMedicalInfo.implants.map(String)
        : [],
      alerts: Array.isArray(body.importantMedicalInfo.alerts)
        ? body.importantMedicalInfo.alerts.map(String)
        : [],
    };
  }

  if (body.preferredLanguage !== undefined) {
    validated.preferredLanguage = String(body.preferredLanguage).trim();
  }

  return validated;
}
