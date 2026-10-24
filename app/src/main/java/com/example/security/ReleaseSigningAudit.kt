package com.example.security

import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import java.io.ByteArrayInputStream
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate

/**
 * Audits APK signing certificate state to ensure a release build cannot silently use
 * the default Android debug keystore (`CN=Android Debug,O=Android,C=US`) as a production
 * signing key.
 */
object ReleaseSigningAudit {

  private const val DEBUG_CERT_DN_FRAGMENT = "CN=Android Debug"

  data class SigningAuditReport(
    val isDebugBuild: Boolean,
    val isSignedWithDebugKeystore: Boolean,
    val isUnsafeReleaseSignedWithDebugKey: Boolean,
    val statusBannerEn: String,
    val statusBannerHi: String
  )

  /**
   * Evaluates whether a build configuration + signing certificate subject DN is safe.
   *
   * If `isDebugBuild == false` (a release build) AND the certificate subject contains
   * `CN=Android Debug` (or `keyAlias == "androiddebugkey"`), `isUnsafeReleaseSignedWithDebugKey`
   * is `true`, flagging a critical release signing blocker so it can never silently pass as
   * a production-signed artifact.
   */
  fun evaluateSigningState(
    isDebugBuild: Boolean,
    certificateSubjectDn: String?
  ): SigningAuditReport {
    val isDebugCert = certificateSubjectDn == null ||
      certificateSubjectDn.contains(DEBUG_CERT_DN_FRAGMENT, ignoreCase = true) ||
      certificateSubjectDn.contains("androiddebugkey", ignoreCase = true)

    val unsafeRelease = !isDebugBuild && isDebugCert

    val bannerEn = when {
      unsafeRelease ->
        "RELEASE SIGNING BLOCKER: This release build is signed with the Android debug keystore. Configure a dedicated production keystore (RELEASE_STORE_FILE) before distribution."
      isDebugBuild ->
        "Debug Build: Signed with local development debug keystore (not for Play Store release)."
      else ->
        "Release Build: Signed with non-debug certificate."
    }

    val bannerHi = when {
      unsafeRelease ->
        "रिलीज़ साइनिंग अवरोधक: यह रिलीज़ बिल्ड डिबग कीस्टोर से हस्ताक्षरित है। वितरण से पहले सुरक्षित प्रोडक्शन कीस्टोर कॉन्फ़िगर करें।"
      isDebugBuild ->
        "डिबग बिल्ड: स्थानीय विकास कीस्टोर से हस्ताक्षरित (उत्पादन रिलीज़ के लिए नहीं)।"
      else ->
        "रिलीज़ बिल्ड: गैर-डिबग प्रमाणपत्र से हस्ताक्षरित।"
    }

    return SigningAuditReport(
      isDebugBuild = isDebugBuild,
      isSignedWithDebugKeystore = isDebugCert,
      isUnsafeReleaseSignedWithDebugKey = unsafeRelease,
      statusBannerEn = bannerEn,
      statusBannerHi = bannerHi
    )
  }

  /**
   * Inspects the current application's signing certificate at runtime.
   */
  fun inspectRuntimeSigning(context: Context, isDebugBuild: Boolean): SigningAuditReport {
    val subjectDn = try {
      val pm = context.packageManager
      val pkgName = context.packageName
      val certBytes: ByteArray? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        val pkgInfo = pm.getPackageInfo(pkgName, PackageManager.GET_SIGNING_CERTIFICATES)
        val signingInfo = pkgInfo.signingInfo
        val signatures = if (signingInfo != null) {
          if (signingInfo.hasMultipleSigners()) signingInfo.apkContentsSigners
          else signingInfo.signingCertificateHistory
        } else null
        signatures?.firstOrNull()?.toByteArray()
      } else {
        @Suppress("DEPRECATION")
        val pkgInfo = pm.getPackageInfo(pkgName, PackageManager.GET_SIGNATURES)
        @Suppress("DEPRECATION")
        pkgInfo.signatures?.firstOrNull()?.toByteArray()
      }

      if (certBytes != null) {
        val certFactory = CertificateFactory.getInstance("X.509")
        val x509 = certFactory.generateCertificate(ByteArrayInputStream(certBytes)) as X509Certificate
        x509.subjectX500Principal.name
      } else {
        null
      }
    } catch (_: Exception) {
      null
    }

    return evaluateSigningState(
      isDebugBuild = isDebugBuild,
      certificateSubjectDn = subjectDn
    )
  }
}
