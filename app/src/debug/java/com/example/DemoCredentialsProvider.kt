package com.example

/**
 * DEBUG-ONLY implementation of [DemoAuthProvider].
 *
 * Compiled EXCLUSIVELY into debug builds (`assembleDebug`).
 * Physically omitted from release APK compilation (`src/release` is used instead).
 *
 * Security & Honesty Invariants:
 * 1. Universal/default master passwords are NOT permitted.
 * 2. Fake SMS OTP verification is NOT implemented; OTP calls return an explicit prerequisite error
 *    stating that a real authentication server and approved SMS OTP gateway are required.
 */
object DemoCredentialsProvider : DemoAuthProvider {
  override val isDemoModeActive: Boolean = true
  override val badgeLabelEn: String = "LOCAL DEBUG DEMO • NO BACKEND SERVER"
  override val badgeLabelHi: String = "लोकल डिबग डेमो • कोई बैकएंड सर्वर नहीं"
  override val bannerNoticeEn: String =
    "Local Debug Demo Mode: Data is isolated on-device per session. Real server authentication and SMS OTP gateway are not connected."
  override val bannerNoticeHi: String =
    "लोकल डिबग डेमो मोड: डेटा इस उपकरण पर सत्र के अनुसार अलग रखा गया है। वास्तविक सर्वर प्रमाणीकरण और SMS OTP गेटवे जुड़े नहीं हैं।"
  override val staffCredentialHintEn: String =
    "Debug Demo Staff ID: 9811122233 | Pass: staff@123\n(Local demo sandbox only — not connected to hospital RBAC server)"
  override val staffCredentialHintHi: String =
    "डिबग डेमो स्टाफ आईडी: 9811122233 | पासवर्ड: staff@123\n(केवल लोकल डेमो सैंडबॉक्स — अस्पताल सर्वर से जुड़ा नहीं है)"

  // Explicit debug-only staff accounts (no universal master password)
  private val authorizedStaff = mapOf(
    "9811122233" to "staff@123",
    "9876543211" to "doctor@123",
    "9999988888" to "nurse@123"
  )

  override fun authenticatePatientPassword(mobile: String, pass: String): DemoAuthResult {
    val cleanMobile = AuthInputValidator.normalizeMobileInput(mobile)
    if (!AuthInputValidator.isValidTenDigitMobile(cleanMobile)) {
      return DemoAuthResult.Failure(
        messageEn = "Please enter a valid 10-digit mobile number.",
        messageHi = "कृपया मान्य 10 अंकों का मोबाइल नंबर दर्ज करें।"
      )
    }
    if (pass.isBlank()) {
      return DemoAuthResult.Failure(
        messageEn = "Please enter your password.",
        messageHi = "कृपया पासवर्ड दर्ज करें।"
      )
    }
    return DemoAuthResult.Success(identifier = cleanMobile)
  }

  override fun dispatchPatientOtp(mobile: String): DemoAuthResult {
    return DemoAuthResult.Failure(
      messageEn = "SMS OTP Not Connected: No SMS gateway or authentication server is configured in this build. Real server authentication and an approved OTP provider are required. Please use password login (Debug Demo) or Guest Preview.",
      messageHi = "SMS OTP उपलब्ध नहीं है: इस बिल्ड में कोई SMS गेटवे या प्रमाणीकरण सर्वर जुड़ा नहीं है। वास्तविक सर्वर और अनुमोदित OTP प्रदाता आवश्यक हैं।"
    )
  }

  override fun verifyPatientOtp(mobile: String, otp: String): DemoAuthResult {
    return DemoAuthResult.Failure(
      messageEn = "OTP Verification Disabled: Fake OTP verification is not permitted without a real SMS OTP provider.",
      messageHi = "OTP सत्यापन बंद है: वास्तविक SMS OTP प्रदाता के बिना नकली OTP सत्यापन की अनुमति नहीं है।"
    )
  }

  override fun authenticateStaff(mobile: String, pass: String, role: String): DemoAuthResult {
    val cleanMobile = AuthInputValidator.normalizeMobileInput(mobile)
    if (!AuthInputValidator.isValidTenDigitMobile(cleanMobile)) {
      return DemoAuthResult.Failure(
        messageEn = "Please enter a valid 10-digit mobile number.",
        messageHi = "कृपया मान्य 10 अंकों का मोबाइल नंबर दर्ज करें।"
      )
    }
    if (pass.isBlank()) {
      return DemoAuthResult.Failure(
        messageEn = "Please enter your clinical password.",
        messageHi = "कृपया अपना क्लिनिकल पासवर्ड दर्ज करें।"
      )
    }
    val matchesKnown = authorizedStaff[cleanMobile] != null && authorizedStaff[cleanMobile] == pass
    return if (matchesKnown) {
      DemoAuthResult.Success(identifier = cleanMobile, role = role)
    } else {
      DemoAuthResult.Failure(
        messageEn = "Unauthorized Staff Access: Invalid debug staff credentials. Universal passwords are disabled.",
        messageHi = "अनधिकृत स्टाफ लॉगिन: अमान्य डिबग स्टाफ आईडी या पासवर्ड।"
      )
    }
  }

  override fun registerPatient(fullName: String, mobile: String, pass: String): DemoAuthResult {
    val cleanMobile = AuthInputValidator.normalizeMobileInput(mobile)
    if (fullName.isBlank()) {
      return DemoAuthResult.Failure(
        messageEn = "Please enter your full name.",
        messageHi = "कृपया अपना पूरा नाम दर्ज करें।"
      )
    }
    if (!AuthInputValidator.isValidTenDigitMobile(cleanMobile)) {
      return DemoAuthResult.Failure(
        messageEn = "Please enter a valid 10-digit mobile number.",
        messageHi = "कृपया मान्य 10 अंकों का मोबाइल नंबर दर्ज करें।"
      )
    }
    if (pass.isBlank()) {
      return DemoAuthResult.Failure(
        messageEn = "Please enter a password.",
        messageHi = "कृपया पासवर्ड दर्ज करें।"
      )
    }
    return DemoAuthResult.Success(identifier = cleanMobile)
  }

  override fun exploreGuest(): DemoAuthResult {
    return DemoAuthResult.Success(identifier = "GUEST")
  }
}
