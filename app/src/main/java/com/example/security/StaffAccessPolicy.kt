package com.example.security

/**
 * Enforces patient data protection and clinical authorization boundaries for staff workflows.
 *
 * Security Invariants (Phase 6F):
 * 1. The legacy shared ward identifier (`ward_patient_101`) is strictly prohibited.
 * 2. Staff members MUST NOT view or modify any patient's clinical records (`patient_*`)
 *    without verified backend RBAC and ABDM patient consent authorization.
 * 3. Guest sessions (`guest_session_*`) are strictly isolated to the guest user and
 *    can never be accessed by staff.
 * 4. When running in local debug demo mode without a backend server, staff workflows are
 *    confined to an isolated local demo sandbox (`demo_staff_sandbox_<staffMobile>`) clearly
 *    labeled as non-clinical demo data.
 */
object StaffAccessPolicy {

  const val FORBIDDEN_SHARED_WARD_ID = "ward_patient_101"
  private const val DEMO_SANDBOX_PREFIX = "demo_staff_sandbox_"

  sealed class AccessDecision {
    data class AllowedLocalDemoSandbox(val sandboxScopeId: String) : AccessDecision()
    data class AllowedServerAuthorized(val patientId: String) : AccessDecision()
    data class Denied(val reasonEn: String, val reasonHi: String) : AccessDecision()
  }

  /**
   * Returns the isolated local demo sandbox scope ID for a staff member in debug demo mode.
   */
  fun localDemoSandboxScopeForStaff(staffMobile: String): String {
    val sanitized = staffMobile.trim().filter { it.isLetterOrDigit() }.ifEmpty { "unknown" }
    return "$DEMO_SANDBOX_PREFIX$sanitized"
  }

  /**
   * Evaluates whether a staff member is permitted to view or modify records for [targetScopeId].
   *
   * @param staffMobile The authenticated staff member's identifier.
   * @param targetScopeId The patient or sandbox scope ID being requested.
   * @param isDemoModeActive Whether the build is running in local debug demo mode.
   * @param hasServerVerifiedAuthorization Whether a real backend server has verified staff RBAC
   *        assignment and patient consent for [targetScopeId]. Always `false` until a production
   *        clinical backend is connected.
   */
  fun evaluateAccess(
    staffMobile: String,
    targetScopeId: String,
    isDemoModeActive: Boolean,
    hasServerVerifiedAuthorization: Boolean = false
  ): AccessDecision {
    val cleanTarget = targetScopeId.trim()

    if (cleanTarget.isEmpty()) {
      return AccessDecision.Denied(
        reasonEn = "Access Denied: Patient identifier cannot be empty.",
        reasonHi = "पहुँच अस्वीकृत: मरीज पहचानकर्ता खाली नहीं हो सकता।"
      )
    }

    if (cleanTarget.equals(FORBIDDEN_SHARED_WARD_ID, ignoreCase = true)) {
      return AccessDecision.Denied(
        reasonEn = "Access Denied: Hardcoded shared ward ID '$FORBIDDEN_SHARED_WARD_ID' is prohibited to protect patient data isolation.",
        reasonHi = "पहुँच अस्वीकृत: डेटा सुरक्षा के लिए साझा वार्ड आईडी '$FORBIDDEN_SHARED_WARD_ID' प्रतिबंधित है।"
      )
    }

    if (cleanTarget.startsWith("guest_session_", ignoreCase = true)) {
      return AccessDecision.Denied(
        reasonEn = "Access Denied: Ephemeral guest sessions are strictly isolated and cannot be accessed by staff.",
        reasonHi = "पहुँच अस्वीकृत: अतिथि सत्र पूर्णतः अलग हैं और स्टाफ द्वारा नहीं देखे जा सकते।"
      )
    }

    val expectedSandboxId = localDemoSandboxScopeForStaff(staffMobile)
    if (cleanTarget == expectedSandboxId) {
      return if (isDemoModeActive) {
        AccessDecision.AllowedLocalDemoSandbox(sandboxScopeId = expectedSandboxId)
      } else {
        AccessDecision.Denied(
          reasonEn = "Access Denied: Local demo staff sandbox is disabled in release builds.",
          reasonHi = "पहुँच अस्वीकृत: रिलीज़ बिल्ड में लोकल डेमो स्टाफ सैंडबॉक्स निष्क्रिय है।"
        )
      }
    }

    if (cleanTarget.startsWith(DEMO_SANDBOX_PREFIX)) {
      return AccessDecision.Denied(
        reasonEn = "Access Denied: Staff member cannot access another staff member's local demo sandbox.",
        reasonHi = "पहुँच अस्वीकृत: एक स्टाफ सदस्य दूसरे स्टाफ के डेमो सैंडबॉक्स को नहीं देख सकता।"
      )
    }

    // Any real patient record (e.g., "patient_9876543210") requires server-verified RBAC & patient consent
    if (!hasServerVerifiedAuthorization) {
      return AccessDecision.Denied(
        reasonEn = "Access Denied: Viewing or modifying patient '$cleanTarget' clinical records requires server-verified RBAC and patient consent authorization.",
        reasonHi = "पहुँच अस्वीकृत: मरीज '$cleanTarget' के क्लिनिकल रिकॉर्ड देखने या बदलने के लिए सर्वर-सत्यापित अनुमति और मरीज की सहमति आवश्यक है।"
      )
    }

    return AccessDecision.AllowedServerAuthorized(patientId = cleanTarget)
  }
}
