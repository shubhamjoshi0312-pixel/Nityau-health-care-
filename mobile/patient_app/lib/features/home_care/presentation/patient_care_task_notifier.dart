import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../core/errors/failure.dart';
import '../data/home_care_repository.dart';
import '../domain/patient_care_task.dart';
import 'home_care_notifier.dart';

class PatientCareTaskState {
  final bool isLoading;
  final String? errorMessage;
  final PatientCareTaskListData? data;

  const PatientCareTaskState({
    this.isLoading = false,
    this.errorMessage,
    this.data,
  });

  bool get hasData => data != null;
  bool get hasTasks => data != null && data!.tasks.isNotEmpty;

  PatientCareTaskState copyWith({
    bool? isLoading,
    String? errorMessage,
    PatientCareTaskListData? data,
    bool clearError = false,
  }) {
    return PatientCareTaskState(
      isLoading: isLoading ?? this.isLoading,
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
      data: data ?? this.data,
    );
  }
}

class PatientCareTaskNotifier extends StateNotifier<PatientCareTaskState> {
  final IHomeCareRepository _repository;

  PatientCareTaskNotifier(this._repository) : super(const PatientCareTaskState());

  Future<void> loadTasks(String bookingId) async {
    if (bookingId.isEmpty) return;

    state = state.copyWith(isLoading: true, clearError: true);

    try {
      final data = await _repository.getCareTasks(bookingId);
      state = state.copyWith(
        isLoading: false,
        data: data,
        clearError: true,
      );
    } on Failure catch (e) {
      state = state.copyWith(
        isLoading: false,
        errorMessage: e.message,
      );
    } catch (_) {
      state = state.copyWith(
        isLoading: false,
        errorMessage: 'Unable to connect. Internet connection जांचें और दोबारा प्रयास करें।',
      );
    }
  }
}

final patientCareTaskNotifierProvider =
    StateNotifierProvider.family<PatientCareTaskNotifier, PatientCareTaskState, String>(
  (ref, bookingId) {
    final repository = ref.watch(homeCareRepositoryProvider);
    final notifier = PatientCareTaskNotifier(repository);
    notifier.loadTasks(bookingId);
    return notifier;
  },
);
