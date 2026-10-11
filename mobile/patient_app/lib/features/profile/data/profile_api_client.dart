import '../../../core/network/api_client.dart';
import '../../../core/network/api_response.dart';

class ProfileApiClient {
  final ApiClient _client;

  ProfileApiClient(this._client);

  /// GET /api/v1/patient/profile - Fetches the authenticated patient profile
  Future<ApiResponse<Map<String, dynamic>>> getProfile() async {
    return _client.get<Map<String, dynamic>>(
      '/patient/profile',
      fromJson: (json) => json as Map<String, dynamic>,
    );
  }

  /// PATCH /api/v1/patient/profile - Updates allowed profile fields
  Future<ApiResponse<Map<String, dynamic>>> updateProfile(Map<String, dynamic> data) async {
    return _client.patch<Map<String, dynamic>>(
      '/patient/profile',
      data: data,
      fromJson: (json) => json as Map<String, dynamic>,
    );
  }

  /// GET /api/v1/patient/profile/completion - Fetches profile completion statistics
  Future<ApiResponse<Map<String, dynamic>>> getCompletion() async {
    return _client.get<Map<String, dynamic>>(
      '/patient/profile/completion',
      fromJson: (json) => json as Map<String, dynamic>,
    );
  }
}
