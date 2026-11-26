package com.example.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.data.remote.*
import com.example.ui.theme.*
import kotlinx.coroutines.launch

enum class PrivacyCenterSubTab {
  PRIVACY_POLICY,
  TERMS_AND_CONDITIONS,
  CONSENT_MANAGEMENT,
  DATA_RIGHTS_AND_GRIEVANCE,
  ACCOUNT_DEACTIVATION_DELETION
}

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
  val coroutineScope = rememberCoroutineScope()
  val repo = remember(privacyRepository, backendClient, authRepository) {
    privacyRepository ?: BackendPrivacyRepository(backendClient, authRepository)
  }

  val isServerAuthenticated =
    appSessionState == AppSessionState.SERVER_AUTHENTICATED &&
      !isGuest &&
      backendClient.hasActiveSessionToken()

  var activeSubTab by remember { mutableStateOf(PrivacyCenterSubTab.CONSENT_MANAGEMENT) }
  var legalDocs by remember { mutableStateOf(BackendPrivacyRepository.getDefaultBilingualLegalDocuments()) }
  var consentsList by remember { mutableStateOf(BackendPrivacyRepository.getDefaultGranularConsentCatalog()) }
  var consentHistory by remember { mutableStateOf<List<ConsentHistoryEntryDto>>(emptyList()) }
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
          consentsList = consentRes.data.consents
          consentHistory = consentRes.data.history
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
    elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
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
        Row(verticalAlignment = Alignment.CenterVertically) {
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
            modifier = Modifier.size(36.dp).testTag("privacy_refresh_btn")
          ) {
            Icon(Icons.Filled.Refresh, contentDescription = "Refresh Privacy Center", tint = TealPrimary)
          }
        }
      }

      Spacer(modifier = Modifier.height(12.dp))

      // 5 Sub-Tab Selector Buttons
      Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(
          modifier = Modifier.fillMaxWidth(),
          horizontalArrangement = Arrangement.spacedBy(6.dp)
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
        }
        Row(
          modifier = Modifier.fillMaxWidth(),
          horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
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
                        consentsList = consentsList.map { c ->
                          if (c.purpose == item.purpose) c.copy(isGranted = true) else c
                        }
                        statusMessage = if (isHindi)
                          "${item.titleHi}: सहमति प्रदान की गई।"
                        else
                          "${item.titleEn}: Consent granted."
                        return@Button
                      }
                      coroutineScope.launch {
                        isBusy = true
                        when (val res = repo.updateSingleConsent(item.purpose, true, item.consentVersion)) {
                          is BackendApiResult.Success -> {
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
                    enabled = !isGuest && !isBusy && !item.isGranted,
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
                        consentsList = consentsList.map { c ->
                          if (c.purpose == item.purpose) c.copy(isGranted = false) else c
                        }
                        statusMessage = if (isHindi)
                          "${item.titleHi}: सहमति वापस ले ली गई।"
                        else
                          "${item.titleEn}: Consent withdrawn."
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
                    enabled = !isGuest && !isBusy && item.isGranted,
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

          if (consentHistory.isNotEmpty()) {
            Spacer(modifier = Modifier.height(10.dp))
            Text(
              text = if (isHindi) "सहमति ऑडिट इतिहास (Consent Audit History)" else "Consent Audit History",
              fontWeight = FontWeight.Bold,
              fontSize = 12.sp,
              color = TextDark
            )
            Spacer(modifier = Modifier.height(4.dp))
            consentHistory.take(6).forEach { entry ->
              Text(
                text = "• ${entry.purpose}: ${entry.action} (v${entry.consentVersion}) @ ${entry.timestamp}",
                fontSize = 11.sp,
                color = TextMuted,
                modifier = Modifier.padding(vertical = 2.dp)
              )
            }
          }
        }

        // ====================================================================
        // SUB-TAB 2: BILINGUAL PRIVACY POLICY (HINDI + ENGLISH)
        // ====================================================================
        PrivacyCenterSubTab.PRIVACY_POLICY -> {
          Text(
            text = if (isHindi)
              "नित्यायु द्विभाषी गोपनीयता नीति (संस्करण ${legalDocs.privacyPolicyVersion})"
            else
              "NityaAyu Bilingual Privacy Policy (Version ${legalDocs.privacyPolicyVersion})",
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
              "नित्यायु सेवा नियम एवं शर्तें (संस्करण ${legalDocs.termsVersion})"
            else
              "NityaAyu Terms & Conditions (Version ${legalDocs.termsVersion})",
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
                enabled = !isGuest && !isBusy,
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
                enabled = !isGuest && !isBusy,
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
                enabled = !isGuest && !isBusy,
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
            enabled = !isGuest && !isBusy,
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
