import '../../auth/domain/user_role.dart';

enum StaffCapability {
  staffNurse('STAFF_NURSE', 'Staff Nurse (स्टाफ नर्स)'),
  gdaCaregiver('GDA_CAREGIVER', 'GDA / Caregiver (जीडीए / केयरगिवर)'),
  criticalCareNurse('CRITICAL_CARE_NURSE', 'Critical Care Nurse (क्रिटिकल केयर नर्स)');

  final String wireValue;
  final String label;

  const StaffCapability(this.wireValue, this.label);

  static StaffCapability fromString(String value) {
    for (final cap in StaffCapability.values) {
      if (cap.wireValue == value.toUpperCase().trim()) {
        return cap;
      }
    }
    return StaffCapability.staffNurse;
  }

  /// Clinical role-to-capability permissions
  static List<StaffCapability> getCapabilitiesForRole(UserRole role) {
    switch (role) {
      case UserRole.gda:
        return [StaffCapability.gdaCaregiver];
      case UserRole.staffNurse:
        return [StaffCapability.staffNurse, StaffCapability.gdaCaregiver];
      case UserRole.criticalCareNurse:
      case UserRole.icuNurse:
        return [
          StaffCapability.criticalCareNurse,
          StaffCapability.staffNurse,
          StaffCapability.gdaCaregiver,
        ];
      case UserRole.unauthorized:
      default:
        return [];
    }
  }
}
