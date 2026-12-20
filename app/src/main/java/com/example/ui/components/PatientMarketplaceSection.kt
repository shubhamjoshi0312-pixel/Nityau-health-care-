package com.example.ui.components

import com.example.R
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.Image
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
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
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
private fun marketplaceBookingStatusLabel(value: String, isHindi: Boolean): String = when (value) {
  "PENDING_PAYMENT" -> if (isHindi) "भुगतान बाकी" else "Payment pending"
  "PAYMENT_SUBMITTED_AWAITING_VERIFICATION" -> if (isHindi) "भुगतान सत्यापन बाकी" else "Payment awaiting verification"
  "CONFIRMED" -> if (isHindi) "नई बुकिंग" else "New booking"
  "PARTNER_ACCEPTED" -> if (isHindi) "पार्टनर ने स्वीकार किया" else "Accepted by provider"
  "PARTNER_REJECTED" -> if (isHindi) "पार्टनर ने अस्वीकार की" else "Declined by provider"
  "IN_PROGRESS" -> if (isHindi) "सेवा जारी" else "In progress"
  "SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION" -> if (isHindi) "आपकी पुष्टि बाकी" else "Awaiting your confirmation"
  "UNRESPONSIVE_ESCALATED_ADMIN_REVIEW" -> if (isHindi) "एडमिन समीक्षा में" else "Under administrator review"
  "COMPLETED" -> if (isHindi) "पूर्ण" else "Completed"
  "CANCELLED_BY_PATIENT" -> if (isHindi) "आपने रद्द की" else "Cancelled by you"
  "CANCELLED_BY_PARTNER" -> if (isHindi) "पार्टनर ने रद्द की" else "Cancelled by provider"
  "CANCELLED_BY_ADMIN" -> if (isHindi) "एडमिन ने रद्द की" else "Cancelled by administrator"
  "EXPIRED_UNPAID" -> if (isHindi) "भुगतान न होने से समाप्त" else "Expired — payment not received"
  "DISPUTED" -> if (isHindi) "विवाद समीक्षा में" else "Under dispute review"
  else -> if (isHindi) "स्थिति अपडेट आवश्यक" else "Status update required"
}

private fun marketplacePaymentStatusLabel(value: String, isHindi: Boolean): String = when (value) {
  "UNPAID" -> if (isHindi) "भुगतान बाकी" else "Unpaid"
  "PAYMENT_PENDING_VERIFICATION" -> if (isHindi) "भुगतान सत्यापन बाकी" else "Payment verification pending"
  "PAID_VERIFIED" -> if (isHindi) "भुगतान सत्यापित" else "Payment verified"
  "PAYMENT_FAILED" -> if (isHindi) "भुगतान विफल" else "Payment failed"
  "REFUND_PENDING" -> if (isHindi) "रिफंड लंबित" else "Refund pending"
  "PARTIALLY_REFUNDED" -> if (isHindi) "आंशिक रिफंड" else "Partially refunded"
  "FULLY_REFUNDED" -> if (isHindi) "पूरा रिफंड" else "Fully refunded"
  else -> if (isHindi) "भुगतान स्थिति अपडेट आवश्यक" else "Payment status update required"
}

private fun marketplaceRefundStatusLabel(value: String, isHindi: Boolean): String = when (value) {
  "NONE" -> if (isHindi) "रिफंड नहीं" else "No refund"
  "REFUND_REQUESTED" -> if (isHindi) "रिफंड अनुरोध भेजा गया" else "Refund requested"
  "REFUND_APPROVED" -> if (isHindi) "रिफंड स्वीकृत" else "Refund approved"
  "REFUND_PROCESSING" -> if (isHindi) "रिफंड प्रक्रिया में" else "Refund processing"
  "REFUND_GATEWAY_RECONCILIATION_REQUIRED" -> if (isHindi) "रिफंड जाँच लंबित" else "Refund reconciliation required"
  "REFUND_COMPLETED" -> if (isHindi) "रिफंड पूरा" else "Refund completed"
  "REFUND_REJECTED" -> if (isHindi) "रिफंड अस्वीकार" else "Refund rejected"
  "REFUND_FAILED" -> if (isHindi) "रिफंड विफल" else "Refund failed"
  else -> if (isHindi) "रिफंड स्थिति अपडेट आवश्यक" else "Refund status update required"
}

private fun paymentVerificationLabel(value: String, isHindi: Boolean): String = when (value) {
  "PENDING" -> if (isHindi) "सत्यापन लंबित" else "Verification pending"
  "VERIFIED" -> if (isHindi) "सत्यापित" else "Verified"
  "REJECTED" -> if (isHindi) "अस्वीकृत" else "Rejected"
  else -> if (isHindi) "स्थिति अपडेट आवश्यक" else "Status update required"
}

private fun marketplaceDeliveryModeLabel(value: String, isHindi: Boolean): String = when (value) {
  "HOME_VISIT", "HOME_COLLECTION" -> if (isHindi) "घर पर सेवा / सैंपल कलेक्शन" else "Home visit / sample collection"
  "CLINIC_OR_FACILITY", "CENTER_VISIT", "LAB_WALK_IN" -> if (isHindi) "केंद्र पर सेवा" else "At the centre"
  "TELECONSULTATION" -> if (isHindi) "वीडियो परामर्श" else "Video consultation"
  "SAMPLE_PICKUP" -> if (isHindi) "सैंपल कलेक्शन" else "Sample collection"
  "MEDICINE_DELIVERY" -> if (isHindi) "दवा डिलीवरी" else "Medicine delivery"
  else -> if (isHindi) "सेवा का तरीका" else "Service mode"
}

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
  var selectedLabFulfillmentMode by remember { mutableStateOf("HOME_SAMPLE_COLLECTION") }
  var bookingAddressInput by remember { mutableStateOf("") }
  var bookingClinicalNotesInput by remember { mutableStateOf("") }

  var utrInputByBookingId by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
  var paymentDialogBooking by remember { mutableStateOf<RemoteMarketplaceBookingDto?>(null) }
  var paymentDialogUtr by remember { mutableStateOf("") }
  var actionFeedbackBanner by remember { mutableStateOf<Pair<Boolean, String>?>(null) }
  var isSubmittingAction by remember { mutableStateOf(false) }

  // Central Diagnostic Lab Master Test Library (20 categories) state
  var labMasterLibrary by remember { mutableStateOf<RemoteLabMasterLibraryDto?>(null) }
  var selectedLabMasterCategory by remember { mutableStateOf<String?>(null) }
  var isLoadingLabMaster by remember { mutableStateOf(false) }
  var showLabMasterLibraryExpanded by remember { mutableStateOf(true) }

  fun loadLabMasterLibraryIfNeeded(catCode: String?) {
    val isDiagnosticCategory =
      catCode == MarketplacePartnerCategory.LABORATORY.apiCode ||
        catCode == MarketplacePartnerCategory.PHLEBOTOMIST.apiCode
    if (!isServerSessionActive || !isDiagnosticCategory) return
    coroutineScope.launch {
      isLoadingLabMaster = true
      val res = resolvedRepository.listLabMasterTests(
        category = selectedLabMasterCategory,
        searchQuery = searchQueryInput.trim().takeIf { it.isNotEmpty() }
      )
      isLoadingLabMaster = false
      if (res is BackendApiResult.Success) {
        labMasterLibrary = res.data
      }
    }
  }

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
      loadLabMasterLibraryIfNeeded(effectiveCategory)
    } else {
      resolvedRepository.clearMarketplaceState()
      labMasterLibrary = null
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
              if (isServerSessionActive) {
                loadCatalogAndBookings(categoryOverride = cat.apiCode)
                loadLabMasterLibraryIfNeeded(cat.apiCode)
              }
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
            onClick = {
              loadCatalogAndBookings(categoryOverride = selectedCategoryCode)
              loadLabMasterLibraryIfNeeded(selectedCategoryCode)
            },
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

      // Central Diagnostic Lab Master Test Library (20 Categories) for LABORATORY / PHLEBOTOMIST browsing
      val isDiagnosticMode =
        selectedCategoryCode == MarketplacePartnerCategory.LABORATORY.apiCode ||
          selectedCategoryCode == MarketplacePartnerCategory.PHLEBOTOMIST.apiCode
      if (isServerSessionActive && isDiagnosticMode && (isLoadingLabMaster || labMasterLibrary != null)) {
        Surface(
          shape = RoundedCornerShape(12.dp),
          color = TealLight.copy(alpha = 0.55f),
          border = BorderStroke(1.dp, TealPrimary.copy(alpha = 0.25f)),
          modifier = Modifier.fillMaxWidth().testTag("marketplace_lab_master_library_card")
        ) {
          Column(
            modifier = Modifier.padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
          ) {
            Row(
              modifier = Modifier.fillMaxWidth(),
              horizontalArrangement = Arrangement.SpaceBetween,
              verticalAlignment = Alignment.CenterVertically
            ) {
              Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                Icon(Icons.Filled.Biotech, contentDescription = null, tint = TealPrimary, modifier = Modifier.size(18.dp))
                Spacer(modifier = Modifier.width(6.dp))
                Column {
                  Text(
                    text = if (isHindi)
                      "मानक डायग्नोस्टिक टेस्ट लाइब्रेरी (${labMasterLibrary?.totalCount ?: 0} टेस्ट)"
                    else
                      "Standard Diagnostic Test Library (${labMasterLibrary?.totalCount ?: 0} Tests)",
                    fontWeight = FontWeight.Bold,
                    fontSize = 12.sp,
                    color = TealDark
                  )
                  Text(
                    text = if (isHindi)
                      "किसी भी मानक जांच पर टैप करें और सत्यापित लैब खोजें"
                    else
                      "Tap any standard test to filter verified labs offering it",
                    fontSize = 11.sp,
                    color = TextMuted
                  )
                }
              }
              TextButton(
                onClick = { showLabMasterLibraryExpanded = !showLabMasterLibraryExpanded },
                modifier = Modifier.heightIn(min = 48.dp)
              ) {
                Text(
                  text = if (showLabMasterLibraryExpanded) {
                    if (isHindi) "छुपाएं" else "Hide"
                  } else {
                    if (isHindi) "देखें" else "Show"
                  },
                  fontSize = 11.sp,
                  fontWeight = FontWeight.Bold,
                  color = TealPrimary
                )
              }
            }

            if (showLabMasterLibraryExpanded) {
              if (isLoadingLabMaster && labMasterLibrary == null) {
                LinearProgressIndicator(modifier = Modifier.fillMaxWidth(), color = TealPrimary)
              } else {
                val lib = labMasterLibrary
                if (lib != null && lib.categories.isNotEmpty()) {
                  Row(
                    modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                  ) {
                    FilterChip(
                      selected = selectedLabMasterCategory == null,
                      onClick = {
                        selectedLabMasterCategory = null
                        loadLabMasterLibraryIfNeeded(selectedCategoryCode)
                      },
                      label = { Text(if (isHindi) "सभी 20 श्रेणियां" else "All 20 Categories", fontSize = 11.sp) }
                    )
                    lib.categories.forEach { c ->
                      FilterChip(
                        selected = selectedLabMasterCategory == c.code,
                        onClick = {
                          selectedLabMasterCategory = c.code
                          loadLabMasterLibraryIfNeeded(selectedCategoryCode)
                        },
                        label = { Text(if (isHindi) c.nameHi else c.nameEn, fontSize = 11.sp) }
                      )
                    }
                  }
                }
                val visibleTests = lib?.items.orEmpty().take(8)
                if (visibleTests.isEmpty()) {
                  Text(
                    text = if (isHindi) "इस श्रेणी में कोई मानक जांच नहीं मिली।" else "No matching standard tests found.",
                    fontSize = 11.sp,
                    color = TextMuted
                  )
                } else {
                  Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    visibleTests.forEach { masterTest ->
                      Surface(
                        onClick = {
                          searchQueryInput = masterTest.testCode
                          loadCatalogAndBookings(categoryOverride = selectedCategoryCode)
                        },
                        shape = RoundedCornerShape(8.dp),
                        color = CardWhite,
                        border = BorderStroke(1.dp, BorderMuted),
                        modifier = Modifier
                          .fillMaxWidth()
                          .heightIn(min = 48.dp)
                          .testTag("lab_master_test_${masterTest.testCode}")
                      ) {
                        Row(
                          modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                          verticalAlignment = Alignment.CenterVertically,
                          horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                          Column(modifier = Modifier.weight(1f).padding(end = 8.dp)) {
                            Text(
                              text = if (isHindi) masterTest.hindiName else masterTest.englishName,
                              fontWeight = FontWeight.SemiBold,
                              fontSize = 12.sp,
                              color = TextDark
                            )
                            Text(
                              text = "${masterTest.testCode} • ${masterTest.category}",
                              fontSize = 10.sp,
                              color = TextMuted
                            )
                            Text(
                              text = if (masterTest.clinicalReviewStatus == "VERIFIED") {
                                listOfNotNull(masterTest.patientPreparation, masterTest.patientPrecautions).joinToString(" • ")
                              } else {
                                masterTest.patientInstructionNotice
                              },
                              fontSize = 10.sp,
                              color = TextMuted
                            )
                          }
                          StatusPill(
                            text = if (masterTest.availableLabCount > 0) {
                              if (isHindi) "${masterTest.availableLabCount} लैब" else "${masterTest.availableLabCount} Labs"
                            } else {
                              if (isHindi) "लैब खोजें" else "Find Labs"
                            },
                            bg = if (masterTest.availableLabCount > 0) SuccessLight else TealLight,
                            textColor = if (masterTest.availableLabCount > 0) SuccessGreen else TealDark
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
                    text = if (partner.partnerCategory == MarketplacePartnerCategory.LABORATORY.apiCode)
                      if (isHindi) "मूल शुल्क: ${BackendMarketplaceRepository.formatPaiseToInr(svc.basePricePaise, true)} • घर से सैंपल लेने पर अतिरिक्त शुल्क लागू"
                      else "Base price: ${BackendMarketplaceRepository.formatPaiseToInr(svc.basePricePaise, true)} • Home collection fee applies only if selected"
                    else if (isHindi)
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
                        selectedLabFulfillmentMode = if (svc.homeCollectionAvailable) "HOME_SAMPLE_COLLECTION" else "CENTER_VISIT"
                      },
                      colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
                      shape = RoundedCornerShape(8.dp),
                      modifier = Modifier.fillMaxWidth().testTag("marketplace_select_service_btn_${svc.id}")
                    ) {
                      Text(
                        text = if (isHindi)
                          "स्लॉट चुनें और बुक करें (${BackendMarketplaceRepository.formatPaiseToInr(if (partner.partnerCategory == MarketplacePartnerCategory.LABORATORY.apiCode) svc.basePricePaise else svc.totalIndicativePricePaise)})"
                        else
                          "Select Slot & Book (${BackendMarketplaceRepository.formatPaiseToInr(if (partner.partnerCategory == MarketplacePartnerCategory.LABORATORY.apiCode) svc.basePricePaise else svc.totalIndicativePricePaise)})",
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
            val isLabBooking = partner.partnerCategory == MarketplacePartnerCategory.LABORATORY.apiCode
            val isHomeSampleCollection = isLabBooking && selectedLabFulfillmentMode == "HOME_SAMPLE_COLLECTION"
            val quotedHomeFee = if (!isLabBooking || isHomeSampleCollection) svc.homeVisitFeePaise else 0L

            Text(
              text = if (isHindi)
                "बुकिंग विवरण और मूल्य विभाजन (Booking Breakdown)"
              else
                "Booking Summary & Transparent Price Breakdown",
              fontWeight = FontWeight.Bold,
              fontSize = 14.sp,
              color = TealDark
            )
            if (isLabBooking) {
              Text(
                text = if (isHindi) "जाँच कहाँ करवानी है?" else "Where would you like the test?",
                fontWeight = FontWeight.SemiBold,
                fontSize = 12.sp,
                color = TextDark
              )
              if (svc.homeCollectionAvailable) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                  RadioButton(
                    selected = isHomeSampleCollection,
                    onClick = { selectedLabFulfillmentMode = "HOME_SAMPLE_COLLECTION" }
                  )
                  Text(if (isHindi) "घर से सैंपल कलेक्शन" else "Home sample collection", fontSize = 12.sp)
                }
              }
              if (svc.centerVisitAvailable) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                  RadioButton(
                    selected = selectedLabFulfillmentMode == "CENTER_VISIT",
                    onClick = { selectedLabFulfillmentMode = "CENTER_VISIT" }
                  )
                  Text(if (isHindi) "लैब सेंटर पर जाँच" else "Visit laboratory center", fontSize = 12.sp)
                }
              }
              if (selectedLabFulfillmentMode == "CENTER_VISIT" && !partner.clinicAddress.isNullOrBlank()) {
                Text(
                  text = if (isHindi) "लैब का पता: ${partner.clinicAddress}" else "Laboratory address: ${partner.clinicAddress}",
                  fontSize = 11.sp,
                  color = TextDark
                )
              }
            }
            Text(
              text = "${if (isHindi) svc.serviceNameHi else svc.serviceNameEn} • ${partner.displayName} (VERIFIED_APPROVED)",
              fontSize = 12.sp,
              fontWeight = FontWeight.SemiBold,
              color = TextDark
            )
            Text(
              text = if (isHindi)
                "सेवा शुल्क: ${BackendMarketplaceRepository.formatPaiseToInr(svc.basePricePaise, true)} + लागू होम कलेक्शन शुल्क: ${BackendMarketplaceRepository.formatPaiseToInr(quotedHomeFee, true)} = कुल: ${BackendMarketplaceRepository.formatPaiseToInr(svc.basePricePaise + quotedHomeFee, true)}"
              else
                "Base Service: ${BackendMarketplaceRepository.formatPaiseToInr(svc.basePricePaise, true)} + Applicable Home Collection Fee: ${BackendMarketplaceRepository.formatPaiseToInr(quotedHomeFee, true)} = Total: ${BackendMarketplaceRepository.formatPaiseToInr(svc.basePricePaise + quotedHomeFee, true)}",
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

            if (!isLabBooking || isHomeSampleCollection) {
              OutlinedTextField(
                value = bookingAddressInput,
                onValueChange = { bookingAddressInput = it },
                label = {
                  Text(
                    if (isHindi) "मरीज का पूरा पता ${if (isHomeSampleCollection) "*" else "(यदि लागू हो)"}" else "Patient service address ${if (isHomeSampleCollection) "*" else "(if applicable)"}",
                    fontSize = 12.sp
                  )
                },
                singleLine = true,
                modifier = Modifier.fillMaxWidth().testTag("marketplace_booking_address_input")
              )
            }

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
              if (isHomeSampleCollection && bookingAddressInput.trim().length < 5) {
                actionFeedbackBanner = false to (if (isHindi) "घर से सैंपल कलेक्शन के लिए पूरा पता आवश्यक है।" else "A complete address is required for home sample collection.")
                return
              }
              isSubmittingAction = true
              val res = resolvedRepository.createBooking(
                CreateMarketplaceBookingInput(
                  partnerProfileId = partner.id,
                  serviceCatalogId = svc.id,
                  availabilitySlotId = slotId,
                  fulfillmentMode = if (isLabBooking) selectedLabFulfillmentMode else null,
                  patientAddress = bookingAddressInput.trim().takeIf { it.isNotEmpty() && (!isLabBooking || isHomeSampleCollection) },
                  clinicalNotes = bookingClinicalNotesInput.trim().takeIf { it.isNotEmpty() }
                )
              )
              isSubmittingAction = false
              when (res) {
                is BackendApiResult.Success -> {
                  selectedCatalogItemForBooking = null
                  bookingAddressInput = ""
                  bookingClinicalNotesInput = ""
                  paymentDialogBooking = res.data
                  paymentDialogUtr = ""
                  actionFeedbackBanner = true to (
                    if (isHindi)
                      "बुकिंग #${res.data.id.take(8)} बन गई है। अब भुगतान विंडो में भुगतान और UTR जमा करें।"
                    else
                      "Booking #${res.data.id.take(8)} created. Complete payment and submit the UTR in the payment window."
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

      paymentDialogBooking?.let { paymentBooking ->
        AlertDialog(
          onDismissRequest = { if (!isSubmittingAction) paymentDialogBooking = null },
          title = { Text(if (isHindi) "बुकिंग का भुगतान" else "Booking payment", fontWeight = FontWeight.Bold) },
          text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
              Text(
                text = "Booking #${paymentBooking.id.take(8)}",
                fontWeight = FontWeight.SemiBold
              )
              Text(
                text = if (isHindi) "कुल देय राशि: ${BackendMarketplaceRepository.formatPaiseToInr(paymentBooking.grossTotalAmountPaise, true)}"
                  else "Total payable: ${BackendMarketplaceRepository.formatPaiseToInr(paymentBooking.grossTotalAmountPaise, true)}",
                fontWeight = FontWeight.Bold,
                color = TealDark
              )
              Text(
                text = if (isHindi) "PhonePe से भुगतान करें" else "Pay using PhonePe",
                fontWeight = FontWeight.Bold
              )
              Image(
                painter = painterResource(id = R.drawable.ayuvdwar_payment_qr),
                contentDescription = "AYUVDWAR PhonePe payment QR",
                contentScale = ContentScale.Fit,
                modifier = Modifier.fillMaxWidth().heightIn(max = 220.dp)
              )
              Text(
                text = "UPI ID: 9314410801-2@ybl",
                fontWeight = FontWeight.Bold
              )
              Button(
                onClick = {
                  val amount = "%.2f".format(java.util.Locale.US, paymentBooking.grossTotalAmountPaise / 100.0)
                  val note = Uri.encode("AYUVDWAR Booking ${paymentBooking.id}")
                  val upiUri = Uri.parse("upi://pay?pa=9314410801-2@ybl&pn=AYUVDWAR&am=$amount&cu=INR&tn=$note")
                  runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, upiUri)) }
                    .onFailure {
                      actionFeedbackBanner = false to (if (isHindi) "कोई UPI ऐप उपलब्ध नहीं है। QR स्कैन करके भुगतान करें।" else "No UPI app found. Scan the QR to pay.")
                    }
                },
                modifier = Modifier.fillMaxWidth()
              ) {
                Text(if (isHindi) "UPI ऐप से भुगतान करें" else "Pay with UPI app")
              }
              Text(
                text = if (isHindi)
                  "भुगतान के बाद UTR / Transaction ID दर्ज करें। भुगतान एडमिन सत्यापन के बाद ही Verified होगा।"
                else
                  "After payment, enter the UTR / Transaction ID. Payment is verified only after administrator review.",
                fontSize = 11.sp,
                color = WarningAmber
              )
              OutlinedTextField(
                value = paymentDialogUtr,
                onValueChange = { value ->
                  paymentDialogUtr = value.take(64)
                  utrInputByBookingId = utrInputByBookingId + (paymentBooking.id to value.take(64))
                },
                label = { Text(if (isHindi) "UTR / बैंक ट्रांजैक्शन ID" else "UTR / Bank transaction ID") },
                singleLine = true,
                enabled = true,
                modifier = Modifier.fillMaxWidth().testTag("marketplace_payment_dialog_utr")
              )
            }
          },
          confirmButton = {
            Button(
              onClick = {
                isSubmittingAction = true
                coroutineScope.launch {
                  val payRes = resolvedRepository.submitManualUtrPayment(
                    bookingId = paymentBooking.id,
                    amountPaise = paymentBooking.grossTotalAmountPaise,
                    utrOrBankReference = paymentDialogUtr
                  )
                  isSubmittingAction = false
                  when (payRes) {
                    is BackendApiResult.Success -> {
                      paymentDialogBooking = null
                      paymentDialogUtr = ""
                      actionFeedbackBanner = true to (
                        if (isHindi)
                          "UTR जमा हुआ। भुगतान सत्यापन लंबित है।"
                        else
                          "UTR submitted. Payment verification is pending."
                      )
                      loadCatalogAndBookings(categoryOverride = selectedCategoryCode)
                    }
                    is BackendApiResult.ValidationError ->
                      actionFeedbackBanner = false to (if (isHindi) payRes.messageHi else payRes.messageEn)
                    is BackendApiResult.ApiError ->
                      actionFeedbackBanner = false to (if (isHindi) payRes.messageHi else payRes.messageEn)
                    is BackendApiResult.Unauthorized -> {
                      paymentDialogBooking = null
                      resolvedRepository.clearMarketplaceState()
                      onSessionExpiredOrRevoked()
                    }
                    is BackendApiResult.NetworkError ->
                      actionFeedbackBanner = false to (if (isHindi) payRes.messageHi else payRes.messageEn)
                    is BackendApiResult.OfflineMode ->
                      actionFeedbackBanner = false to (if (isHindi) payRes.messageHi else payRes.messageEn)
                  }
                }
              },
              enabled = !isSubmittingAction && paymentDialogUtr.trim().length in 6..64,
              modifier = Modifier.testTag("marketplace_payment_dialog_submit_utr")
            ) {
              Text(if (isHindi) "UTR जमा करें" else "Submit UTR")
            }
          },
          dismissButton = {
            TextButton(
              onClick = { paymentDialogBooking = null },
              enabled = !isSubmittingAction
            ) {
              Text(if (isHindi) "बाद में करें" else "Pay later")
            }
          },
          modifier = Modifier.testTag("marketplace_payment_dialog")
        )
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
                      text = marketplaceBookingStatusLabel(booking.bookingStatus, isHindi),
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
                      "भुगतान स्थिति: ${marketplacePaymentStatusLabel(booking.paymentStatus, true)} • रिफंड स्थिति: ${marketplaceRefundStatusLabel(booking.refundStatus, true)} • मोड: ${marketplaceDeliveryModeLabel(booking.deliveryMode, true)}"
                    else
                      "Payment Status: ${marketplacePaymentStatusLabel(booking.paymentStatus, false)} • Refund Status: ${marketplaceRefundStatusLabel(booking.refundStatus, false)} • Mode: ${marketplaceDeliveryModeLabel(booking.deliveryMode, false)}",
                    fontSize = 11.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = if (booking.paymentStatus == "PAID_VERIFIED") SuccessGreen else WarningAmber,
                    modifier = Modifier.testTag("marketplace_booking_payment_status_${booking.id}")
                  )

                  val safeTeleconsultUrl = booking.teleconsultJoinUrl?.takeIf { it.startsWith("https://") }
                  if (booking.deliveryMode == "TELECONSULTATION" && safeTeleconsultUrl != null) {
                    Card(
                      shape = RoundedCornerShape(8.dp),
                      colors = CardDefaults.cardColors(containerColor = SuccessLight),
                      modifier = Modifier.fillMaxWidth().testTag("marketplace_video_consult_card_${booking.id}")
                    ) {
                      Column(
                        modifier = Modifier.padding(10.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                      ) {
                        Text(
                          text = if (isHindi)
                            "वीडियो परामर्श सत्र तैयार है (सुरक्षित एन्क्रिप्टेड कक्ष)"
                          else
                            "Video Consultation Room Ready (Encrypted Session)",
                          fontWeight = FontWeight.Bold,
                          fontSize = 12.sp,
                          color = SuccessGreen
                        )
                        Button(
                          onClick = {
                            try {
                              val intent = Intent(Intent.ACTION_VIEW, Uri.parse(safeTeleconsultUrl))
                              context.startActivity(intent)
                            } catch (_: Exception) {
                              actionFeedbackBanner = false to (
                                if (isHindi) "वीडियो कॉल लिंक खोलने के लिए ब्राउज़र नहीं मिला।"
                                else "No browser app found to open the video consultation link."
                              )
                            }
                          },
                          colors = ButtonDefaults.buttonColors(containerColor = SuccessGreen),
                          modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 48.dp)
                            .testTag("marketplace_join_video_btn_${booking.id}")
                        ) {
                          Icon(Icons.Filled.VideoCall, contentDescription = "Join Video Consultation", modifier = Modifier.size(18.dp))
                          Spacer(modifier = Modifier.width(6.dp))
                          Text(
                            text = if (isHindi) "वीडियो कॉल से जुड़ें (Join Video Consultation)" else "Join Video Consultation",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold
                          )
                        }
                      }
                    }
                  }

                  // Payment is completed in a dedicated dialog, not inline in booking history.
                  if (booking.paymentStatus == "UNPAID" || booking.paymentStatus == "PAYMENT_REJECTED") {
                    OutlinedButton(
                      onClick = {
                        paymentDialogBooking = booking
                        paymentDialogUtr = utrInputByBookingId[booking.id] ?: ""
                      },
                      modifier = Modifier.fillMaxWidth().testTag("marketplace_open_payment_dialog_${booking.id}")
                    ) {
                      Icon(Icons.Filled.Payment, contentDescription = null)
                      Spacer(modifier = Modifier.width(6.dp))
                      Text(if (isHindi) "भुगतान विंडो खोलें" else "Open payment window")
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
                            confirmationNotes = "Confirmed directly by patient in AYUVDWAR Android app"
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
