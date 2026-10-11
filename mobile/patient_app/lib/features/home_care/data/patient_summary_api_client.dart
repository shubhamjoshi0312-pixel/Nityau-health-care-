import '../../../core/constants/api_constants.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/api_response.dart';

class PatientSummaryApiClient {
  final ApiClient _client;

  PatientSummaryApiClient(this._client);

  /// GET /api/v1/patient/home-care/bookings/:id/summary
  /// Returns shift summary for patient's booking. Server verifies patient ownership.
  Future<ApiResponse<Map<String, dynamic>>> getSummary(String bookingIdOrRef) async {
    return _client.get<Map<String, dynamic>>(
      '${ApiConstants.homeCareBookings}/$bookingIdOrRef/summary',
      fromJson: (json) => json as Map<String, dynamic>,
    );
  }
}
