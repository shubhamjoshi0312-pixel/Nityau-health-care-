import '../../../core/constants/api_constants.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/api_response.dart';

class AvailabilityApiClient {
  final ApiClient _client;

  AvailabilityApiClient(this._client);

  Future<ApiResponse<Map<String, dynamic>>> createAvailability({
    required String serviceDate,
    required String shiftType,
    required String serviceType,
  }) async {
    return _client.post<Map<String, dynamic>>(
      ApiConstants.staffAvailability,
      data: {
        'serviceDate': serviceDate,
        'shiftType': shiftType,
        'serviceType': serviceType,
      },
      fromJson: (json) => json as Map<String, dynamic>,
    );
  }

  Future<ApiResponse<List<dynamic>>> listAvailabilities() async {
    return _client.get<List<dynamic>>(
      ApiConstants.staffAvailability,
      fromJson: (json) => json as List<dynamic>,
    );
  }

  Future<ApiResponse<Map<String, dynamic>>> getAvailabilityById(String id) async {
    return _client.get<Map<String, dynamic>>(
      '${ApiConstants.staffAvailability}/$id',
      fromJson: (json) => json as Map<String, dynamic>,
    );
  }

  Future<ApiResponse<Map<String, dynamic>>> cancelAvailability({
    required String id,
    required String reason,
  }) async {
    return _client.post<Map<String, dynamic>>(
      '${ApiConstants.staffAvailability}/$id/cancel',
      data: {'reason': reason},
      fromJson: (json) => json as Map<String, dynamic>,
    );
  }
}
