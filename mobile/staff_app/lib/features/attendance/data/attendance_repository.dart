import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/errors/api_exception.dart';
import '../../../core/errors/failure.dart';
import '../../auth/presentation/auth_notifier.dart';
import '../domain/shift_attendance.dart';
import 'attendance_api_client.dart';

abstract class IAttendanceRepository {
  Future<ShiftOtpRequest> requestStartOtp(String assignmentId);
  Future<ShiftAttendance> verifyStartOtp({
    required String assignmentId,
    required String otp,
  });
  Future<ShiftOtpRequest> requestEndOtp(String assignmentId);
  Future<ShiftAttendance> verifyEndOtp({
    required String assignmentId,
    required String otp,
  });
  Future<ShiftAttendance> getAttendance(String assignmentId);
}

class AttendanceRepository implements IAttendanceRepository {
  final AttendanceApiClient _apiClient;

  AttendanceRepository(this._apiClient);

  String _mapErrorMessage(ApiException e) {
    if (e.statusCode == 401) {
      return 'Session समाप्त हो गया है। कृपया दोबारा login करें।';
    }
    if (e.statusCode == 403) {
      return 'आपको इस कार्य की अनुमति नहीं है।';
    }
    if (e.statusCode == 404) {
      return 'यह assignment या attendance उपलब्ध नहीं है।';
    }
    if (e.statusCode == 409) {
      return 'Shift की स्थिति बदल चुकी है। कृपया screen refresh करें।';
    }
    if (e.statusCode == 422) {
      return 'कृपया जानकारी सही भरें। OTP ठीक 6 अंकों का होना चाहिए।';
    }
    final code = e.statusCode;
    if (code != null && code >= 500) {
      return 'सेवा अभी उपलब्ध नहीं है। थोड़ी देर बाद प्रयास करें।';
    }
    return e.message;
  }

  @override
  Future<ShiftOtpRequest> requestStartOtp(String assignmentId) async {
    try {
      final response = await _apiClient.requestStartOtp(assignmentId);
      if (response.success && response.data != null) {
        return ShiftOtpRequest.fromJson(response.data!);
      }
      throw ServerFailure(response.error?.message ?? 'Failed to request Start OTP');
    } on ApiException catch (e) {
      throw ServerFailure(_mapErrorMessage(e), e.code);
    } catch (e) {
      if (e is Failure) rethrow;
      throw ServerFailure('Internet connection जांचें और दोबारा प्रयास करें।');
    }
  }

  @override
  Future<ShiftAttendance> verifyStartOtp({
    required String assignmentId,
    required String otp,
  }) async {
    try {
      final response = await _apiClient.verifyStartOtp(
        assignmentId: assignmentId,
        otp: otp,
      );
      if (response.success && response.data != null) {
        return ShiftAttendance.fromJson(response.data!);
      }
      throw ServerFailure(response.error?.message ?? 'Failed to verify Start OTP');
    } on ApiException catch (e) {
      throw ServerFailure(_mapErrorMessage(e), e.code);
    } catch (e) {
      if (e is Failure) rethrow;
      throw ServerFailure('Internet connection जांचें और दोबारा प्रयास करें।');
    }
  }

  @override
  Future<ShiftOtpRequest> requestEndOtp(String assignmentId) async {
    try {
      final response = await _apiClient.requestEndOtp(assignmentId);
      if (response.success && response.data != null) {
        return ShiftOtpRequest.fromJson(response.data!);
      }
      throw ServerFailure(response.error?.message ?? 'Failed to request End OTP');
    } on ApiException catch (e) {
      throw ServerFailure(_mapErrorMessage(e), e.code);
    } catch (e) {
      if (e is Failure) rethrow;
      throw ServerFailure('Internet connection जांचें और दोबारा प्रयास करें।');
    }
  }

  @override
  Future<ShiftAttendance> verifyEndOtp({
    required String assignmentId,
    required String otp,
  }) async {
    try {
      final response = await _apiClient.verifyEndOtp(
        assignmentId: assignmentId,
        otp: otp,
      );
      if (response.success && response.data != null) {
        return ShiftAttendance.fromJson(response.data!);
      }
      throw ServerFailure(response.error?.message ?? 'Failed to verify End OTP');
    } on ApiException catch (e) {
      throw ServerFailure(_mapErrorMessage(e), e.code);
    } catch (e) {
      if (e is Failure) rethrow;
      throw ServerFailure('Internet connection जांचें और दोबारा प्रयास करें।');
    }
  }

  @override
  Future<ShiftAttendance> getAttendance(String assignmentId) async {
    try {
      final response = await _apiClient.getAttendance(assignmentId);
      if (response.success && response.data != null) {
        return ShiftAttendance.fromJson(response.data!);
      }
      throw ServerFailure(response.error?.message ?? 'Attendance record not found');
    } on ApiException catch (e) {
      throw ServerFailure(_mapErrorMessage(e), e.code);
    } catch (e) {
      if (e is Failure) rethrow;
      throw ServerFailure('Internet connection जांचें और दोबारा प्रयास करें।');
    }
  }
}

final attendanceApiClientProvider = Provider<AttendanceApiClient>((ref) {
  final apiClient = ref.watch(apiClientProvider);
  return AttendanceApiClient(apiClient);
});

final attendanceRepositoryProvider = Provider<IAttendanceRepository>((ref) {
  final apiClient = ref.watch(attendanceApiClientProvider);
  return AttendanceRepository(apiClient);
});
