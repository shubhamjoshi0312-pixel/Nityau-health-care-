import '../../../core/errors/api_exception.dart';
import '../../../core/errors/failure.dart';
import '../domain/home_care_booking.dart';
import '../domain/patient_care_task.dart';
import '../domain/patient_shift_otp.dart';
import 'home_care_api_client.dart';

abstract class IHomeCareRepository {
  Future<HomeCareBooking> createBooking(Map<String, dynamic> data);
  Future<List<HomeCareBooking>> getBookings();
  Future<HomeCareBooking> getBooking(String id);
  Future<HomeCareBooking> cancelBooking(String id, String reason);
  Future<PatientShiftOtp> getShiftOtp(String id);
  Future<PatientCareTaskListData> getCareTasks(String bookingId);
}

class HomeCareRepository implements IHomeCareRepository {
  final HomeCareApiClient _apiClient;

  HomeCareRepository(this._apiClient);

  @override
  Future<HomeCareBooking> createBooking(Map<String, dynamic> data) async {
    try {
      final res = await _apiClient.createBooking(data);
      if (res.success && res.data != null) {
        return HomeCareBooking.fromJson(res.data!);
      }
      throw ServerFailure(res.error?.message ?? 'Failed to create home care booking');
    } on ApiException catch (e) {
      throw ServerFailure(e.message, e.code);
    } catch (e) {
      if (e is Failure) rethrow;
      throw ServerFailure(e.toString());
    }
  }

  @override
  Future<List<HomeCareBooking>> getBookings() async {
    try {
      final res = await _apiClient.getBookings();
      if (res.success && res.data != null) {
        return res.data!.map((item) => HomeCareBooking.fromJson(item as Map<String, dynamic>)).toList();
      }
      throw ServerFailure(res.error?.message ?? 'Failed to retrieve home care bookings');
    } on ApiException catch (e) {
      throw ServerFailure(e.message, e.code);
    } catch (e) {
      if (e is Failure) rethrow;
      throw ServerFailure(e.toString());
    }
  }

  @override
  Future<HomeCareBooking> getBooking(String id) async {
    try {
      final res = await _apiClient.getBooking(id);
      if (res.success && res.data != null) {
        return HomeCareBooking.fromJson(res.data!);
      }
      throw ServerFailure(res.error?.message ?? 'Failed to retrieve booking details');
    } on ApiException catch (e) {
      throw ServerFailure(e.message, e.code);
    } catch (e) {
      if (e is Failure) rethrow;
      throw ServerFailure(e.toString());
    }
  }

  @override
  Future<HomeCareBooking> cancelBooking(String id, String reason) async {
    try {
      final res = await _apiClient.cancelBooking(id, reason);
      if (res.success && res.data != null) {
        return HomeCareBooking.fromJson(res.data!);
      }
      throw ServerFailure(res.error?.message ?? 'Failed to cancel booking');
    } on ApiException catch (e) {
      throw ServerFailure(e.message, e.code);
    } catch (e) {
      if (e is Failure) rethrow;
      throw ServerFailure(e.toString());
    }
  }

  @override
  Future<PatientShiftOtp> getShiftOtp(String id) async {
    try {
      final res = await _apiClient.getShiftOtp(id);
      if (res.success && res.data != null) {
        return PatientShiftOtp.fromJson(res.data!);
      }
      throw ServerFailure(res.error?.message ?? 'Shift OTP उपलब्ध नहीं है');
    } on ApiException catch (e) {
      if (e.statusCode == 404) {
        throw ServerFailure(
          'नया OTP उपलब्ध नहीं है। कृपया Staff से दोबारा OTP request करने को कहें।',
          e.code,
        );
      }
      if (e.statusCode == 401) {
        throw ServerFailure('Session समाप्त हो गया है। कृपया दोबारा login करें।', e.code);
      }
      if (e.statusCode == 403) {
        throw ServerFailure('आपको इस booking के OTP को देखने की अनुमति नहीं है।', e.code);
      }
      throw ServerFailure(e.message, e.code);
    } catch (e) {
      if (e is Failure) rethrow;
      throw ServerFailure('Internet connection जांचें और दोबारा प्रयास करें।');
    }
  }

  @override
  Future<PatientCareTaskListData> getCareTasks(String bookingId) async {
    try {
      final res = await _apiClient.getCareTasks(bookingId);
      if (res.success && res.data != null) {
        return PatientCareTaskListData.fromJson(res.data!);
      }
      throw ServerFailure(res.error?.message ?? 'Care tasks not available');
    } on ApiException catch (e) {
      if (e.statusCode == 404) {
        throw ServerFailure(
          'इस booking के लिए कार्य सूची उपलब्ध नहीं है।',
          e.code,
        );
      }
      if (e.statusCode == 401) {
        throw ServerFailure('Session समाप्त हो गया है। कृपया दोबारा login करें।', e.code);
      }
      if (e.statusCode == 403) {
        throw ServerFailure('आपको इस booking की कार्य सूची देखने की अनुमति नहीं है।', e.code);
      }
      throw ServerFailure(e.message, e.code);
    } catch (e) {
      if (e is Failure) rethrow;
      throw ServerFailure('Internet connection जांचें और दोबारा प्रयास करें।');
    }
  }
}
