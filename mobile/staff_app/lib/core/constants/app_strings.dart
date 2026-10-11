/// Centralized localization dictionary for Staff Application (Nurse, GDA, Critical-Care/ICU)
class AppStrings {
  static bool isHindi = false;

  // Brand
  static String get appName => 'NityaAyu Staff';
  static String get brandNameHindi => 'नित्यायु स्टाफ';
  static String get tagline => isHindi ? 'पेशेवर स्वास्थ्य सेवा प्रदाता' : 'Professional Healthcare Provider Portal';

  // Auth UI
  static String get loginTitle => isHindi ? 'स्टाफ लॉगिन' : 'Healthcare Staff Portal';
  static String get loginSubtitle => isHindi
      ? 'अपने पंजीकृत मोबाइल नंबर से प्रवेश करें'
      : 'Sign in with your registered professional mobile number';
  static String get mobileLabel => isHindi ? 'पंजीकृत मोबाइल नंबर' : 'Registered Mobile Number';
  static String get mobileHint => '9876543210';
  static String get roleSelectorLabel => isHindi ? 'अपनी भूमिका चुनें' : 'Select Professional Role';
  static String get requestOtpButton => isHindi ? 'ओटीपी प्राप्त करें' : 'Get Professional OTP';
  static String get enterOtpTitle => isHindi ? 'सुरक्षा सत्यापन' : 'Staff Security Verification';
  static String get enterOtpSubtitle => isHindi
      ? 'कृपया 6 अंकों का ओटीपी दर्ज करें'
      : 'Enter the 6-digit OTP code sent to your phone';
  static String get otpLabel => isHindi ? 'ओटीपी कोड' : 'Verification Code (OTP)';
  static String get verifyOtpButton => isHindi ? 'सत्यापित करें और ड्यूटी कंसोल खोलें' : 'Verify & Open Console';
  static String get resendOtp => isHindi ? 'ओटीपी पुनः भेजें' : 'Resend OTP';
  static String get resendCooldown => isHindi ? 'सेकंड बाद पुनः भेजें' : 'seconds remaining';
  static String get invalidMobile => isHindi ? 'कृपया 10 अंकों का मान्य भारतीय मोबाइल नंबर दर्ज करें' : 'Please enter a valid 10-digit Indian mobile number';
  static String get invalidOtp => isHindi ? 'ओटीपी ठीक 6 अंकों का होना चाहिए' : 'OTP must be exactly 6 digits';

  // Shell Tabs
  static String get dashboard => isHindi ? 'डैशबोर्ड' : 'Dashboard';
  static String get patients => isHindi ? 'मरीज' : 'Patients';
  static String get care => isHindi ? 'देखभाल' : 'Care';
  static String get tasks => isHindi ? 'कार्य' : 'Tasks';
  static String get vitals => isHindi ? 'वाइटल्स' : 'Vitals';
  static String get notifications => isHindi ? 'सूचनाएं' : 'Notifications';
  static String get profile => isHindi ? 'प्रोफ़ाइल' : 'Profile';
  static String get logout => isHindi ? 'लॉगआउट' : 'Logout';

  // Feedback
  static String get loading => isHindi ? 'प्रतीक्षा करें...' : 'Please wait...';
  static String get errorGeneric => isHindi
      ? 'कुछ गलत हो गया। कृपया पुनः प्रयास करें।'
      : 'An unexpected error occurred. Please try again.';
}
