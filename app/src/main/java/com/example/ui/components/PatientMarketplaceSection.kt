package com.example.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.data.preferences.AppPreferencesRepository
import com.example.data.remote.*
import com.example.ui.theme.*
import kotlinx.coroutines.launch

/**
 * Patient Marketplace UI Section (Day 2 / Checkpoint 4.5-B1).
 *
 * Allows authenticated patients to:
 * 1. Browse verified healthcare partners across all 11 categories (DOCTOR, LAB, NURSE, GDA,
 *    PHYSIOTHERAPIST, PHLEBOTOMIST, ICU, CRITICAL CARE, PHARMACY, DELIVERY, HOSPITAL).
 * 2. Search by service keyword, category, and 6-digit Indian PIN Code.
 * 3. Inspect partner verification badge (`VERIFIED_APPROVED` only; unverified providers are never bookable).
 * 4. Inspect transparent integer-paise service prices, home-visit fees, duration, and availability slots.
 * 5. Create bookings with server-verified `MARKETPLACE_SERVICE_DELIVERY` consent and commission breakdown.
 * 6. View booking status & history, submit Manual UTR payments (`PAYMENT_PENDING_VERIFICATION` until
 *    Finance Admin verification), and view patient-only 6-digit Completion OTP or confirm completion.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PatientMarketplaceSection(
  patientId: String,
  isGuest: Boolean,
  isHindi: Boolean,
  defaultPincode: String = "",
  externalSelectedCategoryCode: String? = null,
  externalFilterTrigger: Int = 0,
  backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance,
  appSessionState: AppSessionState = AppSessionState.SERVER_AUTHENTICATED,
  authRepository: BackendAuthRepository? = null,
  marketplaceRepository: BackendMarketplaceRepository? = null,
  onSessionExpiredOrRevoked: () -> Unit = {}
) {
  val context = LocalContext.current
  val coroutineScope = rememberCoroutineScope()
  val preferencesRepo = remember(context) {
    AppPreferencesRepository.getInstance(context.applicationContext)
  }
  val resolvedRepository = remember(marketplaceRepository, backendClient, authRepository) {
    marketplaceRepository ?: BackendMarketplaceRepository(backendClient, authRepository)
  }

  val isRemoteConfigured = backendClient.isBackendConfigured
  val hasServerToken = backendClient.hasActiveSessionToken()
  val isServerSessionActive =
    appSessionState == AppSessionState.SERVER_AUTHENTICATED &&
      isRemoteConfigured &&
      hasServerToken &&
      !isGuest &&
      (authRepository?.isServerAuthenticated() ?: true)

  var hasMarketplaceConsent by remember(patientId, isGuest, isServerSessionActive) {
    mutableStateOf(
      isServerSessionActive &&
        NityaAyuConsentGovernanceManager.isPurposeConsentGranted(
          preferencesRepo = preferencesRepo,
          patientId = patientId,
          isGuest = isGuest,
          purpose = "MARKETPLACE_SERVICE_DELIVERY",
          requireServerVerified = true
        )
    )
  }
  var showMarketplaceConsentDialog by remember { mutableStateOf(false) }

  var selectedCategoryCode by remember { mutableStateOf<String?>(externalSelectedCategoryCode) }
  var lastHandledExternalTrigger by remember { mutableStateOf(0) }
  if (externalFilterTrigger != lastHandledExternalTrigger) {
    lastHandledExternalTrigger = externalFilterTrigger
    selectedCategoryCode = externalSelectedCategoryCode
  }
  var searchQueryInput by remember { mutableStateOf("") }
  var pincodeFilterInput by remember(defaultPincode) { mutableStateOf(defaultPincode) }

  var catalogState by remember(patientId, appSessionState, isServerSessionActive) {
    mutableStateOf<RemoteResourceState<List<RemoteMarketplaceCatalogItemDto>>>(
      if (!isServerSessionActive) {
        RemoteResourceState.OfflineLocalOnly(
          noticeEn = "Local Offline / Sandbox Mode: Sign in with a server-verified patient account to browse and book verified healthcare partners.",
          noticeHi = "लोकल ऑफ़लाइन / सैंडबॉक्स मोड: सत्यापित स्वास्थ्य पार्टनर्स को खोजने और बुक करने के लिए सर्वर-प्रमाणित मरीज खाते से लॉगिन करें।"
        )
      } else {
        RemoteResourceState.Idle
      }
    )
  }

  var bookingsState by remember(patientId, appSessionState, isServerSessionActive) {
    mutableStateOf<RemoteResourceState<List<RemoteMarketplaceBookingDto>>>(
      if (!isServerSessionActive) {
        RemoteResourceState.OfflineLocalOnly(
          noticeEn = "Marketplace bookings are available only in an active server-authenticated patient session.",
          noticeHi = "मार्केटप्लेस बुकिंग केवल सर्वर-प्रमाणित मरीज सत्र में उपलब्ध हैं।"
        )
      } else {
        RemoteResourceState.Idle
      }
    )
  }

  var selectedCatalogItemForBooking by remember { mutableStateOf<RemoteMarketplaceCatalogItemDto?>(null) }
  var selectedSlotIdForBooking by remember { mutableStateOf<String?>(null) }
  var bookingAddressInput by remember { mutableStateOf("") }
  var bookingClinicalNotesInput by remember { mutableStateOf("") }

  var utrInputByBookingId by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
  var cancellationReasonByBookingId by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
  var refundReasonByBookingId by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
  var rescheduleReasonByBookingId by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
  var rescheduleSlotIdByBookingId by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
  var expandedRescheduleMenuByBookingId by remember { mutableStateOf<Map<String, Boolean>>(emptyMap()) }
  var actionFeedbackBanner by remember { mutableStateOf<Pair<Boolean, String>?>(null) }
  var isSubmittingAction by remember { mutableStateOf(false) }

  fun loadCatalogAndBookings(categoryOverride: String? = selectedCategoryCode) {
    if (!isServerSessionActive) {
      catalogState = RemoteResourceState.OfflineLocalOnly(
        noticeEn = "Local Offline / Sandbox Mode: Connect to the NityaAyu backend server and sign in to browse verified partners.",
        noticeHi = "लोकल ऑफ़लाइन / सैंडबॉक्स मोड: सत्यापित पार्टनर्स देखने के लिए नित्यायु सर्वर से जुड़ें और लॉगिन करें।"
      )
      bookingsState = RemoteResourceState.OfflineLocalOnly(
        noticeEn = "No server marketplace bookings loaded in offline mode.",
        noticeHi = "ऑफ़लाइन मोड में कोई सर्वर मार्केटप्लेस बुकिंग लोड नहीं हुई।"
      )
      return
    }

    coroutineScope.launch {
      catalogState = RemoteResourceState.Loading
      when (
        val catRes = resolvedRepository.listPublicCatalog(
          category = categoryOverride,
          pincode = pincodeFilterInput.trim().takeIf { it.isNotEmpty() },
          searchQuery = searchQueryInput.trim().takeIf { it.isNotEmpty() }
        )
      ) {
        is BackendApiResult.Success -> {
          catalogState = if (catRes.data.isEmpty()) {
            RemoteResourceState.Empty(
              messageEn = "No verified healthcare partners match the selected category or PIN code filter.",
              messageHi = "चयनित श्रेणी या पिनकोड के लिए कोई सत्यापित स्वास्थ्य पार्टनर उपलब्ध नहीं है।",
              requestId = catRes.requestId
            )
          } else {
            RemoteResourceState.Success(catRes.data, catRes.requestId)
          }
        }
        is BackendApiResult.OfflineMode -> {
          catalogState = RemoteResourceState.OfflineLocalOnly(catRes.messageEn, catRes.messageHi)
        }
        is BackendApiResult.Unauthorized -> {
          catalogState = RemoteResourceState.Unauthorized(catRes.messageEn, catRes.messageHi)
          resolvedRepository.clearMarketplaceState()
          onSessionExpiredOrRevoked()
        }
        is BackendApiResult.ValidationError -> {
          catalogState = RemoteResourceState.ValidationError(catRes.messageEn, catRes.messageHi, catRes.fieldIssues)
        }
        is BackendApiResult.ApiError -> {
          catalogState = RemoteResourceState.ServerError(catRes.code, false, catRes.messageEn, catRes.messageHi)
        }
        is BackendApiResult.NetworkError -> {
          catalogState = RemoteResourceState.ServerError(
            code = if (catRes.isTimeout) BackendErrorCodes.NETWORK_TIMEOUT else BackendErrorCodes.NETWORK_UNREACHABLE,
            isTimeout = catRes.isTimeout,
            messageEn = catRes.messageEn,
            messageHi = catRes.messageHi
          )
        }
      }

      bookingsState = RemoteResourceState.Loading
      when (val bRes = resolvedRepository.listPatientBookings()) {
        is BackendApiResult.Success -> {
          bookingsState = if (bRes.data.isEmpty()) {
            RemoteResourceState.Empty(
              messageEn = "You have no partner marketplace bookings yet.",
              messageHi = "आपकी अभी कोई पार्टनर मार्केटप्लेस बुकिंग नहीं है।",
              requestId = bRes.requestId
            )
          } else {
            RemoteResourceState.Success(bRes.data, bRes.requestId)
          }
        }
        is BackendApiResult.OfflineMode -> {
          bookingsState = RemoteResourceState.OfflineLocalOnly(bRes.messageEn, bRes.messageHi)
        }
        is BackendApiResult.Unauthorized -> {
          bookingsState = RemoteResourceState.Unauthorized(bRes.messageEn, bRes.messageHi)
          resolvedRepository.clearMarketplaceState()
          onSessionExpiredOrRevoked()
        }
        is BackendApiResult.ValidationError -> {
          bookingsState = RemoteResourceState.ValidationError(bRes.messageEn, bRes.messageHi, bRes.fieldIssues)
        }
        is BackendApiResult.ApiError -> {
          bookingsState = RemoteResourceState.ServerError(bRes.code, false, bRes.messageEn, bRes.messageHi)
        }
        is BackendApiResult.NetworkError -> {
          bookingsState = RemoteResourceState.ServerError(
            code = if (bRes.isTimeout) BackendErrorCodes.NETWORK_TIMEOUT else BackendErrorCodes.NETWORK_UNREACHABLE,
            isTimeout = bRes.isTimeout,
            messageEn = bRes.messageEn,
            messageHi = bRes.messageHi
          )
        }
      }
    }
  }

  LaunchedEffect(patientId, isServerSessionActive, externalFilterTrigger, externalSelectedCategoryCode) {
    val effectiveCategory = if (externalFilterTrigger > 0) externalSelectedCategoryCode else selectedCategoryCode
    selectedCategoryCode = effectiveCategory
    if (isServerSessionActive) {
      loadCatalogAndBookings(categoryOverride = effectiveCategory)
    } else {
      resolvedRepository.clearMarketplaceState()
    }
  }

  Card(
    shape = RoundedCornerShape(14.dp),
    colors = CardDefaults.cardColors(containerColor = CardWhite),
    border = BorderStroke(1.dp, BorderMuted),
    elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
    modifier = Modifier.fillMaxWidth().testTag("patient_marketplace_section_card")
  ) {
    Column(
      modifier = Modifier.padding(16.dp),
      verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
      // Header Row
      Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
      ) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
          Icon(
            Icons.Filled.MedicalServices,
            contentDescription = null,
            tint = TealPrimary,
            modifier = Modifier.size(22.dp)
          )
          Spacer(modifier = Modifier.width(8.dp))
          Column {
            Text(
              text = if (isHindi)
                "सत्यापित पार्टनर सेवा मार्केटप्लेस (Partner Marketplace)"
              else
                "Verified Partner Healthcare Marketplace",
              fontWeight = FontWeight.Bold,
              fontSize = 15.sp,
              color = TextDark
            )
            Text(
              text = if (isHindi)
                "डॉक्टर, लैब, नर्स, जीडीए, फिजियो, आईसीयू, फार्मेसी व अस्पताल सेवाएं"
              else
                "Doctors, Labs, Nurses, GDA, Physio, Phlebotomy, ICU, Pharmacy & Hospitals",
              fontSize = 12.sp,
              color = TextMuted
            )
          }
        }
        if (isServerSessionActive) {
          IconButton(
            onClick = { loadCatalogAndBookings(categoryOverride = selectedCategoryCode) },
            modifier = Modifier
              .sizeIn(minWidth = 48.dp, minHeight = 48.dp)
              .minimumInteractiveComponentSize()
              .testTag("marketplace_refresh_btn")
          ) {
            Icon(
              Icons.Filled.Refresh,
              contentDescription = if (isHindi) "रीफ्रेश करें" else "Refresh Marketplace",
              tint = TealPrimary
            )
          }
        }
      }

      // Action Feedback Banner
      actionFeedbackBanner?.let { (isSuccess, msg) ->
        Card(
          shape = RoundedCornerShape(8.dp),
          colors = CardDefaults.cardColors(
            containerColor = if (isSuccess) SuccessLight else EmergencyBg
          ),
          modifier = Modifier.fillMaxWidth().testTag("marketplace_feedback_banner")
        ) {
          Text(
            text = msg,
            fontSize = 12.sp,
            fontWeight = FontWeight.Medium,
            color = if (isSuccess) SuccessGreen else EmergencyRed,
            modifier = Modifier.padding(10.dp)
          )
        }
      }

      // 11 Partner Category Filter Chips
      val activeCategoryObj = MarketplacePartnerCategory.fromApiCode(selectedCategoryCode)
      val activeCategoryDisplay = if (activeCategoryObj != null) {
        if (isHindi) activeCategoryObj.labelHi else activeCategoryObj.labelEn
      } else {
        if (isHindi) "सभी श्रेणियां (All)" else "All Categories"
      }
      Text(
        text = if (isHindi)
          "सेवा श्रेणी चुनें (11 श्रेणियां) • सक्रिय: $activeCategoryDisplay"
        else
          "Filter by Partner Category (11 Categories) • Active: $activeCategoryDisplay",
        fontWeight = FontWeight.SemiBold,
        fontSize = 12.sp,
        color = TextDark,
        modifier = Modifier.testTag("marketplace_active_category_${selectedCategoryCode ?: "ALL"}")
      )
      Row(
        modifier = Modifier
          .fillMaxWidth()
          .horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(6.dp)
      ) {
        FilterChip(
          selected = selectedCategoryCode == null,
          onClick = {
            selectedCategoryCode = null
            if (isServerSessionActive) loadCatalogAndBookings(categoryOverride = null)
          },
          label = { Text(if (isHindi) "सभी (All)" else "All Categories", fontSize = 12.sp) },
          modifier = Modifier.testTag("marketplace_category_chip_ALL")
        )
        MarketplacePartnerCategory.entries.forEach { cat ->
          FilterChip(
            selected = selectedCategoryCode == cat.apiCode,
            onClick = {
              selectedCategoryCode = cat.apiCode
              if (isServerSessionActive) loadCatalogAndBookings(categoryOverride = cat.apiCode)
            },
            label = { Text(if (isHindi) cat.labelHi else cat.labelEn, fontSize = 12.sp) },
            modifier = Modifier.testTag("marketplace_category_chip_${cat.apiCode}")
          )
        }
      }

      // Search by Service & 6-Digit PIN Code Filter (Responsive 2-row layout for 320dp–360dp devices so all 6 PIN digits remain readable)
      Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(8.dp)
      ) {
        OutlinedTextField(
          value = searchQueryInput,
          onValueChange = { searchQueryInput = it },
          label = {
            Text(
              if (isHindi) "सेवा या पार्टनर खोजें" else "Search Service / Partner",
              fontSize = 12.sp
            )
          },
          placeholder = {
            Text(
              if (isHindi) "डॉक्टर, लैब, नर्स, फिजियो, दवा खोजें..." else "Search doctor, lab test, nursing, medicine...",
              fontSize = 12.sp
            )
          },
          singleLine = true,
          modifier = Modifier.fillMaxWidth().testTag("marketplace_search_input")
        )
        Row(
          modifier = Modifier.fillMaxWidth(),
          horizontalArrangement = Arrangement.spacedBy(8.dp),
          verticalAlignment = Alignment.CenterVertically
        ) {
          OutlinedTextField(
            value = pincodeFilterInput,
            onValueChange = { if (it.length <= 6) pincodeFilterInput = it.filter(Char::isDigit) },
            label = {
              Text(
                if (isHindi) "6-अंक पिनकोड (PIN)" else "6-Digit PIN Code",
                fontSize = 12.sp
              )
            },
            placeholder = {
              Text(
                if (isHindi) "उदा. 321611" else "e.g. 321611",
                fontSize = 12.sp
              )
            },
            singleLine = true,
            modifier = Modifier.weight(1f).testTag("marketplace_pincode_input")
          )
          Button(
            onClick = { loadCatalogAndBookings(categoryOverride = selectedCategoryCode) },
            colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
            shape = RoundedCornerShape(8.dp),
            modifier = Modifier
              .heightIn(min = 48.dp)
              .minimumInteractiveComponentSize()
              .testTag("marketplace_apply_filter_btn")
          ) {
            Text(if (isHindi) "खोजें (Filter)" else "Filter", fontSize = 12.sp, fontWeight = FontWeight.Bold)
          }
        }
      }

      // Contextual Marketplace Partner Data-Sharing Consent Status & Withdrawal Strip
      if (isServerSessionActive) {
        Card(
          shape = RoundedCornerShape(10.dp),
          colors = CardDefaults.cardColors(
            containerColor = if (hasMarketplaceConsent) SuccessLight else SurfaceBackground
          ),
          modifier = Modifier.fillMaxWidth().testTag("marketplace_consent_status_card")
        ) {
          Row(
            modifier = Modifier
              .fillMaxWidth()
              .padding(horizontal = 12.dp, vertical = 8.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
          ) {
            Column(modifier = Modifier.weight(1f)) {
              Text(
                text = if (hasMarketplaceConsent) {
                  if (isHindi)
                    "पार्टनर सेवा डेटा साझाकरण सहमति: सक्रिय (MARKETPLACE_SERVICE_DELIVERY)"
                  else
                    "Partner Service Data-Sharing Consent: GRANTED (MARKETPLACE_SERVICE_DELIVERY)"
                } else {
                  if (isHindi)
                    "पार्टनर डेटा साझाकरण सहमति: निष्क्रिय (बुकिंग से पहले स्पष्ट अनुमति आवश्यक)"
                  else
                    "Partner Data-Sharing Consent: NOT GRANTED (Explicit consent required before booking)"
                },
                fontWeight = FontWeight.Bold,
                fontSize = 12.sp,
                color = if (hasMarketplaceConsent) SuccessGreen else TextDark
              )
              Text(
                text = if (isHindi)
                  "आप किसी भी समय सहमति वापस ले सकते हैं। सहमति वापस लेने पर नई पार्टनर बुकिंग रुक जाएगी।"
                else
                  "You can withdraw consent at any time. Withdrawing blocks new partner bookings until re-granted.",
                fontSize = 12.sp,
                color = TextMuted
              )
            }
            if (hasMarketplaceConsent) {
              Spacer(modifier = Modifier.width(8.dp))
              OutlinedButton(
                onClick = {
                  if (isSubmittingAction) return@OutlinedButton
                  isSubmittingAction = true
                  coroutineScope.launch {
                    val res = resolvedRepository.grantMarketplaceConsent(isGranted = false)
                    isSubmittingAction = false
                    when (res) {
                      is BackendApiResult.Success -> {
                        NityaAyuConsentGovernanceManager.recordContextualConsentDecision(
                          preferencesRepo = preferencesRepo,
                          patientId = patientId,
                          isGuest = isGuest,
                          purpose = "MARKETPLACE_SERVICE_DELIVERY",
                          isGranted = false,
                          consentVersion = "1.0",
                          isServerVerified = true
                        )
                        hasMarketplaceConsent = false
                        actionFeedbackBanner = false to (
                          if (isHindi)
                            "पार्टनर मार्केटप्लेस सहमति (MARKETPLACE_SERVICE_DELIVERY) वापस ले ली गई है। नई बुकिंग के लिए पुनः अनुमति आवश्यक होगी।"
                          else
                            "Partner Marketplace consent (MARKETPLACE_SERVICE_DELIVERY) withdrawn. New partner bookings are blocked until you grant consent again."
                          )
                      }
                      is BackendApiResult.Unauthorized -> {
                        resolvedRepository.clearMarketplaceState()
                        onSessionExpiredOrRevoked()
                      }
                      else -> {
                        NityaAyuConsentGovernanceManager.recordContextualConsentDecision(
                          preferencesRepo = preferencesRepo,
                          patientId = patientId,
                          isGuest = isGuest,
                          purpose = "MARKETPLACE_SERVICE_DELIVERY",
                          isGranted = false,
                          consentVersion = "1.0",
                          isServerVerified = false
                        )
                        hasMarketplaceConsent = false
                        actionFeedbackBanner = false to (
                          if (isHindi)
                            "पार्टनर मार्केटप्लेस सहमति वापस ले ली गई है।"
                          else
                            "Partner Marketplace consent withdrawn."
                          )
                      }
                    }
                  }
                },
                enabled = !isSubmittingAction,
                modifier = Modifier
                  .heightIn(min = 48.dp)
                  .minimumInteractiveComponentSize()
                  .testTag("marketplace_withdraw_consent_btn")
              ) {
                Text(
                  text = if (isHindi) "सहमति वापस लें" else "Withdraw Consent",
                  fontSize = 12.sp,
                  color = EmergencyRed,
                  fontWeight = FontWeight.Bold
                )
              }
            }
          }
        }
      }

      // Catalog State Display
      when (val cState = catalogState) {
        is RemoteResourceState.Loading -> {
          Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier.padding(vertical = 8.dp).testTag("marketplace_catalog_loading")
          ) {
            CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp, color = TealPrimary)
            Spacer(modifier = Modifier.width(8.dp))
            Text(
              text = if (isHindi) "सत्यापित स्वास्थ्य पार्टनर लोड हो रहे हैं..." else "Loading verified healthcare partners...",
              fontSize = 12.sp,
              color = TextMuted
            )
          }
        }
        is RemoteResourceState.OfflineLocalOnly -> {
          Card(
            shape = RoundedCornerShape(10.dp),
            colors = CardDefaults.cardColors(containerColor = WarningLight),
            modifier = Modifier.fillMaxWidth().testTag("marketplace_offline_banner")
          ) {
            Text(
              text = if (isHindi) cState.noticeHi else cState.noticeEn,
              fontSize = 12.sp,
              color = TextDark,
              modifier = Modifier.padding(12.dp)
            )
          }
        }
        is RemoteResourceState.ValidationError -> {
          Card(
            shape = RoundedCornerShape(10.dp),
            colors = CardDefaults.cardColors(containerColor = EmergencyBg),
            modifier = Modifier.fillMaxWidth().testTag("marketplace_validation_error")
          ) {
            Column(modifier = Modifier.padding(12.dp)) {
              Text(
                text = if (isHindi) cState.messageHi else cState.messageEn,
                fontSize = 12.sp,
                color = EmergencyRed,
                fontWeight = FontWeight.SemiBold
              )
              Spacer(modifier = Modifier.height(6.dp))
              OutlinedButton(
                onClick = {
                  pincodeFilterInput = ""
                  loadCatalogAndBookings(categoryOverride = selectedCategoryCode)
                },
                modifier = Modifier.testTag("marketplace_reset_filter_btn")
              ) {
                Text(if (isHindi) "फ़िल्टर रीसेट करें" else "Reset Filter", fontSize = 11.sp)
              }
            }
          }
        }
        is RemoteResourceState.ServerError -> {
          Card(
            shape = RoundedCornerShape(10.dp),
            colors = CardDefaults.cardColors(containerColor = EmergencyBg),
            modifier = Modifier.fillMaxWidth().testTag("marketplace_server_error")
          ) {
            Column(modifier = Modifier.padding(12.dp)) {
              Text(
                text = if (isHindi) cState.messageHi else cState.messageEn,
                fontSize = 12.sp,
                color = EmergencyRed
              )
              Spacer(modifier = Modifier.height(6.dp))
              OutlinedButton(
                onClick = { loadCatalogAndBookings(categoryOverride = selectedCategoryCode) },
                modifier = Modifier.testTag("marketplace_retry_btn")
              ) {
                Text(if (isHindi) "पुनः प्रयास करें" else "Retry", fontSize = 11.sp)
              }
            }
          }
        }
        is RemoteResourceState.Unauthorized -> {
          Text(
            text = if (isHindi) cState.messageHi else cState.messageEn,
            fontSize = 12.sp,
            color = EmergencyRed,
            modifier = Modifier.testTag("marketplace_unauthorized_text")
          )
        }
        is RemoteResourceState.Empty -> {
          Text(
            text = if (isHindi) cState.messageHi else cState.messageEn,
            fontSize = 12.sp,
            color = TextMuted,
            modifier = Modifier.testTag("marketplace_empty_catalog")
          )
        }
        is RemoteResourceState.Idle -> Unit
        is RemoteResourceState.Success -> {
          Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            cState.data.forEach { item ->
              val svc = item.service
              val partner = item.partner
              val catLabel = MarketplacePartnerCategory.fromApiCode(partner.partnerCategory)?.let {
                if (isHindi) it.labelHi else it.labelEn
              } ?: partner.partnerCategory

              Card(
                shape = RoundedCornerShape(10.dp),
                colors = CardDefaults.cardColors(containerColor = SurfaceBackground),
                modifier = Modifier.fillMaxWidth().testTag("marketplace_catalog_card_${svc.id}")
              ) {
                Column(
                  modifier = Modifier.padding(12.dp),
                  verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                  Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                  ) {
                    Column(modifier = Modifier.weight(1f)) {
                      Text(
                        text = if (isHindi) svc.serviceNameHi.ifBlank { svc.serviceNameEn } else svc.serviceNameEn,
                        fontWeight = FontWeight.Bold,
                        fontSize = 14.sp,
                        color = TextDark
                      )
                      Text(
                        text = "${partner.displayName} • $catLabel • ${partner.serviceCity} (${partner.servicePincode})",
                        fontSize = 11.sp,
                        color = TextMuted
                      )
                    }
                    StatusPill(
                      text = if (isHindi) "सत्यापित (VERIFIED)" else "VERIFIED_APPROVED",
                      bg = SuccessLight,
                      textColor = SuccessGreen
                    )
                  }

                  val desc = if (isHindi) svc.descriptionHi ?: svc.descriptionEn else svc.descriptionEn
                  if (!desc.isNullOrBlank()) {
                    Text(text = desc, fontSize = 12.sp, color = TextDark)
                  }

                  // Transparent integer-paise pricing & home visit fee
                  Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween
                  ) {
                    Text(
                      text = if (isHindi)
                        "मूल शुल्क: ${BackendMarketplaceRepository.formatPaiseToInr(svc.basePricePaise, true)}"
                      else
                        "Base Price: ${BackendMarketplaceRepository.formatPaiseToInr(svc.basePricePaise, true)}",
                      fontSize = 11.sp,
                      fontWeight = FontWeight.SemiBold,
                      color = TextDark
                    )
                    if (svc.homeVisitFeePaise > 0L) {
                      Text(
                        text = if (isHindi)
                          "होम विज़िट शुल्क: ${BackendMarketplaceRepository.formatPaiseToInr(svc.homeVisitFeePaise)}"
                        else
                          "Home Visit Fee: ${BackendMarketplaceRepository.formatPaiseToInr(svc.homeVisitFeePaise)}",
                        fontSize = 11.sp,
                        color = TealDark
                      )
                    }
                  }

                  Text(
                    text = if (isHindi)
                      "कुल देय राशि: ${BackendMarketplaceRepository.formatPaiseToInr(svc.totalIndicativePricePaise, true)} • अवधि: ${svc.durationMinutes} मिनट • मोड: ${svc.deliveryMode}"
                    else
                      "Total Amount: ${BackendMarketplaceRepository.formatPaiseToInr(svc.totalIndicativePricePaise, true)} • Duration: ${svc.durationMinutes} mins • Mode: ${svc.deliveryMode}",
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    color = TealPrimary
                  )

                  if (item.availableSlots.isEmpty()) {
                    Text(
                      text = if (isHindi) "वर्तमान में कोई खुला समय स्लॉट उपलब्ध नहीं है।" else "No open availability slots currently published.",
                      fontSize = 11.sp,
                      color = WarningAmber
                    )
                  } else {
                    Text(
                      text = if (isHindi)
                        "उपलब्ध स्लॉट (${item.availableSlots.size}): ${item.availableSlots.first().slotStartTime.take(16)}"
                      else
                        "Available Slots (${item.availableSlots.size}): Next ${item.availableSlots.first().slotStartTime.take(16)}",
                      fontSize = 11.sp,
                      color = SuccessGreen
                    )
                    Button(
                      onClick = {
                        selectedCatalogItemForBooking = item
                        selectedSlotIdForBooking = item.availableSlots.first().id
                      },
                      colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
                      shape = RoundedCornerShape(8.dp),
                      modifier = Modifier.fillMaxWidth().testTag("marketplace_select_service_btn_${svc.id}")
                    ) {
                      Text(
                        text = if (isHindi)
                          "स्लॉट चुनें और बुक करें (${BackendMarketplaceRepository.formatPaiseToInr(svc.totalIndicativePricePaise)})"
                        else
                          "Select Slot & Book (${BackendMarketplaceRepository.formatPaiseToInr(svc.totalIndicativePricePaise)})",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold
                      )
                    }
                  }
                }
              }
            }
          }
        }
      }

      // Selected Service Booking Confirmation Card
      selectedCatalogItemForBooking?.let { selectedItem ->
        val svc = selectedItem.service
        val partner = selectedItem.partner
        Card(
          shape = RoundedCornerShape(12.dp),
          colors = CardDefaults.cardColors(containerColor = TealLight),
          modifier = Modifier.fillMaxWidth().testTag("marketplace_booking_checkout_card")
        ) {
          Column(
            modifier = Modifier.padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
          ) {
            Text(
              text = if (isHindi)
                "बुकिंग विवरण और मूल्य विभाजन (Booking Breakdown)"
              else
                "Booking Summary & Transparent Price Breakdown",
              fontWeight = FontWeight.Bold,
              fontSize = 14.sp,
              color = TealDark
            )
            Text(
              text = "${if (isHindi) svc.serviceNameHi else svc.serviceNameEn} • ${partner.displayName} (VERIFIED_APPROVED)",
              fontSize = 12.sp,
              fontWeight = FontWeight.SemiBold,
              color = TextDark
            )
            Text(
              text = if (isHindi)
                "सेवा शुल्क: ${BackendMarketplaceRepository.formatPaiseToInr(svc.basePricePaise, true)} + होम विज़िट शुल्क: ${BackendMarketplaceRepository.formatPaiseToInr(svc.homeVisitFeePaise, true)} = कुल अंतिम राशि: ${BackendMarketplaceRepository.formatPaiseToInr(svc.totalIndicativePricePaise, true)}"
              else
                "Base Service: ${BackendMarketplaceRepository.formatPaiseToInr(svc.basePricePaise, true)} + Home Visit Fee: ${BackendMarketplaceRepository.formatPaiseToInr(svc.homeVisitFeePaise, true)} = Final Payable Amount: ${BackendMarketplaceRepository.formatPaiseToInr(svc.totalIndicativePricePaise, true)}",
              fontSize = 12.sp,
              color = TextDark
            )

            // Slot selection chips
            Text(
              text = if (isHindi) "उपलब्ध समय स्लॉट चुनें:" else "Select Availability Slot:",
              fontSize = 12.sp,
              fontWeight = FontWeight.SemiBold,
              color = TextDark
            )
            Row(
              modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
              horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
              selectedItem.availableSlots.forEach { slot ->
                FilterChip(
                  selected = selectedSlotIdForBooking == slot.id,
                  onClick = { selectedSlotIdForBooking = slot.id },
                  label = {
                    Text(
                      "${slot.slotStartTime.take(16)} (${slot.remainingCapacity} left)",
                      fontSize = 12.sp
                    )
                  },
                  modifier = Modifier.testTag("marketplace_slot_chip_${slot.id}")
                )
              }
            }

            OutlinedTextField(
              value = bookingAddressInput,
              onValueChange = { bookingAddressInput = it },
              label = {
                Text(
                  if (isHindi) "सेवा का पता (Address for Home Visit / Delivery)" else "Service / Home Visit Address",
                  fontSize = 12.sp
                )
              },
              singleLine = true,
              modifier = Modifier.fillMaxWidth().testTag("marketplace_booking_address_input")
            )

            OutlinedTextField(
              value = bookingClinicalNotesInput,
              onValueChange = { bookingClinicalNotesInput = it },
              label = {
                Text(
                  if (isHindi) "लक्षण / क्लिनिकल नोट्स (ऐच्छिक)" else "Symptoms / Clinical Notes (Optional)",
                  fontSize = 12.sp
                )
              },
              singleLine = true,
              modifier = Modifier.fillMaxWidth().testTag("marketplace_booking_notes_input")
            )

            suspend fun executeConfirmedMarketplaceBooking(slotId: String) {
              isSubmittingAction = true
              val res = resolvedRepository.createBooking(
                CreateMarketplaceBookingInput(
                  partnerProfileId = partner.id,
                  serviceCatalogId = svc.id,
                  availabilitySlotId = slotId,
                  patientAddress = bookingAddressInput.trim().takeIf { it.isNotEmpty() },
                  clinicalNotes = bookingClinicalNotesInput.trim().takeIf { it.isNotEmpty() }
                )
              )
              isSubmittingAction = false
              when (res) {
                is BackendApiResult.Success -> {
                  selectedCatalogItemForBooking = null
                  bookingAddressInput = ""
                  bookingClinicalNotesInput = ""
                  actionFeedbackBanner = true to (
                    if (isHindi)
                      "बुकिंग निर्मित (#${res.data.id.take(8)}): कुल राशि ${BackendMarketplaceRepository.formatPaiseToInr(res.data.grossTotalAmountPaise, true)} (प्लेटफ़ॉर्म कमीशन: ${BackendMarketplaceRepository.formatPaiseToInr(res.data.platformCommissionPaise)}). कृपया नीचे UTR भुगतान संदर्भ जमा करें।"
                    else
                      "Booking created (#${res.data.id.take(8)}): Final Amount ${BackendMarketplaceRepository.formatPaiseToInr(res.data.grossTotalAmountPaise, true)} (Platform Commission: ${BackendMarketplaceRepository.formatPaiseToInr(res.data.platformCommissionPaise)}). Submit your UTR payment reference below."
                    )
                  loadCatalogAndBookings(categoryOverride = selectedCategoryCode)
                }
                is BackendApiResult.Unauthorized -> {
                  resolvedRepository.clearMarketplaceState()
                  onSessionExpiredOrRevoked()
                }
                is BackendApiResult.ValidationError -> {
                  actionFeedbackBanner = false to (if (isHindi) res.messageHi else res.messageEn)
                }
                is BackendApiResult.ApiError -> {
                  if (res.code == "CONSENT_REQUIRED") {
                    hasMarketplaceConsent = false
                  }
                  actionFeedbackBanner = false to (if (isHindi) res.messageHi else res.messageEn)
                }
                is BackendApiResult.NetworkError -> {
                  actionFeedbackBanner = false to (if (isHindi) res.messageHi else res.messageEn)
                }
                is BackendApiResult.OfflineMode -> {
                  actionFeedbackBanner = false to (if (isHindi) res.messageHi else res.messageEn)
                }
              }
            }

            if (showMarketplaceConsentDialog) {
              ServicePurposeConsentDialog(
                isHindi = isHindi,
                purpose = "MARKETPLACE_SERVICE_DELIVERY",
                titleEn = "Partner Healthcare Data-Sharing Consent",
                titleHi = "स्वास्थ्य पार्टनर डेटा साझाकरण सहमति",
                explanationEn = "To confirm your booking with ${partner.displayName}, NityaAyu must share your booking details, service address, and optional clinical notes with this verified healthcare partner.",
                explanationHi = "${partner.displayName} के साथ आपकी बुकिंग की पुष्टि करने के लिए, नित्यायु को आपका बुकिंग विवरण, सेवा पता और क्लिनिकल नोट्स इस सत्यापित स्वास्थ्य पार्टनर के साथ साझा करने की अनुमति चाहिए।",
                dataSharedSummaryEn = "Data shared: Patient name/contact, selected service (${svc.serviceNameEn}), address, and optional clinical notes. You can withdraw this consent anytime.",
                dataSharedSummaryHi = "साझा डेटा: मरीज का नाम/संपर्क, चयनित सेवा (${svc.serviceNameHi.ifBlank { svc.serviceNameEn }}), सेवा का पता और ऐच्छिक क्लिनिकल नोट्स। आप इस सहमति को कभी भी वापस ले सकते हैं।",
                onGrantConsent = {
                  val slotId = selectedSlotIdForBooking ?: run {
                    showMarketplaceConsentDialog = false
                    return@ServicePurposeConsentDialog
                  }
                  showMarketplaceConsentDialog = false
                  isSubmittingAction = true
                  coroutineScope.launch {
                    when (val cRes = resolvedRepository.grantMarketplaceConsent(isGranted = true)) {
                      is BackendApiResult.Success -> {
                        NityaAyuConsentGovernanceManager.recordContextualConsentDecision(
                          preferencesRepo = preferencesRepo,
                          patientId = patientId,
                          isGuest = isGuest,
                          purpose = "MARKETPLACE_SERVICE_DELIVERY",
                          isGranted = true,
                          consentVersion = "1.0",
                          isServerVerified = true
                        )
                        hasMarketplaceConsent = true
                        executeConfirmedMarketplaceBooking(slotId)
                      }
                      is BackendApiResult.Unauthorized -> {
                        isSubmittingAction = false
                        resolvedRepository.clearMarketplaceState()
                        onSessionExpiredOrRevoked()
                      }
                      is BackendApiResult.ValidationError -> {
                        isSubmittingAction = false
                        actionFeedbackBanner = false to (if (isHindi) cRes.messageHi else cRes.messageEn)
                      }
                      is BackendApiResult.ApiError -> {
                        isSubmittingAction = false
                        actionFeedbackBanner = false to (if (isHindi) cRes.messageHi else cRes.messageEn)
                      }
                      is BackendApiResult.NetworkError -> {
                        isSubmittingAction = false
                        actionFeedbackBanner = false to (if (isHindi) cRes.messageHi else cRes.messageEn)
                      }
                      is BackendApiResult.OfflineMode -> {
                        isSubmittingAction = false
                        actionFeedbackBanner = false to (if (isHindi) cRes.messageHi else cRes.messageEn)
                      }
                    }
                  }
                },
                onDeclineConsent = {
                  showMarketplaceConsentDialog = false
                  coroutineScope.launch {
                    NityaAyuConsentGovernanceManager.recordContextualConsentDecision(
                      preferencesRepo = preferencesRepo,
                      patientId = patientId,
                      isGuest = isGuest,
                      purpose = "MARKETPLACE_SERVICE_DELIVERY",
                      isGranted = false,
                      consentVersion = "1.0",
                      isServerVerified = false
                    )
                  }
                  hasMarketplaceConsent = false
                  actionFeedbackBanner = false to (
                    if (isHindi)
                      "बुकिंग रोकी गई: पार्टनर मार्केटप्लेस डेटा साझाकरण सहमति (MARKETPLACE_SERVICE_DELIVERY) अस्वीकार की गई। पार्टनर के साथ कोई डेटा साझा नहीं किया गया।"
                    else
                      "Booking paused: Partner Marketplace data-sharing consent (MARKETPLACE_SERVICE_DELIVERY) was declined. No data was shared with the partner."
                    )
                }
              )
            }

            Row(
              modifier = Modifier.fillMaxWidth(),
              horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
              OutlinedButton(
                onClick = { selectedCatalogItemForBooking = null },
                modifier = Modifier.weight(1f).testTag("marketplace_cancel_checkout_btn")
              ) {
                Text(if (isHindi) "रद्द करें" else "Cancel", fontSize = 12.sp)
              }
              Button(
                onClick = {
                  val slotId = selectedSlotIdForBooking ?: return@Button
                  val currentlyVerifiedConsent =
                    hasMarketplaceConsent &&
                      NityaAyuConsentGovernanceManager.isPurposeConsentGranted(
                        preferencesRepo = preferencesRepo,
                        patientId = patientId,
                        isGuest = isGuest,
                        purpose = "MARKETPLACE_SERVICE_DELIVERY",
                        requireServerVerified = true
                      )
                  if (!currentlyVerifiedConsent) {
                    // Never auto-grant silently: ask the user via explicit contextual consent dialog
                    showMarketplaceConsentDialog = true
                  } else {
                    coroutineScope.launch {
                      executeConfirmedMarketplaceBooking(slotId)
                    }
                  }
                },
                enabled = !isSubmittingAction && selectedSlotIdForBooking != null,
                colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
                modifier = Modifier.weight(1.4f).testTag("marketplace_confirm_booking_btn")
              ) {
                Text(
                  text = if (hasMarketplaceConsent) {
                    if (isHindi) "बुकिंग की पुष्टि करें" else "Confirm Booking"
                  } else {
                    if (isHindi) "सहमति समीक्षा करें और बुक करें" else "Review Consent & Book"
                  },
                  fontSize = 12.sp,
                  fontWeight = FontWeight.Bold
                )
              }
            }
          }
        }
      }

      HorizontalDivider(modifier = Modifier.padding(vertical = 4.dp))

      // Patient Marketplace Booking History, Manual UTR Payment & Completion OTP Section
      Text(
        text = if (isHindi)
          "आपकी मार्केटप्लेस बुकिंग, UTR भुगतान और सेवा पूर्णता OTP"
        else
          "Your Marketplace Bookings, Manual UTR Payment & Completion OTP",
        fontWeight = FontWeight.Bold,
        fontSize = 14.sp,
        color = TextDark
      )

      when (val bState = bookingsState) {
        is RemoteResourceState.Loading -> {
          Text(
            text = if (isHindi) "बुकिंग इतिहास लोड हो रहा है..." else "Loading your marketplace bookings...",
            fontSize = 12.sp,
            color = TextMuted
          )
        }
        is RemoteResourceState.Empty -> {
          Text(
            text = if (isHindi) bState.messageHi else bState.messageEn,
            fontSize = 12.sp,
            color = TextMuted,
            modifier = Modifier.testTag("marketplace_bookings_empty")
          )
        }
        is RemoteResourceState.Success -> {
          Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            bState.data.forEach { booking ->
              Card(
                shape = RoundedCornerShape(10.dp),
                colors = CardDefaults.cardColors(containerColor = SurfaceBackground),
                modifier = Modifier.fillMaxWidth().testTag("marketplace_booking_card_${booking.id}")
              ) {
                Column(
                  modifier = Modifier.padding(12.dp),
                  verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                  Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                  ) {
                    Text(
                      text = "${booking.serviceNameEn ?: booking.partnerCategorySnapshot} • #${booking.id.take(8)}",
                      fontWeight = FontWeight.Bold,
                      fontSize = 13.sp,
                      color = TextDark
                    )
                    StatusPill(
                      text = booking.bookingStatus,
                      bg = if (booking.bookingStatus == "COMPLETED") SuccessLight else WarningLight,
                      textColor = if (booking.bookingStatus == "COMPLETED") SuccessGreen else WarningAmber
                    )
                  }

                  Text(
                    text = if (isHindi)
                      "कुल राशि: ${BackendMarketplaceRepository.formatPaiseToInr(booking.grossTotalAmountPaise, true)} (मूल: ${BackendMarketplaceRepository.formatPaiseToInr(booking.quotedBasePricePaise)}, होम विज़िट: ${BackendMarketplaceRepository.formatPaiseToInr(booking.quotedHomeVisitFeePaise)}, कमीशन: ${BackendMarketplaceRepository.formatPaiseToInr(booking.platformCommissionPaise)})"
                    else
                      "Final Amount: ${BackendMarketplaceRepository.formatPaiseToInr(booking.grossTotalAmountPaise, true)} (Base: ${BackendMarketplaceRepository.formatPaiseToInr(booking.quotedBasePricePaise)}, Visit: ${BackendMarketplaceRepository.formatPaiseToInr(booking.quotedHomeVisitFeePaise)}, Commission: ${BackendMarketplaceRepository.formatPaiseToInr(booking.platformCommissionPaise)})",
                    fontSize = 11.sp,
                    color = TextDark
                  )

                  Text(
                    text = if (isHindi)
                      "भुगतान स्थिति: ${booking.paymentStatus} • रिफंड स्थिति: ${booking.refundStatus}"
                    else
                      "Payment Status: ${booking.paymentStatus} • Refund Status: ${booking.refundStatus}",
                    fontSize = 11.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = if (booking.paymentStatus in setOf("PAID_VERIFIED", "PARTIALLY_REFUNDED", "FULLY_REFUNDED")) SuccessGreen else WarningAmber,
                    modifier = Modifier.testTag("marketplace_booking_payment_status_${booking.id}")
                  )

                  // Patient cancellation is offered only for statuses the backend permits before service starts.
                  if (booking.bookingStatus in setOf(
                      "PENDING_PAYMENT",
                      "PAYMENT_SUBMITTED_AWAITING_VERIFICATION",
                      "CONFIRMED",
                      "PARTNER_ACCEPTED"
                    )
                  ) {
                    val cancellationReason = cancellationReasonByBookingId[booking.id] ?: ""
                    OutlinedTextField(
                      value = cancellationReason,
                      onValueChange = { value ->
                        cancellationReasonByBookingId = cancellationReasonByBookingId + (booking.id to value.take(400))
                      },
                      label = { Text(if (isHindi) "रद्द करने का कारण" else "Reason for cancellation", fontSize = 12.sp) },
                      supportingText = { Text(if (isHindi) "कम से कम 3 अक्षर लिखें।" else "Enter at least 3 characters.", fontSize = 11.sp) },
                      singleLine = false,
                      modifier = Modifier.fillMaxWidth().testTag("marketplace_cancel_reason_${booking.id}")
                    )
                    OutlinedButton(
                      onClick = {
                        isSubmittingAction = true
                        coroutineScope.launch {
                          val cancelRes = resolvedRepository.cancelBooking(
                            bookingId = booking.id,
                            cancellationReason = cancellationReason
                          )
                          isSubmittingAction = false
                          when (cancelRes) {
                            is BackendApiResult.Success -> {
                              actionFeedbackBanner = true to (
                                if (isHindi) "बुकिंग रद्द हो गई है: ${cancelRes.data.bookingStatus}"
                                else "Booking cancelled: ${cancelRes.data.bookingStatus}"
                              )
                              loadCatalogAndBookings(categoryOverride = selectedCategoryCode)
                            }
                            is BackendApiResult.ValidationError -> {
                              actionFeedbackBanner = false to (if (isHindi) cancelRes.messageHi else cancelRes.messageEn)
                            }
                            is BackendApiResult.ApiError -> {
                              actionFeedbackBanner = false to (if (isHindi) cancelRes.messageHi else cancelRes.messageEn)
                            }
                            is BackendApiResult.Unauthorized -> {
                              resolvedRepository.clearMarketplaceState()
                              onSessionExpiredOrRevoked()
                            }
                            is BackendApiResult.NetworkError -> {
                              actionFeedbackBanner = false to (if (isHindi) cancelRes.messageHi else cancelRes.messageEn)
                            }
                            is BackendApiResult.OfflineMode -> {
                              actionFeedbackBanner = false to (if (isHindi) cancelRes.messageHi else cancelRes.messageEn)
                            }
                          }
                        }
                      },
                      enabled = !isSubmittingAction && cancellationReason.trim().length >= 3,
                      modifier = Modifier.fillMaxWidth().testTag("marketplace_cancel_booking_btn_${booking.id}")
                    ) {
                      Text(if (isHindi) "बुकिंग रद्द करें" else "Cancel Booking", fontSize = 12.sp)
                    }
                  }

                  // Rescheduling is limited to pre-service statuses and slots for the same partner/service.
                  if (booking.bookingStatus in setOf(
                      "PENDING_PAYMENT",
                      "PAYMENT_SUBMITTED_AWAITING_VERIFICATION",
                      "CONFIRMED",
                      "PARTNER_ACCEPTED"
                    )
                  ) {
                    val rescheduleCandidates = (catalogState as? RemoteResourceState.Success)?.data
                      .orEmpty()
                      .filter { item ->
                        item.partner.id == booking.partnerProfileId &&
                          item.service.id == booking.serviceCatalogId
                      }
                      .flatMap { it.availableSlots }
                      .filter { slot ->
                        slot.id != booking.availabilitySlotId &&
                          slot.partnerProfileId == booking.partnerProfileId &&
                          (slot.serviceCatalogId == null || slot.serviceCatalogId == booking.serviceCatalogId) &&
                          !slot.isBlocked &&
                          slot.remainingCapacity > 0
                      }
                    if (rescheduleCandidates.isNotEmpty()) {
                      val selectedRescheduleSlotId = rescheduleSlotIdByBookingId[booking.id]
                      val selectedRescheduleSlot = rescheduleCandidates.firstOrNull { it.id == selectedRescheduleSlotId }
                      val rescheduleReason = rescheduleReasonByBookingId[booking.id] ?: ""
                      Text(
                        text = if (isHindi) "बुकिंग का समय/तारीख बदलें" else "Reschedule booking",
                        fontWeight = FontWeight.SemiBold,
                        fontSize = 12.sp,
                        color = TextDark
                      )
                      Box(modifier = Modifier.fillMaxWidth()) {
                        OutlinedButton(
                          onClick = {
                            expandedRescheduleMenuByBookingId =
                              expandedRescheduleMenuByBookingId + (booking.id to true)
                          },
                          modifier = Modifier.fillMaxWidth().testTag("marketplace_reschedule_slot_picker_${booking.id}")
                        ) {
                          Text(
                            text = selectedRescheduleSlot?.let { "${it.slotStartTime} – ${it.slotEndTime}" }
                              ?: if (isHindi) "नया उपलब्ध समय चुनें" else "Choose a new available slot",
                            fontSize = 11.sp
                          )
                        }
                        DropdownMenu(
                          expanded = expandedRescheduleMenuByBookingId[booking.id] == true,
                          onDismissRequest = {
                            expandedRescheduleMenuByBookingId =
                              expandedRescheduleMenuByBookingId + (booking.id to false)
                          }
                        ) {
                          rescheduleCandidates.forEach { slot ->
                            DropdownMenuItem(
                              text = { Text("${slot.slotStartTime} – ${slot.slotEndTime}", fontSize = 11.sp) },
                              onClick = {
                                rescheduleSlotIdByBookingId =
                                  rescheduleSlotIdByBookingId + (booking.id to slot.id)
                                expandedRescheduleMenuByBookingId =
                                  expandedRescheduleMenuByBookingId + (booking.id to false)
                              }
                            )
                          }
                        }
                      }
                      OutlinedTextField(
                        value = rescheduleReason,
                        onValueChange = { value ->
                          rescheduleReasonByBookingId =
                            rescheduleReasonByBookingId + (booking.id to value.take(400))
                        },
                        label = { Text(if (isHindi) "समय बदलने का कारण" else "Reason for rescheduling", fontSize = 12.sp) },
                        supportingText = { Text(if (isHindi) "कम से कम 3 अक्षर लिखें।" else "Enter at least 3 characters.", fontSize = 11.sp) },
                        singleLine = false,
                        modifier = Modifier.fillMaxWidth().testTag("marketplace_reschedule_reason_${booking.id}")
                      )
                      OutlinedButton(
                        onClick = {
                          isSubmittingAction = true
                          coroutineScope.launch {
                            val rescheduleRes = resolvedRepository.rescheduleBooking(
                              bookingId = booking.id,
                              newAvailabilitySlotId = selectedRescheduleSlot?.id.orEmpty(),
                              reason = rescheduleReason
                            )
                            isSubmittingAction = false
                            when (rescheduleRes) {
                              is BackendApiResult.Success -> {
                                actionFeedbackBanner = true to (
                                  if (isHindi) "बुकिंग का नया समय सेव हो गया है।" else "Booking rescheduled successfully."
                                )
                                rescheduleSlotIdByBookingId =
                                  rescheduleSlotIdByBookingId - booking.id
                                rescheduleReasonByBookingId =
                                  rescheduleReasonByBookingId - booking.id
                                loadCatalogAndBookings(categoryOverride = selectedCategoryCode)
                              }
                              is BackendApiResult.ValidationError -> {
                                actionFeedbackBanner = false to (if (isHindi) rescheduleRes.messageHi else rescheduleRes.messageEn)
                              }
                              is BackendApiResult.ApiError -> {
                                actionFeedbackBanner = false to (if (isHindi) rescheduleRes.messageHi else rescheduleRes.messageEn)
                              }
                              is BackendApiResult.Unauthorized -> {
                                resolvedRepository.clearMarketplaceState()
                                onSessionExpiredOrRevoked()
                              }
                              is BackendApiResult.NetworkError -> {
                                actionFeedbackBanner = false to (if (isHindi) rescheduleRes.messageHi else rescheduleRes.messageEn)
                              }
                              is BackendApiResult.OfflineMode -> {
                                actionFeedbackBanner = false to (if (isHindi) rescheduleRes.messageHi else rescheduleRes.messageEn)
                              }
                            }
                          }
                        },
                        enabled = !isSubmittingAction &&
                          selectedRescheduleSlot != null &&
                          rescheduleReason.trim().length >= 3,
                        modifier = Modifier.fillMaxWidth().testTag("marketplace_reschedule_booking_btn_${booking.id}")
                      ) {
                        Text(if (isHindi) "समय बदलने की पुष्टि करें" else "Confirm new time", fontSize = 12.sp)
                      }
                    } else {
                      Text(
                        text = if (isHindi)
                          "इस पार्टनर/सेवा के लिए अभी कोई दूसरा उपलब्ध स्लॉट नहीं मिला।"
                        else
                          "No alternative available slots were returned for this partner/service.",
                        fontSize = 11.sp,
                        color = TextMuted,
                        modifier = Modifier.testTag("marketplace_reschedule_no_slots_${booking.id}")
                      )
                    }
                  }

                  // Refund request is available only for a verified payment with no prior refund request.
                  if (
                    booking.paymentStatus == "PAID_VERIFIED" &&
                    booking.refundStatus == "NONE"
                  ) {
                    val refundReason = refundReasonByBookingId[booking.id] ?: ""
                    Text(
                      text = if (isHindi)
                        "रिफंड अनुरोध: अधिकतम उपलब्ध राशि ${BackendMarketplaceRepository.formatPaiseToInr(booking.grossTotalAmountPaise)}। अनुरोध एडमिन द्वारा जाँचा जाएगा; इससे तुरंत पैसा वापस नहीं आएगा।"
                      else
                        "Refund request amount: ${BackendMarketplaceRepository.formatPaiseToInr(booking.grossTotalAmountPaise)}. Admin review is required; this does not issue an instant refund.",
                      fontSize = 11.sp,
                      color = TextMuted
                    )
                    OutlinedTextField(
                      value = refundReason,
                      onValueChange = { value ->
                        refundReasonByBookingId = refundReasonByBookingId + (booking.id to value.take(500))
                      },
                      label = { Text(if (isHindi) "रिफंड का कारण" else "Reason for refund", fontSize = 12.sp) },
                      supportingText = { Text(if (isHindi) "कम से कम 5 अक्षर लिखें।" else "Enter at least 5 characters.", fontSize = 11.sp) },
                      singleLine = false,
                      modifier = Modifier.fillMaxWidth().testTag("marketplace_refund_reason_${booking.id}")
                    )
                    OutlinedButton(
                      onClick = {
                        isSubmittingAction = true
                        coroutineScope.launch {
                          val refundRes = resolvedRepository.requestRefund(
                            bookingId = booking.id,
                            requestedAmountPaise = booking.grossTotalAmountPaise,
                            reason = refundReason
                          )
                          isSubmittingAction = false
                          when (refundRes) {
                            is BackendApiResult.Success -> {
                              actionFeedbackBanner = true to (
                                if (isHindi) "रिफंड अनुरोध जमा हुआ: ${refundRes.data.refundStatus}। एडमिन की समीक्षा प्रतीक्षित है।"
                                else "Refund request submitted: ${refundRes.data.refundStatus}. Awaiting admin review."
                              )
                              loadCatalogAndBookings(categoryOverride = selectedCategoryCode)
                            }
                            is BackendApiResult.ValidationError -> {
                              actionFeedbackBanner = false to (if (isHindi) refundRes.messageHi else refundRes.messageEn)
                            }
                            is BackendApiResult.ApiError -> {
                              actionFeedbackBanner = false to (if (isHindi) refundRes.messageHi else refundRes.messageEn)
                            }
                            is BackendApiResult.Unauthorized -> {
                              resolvedRepository.clearMarketplaceState()
                              onSessionExpiredOrRevoked()
                            }
                            is BackendApiResult.NetworkError -> {
                              actionFeedbackBanner = false to (if (isHindi) refundRes.messageHi else refundRes.messageEn)
                            }
                            is BackendApiResult.OfflineMode -> {
                              actionFeedbackBanner = false to (if (isHindi) refundRes.messageHi else refundRes.messageEn)
                            }
                          }
                        }
                      },
                      enabled = !isSubmittingAction && refundReason.trim().length >= 5,
                      modifier = Modifier.fillMaxWidth().testTag("marketplace_request_refund_btn_${booking.id}")
                    ) {
                      Text(if (isHindi) "रिफंड अनुरोध भेजें" else "Request Refund", fontSize = 12.sp)
                    }
                  } else if (booking.refundStatus != "NONE") {
                    Text(
                      text = if (isHindi)
                        "रिफंड स्थिति: ${booking.refundStatus}। आगे की प्रक्रिया एडमिन द्वारा होगी।"
                      else
                        "Refund status: ${booking.refundStatus}. Further processing is handled by an admin.",
                      fontSize = 11.sp,
                      color = TextMuted,
                      modifier = Modifier.testTag("marketplace_refund_status_notice_${booking.id}")
                    )
                  }

                  // Manual UTR Payment Submission (Strictly PAYMENT_PENDING_VERIFICATION until Finance Admin verifies)
                  if (
                    booking.paymentStatus == "UNPAID" ||
                    booking.paymentStatus == "PAYMENT_FAILED"
                  ) {
                    Card(
                      shape = RoundedCornerShape(8.dp),
                      colors = CardDefaults.cardColors(containerColor = CardWhite),
                      modifier = Modifier.fillMaxWidth().testTag("marketplace_utr_submission_box_${booking.id}")
                    ) {
                      Column(
                        modifier = Modifier.padding(10.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                      ) {
                         Text(
                           text = if (isHindi)
                             "मैनुअल बैंक/UPI UTR भुगतान निर्देश: ${BackendMarketplaceRepository.formatPaiseToInr(booking.grossTotalAmountPaise)} का भुगतान करने के बाद अपना 6-64 अंकों का UTR / बैंक संदर्भ नंबर दर्ज करें। वित्त एडमिन (Finance Admin) के सत्यापन तक भुगतान स्थिति PAYMENT_PENDING_VERIFICATION रहेगी।"
                           else
                             "Manual Bank/UPI UTR Payment Instructions: After transferring ${BackendMarketplaceRepository.formatPaiseToInr(booking.grossTotalAmountPaise)}, submit your 6–64 character UTR reference below. Payment remains PAYMENT_PENDING_VERIFICATION until verified by Finance Admin.",
                           fontSize = 12.sp,
                           color = TextDark
                         )
                         val currentUtr = utrInputByBookingId[booking.id] ?: ""
                         Row(
                           modifier = Modifier.fillMaxWidth(),
                           horizontalArrangement = Arrangement.spacedBy(8.dp),
                           verticalAlignment = Alignment.CenterVertically
                         ) {
                           OutlinedTextField(
                             value = currentUtr,
                             onValueChange = { newVal ->
                               utrInputByBookingId = utrInputByBookingId + (booking.id to newVal)
                             },
                             label = {
                               Text(
                                 if (isHindi) "UTR / बैंक संदर्भ नंबर" else "UTR / Bank Reference",
                                 fontSize = 12.sp
                               )
                             },
                             singleLine = true,
                             modifier = Modifier.weight(1f).testTag("marketplace_utr_input_${booking.id}")
                           )
                           Button(
                             onClick = {
                               isSubmittingAction = true
                               coroutineScope.launch {
                                 val payRes = resolvedRepository.submitManualUtrPayment(
                                   bookingId = booking.id,
                                   amountPaise = booking.grossTotalAmountPaise,
                                   utrOrBankReference = currentUtr
                                 )
                                 isSubmittingAction = false
                                 when (payRes) {
                                   is BackendApiResult.Success -> {
                                     actionFeedbackBanner = true to (
                                       if (isHindi)
                                         "UTR (${payRes.data.utrOrBankReference}) जमा किया गया। स्थिति: ${payRes.data.verificationStatus} (Finance Admin सत्यापन प्रतीक्षित)।"
                                       else
                                         "UTR (${payRes.data.utrOrBankReference}) submitted. Status: ${payRes.data.verificationStatus} (Awaiting Finance Admin verification)."
                                       )
                                     loadCatalogAndBookings(categoryOverride = selectedCategoryCode)
                                   }
                                   is BackendApiResult.ValidationError -> {
                                     actionFeedbackBanner = false to (if (isHindi) payRes.messageHi else payRes.messageEn)
                                   }
                                   is BackendApiResult.ApiError -> {
                                     actionFeedbackBanner = false to (if (isHindi) payRes.messageHi else payRes.messageEn)
                                   }
                                   is BackendApiResult.Unauthorized -> {
                                     resolvedRepository.clearMarketplaceState()
                                     onSessionExpiredOrRevoked()
                                   }
                                   else -> Unit
                                 }
                               }
                             },
                             enabled = !isSubmittingAction && currentUtr.isNotBlank(),
                             colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
                             modifier = Modifier
                               .heightIn(min = 48.dp)
                               .testTag("marketplace_submit_utr_btn_${booking.id}")
                           ) {
                             Text(if (isHindi) "UTR जमा करें" else "Submit UTR", fontSize = 12.sp)
                           }
                         }
                       }
                     }
                   } else if (booking.paymentStatus == "PAYMENT_PENDING_VERIFICATION") {
                     Text(
                       text = if (isHindi)
                         "UTR संदर्भ (${booking.latestPayment?.utrOrBankReference ?: "--"}) वित्त एडमिन सत्यापन की प्रतीक्षा में है (PAYMENT_PENDING_VERIFICATION)।"
                       else
                         "UTR Reference (${booking.latestPayment?.utrOrBankReference ?: "--"}) is awaiting Finance Admin verification (PAYMENT_PENDING_VERIFICATION).",
                       fontSize = 12.sp,
                       color = WarningAmber,
                       modifier = Modifier.testTag("marketplace_utr_pending_notice_${booking.id}")
                     )
                   }

                   // Patient-only Completion OTP Display & Direct Completion Confirmation
                   if (booking.completionOtpForPatient != null) {
                     Card(
                       shape = RoundedCornerShape(8.dp),
                       colors = CardDefaults.cardColors(containerColor = SuccessLight),
                       modifier = Modifier.fillMaxWidth().testTag("marketplace_patient_completion_otp_box_${booking.id}")
                     ) {
                       Column(modifier = Modifier.padding(10.dp)) {
                         Text(
                           text = if (isHindi)
                             "सेवा पूर्णता OTP (केवल मरीज के लिए): ${booking.completionOtpForPatient}"
                           else
                             "Service Completion OTP (Patient-Only): ${booking.completionOtpForPatient}",
                           fontWeight = FontWeight.Bold,
                           fontSize = 13.sp,
                           color = SuccessGreen,
                           modifier = Modifier.testTag("marketplace_patient_completion_otp_${booking.id}")
                         )
                         Text(
                           text = if (isHindi)
                             "यह 6-अंकीय OTP केवल सेवा पूर्ण होने पर पार्टनर को बताएं, या नीचे सीधे पुष्टि करें।"
                           else
                             "Share this 6-digit OTP with the partner only after service delivery is completed, or confirm directly below.",
                           fontSize = 12.sp,
                           color = TextDark
                         )
                       }
                     }
                   }

                  if (booking.bookingStatus == "SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION") {
                    Button(
                      onClick = {
                        isSubmittingAction = true
                        coroutineScope.launch {
                          val confRes = resolvedRepository.confirmServiceCompletionByPatient(
                            bookingId = booking.id,
                            confirmationNotes = "Confirmed directly by patient in NityaAyu Android app"
                          )
                          isSubmittingAction = false
                          if (confRes is BackendApiResult.Success) {
                            actionFeedbackBanner = true to (
                              if (isHindi) "सेवा पूर्णता की पुष्टि हो गई है (COMPLETED)।"
                              else "Service completion confirmed (COMPLETED)."
                              )
                            loadCatalogAndBookings(categoryOverride = selectedCategoryCode)
                          } else if (confRes is BackendApiResult.ApiError) {
                            actionFeedbackBanner = false to (if (isHindi) confRes.messageHi else confRes.messageEn)
                          }
                        }
                      },
                      enabled = !isSubmittingAction,
                      colors = ButtonDefaults.buttonColors(containerColor = SuccessGreen),
                      modifier = Modifier.fillMaxWidth().testTag("marketplace_patient_confirm_completion_btn_${booking.id}")
                    ) {
                      Text(
                        text = if (isHindi) "सेवा पूर्ण होने की पुष्टि करें" else "Confirm Service Completed",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold
                      )
                    }
                  }
                }
              }
            }
          }
        }
        else -> Unit
      }
    }
  }
}
