import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/errors/api_exception.dart';
import '../../../core/errors/failure.dart';
import '../../auth/presentation/auth_notifier.dart';
import '../domain/care_task.dart';
import 'care_task_api_client.dart';

abstract class ICareTaskRepository {
  Future<CareTaskListData> getTasks(String assignmentId);
  Future<CareTaskListData> initializeTasks(String assignmentId);
  Future<CareTask> createTask({
    required String assignmentId,
    required String title,
    String? description,
    CareTaskCategory? category,
    CareTaskPriority? priority,
    bool? requiresNurse,
    String? scheduledTime,
  });
  Future<CareTask> updateTaskStatus({
    required String assignmentId,
    required String taskId,
    required CareTaskStatus status,
    String? completionNotes,
    String? skippedReason,
  });
  Future<CareTask> completeTask({
    required String assignmentId,
    required String taskId,
    String? completionNotes,
  });
  Future<CareTask> skipTask({
    required String assignmentId,
    required String taskId,
    required String skippedReason,
  });
}

class CareTaskRepository implements ICareTaskRepository {
  final CareTaskApiClient _apiClient;

  CareTaskRepository(this._apiClient);

  String _mapErrorMessage(ApiException e) {
    if (e.statusCode == 401) {
      return 'Session expired / authentication required. कृपया दोबारा login करें।';
    }
    if (e.statusCode == 403) {
      return 'You are not authorized for this task. (केवल अधिकृत स्टाफ ही इसे कर सकते हैं)';
    }
    if (e.statusCode == 404) {
      return 'Task or assignment not found. कार्य या असाइनमेंट नहीं मिला।';
    }
    if (e.statusCode == 409) {
      return 'Task state changed. Refresh the task list. कार्य पहले ही पूर्ण हो चुका है।';
    }
    if (e.statusCode == 422) {
      return 'Invalid task data. कृपया जानकारी जांचें (कारण कम से कम 3 अक्षरों का होना चाहिए)।';
    }
    final code = e.statusCode;
    if (code != null && code >= 500) {
      return 'Server error. सेवा अभी उपलब्ध नहीं है, कृपया थोड़ी देर बाद प्रयास करें।';
    }
    return e.message;
  }

  @override
  Future<CareTaskListData> getTasks(String assignmentId) async {
    try {
      final response = await _apiClient.getTasks(assignmentId);
      if (response.success && response.data != null) {
        return CareTaskListData.fromJson(response.data!);
      }
      throw ServerFailure(response.error?.message ?? 'Failed to load care tasks');
    } on ApiException catch (e) {
      throw ServerFailure(_mapErrorMessage(e), e.code);
    } catch (e) {
      if (e is Failure) rethrow;
      throw ServerFailure('Unable to connect. Internet connection जांचें और दोबारा प्रयास करें।');
    }
  }

  @override
  Future<CareTaskListData> initializeTasks(String assignmentId) async {
    try {
      final response = await _apiClient.initializeTasks(assignmentId);
      if (response.success && response.data != null) {
        return CareTaskListData.fromJson(response.data!);
      }
      throw ServerFailure(response.error?.message ?? 'Failed to initialize default tasks');
    } on ApiException catch (e) {
      throw ServerFailure(_mapErrorMessage(e), e.code);
    } catch (e) {
      if (e is Failure) rethrow;
      throw ServerFailure('Unable to connect. Internet connection जांचें और दोबारा प्रयास करें।');
    }
  }

  @override
  Future<CareTask> createTask({
    required String assignmentId,
    required String title,
    String? description,
    CareTaskCategory? category,
    CareTaskPriority? priority,
    bool? requiresNurse,
    String? scheduledTime,
  }) async {
    try {
      final body = <String, dynamic>{
        'title': title.trim(),
      };
      if (description != null && description.trim().isNotEmpty) {
        body['description'] = description.trim();
      }
      if (category != null) {
        body['category'] = category.name.toUpperCase();
      }
      if (priority != null) {
        body['priority'] = priority.name.toUpperCase();
      }
      if (requiresNurse != null) {
        body['requiresNurse'] = requiresNurse;
      }
      if (scheduledTime != null && scheduledTime.trim().isNotEmpty) {
        body['scheduledTime'] = scheduledTime.trim();
      }

      final response = await _apiClient.createTask(
        assignmentId: assignmentId,
        data: body,
      );
      if (response.success && response.data != null) {
        return CareTask.fromJson(response.data!);
      }
      throw ServerFailure(response.error?.message ?? 'Failed to create care task');
    } on ApiException catch (e) {
      throw ServerFailure(_mapErrorMessage(e), e.code);
    } catch (e) {
      if (e is Failure) rethrow;
      throw ServerFailure('Unable to connect. Internet connection जांचें और दोबारा प्रयास करें।');
    }
  }

  @override
  Future<CareTask> updateTaskStatus({
    required String assignmentId,
    required String taskId,
    required CareTaskStatus status,
    String? completionNotes,
    String? skippedReason,
  }) async {
    try {
      final body = <String, dynamic>{
        'status': status.toServerString(),
      };
      if (completionNotes != null && completionNotes.trim().isNotEmpty) {
        body['completionNotes'] = completionNotes.trim();
      }
      if (skippedReason != null && skippedReason.trim().isNotEmpty) {
        body['skippedReason'] = skippedReason.trim();
      }

      final response = await _apiClient.updateTaskStatus(
        assignmentId: assignmentId,
        taskId: taskId,
        data: body,
      );
      if (response.success && response.data != null) {
        return CareTask.fromJson(response.data!);
      }
      throw ServerFailure(response.error?.message ?? 'Failed to update task status');
    } on ApiException catch (e) {
      throw ServerFailure(_mapErrorMessage(e), e.code);
    } catch (e) {
      if (e is Failure) rethrow;
      throw ServerFailure('Unable to connect. Internet connection जांचें और दोबारा प्रयास करें।');
    }
  }

  @override
  Future<CareTask> completeTask({
    required String assignmentId,
    required String taskId,
    String? completionNotes,
  }) async {
    try {
      final response = await _apiClient.completeTask(
        assignmentId: assignmentId,
        taskId: taskId,
        completionNotes: completionNotes,
      );
      if (response.success && response.data != null) {
        return CareTask.fromJson(response.data!);
      }
      throw ServerFailure(response.error?.message ?? 'Failed to complete task');
    } on ApiException catch (e) {
      throw ServerFailure(_mapErrorMessage(e), e.code);
    } catch (e) {
      if (e is Failure) rethrow;
      throw ServerFailure('Unable to connect. Internet connection जांचें और दोबारा प्रयास करें।');
    }
  }

  @override
  Future<CareTask> skipTask({
    required String assignmentId,
    required String taskId,
    required String skippedReason,
  }) async {
    try {
      final response = await _apiClient.skipTask(
        assignmentId: assignmentId,
        taskId: taskId,
        skippedReason: skippedReason,
      );
      if (response.success && response.data != null) {
        return CareTask.fromJson(response.data!);
      }
      throw ServerFailure(response.error?.message ?? 'Failed to skip task');
    } on ApiException catch (e) {
      throw ServerFailure(_mapErrorMessage(e), e.code);
    } catch (e) {
      if (e is Failure) rethrow;
      throw ServerFailure('Unable to connect. Internet connection जांचें और दोबारा प्रयास करें।');
    }
  }
}

final careTaskApiClientProvider = Provider<CareTaskApiClient>((ref) {
  final apiClient = ref.watch(apiClientProvider);
  return CareTaskApiClient(apiClient);
});

final careTaskRepositoryProvider = Provider<ICareTaskRepository>((ref) {
  final apiClient = ref.watch(careTaskApiClientProvider);
  return CareTaskRepository(apiClient);
});
