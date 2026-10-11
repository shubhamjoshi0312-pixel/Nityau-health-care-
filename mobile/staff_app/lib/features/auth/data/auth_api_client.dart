import '../../../core/constants/api_constants.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/api_response.dart';

class AuthApiClient {
  final ApiClient _client;

  AuthApiClient(this._client);

  Future<ApiResponse<Map<String, dynamic>>> requestOtp({
    required String mobile,
    required String role,
  }) async {
    return _client.post<Map<String, dynamic>>(
      ApiConstants.requestOtp,
      data: {
        'mobile': mobile,
        'role': role,
      },
      fromJson: (json) => json as Map<String, dynamic>,
    );
  }

  Future<ApiResponse<Map<String, dynamic>>> verifyOtp({
    required String mobile,
    required String otp,
  }) async {
    return _client.post<Map<String, dynamic>>(
      ApiConstants.verifyOtp,
      data: {
        'mobile': mobile,
        'otp': otp,
      },
      fromJson: (json) => json as Map<String, dynamic>,
    );
  }
}
