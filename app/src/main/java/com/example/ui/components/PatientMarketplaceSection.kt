package com.example.ui.components

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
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

private const val AYUVDWAR_COLLECTION_UPI_VPA = "9314410801-2@ybl"

private fun patientBookingStatusLabel(status: String, isHindi: Boolean): String = when (status) {
  "PENDING_PAYMENT" -> if (isHindi) "भुगतान बाकी" else "Payment required"
  "PAYMENT_SUBMITTED_AWAITING_VERIFICATION" -> if (isHindi) "भुगतान की जाँच हो रही है" else "Payment being checked"
  "CONFIRMED" -> if (isHindi) "बुकिंग पक्की हो गई" else "Booking confirmed"
  "PARTNER_ACCEPTED" -> if (isHindi) "पार्टनर ने बुकिंग स्वीकार की" else "Accepted by provider"
  "IN_PROGRESS" -> if (isHindi) "सेवा जारी है" else "Service in progress"
  "SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION" -> if (isHindi) "सेवा पूरी — आपकी पुष्टि बाकी" else "Service complete — confirmation needed"
  "COMPLETED" -> if (isHindi) "सेवा पूरी हो गई" else "Service completed"
  "CANCELLED_BY_PATIENT" -> if (isHindi) "आपने बुकिंग रद्द की" else "Cancelled by you"
  "CANCELLED_BY_PARTNER" -> if (isHindi) "पार्टनर ने बुकिंग रद्द की" else "Cancelled by provider"
  "EXPIRED_UNPAID" -> if (isHindi) "समय पर भुगतान नहीं हुआ" else "Payment window expired"
  "REFUND_PENDING" -> if (isHindi) "रिफंड की प्रक्रिया जारी है" else "Refund in progress"
  "REFUNDED" -> if (isHindi) "रिफंड पूरा हो गया" else "Refund completed"
  else -> if (isHindi) "स्थिति अपडेट हो रही है" else "Status updating"
}

private fun patientPaymentStatusLabel(status: String, isHindi: Boolean): String = when (status) {
  "UNPAID" -> if (isHindi) "भुगतान बाकी" else "Payment due"
  "PAYMENT_PENDING_VERIFICATION" -> if (isHindi) "भुगतान की जाँच हो रही है" else "Payment being checked"
  "PAID_VERIFIED", "CAPTURED_VERIFIED" -> if (isHindi) "भुगतान की पुष्टि हो गई" else "Payment verified"
  "PAYMENT_FAILED", "PAYMENT_REJECTED" -> if (isHindi) "भुगतान की पुष्टि नहीं हो सकी" else "Payment not verified"
  "REFUND_PENDING" -> if (isHindi) "रिफंड की प्रक्रिया जारी है" else "Refund in progress"
  "REFUNDED" -> if (isHindi) "रिफंड पूरा हो गया" else "Refund completed"
  else -> if (isHindi) "भुगतान की स्थिति अपडेट हो रही है" else "Payment status updating"
}

private fun patientVerificationStatusLabel(status: String, isHindi: Boolean): String = when (status) {
  "PENDING" -> if (isHindi) "जाँच बाकी" else "Under review"
  "VERIFIED" -> if (isHindi) "पुष्टि हो गई" else "Verified"
  "REJECTED" -> if (isHindi) "पुष्टि नहीं हुई" else "Not verified"
  else -> if (isHindi) "स्थिति अपडेट हो रही है" else "Status updating"
}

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
@OptIn(ExperimentalMaterial3Api::class, ExperimentalFoundationApi::class)
@Composable
fun PatientMarketplaceSection(
  patientId: String,
  isGuest: Boolean,
  isHindi: Boolean,
  defaultPincode: String = "",
  externalSelectedCategoryCode: String? = null,
  externalFilterTrigger: Int = 0,
  focusBookingId: String? = null,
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
  var selectedPaymentBookingId by remember { mutableStateOf<String?>(null) }
  var selectedPaymentAmountPaise by remember { mutableLongStateOf(0L) }

  var selectedCategoryCode by remember { mutableStateOf<String?>(externalSelectedCategoryCode) }
  var lastHandledExternalTrigger by remember { mutableStateOf(0) }
  if (externalFilterTrigger != lastHandledExternalTrigger) {
    lastHandledExternalTrigger = externalFilterTrigger
    selectedCategoryCode = externalSelectedCategoryCode
  }
  var searchQueryInput by remember { mutableStateOf("") }
  var pincodeFilterInput by remember(defaultPincode) { mutableStateOf(defaultPincode) }
  var deliveryModeFilterInput by remember { mutableStateOf<String?>(null) }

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
  var liveAvailabilityByPartner by remember { mutableStateOf<Map<String, RemoteLabCollectionAvailabilityDto>>(emptyMap()) }
  var selectedBookingMode by remember { mutableStateOf("SCHEDULED") }
  var selectedSchedulePeriod by remember { mutableStateOf("MORNING") }
  var scheduledDateInput by remember { mutableStateOf(java.time.LocalDate.now(java.time.ZoneId.of("Asia/Kolkata")).plusDays(1).toString()) }
  var bookingAddressInput by remember { mutableStateOf("") }
  var bookingClinicalNotesInput by remember { mutableStateOf("") }

  var utrInputByBookingId by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
  var actionFeedbackBanner by remember { mutableStateOf<Pair<Boolean, String>?>(null) }
  var isSubmittingAction by remember { mutableStateOf(false) }

  fun loadCatalogAndBookings(categoryOverride: String? = selectedCategoryCode) {
    if (!isServerSessionActive) {
      catalogState = RemoteResourceState.OfflineLocalOnly(
        noticeEn = "Local Offline / Sandbox Mode: Connect to the AYUVDWAR backend server and sign in to browse verified partners.",
        noticeHi = "लोकल ऑफ़लाइन / सैंडबॉक्स मोड: सत्यापित पार्टनर्स देखने के लिए आयुव्द्वार सर्वर से जुड़ें और लॉगिन करें।"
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
          searchQuery = searchQueryInput.trim().takeIf { it.isNotEmpty() },
          deliveryMode = deliveryModeFilterInput.takeIf { selectedCategoryCode == MarketplacePartnerCategory.DOCTOR.apiCode }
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
          val servicePin = pincodeFilterInput.trim()
          val validServicePin = servicePin.length == 6 && servicePin.firstOrNull() != '0' && servicePin.all { it.isDigit() }
          if (categoryOverride == MarketplacePartnerCategory.LABORATORY.apiCode && validServicePin) {
            when (val liveRes = resolvedRepository.getLabCollectionAvailability(servicePin)) {
              is BackendApiResult.Success -> liveAvailabilityByPartner = liveRes.data.associateBy { it.partnerProfileId }
              else -> liveAvailabilityByPartner = emptyMap()
            }
          } else {
            liveAvailabilityByPartner = emptyMap()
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

      if (selectedCategoryCode == MarketplacePartnerCategory.DOCTOR.apiCode) {
        Text(text = if (isHindi) "डॉक्टर से परामर्श का तरीका चुनें" else "Choose consultation mode", fontWeight = FontWeight.SemiBold, fontSize = 12.sp, color = TextDark)
        Row(modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
          listOf<Pair<String?, String>>(null to (if (isHindi) "सभी" else "All"), "CLINIC_OR_FACILITY" to (if (isHindi) "क्लिनिक" else "Clinic"), "HOME_VISIT" to (if (isHindi) "घर पर विज़िट" else "Home Visit")).forEach { (mode, label) ->
            FilterChip(selected = deliveryModeFilterInput == mode, onClick = { deliveryModeFilterInput = mode; if (isServerSessionActive) loadCatalogAndBookings(categoryOverride = selectedCategoryCode) }, label = { Text(label, fontSize = 12.sp) }, modifier = Modifier.testTag("doctor_consultation_mode_" + (mode ?: "ALL")))
          }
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
                    "पार्टनर को सेवा देने के लिए जरूरी जानकारी साझा करने की अनुमति चालू है।"
                  else
                    "Permission to share necessary details with your service partner is on."
                } else {
                  if (isHindi)
                    "बुकिंग से पहले पार्टनर के साथ जरूरी जानकारी साझा करने की अनुमति दें।"
                  else
                    "Please allow sharing the necessary details with your service partner before booking."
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
                            "आपकी अनुमति वापस ले ली गई है। नई बुकिंग करने से पहले दोबारा अनुमति देनी होगी।"
                          else
                            "Your permission has been withdrawn. Allow it again before making a new booking."
                          )
                      }
                      is BackendApiResult.Unauthorized -> {
                        resolvedRepository.clearMarketplaceState()
                        onSessionExpiredOrRevoked()
                      }
                      else -> {
                        // Keep the existing consent state unless the server confirms withdrawal.
                        // A network/API failure must never be presented as a successful withdrawal.
                        actionFeedbackBanner = false to (
                          if (isHindi)
                            "अनुमति वापस नहीं ली जा सकी। इंटरनेट जाँचकर फिर प्रयास करें।"
                          else
                            "Could not withdraw permission. Check your connection and try again."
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
              val itemSlots = item.availableSlots.filter { it.serviceCatalogId.isNullOrBlank() || it.serviceCatalogId == svc.id }
              val modeLabel = when (svc.deliveryMode) {
                "CLINIC_OR_FACILITY" -> if (isHindi) "क्लिनिक परामर्श" else "Clinic consultation"
                "TELECONSULTATION" -> if (isHindi) "वीडियो परामर्श" else "Video consultation"
                "HOME_VISIT" -> if (partner.partnerCategory == "DOCTOR") { if (isHindi) "घर पर डॉक्टर विज़िट" else "Doctor home visit" } else { if (isHindi) "घर पर सेवा" else "Home visit" }
                "SAMPLE_PICKUP" -> if (isHindi) "घर से सैंपल संग्रह" else "Home sample collection"
                "MEDICINE_DELIVERY" -> if (isHindi) "दवा की होम डिलीवरी" else "Medicine delivery"
                else -> svc.deliveryMode
              }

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
                        (if (partner.partnerCategory == "DOCTOR") "परामर्श फीस: " else "सेवा शुल्क: ") + BackendMarketplaceRepository.formatPaiseToInr(svc.basePricePaise, true)
                      else
                        (if (partner.partnerCategory == "DOCTOR") "Consultation Fee: " else "Service Fee: ") + BackendMarketplaceRepository.formatPaiseToInr(svc.basePricePaise, true),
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
                      "कुल देय राशि: ${BackendMarketplaceRepository.formatPaiseToInr(svc.totalIndicativePricePaise, true)} • अवधि: ${svc.durationMinutes} मिनट • तरीका: " + modeLabel
                    else
                      "Total Amount: ${BackendMarketplaceRepository.formatPaiseToInr(svc.totalIndicativePricePaise, true)} • Duration: ${svc.durationMinutes} mins • Mode: " + modeLabel,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    color = TealPrimary
                  )

                  if (svc.deliveryMode == "SAMPLE_PICKUP" && partner.partnerCategory == "LABORATORY") {
                    val live = liveAvailabilityByPartner[partner.id]
                    Text(
                      text = when (live?.status) {
                        "ONLINE" -> if (isHindi) "🟢 स्टाफ ऑनलाइन • लगभग ${live?.etaMinutes ?: 30} मिनट" else "🟢 Staff online • about ${live?.etaMinutes ?: 30} min"
                        "BUSY" -> if (isHindi) "🟡 स्टाफ व्यस्त • लगभग ${live?.freeInMinutes ?: 15} मिनट में उपलब्ध" else "🟡 Staff busy • free in about ${live?.freeInMinutes ?: 15} min"
                        else -> if (isHindi) "⚪ अभी ऑफलाइन • बाद में बुकिंग उपलब्ध" else "⚪ Offline now • scheduling available"
                      },
                      fontSize = 11.sp,
                      color = if (live?.status == "ONLINE") SuccessGreen else WarningAmber
                    )
                    Button(
                      enabled = live?.canSchedule == true || live?.canInstant == true,
                      onClick = {
                        selectedCatalogItemForBooking = item
                        selectedSlotIdForBooking = null
                        selectedBookingMode = "SCHEDULED"
                        selectedSchedulePeriod = "MORNING"
                        scheduledDateInput = java.time.LocalDate.now(java.time.ZoneId.of("Asia/Kolkata")).plusDays(1).toString()
                      },
                      colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
                      shape = RoundedCornerShape(8.dp),
                      modifier = Modifier.fillMaxWidth().testTag("marketplace_select_service_btn_${svc.id}")
                    ) {
                      Text(
                        text = if (isHindi) "कलेक्शन विकल्प चुनें (${BackendMarketplaceRepository.formatPaiseToInr(svc.totalIndicativePricePaise)})" else "Choose Collection (${BackendMarketplaceRepository.formatPaiseToInr(svc.totalIndicativePricePaise)})",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold
                      )
                    }
                  } else if (itemSlots.isEmpty()) {
                    Text(
                      text = if (isHindi) "वर्तमान में कोई खुला समय स्लॉट उपलब्ध नहीं है।" else "No open availability slots currently published.",
                      fontSize = 11.sp,
                      color = WarningAmber
                    )
                  } else {
                    Text(
                      text = if (isHindi)
                        "उपलब्ध स्लॉट (${itemSlots.size}): ${itemSlots.first().slotStartTime.take(16)}"
                      else
                        "Available Slots (${itemSlots.size}): Next ${itemSlots.first().slotStartTime.take(16)}",
                      fontSize = 11.sp,
                      color = SuccessGreen
                    )
                    Button(
                      onClick = {
                        selectedCatalogItemForBooking = item
                        selectedSlotIdForBooking = itemSlots.first().id
                        selectedBookingMode = "SCHEDULED"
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
        val requiresAddress = svc.deliveryMode in setOf("HOME_VISIT", "SAMPLE_PICKUP", "MEDICINE_DELIVERY")
        val isHybridLabCollection = svc.deliveryMode == "SAMPLE_PICKUP" && partner.partnerCategory == "LABORATORY"
        val liveCollection = liveAvailabilityByPartner[partner.id]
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

            if (isHybridLabCollection) {
              Text(if (isHindi) "सैंपल कब लेना है?" else "When should we collect your sample?", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = TextDark)
              if (liveCollection?.canInstant == true) {
                FilterChip(
                  selected = selectedBookingMode == "INSTANT",
                  onClick = { selectedBookingMode = "INSTANT"; selectedSlotIdForBooking = null },
                  label = { Text(if (isHindi) "🟢 अभी बुलाएँ • लगभग ${liveCollection?.etaMinutes ?: 30} मिनट" else "🟢 Live now • about ${liveCollection?.etaMinutes ?: 30} min") }
                )
              }
              FilterChip(
                selected = selectedBookingMode == "SCHEDULED",
                onClick = { selectedBookingMode = "SCHEDULED"; selectedSlotIdForBooking = null },
                label = { Text(if (isHindi) "🟡 कल / बाद में" else "🟡 Schedule for later") }
              )
              if (selectedBookingMode == "SCHEDULED") {
                OutlinedTextField(
                  value = scheduledDateInput,
                  onValueChange = { scheduledDateInput = it.filter { ch -> ch.isDigit() || ch == '-' }.take(10) },
                  label = { Text(if (isHindi) "तारीख (YYYY-MM-DD)" else "Date (YYYY-MM-DD)") },
                  singleLine = true,
                  modifier = Modifier.fillMaxWidth()
                )
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                  listOf("MORNING", "AFTERNOON", "EVENING").forEach { period ->
                    FilterChip(
                      selected = selectedSchedulePeriod == period,
                      onClick = { selectedSchedulePeriod = period },
                      label = {
                        Text(when (period) {
                          "MORNING" -> if (isHindi) "सुबह (खाली पेट)" else "Morning (fasting)"
                          "AFTERNOON" -> if (isHindi) "दोपहर" else "Afternoon"
                          else -> if (isHindi) "शाम" else "Evening"
                        })
                      }
                    )
                  }
                }
              } else {
                Text(if (isHindi) "अनुमानित पहुँचने का समय: ${liveCollection?.etaMinutes ?: 30} मिनट" else "Estimated arrival: ${liveCollection?.etaMinutes ?: 30} minutes", color = SuccessGreen, fontSize = 11.sp)
              }
            } else {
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
                    label = { Text("${slot.slotStartTime.take(16)} (${slot.remainingCapacity} left)", fontSize = 12.sp) },
                    modifier = Modifier.testTag("marketplace_slot_chip_${slot.id}")
                  )
                }
              }
            }

            OutlinedTextField(
              value = bookingAddressInput,
              onValueChange = { bookingAddressInput = it },
              label = {
                Text(
                  if (requiresAddress) { if (isHindi) "सेवा का पूरा पता *" else "Full Service Address *" } else { if (isHindi) "पता (वैकल्पिक)" else "Address (Optional)" },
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

            suspend fun executeConfirmedMarketplaceBooking(slotId: String?) {
              isSubmittingAction = true
              val res = resolvedRepository.createBooking(
                CreateMarketplaceBookingInput(
                  partnerProfileId = partner.id,
                  serviceCatalogId = svc.id,
                  availabilitySlotId = if (isHybridLabCollection) null else slotId,
                  bookingMode = if (isHybridLabCollection) selectedBookingMode else "SCHEDULED",
                  servicePinCode = if (isHybridLabCollection) pincodeFilterInput.trim() else null,
                  schedulePeriod = if (isHybridLabCollection && selectedBookingMode == "SCHEDULED") selectedSchedulePeriod else null,
                  scheduledDate = if (isHybridLabCollection && selectedBookingMode == "SCHEDULED") scheduledDateInput else null,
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
                      "आपकी बुकिंग हो गई है। कुल भुगतान ${BackendMarketplaceRepository.formatPaiseToInr(res.data.grossTotalAmountPaise, true)} है। भुगतान करने के बाद नीचे संदर्भ नंबर दर्ज करें।"
                    else
                      "Your booking is ready. The total amount is ${BackendMarketplaceRepository.formatPaiseToInr(res.data.grossTotalAmountPaise, true)}. After paying, enter the payment reference below."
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
                explanationEn = "To confirm your booking with ${partner.displayName}, AYUVDWAR must share your booking details, service address, and optional clinical notes with this verified healthcare partner.",
                explanationHi = "${partner.displayName} के साथ आपकी बुकिंग की पुष्टि करने के लिए, आयुव्द्वार को आपका बुकिंग विवरण, सेवा पता और क्लिनिकल नोट्स इस सत्यापित स्वास्थ्य पार्टनर के साथ साझा करने की अनुमति चाहिए।",
                dataSharedSummaryEn = "Data shared: Patient name/contact, selected service (${svc.serviceNameEn}), address, and optional clinical notes. You can withdraw this consent anytime.",
                dataSharedSummaryHi = "साझा डेटा: मरीज का नाम/संपर्क, चयनित सेवा (${svc.serviceNameHi.ifBlank { svc.serviceNameEn }}), सेवा का पता और ऐच्छिक क्लिनिकल नोट्स। आप इस सहमति को कभी भी वापस ले सकते हैं।",
                onGrantConsent = {
                  val slotId = if (isHybridLabCollection) null else selectedSlotIdForBooking
                  if (!isHybridLabCollection && slotId == null) {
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
                  val slotId = if (isHybridLabCollection) null else selectedSlotIdForBooking
                  if (!isHybridLabCollection && slotId == null) return@Button
                  if (isHybridLabCollection && selectedBookingMode == "INSTANT" && liveCollection?.canInstant != true) {
                    actionFeedbackBanner = false to (if (isHindi) "अभी स्टाफ उपलब्ध नहीं है। बाद का समय चुनें।" else "No collector is online now. Choose a later period.")
                    return@Button
                  }
                  if (isHybridLabCollection && selectedBookingMode == "SCHEDULED") {
                    val validFutureDate = runCatching {
                      java.time.LocalDate.parse(scheduledDateInput).isAfter(java.time.LocalDate.now(java.time.ZoneId.of("Asia/Kolkata")))
                    }.getOrDefault(false)
                    if (!validFutureDate) {
                      actionFeedbackBanner = false to (if (isHindi) "आज के बाद की सही तारीख चुनें।" else "Choose a valid future date.")
                      return@Button
                    }
                  }
                  if (requiresAddress && bookingAddressInput.trim().length < 5) {
                    actionFeedbackBanner = false to (if (isHindi) "घर पर सेवा के लिए पूरा पता लिखें।" else "Enter the complete service address for a home visit or delivery.")
                    return@Button
                  }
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
                enabled = !isSubmittingAction && (if (isHybridLabCollection) { if (selectedBookingMode == "INSTANT") liveCollection?.canInstant == true else liveCollection?.canSchedule == true } else selectedSlotIdForBooking != null),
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
          "आपकी बुकिंग, भुगतान और सेवा की पुष्टि"
        else
          "Your Bookings, Payments & Service Confirmation",
        fontWeight = FontWeight.Bold,
        fontSize = 14.sp,
        color = TextDark
      )

      when (val bState = bookingsState) {
        is RemoteResourceState.Loading -> {
          Text(
            text = if (isHindi) "बुकिंग इतिहास लोड हो रहा है..." else "Loading your bookings...",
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
              val bookingBringIntoViewRequester = remember(booking.id) { BringIntoViewRequester() }
              LaunchedEffect(focusBookingId, booking.id) {
                if (focusBookingId == booking.id) bookingBringIntoViewRequester.bringIntoView()
              }
              Card(
                shape = RoundedCornerShape(10.dp),
                colors = CardDefaults.cardColors(containerColor = if (focusBookingId == booking.id) TealLight else SurfaceBackground),
                modifier = Modifier.fillMaxWidth().bringIntoViewRequester(bookingBringIntoViewRequester).testTag("marketplace_booking_card_${booking.id}")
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
                      text = patientBookingStatusLabel(booking.bookingStatus, isHindi),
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
                      "भुगतान: ${patientPaymentStatusLabel(booking.paymentStatus, true)} • रिफंड: ${if (booking.refundStatus == "REFUNDED") "पूरा" else if (booking.refundStatus == "REFUND_PENDING") "जारी" else if (booking.refundStatus == "NONE" || booking.refundStatus.isBlank()) "नहीं है" else "जाँच में"}"
                    else
                      "Payment: ${patientPaymentStatusLabel(booking.paymentStatus, false)} • Refund: ${if (booking.refundStatus == "REFUNDED") "Completed" else if (booking.refundStatus == "REFUND_PENDING") "In progress" else if (booking.refundStatus == "NONE" || booking.refundStatus.isBlank()) "None" else "Under review"}",
                    fontSize = 11.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = if (booking.paymentStatus == "PAID_VERIFIED" || booking.paymentStatus == "CAPTURED_VERIFIED") SuccessGreen else WarningAmber,
                    modifier = Modifier.testTag("marketplace_booking_payment_status_${booking.id}")
                  )

                  // Payment is collected in a focused dialog so the app and website follow the same steps.
                  val isLabWalkIn = booking.partnerCategorySnapshot == "LABORATORY" &&
                    booking.deliveryMode == "CLINIC_OR_FACILITY"
                  if (
                    !isLabWalkIn &&
                    (booking.paymentStatus == "UNPAID" ||
                    booking.paymentStatus == "PAYMENT_REJECTED")
                  ) {
                    OutlinedButton(
                      onClick = {
                        selectedPaymentBookingId = booking.id
                        selectedPaymentAmountPaise = booking.grossTotalAmountPaise
                      },
                      modifier = Modifier.fillMaxWidth().testTag("marketplace_open_payment_dialog_${booking.id}")
                    ) {
                      Text(if (isHindi) "भुगतान करें" else "Make payment")
                    }
                   } else if (booking.paymentStatus == "PAYMENT_PENDING_VERIFICATION") {
                     Text(
                       text = if (isHindi)
                         "आपका भुगतान संदर्भ (${booking.latestPayment?.utrOrBankReference ?: "--"}) जाँच में है। पुष्टि होने पर आपको सूचना मिलेगी।"
                       else
                         "Your payment reference (${booking.latestPayment?.utrOrBankReference ?: "--"}) is being checked. You will be notified when it is verified.",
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
                             "सेवा पूरी होने की पुष्टि का कोड: ${booking.completionOtpForPatient}"
                           else
                             "Service confirmation code: ${booking.completionOtpForPatient}",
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
                            bookingId = booking.id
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
                  if (booking.deliveryMode == "SAMPLE_PICKUP") {
                    PatientLabCollectorTrackingCard(
                      bookingId = booking.id,
                      isHindi = isHindi,
                      backendClient = backendClient,
                      onSessionExpired = onSessionExpiredOrRevoked
                    )
                  }
                }
              }
            }
          }
        }
        else -> Unit
      }
    }
            if (selectedPaymentBookingId != null) {
              val paymentBookingId = selectedPaymentBookingId!!
              val currentPaymentReference = utrInputByBookingId[paymentBookingId] ?: ""
              AlertDialog(
                onDismissRequest = { if (!isSubmittingAction) selectedPaymentBookingId = null },
                title = { Text(if (isHindi) "भुगतान पूरा करें" else "Complete payment") },
                text = {
                  Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(
                      if (isHindi)
                        "देय राशि: ${BackendMarketplaceRepository.formatPaiseToInr(selectedPaymentAmountPaise)}"
                      else
                        "Amount due: ${BackendMarketplaceRepository.formatPaiseToInr(selectedPaymentAmountPaise)}"
                    )
                    Row(verticalAlignment = Alignment.CenterVertically) {
                      Text("UPI ID: $AYUVDWAR_COLLECTION_UPI_VPA", modifier = Modifier.weight(1f))
                      TextButton(
                        onClick = {
                          val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                          clipboard.setPrimaryClip(ClipData.newPlainText("AYUVDWAR UPI ID", AYUVDWAR_COLLECTION_UPI_VPA))
                          actionFeedbackBanner = true to if (isHindi) "UPI ID कॉपी हो गई है।" else "UPI ID copied."
                        }
                      ) { Text(if (isHindi) "कॉपी करें" else "Copy") }
                    }
                    Button(
                      onClick = {
                        val amount = "%.2f".format(java.util.Locale.US, selectedPaymentAmountPaise / 100.0)
                        val upiUri = Uri.Builder()
                          .scheme("upi")
                          .authority("pay")
                          .appendQueryParameter("pa", AYUVDWAR_COLLECTION_UPI_VPA)
                          .appendQueryParameter("pn", "AYUVDWAR")
                          .appendQueryParameter("am", amount)
                          .appendQueryParameter("cu", "INR")
                          .appendQueryParameter("tn", "AYUVDWAR Healthcare Payment")
                          .build()
                        try {
                          context.startActivity(Intent(Intent.ACTION_VIEW, upiUri))
                        } catch (_: ActivityNotFoundException) {
                          actionFeedbackBanner = false to if (isHindi)
                            "इस फोन में UPI ऐप नहीं मिला। UPI ID कॉपी करके भुगतान करें।"
                          else
                            "No UPI app was found. Copy the UPI ID and pay from your UPI app."
                        }
                      },
                      modifier = Modifier.fillMaxWidth()
                    ) { Text(if (isHindi) "UPI ऐप खोलें" else "Open UPI app") }
                    OutlinedTextField(
                      value = currentPaymentReference,
                      onValueChange = { value -> utrInputByBookingId = utrInputByBookingId + (paymentBookingId to value) },
                      label = { Text(if (isHindi) "भुगतान संदर्भ नंबर" else "Payment reference number") },
                      placeholder = { Text(if (isHindi) "उदाहरण: 123456789012" else "Example: 123456789012") },
                      singleLine = true,
                      modifier = Modifier.fillMaxWidth().testTag("marketplace_payment_reference_dialog_input")
                    )
                    Text(
                      if (isHindi)
                        "संदर्भ नंबर जमा करने के बाद भुगतान बैंक में जाँचा जाएगा। पुष्टि होने तक बुकिंग आगे नहीं बढ़ेगी।"
                      else
                        "After submission, the payment will be checked against the bank credit. Your booking will not proceed until verified.",
                      fontSize = 12.sp
                    )
                  }
                },
                confirmButton = {
                  TextButton(
                    enabled = !isSubmittingAction && currentPaymentReference.isNotBlank(),
                    onClick = {
                      isSubmittingAction = true
                      coroutineScope.launch {
                        val payRes = resolvedRepository.submitManualUtrPayment(
                          bookingId = paymentBookingId,
                          amountPaise = selectedPaymentAmountPaise,
                          utrOrBankReference = currentPaymentReference
                        )
                        isSubmittingAction = false
                        when (payRes) {
                          is BackendApiResult.Success -> {
                            actionFeedbackBanner = true to if (isHindi)
                              "आपका भुगतान संदर्भ जमा हो गया है। बैंक से पुष्टि होने के बाद बुकिंग आगे बढ़ेगी।"
                            else
                              "Your payment reference has been submitted. The booking will proceed after bank verification."
                            selectedPaymentBookingId = null
                            loadCatalogAndBookings(categoryOverride = selectedCategoryCode)
                          }
                          is BackendApiResult.ValidationError -> actionFeedbackBanner = false to (if (isHindi) payRes.messageHi else payRes.messageEn)
                          is BackendApiResult.ApiError -> actionFeedbackBanner = false to (if (isHindi) payRes.messageHi else payRes.messageEn)
                          is BackendApiResult.Unauthorized -> {
                            selectedPaymentBookingId = null
                            resolvedRepository.clearMarketplaceState()
                            onSessionExpiredOrRevoked()
                          }
                          else -> actionFeedbackBanner = false to if (isHindi) "भुगतान संदर्भ जमा नहीं हो सका। फिर प्रयास करें।" else "Could not submit the payment reference. Please try again."
                        }
                      }
                    }
                  ) { Text(if (isSubmittingAction) (if (isHindi) "जमा हो रहा है…" else "Submitting…") else (if (isHindi) "संदर्भ जमा करें" else "Submit reference")) }
                },
                dismissButton = {
                  TextButton(enabled = !isSubmittingAction, onClick = { selectedPaymentBookingId = null }) {
                    Text(if (isHindi) "बंद करें" else "Close")
                  }
                }
              )
            }

  }
}
