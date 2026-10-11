import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../data/assignments_repository.dart';
import '../domain/staff_assignment.dart';

class AssignmentsState {
  final List<StaffAssignment> assignments;
  final bool isLoading;
  final bool isActionInProgress;
  final String? errorMessage;
  final String? successMessage;

  const AssignmentsState({
    this.assignments = const [],
    this.isLoading = false,
    this.isActionInProgress = false,
    this.errorMessage,
    this.successMessage,
  });

  AssignmentsState copyWith({
    List<StaffAssignment>? assignments,
    bool? isLoading,
    bool? isActionInProgress,
    String? errorMessage,
    String? successMessage,
    bool clearError = false,
    bool clearSuccess = false,
  }) {
    return AssignmentsState(
      assignments: assignments ?? this.assignments,
      isLoading: isLoading ?? this.isLoading,
      isActionInProgress: isActionInProgress ?? this.isActionInProgress,
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
      successMessage: clearSuccess ? null : (successMessage ?? this.successMessage),
    );
  }
}

class AssignmentsNotifier extends StateNotifier<AssignmentsState> {
  final IAssignmentsRepository _repository;

  AssignmentsNotifier(this._repository) : super(const AssignmentsState()) {
    loadAssignments();
  }

  Future<void> loadAssignments({String? status}) async {
    state = state.copyWith(isLoading: true, clearError: true, clearSuccess: true);
    try {
      final list = await _repository.listAssignments(status: status);
      state = state.copyWith(
        isLoading: false,
        assignments: list,
      );
    } catch (e) {
      state = state.copyWith(
        isLoading: false,
        errorMessage: e.toString().replaceFirst('Exception: ', ''),
      );
    }
  }

  Future<bool> acceptAssignment(String id) async {
    state = state.copyWith(isActionInProgress: true, clearError: true, clearSuccess: true);
    try {
      final updated = await _repository.acceptAssignment(id);
      final updatedList = state.assignments.map((a) => a.id == id ? updated : a).toList();
      state = state.copyWith(
        isActionInProgress: false,
        assignments: updatedList,
        successMessage: 'Assignment offer accepted successfully!',
      );
      return true;
    } catch (e) {
      state = state.copyWith(
        isActionInProgress: false,
        errorMessage: e.toString().replaceFirst('Exception: ', ''),
      );
      return false;
    }
  }

  Future<bool> rejectAssignment(String id, String rejectionReason) async {
    state = state.copyWith(isActionInProgress: true, clearError: true, clearSuccess: true);
    try {
      final updated = await _repository.rejectAssignment(
        id: id,
        rejectionReason: rejectionReason,
      );
      final updatedList = state.assignments.map((a) => a.id == id ? updated : a).toList();
      state = state.copyWith(
        isActionInProgress: false,
        assignments: updatedList,
        successMessage: 'Assignment offer rejected.',
      );
      return true;
    } catch (e) {
      state = state.copyWith(
        isActionInProgress: false,
        errorMessage: e.toString().replaceFirst('Exception: ', ''),
      );
      return false;
    }
  }
}

final assignmentsNotifierProvider =
    StateNotifierProvider<AssignmentsNotifier, AssignmentsState>((ref) {
  final repository = ref.watch(assignmentsRepositoryProvider);
  return AssignmentsNotifier(repository);
});
