import '../domain/care_task.dart';

class CareTaskState {
  final bool isLoading;
  final bool isRefreshing;
  final bool isMutating;
  final String? mutatingTaskId;
  final String? errorMessage;
  final String? successMessage;
  final CareTaskListData? data;
  final CareTaskStatus? filterStatus;

  const CareTaskState({
    this.isLoading = false,
    this.isRefreshing = false,
    this.isMutating = false,
    this.mutatingTaskId,
    this.errorMessage,
    this.successMessage,
    this.data,
    this.filterStatus,
  });

  bool get hasData => data != null;
  bool get hasTasks => data != null && data!.tasks.isNotEmpty;

  List<CareTask> get filteredTasks {
    if (data == null) return [];
    if (filterStatus == null) return data!.tasks;
    return data!.tasks.where((t) => t.status == filterStatus).toList();
  }

  CareTaskState copyWith({
    bool? isLoading,
    bool? isRefreshing,
    bool? isMutating,
    String? mutatingTaskId,
    String? errorMessage,
    String? successMessage,
    CareTaskListData? data,
    CareTaskStatus? filterStatus,
    bool clearMutatingTask = false,
    bool clearError = false,
    bool clearSuccess = false,
    bool clearFilter = false,
  }) {
    return CareTaskState(
      isLoading: isLoading ?? this.isLoading,
      isRefreshing: isRefreshing ?? this.isRefreshing,
      isMutating: isMutating ?? this.isMutating,
      mutatingTaskId: clearMutatingTask ? null : (mutatingTaskId ?? this.mutatingTaskId),
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
      successMessage: clearSuccess ? null : (successMessage ?? this.successMessage),
      data: data ?? this.data,
      filterStatus: clearFilter ? null : (filterStatus ?? this.filterStatus),
    );
  }
}
