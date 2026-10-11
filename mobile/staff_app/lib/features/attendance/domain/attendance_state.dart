import 'shift_attendance.dart';

class AttendanceState {
  final bool isLoading;
  final bool isSubmittingOtp;
  final ShiftAttendance? attendance;
  final ShiftOtpRequest? activeOtpRequest;
  final String? errorMessage;
  final String? successMessage;

  const AttendanceState({
    this.isLoading = false,
    this.isSubmittingOtp = false,
    this.attendance,
    this.activeOtpRequest,
    this.errorMessage,
    this.successMessage,
  });

  AttendanceState copyWith({
    bool? isLoading,
    bool? isSubmittingOtp,
    ShiftAttendance? attendance,
    ShiftOtpRequest? activeOtpRequest,
    String? errorMessage,
    String? successMessage,
    bool clearActiveOtpRequest = false,
    bool clearErrors = false,
    bool clearSuccess = false,
  }) {
    return AttendanceState(
      isLoading: isLoading ?? this.isLoading,
      isSubmittingOtp: isSubmittingOtp ?? this.isSubmittingOtp,
      attendance: attendance ?? this.attendance,
      activeOtpRequest: clearActiveOtpRequest ? null : (activeOtpRequest ?? this.activeOtpRequest),
      errorMessage: clearErrors ? null : (errorMessage ?? this.errorMessage),
      successMessage: clearSuccess ? null : (successMessage ?? this.successMessage),
    );
  }
}
