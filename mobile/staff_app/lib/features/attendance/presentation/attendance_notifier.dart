import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/errors/failure.dart';
import '../data/attendance_repository.dart';
import '../domain/attendance_state.dart';

class AttendanceNotifier extends StateNotifier<AttendanceState> {
  final IAttendanceRepository _repository;

  AttendanceNotifier(this._repository) : super(const AttendanceState());

  void clearMessages() {
    state = state.copyWith(clearErrors: true, clearSuccess: true);
  }

  Future<void> loadAttendance(String assignmentId) async {
    state = state.copyWith(isLoading: true, clearErrors: true);
    try {
      final attendance = await _repository.getAttendance(assignmentId);
      state = state.copyWith(
        isLoading: false,
        attendance: attendance,
      );
    } on Failure catch (e) {
      state = state.copyWith(
        isLoading: false,
        errorMessage: e.message,
      );
    } catch (e) {
      state = state.copyWith(
        isLoading: false,
        errorMessage: 'Attendance load करने में समस्या आई।',
      );
    }
  }

  Future<bool> requestStartOtp(String assignmentId) async {
    state = state.copyWith(isLoading: true, clearErrors: true, clearSuccess: true);
    try {
      final otpReq = await _repository.requestStartOtp(assignmentId);
      state = state.copyWith(
        isLoading: false,
        activeOtpRequest: otpReq,
        successMessage: 'Start OTP request सफल। कृपया Patient से 6-digit OTP प्राप्त करें।',
      );
      return true;
    } on Failure catch (e) {
      state = state.copyWith(
        isLoading: false,
        errorMessage: e.message,
      );
      return false;
    } catch (e) {
      state = state.copyWith(
        isLoading: false,
        errorMessage: 'OTP request विफल रही। कृपया दोबारा प्रयास करें।',
      );
      return false;
    }
  }

  Future<bool> verifyStartOtp(String assignmentId, String otp) async {
    if (state.isSubmittingOtp) return false;
    state = state.copyWith(isSubmittingOtp: true, clearErrors: true, clearSuccess: true);
    try {
      final attendance = await _repository.verifyStartOtp(
        assignmentId: assignmentId,
        otp: otp,
      );
      state = state.copyWith(
        isSubmittingOtp: false,
        attendance: attendance,
        clearActiveOtpRequest: true,
        successMessage: 'Shift शुरू हो गया',
      );
      return true;
    } on Failure catch (e) {
      state = state.copyWith(
        isSubmittingOtp: false,
        errorMessage: e.message,
      );
      return false;
    } catch (e) {
      state = state.copyWith(
        isSubmittingOtp: false,
        errorMessage: 'OTP verify करने में समस्या आई।',
      );
      return false;
    }
  }

  Future<bool> requestEndOtp(String assignmentId) async {
    state = state.copyWith(isLoading: true, clearErrors: true, clearSuccess: true);
    try {
      final otpReq = await _repository.requestEndOtp(assignmentId);
      state = state.copyWith(
        isLoading: false,
        activeOtpRequest: otpReq,
        successMessage: 'End OTP request सफल। कृपया Patient से समापन OTP प्राप्त करें।',
      );
      return true;
    } on Failure catch (e) {
      state = state.copyWith(
        isLoading: false,
        errorMessage: e.message,
      );
      return false;
    } catch (e) {
      state = state.copyWith(
        isLoading: false,
        errorMessage: 'End OTP request विफल रही।',
      );
      return false;
    }
  }

  Future<bool> verifyEndOtp(String assignmentId, String otp) async {
    if (state.isSubmittingOtp) return false;
    state = state.copyWith(isSubmittingOtp: true, clearErrors: true, clearSuccess: true);
    try {
      final attendance = await _repository.verifyEndOtp(
        assignmentId: assignmentId,
        otp: otp,
      );
      state = state.copyWith(
        isSubmittingOtp: false,
        attendance: attendance,
        clearActiveOtpRequest: true,
        successMessage: 'Shift सफलतापूर्वक समाप्त हो गया',
      );
      return true;
    } on Failure catch (e) {
      state = state.copyWith(
        isSubmittingOtp: false,
        errorMessage: e.message,
      );
      return false;
    } catch (e) {
      state = state.copyWith(
        isSubmittingOtp: false,
        errorMessage: 'End OTP verify करने में समस्या आई।',
      );
      return false;
    }
  }
}

final attendanceNotifierProvider =
    StateNotifierProvider<AttendanceNotifier, AttendanceState>((ref) {
  final repository = ref.watch(attendanceRepositoryProvider);
  return AttendanceNotifier(repository);
});
