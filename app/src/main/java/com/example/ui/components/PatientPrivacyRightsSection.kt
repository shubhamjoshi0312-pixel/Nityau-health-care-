package com.example.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.data.preferences.AppPreferencesRepository
import com.example.data.preferences.LegalAcceptanceRecord
import com.example.data.remote.*
import com.example.ui.theme.*
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList

enum class PrivacyCenterSubTab {
  PRIVACY_POLICY,
  TERMS_AND_CONDITIONS,
  CONSENT_MANAGEMENT,
  DATA_RIGHTS_AND_GRIEVANCE,
  ACCOUNT_DEACTIVATION_DELETION
}

/**
 * Centralized Phase 1B Consent Governance Coordinator.
 *
 * Enforces:
 * 1. Strict separation between mandatory First-Launch / Account Legal Acceptance
 *    (Terms & Conditions + Privacy Policy versions) and optional service-specific
 *    contextual consents (`HOME_CARE_CLINICAL_DELIVERY`, `MARKETPLACE_SERVICE_DELIVERY`,
 *    `CARE_RECORD_PROCESSING`, `EMERGENCY_CONTACT_DISCLOSURE`).
 * 2. No implicit or bundled consent: every optional purpose is granted or withdrawn individually.
 * 3. No server data sharing based only on local/offline consent: server-protected data-sharing
 *    operations require server-verified consent (`requireServerVerified = true`).
 * 4. Real, non-fabricated consent audit history persisted per patient scope.
 * 5. Read-only Guest Preview sessions never store personal consent records.
 */
object NityaAyuConsentGovernanceManager {
  const val PURPOSE_HOME_CARE = "HOME_CARE_CLINICAL_DELIVERY"
  const val PURPOSE_MARKETPLACE = "MARKETPLACE_SERVICE_DELIVERY"
  const val PURPOSE_CARE_RECORD = "CARE_RECORD_PROCESSING"
  const val PURPOSE_EMERGENCY_CONTACT = "EMERGENCY_CONTACT_DISCLOSURE"
  const val DEFAULT_CONSENT_VERSION = "1.0"

  private val localHistoryByScope =
    ConcurrentHashMap<String, CopyOnWriteArrayList<ConsentHistoryEntryDto>>()

  private val serverVerifiedConsentsByScope =
    ConcurrentHashMap<String, ConcurrentHashMap<String, SingleConsentUpdateResultDto>>()

  fun nowIsoTimestamp(): String {
    val fmt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
    fmt.timeZone = TimeZone.getTimeZone("UTC")
    return fmt.format(Date())
  }

  fun resolvePatientScope(patientId: String, isGuest: Boolean): String {
    return if (isGuest) {
      AppPreferencesRepository.GUEST_READONLY_SCOPE
    } else {
      AppPreferencesRepository.patientScopeKey(patientId)
    }
  }

  fun isFirstLaunchLegalAccepted(
    preferencesRepo: AppPreferencesRepository,
    requiredTermsVersion: String = BackendPrivacyRepository.getDefaultBilingualLegalDocuments().termsVersion,
    requiredPrivacyVersion: String = BackendPrivacyRepository.getDefaultBilingualLegalDocuments().privacyPolicyVersion
  ): Boolean {
    return preferencesRepo.hasAcceptedRequiredLegalVersions(
      scopeKey = AppPreferencesRepository.SCOPE_FIRST_LAUNCH_DEVICE,
      requiredTermsVersion = requiredTermsVersion,
      requiredPrivacyVersion = requiredPrivacyVersion
    )
  }

  suspend fun recordFirstLaunchLegalAcceptance(
    preferencesRepo: AppPreferencesRepository,
    termsVersion: String = BackendPrivacyRepository.getDefaultBilingualLegalDocuments().termsVersion,
    privacyVersion: String = BackendPrivacyRepository.getDefaultBilingualLegalDocuments().privacyPolicyVersion,
    acceptedAtIso: String = nowIsoTimestamp()
  ): LegalAcceptanceRecord? {
    // Dispatchers.Unconfined executes synchronously up to the DataStore IO suspension point,
    // immediately updating AppPreferencesRepository's thread-safe legalAcceptanceCache.
    CoroutineScope(Dispatchers.Unconfined).launch {
      preferencesRepo.recordLegalAcceptance(
        scopeKey = AppPreferencesRepository.SCOPE_FIRST_LAUNCH_DEVICE,
        termsVersion = termsVersion,
        privacyVersion = privacyVersion,
        acceptedAtIso = acceptedAtIso
      )
    }
    return preferencesRepo.getLegalAcceptanceRecord(AppPreferencesRepository.SCOPE_FIRST_LAUNCH_DEVICE)
  }

  suspend fun recordFirstLaunchLegalDecline(
    preferencesRepo: AppPreferencesRepository
  ) {
    CoroutineScope(Dispatchers.Unconfined).launch {
      preferencesRepo.recordLegalDecline(AppPreferencesRepository.SCOPE_FIRST_LAUNCH_DEVICE)
    }
  }

  fun isPurposeConsentGranted(
    preferencesRepo: AppPreferencesRepository,
    patientId: String,
    isGuest: Boolean,
    purpose: String,
    requireServerVerified: Boolean,
    requiredVersion: String = DEFAULT_CONSENT_VERSION
  ): Boolean {
    val scopeKey = resolvePatientScope(patientId, isGuest)
    if (AppPreferencesRepository.isGuestScope(scopeKey)) {
      return false
    }
    val localGranted = preferencesRepo.isContextualConsentGranted(
      scopeKey = scopeKey,
      purposeKey = purpose,
      requiredVersion = requiredVersion
    )
    if (!localGranted) {
      return false
    }
    if (requireServerVerified) {
      val serverRecord = serverVerifiedConsentsByScope[scopeKey]?.get(purpose) ?: return false
      return serverRecord.isGranted && serverRecord.consentVersion == requiredVersion
    }
    return true
  }

  suspend fun recordLocalPurposeConsentChange(
    preferencesRepo: AppPreferencesRepository,
    patientId: String,
    isGuest: Boolean,
    purpose: String,
    isGranted: Boolean,
    consentVersion: String = DEFAULT_CONSENT_VERSION,
    timestampIso: String = nowIsoTimestamp()
  ): ConsentHistoryEntryDto? {
    val scopeKey = resolvePatientScope(patientId, isGuest)
    if (AppPreferencesRepository.isGuestScope(scopeKey)) {
      return null
    }
    CoroutineScope(Dispatchers.Unconfined).launch {
      preferencesRepo.recordContextualConsent(
        scopeKey = scopeKey,
        purposeKey = purpose,
        isGranted = isGranted,
        consentVersion = consentVersion,
        updatedAtIso = timestampIso
      )
    }
    if (!isGranted) {
      // Withdrawing locally immediately invalidates any cached server-verified state
      serverVerifiedConsentsByScope[scopeKey]?.remove(purpose)
    }
    val entry = ConsentHistoryEntryDto(
      eventId = "local_${UUID.randomUUID().toString().take(8)}",
      purpose = purpose,
      action = if (isGranted) "GRANTED_LOCAL" else "WITHDRAWN_LOCAL",
      isGranted = isGranted,
      consentVersion = consentVersion,
      timestamp = timestampIso
    )
    val list = localHistoryByScope.getOrPut(scopeKey) { CopyOnWriteArrayList() }
    list.add(0, entry)
    return entry
  }

  suspend fun recordServerVerifiedPurposeConsent(
    preferencesRepo: AppPreferencesRepository,
    patientId: String,
    isGuest: Boolean,
    result: SingleConsentUpdateResultDto
  ): ConsentHistoryEntryDto? {
    val scopeKey = resolvePatientScope(patientId, isGuest)
    if (AppPreferencesRepository.isGuestScope(scopeKey)) {
      return null
    }
    val ts = (if (result.isGranted) result.grantedAt else result.revokedAt) ?: nowIsoTimestamp()
    val scopeMap = serverVerifiedConsentsByScope.getOrPut(scopeKey) { ConcurrentHashMap() }
    scopeMap[result.purpose] = result

    CoroutineScope(Dispatchers.Unconfined).launch {
      preferencesRepo.recordContextualConsent(
        scopeKey = scopeKey,
        purposeKey = result.purpose,
        isGranted = result.isGranted,
        consentVersion = result.consentVersion,
        updatedAtIso = ts
      )
    }

    val entry = ConsentHistoryEntryDto(
      eventId = "srv_${UUID.randomUUID().toString().take(8)}",
      purpose = result.purpose,
      action = if (result.isGranted) "GRANTED_SERVER" else "WITHDRAWN_SERVER",
      isGranted = result.isGranted,
      consentVersion = result.consentVersion,
      timestamp = ts
    )
    val list = localHistoryByScope.getOrPut(scopeKey) { CopyOnWriteArrayList() }
    list.add(0, entry)
    return entry
  }

  suspend fun syncFromServerDashboard(
    preferencesRepo: AppPreferencesRepository,
    patientId: String,
    isGuest: Boolean,
    dashboard: ConsentDashboardDto
  ) {
    val scopeKey = resolvePatientScope(patientId, isGuest)
    if (AppPreferencesRepository.isGuestScope(scopeKey)) return

    val scopeMap = serverVerifiedConsentsByScope.getOrPut(scopeKey) { ConcurrentHashMap() }
    dashboard.consents.forEach { item ->
      scopeMap[item.purpose] = SingleConsentUpdateResultDto(
        purpose = item.purpose,
        isGranted = item.isGranted,
        consentVersion = item.consentVersion,
        grantedAt = item.grantedAt,
        revokedAt = item.revokedAt,
        activeBookingWarning = null
      )
      if (item.isGranted || item.grantedAt != null || item.revokedAt != null) {
        CoroutineScope(Dispatchers.Unconfined).launch {
          preferencesRepo.recordContextualConsent(
            scopeKey = scopeKey,
            purposeKey = item.purpose,
            isGranted = item.isGranted,
            consentVersion = item.consentVersion,
            updatedAtIso = item.updatedAt ?: item.grantedAt ?: item.revokedAt ?: nowIsoTimestamp()
          )
        }
      }
    }
  }

  fun buildEffectiveConsentCatalog(
    preferencesRepo: AppPreferencesRepository,
    patientId: String,
    isGuest: Boolean,
    isServerAuthenticated: Boolean,
    baseCatalog: List<GranularConsentPurposeDto> = BackendPrivacyRepository.getDefaultGranularConsentCatalog()
  ): List<GranularConsentPurposeDto> {
    val scopeKey = resolvePatientScope(patientId, isGuest)
    if (AppPreferencesRepository.isGuestScope(scopeKey)) {
      return baseCatalog.map { it.copy(isGranted = false) }
    }
    return baseCatalog.map { item ->
      val serverState = serverVerifiedConsentsByScope[scopeKey]?.get(item.purpose)
      val localState = preferencesRepo.getContextualConsentRecord(scopeKey, item.purpose)
      if (isServerAuthenticated && serverState != null) {
        item.copy(
          isGranted = serverState.isGranted,
          consentVersion = serverState.consentVersion,
          grantedAt = serverState.grantedAt,
          revokedAt = serverState.revokedAt
        )
      } else if (!isServerAuthenticated && localState != null) {
        item.copy(
          isGranted = localState.isGranted,
          consentVersion = localState.consentVersion,
          updatedAt = localState.updatedAtIso
        )
      } else {
        item
      }
    }
  }

  fun getMergedHistoryForScope(
    patientId: String,
    isGuest: Boolean,
    serverHistory: List<ConsentHistoryEntryDto> = emptyList()
  ): List<ConsentHistoryEntryDto> {
    val scopeKey = resolvePatientScope(patientId, isGuest)
    if (AppPreferencesRepository.isGuestScope(scopeKey)) {
      return emptyList()
    }
    val localList = localHistoryByScope[scopeKey]?.toList().orEmpty()
    if (serverHistory.isEmpty()) return localList
    if (localList.isEmpty()) return serverHistory
    val seenKeys = HashSet<String>()
    val merged = mutableListOf<ConsentHistoryEntryDto>()
    (serverHistory + localList).forEach { entry ->
      val dedupeKey = "${entry.purpose}_${entry.action}_${entry.timestamp}"
      if (seenKeys.add(dedupeKey)) {
        merged.add(entry)
      }
    }
    return merged
  }

  suspend fun recordContextualConsentDecision(
    preferencesRepo: AppPreferencesRepository,
    patientId: String,
    isGuest: Boolean,
    purpose: String,
    isGranted: Boolean,
    consentVersion: String = DEFAULT_CONSENT_VERSION,
    isServerVerified: Boolean = false
  ): ConsentHistoryEntryDto? {
    return if (isServerVerified) {
      val nowIso = nowIsoTimestamp()
      recordServerVerifiedPurposeConsent(
        preferencesRepo = preferencesRepo,
        patientId = patientId,
        isGuest = isGuest,
        result = SingleConsentUpdateResultDto(
          purpose = purpose,
          isGranted = isGranted,
          consentVersion = consentVersion,
          grantedAt = if (isGranted) nowIso else null,
          revokedAt = if (!isGranted) nowIso else null,
          activeBookingWarning = null
        )
      )
    } else {
      recordLocalPurposeConsentChange(
        preferencesRepo = preferencesRepo,
        patientId = patientId,
        isGuest = isGuest,
        purpose = purpose,
        isGranted = isGranted,
        consentVersion = consentVersion
      )
    }
  }

  fun getLocalConsentHistory(
    patientId: String,
    isGuest: Boolean
  ): List<ConsentHistoryEntryDto> {
    return getMergedHistoryForScope(patientId = patientId, isGuest = isGuest)
  }

  fun getCatalogDefinition(purpose: String): GranularConsentPurposeDto {
    return BackendPrivacyRepository.getDefaultGranularConsentCatalog()
      .firstOrNull { it.purpose == purpose }
      ?: BackendPrivacyRepository.getDefaultGranularConsentCatalog().first()
  }

  fun resetForTesting(context: android.content.Context? = null) {
    localHistoryByScope.clear()
    serverVerifiedConsentsByScope.clear()
    AppPreferencesRepository.resetInMemoryConsentCachesForTesting()
  }
}

/**
 * Reusable dialog for viewing the complete bilingual Terms & Conditions and Privacy Policy
 * from First-Launch, Registration, or anywhere in the app without duplicating policy text inline.
 */
@Composable
fun LegalDocumentViewerDialog(
  isHindi: Boolean,
  initialShowTerms: Boolean = false,
  legalDocs: LegalDocumentsDto = BackendPrivacyRepository.getDefaultBilingualLegalDocuments(),
  onDismiss: () -> Unit
) {
  var showTermsTab by remember(initialShowTerms) { mutableStateOf(initialShowTerms) }

  AlertDialog(
    onDismissRequest = onDismiss,
    title = {
      Column {
        Text(
          text = if (isHindi)
            "आयुव्द्वार नियम एवं गोपनीयता नीति"
          else
            "AYUVDWAR Terms & Privacy Policy",
          fontWeight = FontWeight.Bold,
          fontSize = 16.sp,
          color = TextDark
        )
        Text(
          text = "Terms v${legalDocs.termsVersion} • Privacy v${legalDocs.privacyPolicyVersion}",
          fontSize = 11.sp,
          color = TextMuted
        )
      }
    },
    text = {
      Column(
        modifier = Modifier
          .fillMaxWidth()
          .heightIn(max = 420.dp)
      ) {
        Row(
          modifier = Modifier.fillMaxWidth(),
          horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
          FilterChip(
            selected = showTermsTab,
            onClick = { showTermsTab = true },
            label = {
              Text(
                if (isHindi) "नियम एवं शर्तें (Terms)" else "Terms & Conditions",
                fontSize = 11.sp
              )
            },
            modifier = Modifier.testTag("legal_viewer_tab_terms")
          )
          FilterChip(
            selected = !showTermsTab,
            onClick = { showTermsTab = false },
            label = {
              Text(
                if (isHindi) "गोपनीयता नीति (Privacy)" else "Privacy Policy",
                fontSize = 11.sp
              )
            },
            modifier = Modifier.testTag("legal_viewer_tab_privacy")
          )
        }

        Spacer(modifier = Modifier.height(8.dp))

        Column(
          modifier = Modifier
            .fillMaxWidth()
            .weight(1f, fill = false)
            .verticalScroll(rememberScrollState()),
          verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
          if (showTermsTab) {
            Surface(
              shape = RoundedCornerShape(8.dp),
              color = EmergencyRed.copy(alpha = 0.12f),
              modifier = Modifier.fillMaxWidth().testTag("legal_viewer_non_emergency_disclaimer")
            ) {
              Column(modifier = Modifier.padding(10.dp)) {
                Text(
                  text = if (isHindi) legalDocs.nonEmergencyDisclaimerHi else legalDocs.nonEmergencyDisclaimerEn,
                  fontSize = 11.sp,
                  color = EmergencyRed,
                  fontWeight = FontWeight.Bold
                )
              }
            }
            legalDocs.termsSections.forEach { sec ->
              Surface(
                shape = RoundedCornerShape(8.dp),
                color = SurfaceBackground,
                modifier = Modifier.fillMaxWidth()
              ) {
                Column(modifier = Modifier.padding(10.dp)) {
                  Text(
                    text = if (isHindi) sec.titleHi else sec.titleEn,
                    fontWeight = FontWeight.Bold,
                    fontSize = 12.sp,
                    color = StaffNavy
                  )
                  Spacer(modifier = Modifier.height(4.dp))
                  Text(
                    text = if (isHindi) sec.bodyHi else sec.bodyEn,
                    fontSize = 11.sp,
                    color = TextDark
                  )
                }
              }
            }
          } else {
            Surface(
              shape = RoundedCornerShape(8.dp),
              color = WarningLight,
              modifier = Modifier.fillMaxWidth().testTag("legal_viewer_owner_placeholders")
            ) {
              Column(modifier = Modifier.padding(10.dp)) {
                Text(
                  text = if (isHindi) legalDocs.ownerConfirmationNoticeHi else legalDocs.ownerConfirmationNoticeEn,
                  fontSize = 11.sp,
                  color = WarningAmber,
                  fontWeight = FontWeight.SemiBold
                )
              }
            }
            legalDocs.privacyPolicySections.forEach { sec ->
              Surface(
                shape = RoundedCornerShape(8.dp),
                color = SurfaceBackground,
                modifier = Modifier.fillMaxWidth()
              ) {
                Column(modifier = Modifier.padding(10.dp)) {
                  Text(
                    text = if (isHindi) sec.titleHi else sec.titleEn,
                    fontWeight = FontWeight.Bold,
                    fontSize = 12.sp,
                    color = TealPrimary
                  )
                  Spacer(modifier = Modifier.height(4.dp))
                  Text(
                    text = if (isHindi) sec.bodyHi else sec.bodyEn,
                    fontSize = 11.sp,
                    color = TextDark
                  )
                }
              }
            }
          }
        }
      }
    },
    confirmButton = {
      Button(
        onClick = onDismiss,
        colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
        modifier = Modifier.heightIn(min = 48.dp).testTag("legal_viewer_close_btn")
      ) {
        Text(if (isHindi) "बंद करें (Close)" else "Close")
      }
    },
    dismissButton = {
      val viewerContext = LocalContext.current
      TextButton(
        onClick = {
          try {
            val webIntent = android.content.Intent(
              android.content.Intent.ACTION_VIEW,
              android.net.Uri.parse("https://nityaayu.co.in")
            )
            viewerContext.startActivity(webIntent)
          } catch (_: Exception) {}
        },
        modifier = Modifier.heightIn(min = 48.dp).testTag("legal_viewer_open_web_btn")
      ) {
        Icon(Icons.Filled.OpenInNew, contentDescription = null, modifier = Modifier.size(16.dp), tint = TealPrimary)
        Spacer(modifier = Modifier.width(4.dp))
        Text("NityaAyu.co.in", color = TealPrimary, fontWeight = FontWeight.SemiBold)
      }
    },
    modifier = Modifier.testTag("legal_document_viewer_dialog")
  )
}

/**
 * Organized First-Launch Legal Consent Card.
 *
 * - Presents Terms & Conditions and Privacy Policy clearly with version numbers.
 * - Keeps mandatory platform Terms/Privacy separate from optional health-data sharing consents.
 * - Records accepted policy versions and ISO timestamp in [AppPreferencesRepository].
 * - Once accepted for the current versions, collapses into a compact badge so the user is
 *   never repeatedly prompted unless the policy version changes.
 */
@Composable
fun FirstLaunchLegalConsentCard(
  isHindi: Boolean,
  isAccepted: Boolean,
  acceptedRecord: LegalAcceptanceRecord?,
  legalDocs: LegalDocumentsDto = BackendPrivacyRepository.getDefaultBilingualLegalDocuments(),
  onAcceptLegal: () -> Unit,
  onDeclineLegal: () -> Unit,
  onOpenLegalViewer: (showTermsFirst: Boolean) -> Unit,
  declineNotice: String? = null,
  modifier: Modifier = Modifier
) {
  if (isAccepted) {
    Surface(
      shape = RoundedCornerShape(12.dp),
      color = SuccessLight,
      border = BorderStroke(1.dp, SuccessGreen.copy(alpha = 0.45f)),
      modifier = modifier
        .fillMaxWidth()
        .testTag("first_launch_accepted_badge")
    ) {
      Row(
        modifier = Modifier
          .fillMaxWidth()
          .padding(horizontal = 12.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
      ) {
        Row(
          verticalAlignment = Alignment.CenterVertically,
          modifier = Modifier.weight(1f)
        ) {
          Icon(
            Icons.Filled.VerifiedUser,
            contentDescription = null,
            tint = SuccessGreen,
            modifier = Modifier.size(18.dp)
          )
          Spacer(modifier = Modifier.width(8.dp))
          Column {
            Text(
              text = if (isHindi)
                "नियम एवं गोपनीयता नीति स्वीकृत (${acceptedRecord?.acceptedTermsVersion ?: legalDocs.termsVersion})"
              else
                "Terms & Privacy Accepted (${acceptedRecord?.acceptedTermsVersion ?: legalDocs.termsVersion})",
              fontWeight = FontWeight.Bold,
              fontSize = 11.sp,
              color = SuccessGreen
            )
            Text(
              text = if (isHindi)
                "स्वास्थ्य डेटा साझाकरण सहमति सेवा उपयोग के समय अलग से पूछी जाती है।"
              else
                "Optional health-data sharing consent is requested separately at service use.",
              fontSize = 10.sp,
              color = TextDark
            )
          }
        }
        TextButton(
          onClick = { onOpenLegalViewer(false) },
          modifier = Modifier.testTag("auth_open_legal_viewer_btn")
        ) {
          Text(
            text = if (isHindi) "नीति देखें" else "View Policy",
            fontSize = 11.sp,
            fontWeight = FontWeight.Bold,
            color = TealPrimary
          )
        }
      }
    }
    return
  }

  Card(
    shape = RoundedCornerShape(14.dp),
    colors = CardDefaults.cardColors(containerColor = NityaIvory),
    border = BorderStroke(1.5.dp, NityaGold),
    elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
    modifier = modifier
      .fillMaxWidth()
      .testTag("first_launch_legal_consent_card")
  ) {
    Column(
      modifier = Modifier.padding(14.dp),
      verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
      Row(verticalAlignment = Alignment.CenterVertically) {
        Icon(
          Icons.Filled.Gavel,
          contentDescription = null,
          tint = NityaDeepEmerald,
          modifier = Modifier.size(20.dp)
        )
        Spacer(modifier = Modifier.width(8.dp))
        Column {
          Text(
            text = if (isHindi)
              "प्रथम-लॉन्च नियम एवं गोपनीयता सहमति (First-Launch Terms & Privacy)"
            else
              "First-Launch Terms & Privacy Policy Notice",
            fontWeight = FontWeight.Bold,
            fontSize = 13.sp,
            color = NityaDeepEmerald
          )
          Text(
            text = "Terms: v${legalDocs.termsVersion} • Privacy: v${legalDocs.privacyPolicyVersion}",
            fontSize = 10.sp,
            color = TextMuted
          )
        }
      }

      Text(
        text = if (isHindi)
          "1. अनिवार्य प्लेटफ़ॉर्म नियम: आयुव्द्वार एक स्वास्थ्य समन्वय प्लेटफ़ॉर्म है, अस्पताल या आपातकालीन सेवा नहीं (आपातकाल में 108/112 डायल करें)।\n2. अलग स्वास्थ्य डेटा सहमति: डॉक्टर, नर्स या लैब पार्टनर के साथ आपका स्वास्थ्य डेटा स्वचालित रूप से साझा नहीं किया जाता; प्रत्येक सेवा बुक करते समय अलग से वैकल्पिक सहमति मांगी जाएगी।"
        else
          "1. Platform Terms: AYUVDWAR is a healthcare coordination platform, not a hospital or emergency provider (dial 108/112 in emergencies).\n2. Separate Health-Data Consent: Accepting platform Terms does NOT automatically share your health records. Optional sharing consent is requested separately when booking doctors, nurses, or labs.",
        fontSize = 11.sp,
        color = TextDark,
        lineHeight = 15.sp
      )

      Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(8.dp)
      ) {
        OutlinedButton(
          onClick = { onOpenLegalViewer(true) },
          modifier = Modifier
            .weight(1f)
            .testTag("first_launch_view_terms_btn")
        ) {
          Text(if (isHindi) "नियम पढ़ें (Terms)" else "Read Terms", fontSize = 11.sp)
        }
        OutlinedButton(
          onClick = { onOpenLegalViewer(false) },
          modifier = Modifier
            .weight(1f)
            .testTag("first_launch_view_privacy_btn")
        ) {
          Text(if (isHindi) "गोपनीयता नीति" else "Read Privacy", fontSize = 11.sp)
        }
      }

      if (!declineNotice.isNullOrBlank()) {
        Surface(
          shape = RoundedCornerShape(8.dp),
          color = WarningLight,
          modifier = Modifier.fillMaxWidth().testTag("first_launch_decline_notice")
        ) {
          Text(
            text = declineNotice,
            fontSize = 11.sp,
            color = TextDark,
            modifier = Modifier.padding(8.dp)
          )
        }
      }

      Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(8.dp)
      ) {
        OutlinedButton(
          onClick = onDeclineLegal,
          colors = ButtonDefaults.outlinedButtonColors(contentColor = EmergencyRed),
          border = BorderStroke(1.dp, EmergencyRed),
          modifier = Modifier
            .weight(1f)
            .testTag("first_launch_decline_legal_btn")
        ) {
          Text(if (isHindi) "अस्वीकार करें" else "Decline", fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
        }
        Button(
          onClick = onAcceptLegal,
          colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
          modifier = Modifier
            .weight(1.3f)
            .testTag("first_launch_accept_legal_btn")
        ) {
          Text(
            text = if (isHindi) "नियम एवं नीति स्वीकार करें" else "Accept Terms & Privacy",
            fontSize = 11.sp,
            fontWeight = FontWeight.Bold
          )
        }
      }
    }
  }
}

/**
 * Reusable Point-of-Use Contextual Service Consent Dialog.
 *
 * Displayed before sharing patient information with doctors, labs, nurses, or partners
 * (`MARKETPLACE_SERVICE_DELIVERY`, `HOME_CARE_CLINICAL_DELIVERY`, `CARE_RECORD_PROCESSING`,
 * `EMERGENCY_CONTACT_DISCLOSURE`).
 */
@Composable
fun ServicePurposeConsentDialog(
  purpose: String,
  isHindi: Boolean,
  isSubmitting: Boolean = false,
  titleEn: String? = null,
  titleHi: String? = null,
  explanationEn: String? = null,
  explanationHi: String? = null,
  dataSharedSummaryEn: String? = null,
  dataSharedSummaryHi: String? = null,
  onGrantConsent: () -> Unit,
  onDeclineConsent: () -> Unit
) {
  val item = remember(purpose) { NityaAyuConsentGovernanceManager.getCatalogDefinition(purpose) }

  AlertDialog(
    onDismissRequest = { if (!isSubmitting) onDeclineConsent() },
    title = {
      Column {
        Text(
          text = if (isHindi)
            titleHi ?: "सेवा-विशिष्ट डेटा साझाकरण सहमति आवश्यक"
          else
            titleEn ?: "Service-Specific Data Sharing Consent Required",
          fontWeight = FontWeight.Bold,
          fontSize = 15.sp,
          color = TextDark
        )
        Text(
          text = "${if (isHindi) item.titleHi else item.titleEn} (${item.purpose} • v${item.consentVersion})",
          fontSize = 11.sp,
          color = TealPrimary,
          fontWeight = FontWeight.SemiBold
        )
      }
    },
    text = {
      Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(
          text = if (isHindi) explanationHi ?: item.descriptionHi else explanationEn ?: item.descriptionEn,
          fontSize = 12.sp,
          color = TextDark
        )
        Surface(
          shape = RoundedCornerShape(8.dp),
          color = SurfaceBackground,
          modifier = Modifier.fillMaxWidth()
        ) {
          Column(
            modifier = Modifier.padding(10.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp)
          ) {
            Text(
              text = if (isHindi)
                "• साझा किया जाने वाला डेटा: ${dataSharedSummaryHi ?: item.dataSharedHi}"
              else
                "• Data Shared: ${dataSharedSummaryEn ?: item.dataSharedEn}",
              fontSize = 11.sp,
              color = TextDark
            )
            Text(
              text = if (isHindi)
                "• कौन प्राप्त करेगा: ${item.recipientsHi}"
              else
                "• Recipients: ${item.recipientsEn}",
              fontSize = 11.sp,
              color = TextDark
            )
            Text(
              text = if (isHindi)
                "• सहमति वापस लेने का अधिकार: ${item.workflowImpactHi}"
              else
                "• Right to Withdraw: ${item.workflowImpactEn}",
              fontSize = 11.sp,
              color = StaffNavy
            )
          }
        }
      }
    },
    confirmButton = {
      Button(
        onClick = onGrantConsent,
        enabled = !isSubmitting,
        colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
        modifier = Modifier.testTag("contextual_consent_grant_btn")
      ) {
        Text(
          text = if (isHindi) "सहमति दें और आगे बढ़ें" else "Allow & Continue",
          fontSize = 12.sp,
          fontWeight = FontWeight.Bold
        )
      }
    },
    dismissButton = {
      OutlinedButton(
        onClick = onDeclineConsent,
        enabled = !isSubmitting,
        colors = ButtonDefaults.outlinedButtonColors(contentColor = EmergencyRed),
        modifier = Modifier.testTag("contextual_consent_decline_btn")
      ) {
        Text(
          text = if (isHindi) "अस्वीकार करें (साझा न करें)" else "Decline (Do Not Share)",
          fontSize = 12.sp
        )
      }
    },
    modifier = Modifier.testTag("contextual_consent_dialog_$purpose")
  )
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun PatientPrivacyRightsSection(
  patientId: String,
  isGuest: Boolean,
  isHindi: Boolean,
  backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance,
  appSessionState: AppSessionState = AppSessionState.LOCAL_DEBUG_DEMO,
  authRepository: BackendAuthRepository? = null,
  privacyRepository: BackendPrivacyRepository? = null,
  onSessionExpiredOrRevoked: () -> Unit = {}
) {
  val context = LocalContext.current
  val coroutineScope = rememberCoroutineScope()
  val preferencesRepo = remember(context) { AppPreferencesRepository.getInstance(context.applicationContext) }
  val repo = remember(privacyRepository, backendClient, authRepository) {
    privacyRepository ?: BackendPrivacyRepository(backendClient, authRepository)
  }

  val isReadOnlyGuest = isGuest || appSessionState == AppSessionState.GUEST_PREVIEW
  val isServerAuthenticated =
    appSessionState == AppSessionState.SERVER_AUTHENTICATED &&
      !isReadOnlyGuest &&
      backendClient.hasActiveSessionToken()

  var activeSubTab by remember { mutableStateOf(PrivacyCenterSubTab.CONSENT_MANAGEMENT) }
  var legalDocs by remember { mutableStateOf(BackendPrivacyRepository.getDefaultBilingualLegalDocuments()) }
  var serverCatalogSnapshot by remember {
    mutableStateOf(BackendPrivacyRepository.getDefaultGranularConsentCatalog())
  }
  var consentRefreshVersion by remember { mutableIntStateOf(0) }

  val consentsList = remember(patientId, isReadOnlyGuest, isServerAuthenticated, serverCatalogSnapshot, consentRefreshVersion) {
    NityaAyuConsentGovernanceManager.buildEffectiveConsentCatalog(
      preferencesRepo = preferencesRepo,
      patientId = patientId,
      isGuest = isReadOnlyGuest,
      isServerAuthenticated = isServerAuthenticated,
      baseCatalog = serverCatalogSnapshot
    )
  }

  var serverConsentHistory by remember { mutableStateOf<List<ConsentHistoryEntryDto>>(emptyList()) }
  val consentHistory = remember(patientId, isReadOnlyGuest, serverConsentHistory, consentRefreshVersion) {
    NityaAyuConsentGovernanceManager.getMergedHistoryForScope(
      patientId = patientId,
      isGuest = isReadOnlyGuest,
      serverHistory = serverConsentHistory
    )
  }

  var retentionSummary by remember { mutableStateOf<AccountRetentionSummaryDto?>(null) }
  var accountRequests by remember { mutableStateOf<List<AccountLifecycleRequestDto>>(emptyList()) }
  var dataRightsRequests by remember { mutableStateOf<List<DataRightsRequestDto>>(emptyList()) }
  var grievances by remember { mutableStateOf<List<PrivacyGrievanceDto>>(emptyList()) }
  var latestExport by remember { mutableStateOf<PersonalDataExportDto?>(null) }

  var isBusy by remember { mutableStateOf(false) }
  var statusMessage by remember { mutableStateOf<String?>(null) }
  var errorMessage by remember { mutableStateOf<String?>(null) }

  // Account Deactivation / Deletion Form State
  var selectedAccountRequestType by remember { mutableStateOf("TEMPORARY_DEACTIVATION") }
  var accountRequestReason by remember { mutableStateOf("") }
  var confirmedAccountConsequences by remember { mutableStateOf(false) }

  // Data Rights Request Form State
  var selectedDataRightType by remember { mutableStateOf("DATA_CORRECTION") }
  var dataRightTargetField by remember { mutableStateOf("city,pincode") }
  var dataRightDetails by remember { mutableStateOf("") }
  var proposedCity by remember { mutableStateOf("") }
  var proposedPincode by remember { mutableStateOf("") }

  // Grievance Form State
  var grievanceCategory by remember { mutableStateOf("CONSENT_AND_DATA_SHARING") }
  var grievanceSubject by remember { mutableStateOf("") }
  var grievanceDescription by remember { mutableStateOf("") }

  fun handleApiFailure(result: BackendApiResult<*>) {
    when (result) {
      is BackendApiResult.Unauthorized -> {
        errorMessage = if (isHindi) result.messageHi else result.messageEn
        onSessionExpiredOrRevoked()
      }
      is BackendApiResult.ValidationError -> {
        errorMessage = if (isHindi) result.messageHi else result.messageEn
      }
      is BackendApiResult.ApiError -> {
        errorMessage = if (isHindi) result.messageHi else result.messageEn
      }
      is BackendApiResult.NetworkError -> {
        errorMessage = if (isHindi) result.messageHi else result.messageEn
      }
      is BackendApiResult.OfflineMode -> {
        errorMessage = if (isHindi) result.messageHi else result.messageEn
      }
      is BackendApiResult.Success -> Unit
    }
  }

  fun refreshServerPrivacyData() {
    if (!isServerAuthenticated) return
    coroutineScope.launch {
      isBusy = true
      when (val docsRes = repo.fetchLegalDocuments()) {
        is BackendApiResult.Success -> legalDocs = docsRes.data
        else -> Unit
      }
      when (val consentRes = repo.fetchConsentDashboard()) {
        is BackendApiResult.Success -> {
          serverCatalogSnapshot = consentRes.data.consents
          serverConsentHistory = consentRes.data.history
          NityaAyuConsentGovernanceManager.syncFromServerDashboard(
            preferencesRepo = preferencesRepo,
            patientId = patientId,
            isGuest = isReadOnlyGuest,
            dashboard = consentRes.data
          )
          consentRefreshVersion += 1
        }
        is BackendApiResult.Unauthorized -> {
          handleApiFailure(consentRes)
          isBusy = false
          return@launch
        }
        else -> Unit
      }
      when (val retRes = repo.fetchRetentionSummary()) {
        is BackendApiResult.Success -> retentionSummary = retRes.data
        else -> Unit
      }
      when (val accRes = repo.listAccountLifecycleRequests()) {
        is BackendApiResult.Success -> accountRequests = accRes.data
        else -> Unit
      }
      when (val drRes = repo.listDataRightsRequests()) {
        is BackendApiResult.Success -> dataRightsRequests = drRes.data
        else -> Unit
      }
      when (val grvRes = repo.listPrivacyGrievances()) {
        is BackendApiResult.Success -> grievances = grvRes.data
        else -> Unit
      }
      isBusy = false
    }
  }

  LaunchedEffect(isServerAuthenticated, patientId) {
    if (isServerAuthenticated) {
      refreshServerPrivacyData()
    }
  }

  Card(
    shape = RoundedCornerShape(16.dp),
    colors = CardDefaults.cardColors(containerColor = CardWhite),
    border = BorderStroke(1.dp, BorderMuted),
    elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
    modifier = Modifier
      .fillMaxWidth()
      .testTag("privacy_rights_section_card")
  ) {
    Column(modifier = Modifier.padding(16.dp)) {
      // Section Header
      Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
      ) {
        Row(
          verticalAlignment = Alignment.CenterVertically,
          modifier = Modifier.weight(1f).padding(end = 8.dp)
        ) {
          Icon(
            Icons.Filled.VerifiedUser,
            contentDescription = "Privacy & Data Rights",
            tint = TealPrimary,
            modifier = Modifier.size(22.dp)
          )
          Spacer(modifier = Modifier.width(8.dp))
          Column {
            Text(
              text = if (isHindi)
                "गोपनीयता, DPDP सहमति एवं मरीज डेटा अधिकार"
              else
                "Privacy, DPDP Consent & Patient Data Rights",
              fontWeight = FontWeight.Bold,
              fontSize = 15.sp,
              color = TextDark
            )
            Text(
              text = if (isHindi)
                "द्विभाषी नीति • अलग-अलग सहमति • डेटा निर्यात • खाता निष्क्रियता/विलोपन"
              else
                "Bilingual Policy • Granular Consent • Data Export • Account Deactivation/Deletion",
              fontSize = 11.sp,
              color = TextMuted
            )
          }
        }
        if (isServerAuthenticated) {
          IconButton(
            onClick = { refreshServerPrivacyData() },
            modifier = Modifier
              .sizeIn(minWidth = 48.dp, minHeight = 48.dp)
              .minimumInteractiveComponentSize()
              .testTag("privacy_refresh_btn")
          ) {
            Icon(Icons.Filled.Refresh, contentDescription = "Refresh Privacy Center", tint = TealPrimary)
          }
        }
      }

      Spacer(modifier = Modifier.height(12.dp))

      // 5 Sub-Tab Selector Buttons
      FlowRow(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp)
      ) {
        FilterChip(
          selected = activeSubTab == PrivacyCenterSubTab.CONSENT_MANAGEMENT,
          onClick = { activeSubTab = PrivacyCenterSubTab.CONSENT_MANAGEMENT },
          label = {
            Text(
              text = if (isHindi) "1. सहमति (Consents)" else "1. Consents",
              fontSize = 11.sp
            )
          },
          modifier = Modifier.testTag("privacy_subtab_consents")
        )
        FilterChip(
          selected = activeSubTab == PrivacyCenterSubTab.PRIVACY_POLICY,
          onClick = { activeSubTab = PrivacyCenterSubTab.PRIVACY_POLICY },
          label = {
            Text(
              text = if (isHindi) "2. गोपनीयता नीति" else "2. Privacy Policy",
              fontSize = 11.sp
            )
          },
          modifier = Modifier.testTag("privacy_subtab_policy")
        )
        FilterChip(
          selected = activeSubTab == PrivacyCenterSubTab.TERMS_AND_CONDITIONS,
          onClick = { activeSubTab = PrivacyCenterSubTab.TERMS_AND_CONDITIONS },
          label = {
            Text(
              text = if (isHindi) "3. नियम एवं शर्तें" else "3. Terms",
              fontSize = 11.sp
            )
          },
          modifier = Modifier.testTag("privacy_subtab_terms")
        )
        FilterChip(
          selected = activeSubTab == PrivacyCenterSubTab.DATA_RIGHTS_AND_GRIEVANCE,
          onClick = { activeSubTab = PrivacyCenterSubTab.DATA_RIGHTS_AND_GRIEVANCE },
          label = {
            Text(
              text = if (isHindi) "4. डेटा अधिकार एवं शिकायत" else "4. Data Rights & Grievance",
              fontSize = 11.sp
            )
          },
          modifier = Modifier.testTag("privacy_subtab_rights")
        )
        FilterChip(
          selected = activeSubTab == PrivacyCenterSubTab.ACCOUNT_DEACTIVATION_DELETION,
          onClick = { activeSubTab = PrivacyCenterSubTab.ACCOUNT_DEACTIVATION_DELETION },
          label = {
            Text(
              text = if (isHindi) "5. खाता निष्क्रिय/हटाएं" else "5. Deactivate / Delete",
              fontSize = 11.sp
            )
          },
          modifier = Modifier.testTag("privacy_subtab_account")
        )
      }

      if (statusMessage != null) {
        Spacer(modifier = Modifier.height(8.dp))
        Surface(
          shape = RoundedCornerShape(8.dp),
          color = TealLight,
          modifier = Modifier.fillMaxWidth().testTag("privacy_status_banner")
        ) {
          Text(
            text = statusMessage!!,
            fontSize = 12.sp,
            color = TealPrimary,
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier.padding(10.dp)
          )
        }
      }

      if (errorMessage != null) {
        Spacer(modifier = Modifier.height(8.dp))
        Surface(
          shape = RoundedCornerShape(8.dp),
          color = EmergencyRed.copy(alpha = 0.12f),
          modifier = Modifier.fillMaxWidth().testTag("privacy_error_banner")
        ) {
          Text(
            text = errorMessage!!,
            fontSize = 12.sp,
            color = EmergencyRed,
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier.padding(10.dp)
          )
        }
      }

      Spacer(modifier = Modifier.height(12.dp))

      when (activeSubTab) {
        // ====================================================================
        // SUB-TAB 1: GRANULAR PATIENT CONSENT MANAGEMENT
        // ====================================================================
        PrivacyCenterSubTab.CONSENT_MANAGEMENT -> {
          Text(
            text = if (isHindi)
              "उद्देश्य-आधारित सहमति प्रबंधन (कभी भी एक साथ अनिवार्य चेकबॉक्स में बंधा नहीं)"
            else
              "Granular Purpose-Specific Consent Controls (Never Bundled Into One Mandatory Checkbox)",
            fontWeight = FontWeight.Bold,
            fontSize = 13.sp,
            color = TextDark
          )
          Spacer(modifier = Modifier.height(4.dp))
          Text(
            text = if (isHindi)
              "प्रत्येक उद्देश्य के लिए आप देख सकते हैं कि कौन-सा डेटा साझा होता है, इसे कौन प्राप्त करता है, और आप स्वतंत्र रूप से सहमति दे या वापस ले सकते हैं।"
            else
              "Review what information is shared for each purpose, who can access it, and independently grant or withdraw consent at any time.",
            fontSize = 11.sp,
            color = TextMuted
          )

          if (!isServerAuthenticated && !isReadOnlyGuest) {
            Spacer(modifier = Modifier.height(6.dp))
            Surface(
              shape = RoundedCornerShape(8.dp),
              color = WarningLight,
              modifier = Modifier.fillMaxWidth().testTag("consent_local_only_mode_notice")
            ) {
              Text(
                text = if (isHindi)
                  "लोकल/ऑफ़लाइन सत्र: यहाँ बदली गई सहमति केवल स्थानीय डिवाइस पर सहेजी जाती है। सर्वर डेटा साझाकरण के लिए सर्वर-प्रमाणित सत्र आवश्यक है।"
                else
                  "Local/Offline Session: Consent changes here are saved locally on-device only. Server data sharing requires a server-authenticated session.",
                fontSize = 11.sp,
                color = TextDark,
                modifier = Modifier.padding(8.dp)
              )
            }
          }

          Spacer(modifier = Modifier.height(10.dp))

          consentsList.forEach { item ->
            Surface(
              shape = RoundedCornerShape(10.dp),
              color = SurfaceBackground,
              modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 4.dp)
                .testTag("consent_card_${item.purpose}")
            ) {
              Column(modifier = Modifier.padding(12.dp)) {
                Row(
                  modifier = Modifier.fillMaxWidth(),
                  horizontalArrangement = Arrangement.SpaceBetween,
                  verticalAlignment = Alignment.CenterVertically
                ) {
                  Column(modifier = Modifier.weight(1f)) {
                    Text(
                      text = if (isHindi) item.titleHi else item.titleEn,
                      fontWeight = FontWeight.Bold,
                      fontSize = 13.sp,
                      color = TextDark
                    )
                    Text(
                      text = "${item.purpose} • v${item.consentVersion}",
                      fontSize = 10.sp,
                      color = TextMuted
                    )
                  }
                  StatusPill(
                    text = if (item.isGranted) {
                      if (isHindi) "स्वीकृत (GRANTED)" else "GRANTED"
                    } else {
                      if (isHindi) "अस्वीकृत/वापस (WITHDRAWN)" else "NOT GRANTED"
                    },
                    bg = if (item.isGranted) TealLight else WarningLight,
                    textColor = if (item.isGranted) TealPrimary else WarningAmber
                  )
                }

                Spacer(modifier = Modifier.height(6.dp))
                Text(
                  text = if (isHindi) item.descriptionHi else item.descriptionEn,
                  fontSize = 11.sp,
                  color = TextDark
                )
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                  text = if (isHindi)
                    "साझा डेटा: ${item.dataSharedHi}"
                  else
                    "Data Shared: ${item.dataSharedEn}",
                  fontSize = 11.sp,
                  color = TextMuted
                )
                Text(
                  text = if (isHindi)
                    "प्राप्तकर्ता: ${item.recipientsHi}"
                  else
                    "Who Can Access: ${item.recipientsEn}",
                  fontSize = 11.sp,
                  color = TextMuted
                )
                Text(
                  text = if (isHindi)
                    "वापस लेने का प्रभाव: ${item.workflowImpactHi}"
                  else
                    "Withdrawal Impact: ${item.workflowImpactEn}",
                  fontSize = 11.sp,
                  color = StaffNavy
                )

                Spacer(modifier = Modifier.height(8.dp))
                Row(
                  modifier = Modifier.fillMaxWidth(),
                  horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                  Button(
                    onClick = {
                      errorMessage = null
                      statusMessage = null
                      if (!isServerAuthenticated) {
                        coroutineScope.launch {
                          NityaAyuConsentGovernanceManager.recordLocalPurposeConsentChange(
                            preferencesRepo = preferencesRepo,
                            patientId = patientId,
                            isGuest = isReadOnlyGuest,
                            purpose = item.purpose,
                            isGranted = true,
                            consentVersion = item.consentVersion
                          )
                          consentRefreshVersion += 1
                          statusMessage = if (isHindi)
                            "${item.titleHi}: स्थानीय सहमति प्रदान की गई (v${item.consentVersion})।"
                          else
                            "${item.titleEn}: Local consent granted (v${item.consentVersion})."
                        }
                        return@Button
                      }
                      coroutineScope.launch {
                        isBusy = true
                        when (val res = repo.updateSingleConsent(item.purpose, true, item.consentVersion)) {
                          is BackendApiResult.Success -> {
                            NityaAyuConsentGovernanceManager.recordServerVerifiedPurposeConsent(
                              preferencesRepo = preferencesRepo,
                              patientId = patientId,
                              isGuest = isReadOnlyGuest,
                              result = res.data
                            )
                            consentRefreshVersion += 1
                            statusMessage = if (isHindi)
                              "${item.titleHi}: सहमति सर्वर पर रिकॉर्ड की गई (v${res.data.consentVersion})।"
                            else
                              "${item.titleEn}: Consent granted and audited (v${res.data.consentVersion})."
                            refreshServerPrivacyData()
                          }
                          else -> handleApiFailure(res)
                        }
                        isBusy = false
                      }
                    },
                    enabled = !isReadOnlyGuest && !isBusy && !item.isGranted,
                    colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
                    modifier = Modifier
                      .weight(1f)
                      .testTag("consent_grant_${item.purpose}")
                  ) {
                    Text(if (isHindi) "सहमति दें (Grant)" else "Grant Consent", fontSize = 11.sp)
                  }

                  OutlinedButton(
                    onClick = {
                      errorMessage = null
                      statusMessage = null
                      if (!isServerAuthenticated) {
                        coroutineScope.launch {
                          NityaAyuConsentGovernanceManager.recordLocalPurposeConsentChange(
                            preferencesRepo = preferencesRepo,
                            patientId = patientId,
                            isGuest = isReadOnlyGuest,
                            purpose = item.purpose,
                            isGranted = false,
                            consentVersion = item.consentVersion
                          )
                          consentRefreshVersion += 1
                          statusMessage = if (isHindi)
                            "${item.titleHi}: स्थानीय सहमति वापस ले ली गई।"
                          else
                            "${item.titleEn}: Local consent withdrawn."
                        }
                        return@OutlinedButton
                      }
                      coroutineScope.launch {
                        isBusy = true
                        when (
                          val res = repo.updateSingleConsent(
                            purpose = item.purpose,
                            isGranted = false,
                            consentVersion = item.consentVersion,
                            withdrawalReason = "Withdrawn by patient in Privacy & Consent Center"
                          )
                        ) {
                          is BackendApiResult.Success -> {
                            NityaAyuConsentGovernanceManager.recordServerVerifiedPurposeConsent(
                              preferencesRepo = preferencesRepo,
                              patientId = patientId,
                              isGuest = isReadOnlyGuest,
                              result = res.data
                            )
                            consentRefreshVersion += 1
                            val warningSuffix = res.data.activeBookingWarning?.let { " ($it)" } ?: ""
                            statusMessage = (if (isHindi)
                              "${item.titleHi}: सहमति वापस ले ली गई।"
                            else
                              "${item.titleEn}: Consent withdrawn and audited.") + warningSuffix
                            refreshServerPrivacyData()
                          }
                          else -> handleApiFailure(res)
                        }
                        isBusy = false
                      }
                    },
                    enabled = !isReadOnlyGuest && !isBusy && item.isGranted,
                    modifier = Modifier
                      .weight(1f)
                      .testTag("consent_withdraw_${item.purpose}")
                  ) {
                    Text(if (isHindi) "वापस लें (Withdraw)" else "Withdraw Consent", fontSize = 11.sp)
                  }
                }
              }
            }
          }

          Spacer(modifier = Modifier.height(10.dp))
          Text(
            text = if (isHindi) "सहमति ऑडिट इतिहास (Consent Audit History)" else "Consent Audit History",
            fontWeight = FontWeight.Bold,
            fontSize = 12.sp,
            color = TextDark,
            modifier = Modifier.testTag("consent_audit_history_header")
          )
          Spacer(modifier = Modifier.height(4.dp))
          if (consentHistory.isEmpty()) {
            Text(
              text = if (isHindi)
                "अभी तक कोई सहमति परिवर्तन दर्ज नहीं हुआ है।"
              else
                "No consent grant or withdrawal events recorded yet.",
              fontSize = 11.sp,
              color = TextMuted,
              modifier = Modifier.testTag("consent_audit_history_empty")
            )
          } else {
            Column(modifier = Modifier.testTag("consent_audit_history_list")) {
              consentHistory.take(8).forEach { entry ->
                Text(
                  text = "• ${entry.purpose}: ${entry.action} (v${entry.consentVersion}) @ ${entry.timestamp}",
                  fontSize = 11.sp,
                  color = TextMuted,
                  modifier = Modifier
                    .padding(vertical = 2.dp)
                    .testTag("consent_history_item_${entry.purpose}_${entry.action}")
                )
              }
            }
          }
        }

        // ====================================================================
        // SUB-TAB 2: BILINGUAL PRIVACY POLICY (HINDI + ENGLISH)
        // ====================================================================
        PrivacyCenterSubTab.PRIVACY_POLICY -> {
          Text(
            text = if (isHindi)
              "आयुव्द्वार द्विभाषी गोपनीयता नीति (संस्करण ${legalDocs.privacyPolicyVersion})"
            else
              "AYUVDWAR Bilingual Privacy Policy (Version ${legalDocs.privacyPolicyVersion})",
            fontWeight = FontWeight.Bold,
            fontSize = 14.sp,
            color = TextDark,
            modifier = Modifier.testTag("privacy_policy_header")
          )
          Spacer(modifier = Modifier.height(6.dp))

          // Owner Confirmation Placeholder Notice (Never invents registration/address/contact details)
          Surface(
            shape = RoundedCornerShape(8.dp),
            color = WarningLight,
            modifier = Modifier.fillMaxWidth().testTag("privacy_owner_placeholder_notice")
          ) {
            Column(modifier = Modifier.padding(10.dp)) {
              Text(
                text = if (isHindi) legalDocs.ownerConfirmationNoticeHi else legalDocs.ownerConfirmationNoticeEn,
                fontSize = 11.sp,
                color = WarningAmber,
                fontWeight = FontWeight.SemiBold
              )
              Spacer(modifier = Modifier.height(4.dp))
              legalDocs.placeholdersRequiringOwnerConfirmation.forEach { ph ->
                Text(
                  text = "• $ph",
                  fontSize = 10.sp,
                  color = TextDark,
                  fontFamily = FontFamily.Monospace
                )
              }
            }
          }

          Spacer(modifier = Modifier.height(10.dp))

          legalDocs.privacyPolicySections.forEach { sec ->
            Surface(
              shape = RoundedCornerShape(10.dp),
              color = SurfaceBackground,
              modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 4.dp)
                .testTag("policy_section_${sec.sectionId}")
            ) {
              Column(modifier = Modifier.padding(12.dp)) {
                Text(
                  text = "${sec.titleEn} / ${sec.titleHi}",
                  fontWeight = FontWeight.Bold,
                  fontSize = 12.sp,
                  color = TealPrimary
                )
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                  text = sec.bodyEn,
                  fontSize = 11.sp,
                  color = TextDark,
                  lineHeight = 16.sp
                )
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                  text = sec.bodyHi,
                  fontSize = 11.sp,
                  color = TextMuted,
                  lineHeight = 16.sp
                )
              }
            }
          }
        }

        // ====================================================================
        // SUB-TAB 3: BILINGUAL TERMS & CONDITIONS (NON-HOSPITAL DISCLAIMER)
        // ====================================================================
        PrivacyCenterSubTab.TERMS_AND_CONDITIONS -> {
          Text(
            text = if (isHindi)
              "आयुव्द्वार सेवा नियम एवं शर्तें (संस्करण ${legalDocs.termsVersion})"
            else
              "AYUVDWAR Terms & Conditions (Version ${legalDocs.termsVersion})",
            fontWeight = FontWeight.Bold,
            fontSize = 14.sp,
            color = TextDark,
            modifier = Modifier.testTag("terms_conditions_header")
          )
          Spacer(modifier = Modifier.height(6.dp))

          // Mandatory Non-Hospital / Non-Emergency Medical Provider Disclaimer
          Surface(
            shape = RoundedCornerShape(8.dp),
            color = EmergencyRed.copy(alpha = 0.12f),
            modifier = Modifier.fillMaxWidth().testTag("terms_non_emergency_disclaimer")
          ) {
            Column(modifier = Modifier.padding(10.dp)) {
              Text(
                text = legalDocs.nonEmergencyDisclaimerEn,
                fontSize = 11.sp,
                color = EmergencyRed,
                fontWeight = FontWeight.Bold
              )
              Spacer(modifier = Modifier.height(4.dp))
              Text(
                text = legalDocs.nonEmergencyDisclaimerHi,
                fontSize = 11.sp,
                color = EmergencyRed
              )
            }
          }

          Spacer(modifier = Modifier.height(10.dp))

          legalDocs.termsSections.forEach { sec ->
            Surface(
              shape = RoundedCornerShape(10.dp),
              color = SurfaceBackground,
              modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 4.dp)
                .testTag("terms_section_${sec.sectionId}")
            ) {
              Column(modifier = Modifier.padding(12.dp)) {
                Text(
                  text = "${sec.titleEn} / ${sec.titleHi}",
                  fontWeight = FontWeight.Bold,
                  fontSize = 12.sp,
                  color = StaffNavy
                )
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                  text = sec.bodyEn,
                  fontSize = 11.sp,
                  color = TextDark,
                  lineHeight = 16.sp
                )
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                  text = sec.bodyHi,
                  fontSize = 11.sp,
                  color = TextMuted,
                  lineHeight = 16.sp
                )
              }
            }
          }
        }

        // ====================================================================
        // SUB-TAB 4: PATIENT DATA RIGHTS (EXPORT, CORRECTION, ERASURE, GRIEVANCE)
        // ====================================================================
        PrivacyCenterSubTab.DATA_RIGHTS_AND_GRIEVANCE -> {
          Text(
            text = if (isHindi)
              "मरीज डेटा अधिकार (DPDP Act अधिकार एवं शिकायत निवारण)"
            else
              "Patient Data Rights (Access, Portability Copy, Correction, Erasure & Grievance)",
            fontWeight = FontWeight.Bold,
            fontSize = 13.sp,
            color = TextDark
          )
          Spacer(modifier = Modifier.height(8.dp))

          // 1. Personal Data Export / Portability Copy
          Surface(
            shape = RoundedCornerShape(10.dp),
            color = SurfaceBackground,
            modifier = Modifier.fillMaxWidth()
          ) {
            Column(modifier = Modifier.padding(12.dp)) {
              Text(
                text = if (isHindi)
                  "क. व्यक्तिगत डेटा की प्रति प्राप्त करें (Right to Data Portability)"
                else
                  "A. Request & View Copy of Your Personal Data",
                fontWeight = FontWeight.Bold,
                fontSize = 12.sp,
                color = TextDark
              )
              Spacer(modifier = Modifier.height(4.dp))
              Text(
                text = if (isHindi)
                  "अपनी प्रोफ़ाइल, सहमति लेजर और बुकिंग सारांश की मशीन-पठनीय (JSON) प्रति प्राप्त करें।"
                else
                  "Generate a complete portable summary of your personal profile, consent ledger, and booking records.",
                fontSize = 11.sp,
                color = TextMuted
              )
              Spacer(modifier = Modifier.height(8.dp))
              Button(
                onClick = {
                  errorMessage = null
                  statusMessage = null
                  coroutineScope.launch {
                    isBusy = true
                    when (val res = repo.exportPersonalData()) {
                      is BackendApiResult.Success -> {
                        latestExport = res.data
                        statusMessage = if (isHindi)
                          "डेटा निर्यात तैयार: संदर्भ ${res.data.exportReferenceId}"
                        else
                          "Personal data copy generated: Ref ${res.data.exportReferenceId}"
                      }
                      else -> handleApiFailure(res)
                    }
                    isBusy = false
                  }
                },
                enabled = !isReadOnlyGuest && !isBusy,
                colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
                modifier = Modifier.fillMaxWidth().testTag("export_personal_data_btn")
              ) {
                Icon(Icons.Filled.Download, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(modifier = Modifier.width(6.dp))
                Text(
                  text = if (isHindi) "मेरे व्यक्तिगत डेटा की प्रति प्राप्त करें" else "Generate Copy of My Personal Data",
                  fontSize = 12.sp
                )
              }

              if (latestExport != null) {
                val exp = latestExport!!
                Spacer(modifier = Modifier.height(8.dp))
                Surface(
                  shape = RoundedCornerShape(8.dp),
                  color = CardWhite,
                  modifier = Modifier.fillMaxWidth().testTag("personal_data_export_summary")
                ) {
                  Column(modifier = Modifier.padding(10.dp)) {
                    Text(
                      text = "Export Ref: ${exp.exportReferenceId} • Patient ID: ${exp.patientId}",
                      fontWeight = FontWeight.Bold,
                      fontSize = 11.sp,
                      color = TealPrimary
                    )
                    Text(
                      text = "Name: ${exp.fullName} • Mobile: ${exp.mobile} • Blood Group: ${exp.bloodGroupDisplay}",
                      fontSize = 11.sp,
                      color = TextDark
                    )
                    Text(
                      text = "Consents: ${exp.consentsCount} • Home-Care Bookings: ${exp.homeCareBookingsCount} • Marketplace Bookings: ${exp.marketplaceBookingsCount}",
                      fontSize = 11.sp,
                      color = TextMuted
                    )
                  }
                }
              }
            }
          }

          Spacer(modifier = Modifier.height(10.dp))

          // 2. Request Correction or Erasure of Optional Fields
          Surface(
            shape = RoundedCornerShape(10.dp),
            color = SurfaceBackground,
            modifier = Modifier.fillMaxWidth()
          ) {
            Column(modifier = Modifier.padding(12.dp)) {
              Text(
                text = if (isHindi)
                  "ख. डेटा सुधार या वैकल्पिक डेटा विलोपन अनुरोध (Correction / Erasure)"
                else
                  "B. Request Personal Data Correction or Optional Field Erasure",
                fontWeight = FontWeight.Bold,
                fontSize = 12.sp,
                color = TextDark
              )
              Spacer(modifier = Modifier.height(6.dp))
              Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(
                  selected = selectedDataRightType == "DATA_CORRECTION",
                  onClick = { selectedDataRightType = "DATA_CORRECTION" },
                  label = { Text(if (isHindi) "सुधार (Correction)" else "Correction", fontSize = 11.sp) },
                  modifier = Modifier.testTag("data_right_type_correction")
                )
                FilterChip(
                  selected = selectedDataRightType == "DATA_ERASURE",
                  onClick = {
                    selectedDataRightType = "DATA_ERASURE"
                    dataRightTargetField = "allergies,importantMedicalInfo"
                  },
                  label = { Text(if (isHindi) "विलोपन (Erasure)" else "Field Erasure", fontSize = 11.sp) },
                  modifier = Modifier.testTag("data_right_type_erasure")
                )
              }

              OutlinedTextField(
                value = dataRightTargetField,
                onValueChange = { dataRightTargetField = it },
                label = { Text(if (isHindi) "लक्षित फ़ील्ड (उदा. city,pincode या allergies)" else "Target Fields (e.g., city,pincode or allergies)") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth().testTag("data_right_fields_input")
              )

              if (selectedDataRightType == "DATA_CORRECTION") {
                Spacer(modifier = Modifier.height(6.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                  OutlinedTextField(
                    value = proposedCity,
                    onValueChange = { proposedCity = it },
                    label = { Text(if (isHindi) "नया शहर (City)" else "Corrected City") },
                    singleLine = true,
                    modifier = Modifier.weight(1f).testTag("data_right_city_input")
                  )
                  OutlinedTextField(
                    value = proposedPincode,
                    onValueChange = { proposedPincode = it.filter { c -> c.isDigit() }.take(6) },
                    label = { Text(if (isHindi) "नया पिनकोड (PIN)" else "Corrected 6-digit PIN") },
                    singleLine = true,
                    modifier = Modifier.weight(1f).testTag("data_right_pincode_input")
                  )
                }
              }

              Spacer(modifier = Modifier.height(6.dp))
              OutlinedTextField(
                value = dataRightDetails,
                onValueChange = { dataRightDetails = it },
                label = { Text(if (isHindi) "अनुरोध विवरण (Details)" else "Request Details / Reason") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth().testTag("data_right_details_input")
              )

              Spacer(modifier = Modifier.height(8.dp))
              Button(
                onClick = {
                  errorMessage = null
                  statusMessage = null
                  val fields = dataRightTargetField.split(",").map { it.trim() }.filter { it.isNotBlank() }
                  coroutineScope.launch {
                    isBusy = true
                    when (
                      val res = repo.submitDataRightsRequest(
                        requestType = selectedDataRightType,
                        targetFields = fields,
                        details = dataRightDetails,
                        proposedCity = proposedCity.takeIf { selectedDataRightType == "DATA_CORRECTION" && it.isNotBlank() },
                        proposedPincode = proposedPincode.takeIf { selectedDataRightType == "DATA_CORRECTION" && it.isNotBlank() }
                      )
                    ) {
                      is BackendApiResult.Success -> {
                        statusMessage = if (isHindi)
                          "डेटा अधिकार अनुरोध दर्ज: संदर्भ ${res.data.referenceId} (${res.data.status})"
                        else
                          "Data rights request submitted: Ref ${res.data.referenceId} (${res.data.status})"
                        dataRightDetails = ""
                        refreshServerPrivacyData()
                      }
                      else -> handleApiFailure(res)
                    }
                    isBusy = false
                  }
                },
                enabled = !isReadOnlyGuest && !isBusy,
                colors = ButtonDefaults.buttonColors(containerColor = StaffNavy),
                modifier = Modifier.fillMaxWidth().testTag("submit_data_rights_request_btn")
              ) {
                Text(
                  text = if (isHindi) "डेटा अधिकार अनुरोध भेजें" else "Submit Data Rights Request",
                  fontSize = 12.sp
                )
              }

              if (dataRightsRequests.isNotEmpty()) {
                Spacer(modifier = Modifier.height(6.dp))
                dataRightsRequests.take(3).forEach { dr ->
                  Text(
                    text = "• ${dr.referenceId} [${dr.requestType}] -> ${dr.status}",
                    fontSize = 11.sp,
                    color = TextMuted
                  )
                }
              }
            }
          }

          Spacer(modifier = Modifier.height(10.dp))

          // 3. Grievance Redressal Channel
          Surface(
            shape = RoundedCornerShape(10.dp),
            color = SurfaceBackground,
            modifier = Modifier.fillMaxWidth()
          ) {
            Column(modifier = Modifier.padding(12.dp)) {
              Text(
                text = if (isHindi)
                  "ग. गोपनीयता शिकायत निवारण चैनल (Grievance Redressal)"
                else
                  "C. Contact Privacy Grievance Channel",
                fontWeight = FontWeight.Bold,
                fontSize = 12.sp,
                color = TextDark
              )
              Spacer(modifier = Modifier.height(6.dp))
              OutlinedTextField(
                value = grievanceSubject,
                onValueChange = { grievanceSubject = it },
                label = { Text(if (isHindi) "शिकायत का विषय (Subject)" else "Grievance Subject") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth().testTag("grievance_subject_input")
              )
              Spacer(modifier = Modifier.height(6.dp))
              OutlinedTextField(
                value = grievanceDescription,
                onValueChange = { grievanceDescription = it },
                label = { Text(if (isHindi) "विस्तृत विवरण (10+ अक्षर)" else "Detailed Grievance Description (10+ chars)") },
                modifier = Modifier.fillMaxWidth().testTag("grievance_description_input")
              )
              Spacer(modifier = Modifier.height(8.dp))
              Button(
                onClick = {
                  errorMessage = null
                  statusMessage = null
                  coroutineScope.launch {
                    isBusy = true
                    when (
                      val res = repo.submitPrivacyGrievance(
                        category = grievanceCategory,
                        subject = grievanceSubject,
                        description = grievanceDescription
                      )
                    ) {
                      is BackendApiResult.Success -> {
                        statusMessage = if (isHindi)
                          "गोपनीयता शिकायत दर्ज: संदर्भ आईडी ${res.data.referenceId} (${res.data.status})"
                        else
                          "Privacy grievance registered: Reference ID ${res.data.referenceId} (${res.data.status})"
                        grievanceSubject = ""
                        grievanceDescription = ""
                        refreshServerPrivacyData()
                      }
                      else -> handleApiFailure(res)
                    }
                    isBusy = false
                  }
                },
                enabled = !isReadOnlyGuest && !isBusy,
                colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
                modifier = Modifier.fillMaxWidth().testTag("submit_grievance_btn")
              ) {
                Text(
                  text = if (isHindi) "शिकायत दर्ज करें और संदर्भ आईडी प्राप्त करें" else "Submit Grievance & Get Reference ID",
                  fontSize = 12.sp
                )
              }

              if (grievances.isNotEmpty()) {
                Spacer(modifier = Modifier.height(6.dp))
                grievances.take(3).forEach { g ->
                  Text(
                    text = "• ${g.referenceId}: ${g.subject} [${g.status}]",
                    fontSize = 11.sp,
                    color = TextMuted
                  )
                }
              }
            }
          }
        }

        // ====================================================================
        // SUB-TAB 5: ACCOUNT DEACTIVATION AND PERMANENT DELETION
        // ====================================================================
        PrivacyCenterSubTab.ACCOUNT_DEACTIVATION_DELETION -> {
          Text(
            text = if (isHindi)
              "खाता निष्क्रियता (Temporary Deactivation) बनाम स्थायी विलोपन (Permanent Deletion)"
            else
              "Account Deactivation vs. Permanent Account Deletion Workflow",
            fontWeight = FontWeight.Bold,
            fontSize = 13.sp,
            color = TextDark
          )
          Spacer(modifier = Modifier.height(6.dp))

          // Session-State-Specific Truthful Banner for Guest / Offline vs. Server Authenticated
          if (isReadOnlyGuest) {
            Surface(
              shape = RoundedCornerShape(10.dp),
              color = WarningLight,
              modifier = Modifier
                .fillMaxWidth()
                .padding(bottom = 8.dp)
                .testTag("account_deletion_guest_notice")
            ) {
              Text(
                text = if (isHindi)
                  "अतिथि पूर्वावलोकन मोड (Read-Only Guest): अतिथि सत्र में कोई पंजीकृत सर्वर खाता नहीं होता, इसलिए खाता निष्क्रियता या विलोपन लागू नहीं है।"
                else
                  "Guest Preview Mode (Read-Only): There is no registered server account in Guest Preview, so account deactivation or deletion is disabled.",
                fontSize = 11.sp,
                color = TextDark,
                fontWeight = FontWeight.Medium,
                modifier = Modifier.padding(10.dp)
              )
            }
          } else if (!isServerAuthenticated) {
            Surface(
              shape = RoundedCornerShape(10.dp),
              color = WarningLight,
              modifier = Modifier
                .fillMaxWidth()
                .padding(bottom = 8.dp)
                .testTag("account_deletion_offline_notice")
            ) {
              Text(
                text = if (isHindi)
                  "ऑफ़लाइन / असत्यापित सत्र: स्थायी खाता विलोपन या निष्क्रियता अनुरोध भेजने के लिए सक्रिय सर्वर-प्रमाणित सत्र (SERVER_AUTHENTICATED) आवश्यक है। ऑफ़लाइन मोड में कोई नकली विलोपन पुष्टि नहीं दिखाई जाती।"
                else
                  "Offline / Unverified Session: Submitting a server account deactivation or permanent deletion request requires an active server-authenticated session. No fake deletion confirmation is generated offline.",
                fontSize = 11.sp,
                color = TextDark,
                fontWeight = FontWeight.Medium,
                modifier = Modifier.padding(10.dp)
              )
            }
          }

          // Clear comparison card
          Surface(
            shape = RoundedCornerShape(10.dp),
            color = SurfaceBackground,
            modifier = Modifier.fillMaxWidth()
          ) {
            Column(modifier = Modifier.padding(12.dp)) {
              Text(
                text = if (isHindi)
                  "• अस्थायी निष्क्रियता (Temporary Deactivation): आपके खाते में नई बुकिंग और लॉगिन को अस्थायी रूप से रोकता है, लेकिन आपके रिकॉर्ड सुरक्षित रहते हैं।\n• स्थायी विलोपन (Permanent Deletion): एडमिन समीक्षा के बाद आपके व्यक्तिगत पहचान डेटा (नाम, पता, आपातकालीन संपर्क, एलर्जी) को स्थायी रूप से अनाम (Anonymize) कर देता है और सहमतियां रद्द कर देता है। वैधानिक प्रतिधारण नियम के तहत पूर्ण क्लिनिकल विज़िट और वित्तीय भुगतान/UTR लेजर तुरंत हार्ड-डिलीट नहीं किए जाते।"
                else
                  "• Temporary Deactivation: Pauses your account login and new bookings while preserving your profile for future reactivation.\n• Permanent Deletion: Following admin review and active-booking checks, permanently anonymizes your personal identifiers (name, address, emergency contacts, allergies) and revokes active consents. Under statutory retention rules, completed clinical visit logs and financial payment/tax ledgers are retained in anonymized form and never immediately hard-deleted.",
                fontSize = 11.sp,
                color = TextDark,
                lineHeight = 16.sp
              )
            }
          }

          if (retentionSummary != null) {
            val ret = retentionSummary!!
            Spacer(modifier = Modifier.height(8.dp))
            Surface(
              shape = RoundedCornerShape(10.dp),
              color = if (ret.hasActiveBlockers) WarningLight else TealLight,
              modifier = Modifier.fillMaxWidth().testTag("account_retention_summary_card")
            ) {
              Column(modifier = Modifier.padding(10.dp)) {
                Text(
                  text = if (isHindi)
                    "सक्रिय बुकिंग एवं वैधानिक प्रतिधारण जांच"
                  else
                    "Active Bookings & Legal Retention Check",
                  fontWeight = FontWeight.Bold,
                  fontSize = 12.sp,
                  color = if (ret.hasActiveBlockers) WarningAmber else TealPrimary
                )
                Text(
                  text = "Active Home-Care: ${ret.activeHomeCareBookingsCount} • Active Marketplace: ${ret.activeMarketplaceBookingsCount} • Open Disputes: ${ret.openDisputesCount} • Pending Refunds: ${ret.pendingRefundsCount}",
                  fontSize = 11.sp,
                  color = TextDark
                )
                ret.activeBlockerReasons.forEach { reason ->
                  Text(text = "! $reason", fontSize = 11.sp, color = EmergencyRed)
                }
                ret.legalRetentionExceptions.forEach { ex ->
                  Text(text = "• $ex", fontSize = 10.sp, color = TextMuted)
                }
              }
            }
          }

          Spacer(modifier = Modifier.height(10.dp))

          Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
          ) {
            FilterChip(
              selected = selectedAccountRequestType == "TEMPORARY_DEACTIVATION",
              onClick = { selectedAccountRequestType = "TEMPORARY_DEACTIVATION" },
              label = {
                Text(
                  text = if (isHindi) "अस्थायी निष्क्रियता" else "Temporary Deactivation",
                  fontSize = 11.sp
                )
              },
              modifier = Modifier.testTag("account_req_type_deactivation")
            )
            FilterChip(
              selected = selectedAccountRequestType == "PERMANENT_DELETION",
              onClick = { selectedAccountRequestType = "PERMANENT_DELETION" },
              label = {
                Text(
                  text = if (isHindi) "स्थायी खाता विलोपन" else "Permanent Deletion",
                  fontSize = 11.sp
                )
              },
              modifier = Modifier.testTag("account_req_type_deletion")
            )
          }

          Spacer(modifier = Modifier.height(6.dp))
          OutlinedTextField(
            value = accountRequestReason,
            onValueChange = { accountRequestReason = it },
            enabled = !isReadOnlyGuest,
            label = {
              Text(
                if (isHindi)
                  "अनुरोध का कारण (कम से कम 5 अक्षर)"
                else
                  "Reason for Account Request (at least 5 characters)"
              )
            },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().testTag("account_req_reason_input")
          )

          Spacer(modifier = Modifier.height(6.dp))
          Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier.fillMaxWidth()
          ) {
            Checkbox(
              checked = confirmedAccountConsequences,
              onCheckedChange = { confirmedAccountConsequences = it },
              enabled = !isReadOnlyGuest,
              modifier = Modifier.testTag("account_req_confirm_checkbox")
            )
            Spacer(modifier = Modifier.width(6.dp))
            Text(
              text = if (isHindi)
                "मैं पुष्टि करता/करती हूँ कि मैं इस खाता अनुरोध और वैधानिक डेटा प्रतिधारण नियमों के परिणामों को समझता/समझती हूँ।"
              else
                "I confirm that I am the authenticated account owner and understand the consequences and legal retention exceptions.",
              fontSize = 11.sp,
              color = TextDark
            )
          }

          Spacer(modifier = Modifier.height(8.dp))
          Button(
            onClick = {
              errorMessage = null
              statusMessage = null
              if (!isServerAuthenticated) {
                errorMessage = if (isHindi)
                  "ऑफ़लाइन/असत्यापित सत्र: खाता निष्क्रियता या स्थायी विलोपन अनुरोध भेजने के लिए कृपया सर्वर से प्रमाणित लॉगिन करें।"
                else
                  "Offline/Unverified Session: Please sign in with a server-authenticated account to submit an account deactivation or permanent deletion request."
                return@Button
              }
              coroutineScope.launch {
                isBusy = true
                when (
                  val res = repo.submitAccountLifecycleRequest(
                    requestType = selectedAccountRequestType,
                    reason = accountRequestReason,
                    confirmUnderstandConsequences = confirmedAccountConsequences
                  )
                ) {
                  is BackendApiResult.Success -> {
                    statusMessage = if (isHindi)
                      "खाता अनुरोध दर्ज किया गया: संदर्भ आईडी ${res.data.referenceId} • स्थिति: ${res.data.status}"
                    else
                      "Account request submitted: Reference ID ${res.data.referenceId} • Status: ${res.data.status}"
                    accountRequestReason = ""
                    confirmedAccountConsequences = false
                    refreshServerPrivacyData()
                  }
                  else -> handleApiFailure(res)
                }
                isBusy = false
              }
            },
            enabled = !isReadOnlyGuest && isServerAuthenticated && !isBusy,
            colors = ButtonDefaults.buttonColors(
              containerColor = if (selectedAccountRequestType == "PERMANENT_DELETION") EmergencyRed else StaffNavy
            ),
            modifier = Modifier.fillMaxWidth().testTag("submit_account_request_btn")
          ) {
            Text(
              text = if (selectedAccountRequestType == "PERMANENT_DELETION") {
                if (isHindi) "स्थायी खाता विलोपन अनुरोध भेजें" else "Submit Permanent Deletion Request"
              } else {
                if (isHindi) "अस्थायी खाता निष्क्रियता अनुरोध भेजें" else "Submit Temporary Deactivation Request"
              },
              fontSize = 12.sp
            )
          }

          if (accountRequests.isNotEmpty()) {
            Spacer(modifier = Modifier.height(10.dp))
            Text(
              text = if (isHindi)
                "आपके खाता अनुरोधों की स्थिति और संदर्भ आईडी"
              else
                "Your Account Request Status & Reference IDs",
              fontWeight = FontWeight.Bold,
              fontSize = 12.sp,
              color = TextDark
            )
            Spacer(modifier = Modifier.height(4.dp))
            accountRequests.forEach { req ->
              Surface(
                shape = RoundedCornerShape(8.dp),
                color = SurfaceBackground,
                modifier = Modifier
                  .fillMaxWidth()
                  .padding(vertical = 3.dp)
                  .testTag("account_request_item_${req.referenceId}")
              ) {
                Column(modifier = Modifier.padding(10.dp)) {
                  Text(
                    text = "Ref: ${req.referenceId} • ${req.requestType}",
                    fontWeight = FontWeight.Bold,
                    fontSize = 12.sp,
                    color = StaffNavy
                  )
                  Text(
                    text = "Status: ${req.status}",
                    fontWeight = FontWeight.SemiBold,
                    fontSize = 11.sp,
                    color = if (req.status.contains("HOLD")) WarningAmber else TealPrimary
                  )
                  Text(
                    text = "Reason: ${req.reason}",
                    fontSize = 11.sp,
                    color = TextMuted
                  )
                }
              }
            }
          }
        }
      }
    }
  }
}
