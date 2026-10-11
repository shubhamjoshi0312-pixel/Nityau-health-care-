import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/errors/failure.dart';
import '../data/shift_summary_repository.dart';
import 'shift_summary_state.dart';

class ShiftSummaryNotifier extends StateNotifier<ShiftSummaryState> {
  final IShiftSummaryRepository _repository;

  ShiftSummaryNotifier(this._repository) : super(const ShiftSummaryState());

  void clearMessages() {
    state = state.copyWith(clearError: true, clearSuccess: true);
  }

  Future<void> loadSummary(String assignmentId) async {
    if (assignmentId.isEmpty) return;

    state = state.copyWith(
      isLoading: true,
      clearError: true,
      clearSuccess: true,
      isConflictError: false,
      isServerUnavailable: false,
      isNotFound: false,
    );

    try {
      final summary = await _repository.getSummary(assignmentId);
      state = state.copyWith(
        isLoading: false,
        summary: summary,
        isNotFound: summary == null,
        clearError: true,
      );
    } on Failure catch (e) {
      final is503 = e.code == 'DATABASE_UNAVAILABLE';
      final is409 = e.code == 'CONFLICT';
      state = state.copyWith(
        isLoading: false,
        errorMessage: e.message,
        isServerUnavailable: is503,
        isConflictError: is409,
      );
    } catch (_) {
      state = state.copyWith(
        isLoading: false,
        errorMessage: 'Unable to connect. Internet connection जांचें और दोबारा प्रयास करें।',
      );
    }
  }

  Future<bool> submitSummary({
    required String assignmentId,
    required String summary,
    String? handoverNotes,
    String? serviceHighlights,
    String? pendingItems,
  }) async {
    if (state.isSubmitting || assignmentId.isEmpty) return false;

    // Validate length rules before submitting
    final trimmedSummary = summary.trim();
    if (trimmedSummary.length < 5) {
      state = state.copyWith(
        errorMessage: 'Summary must be at least 5 characters. (सारांश कम से कम 5 अक्षरों का होना चाहिए)',
      );
      return false;
    }
    if (trimmedSummary.length > 2000) {
      state = state.copyWith(
        errorMessage: 'Summary cannot exceed 2000 characters. (सारांश अधिकतम 2000 अक्षरों का हो सकता है)',
      );
      return false;
    }
    if (handoverNotes != null && handoverNotes.trim().length > 2000) {
      state = state.copyWith(
        errorMessage: 'Handover notes cannot exceed 2000 characters. (हैंडओवर नोट्स अधिकतम 2000 अक्षरों के हो सकते हैं)',
      );
      return false;
    }
    if (serviceHighlights != null && serviceHighlights.trim().length > 1000) {
      state = state.copyWith(
        errorMessage: 'Service highlights cannot exceed 1000 characters. (सेवा मुख्य बिंदु अधिकतम 1000 अक्षरों के हो सकते हैं)',
      );
      return false;
    }
    if (pendingItems != null && pendingItems.trim().length > 1000) {
      state = state.copyWith(
        errorMessage: 'Pending items cannot exceed 1000 characters. (लंबित बिंदु अधिकतम 1000 अक्षरों के हो सकते हैं)',
      );
      return false;
    }

    state = state.copyWith(
      isSubmitting: true,
      clearError: true,
      clearSuccess: true,
      isConflictError: false,
      isServerUnavailable: false,
    );

    try {
      final result = await _repository.submitSummary(
        assignmentId: assignmentId,
        summary: trimmedSummary,
        handoverNotes: handoverNotes,
        serviceHighlights: serviceHighlights,
        pendingItems: pendingItems,
      );

      state = state.copyWith(
        isSubmitting: false,
        summary: result,
        isNotFound: false,
        successMessage: 'Shift handover summary submitted successfully. (शिफ्ट सारांश सफलतापूर्वक दर्ज हुआ)',
      );
      return true;
    } on Failure catch (e) {
      final is409 = e.code == 'CONFLICT' || e.message.contains('already been submitted');
      final is503 = e.code == 'DATABASE_UNAVAILABLE';
      state = state.copyWith(
        isSubmitting: false,
        errorMessage: e.message,
        isConflictError: is409,
        isServerUnavailable: is503,
      );
      return false;
    } catch (_) {
      state = state.copyWith(
        isSubmitting: false,
        errorMessage: 'Unable to connect. Internet connection जांचें और दोबारा प्रयास करें।',
      );
      return false;
    }
  }

  Future<bool> finalizeSummary(String assignmentId) async {
    if (state.isFinalizing || assignmentId.isEmpty) return false;

    state = state.copyWith(
      isFinalizing: true,
      clearError: true,
      clearSuccess: true,
      isConflictError: false,
      isServerUnavailable: false,
    );

    try {
      final result = await _repository.finalizeSummary(assignmentId);

      state = state.copyWith(
        isFinalizing: false,
        summary: result,
        successMessage: 'Shift summary finalized. This medical record is now permanently immutable. (समरी अंतिम रूप से सुरक्षित की गई)',
      );
      return true;
    } on Failure catch (e) {
      final is409 = e.code == 'CONFLICT' || e.message.contains('already finalized');
      final is503 = e.code == 'DATABASE_UNAVAILABLE';
      state = state.copyWith(
        isFinalizing: false,
        errorMessage: e.message,
        isConflictError: is409,
        isServerUnavailable: is503,
      );
      return false;
    } catch (_) {
      state = state.copyWith(
        isFinalizing: false,
        errorMessage: 'Unable to connect. Internet connection जांचें और दोबारा प्रयास करें।',
      );
      return false;
    }
  }
}

final shiftSummaryNotifierProvider =
    StateNotifierProvider.family<ShiftSummaryNotifier, ShiftSummaryState, String>(
  (ref, assignmentId) {
    final repository = ref.watch(shiftSummaryRepositoryProvider);
    final notifier = ShiftSummaryNotifier(repository);
    notifier.loadSummary(assignmentId);
    return notifier;
  },
);
