import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/errors/api_exception.dart';
import '../../../core/errors/failure.dart';
import '../../auth/presentation/auth_notifier.dart';
import '../domain/shift_summary.dart';
import 'shift_summary_api_client.dart';

abstract class IShiftSummaryRepository {
  Future<ShiftSummary?> getSummary(String assignmentId);
  Future<ShiftSummary> submitSummary({
    required String assignmentId,
    required String summary,
    String? handoverNotes,
    String? serviceHighlights,
    String? pendingItems,
  });
  Future<ShiftSummary> finalizeSummary(String assignmentId);
}

class ShiftSummaryRepository implements IShiftSummaryRepository {
  final ShiftSummaryApiClient _apiClient;

  ShiftSummaryRepository(this._apiClient);

  String _mapErrorMessage(ApiException e) {
    if (e.statusCode == 401) {
      return 'Authentication required. कृपया दोबारा लॉगिन करें।';
    } else if (e.statusCode == 403) {
      return 'Authorization failed. आप केवल अपने अधिकृत असाइनमेंट की समरी देख या दर्ज कर सकते हैं।';
    } else if (e.statusCode == 404) {
      return 'Shift summary or assignment record not found.';
    } else if (e.statusCode == 409) {
      return e.message.isNotEmpty
          ? e.message
          : 'A shift summary has already been submitted or finalized for this shift.';
    } else if (e.statusCode == 422) {
      return e.message.isNotEmpty
          ? e.message
          : 'Validation error: कृपया सभी आवश्यक फ़ील्ड्स नियमानुसार भरें।';
    } else if (e.statusCode == 503) {
      return 'Healthcare database service is currently unavailable. कृपया कुछ समय बाद पुनः प्रयास करें।';
    }
    return e.message.isNotEmpty ? e.message : 'An error occurred while processing shift summary.';
  }

  @override
  Future<ShiftSummary?> getSummary(String assignmentId) async {
    try {
      final response = await _apiClient.getSummary(assignmentId);
      if (response.success && response.data != null) {
        return ShiftSummary.fromJson(response.data!);
      }
      return null;
    } on ApiException catch (e) {
      if (e.statusCode == 404) {
        // Not found means summary has not been submitted yet
        return null;
      }
      throw ServerFailure(_mapErrorMessage(e), e.code);
    } catch (e) {
      if (e is Failure) rethrow;
      throw ServerFailure('Unable to connect. Internet connection जांचें और दोबारा प्रयास करें।');
    }
  }

  @override
  Future<ShiftSummary> submitSummary({
    required String assignmentId,
    required String summary,
    String? handoverNotes,
    String? serviceHighlights,
    String? pendingItems,
  }) async {
    try {
      final response = await _apiClient.submitSummary(
        assignmentId: assignmentId,
        summary: summary,
        handoverNotes: handoverNotes,
        serviceHighlights: serviceHighlights,
        pendingItems: pendingItems,
      );
      if (response.success && response.data != null) {
        return ShiftSummary.fromJson(response.data!);
      }
      throw ServerFailure(response.error?.message ?? 'Failed to submit shift summary');
    } on ApiException catch (e) {
      throw ServerFailure(_mapErrorMessage(e), e.code);
    } catch (e) {
      if (e is Failure) rethrow;
      throw ServerFailure('Unable to connect. Internet connection जांचें और दोबारा प्रयास करें।');
    }
  }

  @override
  Future<ShiftSummary> finalizeSummary(String assignmentId) async {
    try {
      final response = await _apiClient.finalizeSummary(assignmentId);
      if (response.success && response.data != null) {
        return ShiftSummary.fromJson(response.data!);
      }
      throw ServerFailure(response.error?.message ?? 'Failed to finalize shift summary');
    } on ApiException catch (e) {
      throw ServerFailure(_mapErrorMessage(e), e.code);
    } catch (e) {
      if (e is Failure) rethrow;
      throw ServerFailure('Unable to connect. Internet connection जांचें और दोबारा प्रयास करें।');
    }
  }
}

final shiftSummaryApiClientProvider = Provider<ShiftSummaryApiClient>((ref) {
  final apiClient = ref.watch(apiClientProvider);
  return ShiftSummaryApiClient(apiClient);
});

final shiftSummaryRepositoryProvider = Provider<IShiftSummaryRepository>((ref) {
  final apiClient = ref.watch(shiftSummaryApiClientProvider);
  return ShiftSummaryRepository(apiClient);
});
