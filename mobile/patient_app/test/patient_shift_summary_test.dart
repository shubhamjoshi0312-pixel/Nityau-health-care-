import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';
import 'package:nityaayu_patient_app/core/errors/failure.dart';
import 'package:nityaayu_patient_app/features/home_care/data/patient_summary_repository.dart';
import 'package:nityaayu_patient_app/features/home_care/domain/patient_shift_summary.dart';
import 'package:nityaayu_patient_app/features/home_care/presentation/patient_shift_summary_notifier.dart';

class MockPatientSummaryRepository extends Mock implements IPatientSummaryRepository {}

void main() {
  late MockPatientSummaryRepository mockRepository;
  late PatientShiftSummaryNotifier notifier;

  setUp(() {
    mockRepository = MockPatientSummaryRepository();
    notifier = PatientShiftSummaryNotifier(mockRepository);
  });

  group('Step 3.8: Patient Shift Summary Domain & Presentation Tests', () {
    final sampleSummaryJson = {
      'id': 'summary-uuid-999',
      'bookingId': 'booking-uuid-456',
      'bookingReference': 'NA-HC-7Z52S8L5',
      'assignmentId': 'assignment-uuid-789',
      'attendanceId': 'att-uuid-001',
      'submittedByUserId': 'nurse-uuid-1111',
      'summary': 'Morning care completed smoothly. Assisted with mobility and vital signs.',
      'handoverNotes': 'Patient resting comfortably. Ensure evening water intake.',
      'serviceHighlights': 'Balcony walk 15 mins, vitals stable.',
      'pendingItems': 'Physiotherapy review tomorrow.',
      'status': 'SUBMITTED',
      'statusLabel': 'Submitted',
      'submittedAt': '2026-10-10T08:00:00.000Z',
      'finalizedAt': null,
    };

    test('1. PatientShiftSummary correctly deserializes backend JSON response', () {
      final summary = PatientShiftSummary.fromJson(sampleSummaryJson);
      expect(summary.id, 'summary-uuid-999');
      expect(summary.bookingReference, 'NA-HC-7Z52S8L5');
      expect(summary.summary, 'Morning care completed smoothly. Assisted with mobility and vital signs.');
      expect(summary.hasHandoverNotes, isTrue);
      expect(summary.hasServiceHighlights, isTrue);
      expect(summary.hasPendingItems, isTrue);
      expect(summary.isFinalized, isFalse);
    });

    test('2. PatientShiftSummary displays finalized status correctly', () {
      final finalizedJson = {
        ...sampleSummaryJson,
        'status': 'FINALIZED',
        'statusLabel': 'Finalized',
        'finalizedAt': '2026-10-10T09:00:00.000Z',
      };
      final summary = PatientShiftSummary.fromJson(finalizedJson);
      expect(summary.isFinalized, isTrue);
      expect(summary.finalizedAt, isNotNull);
    });

    test('3. loadSummary populates state upon successful authorized fetch', () async {
      final summary = PatientShiftSummary.fromJson(sampleSummaryJson);
      when(() => mockRepository.getSummary('booking-uuid-456'))
          .thenAnswer((_) async => summary);

      await notifier.loadSummary('booking-uuid-456');

      expect(notifier.state.isLoading, isFalse);
      expect(notifier.state.summary, isNotNull);
      expect(notifier.state.summary!.id, 'summary-uuid-999');
      expect(notifier.state.isNotFound, isFalse);
      expect(notifier.state.errorMessage, isNull);
    });

    test('4. loadSummary handles 404 (summary not yet submitted) gracefully', () async {
      when(() => mockRepository.getSummary('booking-uuid-456'))
          .thenAnswer((_) async => null);

      await notifier.loadSummary('booking-uuid-456');

      expect(notifier.state.isLoading, isFalse);
      expect(notifier.state.summary, isNull);
      expect(notifier.state.isNotFound, isTrue);
      expect(notifier.state.errorMessage, isNull);
    });

    test('5. loadSummary handles 403 Forbidden / IDOR violation without exposing patient data', () async {
      when(() => mockRepository.getSummary('other-patient-booking'))
          .thenThrow(ServerFailure('आपको इस बुकिंग का सारांश देखने की अनुमति नहीं है।', 'FORBIDDEN'));

      await notifier.loadSummary('other-patient-booking');

      expect(notifier.state.isLoading, isFalse);
      expect(notifier.state.summary, isNull);
      expect(notifier.state.errorMessage, contains('अनुमति नहीं है'));
    });
  });
}
