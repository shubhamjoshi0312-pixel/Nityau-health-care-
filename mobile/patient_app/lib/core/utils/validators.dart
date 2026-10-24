class Validators {
  static final RegExp _indianMobileRegExp = RegExp(r'^[6-9]\d{9}$');
  static final RegExp _otpRegExp = RegExp(r'^\d{6}$');

  /// Validates standard 10-digit Indian mobile number
  static String? validateIndianMobile(String? value) {
    if (value == null || value.trim().isEmpty) {
      return 'Mobile number is required';
    }
    final cleaned = value.replaceAll(RegExp(r'\D'), '');
    final normalized = cleaned.length == 12 && cleaned.startsWith('91')
        ? cleaned.substring(2)
        : cleaned;

    if (!_indianMobileRegExp.hasMatch(normalized)) {
      return 'Please enter a valid 10-digit Indian mobile number';
    }
    return null;
  }

  /// Validates 6-digit verification code
  static String? validateOtp(String? value) {
    if (value == null || value.trim().isEmpty) {
      return 'OTP is required';
    }
    final cleaned = value.trim();
    if (!_otpRegExp.hasMatch(cleaned)) {
      return 'OTP must be exactly 6 numeric digits';
    }
    return null;
  }

  /// Validates password (minimum 6 characters as required by Phase 1D backend schema)
  static String? validatePassword(String? value) {
    if (value == null || value.isEmpty) {
      return 'Password is required';
    }
    if (value.length < 6) {
      return 'Password must be at least 6 characters';
    }
    return null;
  }

  /// Cleans mobile to 10-digit string
  static String sanitizeMobile(String raw) {
    final cleaned = raw.replaceAll(RegExp(r'\D'), '');
    return cleaned.length == 12 && cleaned.startsWith('91')
        ? cleaned.substring(2)
        : cleaned;
  }
}
