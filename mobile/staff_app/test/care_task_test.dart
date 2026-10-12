import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';
import 'package:nityaayu_staff_app/core/errors/failure.dart';
import 'package:nityaayu_staff_app/features/care_tasks/data/care_task_repository.dart';
import 'package:nityaayu_staff_app/features/care_tasks/domain/care_task.dart';
import 'package:nityaayu_staff_app/features/care_tasks/presentation/care_task_notifier.dart';
import 'package:nityaayu_staff_app/features/care_tasks/presentation/widgets/care_task_card.dart';
import 'package:nityaayu_staff_app/features/care_tasks/presentation/widgets/skip_task_dialog.dart';

class MockCareTaskRepository extends Mock implements ICareTaskRepository {}

void main() {
  late MockCareTaskRepository mockRepository;
  late CareTaskNotifier notifier;

  setUp(() {
    mockRepository = MockCareTaskRepository();
    notifier = CareTaskNotifier(mockRepository);
  });

  final sampleTaskJson = {
    'id': 'task-uuid-101',
    'bookingId': 'book-uuid-202',
    'assignmentId': 'assign-uuid-303',
    'attendanceId': 'att-uuid-404',
    'title': 'Record Baseline Vital Signs',
    'description': 'Check BP, Pulse, SpO2, Temperature',
    'category': 'VITAL_SIGNS',
    'categoryLabel': 'Vital Signs',
    'priority': 'HIGH',
    'priorityLabel': 'High Priority',
    'status': 'PENDING',
    'statusLabel': 'Pending',
    'requiresNurse': false,
    'scheduledTime': '08:00 AM',
    'startedAt': null,
    'completedAt': null,
    'completedByUserId': null,
    'completionNotes': null,
    'skippedReason': null,
    'createdAt': '2027-04-10T08:00:00.000Z',
    'updatedAt': '2027-04-10T08:00:00.000Z',
  };

  group('Staff App: CareTask Model & Parsing Tests', () {
    test('1. CareTask model parses valid JSON', () {
      final task = CareTask.fromJson(sampleTaskJson);
      expect(task.id, 'task-uuid-101');
      expect(task.bookingId, 'book-uuid-202');
      expect(task.title, 'Record Baseline Vital Signs');
      expect(task.category, CareTaskCategory.vitalSigns);
      expect(task.priority, CareTaskPriority.high);
      expect(task.status, CareTaskStatus.pending);
      expect(task.requiresNurse, isFalse);
      expect(task.scheduledTime, '08:00 AM');
    });

    test('2. Nullable fields parse safely without crashing', () {
      final minimalJson = {
        'id': 'task-minimal-1',
        'bookingId': 'book-uuid-1',
        'title': 'Minimal Task',
        'category': 'OTHER',
        'priority': 'LOW',
        'status': 'PENDING',
        'requiresNurse': false,
        'createdAt': '2027-04-10T08:00:00.000Z',
        'updatedAt': '2027-04-10T08:00:00.000Z',
      };
      final task = CareTask.fromJson(minimalJson);
      expect(task.id, 'task-minimal-1');
      expect(task.description, isNull);
      expect(task.assignmentId, isNull);
      expect(task.attendanceId, isNull);
      expect(task.scheduledTime, isNull);
      expect(task.startedAt, isNull);
      expect(task.completedAt, isNull);
      expect(task.completionNotes, isNull);
      expect(task.skippedReason, isNull);
    });

    test('3. Task status mapping works accurately across all lifecycle states', () {
      expect(CareTaskStatus.fromString('PENDING'), CareTaskStatus.pending);
      expect(CareTaskStatus.fromString('IN_PROGRESS'), CareTaskStatus.inProgress);
      expect(CareTaskStatus.fromString('COMPLETED'), CareTaskStatus.completed);
      expect(CareTaskStatus.fromString('SKIPPED'), CareTaskStatus.skipped);
      expect(CareTaskStatus.fromString('CANCELLED'), CareTaskStatus.cancelled);
      expect(CareTaskStatus.fromString('UNKNOWN_FALLBACK'), CareTaskStatus.pending);

      expect(CareTaskStatus.completed.isTerminal, isTrue);
      expect(CareTaskStatus.skipped.isTerminal, isTrue);
      expect(CareTaskStatus.cancelled.isTerminal, isTrue);
      expect(CareTaskStatus.pending.isTerminal, isFalse);
      expect(CareTaskStatus.inProgress.isTerminal, isFalse);
    });

    test('18. Progress summary calculates percentages accurately', () {
      final summaryJson = {
        'total': 6,
        'pending': 2,
        'inProgress': 1,
        'completed': 2,
        'skipped': 1,
        'cancelled': 0,
        'completionPercentage': 50,
      };
      final summary = CareTaskSummary.fromJson(summaryJson);
      expect(summary.total, 6);
      expect(summary.completed, 2);
      expect(summary.skipped, 1);
      expect(summary.completionPercentage, 50);
    });
  });

  group('Staff App: Widget & Action Presentation Tests', () {
    testWidgets('4. PENDING task displays Start action button', (tester) async {
      final pendingTask = CareTask.fromJson(sampleTaskJson);
      bool startTapped = false;

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: CareTaskCard(
              task: pendingTask,
              onStart: () => startTapped = true,
            ),
          ),
        ),
      );

      expect(find.text('START TASK (शुरू करें)'), findsOneWidget);
      expect(find.text('COMPLETE (पूर्ण)'), findsNothing);
      expect(find.text('SKIP (छोड़ें)'), findsNothing);

      await tester.tap(find.text('START TASK (शुरू करें)'));
      expect(startTapped, isTrue);
    });

    testWidgets('5. IN_PROGRESS task displays Complete and Skip action buttons', (tester) async {
      final inProgressTask = CareTask.fromJson({
        ...sampleTaskJson,
        'status': 'IN_PROGRESS',
        'statusLabel': 'In Progress',
      });
      bool completeTapped = false;
      bool skipTapped = false;

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: CareTaskCard(
              task: inProgressTask,
              onComplete: () => completeTapped = true,
              onSkip: () => skipTapped = true,
            ),
          ),
        ),
      );

      expect(find.text('START TASK (शुरू करें)'), findsNothing);
      expect(find.text('COMPLETE (पूर्ण)'), findsOneWidget);
      expect(find.text('SKIP (छोड़ें)'), findsOneWidget);

      await tester.tap(find.text('COMPLETE (पूर्ण)'));
      expect(completeTapped, isTrue);

      await tester.tap(find.text('SKIP (छोड़ें)'));
      expect(skipTapped, isTrue);
    });

    testWidgets('6. COMPLETED task has no mutation action buttons (read-only)', (tester) async {
      final completedTask = CareTask.fromJson({
        ...sampleTaskJson,
        'status': 'COMPLETED',
        'statusLabel': 'Completed',
        'completionNotes': 'Executed according to protocol',
      });

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: CareTaskCard(task: completedTask),
          ),
        ),
      );

      expect(find.text('START TASK (शुरू करें)'), findsNothing);
      expect(find.text('COMPLETE (पूर्ण)'), findsNothing);
      expect(find.text('SKIP (छोड़ें)'), findsNothing);
      expect(find.text('Notes: Executed according to protocol'), findsOneWidget);
    });

    testWidgets('7. SKIPPED task has no mutation action buttons (read-only)', (tester) async {
      final skippedTask = CareTask.fromJson({
        ...sampleTaskJson,
        'status': 'SKIPPED',
        'statusLabel': 'Skipped',
        'skippedReason': 'Patient refused breakfast',
      });

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: CareTaskCard(task: skippedTask),
          ),
        ),
      );

      expect(find.text('START TASK (शुरू करें)'), findsNothing);
      expect(find.text('COMPLETE (पूर्ण)'), findsNothing);
      expect(find.text('SKIP (छोड़ें)'), findsNothing);
      expect(find.text('Skipped reason: Patient refused breakfast'), findsOneWidget);
    });

    testWidgets('8. Skip dialog rejects empty reason with validation error', (tester) async {
      await tester.pumpWidget(
        const MaterialApp(
          home: Scaffold(
            body: SkipTaskDialog(taskTitle: 'Oral Medication'),
          ),
        ),
      );

      // Tap confirm with empty input
      await tester.tap(find.text('Confirm Skip (छोड़ें)'));
      await tester.pump();

      expect(find.text('Reason cannot be empty. (कारण लिखना अनिवार्य है)'), findsOneWidget);
    });

    testWidgets('9. Skip dialog rejects reason shorter than 3 characters', (tester) async {
      await tester.pumpWidget(
        const MaterialApp(
          home: Scaffold(
            body: SkipTaskDialog(taskTitle: 'Oral Medication'),
          ),
        ),
      );

      await tester.enterText(find.byType(TextFormField), 'No');
      await tester.tap(find.text('Confirm Skip (छोड़ें)'));
      await tester.pump();

      expect(find.text('Reason must be at least 3 characters. (कम से कम 3 अक्षर)'), findsOneWidget);
    });

    testWidgets('10. Skip dialog accepts valid justification (>=3 chars)', (tester) async {
      String? returnedReason;

      await tester.pumpWidget(
        MaterialApp(
          home: Builder(
            builder: (context) => ElevatedButton(
              onPressed: () async {
                returnedReason = await SkipTaskDialog.show(
                  context,
                  taskTitle: 'Oral Medication',
                );
              },
              child: const Text('Open'),
            ),
          ),
        ),
      );

      await tester.tap(find.text('Open'));
      await tester.pumpAndSettle();

      await tester.enterText(find.byType(TextFormField), 'Patient asleep peacefully');
      await tester.tap(find.text('Confirm Skip (छोड़ें)'));
      await tester.pumpAndSettle();

      expect(returnedReason, 'Patient asleep peacefully');
    });

    testWidgets('11. Double-submit protection disables button during mutation', (tester) async {
      final pendingTask = CareTask.fromJson(sampleTaskJson);

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: CareTaskCard(
              task: pendingTask,
              isMutating: true,
              onStart: () {},
            ),
          ),
        ),
      );

      expect(find.text('Starting...'), findsOneWidget);
      final button = tester.widget<ElevatedButton>(
        find.byWidgetPredicate((widget) => widget is ElevatedButton),
      );
      expect(button.onPressed, isNull); // Disabled to prevent double submissions
    });
  });

  group('Staff App: Notifier & Error Handling Tests', () {
    test('12. API error 401 is mapped and handled gracefully', () async {
      when(() => mockRepository.getTasks('assign-401'))
          .thenThrow(ServerFailure('Session expired / authentication required. कृपया दोबारा login करें।', 'UNAUTHORIZED'));

      await notifier.loadTasks('assign-401');

      expect(notifier.state.isLoading, isFalse);
      expect(notifier.state.errorMessage, contains('Session expired'));
    });

    test('13. API error 403 (GDA / role capability restriction) is handled gracefully', () async {
      when(() => mockRepository.completeTask(
            assignmentId: 'assign-403',
            taskId: 'task-nurse-only',
            completionNotes: any(named: 'completionNotes'),
          )).thenThrow(ServerFailure('You are not authorized for this task. (केवल अधिकृत स्टाफ ही इसे कर सकते हैं)', 'FORBIDDEN'));

      final success = await notifier.completeTask(
        assignmentId: 'assign-403',
        taskId: 'task-nurse-only',
      );

      expect(success, isFalse);
      expect(notifier.state.isMutating, isFalse);
      expect(notifier.state.errorMessage, contains('not authorized'));
    });

    test('14. API error 404 (assignment or task not found) is handled gracefully', () async {
      when(() => mockRepository.getTasks('assign-404'))
          .thenThrow(ServerFailure('Task or assignment not found. कार्य या असाइनमेंट नहीं मिला।', 'RESOURCE_NOT_FOUND'));

      await notifier.loadTasks('assign-404');

      expect(notifier.state.isLoading, isFalse);
      expect(notifier.state.errorMessage, contains('not found'));
    });

    test('15. API error 409 (task state conflict / double completion) is handled gracefully', () async {
      when(() => mockRepository.completeTask(
            assignmentId: 'assign-409',
            taskId: 'task-already-completed',
            completionNotes: any(named: 'completionNotes'),
          )).thenThrow(ServerFailure('Task state changed. Refresh the task list. कार्य पहले ही पूर्ण हो चुका है।', 'CONFLICT'));

      final success = await notifier.completeTask(
        assignmentId: 'assign-409',
        taskId: 'task-already-completed',
      );

      expect(success, isFalse);
      expect(notifier.state.isMutating, isFalse);
      expect(notifier.state.errorMessage, contains('Task state changed'));
    });
  });
}
