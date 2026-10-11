import '../../../core/constants/api_constants.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/api_response.dart';

class HomeCareApiClient {
  final ApiClient _client;

  HomeCareApiClient(this._client);

  /// POST /api/v1/patient/home-care/bookings - Create new home care booking request
  Future<ApiResponse<Map<String, dynamic>>> createBooking(Map<String, dynamic> data) async {
    return _client.post<Map<String, dynamic>>(
      ApiConstants.homeCareBookings,
      data: data,
      fromJson: (json) => json as Map<String, dynamic>,
    );
  }

  /// GET /api/v1/patient/home-care/bookings - List patient's home care bookings
  Future<ApiResponse<List<dynamic>>> getBookings() async {
    return _client.get<List<dynamic>>(
      ApiConstants.homeCareBookings,
      fromJson: (json) => json as List<dynamic>,
    );
  }

  /// GET /api/v1/patient/home-care/bookings/:id - Single booking details
  Future<ApiResponse<Map<String, dynamic>>> getBooking(String id) async {
    return _client.get<Map<String, dynamic>>(
      '${ApiConstants.homeCareBookings}/$id',
      fromJson: (json) => json as Map<String, dynamic>,
    );
  }

  /// POST /api/v1/patient/home-care/bookings/:id/cancel - Cancel booking with reason
  Future<ApiResponse<Map<String, dynamic>>> cancelBooking(String id, String reason) async {
    return _client.post<Map<String, dynamic>>(
      '${ApiConstants.homeCareBookings}/$id/cancel',
      data: {'reason': reason},
      fromJson: (json) => json as Map<String, dynamic>,
    );
  }

  /// GET /api/v1/patient/home-care/bookings/:id/shift-otp - Active shift verification OTP
  Future<ApiResponse<Map<String, dynamic>>> getShiftOtp(String id) async {
    return _client.get<Map<String, dynamic>>(
      '${ApiConstants.homeCareBookings}/$id/shift-otp',
      fromJson: (json) => json as Map<String, dynamic>,
    );
  }

  /// GET /api/v1/patient/home-care/bookings/:id/tasks - Patient read-only care tasks
  Future<ApiResponse<Map<String, dynamic>>> getCareTasks(String bookingId) async {
    return _client.get<Map<String, dynamic>>(
      '${ApiConstants.homeCareBookings}/$bookingId/tasks',
      fromJson: (json) => json as Map<String, dynamic>,
    );
  }
}
