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
 * Devanagari numeral keyboards ("९८७६५४३२१०"), while preserving strict 10-digit validation.
 */
object AuthInputValidator {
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
    return DemoAuthResult.Success(identifier = "GUEST")
  }
}
