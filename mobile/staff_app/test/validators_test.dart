import 'package:flutter_test/flutter_test.dart';
import 'package:nityaayu_staff_app/core/utils/validators.dart';

void main() {
  group('Validators - Indian Mobile Validation', () {
    test('rejects empty or null input', () {
      expect(Validators.validateIndianMobile(null), isNotNull);
      expect(Validators.validateIndianMobile(''), isNotNull);
      expect(Validators.validateIndianMobile('   '), isNotNull);
    });

    test('rejects mobile numbers with fewer or more than 10 digits', () {
      expect(Validators.validateIndianMobile('987654321'), isNotNull);
      expect(Validators.validateIndianMobile('98765432100'), isNotNull);
    });

    test('accepts valid 10-digit Indian mobile numbers (starting with 6, 7, 8, 9)', () {
      expect(Validators.validateIndianMobile('9876543210'), isNull);
      expect(Validators.validateIndianMobile('8765432109'), isNull);
      expect(Validators.validateIndianMobile('7654321098'), isNull);
      expect(Validators.validateIndianMobile('6543210987'), isNull);
    });

    test('normalizes +91 prefix correctly', () {
      expect(Validators.validateIndianMobile('+91 9876543210'), isNull);
      expect(Validators.sanitizeMobile('+91 9876543210'), '9876543210');
    });
  });

  group('Validators - OTP Validation', () {
    test('rejects non-6-digit OTP', () {
      expect(Validators.validateOtp(null), isNotNull);
      expect(Validators.validateOtp(''), isNotNull);
      expect(Validators.validateOtp('12345'), isNotNull);
      expect(Validators.validateOtp('1234567'), isNotNull);
      expect(Validators.validateOtp('abcdef'), isNotNull);
    });

    test('accepts valid 6-digit numeric OTP', () {
      expect(Validators.validateOtp('123456'), isNull);
      expect(Validators.validateOtp('654321'), isNull);
    });
  });
}
