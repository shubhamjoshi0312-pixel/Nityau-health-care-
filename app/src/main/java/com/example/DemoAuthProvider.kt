package com.example

sealed class DemoAuthResult {
  data class Success(val identifier: String, val role: String? = null) : DemoAuthResult()
  data class Failure(val messageEn: String, val messageHi: String) : DemoAuthResult()
}

/**
 * Shared input normalization and validation helper for authentication forms.
 *
 * Ensures consistent handling of 10-digit mobile numbers across keyboard typing,
 * clipboard paste (e.g. "+91 98765 43210", "09876543210", "98765-43210"), and
 * Devanagari numeral keyboards ("९८७६५४३२१०"), while preserving strict 10-digit validation
 * and backend-aligned Indian mobile (`^[6-9][0-9]{9}$`) & password rules.
 */
object AuthInputValidator {
  const val MIN_LOGIN_PASSWORD_LENGTH = 1
  const val MAX_PASSWORD_LENGTH = 128
  const val MIN_REGISTRATION_PASSWORD_LENGTH = 8
  const val MIN_FULL_NAME_LENGTH = 2
  const val MAX_FULL_NAME_LENGTH = 120

  data class ValidationResult(
    val isValid: Boolean,
    val errorEn: String = "",
    val errorHi: String = ""
  )

  fun normalizeMobileInput(raw: String): String {
    val asciiDigits = buildString {
      for (ch in raw) {
        when (ch) {
          in '0'..'9' -> append(ch)
          in '\u0966'..'\u096F' -> append(('0'.code + (ch.code - '\u0966'.code)).toChar())
        }
      }
    }
    return when {
      asciiDigits.length == 12 && asciiDigits.startsWith("91") -> asciiDigits.substring(2)
      asciiDigits.length == 11 && asciiDigits.startsWith("0") -> asciiDigits.substring(1)
      else -> asciiDigits.take(10)
    }
  }

  fun isValidTenDigitMobile(mobile: String): Boolean {
    val clean = mobile.trim()
    return clean.length == 10 && clean.all { it in '0'..'9' }
  }

  /**
   * Matches backend `INDIAN_MOBILE_REGEX = /^[6-9][0-9]{9}$/` in `auth.schemas.ts`.
   */
  fun isValidIndianMobile(mobile: String): Boolean {
    val clean = normalizeMobileInput(mobile)
    return clean.length == 10 && clean[0] in '6'..'9' && clean.all { it in '0'..'9' }
  }

  /**
   * Matches backend `loginZodSchema` password constraints (1..128 characters).
   */
  fun isValidLoginPassword(password: String): Boolean {
    return password.length in MIN_LOGIN_PASSWORD_LENGTH..MAX_PASSWORD_LENGTH
  }

  /**
   * Matches backend `registerZodSchema` password constraints (8..128 characters, at least 1 letter and 1 digit).
   */
  fun isValidRegistrationPassword(password: String): Boolean {
    if (password.length !in MIN_REGISTRATION_PASSWORD_LENGTH..MAX_PASSWORD_LENGTH) return false
    val hasAsciiLetter = password.any { it in 'A'..'Z' || it in 'a'..'z' }
    val hasAsciiDigit = password.any { it in '0'..'9' }
    return hasAsciiLetter && hasAsciiDigit
  }

  fun validateBackendLoginInput(mobile: String, password: String): ValidationResult {
    val cleanMobile = normalizeMobileInput(mobile)
    if (!isValidIndianMobile(cleanMobile)) {
      return ValidationResult(
        isValid = false,
        errorEn = "Please enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.",
        errorHi = "कृपया 6, 7, 8 या 9 से शुरू होने वाला 10 अंकों का वैध भारतीय मोबाइल नंबर दर्ज करें।"
      )
    }
    if (password.isEmpty()) {
      return ValidationResult(
        isValid = false,
        errorEn = "Password is required to sign in.",
        errorHi = "लॉगिन करने के लिए पासवर्ड आवश्यक है।"
      )
    }
    if (password.length > MAX_PASSWORD_LENGTH) {
      return ValidationResult(
        isValid = false,
        errorEn = "Password must not exceed $MAX_PASSWORD_LENGTH characters.",
        errorHi = "पासवर्ड $MAX_PASSWORD_LENGTH अक्षरों से अधिक नहीं होना चाहिए।"
      )
    }
    return ValidationResult(isValid = true)
  }

  fun validateBackendRegistrationInput(
    fullName: String,
    mobile: String,
    password: String
  ): ValidationResult {
    val trimmedName = fullName.trim()
    if (trimmedName.length !in MIN_FULL_NAME_LENGTH..MAX_FULL_NAME_LENGTH) {
      return ValidationResult(
        isValid = false,
        errorEn = "Full name must be between $MIN_FULL_NAME_LENGTH and $MAX_FULL_NAME_LENGTH characters.",
        errorHi = "पूरा नाम $MIN_FULL_NAME_LENGTH से $MAX_FULL_NAME_LENGTH अक्षरों के बीच होना चाहिए।"
      )
    }
    val cleanMobile = normalizeMobileInput(mobile)
    if (!isValidIndianMobile(cleanMobile)) {
      return ValidationResult(
        isValid = false,
        errorEn = "Please enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.",
        errorHi = "कृपया 6, 7, 8 या 9 से शुरू होने वाला 10 अंकों का वैध भारतीय मोबाइल नंबर दर्ज करें।"
      )
    }
    if (!isValidRegistrationPassword(password)) {
      return ValidationResult(
        isValid = false,
        errorEn = "Password must be 8–128 characters and include at least one letter and one number.",
        errorHi = "पासवर्ड 8 से 128 अक्षरों का होना चाहिए और उसमें कम से कम एक अक्षर और एक अंक होना चाहिए।"
      )
    }
    return ValidationResult(isValid = true)
  }
}

/**
 * Contract for authentication and demo-mode gating.
 *
 * Architectural & Clinical Safety Prerequisites:
 * - Production deployment requires a real backend authentication service and an approved SMS OTP gateway.
 * - Release builds MUST use [ProductionDisabledAuthProvider] (via `src/release`) so demo credentials
 *   and unverified logins are strictly rejected.
 * - Fake SMS OTP verification is prohibited in all build types.
 */
interface DemoAuthProvider {
  val isDemoModeActive: Boolean
  val badgeLabelEn: String
  val badgeLabelHi: String
  val bannerNoticeEn: String
  val bannerNoticeHi: String
  val staffCredentialHintEn: String
  val staffCredentialHintHi: String

  fun authenticatePatientPassword(mobile: String, pass: String): DemoAuthResult
  fun dispatchPatientOtp(mobile: String): DemoAuthResult
  fun verifyPatientOtp(mobile: String, otp: String): DemoAuthResult
  fun authenticateStaff(mobile: String, pass: String, role: String): DemoAuthResult
  fun registerPatient(fullName: String, mobile: String, pass: String): DemoAuthResult
  fun exploreGuest(): DemoAuthResult
}

/**
 * Production / Release implementation of [DemoAuthProvider].
 * Disables all demo credentials and blocks unverified local authentication when no production
 * identity backend is connected.
 */
object ProductionDisabledAuthProvider : DemoAuthProvider {
  override val isDemoModeActive: Boolean = false
  override val badgeLabelEn: String = "PRODUCTION AUTH PREREQUISITE"
  override val badgeLabelHi: String = "उत्पादन प्रमाणीकरण आवश्यक"
  override val bannerNoticeEn: String =
    "Production authentication server is not connected. Demo credentials are disabled in release builds."
  override val bannerNoticeHi: String =
    "उत्पादन प्रमाणीकरण सर्वर जुड़ा नहीं है। रिलीज़ बिल्ड में डेमो क्रेडेंशियल निष्क्रिय हैं।"
  override val staffCredentialHintEn: String = ""
  override val staffCredentialHintHi: String = ""

  override fun authenticatePatientPassword(mobile: String, pass: String): DemoAuthResult {
    return DemoAuthResult.Failure(
      messageEn = "Authentication Unavailable: Production identity server is not connected. Demo logins are disabled in release builds.",
      messageHi = "प्रमाणीकरण अनुपलब्ध: उत्पादन पहचान सर्वर जुड़ा नहीं है। रिलीज़ बिल्ड में डेमो लॉगिन बंद हैं।"
    )
  }

  override fun dispatchPatientOtp(mobile: String): DemoAuthResult {
    return DemoAuthResult.Failure(
      messageEn = "SMS OTP Unavailable: An approved SMS OTP provider and backend authentication service are required.",
      messageHi = "SMS OTP अनुपलब्ध: इसके लिए अनुमोदित SMS OTP प्रदाता और बैकएंड प्रमाणीकरण सर्वर आवश्यक है।"
    )
  }

  override fun verifyPatientOtp(mobile: String, otp: String): DemoAuthResult {
    return DemoAuthResult.Failure(
      messageEn = "OTP Verification Unavailable: No SMS OTP gateway is connected.",
      messageHi = "OTP सत्यापन अनुपलब्ध: कोई SMS OTP गेटवे जुड़ा नहीं है।"
    )
  }

  override fun authenticateStaff(mobile: String, pass: String, role: String): DemoAuthResult {
    return DemoAuthResult.Failure(
      messageEn = "Clinical Staff Login Blocked: Hospital server RBAC authentication is required in release builds. Demo staff credentials are disabled.",
      messageHi = "क्लिनिकल स्टाफ लॉगिन अवरुद्ध: रिलीज़ बिल्ड में अस्पताल सर्वर प्रमाणीकरण आवश्यक है। डेमो स्टाफ क्रेडेंशियल निष्क्रिय हैं।"
    )
  }

  override fun registerPatient(fullName: String, mobile: String, pass: String): DemoAuthResult {
    return DemoAuthResult.Failure(
      messageEn = "Registration Unavailable: Production patient identity server is not connected.",
      messageHi = "पंजीकरण अनुपलब्ध: उत्पादन मरीज पहचान सर्वर जुड़ा नहीं है।"
    )
  }

  override fun exploreGuest(): DemoAuthResult {
    return DemoAuthResult.Failure(
      messageEn = "Guest Preview Disabled: Guest preview is not available in production release builds. Please sign in with your AYUVDWAR account.",
      messageHi = "अतिथि पूर्वावलोकन बंद है: उत्पादन रिलीज़ बिल्ड में अतिथि मोड उपलब्ध नहीं है। कृपया अपने आयुव्द्वार खाते से लॉगिन करें।"
    )
  }
}
