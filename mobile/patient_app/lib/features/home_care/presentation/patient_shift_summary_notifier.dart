import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/errors/failure.dart';
import '../data/patient_summary_repository.dart';
import 'patient_shift_summary_state.dart';

class PatientShiftSummaryNotifier extends StateNotifier<PatientShiftSummaryState> {
  final IPatientSummaryRepository _repository;

  PatientShiftSummaryNotifier(this._repository) : super(const PatientShiftSummaryState());

  Future<void> loadSummary(String bookingIdOrRef) async {
    if (bookingIdOrRef.isEmpty) return;

    state = state.copyWith(
      isLoading: true,
      clearError: true,
      isNotFound: false,
    );

    try {
      final summary = await _repository.getSummary(bookingIdOrRef);
      state = state.copyWith(
        isLoading: false,
        summary: summary,
        isNotFound: summary == null,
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
        errorMessage: 'Internet connection जांचें और दोबारा प्रयास करें।',
      );
    }
  }
}

final patientShiftSummaryNotifierProvider =
    StateNotifierProvider.family<PatientShiftSummaryNotifier, PatientShiftSummaryState, String>(
  (ref, bookingIdOrRef) {
    final repository = ref.watch(patientSummaryRepositoryProvider);
    final notifier = PatientShiftSummaryNotifier(repository);
    notifier.loadSummary(bookingIdOrRef);
    return notifier;
  },
);
