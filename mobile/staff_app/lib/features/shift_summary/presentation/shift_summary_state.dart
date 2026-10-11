import '../domain/shift_summary.dart';

class ShiftSummaryState {
  final bool isLoading;
  final bool isSubmitting;
  final bool isFinalizing;
  final ShiftSummary? summary;
  final String? errorMessage;
  final String? successMessage;
  final bool isConflictError;
  final bool isServerUnavailable;
  final bool isNotFound;

  const ShiftSummaryState({
    this.isLoading = false,
    this.isSubmitting = false,
    this.isFinalizing = false,
    this.summary,
    this.errorMessage,
    this.successMessage,
    this.isConflictError = false,
    this.isServerUnavailable = false,
    this.isNotFound = false,
  });

  ShiftSummaryState copyWith({
    bool? isLoading,
    bool? isSubmitting,
    bool? isFinalizing,
    ShiftSummary? summary,
    bool clearSummary = false,
    String? errorMessage,
    bool clearError = false,
    String? successMessage,
    bool clearSuccess = false,
    bool? isConflictError,
    bool? isServerUnavailable,
    bool? isNotFound,
  }) {
    return ShiftSummaryState(
      isLoading: isLoading ?? this.isLoading,
      isSubmitting: isSubmitting ?? this.isSubmitting,
      isFinalizing: isFinalizing ?? this.isFinalizing,
      summary: clearSummary ? null : (summary ?? this.summary),
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
      successMessage: clearSuccess ? null : (successMessage ?? this.successMessage),
      isConflictError: isConflictError ?? this.isConflictError,
      isServerUnavailable: isServerUnavailable ?? this.isServerUnavailable,
      isNotFound: isNotFound ?? this.isNotFound,
    );
  }
}
