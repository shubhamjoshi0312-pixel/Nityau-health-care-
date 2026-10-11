/// Centralized localization dictionary foundation.
/// Future phases will connect this to ARB/flutter_localizations.
class AppStrings {
  static bool isHindi = false;

  // Brand
  static String get appName => 'NityaAyu Healthcare';
  static String get brandNameHindi => 'नित्यायु';
  static String get tagline => isHindi ? 'आपका संपूर्ण स्वास्थ्य साथी' : 'Your Unified Healthcare Companion';

  // Auth UI
  static String get loginTitle => isHindi ? 'लॉगिन करें' : 'Welcome to NityaAyu';
  static String get loginSubtitle => isHindi
      ? 'अपने 10 अंकों का मोबाइल नंबर दर्ज करें'
      : 'Enter your 10-digit mobile number to proceed';
  static String get mobileLabel => isHindi ? 'मोबाइल नंबर' : 'Mobile Number';
  static String get mobileHint => '9876543210';
  static String get requestOtpButton => isHindi ? 'ओटीपी प्राप्त करें' : 'Get Verification OTP';
  static String get enterOtpTitle => isHindi ? 'ओटीपी सत्यापन' : 'Verify Mobile OTP';
  static String get enterOtpSubtitle => isHindi
      ? 'कृपया 6 अंकों का ओटीपी दर्ज करें'
      : 'Enter the 6-digit OTP sent to your phone';
  static String get otpLabel => isHindi ? 'ओटीपी कोड' : 'Verification Code (OTP)';
  static String get verifyOtpButton => isHindi ? 'सत्यापित करें और आगे बढ़ें' : 'Verify & Continue';
  static String get resendOtp => isHindi ? 'ओटीपी पुनः भेजें' : 'Resend OTP';
  static String get resendCooldown => isHindi ? 'सेकंड बाद पुनः भेजें' : 'seconds remaining';
  static String get invalidMobile => isHindi ? 'कृपया 10 अंकों का मान्य भारतीय मोबाइल नंबर दर्ज करें' : 'Please enter a valid 10-digit Indian mobile number';
  static String get invalidOtp => isHindi ? 'ओटीपी ठीक 6 अंकों का होना चाहिए' : 'OTP must be exactly 6 digits';

  // Shell & Navigation
  static String get home => isHindi ? 'होम' : 'Home';
  static String get care => isHindi ? 'होम केयर' : 'Care';
  static String get health => isHindi ? 'स्वास्थ्य' : 'Health';
  static String get family => isHindi ? 'परिवार' : 'Family';
  static String get profile => isHindi ? 'प्रोफ़ाइल' : 'Profile';
  static String get logout => isHindi ? 'लॉगआउट' : 'Logout';

  // Profile Specific
  static String get profileOverview => isHindi ? 'मेरी स्वास्थ्य प्रोफ़ाइल' : 'My Health Profile';
  static String get editProfile => isHindi ? 'प्रोफ़ाइल संपादित करें' : 'Edit Profile';
  static String get patientId => isHindi ? 'मरीज आईडी' : 'Patient ID';
  static String get personalDetails => isHindi ? 'व्यक्तिगत विवरण' : 'Personal Details';
  static String get firstName => isHindi ? 'पहला नाम' : 'First Name';
  static String get lastName => isHindi ? 'अंतिम नाम' : 'Last Name';
  static String get dateOfBirth => isHindi ? 'जन्म तिथि' : 'Date of Birth';
  static String get gender => isHindi ? 'लिंग' : 'Gender';
  static String get bloodGroup => isHindi ? 'रक्त समूह' : 'Blood Group';
  static String get address => isHindi ? 'पता' : 'Address';
  static String get addressLine1 => isHindi ? 'पता पंक्ति 1' : 'Address Line 1';
  static String get city => isHindi ? 'शहर' : 'City';
  static String get state => isHindi ? 'राज्य' : 'State';
  static String get pincode => isHindi ? 'पिनकोड' : 'Pincode';
  static String get emergencyContacts => isHindi ? 'आपातकालीन संपर्क' : 'Emergency Contacts';
  static String get addContact => isHindi ? 'नया संपर्क जोड़ें' : 'Add Emergency Contact';
  static String get allergiesAndMedical => isHindi ? 'एलर्जी एवं स्वास्थ्य जानकारी' : 'Allergies & Medical Alerts';
  static String get profileCompletion => isHindi ? 'प्रोफ़ाइल पूर्णता' : 'Profile Completion';
  static String get saveChanges => isHindi ? 'परिवर्तन सहेजें' : 'Save Changes';
  static String get cancel => isHindi ? 'रद्द करें' : 'Cancel';
  static String get patientReportedBadge => isHindi ? 'मरीज द्वारा दर्ज' : 'Patient-Reported';

  // Common Feedback
  static String get loading => isHindi ? 'कृपया प्रतीक्षा करें...' : 'Please wait...';
  static String get errorGeneric => isHindi
      ? 'कुछ गलत हो गया। कृपया पुनः प्रयास करें।'
      : 'An unexpected error occurred. Please try again.';
  static String get networkError => isHindi
      ? 'इंटरनेट कनेक्शन उपलब्ध नहीं है।'
      : 'No internet connection detected. Please check network.';
}
