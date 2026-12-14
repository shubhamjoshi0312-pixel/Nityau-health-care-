package com.example.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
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
import com.example.data.remote.*
import com.example.ui.theme.*
import kotlinx.coroutines.launch

private fun labTestSelectionStatusLabel(value: String, isHindi: Boolean): String = when (value) {
  "DRAFT" -> if (isHindi) "मसौदा अधूरा" else "Draft incomplete"
  "READY_FOR_REVIEW" -> if (isHindi) "मंजूरी के लिए भेजा गया" else "Submitted for approval"
  "APPROVED" -> if (isHindi) "स्वीकृत" else "Approved"
  "REJECTED" -> if (isHindi) "अस्वीकृत" else "Rejected"
  else -> if (isHindi) "स्थिति अपडेट आवश्यक" else "Status update required"
}

private fun partnerVerificationLabel(value: String, isHindi: Boolean): String = when (value) {
  "DRAFT" -> if (isHindi) "प्रोफ़ाइल अधूरी" else "Profile draft"
  "PENDING_ADMIN_REVIEW" -> if (isHindi) "एडमिन सत्यापन लंबित" else "Awaiting administrator review"
  "VERIFIED_APPROVED" -> if (isHindi) "सत्यापित और स्वीकृत" else "Verified and approved"
  "CHANGES_REQUESTED" -> if (isHindi) "सुधार आवश्यक" else "Changes requested"
  "REJECTED" -> if (isHindi) "अस्वीकृत" else "Rejected"
  "SUSPENDED" -> if (isHindi) "अस्थायी रूप से रोका गया" else "Suspended"
  else -> if (isHindi) "स्थिति अपडेट आवश्यक" else "Status update required"
}

private fun partnerServiceApprovalLabel(value: String?, isHindi: Boolean): String = when (value) {
  "APPROVED" -> if (isHindi) "स्वीकृत" else "Approved"
  "PENDING_APPROVAL" -> if (isHindi) "मंजूरी लंबित" else "Awaiting approval"
  "REJECTED" -> if (isHindi) "अस्वीकृत" else "Rejected"
  "SUSPENDED" -> if (isHindi) "अस्थायी रूप से रोका गया" else "Suspended"
  null -> if (isHindi) "अभी चयनित नहीं" else "Not selected"
  else -> if (isHindi) "स्थिति अपडेट आवश्यक" else "Status update required"
}

private fun partnerBookingStatusLabel(value: String, isHindi: Boolean): String = when (value) {
  "PENDING_PAYMENT" -> if (isHindi) "भुगतान बाकी" else "Payment pending"
  "PAYMENT_SUBMITTED_AWAITING_VERIFICATION" -> if (isHindi) "भुगतान सत्यापन बाकी" else "Payment awaiting verification"
  "CONFIRMED" -> if (isHindi) "नई बुकिंग" else "New booking"
  "PARTNER_ACCEPTED" -> if (isHindi) "स्वीकृत" else "Accepted"
  "PARTNER_REJECTED" -> if (isHindi) "अस्वीकृत" else "Declined"
  "IN_PROGRESS" -> if (isHindi) "सेवा जारी" else "In progress"
  "SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION" -> if (isHindi) "मरीज की पुष्टि बाकी" else "Awaiting patient confirmation"
  "UNRESPONSIVE_ESCALATED_ADMIN_REVIEW" -> if (isHindi) "एडमिन समीक्षा में" else "Under administrator review"
  "COMPLETED" -> if (isHindi) "पूर्ण" else "Completed"
  "CANCELLED_BY_PATIENT" -> if (isHindi) "मरीज ने रद्द की" else "Cancelled by patient"
  "CANCELLED_BY_PARTNER" -> if (isHindi) "आपने रद्द की" else "Cancelled by you"
  "CANCELLED_BY_ADMIN" -> if (isHindi) "एडमिन ने रद्द की" else "Cancelled by administrator"
  "EXPIRED_UNPAID" -> if (isHindi) "भुगतान न होने से समाप्त" else "Expired — payment not received"
  "DISPUTED" -> if (isHindi) "विवाद समीक्षा में" else "Under dispute review"
  else -> if (isHindi) "स्थिति अपडेट आवश्यक" else "Status update required"
}

private fun payoutVerificationLabel(value: String, isHindi: Boolean): String = when (value) {
  "PENDING_VERIFICATION" -> if (isHindi) "सत्यापन लंबित" else "Verification pending"
  "VERIFIED" -> if (isHindi) "सत्यापित" else "Verified"
  "REJECTED" -> if (isHindi) "अस्वीकृत" else "Rejected"
  else -> if (isHindi) "स्थिति अपडेट आवश्यक" else "Status update required"
}

private fun payoutMethodLabel(value: String, isHindi: Boolean): String = when (value) {
  "UPI_VPA" -> "UPI ID"
  "BANK_IMPS_NEFT" -> if (isHindi) "बैंक ट्रांसफर" else "Bank transfer"
  else -> if (isHindi) "भुगतान तरीका" else "Payout method"
}

private fun partnerDeliveryModeLabel(value: String, isHindi: Boolean): String = when (value) {
  "HOME_VISIT", "HOME_COLLECTION" -> if (isHindi) "घर पर सेवा / सैंपल कलेक्शन" else "Home visit / sample collection"
  "CLINIC_OR_FACILITY", "CENTER_VISIT", "LAB_WALK_IN" -> if (isHindi) "केंद्र पर सेवा" else "At the centre"
  "TELECONSULTATION" -> if (isHindi) "वीडियो परामर्श" else "Video consultation"
  "SAMPLE_PICKUP" -> if (isHindi) "सैंपल कलेक्शन" else "Sample collection"
  "MEDICINE_DELIVERY" -> if (isHindi) "दवा डिलीवरी" else "Medicine delivery"
  else -> if (isHindi) "सेवा का तरीका" else "Service mode"
}

/**
 * Partner Marketplace Console Section (Day 2 / Checkpoint 4.5-B1).
 *
 * Allows authenticated healthcare partners (Doctors, Labs, Nurses, GDA, Physiotherapists,
 * Phlebotomists, ICU/Critical Care Nurses, Pharmacies, Delivery Partners, and Hospitals) to:
 * 1. Register & inspect Partner Profile and Verification Status (`VERIFIED_APPROVED`).
 * 2. Register UPI VPA payout details only; the owner manually transfers earnings to the linked bank account.
 * 3. Manage Service Catalog & integer-paise service pricing (`basePricePaise`, `homeVisitFeePaise`).
 * 4. Publish Availability Slots (`slotStartTime`, `slotEndTime`, `maxConcurrentCapacity`).
 * 5. Manage assigned Marketplace Bookings (`ACCEPT`/`REJECT`, `START`, `COMPLETE`, and verify
 *    6-digit patient-shared Completion OTP). Never exposes patient completion OTP or unconsented
 *    patient medical records to the partner.
 * 6. Create Payout Requests and inspect Settlement & Recovery Ledgers.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PartnerMarketplaceConsoleSection(
  staffRole: String,
  isHindi: Boolean,
  backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance,
  marketplaceRepository: BackendMarketplaceRepository = remember(backendClient) {
    BackendMarketplaceRepository(backendClient)
  },
  onSessionExpired: () -> Unit = {}
) {
  val coroutineScope = rememberCoroutineScope()
  val context = LocalContext.current
  val labMasterCatalog = remember(context) {
    runCatching {
      context.assets.open("lab-test-master-catalog.json").bufferedReader().use { reader ->
        LabTestMasterCatalogParser.parse(reader.readText())
      }
    }.getOrDefault(emptyList())
  }
  val isLabPartner = staffRole.uppercase().let {
    it.contains("LAB") || it.contains("PHLEBOTOMIST")
  }
  var isLabCatalogExpanded by remember { mutableStateOf(false) }
  var selectedLabMasterTest by remember { mutableStateOf<LabTestMasterCatalogItem?>(null) }
  var labSelections by remember { mutableStateOf<List<RemoteLabTestSelectionDto>>(emptyList()) }
  var labMasterTests by remember { mutableStateOf<List<RemoteLabMasterTestDto>>(emptyList()) }
  var labTestPriceRupeesByCode by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
  var labTestHomeCollectByCode by remember { mutableStateOf<Map<String, Boolean>>(emptyMap()) }
  var labTestCenterVisitByCode by remember { mutableStateOf<Map<String, Boolean>>(emptyMap()) }
  var labTestHomeFeeRupeesByCode by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
  var isLoadingLabTests by remember { mutableStateOf(false) }
  var labSearchQuery by remember { mutableStateOf("") }
  var selectedLabCategory by remember { mutableStateOf("ALL") }
  var isLabCategoryExpanded by remember { mutableStateOf(false) }
  var selectedLabTab by remember(staffRole) { mutableStateOf("BOOKINGS") }
  var isLabMenuExpanded by remember { mutableStateOf(false) }
  var expandedLabGuideCodes by remember { mutableStateOf<Set<String>>(emptySet()) }
  val labCategories = remember(labMasterTests) {
    listOf("ALL") + labMasterTests.map { it.category }.distinct().sorted()
  }
  val filteredLabMasterTests = remember(labMasterTests, labSearchQuery, selectedLabCategory) {
    labMasterTests.filter { test ->
      val matchesCategory = selectedLabCategory == "ALL" || test.category == selectedLabCategory
      val query = labSearchQuery.trim().lowercase()
      val matchesSearch = query.isBlank() || listOf(test.testCode, test.englishName, test.hindiName, test.standardName, test.category)
        .any { it.lowercase().contains(query) }
      matchesCategory && matchesSearch
    }
  }
  val usesLabSelectionApi = staffRole.uppercase() == "LAB"
  val isServerSessionActive = backendClient.isBackendConfigured && backendClient.hasActiveSessionToken()

  var workspaceState by remember(isServerSessionActive) {
    mutableStateOf<RemoteResourceState<RemotePartnerWorkspaceOverviewDto>>(
      if (!isServerSessionActive) {
        RemoteResourceState.OfflineLocalOnly(
          noticeEn = if (isLabPartner) "Local Offline / Sandbox Mode: Sign in with your verified lab account to manage your tests, prices, slots, bookings, and payouts." else "Local Offline / Sandbox Mode: Sign in with a server-authenticated partner account to manage your Partner Marketplace profile, services, slots, bookings, and payouts.",
          noticeHi = if (isLabPartner) "लोकल ऑफ़लाइन मोड: अपनी लैब की जाँच, कीमत, स्लॉट, बुकिंग और पेआउट देखने के लिए सत्यापित लैब खाते से लॉगिन करें।" else "लोकल ऑफ़लाइन मोड: अपना पार्टनर प्रोफ़ाइल, सेवाएँ, स्लॉट, बुकिंग और पेआउट प्रबंधित करने के लिए सर्वर-प्रमाणित पार्टनर खाते से लॉगिन करें।"
        )
      } else {
        RemoteResourceState.Idle
      }
    )
  }

  // Partner Profile Registration Form State (strictly empty initial values — never pre-filled with sample data)
  var displayNameInput by remember { mutableStateOf("") }
  var registrationNumberInput by remember { mutableStateOf("") }
  var licenseAuthorityInput by remember { mutableStateOf("") }
  var licenseExpiryInput by remember { mutableStateOf("") }
  var cityInput by remember { mutableStateOf("") }
  var pincodeInput by remember { mutableStateOf("") }

  // UPI VPA payout form state (strictly empty; never pre-filled with sample payout details)
  var beneficiaryNameInput by remember { mutableStateOf("") }
  var upiVpaInput by remember { mutableStateOf("") }

  // Service Catalog Form State (strictly empty initial values)
  var serviceCodeInput by remember { mutableStateOf("") }
  var serviceNameEnInput by remember { mutableStateOf("") }
  var serviceNameHiInput by remember { mutableStateOf("") }
  var serviceDescriptionInput by remember { mutableStateOf("") }
  var preparationInstructionsInput by remember { mutableStateOf("") }
  var deliveryModeInput by remember { mutableStateOf("HOME_VISIT") }
  var durationMinutesInput by remember { mutableStateOf("") }
  var basePricePaiseInput by remember { mutableStateOf("") }
  var homeVisitFeePaiseInput by remember { mutableStateOf("") }

  // Availability Slot Form State (strictly empty initial values)
  var slotStartInput by remember { mutableStateOf("") }
  var slotEndInput by remember { mutableStateOf("") }
  var slotCapacityInput by remember { mutableStateOf("") }
  var selectedSlotServiceId by remember { mutableStateOf<String?>(null) }

  // Booking OTP Input Map
  var otpInputByBookingId by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
  var feedbackBanner by remember { mutableStateOf<Pair<Boolean, String>?>(null) }
  var isSubmitting by remember { mutableStateOf(false) }

  fun refreshPartnerWorkspace() {
    if (!backendClient.isBackendConfigured || !backendClient.hasActiveSessionToken()) {
      workspaceState = RemoteResourceState.OfflineLocalOnly(
        noticeEn = "Local Offline / Sandbox Mode: Partner Marketplace server is disconnected.",
        noticeHi = "लोकल ऑफ़लाइन / सैंडबॉक्स मोड: पार्टनर मार्केटप्लेस सर्वर कनेक्ट नहीं है।"
      )
      return
    }
    coroutineScope.launch {
      workspaceState = RemoteResourceState.Loading
      when (val res = marketplaceRepository.getPartnerWorkspace()) {
        is BackendApiResult.Success -> {
          workspaceState = RemoteResourceState.Success(res.data, res.requestId)
        }
        is BackendApiResult.OfflineMode -> {
          workspaceState = RemoteResourceState.OfflineLocalOnly(res.messageEn, res.messageHi)
        }
        is BackendApiResult.Unauthorized -> {
          workspaceState = RemoteResourceState.Unauthorized(res.messageEn, res.messageHi)
          marketplaceRepository.clearMarketplaceState()
          onSessionExpired()
        }
        is BackendApiResult.ValidationError -> {
          workspaceState = RemoteResourceState.ValidationError(res.messageEn, res.messageHi, res.fieldIssues)
        }
        is BackendApiResult.ApiError -> {
          workspaceState = RemoteResourceState.ServerError(res.code, false, res.messageEn, res.messageHi)
        }
        is BackendApiResult.NetworkError -> {
          workspaceState = RemoteResourceState.ServerError(
            code = if (res.isTimeout) BackendErrorCodes.NETWORK_TIMEOUT else BackendErrorCodes.NETWORK_UNREACHABLE,
            isTimeout = res.isTimeout,
            messageEn = res.messageEn,
            messageHi = res.messageHi
          )
        }
      }
    }
  }

  LaunchedEffect(isServerSessionActive) {
    if (isServerSessionActive) {
      refreshPartnerWorkspace()
    } else {
      marketplaceRepository.clearMarketplaceState()
    }
  }

  LaunchedEffect(isServerSessionActive, usesLabSelectionApi) {
    if (isServerSessionActive && usesLabSelectionApi) {
      isLoadingLabTests = true
      when (val result = marketplaceRepository.getPartnerLabMasterTests()) {
        is BackendApiResult.Success -> {
          labMasterTests = result.data.items
          labTestPriceRupeesByCode = result.data.items.mapNotNull { item ->
            item.labConfiguration?.let { item.testCode to (it.basePricePaise / 100L).toString() }
          }.toMap()
          labTestHomeCollectByCode = result.data.items.associate { item ->
            item.testCode to (item.labConfiguration?.homeCollectionAvailable ?: false)
          }
          labTestCenterVisitByCode = result.data.items.associate { item ->
            item.testCode to (item.labConfiguration?.centerVisitAvailable ?: true)
          }
          labTestHomeFeeRupeesByCode = result.data.items.mapNotNull { item ->
            item.labConfiguration?.let { item.testCode to (it.homeVisitFeePaise / 100L).toString() }
          }.toMap()
        }
        is BackendApiResult.Unauthorized -> {
          marketplaceRepository.clearMarketplaceState()
          onSessionExpired()
        }
        is BackendApiResult.ApiError -> feedbackBanner = false to (if (isHindi) result.messageHi else result.messageEn)
        is BackendApiResult.ValidationError -> feedbackBanner = false to (if (isHindi) result.messageHi else result.messageEn)
        else -> Unit
      }
      isLoadingLabTests = false
    } else if (!isServerSessionActive) {
      labSelections = emptyList()
      labMasterTests = emptyList()
      labTestPriceRupeesByCode = emptyMap()
      labTestHomeCollectByCode = emptyMap()
      labTestCenterVisitByCode = emptyMap()
      labTestHomeFeeRupeesByCode = emptyMap()
    }
  }

  Card(
    shape = RoundedCornerShape(14.dp),
    colors = CardDefaults.cardColors(containerColor = CardWhite),
    border = BorderStroke(1.dp, BorderMuted),
    elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
    modifier = Modifier.fillMaxWidth().testTag("partner_marketplace_console_card")
  ) {
    Column(
      modifier = Modifier.padding(16.dp),
      verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
      // Title & Refresh
      Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
      ) {
        Column(modifier = Modifier.weight(1f)) {
          Text(
            text = if (isHindi)
              "पार्टनर मार्केटप्लेस कंसोल (Partner Marketplace Console)"
            else
              "Partner Marketplace Operations Console",
            fontWeight = FontWeight.Bold,
            fontSize = 15.sp,
            color = StaffNavy
          )
          Text(
            text = if (isHindi)
              if (isLabPartner) "अपनी जाँच, कीमत, स्लॉट, बुकिंग और पेआउट ($staffRole)" else "प्रोफ़ाइल सत्यापन, सेवाएँ, स्लॉट, बुकिंग OTP व पेआउट ($staffRole)"
            else
              if (isLabPartner) "Your tests, prices, slots, bookings & payouts ($staffRole)" else "Partner Verification, Services, Slots, Booking OTP & Payouts ($staffRole)",
            fontSize = 12.sp,
            color = TextMuted
          )
        }
        if (isLabPartner) {
          Box {
            IconButton(
              onClick = { isLabMenuExpanded = true },
              modifier = Modifier.testTag("lab_partner_menu_button")
            ) {
              Icon(Icons.Filled.Menu, contentDescription = if (isHindi) "मेन्यू" else "Menu", tint = StaffNavy)
            }
            DropdownMenu(expanded = isLabMenuExpanded, onDismissRequest = { isLabMenuExpanded = false }) {
              DropdownMenuItem(
                text = { Text(if (isHindi) "मुख्य डैशबोर्ड" else "Main dashboard") },
                onClick = { selectedLabTab = "BOOKINGS"; isLabMenuExpanded = false }
              )
              DropdownMenuItem(
                text = { Text(if (isHindi) "प्रोफ़ाइल और KYC" else "Profile & KYC") },
                onClick = { selectedLabTab = "PROFILE"; isLabMenuExpanded = false }
              )
              DropdownMenuItem(
                text = { Text(if (isHindi) "UPI पेआउट खाता" else "UPI payout account") },
                onClick = { selectedLabTab = "PAYOUT_ACCOUNT"; isLabMenuExpanded = false }
              )
            }
          }
        }
        if (isServerSessionActive) {
          IconButton(
            onClick = { refreshPartnerWorkspace() },
            modifier = Modifier
              .sizeIn(minWidth = 48.dp, minHeight = 48.dp)
              .minimumInteractiveComponentSize()
              .testTag("partner_marketplace_refresh_btn")
          ) {
            Icon(Icons.Filled.Refresh, contentDescription = "Refresh Partner Workspace", tint = StaffNavy)
          }
        }
      }

      if (isLabPartner && selectedLabTab !in setOf("PROFILE", "PAYOUT_ACCOUNT")) {
        val labTabs = listOf(
          "BOOKINGS" to (if (isHindi) "बुकिंग" else "Bookings"),
          "SERVICES" to (if (isHindi) "जाँच और कीमत" else "Tests & Prices"),
          "SLOTS" to (if (isHindi) "समय स्लॉट" else "Time Slots"),
          "EARNINGS" to (if (isHindi) "कमाई / पेआउट" else "Earnings / Payout")
        )
        ScrollableTabRow(
          selectedTabIndex = labTabs.indexOfFirst { it.first == selectedLabTab }.coerceAtLeast(0),
          edgePadding = 0.dp,
          modifier = Modifier.testTag("lab_partner_primary_tabs")
        ) {
          labTabs.forEachIndexed { index, tab ->
            Tab(
              selected = selectedLabTab == tab.first,
              onClick = { selectedLabTab = tab.first },
              text = { Text(tab.second, maxLines = 1, fontSize = 11.sp) },
              modifier = Modifier.testTag("lab_partner_tab_${tab.first.lowercase()}")
            )
          }
        }
      }

      feedbackBanner?.let { (isSuccess, msg) ->
        Card(
          shape = RoundedCornerShape(8.dp),
          colors = CardDefaults.cardColors(
            containerColor = if (isSuccess) SuccessLight else EmergencyBg
          ),
          modifier = Modifier.fillMaxWidth().testTag("partner_marketplace_feedback_banner")
        ) {
          Text(
            text = msg,
            fontSize = 12.sp,
            color = if (isSuccess) SuccessGreen else EmergencyRed,
            modifier = Modifier.padding(10.dp)
          )
        }
      }

      when (val wState = workspaceState) {
        is RemoteResourceState.Loading -> {
          Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier.testTag("partner_marketplace_loading")
          ) {
            CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp, color = StaffNavy)
            Spacer(modifier = Modifier.width(8.dp))
            Text(
              text = if (isHindi) "पार्टनर कार्यक्षेत्र लोड हो रहा है..." else "Loading partner marketplace workspace...",
              fontSize = 12.sp,
              color = TextMuted
            )
          }
        }
        is RemoteResourceState.OfflineLocalOnly -> {
          Card(
            shape = RoundedCornerShape(10.dp),
            colors = CardDefaults.cardColors(containerColor = WarningLight),
            modifier = Modifier.fillMaxWidth().testTag("partner_marketplace_offline_banner")
          ) {
            Text(
              text = if (isHindi) wState.noticeHi else wState.noticeEn,
              fontSize = 12.sp,
              color = TextDark,
              modifier = Modifier.padding(12.dp)
            )
          }
        }
        is RemoteResourceState.ServerError -> {
          Card(
            shape = RoundedCornerShape(10.dp),
            colors = CardDefaults.cardColors(containerColor = EmergencyBg),
            modifier = Modifier.fillMaxWidth().testTag("partner_marketplace_error_banner")
          ) {
            Column(modifier = Modifier.padding(12.dp)) {
              Text(
                text = if (isHindi) wState.messageHi else wState.messageEn,
                fontSize = 12.sp,
                color = EmergencyRed
              )
              Spacer(modifier = Modifier.height(6.dp))
              OutlinedButton(
                onClick = { refreshPartnerWorkspace() },
                modifier = Modifier
                  .heightIn(min = 48.dp)
                  .minimumInteractiveComponentSize()
                  .testTag("partner_marketplace_retry_btn")
              ) {
                Text(if (isHindi) "पुनः प्रयास करें" else "Retry", fontSize = 12.sp)
              }
            }
          }
        }
        is RemoteResourceState.Unauthorized -> {
          Text(
            text = if (isHindi) wState.messageHi else wState.messageEn,
            fontSize = 12.sp,
            color = EmergencyRed
          )
        }
        is RemoteResourceState.ValidationError -> {
          Text(
            text = if (isHindi) wState.messageHi else wState.messageEn,
            fontSize = 12.sp,
            color = EmergencyRed
          )
        }
        is RemoteResourceState.Empty,
        is RemoteResourceState.Idle -> Unit
        is RemoteResourceState.Success -> {
          val overview = wState.data
          val profile = overview.profile

          if (isLabPartner && profile != null) {
            Row(
              modifier = Modifier.fillMaxWidth().testTag("lab_accepting_bookings_toggle"),
              horizontalArrangement = Arrangement.SpaceBetween,
              verticalAlignment = Alignment.CenterVertically
            ) {
              Column(modifier = Modifier.weight(1f)) {
                Text(
                  if (isHindi) "मरीजों से नई बुकिंग लें" else "Accepting patient bookings",
                  fontWeight = FontWeight.SemiBold,
                  fontSize = 13.sp,
                  color = TextDark
                )
                Text(
                  if (profile.isAcceptingBookings) {
                    if (isHindi) "चालू — नई बुकिंग आ सकती हैं" else "ON — new bookings can arrive"
                  } else {
                    if (isHindi) "बंद — नई बुकिंग नहीं आएँगी" else "OFF — no new bookings"
                  },
                  fontSize = 11.sp,
                  color = TextMuted
                )
              }
              Switch(
                checked = profile.isAcceptingBookings,
                enabled = !isSubmitting && profile.verificationStatus == "VERIFIED_APPROVED",
                onCheckedChange = { enabled ->
                  isSubmitting = true
                  coroutineScope.launch {
                    when (val result = marketplaceRepository.updateAcceptingBookings(enabled)) {
                      is BackendApiResult.Success -> {
                        feedbackBanner = true to (if (isHindi) "बुकिंग स्थिति अपडेट हो गई।" else "Booking availability updated.")
                        refreshPartnerWorkspace()
                      }
                      is BackendApiResult.ApiError -> feedbackBanner = false to (if (isHindi) result.messageHi else result.messageEn)
                      is BackendApiResult.ValidationError -> feedbackBanner = false to (if (isHindi) result.messageHi else result.messageEn)
                      is BackendApiResult.Unauthorized -> onSessionExpired()
                      else -> feedbackBanner = false to (if (isHindi) "बुकिंग स्थिति अपडेट नहीं हो सकी।" else "Could not update booking availability.")
                    }
                    isSubmitting = false
                  }
                },
                modifier = Modifier.testTag("lab_accepting_bookings_switch")
              )
            }
          }

          if (!isLabPartner || selectedLabTab == "PROFILE") {
          // 1. Partner Profile & Verification Status
          Card(
            shape = RoundedCornerShape(10.dp),
            colors = CardDefaults.cardColors(containerColor = SurfaceBackground),
            modifier = Modifier.fillMaxWidth().testTag("partner_marketplace_profile_card")
          ) {
            Column(
              modifier = Modifier.padding(12.dp),
              verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
              Text(
                text = if (isHindi) "1. पार्टनर प्रोफ़ाइल और सत्यापन स्थिति" else "1. Partner Profile & Verification Status",
                fontWeight = FontWeight.Bold,
                fontSize = 13.sp,
                color = TextDark
              )

              if (profile == null) {
                Text(
                  text = if (isHindi)
                    "आपका पार्टनर प्रोफ़ाइल अभी पंजीकृत नहीं है। कृपया सत्यापन के लिए वास्तविक विवरण दर्ज करें:"
                  else
                    "No Partner Profile registered yet. Enter your actual credentials for Admin verification:",
                  fontSize = 12.sp,
                  color = TextMuted
                )
                OutlinedTextField(
                  value = displayNameInput,
                  onValueChange = { displayNameInput = it },
                  label = { Text(if (isHindi) "क्लिनिक / पार्टनर का नाम" else "Partner Display Name", fontSize = 12.sp) },
                  placeholder = { Text(if (isHindi) "अपना वास्तविक क्लिनिक/पार्टनर नाम दर्ज करें" else "Enter clinic or partner name", fontSize = 12.sp) },
                  singleLine = true,
                  modifier = Modifier.fillMaxWidth().testTag("partner_display_name_input")
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                  OutlinedTextField(
                    value = registrationNumberInput,
                    onValueChange = { registrationNumberInput = it },
                    label = { Text(if (isHindi) "लाइसेंस / पंजीकरण संख्या" else "Registration No.", fontSize = 12.sp) },
                    placeholder = { Text(if (isHindi) "पंजीकरण संख्या" else "License / Reg. Number", fontSize = 12.sp) },
                    singleLine = true,
                    modifier = Modifier.weight(1f).testTag("partner_reg_number_input")
                  )
                  OutlinedTextField(
                    value = pincodeInput,
                    onValueChange = { pincodeInput = it.filter(Char::isDigit).take(6) },
                    label = { Text(if (isHindi) "6-अंक पिनकोड" else "Service PIN", fontSize = 12.sp) },
                    placeholder = { Text(if (isHindi) "6-अंकीय पिन" else "6-digit PIN", fontSize = 12.sp) },
                    singleLine = true,
                    modifier = Modifier.weight(0.8f).testTag("partner_pincode_input")
                  )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                  OutlinedTextField(
                    value = licenseAuthorityInput,
                    onValueChange = { licenseAuthorityInput = it },
                    label = { Text(if (isHindi) "लाइसेंस प्राधिकरण" else "License Authority", fontSize = 12.sp) },
                    placeholder = { Text(if (isHindi) "उदा. राज्य चिकित्सा परिषद" else "State Medical / Nursing Council", fontSize = 12.sp) },
                    singleLine = true,
                    modifier = Modifier.weight(1f).testTag("partner_license_authority_input")
                  )
                  OutlinedTextField(
                    value = licenseExpiryInput,
                    onValueChange = { licenseExpiryInput = it },
                    label = { Text(if (isHindi) "लाइसेंस समाप्ति तिथि" else "License Expiry Date", fontSize = 12.sp) },
                    placeholder = { Text("YYYY-MM-DD", fontSize = 12.sp) },
                    singleLine = true,
                    modifier = Modifier.weight(0.9f).testTag("partner_license_expiry_input")
                  )
                }
                OutlinedTextField(
                  value = cityInput,
                  onValueChange = { cityInput = it },
                  label = { Text(if (isHindi) "सेवा शहर / कस्बा" else "Service City / Town", fontSize = 12.sp) },
                  placeholder = { Text(if (isHindi) "शहर या कस्बे का नाम दर्ज करें" else "Enter service city or town", fontSize = 12.sp) },
                  singleLine = true,
                  modifier = Modifier.fillMaxWidth().testTag("partner_city_input")
                )
                Button(
                  onClick = {
                    val trimmedName = displayNameInput.trim()
                    val trimmedReg = registrationNumberInput.trim()
                    val trimmedAuth = licenseAuthorityInput.trim()
                    val trimmedExpiry = licenseExpiryInput.trim()
                    val trimmedCity = cityInput.trim()
                    val trimmedPin = pincodeInput.trim()
                    if (
                      trimmedName.isBlank() ||
                      trimmedReg.isBlank() ||
                      trimmedAuth.isBlank() ||
                      trimmedExpiry.isBlank() ||
                      trimmedCity.isBlank() ||
                      !BackendMarketplaceRepository.isValidIndianPincode(trimmedPin)
                    ) {
                      feedbackBanner = false to (
                        if (isHindi)
                          "कृपया क्लिनिक नाम, पंजीकरण संख्या, लाइसेंस प्राधिकरण, समाप्ति तिथि, शहर और वैध 6-अंकीय पिनकोड दर्ज करें।"
                        else
                          "Please enter partner name, registration number, license authority, expiry date, city, and a valid 6-digit Indian PIN code."
                        )
                      return@Button
                    }
                    val normalizedExpiry = if (trimmedExpiry.contains("T")) {
                      trimmedExpiry
                    } else {
                      "${trimmedExpiry}T00:00:00.000Z"
                    }
                    isSubmitting = true
                    coroutineScope.launch {
                      val res = marketplaceRepository.registerPartnerProfile(
                        RegisterPartnerProfileInput(
                          displayName = trimmedName,
                          registrationNumber = trimmedReg,
                          licenseAuthority = trimmedAuth,
                          licenseExpiryDate = normalizedExpiry,
                          serviceCity = trimmedCity,
                          servicePincode = trimmedPin,
                          submitForVerification = true
                        )
                      )
                      isSubmitting = false
                      when (res) {
                        is BackendApiResult.Success -> {
                          feedbackBanner = true to (
                            if (isHindi) "पार्टनर प्रोफ़ाइल सत्यापन के लिए जमा कर दी गई है।"
                            else "Partner profile submitted for verification."
                            )
                          serviceCodeInput = ""
                          serviceNameEnInput = ""
                          serviceNameHiInput = ""
                          serviceDescriptionInput = ""
                          preparationInstructionsInput = ""
                          basePricePaiseInput = ""
                          homeVisitFeePaiseInput = ""
                          durationMinutesInput = ""
                          refreshPartnerWorkspace()
                        }
                        is BackendApiResult.ValidationError -> {
                          feedbackBanner = false to (if (isHindi) res.messageHi else res.messageEn)
                        }
                        is BackendApiResult.ApiError -> {
                          feedbackBanner = false to (if (isHindi) res.messageHi else res.messageEn)
                        }
                        else -> Unit
                      }
                    }
                  },
                  enabled = !isSubmitting,
                  colors = ButtonDefaults.buttonColors(containerColor = StaffNavy),
                  modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
                    .testTag("partner_register_profile_btn")
                ) {
                  Text(if (isHindi) "प्रोफ़ाइल पंजीकृत करें" else "Register Partner Profile", fontSize = 12.sp)
                }
              } else {
                Row(
                  modifier = Modifier.fillMaxWidth(),
                  horizontalArrangement = Arrangement.SpaceBetween,
                  verticalAlignment = Alignment.CenterVertically
                ) {
                  Column(modifier = Modifier.weight(1f)) {
                    Text(
                      text = "${profile.displayName} (${profile.partnerCategory})",
                      fontWeight = FontWeight.Bold,
                      fontSize = 13.sp,
                      color = TextDark
                    )
                    Text(
                      text = if (isHindi)
                        "पंजीकरण (Reg): ${profile.registrationNumber} • ${profile.serviceCity} - ${profile.servicePincode}"
                      else
                        "Reg: ${profile.registrationNumber} • ${profile.serviceCity} - ${profile.servicePincode}",
                      fontSize = 12.sp,
                      color = TextMuted
                    )
                  }
                  StatusPill(
                    text = partnerVerificationLabel(profile.verificationStatus, isHindi),
                    bg = if (profile.verificationStatus == "VERIFIED_APPROVED") SuccessLight else WarningLight,
                    textColor = if (profile.verificationStatus == "VERIFIED_APPROVED") SuccessGreen else WarningAmber
                  )
                }

                }

          if (!isLabPartner || selectedLabTab == "PAYOUT_ACCOUNT" || selectedLabTab == "EARNINGS") {
          // 2. Payout Account Registration
                HorizontalDivider(modifier = Modifier.padding(vertical = 4.dp))
                Text(
                  text = if (isHindi) "2. UPI ID से पेआउट (UPI VPA)" else "2. UPI Payout Details",
                  fontWeight = FontWeight.Bold,
                  fontSize = 13.sp,
                  color = TextDark
                )
                overview.payoutAccounts.forEach { acc ->
                  Text(
                    text = "${acc.beneficiaryName} • ${payoutMethodLabel(acc.payoutMethod, isHindi)} • ${acc.maskedAccountDisplay} • ${payoutVerificationLabel(acc.verificationStatus, isHindi)}",
                    fontSize = 12.sp,
                    color = TextDark,
                    modifier = Modifier.testTag("partner_payout_account_row_${acc.id}")
                  )
                }
                if (overview.payoutAccounts.any { it.payoutMethod != "UPI_VPA" }) {
                  Text(
                    text = if (isHindi)
                      "पुराना बैंक खाता पेआउट अब समर्थित नहीं है। कृपया ऊपर UPI ID जोड़ें; मालिक सत्यापन के बाद उसी से जुड़े बैंक खाते में मैन्युअल भुगतान करेंगे।"
                    else
                      "Legacy bank-account payout details are no longer supported. Add a UPI ID above; after verification, the owner will manually transfer earnings to the bank account linked to it.",
                    fontSize = 11.sp,
                    color = WarningAmber
                  )
                }
                if (overview.payoutAccounts.none { it.payoutMethod == "UPI_VPA" }) {
                  OutlinedTextField(
                    value = beneficiaryNameInput,
                    onValueChange = { beneficiaryNameInput = it },
                    label = { Text(if (isHindi) "खाताधारक का नाम (Beneficiary Name)" else "Account Beneficiary Name", fontSize = 12.sp) },
                    placeholder = { Text(if (isHindi) "UPI से जुड़े बैंक खाते का नाम" else "Name linked to the UPI bank account", fontSize = 12.sp) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth().testTag("partner_beneficiary_name_input")
                  )
                  OutlinedTextField(
                    value = upiVpaInput,
                    onValueChange = { upiVpaInput = it.trim().take(256) },
                    label = { Text(if (isHindi) "UPI ID (VPA) *" else "UPI ID (VPA) *", fontSize = 12.sp) },
                    placeholder = { Text("clinic@bank", fontSize = 12.sp) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth().testTag("partner_upi_vpa_input")
                  )
                  Text(
                    text = if (isHindi)
                      "कमाई इस UPI ID से जुड़े बैंक खाते में मालिक द्वारा मैन्युअल रूप से भेजी जाएगी। UPI PIN या OTP कभी न दें।"
                    else
                      "The owner will manually transfer earnings to the bank account linked to this UPI ID. Never share your UPI PIN or OTP.",
                    fontSize = 11.sp,
                    color = TextDark
                  )
                  OutlinedButton(
                    onClick = {
                      val cleanBeneficiary = beneficiaryNameInput.trim().ifBlank { profile?.displayName?.trim().orEmpty() }
                      val cleanUpiVpa = upiVpaInput.trim()
                      val isValidUpiVpa = Regex("^[A-Za-z0-9][A-Za-z0-9._-]{1,127}@[A-Za-z0-9][A-Za-z0-9.-]{1,63}$").matches(cleanUpiVpa)
                      if (cleanBeneficiary.length < 3 || !isValidUpiVpa) {
                        feedbackBanner = false to (
                          if (isHindi)
                            "कृपया वैध नाम और UPI ID (जैसे clinic@bank) दर्ज करें। UPI PIN या OTP न दें।"
                          else
                            "Please enter a valid beneficiary name and UPI ID (e.g. clinic@bank). Do not enter a UPI PIN or OTP."
                          )
                        return@OutlinedButton
                      }
                      isSubmitting = true
                      coroutineScope.launch {
                        val res = marketplaceRepository.createPayoutAccount(
                          CreatePartnerPayoutAccountInput(
                            payoutMethod = "UPI_VPA",
                            beneficiaryName = cleanBeneficiary,
                            upiVpa = cleanUpiVpa
                          )
                        )
                        isSubmitting = false
                        when (res) {
                          is BackendApiResult.Success -> {
                            feedbackBanner = true to (
                              if (isHindi) "UPI पेआउट विवरण जोड़े गए (${res.data.maskedAccountDisplay})। सत्यापन लंबित है।"
                              else "UPI payout details added (${res.data.maskedAccountDisplay}). Verification is pending."
                              )
                            refreshPartnerWorkspace()
                          }
                          is BackendApiResult.ValidationError -> {
                            feedbackBanner = false to (if (isHindi) res.messageHi else res.messageEn)
                          }
                          is BackendApiResult.ApiError -> {
                            feedbackBanner = false to (if (isHindi) res.messageHi else res.messageEn)
                          }
                          else -> Unit
                        }
                      }
                    },
                    enabled = !isSubmitting,
                    modifier = Modifier
                      .fillMaxWidth()
                      .heightIn(min = 48.dp)
                      .testTag("partner_add_payout_account_btn")
                  ) {
                    Text(if (isHindi) "पेआउट खाता जोड़ें" else "Add Payout Account", fontSize = 12.sp)
                  }
                }

                }

                if (!isLabPartner || selectedLabTab == "SERVICES") {
                // 3. Service Catalog & Integer-Paise Pricing Management
                HorizontalDivider(modifier = Modifier.padding(vertical = 4.dp))
                Text(
                  text = if (isLabPartner) {
                    if (isHindi) "3. आपकी जाँच और कीमतें" else "3. Your Tests & Prices"
                  } else if (isHindi) {
                    "3. सेवा और मूल्य प्रबंधन"
                  } else {
                    "3. Service & Pricing Management"
                  },
                  fontWeight = FontWeight.Bold,
                  fontSize = 13.sp,
                  color = TextDark
                )
                if (overview.services.isEmpty() && !isLabPartner) {
                  Text(
                    text = if (isHindi) "अभी कोई सेवा नहीं है। पहले वास्तविक सेवा जोड़ें।" else "No services yet. Add an actual service first.",
                    fontSize = 12.sp,
                    color = TextMuted
                  )
                }
                overview.services.forEach { svc ->
                  Column(
                    modifier = Modifier.fillMaxWidth().testTag("partner_service_row_${svc.id}"),
                    verticalArrangement = Arrangement.spacedBy(4.dp)
                  ) {
                    Text(
                      text = if (isHindi)
                        "${svc.serviceCode}: ${svc.serviceNameHi.ifBlank { svc.serviceNameEn }} • मूल शुल्क: ${if (svc.basePricePaise < 100L) (if (isHindi) "कीमत तय नहीं" else "Price not set") else BackendMarketplaceRepository.formatPaiseToInr(svc.basePricePaise, true)} • विज़िट: ${BackendMarketplaceRepository.formatPaiseToInr(svc.homeVisitFeePaise)} • [${partnerServiceApprovalLabel(svc.approvalStatus, isHindi)}]"
                      else
                        "${svc.serviceCode}: ${svc.serviceNameEn} • Base: ${if (svc.basePricePaise < 100L) (if (isHindi) "कीमत तय नहीं" else "Price not set") else BackendMarketplaceRepository.formatPaiseToInr(svc.basePricePaise, true)} • Visit: ${BackendMarketplaceRepository.formatPaiseToInr(svc.homeVisitFeePaise)} • [${partnerServiceApprovalLabel(svc.approvalStatus, isHindi)}]",
                      fontSize = 12.sp,
                      color = TextDark
                    )
                    if (!svc.preparationInstructionsEn.isNullOrBlank() || !svc.preparationInstructionsHi.isNullOrBlank()) {
                      Text(
                        text = if (isHindi) "तैयारी: ${svc.preparationInstructionsHi ?: svc.preparationInstructionsEn}" else "Preparation: ${svc.preparationInstructionsEn ?: svc.preparationInstructionsHi}",
                        fontSize = 11.sp,
                        color = TextMuted
                      )
                    }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                      Text(
                        text = if (svc.isActive) (if (isHindi) "सक्रिय" else "Active") else (if (isHindi) "बंद" else "Inactive"),
                        fontSize = 11.sp,
                        color = if (svc.isActive) SuccessGreen else WarningAmber
                      )
                      Spacer(Modifier.weight(1f))
                      OutlinedButton(
                        onClick = {
                          isSubmitting = true
                          coroutineScope.launch {
                            val res = marketplaceRepository.updateServiceCatalogItem(svc.id, isActive = !svc.isActive)
                            isSubmitting = false
                            when (res) {
                              is BackendApiResult.Success -> {
                                feedbackBanner = true to (if (isHindi) "सेवा स्थिति अपडेट हुई।" else "Service status updated.")
                                refreshPartnerWorkspace()
                              }
                              is BackendApiResult.ApiError -> feedbackBanner = false to (if (isHindi) res.messageHi else res.messageEn)
                              is BackendApiResult.ValidationError -> feedbackBanner = false to (if (isHindi) res.messageHi else res.messageEn)
                              else -> Unit
                            }
                          }
                        },
                        enabled = !isSubmitting,
                        modifier = Modifier.testTag("partner_toggle_service_${svc.id}")
                      ) {
                        Text(if (svc.isActive) (if (isHindi) "बंद करें" else "Deactivate") else (if (isHindi) "चालू करें" else "Reactivate"))
                      }
                    }
                  }
                }
                if (isLabPartner && usesLabSelectionApi) {
                  Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                      text = if (isHindi) "लैब की जाँच सूची" else "Laboratory Test Library",
                      fontWeight = FontWeight.SemiBold,
                      fontSize = 13.sp,
                      color = StaffNavy
                    )
                    Text(
                      text = if (isHindi)
                        "नीचे दी गई केंद्रीय जाँच सूची से अपनी लैब की जाँच चुनें। केवल अपनी कीमत भरें और घर से सैंपल या लैब सेंटर का विकल्प चुनें। कैटलॉग बनाने की जरूरत नहीं है।"
                      else
                        "Choose tests from the central list below. Enter only your laboratory's price and select home sample or lab center. You do not need to create a catalogue.",
                      fontSize = 11.sp,
                      color = TextMuted
                    )
                    OutlinedTextField(
                      value = labSearchQuery,
                      onValueChange = { labSearchQuery = it },
                      label = { Text(if (isHindi) "जाँच खोजें — नाम या कोड" else "Search tests — name or code") },
                      singleLine = true,
                      modifier = Modifier.fillMaxWidth().testTag("partner_lab_test_search")
                    )
                    ExposedDropdownMenuBox(
                      expanded = isLabCategoryExpanded,
                      onExpandedChange = { isLabCategoryExpanded = it },
                      modifier = Modifier.fillMaxWidth()
                    ) {
                      OutlinedTextField(
                        value = if (selectedLabCategory == "ALL") (if (isHindi) "सभी श्रेणियाँ" else "All categories") else selectedLabCategory.replace('_', ' '),
                        onValueChange = {},
                        readOnly = true,
                        label = { Text(if (isHindi) "जाँच की श्रेणी" else "Test category") },
                        trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = isLabCategoryExpanded) },
                        modifier = Modifier.menuAnchor().fillMaxWidth().testTag("partner_lab_test_category")
                      )
                      ExposedDropdownMenu(
                        expanded = isLabCategoryExpanded,
                        onDismissRequest = { isLabCategoryExpanded = false }
                      ) {
                        labCategories.forEach { category ->
                          DropdownMenuItem(
                            text = { Text(if (category == "ALL") (if (isHindi) "सभी श्रेणियाँ" else "All categories") else category.replace('_', ' ')) },
                            onClick = {
                              selectedLabCategory = category
                              isLabCategoryExpanded = false
                            }
                          )
                        }
                      }
                    }
                    Text(
                      text = if (isHindi) "${filteredLabMasterTests.size} जाँच दिखाई जा रही हैं • ${labMasterTests.count { it.labConfiguration != null }} आपकी लैब में पहले से जोड़ी गई हैं"
                      else "${filteredLabMasterTests.size} tests shown • ${labMasterTests.count { it.labConfiguration != null }} already added to your lab",
                      fontSize = 11.sp,
                      color = TextMuted
                    )
                    if (isLoadingLabTests) {
                      LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                    } else if (labMasterTests.isEmpty()) {
                      Text(
                        text = if (isHindi) "जाँच सूची लोड नहीं हुई। रीफ्रेश करके फिर प्रयास करें।" else "The test library could not be loaded. Refresh and try again.",
                        fontSize = 12.sp,
                        color = TextMuted
                      )
                    }
                    if (!isLoadingLabTests && filteredLabMasterTests.isEmpty() && labMasterTests.isNotEmpty()) {
                      Text(
                        text = if (isHindi) "इस खोज में कोई जाँच नहीं मिली। दूसरा नाम या श्रेणी चुनें।" else "No tests match this search. Try another name or category.",
                        fontSize = 12.sp,
                        color = TextMuted
                      )
                    }
                    filteredLabMasterTests.forEach { test ->
                      val configuration = test.labConfiguration
                      val legacySelection = test.legacySelection
                      val blockedByLegacy = configuration == null &&
                        legacySelection != null &&
                        legacySelection.status != "REJECTED"
                      val priceText = labTestPriceRupeesByCode[test.testCode]
                        ?: configuration?.let { (it.basePricePaise / 100L).toString() }
                        ?: ""
                      val homeCollect = labTestHomeCollectByCode[test.testCode]
                        ?: (configuration?.homeCollectionAvailable ?: false)
                      val centerVisit = labTestCenterVisitByCode[test.testCode]
                        ?: (configuration?.centerVisitAvailable ?: true)
                      val homeFeeText = labTestHomeFeeRupeesByCode[test.testCode]
                        ?: configuration?.let { (it.homeVisitFeePaise / 100L).toString() }
                        ?: ""
                      Card(
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(8.dp),
                        colors = CardDefaults.cardColors(containerColor = CardWhite),
                        border = BorderStroke(1.dp, BorderMuted)
                      ) {
                        Column(
                          modifier = Modifier.padding(8.dp),
                          verticalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                          Text(
                            text = if (isHindi) test.hindiName.ifBlank { test.standardName } else test.englishName.ifBlank { test.standardName },
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = TextDark
                          )
                          Text(
                            text = if (isHindi) "श्रेणी: ${test.category.replace('_', ' ')} • कोड: ${test.testCode}" else "Category: ${test.category.replace('_', ' ')} • Code: ${test.testCode}",
                            fontSize = 10.sp,
                            color = TextMuted
                          )
                          val guide = test.specimenGuide
                          Text(
                            text = if (guide?.status == "VERIFIED") {
                              if (isHindi) "सैंपल और तैयारी की जानकारी सत्यापित है।" else "Sample and preparation details are verified."
                            } else {
                              if (isHindi) "सैंपल की तकनीकी जानकारी की विशेषज्ञ समीक्षा बाकी है।" else "Technical sample details are awaiting qualified review."
                            },
                            fontSize = 10.sp,
                            color = TextMuted
                          )
                          TextButton(
                            onClick = {
                              expandedLabGuideCodes = if (test.testCode in expandedLabGuideCodes) {
                                expandedLabGuideCodes - test.testCode
                              } else {
                                expandedLabGuideCodes + test.testCode
                              }
                            },
                            contentPadding = PaddingValues(horizontal = 4.dp, vertical = 0.dp)
                          ) {
                            Text(
                              if (test.testCode in expandedLabGuideCodes) {
                                if (isHindi) "तकनीकी जानकारी छिपाएँ" else "Hide technical details"
                              } else {
                                if (isHindi) "सैंपल / तैयारी की जानकारी देखें" else "View sample / preparation details"
                              },
                              fontSize = 10.sp
                            )
                          }
                          if (test.testCode in expandedLabGuideCodes) {
                            Text(
                              text = if (guide?.status == "VERIFIED") {
                                listOfNotNull(
                                  guide.specimenType?.let { "Specimen: $it" },
                                  guide.vacutainerOrContainer?.let { "Tube: $it" },
                                  guide.additive?.let { "Additive: $it" },
                                  guide.requiredVolume?.let { "Volume: $it" },
                                  guide.collectionMethod,
                                  guide.patientPreparation,
                                  guide.precautions,
                                  guide.storageAndTransport,
                                  guide.rejectionCriteria,
                                  guide.contraindications
                                ).joinToString(" • ")
                              } else {
                                if (isHindi) "विशेषज्ञ समीक्षा पूरी होने तक नमूने के प्रकार या ट्यूब का अनुमान न लगाएँ।" else "Do not assume specimen type or tube details until qualified review is complete."
                              },
                              fontSize = 9.sp,
                              color = TextMuted
                            )
                          }
                          configuration?.let {
                            Text(
                              text = if (isHindi) "स्थिति: ${labTestSelectionStatusLabel(it.approvalStatus, isHindi)}${it.rejectionReason?.let { reason -> " • $reason" } ?: ""}"
                              else "Status: ${labTestSelectionStatusLabel(it.approvalStatus, isHindi)}${it.rejectionReason?.let { reason -> " • $reason" } ?: ""}",
                              fontSize = 10.sp,
                              color = if (it.approvalStatus == "REJECTED") WarningAmber else TextMuted
                            )
                          }
                          if (blockedByLegacy) {
                            Text(
                              text = if (isHindi) "यह जाँच पहले से जोड़ी गई है या समीक्षा में है (${legacySelection?.status})। इसे दोबारा जोड़ने की जरूरत नहीं है।"
                              else "This test has already been added or is under review (${legacySelection?.status}). You do not need to add it again.",
                              fontSize = 10.sp,
                              color = WarningAmber
                            )
                          }
                          OutlinedTextField(
                            value = priceText,
                            onValueChange = { value ->
                              labTestPriceRupeesByCode = labTestPriceRupeesByCode + (test.testCode to value.filter(Char::isDigit).take(7))
                            },
                            label = { Text(if (isHindi) "जाँच शुल्क ₹" else "Test price ₹", fontSize = 10.sp) },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                          )
                          Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalAlignment = Alignment.CenterVertically
                          ) {
                            FilterChip(
                              selected = homeCollect,
                              enabled = test.homeCollectionSupported,
                              onClick = { labTestHomeCollectByCode = labTestHomeCollectByCode + (test.testCode to !homeCollect) },
                              label = { Text(if (isHindi) "घर से सैंपल" else "Home sample", fontSize = 10.sp) }
                            )
                            FilterChip(
                              selected = centerVisit,
                              onClick = { labTestCenterVisitByCode = labTestCenterVisitByCode + (test.testCode to !centerVisit) },
                              label = { Text(if (isHindi) "लैब सेंटर" else "Lab center", fontSize = 10.sp) }
                            )
                          }
                          if (homeCollect) {
                            OutlinedTextField(
                              value = homeFeeText,
                              onValueChange = { value ->
                                labTestHomeFeeRupeesByCode = labTestHomeFeeRupeesByCode + (test.testCode to value.filter(Char::isDigit).take(7))
                              },
                              label = { Text(if (isHindi) "होम कलेक्शन शुल्क ₹ (वैकल्पिक)" else "Home collection fee ₹ (optional)", fontSize = 10.sp) },
                              singleLine = true,
                              modifier = Modifier.fillMaxWidth()
                            )
                          }
                          Button(
                            onClick = {
                              val rupees = priceText.toLongOrNull()
                              if (rupees == null || rupees <= 0L) {
                                feedbackBanner = false to (if (isHindi) "कृपया अपनी लैब का सही जाँच शुल्क भरें।" else "Enter your laboratory's test price.")
                                return@Button
                              }
                              if (!homeCollect && !centerVisit) {
                                feedbackBanner = false to (if (isHindi) "घर या सेंटर में से कम से कम एक विकल्प चुनें।" else "Enable at least one option: home collection or center visit.")
                                return@Button
                              }
                              isSubmitting = true
                              coroutineScope.launch {
                                val homeFee = (homeFeeText.toLongOrNull() ?: 0L) * 100L
                                val result = if (configuration == null) {
                                  marketplaceRepository.selectPartnerLabMasterTest(
                                    testCode = test.testCode,
                                    basePricePaise = rupees * 100L,
                                    homeCollectionAvailable = homeCollect,
                                    centerVisitAvailable = centerVisit,
                                    homeVisitFeePaise = homeFee
                                  )
                                } else {
                                  marketplaceRepository.updatePartnerLabMasterTest(
                                    testCode = test.testCode,
                                    basePricePaise = rupees * 100L,
                                    homeCollectionAvailable = homeCollect,
                                    centerVisitAvailable = centerVisit,
                                    homeVisitFeePaise = homeFee,
                                    durationMinutes = configuration.durationMinutes
                                  )
                                }
                                isSubmitting = false
                                when (result) {
                                  is BackendApiResult.Success -> {
                                    feedbackBanner = true to (
                                      if (isHindi) "जाँच की कीमत और सेवा विकल्प सुरक्षित हुए। Admin मंज़ूरी की स्थिति देखें।"
                                      else "Test price and fulfillment options saved. Check the Admin approval status."
                                    )
                                    when (val refreshed = marketplaceRepository.getPartnerLabMasterTests()) {
                                      is BackendApiResult.Success -> labMasterTests = refreshed.data.items
                                      else -> Unit
                                    }
                                    refreshPartnerWorkspace()
                                  }
                                  is BackendApiResult.ApiError -> feedbackBanner = false to (if (isHindi) result.messageHi else result.messageEn)
                                  is BackendApiResult.ValidationError -> feedbackBanner = false to (if (isHindi) result.messageHi else result.messageEn)
                                  else -> feedbackBanner = false to (if (isHindi) "जाँच सेव नहीं हो सकी।" else "Could not save the test.")
                                }
                              }
                            },
                            enabled = !isSubmitting && !isLoadingLabTests && !blockedByLegacy,
                            modifier = Modifier.fillMaxWidth().heightIn(min = 44.dp)
                          ) {
                            Text(
                              when {
                                blockedByLegacy -> if (isHindi) "पहले से जोड़ी गई" else "Already added"
                                configuration == null -> if (isHindi) "मेरी लैब में जोड़ें" else "Add to my lab"
                                else -> if (isHindi) "कीमत / विकल्प बदलें" else "Update price / options"
                              },
                              fontSize = 11.sp
                            )
                          }
                        }
                      }
                    }
                  }
                }

                if (!usesLabSelectionApi) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                  OutlinedTextField(
                    value = serviceCodeInput,
                    onValueChange = { serviceCodeInput = it },
                    label = { Text(if (isHindi) "सेवा कोड" else "Service Code", fontSize = 12.sp) },
                    placeholder = { Text(if (isHindi) "उदा. CONSULT_01" else "e.g. CONSULT_01", fontSize = 12.sp) },
                    singleLine = true,
                    modifier = Modifier.weight(1f).testTag("partner_service_code_input")
                  )
                  OutlinedTextField(
                    value = basePricePaiseInput,
                    onValueChange = { basePricePaiseInput = it.filter(Char::isDigit) },
                    label = { Text(if (isHindi) "मूल्य (Paise)" else "Base Price (Paise)", fontSize = 12.sp) },
                    placeholder = { Text(if (isHindi) "उदा. 50000" else "e.g. 50000", fontSize = 12.sp) },
                    singleLine = true,
                    modifier = Modifier.weight(1f).testTag("partner_service_price_paise_input")
                  )
                }
                OutlinedTextField(
                  value = serviceDescriptionInput,
                  onValueChange = { serviceDescriptionInput = it },
                  label = { Text(if (isHindi) "सेवा विवरण (कम से कम 5 अक्षर)" else "Service Description (minimum 5 characters)", fontSize = 12.sp) },
                  minLines = 2,
                  modifier = Modifier.fillMaxWidth().testTag("partner_service_description_input")
                )
                OutlinedTextField(
                  value = preparationInstructionsInput,
                  onValueChange = { preparationInstructionsInput = it },
                  label = { Text(if (isHindi) "सेवा से पहले तैयारी के निर्देश (वैकल्पिक)" else "Preparation Instructions (optional)", fontSize = 12.sp) },
                  minLines = 2,
                  modifier = Modifier.fillMaxWidth().testTag("partner_service_preparation_input")
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                  OutlinedTextField(
                    value = serviceNameEnInput,
                    onValueChange = { serviceNameEnInput = it },
                    label = { Text(if (isHindi) "सेवा नाम (English)" else "Service Name (EN)", fontSize = 12.sp) },
                    placeholder = { Text(if (isHindi) "सेवा का अंग्रेजी नाम" else "Service title in English", fontSize = 12.sp) },
                    singleLine = true,
                    modifier = Modifier.weight(1f).testTag("partner_service_name_en_input")
                  )
                  OutlinedTextField(
                    value = serviceNameHiInput,
                    onValueChange = { serviceNameHiInput = it },
                    label = { Text(if (isHindi) "सेवा नाम (हिंदी)" else "Service Name (HI)", fontSize = 12.sp) },
                    placeholder = { Text(if (isHindi) "सेवा का हिंदी नाम" else "Service title in Hindi", fontSize = 12.sp) },
                    singleLine = true,
                    modifier = Modifier.weight(1f).testTag("partner_service_name_hi_input")
                  )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                  OutlinedTextField(
                    value = durationMinutesInput,
                    onValueChange = { durationMinutesInput = it.filter(Char::isDigit).take(3) },
                    label = { Text(if (isHindi) "अवधि (मिनट, 10–720)" else "Duration (minutes, 10–720)", fontSize = 12.sp) },
                    singleLine = true,
                    modifier = Modifier.weight(1f).testTag("partner_service_duration_input")
                  )
                  OutlinedTextField(
                    value = homeVisitFeePaiseInput,
                    onValueChange = { homeVisitFeePaiseInput = it.filter(Char::isDigit).take(8) },
                    label = { Text(if (isHindi) "होम विज़िट शुल्क (Paise)" else "Home Visit Fee (Paise)", fontSize = 12.sp) },
                    singleLine = true,
                    modifier = Modifier.weight(1f).testTag("partner_service_visit_fee_input")
                  )
                }
                Text(
                  text = if (isHindi) "सेवा देने का तरीका चुनें:" else "Choose delivery mode:",
                  fontSize = 12.sp,
                  fontWeight = FontWeight.SemiBold,
                  color = TextDark
                )
                listOf(
                  "HOME_VISIT" to (if (isHindi) "घर पर सेवा" else "Home visit"),
                  "CLINIC_OR_FACILITY" to (if (isHindi) "क्लिनिक / केंद्र पर" else "Clinic / facility"),
                  "SAMPLE_PICKUP" to (if (isHindi) "घर से सैंपल कलेक्शन" else "Home sample pickup")
                ).forEach { (mode, label) ->
                  Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.fillMaxWidth().testTag("partner_delivery_mode_$mode")
                  ) {
                    RadioButton(
                      selected = deliveryModeInput == mode,
                      onClick = { deliveryModeInput = mode },
                      enabled = !isSubmitting
                    )
                    Text(label, fontSize = 12.sp, color = TextDark)
                  }
                }
                OutlinedButton(
                  onClick = {
                    val cleanCode = serviceCodeInput.trim()
                    val basePaise = basePricePaiseInput.trim().toLongOrNull() ?: 0L
                    val durMins = durationMinutesInput.trim().toIntOrNull() ?: 30
                    val visitPaise = homeVisitFeePaiseInput.trim().toLongOrNull() ?: 0L
                    if (
                      cleanCode.length < 3 ||
                      serviceNameEnInput.trim().length < 3 ||
                      serviceDescriptionInput.trim().length < 5 ||
                      (basePaise != 0L && basePaise !in 100L..50_000_000L) ||
                      durMins !in 10..720 ||
                      visitPaise !in 0L..5_000_000L
                    ) {
                      feedbackBanner = false to (
                        if (isHindi)
                          "सेवा कोड, नाम, विवरण, खाली छोड़ें या 100–50,000,000 Paise मूल्य, 10–720 मिनट अवधि और 0–5,000,000 Paise विज़िट शुल्क सही भरें।"
                        else
                          "Enter a 3+ character code, service name, 5+ character description, leave price blank to save a draft, or enter 100–50,000,000 paise; duration 10–720 minutes, and visit fee 0–5,000,000 paise."
                        )
                      return@OutlinedButton
                    }
                    val resolvedNameEn = serviceNameEnInput.trim().ifBlank { cleanCode }
                    val resolvedNameHi = serviceNameHiInput.trim().ifBlank { resolvedNameEn }
                    isSubmitting = true
                    if (usesLabSelectionApi) {
                      val selected = selectedLabMasterTest
                      if (selected == null) {
                        feedbackBanner = false to (if (isHindi) "पहले मास्टर सूची से जाँच चुनें।" else "Choose a test from the master list first.")
                        return@OutlinedButton
                      }
                      val existing = labSelections.firstOrNull { it.serviceCode == selected.serviceCode }
                      if (existing != null && existing.status !in setOf("DRAFT", "REJECTED")) {
                        feedbackBanner = false to (if (isHindi) "यह जाँच पहले ही समीक्षा के लिए भेजी जा चुकी है या स्वीकृत है।" else "This test is already submitted or approved and cannot be replaced.")
                        return@OutlinedButton
                      }
                      if (basePaise != 0L && basePaise !in 100L..50_000_000L) {
                        feedbackBanner = false to (if (isHindi) "मूल्य ₹1 या उससे अधिक दर्ज करें, या ड्राफ्ट के लिए खाली छोड़ें।" else "Enter a price of at least ₹1, or leave it blank for a draft.")
                        return@OutlinedButton
                      }
                      isSubmitting = true
                      coroutineScope.launch {
                        when (val created = marketplaceRepository.createOwnLabTestSelection(selected.serviceCode)) {
                          is BackendApiResult.Success -> {
                            val duration = durationMinutesInput.trim().toIntOrNull() ?: 30
                            when (val updated = marketplaceRepository.updateOwnLabTestSelection(
                              created.data.id,
                              basePaise.takeIf { basePricePaiseInput.isNotBlank() },
                              duration,
                              preparationInstructionsInput.trim().takeIf { it.isNotBlank() }
                            )) {
                              is BackendApiResult.Success -> {
                                val refreshed = marketplaceRepository.getOwnLabTestSelections()
                                if (refreshed is BackendApiResult.Success) labSelections = refreshed.data
                                feedbackBanner = true to (if (isHindi) "जाँच का ड्राफ्ट सुरक्षित हुआ। कीमत और विवरण लैब ने स्वयं दर्ज किए हैं।" else "Lab test draft saved. The laboratory-entered price and details are stored for review.")
                              }
                              is BackendApiResult.ValidationError -> feedbackBanner = false to (if (isHindi) updated.messageHi else updated.messageEn)
                              is BackendApiResult.ApiError -> feedbackBanner = false to (if (isHindi) updated.messageHi else updated.messageEn)
                              else -> feedbackBanner = false to (if (isHindi) "ड्राफ्ट अपडेट नहीं हो सका।" else "Could not update the lab test draft.")
                            }
                          }
                          is BackendApiResult.ValidationError -> feedbackBanner = false to (if (isHindi) created.messageHi else created.messageEn)
                          is BackendApiResult.ApiError -> feedbackBanner = false to (if (isHindi) created.messageHi else created.messageEn)
                          else -> feedbackBanner = false to (if (isHindi) "जाँच का ड्राफ्ट नहीं बन सका।" else "Could not create the lab test draft.")
                        }
                        isSubmitting = false
                      }
                    } else {
                      coroutineScope.launch {
                        val res = marketplaceRepository.createServiceCatalogItem(
                          CreatePartnerServiceCatalogInput(
                            serviceCode = cleanCode,
                            serviceNameEn = resolvedNameEn,
                            serviceNameHi = resolvedNameHi,
                            descriptionEn = serviceDescriptionInput.trim(),
                            preparationInstructions = preparationInstructionsInput.trim().takeIf { it.isNotBlank() },
                            deliveryMode = deliveryModeInput,
                            durationMinutes = durMins,
                            basePricePaise = basePaise,
                            homeVisitFeePaise = visitPaise
                          )
                        )
                        isSubmitting = false
                        when (res) {
                          is BackendApiResult.Success -> {
                            feedbackBanner = true to (
                              if (isHindi)
                                "सेवा '${res.data.serviceCode}' ${if (res.data.basePricePaise < 100L) "ड्राफ्ट में सेव हुई — कीमत बाकी है" else "मंज़ूरी के लिए भेजी गई"}।"
                              else
                                "Service '${res.data.serviceCode}' ${if (res.data.basePricePaise < 100L) "saved as draft — price not set" else "created and sent for approval"}."
                              )
                            refreshPartnerWorkspace()
                          }
                          is BackendApiResult.ValidationError -> feedbackBanner = false to (if (isHindi) res.messageHi else res.messageEn)
                          is BackendApiResult.ApiError -> feedbackBanner = false to (if (isHindi) res.messageHi else res.messageEn)
                          else -> Unit
                        }
                      }
                    }
                  },
                  enabled = !isSubmitting,
                  modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
                    .testTag("partner_add_service_btn")
                ) {
                  Text(if (basePricePaiseInput.isBlank()) (if (isHindi) "ड्राफ्ट सेव करें" else "Save Draft") else (if (isHindi) "नई सेवा जोड़ें (Add Service)" else "Add Service to Catalog"), fontSize = 12.sp)
                }

                if (usesLabSelectionApi) {
                  val currentLabSelection = labSelections.firstOrNull { it.serviceCode == selectedLabMasterTest?.serviceCode }
                  currentLabSelection?.let { selection ->
                    Text(
                      text = "${selection.status}${selection.rejectionReason?.let { " • $it" } ?: ""}",
                      fontSize = 11.sp,
                      color = if (selection.status == "REJECTED") WarningAmber else TextMuted,
                      modifier = Modifier.testTag("partner_lab_selection_status")
                    )
                    OutlinedButton(
                      onClick = {
                        if (selection.status !in setOf("DRAFT", "REJECTED")) {
                          feedbackBanner = false to (if (isHindi) "यह जाँच समीक्षा के लिए जमा है या स्वीकृत है।" else "This test is already submitted or approved.")
                          return@OutlinedButton
                        }
                        if (selection.basePricePaise == null || selection.basePricePaise < 100L || (selection.durationMinutes ?: 0) < 10) {
                          feedbackBanner = false to (if (isHindi) "समीक्षा से पहले सही मूल्य और कम-से-कम 10 मिनट की अवधि दर्ज करें।" else "Enter a valid price and at least 10 minutes duration before submitting.")
                          return@OutlinedButton
                        }
                        isSubmitting = true
                        coroutineScope.launch {
                          when (val submitted = marketplaceRepository.submitOwnLabTestSelectionForReview(selection.id)) {
                            is BackendApiResult.Success -> {
                              val refreshed = marketplaceRepository.getOwnLabTestSelections()
                              if (refreshed is BackendApiResult.Success) labSelections = refreshed.data
                              feedbackBanner = true to (if (isHindi) "जाँच Admin समीक्षा के लिए भेज दी गई।" else "Lab test submitted for Admin review.")
                            }
                            is BackendApiResult.ValidationError -> feedbackBanner = false to (if (isHindi) submitted.messageHi else submitted.messageEn)
                            is BackendApiResult.ApiError -> feedbackBanner = false to (if (isHindi) submitted.messageHi else submitted.messageEn)
                            else -> feedbackBanner = false to (if (isHindi) "जाँच जमा नहीं हो सकी।" else "Could not submit the lab test.")
                          }
                          isSubmitting = false
                        }
                      },
                      enabled = !isSubmitting && selection.status in setOf("DRAFT", "REJECTED"),
                      modifier = Modifier.fillMaxWidth().testTag("partner_lab_submit_for_review_btn")
                    ) {
                      Text(if (isHindi) "Admin समीक्षा के लिए भेजें" else "Submit for Admin Review", fontSize = 12.sp)
                    }
                  }
                }

                }

                }

                if (!isLabPartner || selectedLabTab == "SLOTS") {
                // 4. Availability Slot Management
                HorizontalDivider(modifier = Modifier.padding(vertical = 4.dp))
                Text(
                  text = if (isHindi) "4. उपलब्धता समय स्लॉट (Availability Slots)" else "4. Availability Slots",
                  fontWeight = FontWeight.Bold,
                  fontSize = 13.sp,
                  color = TextDark
                )
                overview.availabilitySlots.forEach { slot ->
                  Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically
                  ) {
                    Column(Modifier.weight(1f)) {
                      Text(
                        text = "${slot.slotStartTime.take(16)} ➔ ${slot.slotEndTime.take(16)} • ${slot.bookedCount}/${slot.maxConcurrentCapacity}",
                        fontSize = 12.sp,
                        color = TextDark
                      )
                      Text(
                        text = if (slot.isBlocked) (if (isHindi) "रोका गया" else "Blocked") else (if (isHindi) "उपलब्ध" else "Available"),
                        fontSize = 11.sp,
                        color = if (slot.isBlocked) WarningAmber else SuccessGreen
                      )
                    }
                    OutlinedButton(
                      onClick = {
                        isSubmitting = true
                        coroutineScope.launch {
                          val res = marketplaceRepository.updateAvailabilitySlot(slot.id, !slot.isBlocked)
                          isSubmitting = false
                          when (res) {
                            is BackendApiResult.Success -> {
                              feedbackBanner = true to (if (isHindi) "स्लॉट स्थिति अपडेट हुई।" else "Slot status updated.")
                              refreshPartnerWorkspace()
                            }
                            is BackendApiResult.ApiError -> feedbackBanner = false to (if (isHindi) res.messageHi else res.messageEn)
                            is BackendApiResult.ValidationError -> feedbackBanner = false to (if (isHindi) res.messageHi else res.messageEn)
                            else -> Unit
                          }
                        }
                      },
                      enabled = !isSubmitting && (slot.bookedCount == 0 || slot.isBlocked),
                      modifier = Modifier.testTag("partner_toggle_slot_${slot.id}")
                    ) {
                      Text(if (slot.isBlocked) (if (isHindi) "खोलें" else "Unblock") else (if (isHindi) "रोकें" else "Block"))
                    }
                  }
                }
                if (overview.services.none { it.isActive && it.approvalStatus == "APPROVED" }) {
                  Text(
                    text = if (isHindi) "स्लॉट बनाने के लिए कम से कम एक सक्रिय और स्वीकृत सेवा आवश्यक है।" else "At least one active, approved service is required before creating slots.",
                    fontSize = 11.sp,
                    color = WarningAmber
                  )
                } else {
                  Text(
                    text = if (isHindi) "स्लॉट किस सेवा के लिए है? सेवा चुनें:" else "Select which service this slot belongs to:",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = TextDark
                  )
                  overview.services.filter { it.isActive && it.approvalStatus == "APPROVED" }.forEach { svc ->
                    Row(
                      verticalAlignment = Alignment.CenterVertically,
                      modifier = Modifier.fillMaxWidth().testTag("partner_slot_service_option_${svc.id}")
                    ) {
                      RadioButton(
                        selected = selectedSlotServiceId == svc.id,
                        onClick = { selectedSlotServiceId = svc.id },
                        enabled = !isSubmitting
                      )
                      Text(
                        text = if (isHindi) svc.serviceNameHi.ifBlank { svc.serviceNameEn } else svc.serviceNameEn,
                        fontSize = 12.sp,
                        color = TextDark
                      )
                    }
                  }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                  OutlinedTextField(
                    value = slotStartInput,
                    onValueChange = { slotStartInput = it },
                    label = { Text(if (isHindi) "प्रारंभ समय (ISO-8601)" else "Start ISO-8601", fontSize = 12.sp) },
                    placeholder = { Text("YYYY-MM-DDTHH:MM:00Z", fontSize = 11.sp) },
                    singleLine = true,
                    modifier = Modifier.weight(1f).testTag("partner_slot_start_input")
                  )
                  OutlinedTextField(
                    value = slotEndInput,
                    onValueChange = { slotEndInput = it },
                    label = { Text(if (isHindi) "समाप्ति समय (ISO-8601)" else "End ISO-8601", fontSize = 12.sp) },
                    placeholder = { Text("YYYY-MM-DDTHH:MM:00Z", fontSize = 11.sp) },
                    singleLine = true,
                    modifier = Modifier.weight(1f).testTag("partner_slot_end_input")
                  )
                }
                OutlinedButton(
                  onClick = {
                    val cleanStart = slotStartInput.trim()
                    val cleanEnd = slotEndInput.trim()
                    val selectedService = overview.services.firstOrNull { it.id == selectedSlotServiceId && it.isActive && it.approvalStatus == "APPROVED" }
                    if (selectedService == null) {
                      feedbackBanner = false to (if (isHindi) "कृपया स्लॉट के लिए स्वीकृत सेवा चुनें।" else "Please select an approved service for this slot.")
                      return@OutlinedButton
                    }
                    if (cleanStart.isBlank() || cleanEnd.isBlank()) {
                      feedbackBanner = false to (
                        if (isHindi)
                          "कृपया स्लॉट का प्रारंभ और समाप्ति समय (ISO-8601 प्रारूप में) दर्ज करें।"
                        else
                          "Please enter both slot start and end timestamps in ISO-8601 format."
                        )
                      return@OutlinedButton
                    }
                    isSubmitting = true
                    coroutineScope.launch {
                      val res = marketplaceRepository.createAvailabilitySlot(
                        CreatePartnerAvailabilitySlotInput(
                          serviceCatalogId = selectedService.id,
                          slotStartTime = cleanStart,
                          slotEndTime = cleanEnd,
                          maxConcurrentCapacity = slotCapacityInput.trim().toIntOrNull() ?: 1
                        )
                      )
                      isSubmitting = false
                      when (res) {
                        is BackendApiResult.Success -> {
                          feedbackBanner = true to (
                            if (isHindi) "उपलब्धता स्लॉट प्रकाशित किया गया।"
                            else "Availability slot published."
                            )
                          refreshPartnerWorkspace()
                        }
                        is BackendApiResult.ValidationError -> {
                          feedbackBanner = false to (if (isHindi) res.messageHi else res.messageEn)
                        }
                        is BackendApiResult.ApiError -> {
                          feedbackBanner = false to (if (isHindi) res.messageHi else res.messageEn)
                        }
                        else -> Unit
                      }
                    }
                  },
                  enabled = !isSubmitting && overview.services.any { it.isActive && it.approvalStatus == "APPROVED" } && selectedSlotServiceId != null,
                  modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
                    .testTag("partner_add_slot_btn")
                ) {
                  Text(if (isHindi) "उपलब्धता स्लॉट प्रकाशित करें" else "Publish Availability Slot", fontSize = 12.sp)
                }

                }

                if (!isLabPartner || selectedLabTab == "BOOKINGS") {
                // 5. Partner Booking Management (Accept/Reject, Start, Complete, Verify Patient OTP)
                HorizontalDivider(modifier = Modifier.padding(vertical = 4.dp))
                Text(
                  text = if (isHindi)
                    "5. आवंटित बुकिंग प्रबंधन और पूर्णता OTP सत्यापन"
                  else
                    "5. Assigned Bookings & 6-Digit Completion OTP Verification",
                  fontWeight = FontWeight.Bold,
                  fontSize = 13.sp,
                  color = TextDark
                )
                if (overview.bookings.isEmpty()) {
                  Text(
                    text = if (isHindi) "अभी कोई बुकिंग प्राप्त नहीं हुई है।" else "No bookings assigned yet.",
                    fontSize = 12.sp,
                    color = TextMuted
                  )
                }
                overview.bookings.forEach { b ->
                  Card(
                    shape = RoundedCornerShape(8.dp),
                    colors = CardDefaults.cardColors(containerColor = CardWhite),
                    modifier = Modifier.fillMaxWidth().testTag("partner_booking_card_${b.id}")
                  ) {
                    Column(
                      modifier = Modifier.padding(10.dp),
                      verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                      Text(
                        text = if (isHindi)
                          "#${b.id.take(8)} • ${partnerBookingStatusLabel(b.bookingStatus, isHindi)} • शुद्ध देय राशि (Net Receivable): ${BackendMarketplaceRepository.formatPaiseToInr(b.partnerNetPayablePaise, true)}"
                        else
                          "#${b.id.take(8)} • ${partnerBookingStatusLabel(b.bookingStatus, isHindi)} • Net Receivable: ${BackendMarketplaceRepository.formatPaiseToInr(b.partnerNetPayablePaise, true)}",
                        fontWeight = FontWeight.Bold,
                        fontSize = 12.sp,
                        color = TextDark
                      )
                      b.patientAddress?.let { addr ->
                        Text(
                          text = if (isHindi) "सेवा पता: $addr" else "Authorized Delivery Address: $addr",
                          fontSize = 12.sp,
                          color = TextDark
                        )
                      }

                      when (b.bookingStatus) {
                        "CONFIRMED" -> {
                          Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(
                              onClick = {
                                isSubmitting = true
                                coroutineScope.launch {
                                  val res = marketplaceRepository.respondToBooking(b.id, "ACCEPT")
                                  isSubmitting = false
                                  if (res is BackendApiResult.Success) {
                                    feedbackBanner = true to (
                                      if (isHindi) "बुकिंग स्वीकार की गई।" else "Booking accepted."
                                      )
                                    refreshPartnerWorkspace()
                                  } else if (res is BackendApiResult.ApiError) {
                                    feedbackBanner = false to (if (isHindi) res.messageHi else res.messageEn)
                                  }
                                }
                              },
                              enabled = !isSubmitting,
                              colors = ButtonDefaults.buttonColors(containerColor = SuccessGreen),
                              modifier = Modifier
                                .weight(1f)
                                .heightIn(min = 48.dp)
                                .testTag("partner_accept_booking_btn_${b.id}")
                            ) {
                              Text(if (isHindi) "स्वीकार करें" else "Accept", fontSize = 12.sp)
                            }
                            OutlinedButton(
                              onClick = {
                                isSubmitting = true
                                coroutineScope.launch {
                                  val res = marketplaceRepository.respondToBooking(
                                    b.id,
                                    "REJECT",
                                    "Schedule unavailable"
                                  )
                                  isSubmitting = false
                                  if (res is BackendApiResult.Success) {
                                    feedbackBanner = true to (
                                      if (isHindi) "बुकिंग अस्वीकार की गई।" else "Booking rejected."
                                      )
                                    refreshPartnerWorkspace()
                                  } else if (res is BackendApiResult.ApiError) {
                                    feedbackBanner = false to (if (isHindi) res.messageHi else res.messageEn)
                                  }
                                }
                              },
                              enabled = !isSubmitting,
                              modifier = Modifier
                                .weight(1f)
                                .heightIn(min = 48.dp)
                                .testTag("partner_reject_booking_btn_${b.id}")
                            ) {
                              Text(if (isHindi) "अस्वीकार करें" else "Reject", fontSize = 12.sp)
                            }
                          }
                        }
                        "PARTNER_ACCEPTED" -> {
                          Button(
                            onClick = {
                              isSubmitting = true
                              coroutineScope.launch {
                                val res = marketplaceRepository.startService(b.id)
                                isSubmitting = false
                                if (res is BackendApiResult.Success) {
                                  feedbackBanner = true to (
                                    if (isHindi) "सेवा प्रारंभ की गई (IN_PROGRESS)।" else "Service started (IN_PROGRESS)."
                                    )
                                  refreshPartnerWorkspace()
                                } else if (res is BackendApiResult.ApiError) {
                                  feedbackBanner = false to (if (isHindi) res.messageHi else res.messageEn)
                                }
                              }
                            },
                            enabled = !isSubmitting,
                            colors = ButtonDefaults.buttonColors(containerColor = StaffNavy),
                            modifier = Modifier
                              .fillMaxWidth()
                              .heightIn(min = 48.dp)
                              .testTag("partner_start_service_btn_${b.id}")
                          ) {
                            Text(if (isHindi) "सेवा प्रारंभ करें (Start Service)" else "Start Service", fontSize = 12.sp)
                          }
                        }
                        "IN_PROGRESS" -> {
                          Button(
                            onClick = {
                              isSubmitting = true
                              coroutineScope.launch {
                                val res = marketplaceRepository.markServiceCompleted(
                                  b.id,
                                  "Service completed according to clinical protocol"
                                )
                                isSubmitting = false
                                if (res is BackendApiResult.Success) {
                                  feedbackBanner = true to (
                                    if (isHindi)
                                      "सेवा पूर्ण चिह्नित की गई। अंतिम पुष्टि के लिए मरीज का 6-अंकीय OTP दर्ज करें।"
                                    else
                                      "Service marked completed. Enter 6-digit patient OTP to finalize."
                                    )
                                  refreshPartnerWorkspace()
                                } else if (res is BackendApiResult.ApiError) {
                                  feedbackBanner = false to (if (isHindi) res.messageHi else res.messageEn)
                                }
                              }
                            },
                            enabled = !isSubmitting,
                            colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
                            modifier = Modifier
                              .fillMaxWidth()
                              .heightIn(min = 48.dp)
                              .testTag("partner_mark_complete_btn_${b.id}")
                          ) {
                            Text(
                              if (isHindi) "सेवा पूर्ण चिह्नित करें (Generate Patient OTP)" else "Mark Service Completed",
                              fontSize = 12.sp
                            )
                          }
                        }
                        "SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION" -> {
                          val currentOtp = otpInputByBookingId[b.id] ?: ""
                          Row(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically
                          ) {
                            OutlinedTextField(
                              value = currentOtp,
                              onValueChange = { if (it.length <= 6) otpInputByBookingId = otpInputByBookingId + (b.id to it) },
                              label = { Text(if (isHindi) "मरीज का 6-अंकीय OTP" else "Patient 6-Digit OTP", fontSize = 12.sp) },
                              singleLine = true,
                              modifier = Modifier.weight(1f).testTag("partner_otp_input_${b.id}")
                            )
                            Button(
                              onClick = {
                                isSubmitting = true
                                coroutineScope.launch {
                                  val res = marketplaceRepository.confirmCompletionWithOtp(b.id, currentOtp)
                                  isSubmitting = false
                                  when (res) {
                                    is BackendApiResult.Success -> {
                                      feedbackBanner = true to (
                                        if (isHindi)
                                          "OTP सत्यापित! बुकिंग पूर्ण (COMPLETED) और सेटलमेंट कतार में जोड़ा गया।"
                                        else
                                          "OTP verified! Booking COMPLETED & settlement queued."
                                        )
                                      refreshPartnerWorkspace()
                                    }
                                    is BackendApiResult.ValidationError -> {
                                      feedbackBanner = false to (if (isHindi) res.messageHi else res.messageEn)
                                    }
                                    is BackendApiResult.ApiError -> {
                                      feedbackBanner = false to (if (isHindi) res.messageHi else res.messageEn)
                                    }
                                    else -> Unit
                                  }
                                }
                              },
                              enabled = !isSubmitting && currentOtp.length == 6,
                              colors = ButtonDefaults.buttonColors(containerColor = SuccessGreen),
                              modifier = Modifier
                                .heightIn(min = 48.dp)
                                .testTag("partner_verify_otp_btn_${b.id}")
                            ) {
                              Text(if (isHindi) "OTP सत्यापित करें" else "Verify OTP", fontSize = 12.sp)
                            }
                          }
                        }
                      }
                    }
                  }
                }

                PartnerMedicalRecordsSection(
                  partnerCategory = profile?.partnerCategory.orEmpty(),
                  isVerifiedApproved = profile?.verificationStatus == "VERIFIED_APPROVED",
                  isHindi = isHindi,
                  backendClient = backendClient
                )
                }

                if (!isLabPartner || selectedLabTab == "EARNINGS") {
                // 6. Payout Requests & Settlement Status
                HorizontalDivider(modifier = Modifier.padding(vertical = 4.dp))
                Text(
                  text = if (isHindi)
                    "6. सेटलमेंट लेजर और पेआउट अनुरोध (Settlements & Payouts)"
                  else
                    "6. Settlements & Payout Requests",
                  fontWeight = FontWeight.Bold,
                  fontSize = 13.sp,
                  color = TextDark
                )
                val eligibleSettlements = overview.settlements.filter { it.settlementStatus == "ELIGIBLE_FOR_PAYOUT" }
                val eligibleSumPaise = eligibleSettlements.sumOf { it.netPartnerReceivablePaise }
                Text(
                  text = if (isHindi)
                    "पेआउट योग्य राशि: ${BackendMarketplaceRepository.formatPaiseToInr(eligibleSumPaise, true)} (${eligibleSettlements.size} सेटलमेंट)"
                  else
                    "Eligible for Payout: ${BackendMarketplaceRepository.formatPaiseToInr(eligibleSumPaise, true)} (${eligibleSettlements.size} settlements)",
                  fontSize = 12.sp,
                  fontWeight = FontWeight.SemiBold,
                  color = TealDark
                )
                overview.payoutRequests.forEach { pr ->
                  Text(
                    text = if (isHindi)
                      "पेआउट (Payout) #${pr.id.take(8)}: शुद्ध राशि ${BackendMarketplaceRepository.formatPaiseToInr(pr.netDisbursedPaise, true)} • स्थिति: ${pr.payoutStatus}"
                    else
                      "Payout #${pr.id.take(8)}: Net ${BackendMarketplaceRepository.formatPaiseToInr(pr.netDisbursedPaise, true)} • Status: ${pr.payoutStatus}",
                    fontSize = 12.sp,
                    color = TextDark,
                    modifier = Modifier.testTag("partner_payout_request_row_${pr.id}")
                  )
                }
                val verifiedPayoutAccount = overview.payoutAccounts.firstOrNull {
                  it.payoutMethod == "UPI_VPA" && it.verificationStatus == "VERIFIED"
                }
                if (verifiedPayoutAccount != null && eligibleSumPaise > 0L) {
                  Button(
                    onClick = {
                      isSubmitting = true
                      coroutineScope.launch {
                        val res = marketplaceRepository.createPayoutRequest(
                          payoutAccountId = verifiedPayoutAccount.id,
                          partnerNotes = "Requested from Android Partner Console"
                        )
                        isSubmitting = false
                        if (res is BackendApiResult.Success) {
                          feedbackBanner = true to (
                            if (isHindi)
                              "पेआउट अनुरोध बनाया गया (#${res.data.id.take(8)}): ${BackendMarketplaceRepository.formatPaiseToInr(res.data.netDisbursedPaise, true)}"
                            else
                              "Payout request created (#${res.data.id.take(8)}): ${BackendMarketplaceRepository.formatPaiseToInr(res.data.netDisbursedPaise, true)}"
                            )
                          refreshPartnerWorkspace()
                        } else if (res is BackendApiResult.ApiError) {
                          feedbackBanner = false to (if (isHindi) res.messageHi else res.messageEn)
                        }
                      }
                    },
                    enabled = !isSubmitting,
                    colors = ButtonDefaults.buttonColors(containerColor = StaffNavy),
                    modifier = Modifier
                      .fillMaxWidth()
                      .heightIn(min = 48.dp)
                      .testTag("partner_request_payout_btn")
                  ) {
                    Text(
                      if (isHindi) "पेआउट अनुरोध भेजें (Request Payout)" else "Request Payout Settlement",
                      fontSize = 12.sp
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
}
