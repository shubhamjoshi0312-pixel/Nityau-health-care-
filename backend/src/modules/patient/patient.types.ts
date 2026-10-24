import { BloodGroup, Gender } from '@prisma/client';

export interface EmergencyContact {
  name: string;
  relationship: string;
  mobile: string;
  priority?: number;
  isActive?: boolean;
}
export const EmergencyContact = {};

export interface AllergyRecord {
  allergen: string;
  severity: 'MILD' | 'MODERATE' | 'SEVERE';
  reaction?: string;
  notes?: string;
}
export const AllergyRecord = {};

export interface ImportantMedicalInfo {
  conditions: string[];
  surgeries: string[];
  implants: string[];
  alerts: string[];
  classification: 'PATIENT_REPORTED' | 'CLINICIAN_VERIFIED';
}
export const ImportantMedicalInfo = {};

export interface ProfileCompletionDetails {
  percentage: number;
  isComplete: boolean;
  completedFields: string[];
  missingFields: string[];
  totalFieldsCount: number;
}
export const ProfileCompletionDetails = {};

export interface PatientProfileResponse {
  id: string;
  patientId: string;
  userId: string;
  mobile: string;
  firstName: string | null;
  middleName: string | null;
  lastName: string | null;
  fullName: string;
  dateOfBirth: string | null;
  gender: Gender;
  bloodGroup: BloodGroup;
  bloodGroupDisplay: string;
  profilePhotoUrl: string | null;
  address: {
    line1: string | null;
    line2: string | null;
    city: string | null;
    state: string | null;
    pincode: string | null;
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
export const PatientProfileResponse = {};
