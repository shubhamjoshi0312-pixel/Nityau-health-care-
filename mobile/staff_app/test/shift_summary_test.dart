import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';
import 'package:nityaayu_staff_app/core/errors/failure.dart';
import 'package:nityaayu_staff_app/features/shift_summary/data/shift_summary_repository.dart';
import 'package:nityaayu_staff_app/features/shift_summary/domain/shift_summary.dart';
import 'package:nityaayu_staff_app/features/shift_summary/presentation/shift_summary_notifier.dart';

class MockShiftSummaryRepository extends Mock implements IShiftSummaryRepository {}

void main() {
  late MockShiftSummaryRepository mockRepository;
  late ShiftSummaryNotifier notifier;

  setUp(() {
    mockRepository = MockShiftSummaryRepository();
    notifier = ShiftSummaryNotifier(mockRepository);
  });

  group('Step 3.8: Staff Shift Summary Domain & State Management Tests', () {
    final sampleSummaryJson = {
      'id': 'summary-uuid-123',
      'bookingId': 'booking-uuid-456',
      'bookingReference': 'NA-HC-7Z52S8L5',
      'assignmentId': 'assignment-uuid-789',
      'attendanceId': 'att-uuid-001',
      'submittedByUserId': 'nurse-uuid-1111',
      'summary': 'Morning shift completed. Assisted patient with vitals, morning medication, and light mobility walk.',
      'handoverNotes': 'Patient resting comfortably. Evening caregiver to assist with 6 PM vitals check.',
      'serviceHighlights': 'Vitals stable. Assisted walking 15 mins in room.',
      'pendingItems': 'Physiotherapy appointment scheduled for tomorrow morning.',
      'status': 'SUBMITTED',
      'statusLabel': 'Submitted',
      'submittedAt': '2026-10-10T08:00:00.000Z',
      'finalizedAt': null,
      'createdAt': '2026-10-10T08:00:00.000Z',
      'updatedAt': '2026-10-10T08:00:00.000Z',
    };

    final finalizedSummaryJson = {
      ...sampleSummaryJson,
      'status': 'FINALIZED',
      'statusLabel': 'Finalized',
      'finalizedAt': '2026-10-10T09:00:00.000Z',
    };

    test('1. ShiftSummary correctly deserializes backend JSON response', () {
      final summary = ShiftSummary.fromJson(sampleSummaryJson);
      expect(summary.id, 'summary-uuid-123');
      expect(summary.bookingReference, 'NA-HC-7Z52S8L5');
      expect(summary.assignmentId, 'assignment-uuid-789');
      expect(summary.attendanceId, 'att-uuid-001');
      expect(summary.status, ShiftSummaryStatus.submitted);
      expect(summary.isSubmitted, isTrue);
      expect(summary.isFinalized, isFalse);
      expect(summary.hasHandoverNotes, isTrue);
      expect(summary.hasServiceHighlights, isTrue);
      expect(summary.hasPendingItems, isTrue);
    });

    test('2. Finalized ShiftSummary represents locked immutable record', () {
      final summary = ShiftSummary.fromJson(finalizedSummaryJson);
      expect(summary.status, ShiftSummaryStatus.finalized);
      expect(summary.isFinalized, isTrue);
      expect(summary.finalizedAt, isNotNull);
    });

    test('3. loadSummary transitions through loading state and populates summary', () async {
      final sample = ShiftSummary.fromJson(sampleSummaryJson);
      when(() => mockRepository.getSummary('assignment-uuid-789'))
          .thenAnswer((_) async => sample);

      expect(notifier.state.isLoading, isFalse);

      final future = notifier.loadSummary('assignment-uuid-789');
      await future;

      expect(notifier.state.isLoading, isFalse);
      expect(notifier.state.summary, isNotNull);
      expect(notifier.state.summary!.id, 'summary-uuid-123');
      expect(notifier.state.isNotFound, isFalse);
      expect(notifier.state.errorMessage, isNull);
    });

    test('4. loadSummary handles 404 (not yet created) without error state', () async {
      when(() => mockRepository.getSummary('assignment-uuid-789'))
          .thenAnswer((_) async => null);

      await notifier.loadSummary('assignment-uuid-789');

      expect(notifier.state.isLoading, isFalse);
      expect(notifier.state.summary, isNull);
      expect(notifier.state.isNotFound, isTrue);
      expect(notifier.state.errorMessage, isNull);
    });

    test('5. submitSummary rejects client-side validation if summary < 5 characters', () async {
      final success = await notifier.submitSummary(
        assignmentId: 'assignment-uuid-789',
        summary: 'Tiny', // < 5 chars
      );

      expect(success, isFalse);
      expect(notifier.state.errorMessage, contains('at least 5 characters'));
      verifyNever(() => mockRepository.submitSummary(
            assignmentId: any(named: 'assignmentId'),
            summary: any(named: 'summary'),
          ));
    });

    test('6. submitSummary rejects client-side validation if summary > 2000 characters', () async {
      final tooLong = 'A' * 2001;
      final success = await notifier.submitSummary(
        assignmentId: 'assignment-uuid-789',
        summary: tooLong,
      );

      expect(success, isFalse);
      expect(notifier.state.errorMessage, contains('cannot exceed 2000 characters'));
    });

    test('7. submitSummary successfully submits and sets success message', () async {
      final sample = ShiftSummary.fromJson(sampleSummaryJson);
      when(() => mockRepository.submitSummary(
            assignmentId: 'assignment-uuid-789',
            summary: any(named: 'summary'),
            handoverNotes: any(named: 'handoverNotes'),
            serviceHighlights: any(named: 'serviceHighlights'),
            pendingItems: any(named: 'pendingItems'),
          )).thenAnswer((_) async => sample);

      final success = await notifier.submitSummary(
        assignmentId: 'assignment-uuid-789',
        summary: 'Valid summary text exceeding minimum requirements.',
        handoverNotes: 'Valid notes',
      );

      expect(success, isTrue);
      expect(notifier.state.isSubmitting, isFalse);
      expect(notifier.state.summary, isNotNull);
      expect(notifier.state.successMessage, isNotNull);
      expect(notifier.state.isConflictError, isFalse);
    });

    test('8. submitSummary handles HTTP 409 Conflict without creating false success state', () async {
      when(() => mockRepository.submitSummary(
            assignmentId: 'assignment-uuid-789',
            summary: any(named: 'summary'),
            handoverNotes: any(named: 'handoverNotes'),
            serviceHighlights: any(named: 'serviceHighlights'),
            pendingItems: any(named: 'pendingItems'),
          )).thenThrow(ServerFailure(
        'A shift summary has already been submitted for this shift.',
        'CONFLICT',
      ));

      final success = await notifier.submitSummary(
        assignmentId: 'assignment-uuid-789',
        summary: 'Duplicate submission attempt.',
      );

      expect(success, isFalse);
      expect(notifier.state.isSubmitting, isFalse);
      expect(notifier.state.isConflictError, isTrue);
      expect(notifier.state.errorMessage, contains('already been submitted'));
      expect(notifier.state.successMessage, isNull);
    });

    test('9. submitSummary handles HTTP 503 Server Unavailable gracefully', () async {
      when(() => mockRepository.submitSummary(
            assignmentId: 'assignment-uuid-789',
            summary: any(named: 'summary'),
            handoverNotes: any(named: 'handoverNotes'),
            serviceHighlights: any(named: 'serviceHighlights'),
            pendingItems: any(named: 'pendingItems'),
          )).thenThrow(ServerFailure(
        'Healthcare database service is currently unavailable.',
        'DATABASE_UNAVAILABLE',
      ));

      final success = await notifier.submitSummary(
        assignmentId: 'assignment-uuid-789',
        summary: 'Valid summary during outage.',
      );

      expect(success, isFalse);
      expect(notifier.state.isSubmitting, isFalse);
      expect(notifier.state.isServerUnavailable, isTrue);
      expect(notifier.state.errorMessage, contains('unavailable'));
    });

    test('10. finalizeSummary transitions summary to FINALIZED state', () async {
      final finalized = ShiftSummary.fromJson(finalizedSummaryJson);
      when(() => mockRepository.finalizeSummary('assignment-uuid-789'))
          .thenAnswer((_) async => finalized);

      final success = await notifier.finalizeSummary('assignment-uuid-789');

      expect(success, isTrue);
      expect(notifier.state.isFinalizing, isFalse);
      expect(notifier.state.summary!.isFinalized, isTrue);
      expect(notifier.state.successMessage, contains('finalized'));
    });
  });
}
