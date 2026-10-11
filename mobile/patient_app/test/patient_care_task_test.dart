import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:nityaayu_patient_app/core/errors/api_exception.dart';
import 'package:nityaayu_patient_app/core/network/api_response.dart';
import 'package:nityaayu_patient_app/features/home_care/data/home_care_api_client.dart';
import 'package:nityaayu_patient_app/features/home_care/data/home_care_repository.dart';
import 'package:nityaayu_patient_app/features/home_care/domain/patient_care_task.dart';
import 'package:nityaayu_patient_app/features/home_care/presentation/home_care_notifier.dart';
import 'package:nityaayu_patient_app/features/home_care/presentation/patient_care_task_screen.dart';

class FakeHomeCareApiClientWithTasks implements HomeCareApiClient {
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);

  final Map<String, dynamic> sampleTasksResponse = {
    'bookingId': 'book-uuid-999',
    'bookingReference': 'NA-HC-PATIENT1',
    'tasks': [
      {
        'id': 'task-1',
        'bookingId': 'book-uuid-999',
        'title': 'Record Baseline Vital Signs',
        'description': 'Routine observation of BP and Pulse',
        'category': 'VITAL_SIGNS',
        'categoryLabel': 'Vital Signs',
        'priority': 'HIGH',
        'priorityLabel': 'High',
        'status': 'COMPLETED',
        'statusLabel': 'Completed',
        'requiresNurse': false,
        'scheduledTime': '08:00 AM',
        'startedAt': '2027-04-10T08:00:00.000Z',
        'completedAt': '2027-04-10T08:15:00.000Z',
        'completionNotes': 'Patient vitals stable',
      },
      {
        'id': 'task-2',
        'bookingId': 'book-uuid-999',
        'title': 'Nutritional Support & Hydration',
        'description': 'Assist with morning meal and water',
        'category': 'NUTRITION',
        'categoryLabel': 'Nutrition & Feeding',
        'priority': 'MEDIUM',
        'priorityLabel': 'Medium',
        'status': 'IN_PROGRESS',
        'statusLabel': 'In Progress',
        'requiresNurse': false,
        'scheduledTime': '09:00 AM',
      },
      {
        'id': 'task-3',
        'bookingId': 'book-uuid-999',
        'title': 'Assisted Mobility & Repositioning',
        'description': null,
        'category': 'MOBILITY',
        'categoryLabel': 'Mobility',
        'priority': 'LOW',
        'priorityLabel': 'Low',
        'status': 'PENDING',
        'statusLabel': 'Pending',
        'requiresNurse': false,
      },
    ],
    'summary': {
      'total': 3,
      'pending': 1,
      'inProgress': 1,
      'completed': 1,
      'skipped': 0,
      'cancelled': 0,
      'completionPercentage': 33,
    },
  };

  bool shouldThrow404 = false;
  bool shouldThrow401 = false;
  bool shouldThrow403 = false;

  @override
  Future<ApiResponse<Map<String, dynamic>>> getCareTasks(String bookingId) async {
    if (shouldThrow404) {
      throw const ApiException(
        message: 'No tasks found for booking.',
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
        message: 'Forbidden.',
        statusCode: 403,
        code: 'FORBIDDEN',
      );
    }
    return ApiResponse(
      success: true,
      data: sampleTasksResponse,
    );
  }
}

void main() {
  late FakeHomeCareApiClientWithTasks fakeApiClient;
  late HomeCareRepository repository;

  setUp(() {
    fakeApiClient = FakeHomeCareApiClientWithTasks();
    repository = HomeCareRepository(fakeApiClient);
  });

  group('Patient App: Read-Only Care Task Domain & Parsing Tests', () {
    test('1. PatientCareTask correctly deserializes backend JSON response', () {
      final task = PatientCareTask.fromJson({
        'id': 'ptask-1',
        'bookingId': 'book-1',
        'title': 'Personal Hygiene Bed Bath',
        'category': 'HYGIENE_CARE',
        'categoryLabel': 'Hygiene & Grooming',
        'priority': 'MEDIUM',
        'priorityLabel': 'Medium',
        'status': 'COMPLETED',
        'statusLabel': 'Completed',
        'requiresNurse': false,
        'scheduledTime': 'Morning',
      });

      expect(task.id, 'ptask-1');
      expect(task.title, 'Personal Hygiene Bed Bath');
      expect(task.isCompleted, isTrue);
      expect(task.isInProgress, isFalse);
      expect(task.isPending, isFalse);
    });

    test('2. Nullable fields in PatientCareTask parse without crashing', () {
      final task = PatientCareTask.fromJson({
        'id': 'ptask-minimal',
        'bookingId': 'book-1',
        'title': 'Minimal Task',
      });

      expect(task.description, isNull);
      expect(task.scheduledTime, isNull);
      expect(task.startedAt, isNull);
      expect(task.completedAt, isNull);
      expect(task.completionNotes, isNull);
      expect(task.skippedReason, isNull);
      expect(task.status, 'PENDING');
    });

    test('3. PatientCareTaskListData parses task collection and summary accurately', () {
      final listData = PatientCareTaskListData.fromJson(fakeApiClient.sampleTasksResponse);
      expect(listData.bookingReference, 'NA-HC-PATIENT1');
      expect(listData.tasks.length, 3);
      expect(listData.summary.total, 3);
      expect(listData.summary.completionPercentage, 33);
      expect(listData.summary.completed, 1);
      expect(listData.summary.inProgress, 1);
      expect(listData.summary.pending, 1);
    });
  });

  group('Patient App: Read-Only UI Security & Mutation Control Absence Tests', () {
    testWidgets('16. Patient screen displays tasks and progress in read-only mode', (tester) async {
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            homeCareRepositoryProvider.overrideWithValue(repository),
          ],
          child: const MaterialApp(
            home: PatientCareTaskScreen(
              bookingId: 'book-uuid-999',
              bookingReference: 'NA-HC-PATIENT1',
            ),
          ),
        ),
      );

      await tester.pumpAndSettle();

      // Verify header progress is visible
      expect(find.text('33% Done'), findsOneWidget);
      expect(find.text('NA-HC-PATIENT1'), findsOneWidget);

      // Verify task titles are rendered
      expect(find.text('Record Baseline Vital Signs'), findsOneWidget);
      expect(find.text('Nutritional Support & Hydration'), findsOneWidget);
      expect(find.text('Assisted Mobility & Repositioning'), findsOneWidget);
    });

    testWidgets('17. Patient screen contains ZERO staff mutation controls', (tester) async {
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            homeCareRepositoryProvider.overrideWithValue(repository),
          ],
          child: const MaterialApp(
            home: PatientCareTaskScreen(
              bookingId: 'book-uuid-999',
              bookingReference: 'NA-HC-PATIENT1',
            ),
          ),
        ),
      );

      await tester.pumpAndSettle();

      // CRITICAL SECURITY ASSERTIONS:
      // Patient must NEVER see staff action triggers
      expect(find.text('START TASK (शुरू करें)'), findsNothing);
      expect(find.text('START TASK'), findsNothing);
      expect(find.text('COMPLETE (पूर्ण)'), findsNothing);
      expect(find.text('COMPLETE'), findsNothing);
      expect(find.text('SKIP (छोड़ें)'), findsNothing);
      expect(find.text('SKIP'), findsNothing);
      expect(find.text('Initialize Tasks'), findsNothing);
      expect(find.byType(ElevatedButton), findsNothing);
    });
  });
}
