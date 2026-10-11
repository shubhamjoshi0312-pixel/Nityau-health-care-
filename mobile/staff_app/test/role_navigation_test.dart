import 'package:flutter_test/flutter_test.dart';
import 'package:nityaayu_staff_app/features/auth/domain/user_role.dart';

void main() {
  group('Staff Role & Navigation Mapping Tests', () {
    test('correctly identifies valid staff roles', () {
      expect(UserRole.staffNurse.isStaffRole, isTrue);
      expect(UserRole.gda.isStaffRole, isTrue);
      expect(UserRole.criticalCareNurse.isStaffRole, isTrue);
      expect(UserRole.icuNurse.isStaffRole, isTrue);
      expect(UserRole.unauthorized.isStaffRole, isFalse);
    });

    test('maps ICU_NURSE to canonical CRITICAL_CARE_NURSE backend wire format', () {
      expect(UserRole.icuNurse.backendWireValue, 'CRITICAL_CARE_NURSE');
      expect(UserRole.criticalCareNurse.backendWireValue, 'CRITICAL_CARE_NURSE');
      expect(UserRole.staffNurse.backendWireValue, 'STAFF_NURSE');
      expect(UserRole.gda.backendWireValue, 'GDA');
    });

    test('correctly parses case-insensitive role strings for staff roles', () {
      expect(UserRole.fromString('staff_nurse'), UserRole.staffNurse);
      expect(UserRole.fromString('GDA'), UserRole.gda);
      expect(UserRole.fromString('critical_care_nurse'), UserRole.criticalCareNurse);
      expect(UserRole.fromString('ICU_NURSE'), UserRole.icuNurse);
    });

    test('strictly marks non-staff roles (DOCTOR, PATIENT, etc.) as unauthorized', () {
      expect(UserRole.fromString('DOCTOR'), UserRole.unauthorized);
      expect(UserRole.fromString('PATIENT'), UserRole.unauthorized);
      expect(UserRole.fromString('SUPER_ADMIN'), UserRole.unauthorized);
      expect(UserRole.fromString('RANDOM_ROLE'), UserRole.unauthorized);
      expect(UserRole.fromString(null), UserRole.unauthorized);
    });

    test('assigns human-readable clinical labels to roles', () {
      expect(UserRole.staffNurse.label, 'Staff Nurse');
      expect(UserRole.gda.label, 'GDA / Caregiver');
      expect(UserRole.criticalCareNurse.label, 'Critical Care Nurse');
      expect(UserRole.icuNurse.label, 'ICU Nurse');
    });
  });
}
