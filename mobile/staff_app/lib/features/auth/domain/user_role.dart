/// Authorized Staff Mobile Application Roles.
/// Doctor and other administrative roles belong strictly to the future Next.js Web Portals.
enum UserRole {
  staffNurse('STAFF_NURSE', 'Staff Nurse'),
  gda('GDA', 'GDA / Caregiver'),
  criticalCareNurse('CRITICAL_CARE_NURSE', 'Critical Care Nurse'),
  icuNurse('ICU_NURSE', 'ICU Nurse'),
  unauthorized('UNAUTHORIZED', 'Unauthorized Role');

  final String value;
  final String label;
  const UserRole(this.value, this.label);

  /// Maps the role to the backend Zod enum wire format.
  /// Backend Prisma/PostgreSQL defines CRITICAL_CARE_NURSE as the canonical database enum.
  String get backendWireValue {
    if (this == UserRole.icuNurse) return 'CRITICAL_CARE_NURSE';
    return value;
  }

  static UserRole fromString(String? roleString) {
    if (roleString == null) return UserRole.unauthorized;
    final normalized = roleString.toUpperCase().trim();
    for (final role in UserRole.values) {
      if (role.value == normalized) return role;
    }
    // Fail safely: any other role (e.g. PATIENT, DOCTOR, or unknown) is unauthorized in Staff App
    return UserRole.unauthorized;
  }

  bool get isStaffRole =>
      this == UserRole.staffNurse ||
      this == UserRole.gda ||
      this == UserRole.criticalCareNurse ||
      this == UserRole.icuNurse;
}
