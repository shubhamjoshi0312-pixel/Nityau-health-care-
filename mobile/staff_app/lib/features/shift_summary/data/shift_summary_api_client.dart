import '../../../core/constants/api_constants.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/api_response.dart';

class ShiftSummaryApiClient {
  final ApiClient _client;

  ShiftSummaryApiClient(this._client);

  /// GET /api/v1/staff/home-care/assignments/:id/summary
  Future<ApiResponse<Map<String, dynamic>>> getSummary(String assignmentId) async {
    return _client.get<Map<String, dynamic>>(
      '${ApiConstants.staffAssignments}/$assignmentId/summary',
      fromJson: (json) => json as Map<String, dynamic>,
    );
  }

  /// POST /api/v1/staff/home-care/assignments/:id/summary
  Future<ApiResponse<Map<String, dynamic>>> submitSummary({
    required String assignmentId,
    required String summary,
    String? handoverNotes,
    String? serviceHighlights,
    String? pendingItems,
  }) async {
    final body = <String, dynamic>{
      'summary': summary.trim(),
    };
    if (handoverNotes != null && handoverNotes.trim().isNotEmpty) {
      body['handoverNotes'] = handoverNotes.trim();
    }
    if (serviceHighlights != null && serviceHighlights.trim().isNotEmpty) {
      body['serviceHighlights'] = serviceHighlights.trim();
    }
    if (pendingItems != null && pendingItems.trim().isNotEmpty) {
      body['pendingItems'] = pendingItems.trim();
    }

    return _client.post<Map<String, dynamic>>(
      '${ApiConstants.staffAssignments}/$assignmentId/summary',
      data: body,
      fromJson: (json) => json as Map<String, dynamic>,
    );
  }

  /// POST /api/v1/staff/home-care/assignments/:id/summary/finalize
  Future<ApiResponse<Map<String, dynamic>>> finalizeSummary(String assignmentId) async {
    return _client.post<Map<String, dynamic>>(
      '${ApiConstants.staffAssignments}/$assignmentId/summary/finalize',
      data: {},
      fromJson: (json) => json as Map<String, dynamic>,
    );
  }
}
