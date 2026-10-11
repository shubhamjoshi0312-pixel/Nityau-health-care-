import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/errors/failure.dart';
import '../data/care_task_repository.dart';
import '../domain/care_task.dart';
import 'care_task_state.dart';

class CareTaskNotifier extends StateNotifier<CareTaskState> {
  final ICareTaskRepository _repository;

  CareTaskNotifier(this._repository) : super(const CareTaskState());

  void setFilter(CareTaskStatus? status) {
    if (state.filterStatus == status) {
      state = state.copyWith(clearFilter: true);
    } else {
      state = state.copyWith(filterStatus: status);
    }
  }

  void clearMessages() {
    state = state.copyWith(clearError: true, clearSuccess: true);
  }

  Future<void> loadTasks(String assignmentId, {bool isRefresh = false}) async {
    if (assignmentId.isEmpty) return;

    if (isRefresh) {
      state = state.copyWith(isRefreshing: true, clearError: true, clearSuccess: true);
    } else {
      state = state.copyWith(isLoading: true, clearError: true, clearSuccess: true);
    }

    try {
      final data = await _repository.getTasks(assignmentId);
      state = state.copyWith(
        isLoading: false,
        isRefreshing: false,
        data: data,
        clearError: true,
      );
    } on Failure catch (e) {
      state = state.copyWith(
        isLoading: false,
        isRefreshing: false,
        errorMessage: e.message,
      );
    } catch (_) {
      state = state.copyWith(
        isLoading: false,
        isRefreshing: false,
        errorMessage: 'Unable to connect. Internet connection जांचें और दोबारा प्रयास करें।',
      );
    }
  }

  Future<void> initializeDefaultTasks(String assignmentId) async {
    if (state.isMutating || assignmentId.isEmpty) return;

    state = state.copyWith(isMutating: true, clearError: true, clearSuccess: true);

    try {
      final data = await _repository.initializeTasks(assignmentId);
      state = state.copyWith(
        isMutating: false,
        data: data,
        successMessage: 'Default tasks initialized successfully. (मानक कार्य सूची जोड़ी गई)',
      );
    } on Failure catch (e) {
      state = state.copyWith(
        isMutating: false,
        errorMessage: e.message,
      );
    } catch (_) {
      state = state.copyWith(
        isMutating: false,
        errorMessage: 'Unable to connect. Internet connection जांचें और दोबारा प्रयास करें।',
      );
    }
  }

  Future<bool> startTask({
    required String assignmentId,
    required String taskId,
  }) async {
    // Double submission / double tap protection
    if (state.isMutating) return false;

    state = state.copyWith(
      isMutating: true,
      mutatingTaskId: taskId,
      clearError: true,
      clearSuccess: true,
    );

    try {
      await _repository.updateTaskStatus(
        assignmentId: assignmentId,
        taskId: taskId,
        status: CareTaskStatus.inProgress,
      );

      // Refresh authoritative state from server
      final freshData = await _repository.getTasks(assignmentId);

      state = state.copyWith(
        isMutating: false,
        clearMutatingTask: true,
        data: freshData,
        successMessage: 'Task started. (कार्य प्रारंभ किया गया)',
      );
      return true;
    } on Failure catch (e) {
      state = state.copyWith(
        isMutating: false,
        clearMutatingTask: true,
        errorMessage: e.message,
      );
      return false;
    } catch (_) {
      state = state.copyWith(
        isMutating: false,
        clearMutatingTask: true,
        errorMessage: 'Unable to connect. Internet connection जांचें और दोबारा प्रयास करें।',
      );
      return false;
    }
  }

  Future<bool> completeTask({
    required String assignmentId,
    required String taskId,
    String? completionNotes,
  }) async {
    // Double submission / double tap protection
    if (state.isMutating) return false;

    state = state.copyWith(
      isMutating: true,
      mutatingTaskId: taskId,
      clearError: true,
      clearSuccess: true,
    );

    try {
      await _repository.completeTask(
        assignmentId: assignmentId,
        taskId: taskId,
        completionNotes: completionNotes,
      );

      // Refresh authoritative state from server
      final freshData = await _repository.getTasks(assignmentId);

      state = state.copyWith(
        isMutating: false,
        clearMutatingTask: true,
        data: freshData,
        successMessage: 'Task marked as completed. (कार्य सफलतापूर्वक संपन्न)',
      );
      return true;
    } on Failure catch (e) {
      state = state.copyWith(
        isMutating: false,
        clearMutatingTask: true,
        errorMessage: e.message,
      );
      return false;
    } catch (_) {
      state = state.copyWith(
        isMutating: false,
        clearMutatingTask: true,
        errorMessage: 'Unable to connect. Internet connection जांचें और दोबारा प्रयास करें।',
      );
      return false;
    }
  }

  Future<bool> skipTask({
    required String assignmentId,
    required String taskId,
    required String skippedReason,
  }) async {
    // Double submission / double tap protection
    if (state.isMutating) return false;

    final trimmed = skippedReason.trim();
    if (trimmed.length < 3) {
      state = state.copyWith(
        errorMessage: 'Reason for skipping must be at least 3 characters. (कारण कम से कम 3 अक्षरों का होना चाहिए)',
      );
      return false;
    }

    state = state.copyWith(
      isMutating: true,
      mutatingTaskId: taskId,
      clearError: true,
      clearSuccess: true,
    );

    try {
      await _repository.skipTask(
        assignmentId: assignmentId,
        taskId: taskId,
        skippedReason: trimmed,
      );

      // Refresh authoritative state from server
      final freshData = await _repository.getTasks(assignmentId);

      state = state.copyWith(
        isMutating: false,
        clearMutatingTask: true,
        data: freshData,
        successMessage: 'Task marked as skipped. (कार्य छोड़ा गया)',
      );
      return true;
    } on Failure catch (e) {
      state = state.copyWith(
        isMutating: false,
        clearMutatingTask: true,
        errorMessage: e.message,
      );
      return false;
    } catch (_) {
      state = state.copyWith(
        isMutating: false,
        clearMutatingTask: true,
        errorMessage: 'Unable to connect. Internet connection जांचें और दोबारा प्रयास करें।',
      );
      return false;
    }
  }
}

final careTaskNotifierProvider =
    StateNotifierProvider.family<CareTaskNotifier, CareTaskState, String>(
  (ref, assignmentId) {
    final repository = ref.watch(careTaskRepositoryProvider);
    final notifier = CareTaskNotifier(repository);
    notifier.loadTasks(assignmentId);
    return notifier;
  },
);
