import 'package:flutter_test/flutter_test.dart';
import 'package:nityaayu_patient_app/core/utils/validators.dart';

void main() {
  group('Validators - Indian Mobile Validation', () {
    test('rejects empty or null input', () {
      expect(Validators.validateIndianMobile(null), isNotNull);
      expect(Validators.validateIndianMobile(''), isNotNull);
      expect(Validators.validateIndianMobile('   '), isNotNull);
    });

    test('rejects mobile numbers with fewer or more than 10 digits', () {
      expect(Validators.validateIndianMobile('987654321'), isNotNull); // 9 digits
      expect(Validators.validateIndianMobile('98765432100'), isNotNull); // 11 digits
    });

    test('rejects mobile numbers starting with digits < 6', () {
      expect(Validators.validateIndianMobile('1234567890'), isNotNull);
      expect(Validators.validateIndianMobile('5555555555'), isNotNull);
      expect(Validators.validateIndianMobile('0987654321'), isNotNull);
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
    test('rejects empty, short, or non-numeric OTP', () {
      expect(Validators.validateOtp(null), isNotNull);
      expect(Validators.validateOtp(''), isNotNull);
      expect(Validators.validateOtp('12345'), isNotNull); // 5 digits
      expect(Validators.validateOtp('1234567'), isNotNull); // 7 digits
      expect(Validators.validateOtp('abcdef'), isNotNull);
    });

    test('accepts exactly 6 numeric digits', () {
      expect(Validators.validateOtp('123456'), isNull);
      expect(Validators.validateOtp('000000'), isNull);
      expect(Validators.validateOtp('999999'), isNull);
    });
  });

  group('Validators - Password Validation', () {
    test('rejects empty or null password', () {
      expect(Validators.validatePassword(null), isNotNull);
      expect(Validators.validatePassword(''), isNotNull);
    });

    test('rejects passwords shorter than 6 characters', () {
      expect(Validators.validatePassword('12345'), isNotNull);
      expect(Validators.validatePassword('abc'), isNotNull);
    });

    test('accepts passwords of 6 or more characters', () {
      expect(Validators.validatePassword('123456'), isNull);
      expect(Validators.validatePassword('secret123'), isNull);
      expect(Validators.validatePassword('P@ssw0rdSecure!'), isNull);
    });
  });
}
