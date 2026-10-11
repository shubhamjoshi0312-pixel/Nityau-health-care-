import '../../../core/constants/api_constants.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/api_response.dart';

class AttendanceApiClient {
  final ApiClient _client;

  AttendanceApiClient(this._client);

  /// POST /api/v1/staff/home-care/assignments/:id/start-otp/request
  Future<ApiResponse<Map<String, dynamic>>> requestStartOtp(String assignmentId) async {
    return _client.post<Map<String, dynamic>>(
      '${ApiConstants.staffAssignments}/$assignmentId/start-otp/request',
      fromJson: (json) => json as Map<String, dynamic>,
    );
  }

  /// POST /api/v1/staff/home-care/assignments/:id/start-otp/verify
  Future<ApiResponse<Map<String, dynamic>>> verifyStartOtp({
    required String assignmentId,
    required String otp,
  }) async {
    return _client.post<Map<String, dynamic>>(
      '${ApiConstants.staffAssignments}/$assignmentId/start-otp/verify',
      data: {'otp': otp},
      fromJson: (json) => json as Map<String, dynamic>,
    );
  }

  /// POST /api/v1/staff/home-care/assignments/:id/end-otp/request
  Future<ApiResponse<Map<String, dynamic>>> requestEndOtp(String assignmentId) async {
    return _client.post<Map<String, dynamic>>(
      '${ApiConstants.staffAssignments}/$assignmentId/end-otp/request',
      fromJson: (json) => json as Map<String, dynamic>,
    );
  }

  /// POST /api/v1/staff/home-care/assignments/:id/end-otp/verify
  Future<ApiResponse<Map<String, dynamic>>> verifyEndOtp({
    required String assignmentId,
    required String otp,
  }) async {
    return _client.post<Map<String, dynamic>>(
      '${ApiConstants.staffAssignments}/$assignmentId/end-otp/verify',
      data: {'otp': otp},
      fromJson: (json) => json as Map<String, dynamic>,
    );
  }

  /// GET /api/v1/staff/home-care/assignments/:id/attendance
  Future<ApiResponse<Map<String, dynamic>>> getAttendance(String assignmentId) async {
    return _client.get<Map<String, dynamic>>(
      '${ApiConstants.staffAssignments}/$assignmentId/attendance',
      fromJson: (json) => json as Map<String, dynamic>,
    );
  }
}
