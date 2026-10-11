import 'package:flutter_test/flutter_test.dart';
import 'package:nityaayu_patient_app/features/auth/domain/user_role.dart';

void main() {
  group('UserRole Domain Tests - Patient App', () {
    test('correctly parses PATIENT role', () {
      expect(UserRole.fromString('PATIENT'), UserRole.patient);
      expect(UserRole.fromString('patient'), UserRole.patient);
      expect(UserRole.patient.isPatient, isTrue);
    });

    test('strictly marks any non-patient role (STAFF_NURSE, DOCTOR, etc.) as unauthorized', () {
      expect(UserRole.fromString('STAFF_NURSE'), UserRole.unauthorized);
      expect(UserRole.fromString('DOCTOR'), UserRole.unauthorized);
      expect(UserRole.fromString('GDA'), UserRole.unauthorized);
      expect(UserRole.fromString('SUPER_ADMIN'), UserRole.unauthorized);
      expect(UserRole.fromString(null), UserRole.unauthorized);
      expect(UserRole.unauthorized.isPatient, isFalse);
    });
  });
}
