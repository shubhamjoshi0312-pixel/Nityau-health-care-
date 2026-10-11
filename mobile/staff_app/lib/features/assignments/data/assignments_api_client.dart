import '../../../core/constants/api_constants.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/api_response.dart';

class AssignmentsApiClient {
  final ApiClient _client;

  AssignmentsApiClient(this._client);

  Future<ApiResponse<List<dynamic>>> listAssignments({String? status}) async {
    final queryParams = status != null ? {'status': status} : null;
    return _client.get<List<dynamic>>(
      ApiConstants.staffAssignments,
      queryParameters: queryParams,
      fromJson: (json) => json as List<dynamic>,
    );
  }

  Future<ApiResponse<Map<String, dynamic>>> getAssignmentById(String id) async {
    return _client.get<Map<String, dynamic>>(
      '${ApiConstants.staffAssignments}/$id',
      fromJson: (json) => json as Map<String, dynamic>,
    );
  }

  Future<ApiResponse<Map<String, dynamic>>> acceptAssignment(String id) async {
    return _client.post<Map<String, dynamic>>(
      '${ApiConstants.staffAssignments}/$id/accept',
      fromJson: (json) => json as Map<String, dynamic>,
    );
  }

  Future<ApiResponse<Map<String, dynamic>>> rejectAssignment({
    required String id,
    required String rejectionReason,
  }) async {
    return _client.post<Map<String, dynamic>>(
      '${ApiConstants.staffAssignments}/$id/reject',
      data: {'rejectionReason': rejectionReason},
      fromJson: (json) => json as Map<String, dynamic>,
    );
  }
}
