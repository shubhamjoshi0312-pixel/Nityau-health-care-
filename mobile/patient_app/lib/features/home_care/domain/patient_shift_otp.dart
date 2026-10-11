class PatientShiftOtp {
  final String bookingId;
  final String bookingReference;
  final String purpose;
  final String otp;
  final String expiresAt;
  final String message;

  const PatientShiftOtp({
    required this.bookingId,
    required this.bookingReference,
    required this.purpose,
    required this.otp,
    required this.expiresAt,
    required this.message,
  });

  bool get isStartOtp => purpose == 'START';
  bool get isEndOtp => purpose == 'END';

  String get purposeLabel {
    if (isStartOtp) return 'Start Shift OTP (ड्यूटी शुरू करने हेतु)';
    if (isEndOtp) return 'End Shift OTP (ड्यूटी समाप्त करने हेतु)';
    return 'Duty OTP';
  }

  factory PatientShiftOtp.fromJson(Map<String, dynamic> json) {
    return PatientShiftOtp(
      bookingId: json['bookingId'] as String? ?? '',
      bookingReference: json['bookingReference'] as String? ?? '',
      purpose: json['purpose'] as String? ?? 'START',
      otp: json['otp'] as String? ?? '',
      expiresAt: json['expiresAt'] as String? ?? '',
      message: json['message'] as String? ?? '',
    );
  }
}
