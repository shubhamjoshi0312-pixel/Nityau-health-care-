/**
 * NityaAyu Healthcare Ecosystem User Roles
 * Reusable across authentication, authorization, and RBAC middleware.
 */
export enum UserRole {
  PATIENT = 'PATIENT',
  STAFF_NURSE = 'STAFF_NURSE',
  GDA = 'GDA',
  CRITICAL_CARE_NURSE = 'CRITICAL_CARE_NURSE',
  ICU_NURSE = 'ICU_NURSE',
  DOCTOR = 'DOCTOR',
  PHLEBOTOMIST = 'PHLEBOTOMIST',
  LAB = 'LAB',
  PHARMACY = 'PHARMACY',
  DELIVERY = 'DELIVERY',
  HOSPITAL = 'HOSPITAL',
  SUPER_ADMIN = 'SUPER_ADMIN',
  FINANCE_ADMIN = 'FINANCE_ADMIN',
  OPERATIONS_ADMIN = 'OPERATIONS_ADMIN',
  SUPPORT_ADMIN = 'SUPPORT_ADMIN',
  CLINICAL_ADMIN = 'CLINICAL_ADMIN',
}

export type RoleType = keyof typeof UserRole;
