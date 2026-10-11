import '../../../core/constants/api_constants.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/api_response.dart';

class CareTaskApiClient {
  final ApiClient _client;

  CareTaskApiClient(this._client);

  /// GET /api/v1/staff/home-care/assignments/:id/tasks
  Future<ApiResponse<Map<String, dynamic>>> getTasks(String assignmentId) async {
    return _client.get<Map<String, dynamic>>(
      '${ApiConstants.staffAssignments}/$assignmentId/tasks',
      fromJson: (json) => json as Map<String, dynamic>,
    );
  }

  /// POST /api/v1/staff/home-care/assignments/:id/tasks/initialize
  Future<ApiResponse<Map<String, dynamic>>> initializeTasks(String assignmentId) async {
    return _client.post<Map<String, dynamic>>(
      '${ApiConstants.staffAssignments}/$assignmentId/tasks/initialize',
      fromJson: (json) => json as Map<String, dynamic>,
    );
  }

  /// POST /api/v1/staff/home-care/assignments/:id/tasks
  Future<ApiResponse<Map<String, dynamic>>> createTask({
    required String assignmentId,
    required Map<String, dynamic> data,
  }) async {
    return _client.post<Map<String, dynamic>>(
      '${ApiConstants.staffAssignments}/$assignmentId/tasks',
      data: data,
      fromJson: (json) => json as Map<String, dynamic>,
    );
  }

  /// PATCH /api/v1/staff/home-care/assignments/:id/tasks/:taskId/status
  Future<ApiResponse<Map<String, dynamic>>> updateTaskStatus({
    required String assignmentId,
    required String taskId,
    required Map<String, dynamic> data,
  }) async {
    return _client.patch<Map<String, dynamic>>(
      '${ApiConstants.staffAssignments}/$assignmentId/tasks/$taskId/status',
      data: data,
      fromJson: (json) => json as Map<String, dynamic>,
    );
  }

  /// POST /api/v1/staff/home-care/assignments/:id/tasks/:taskId/complete
  Future<ApiResponse<Map<String, dynamic>>> completeTask({
    required String assignmentId,
    required String taskId,
    String? completionNotes,
  }) async {
    final body = <String, dynamic>{};
    if (completionNotes != null && completionNotes.trim().isNotEmpty) {
      body['completionNotes'] = completionNotes.trim();
    }

    return _client.post<Map<String, dynamic>>(
      '${ApiConstants.staffAssignments}/$assignmentId/tasks/$taskId/complete',
      data: body,
      fromJson: (json) => json as Map<String, dynamic>,
    );
  }

  /// POST /api/v1/staff/home-care/assignments/:id/tasks/:taskId/skip
  Future<ApiResponse<Map<String, dynamic>>> skipTask({
    required String assignmentId,
    required String taskId,
    required String skippedReason,
  }) async {
    return _client.post<Map<String, dynamic>>(
      '${ApiConstants.staffAssignments}/$assignmentId/tasks/$taskId/skip',
      data: {'skippedReason': skippedReason.trim()},
      fromJson: (json) => json as Map<String, dynamic>,
    );
  }
}
