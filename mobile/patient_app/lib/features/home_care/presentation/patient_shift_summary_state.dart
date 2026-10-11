import '../domain/patient_shift_summary.dart';

class PatientShiftSummaryState {
  final bool isLoading;
  final PatientShiftSummary? summary;
  final String? errorMessage;
  final bool isNotFound;

  const PatientShiftSummaryState({
    this.isLoading = false,
    this.summary,
    this.errorMessage,
    this.isNotFound = false,
  });

  PatientShiftSummaryState copyWith({
    bool? isLoading,
    PatientShiftSummary? summary,
    bool clearSummary = false,
    String? errorMessage,
    bool clearError = false,
    bool? isNotFound,
  }) {
    return PatientShiftSummaryState(
      isLoading: isLoading ?? this.isLoading,
      summary: clearSummary ? null : (summary ?? this.summary),
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
      isNotFound: isNotFound ?? this.isNotFound,
    );
  }
}
