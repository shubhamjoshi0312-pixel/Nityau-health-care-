import 'package:flutter_test/flutter_test.dart';
import 'package:nityaayu_patient_app/core/errors/api_exception.dart';
import 'package:nityaayu_patient_app/core/errors/failure.dart';
import 'package:nityaayu_patient_app/core/network/api_response.dart';
import 'package:nityaayu_patient_app/features/home_care/data/home_care_api_client.dart';
import 'package:nityaayu_patient_app/features/home_care/data/home_care_repository.dart';
import 'package:nityaayu_patient_app/features/home_care/domain/home_care_booking.dart';
import 'package:nityaayu_patient_app/features/home_care/domain/patient_shift_otp.dart';

class FakeHomeCareApiClientWithOtp implements HomeCareApiClient {
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);

  final Map<String, dynamic> sampleStartOtpJson = {
    'bookingId': 'book-uuid-1111',
    'bookingReference': 'NA-HC-TEST1234',
    'purpose': 'START',
    'otp': '482910',
    'expiresAt': '2027-03-20T08:15:00.000Z',
    'message': 'Share this Start OTP with the attending healthcare staff upon arrival.',
  };

  bool shouldThrow404 = false;
  bool shouldThrow401 = false;
  bool shouldThrow403 = false;

  @override
  Future<ApiResponse<Map<String, dynamic>>> getShiftOtp(String id) async {
    if (shouldThrow404) {
      throw const ApiException(
        message: 'No active OTP found for this booking.',
        statusCode: 404,
        code: 'RESOURCE_NOT_FOUND',
      );
    }
    if (shouldThrow401) {
      throw const ApiException(
        message: 'Authentication required.',
        statusCode: 401,
        code: 'UNAUTHORIZED',
      );
    }
    if (shouldThrow403) {
      throw const ApiException(
        message: 'Access denied.',
        statusCode: 403,
        code: 'FORBIDDEN',
      );
    }
    return ApiResponse(
      success: true,
      data: sampleStartOtpJson,
    );
  }
}

void main() {
  late FakeHomeCareApiClientWithOtp fakeApiClient;
  late HomeCareRepository repository;

  setUp(() {
    fakeApiClient = FakeHomeCareApiClientWithOtp();
    repository = HomeCareRepository(fakeApiClient);
  });

  group('Step 3.5: Patient Shift OTP Domain & Repository Tests', () {
    test('1. PatientShiftOtp correctly deserializes backend response', () {
      final otp = PatientShiftOtp.fromJson(fakeApiClient.sampleStartOtpJson);
      expect(otp.bookingId, 'book-uuid-1111');
      expect(otp.bookingReference, 'NA-HC-TEST1234');
      expect(otp.otp, '482910');
      expect(otp.isStartOtp, isTrue);
      expect(otp.isEndOtp, isFalse);
      expect(otp.purposeLabel, contains('Start Shift OTP'));
    });

    test('2. PatientShiftOtp correctly identifies END OTP purpose', () {
      final endOtp = PatientShiftOtp.fromJson({
        ...fakeApiClient.sampleStartOtpJson,
        'purpose': 'END',
        'otp': '918273',
      });
      expect(endOtp.isStartOtp, isFalse);
      expect(endOtp.isEndOtp, isTrue);
      expect(endOtp.purposeLabel, contains('End Shift OTP'));
    });

    test('3. HomeCareBooking.hasActiveShiftOtp only enables OTP action for duty states', () {
      final acceptedBooking = HomeCareBooking.fromJson({
        'id': 'b-1',
        'status': 'ACCEPTED',
      });
      expect(acceptedBooking.hasActiveShiftOtp, isTrue);

      final arrivingBooking = HomeCareBooking.fromJson({
        'id': 'b-2',
        'status': 'ARRIVING',
      });
      expect(arrivingBooking.hasActiveShiftOtp, isTrue);

      final inProgressBooking = HomeCareBooking.fromJson({
        'id': 'b-3',
        'status': 'IN_PROGRESS',
      });
      expect(inProgressBooking.hasActiveShiftOtp, isTrue);

      final requestedBooking = HomeCareBooking.fromJson({
        'id': 'b-4',
        'status': 'REQUESTED',
      });
      expect(requestedBooking.hasActiveShiftOtp, isFalse);

      final cancelledBooking = HomeCareBooking.fromJson({
        'id': 'b-5',
        'status': 'CANCELLED',
      });
      expect(cancelledBooking.hasActiveShiftOtp, isFalse);
    });

    test('4. Repository successfully retrieves active Shift OTP', () async {
      final otp = await repository.getShiftOtp('book-uuid-1111');
      expect(otp.otp, '482910');
      expect(otp.bookingReference, 'NA-HC-TEST1234');
    });

    test('5. Maps 404 (no active OTP yet) to helpful user instruction', () async {
      fakeApiClient.shouldThrow404 = true;

      expect(
        () => repository.getShiftOtp('book-uuid-1111'),
        throwsA(predicate((e) =>
            e is ServerFailure &&
            e.message.contains('नया OTP उपलब्ध नहीं है') &&
            e.message.contains('Staff से दोबारा OTP request'))),
      );
    });

    test('6. Maps 401 Unauthorized to session expired message', () async {
      fakeApiClient.shouldThrow401 = true;

      expect(
        () => repository.getShiftOtp('book-uuid-1111'),
        throwsA(predicate((e) =>
            e is ServerFailure && e.message.contains('Session समाप्त हो गया है'))),
      );
    });

    test('7. Maps 403 Forbidden to permission error', () async {
      fakeApiClient.shouldThrow403 = true;

      expect(
        () => repository.getShiftOtp('book-uuid-1111'),
        throwsA(predicate((e) =>
            e is ServerFailure && e.message.contains('अनुमति नहीं है'))),
      );
    });
  });
}
