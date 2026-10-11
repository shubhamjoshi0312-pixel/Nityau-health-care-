import { Gender, BloodGroup } from '@prisma/client';

export { Gender, BloodGroup };

export type AllergySeverity = 'UNKNOWN' | 'MILD' | 'MODERATE' | 'SEVERE';

export interface EmergencyContact {
  name: string;
  relationship: string;
  mobile: string;
  priority: number;
  isActive: boolean;
}

export interface AllergyRecord {
  allergen: string;
  reaction?: string;
  severity: AllergySeverity;
  notes?: string;
}

export interface ImportantMedicalInfo {
  conditions: string[];
  surgeries: string[];
  implants: string[];
  alerts: string[];
  classification: 'PATIENT_REPORTED';
}

export interface PatientProfileResponse {
  id: string;
  patientId: string;
  userId: string;
  mobile: string;
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
  fullName: string;
  dateOfBirth?: string | null;
  gender: Gender;
  bloodGroup: BloodGroup;
  bloodGroupDisplay: string;
  profilePhotoUrl?: string | null;
  address: {
    line1?: string | null;
    line2?: string | null;
    city?: string | null;
    state?: string | null;
    pincode?: string | null;
  };
  emergencyContacts: EmergencyContact[];
  allergies: AllergyRecord[];
  importantMedicalInfo: ImportantMedicalInfo;
  preferredLanguage: string;
  profileCompletionPercentage: number;
  abhaLinked: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProfileCompletionDetails {
  percentage: number;
  isComplete: boolean;
  completedFields: string[];
  missingFields: string[];
  totalFieldsCount: number;
}
