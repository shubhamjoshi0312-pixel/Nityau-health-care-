import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';
import 'package:nityaayu_staff_app/core/errors/failure.dart';
import 'package:nityaayu_staff_app/features/assignments/domain/staff_assignment.dart';
import 'package:nityaayu_staff_app/features/attendance/data/attendance_repository.dart';
import 'package:nityaayu_staff_app/features/attendance/domain/shift_attendance.dart';
import 'package:nityaayu_staff_app/features/attendance/presentation/attendance_notifier.dart';

class MockAttendanceRepository extends Mock implements IAttendanceRepository {}

void main() {
  late MockAttendanceRepository mockRepository;
  late AttendanceNotifier notifier;

  setUp(() {
    mockRepository = MockAttendanceRepository();
    notifier = AttendanceNotifier(mockRepository);
  });

  group('Step 3.5: Staff Shift Attendance Domain & Logic Tests', () {
    final sampleAttendanceJson = {
      'id': 'att-uuid-123',
      'bookingId': 'book-uuid-456',
      'bookingReference': 'NA-HC-12345678',
      'assignmentId': 'assign-uuid-789',
      'staffUserId': 'nurse-uuid-1111',
      'scheduledStartAt': '2027-03-20T08:00:00+05:30',
      'scheduledEndAt': '2027-03-20T14:00:00+05:30',
      'actualStartAt': '2027-03-20T08:02:15+05:30',
      'actualEndAt': null,
      'status': 'IN_PROGRESS',
      'statusLabel': 'Duty In Progress',
      'durationMinutes': null,
      'createdAt': '2027-03-20T08:02:15+05:30',
      'updatedAt': '2027-03-20T08:02:15+05:30',
    };

    final sampleOtpRequestJson = {
      'assignmentId': 'assign-uuid-789',
      'bookingId': 'book-uuid-456',
      'purpose': 'START',
      'expiresAt': '2027-03-20T08:12:15+05:30',
      'maxAttempts': 5,
      'message': 'Start OTP generated',
      'testOtp': '123456',
    };

    test('1. ShiftAttendance correctly deserializes backend JSON response', () {
      final attendance = ShiftAttendance.fromJson(sampleAttendanceJson);
      expect(attendance.id, 'att-uuid-123');
      expect(attendance.bookingReference, 'NA-HC-12345678');
      expect(attendance.status, 'IN_PROGRESS');
      expect(attendance.isInProgress, isTrue);
      expect(attendance.isCompleted, isFalse);
      expect(attendance.actualStartAt, '2027-03-20T08:02:15+05:30');
    });

    test('2. ShiftOtpRequest correctly deserializes and separates START/END purposes', () {
      final startReq = ShiftOtpRequest.fromJson(sampleOtpRequestJson);
      expect(startReq.isStartPurpose, isTrue);
      expect(startReq.isEndPurpose, isFalse);
      expect(startReq.maxAttempts, 5);

      final endReq = ShiftOtpRequest.fromJson({
        ...sampleOtpRequestJson,
        'purpose': 'END',
      });
      expect(endReq.isStartPurpose, isFalse);
      expect(endReq.isEndPurpose, isTrue);
    });

    test('3. Assignment status helper allows Start Shift only for ACCEPTED', () {
      final acceptedAssignment = StaffAssignment.fromJson({
        'id': 'assign-1',
        'bookingId': 'book-1',
        'bookingReference': 'NA-HC-11111111',
        'serviceType': 'Staff Nurse',
        'shiftType': 'Morning',
        'serviceDate': '2027-03-20',
        'city': 'Ghaziabad',
        'state': 'UP',
        'pincode': '201014',
        'status': 'ACCEPTED',
        'statusLabel': 'Accepted',
        'assignedAt': '2027-03-19T10:00:00Z',
      });
      expect(acceptedAssignment.isAccepted, isTrue);
      expect(acceptedAssignment.isOffered, isFalse);

      final offeredAssignment = StaffAssignment.fromJson({
        'id': 'assign-2',
        'bookingId': 'book-2',
        'bookingReference': 'NA-HC-22222222',
        'serviceType': 'GDA',
        'shiftType': 'Morning',
        'serviceDate': '2027-03-20',
        'city': 'Ghaziabad',
        'state': 'UP',
        'pincode': '201014',
        'status': 'OFFERED',
        'statusLabel': 'Offered',
        'assignedAt': '2027-03-19T10:00:00Z',
      });
      expect(offeredAssignment.isAccepted, isFalse);
      expect(offeredAssignment.isOffered, isTrue);
    });

    test('4. Request Start OTP succeeds and updates active OTP state', () async {
      when(() => mockRepository.requestStartOtp('assign-uuid-789'))
          .thenAnswer((_) async => ShiftOtpRequest.fromJson(sampleOtpRequestJson));

      final success = await notifier.requestStartOtp('assign-uuid-789');

      expect(success, isTrue);
      expect(notifier.state.isLoading, isFalse);
      expect(notifier.state.activeOtpRequest?.purpose, 'START');
      expect(notifier.state.errorMessage, isNull);
      verify(() => mockRepository.requestStartOtp('assign-uuid-789')).called(1);
    });

    test('5. Verify Start OTP transitions state to active attendance (IN_PROGRESS)', () async {
      when(() => mockRepository.verifyStartOtp(
            assignmentId: 'assign-uuid-789',
            otp: '123456',
          )).thenAnswer((_) async => ShiftAttendance.fromJson(sampleAttendanceJson));

      final success = await notifier.verifyStartOtp('assign-uuid-789', '123456');

      expect(success, isTrue);
      expect(notifier.state.isSubmittingOtp, isFalse);
      expect(notifier.state.attendance?.isInProgress, isTrue);
      expect(notifier.state.successMessage, 'Shift शुरू हो गया');
      expect(notifier.state.activeOtpRequest, isNull);
    });

    test('6. Request End OTP succeeds with END purpose', () async {
      when(() => mockRepository.requestEndOtp('assign-uuid-789'))
          .thenAnswer((_) async => ShiftOtpRequest.fromJson({
                ...sampleOtpRequestJson,
                'purpose': 'END',
              }));

      final success = await notifier.requestEndOtp('assign-uuid-789');

      expect(success, isTrue);
      expect(notifier.state.activeOtpRequest?.isEndPurpose, isTrue);
      expect(notifier.state.errorMessage, isNull);
    });

    test('7. Verify End OTP concludes duty and transitions to COMPLETED', () async {
      final completedJson = {
        ...sampleAttendanceJson,
        'status': 'COMPLETED',
        'statusLabel': 'Duty Completed',
        'actualEndAt': '2027-03-20T14:05:00+05:30',
        'durationMinutes': 362,
      };

      when(() => mockRepository.verifyEndOtp(
            assignmentId: 'assign-uuid-789',
            otp: '654321',
          )).thenAnswer((_) async => ShiftAttendance.fromJson(completedJson));

      final success = await notifier.verifyEndOtp('assign-uuid-789', '654321');

      expect(success, isTrue);
      expect(notifier.state.attendance?.isCompleted, isTrue);
      expect(notifier.state.attendance?.durationMinutes, 362);
      expect(notifier.state.successMessage, 'Shift सफलतापूर्वक समाप्त हो गया');
    });

    test('8. Handles 401 Unauthorized with user-friendly session expiry message', () async {
      when(() => mockRepository.requestStartOtp('assign-uuid-789'))
          .thenThrow(ServerFailure('Session समाप्त हो गया है। कृपया दोबारा login करें।', 'UNAUTHORIZED'));

      final success = await notifier.requestStartOtp('assign-uuid-789');

      expect(success, isFalse);
      expect(notifier.state.errorMessage, contains('Session समाप्त हो गया'));
    });

    test('9. Handles 403 Forbidden with permission denied message', () async {
      when(() => mockRepository.getAttendance('assign-uuid-789'))
          .thenThrow(ServerFailure('आपको इस कार्य की अनुमति नहीं है।', 'INSUFFICIENT_PERMISSIONS'));

      await notifier.loadAttendance('assign-uuid-789');

      expect(notifier.state.errorMessage, contains('अनुमति नहीं है'));
    });

    test('10. Handles 404 Not Found (IDOR defense) gracefully', () async {
      when(() => mockRepository.getAttendance('foreign-assign-id'))
          .thenThrow(ServerFailure('यह assignment या attendance उपलब्ध नहीं है।', 'RESOURCE_NOT_FOUND'));

      await notifier.loadAttendance('foreign-assign-id');

      expect(notifier.state.errorMessage, contains('उपलब्ध नहीं है'));
    });

    test('11. Handles 409 Conflict when shift state has already progressed', () async {
      when(() => mockRepository.verifyStartOtp(
            assignmentId: 'assign-uuid-789',
            otp: '123456',
          )).thenThrow(ServerFailure('Shift की स्थिति बदल चुकी है। कृपया screen refresh करें।', 'CONFLICT'));

      final success = await notifier.verifyStartOtp('assign-uuid-789', '123456');

      expect(success, isFalse);
      expect(notifier.state.errorMessage, contains('स्थिति बदल चुकी है'));
    });

    test('12. Prevents duplicate submissions while an OTP call is in flight', () async {
      when(() => mockRepository.verifyStartOtp(
            assignmentId: 'assign-uuid-789',
            otp: '123456',
          )).thenAnswer((_) async {
        await Future.delayed(const Duration(milliseconds: 50));
        return ShiftAttendance.fromJson(sampleAttendanceJson);
      });

      // Fire first request
      final firstFuture = notifier.verifyStartOtp('assign-uuid-789', '123456');
      expect(notifier.state.isSubmittingOtp, isTrue);

      // Fire duplicate second request while first is in-flight
      final secondFuture = notifier.verifyStartOtp('assign-uuid-789', '123456');

      final results = await Future.wait([firstFuture, secondFuture]);
      expect(results[0], isTrue);
      expect(results[1], isFalse); // Second duplicate call ignored
    });
  });
}
