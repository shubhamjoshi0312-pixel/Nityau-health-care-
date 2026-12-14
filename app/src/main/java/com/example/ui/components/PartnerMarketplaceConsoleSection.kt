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
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.data.remote.*
import com.example.ui.theme.*
import kotlinx.coroutines.launch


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
  "UPI_VPA" -> if (isHindi) "UPI ID" else "UPI ID"
  "BANK_IMPS_NEFT" -> if (isHindi) "बैंक ट्रांसफर" else "Bank transfer"
  else -> if (isHindi) "भुगतान तरीका" else "Payout method"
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

/**
 * Partner Marketplace Console Section (Day 2 / Checkpoint 4.5-B1).
 *
 * Allows authenticated healthcare partners (Doctors, Labs, Nurses, GDA, Physiotherapists,
 * Phlebotomists, ICU/Critical Care Nurses, Pharmacies, Delivery Partners, and Hospitals) to:
 * 1. Register & inspect Partner Profile and Verification Status (`VERIFIED_APPROVED`).
 * 2. Register masked Payout Accounts (`BANK_IMPS_NEFT` / `UPI_VPA`).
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
  val isServerSessionActive = backendClient.isBackendConfigured && backendClient.hasActiveSessionToken()

  var workspaceState by remember(isServerSessionActive) {
    mutableStateOf<RemoteResourceState<RemotePartnerWorkspaceOverviewDto>>(
      if (!isServerSessionActive) {
        RemoteResourceState.OfflineLocalOnly(
          noticeEn = "Local Offline / Sandbox Mode: Sign in with a server-authenticated partner account to manage your Partner Marketplace profile, catalog, slots, bookings, and payouts.",
          noticeHi = "लोकल ऑफ़लाइन / सैंडबॉक्स मोड: अपना पार्टनर प्रोफ़ाइल, सेवा कैटलॉग, स्लॉट, बुकिंग और पेआउट प्रबंधित करने के लिए सर्वर-प्रमाणित पार्टनर खाते से लॉगिन करें।"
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
  var deliveryModeInput by remember { mutableStateOf("HOME_VISIT") }
  var durationMinutesInput by remember { mutableStateOf("") }
  var basePricePaiseInput by remember { mutableStateOf("") }
  var homeVisitFeePaiseInput by remember { mutableStateOf("") }

  // Central Lab Master state; prices are blank until the laboratory enters its own values.
  var labMasterLibrary by remember { mutableStateOf<RemotePartnerLabMasterLibraryDto?>(null) }
  var isLabMasterLoading by remember { mutableStateOf(false) }
  var labMasterError by remember { mutableStateOf<String?>(null) }
  var labBasePricePaiseByCode by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
  var labHomeFeePaiseByCode by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
  var labHomeCollectionByCode by remember { mutableStateOf<Map<String, Boolean>>(emptyMap()) }

  // Availability Slot Form State (strictly empty initial values)
  var slotStartInput by remember { mutableStateOf("") }
  var slotEndInput by remember { mutableStateOf("") }
  var slotCapacityInput by remember { mutableStateOf("") }

  // Booking OTP Input Map
  var otpInputByBookingId by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
  var feedbackBanner by remember { mutableStateOf<Pair<Boolean, String>?>(null) }
  var isSubmitting by remember { mutableStateOf(false) }
  var isUpdatingDoctorAvailability by remember { mutableStateOf(false) }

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

  fun refreshLabMasterLibrary() {
    if (!isServerSessionActive || (!staffRole.uppercase().contains("LAB") && !staffRole.uppercase().contains("HOSPITAL"))) return
    coroutineScope.launch {
      isLabMasterLoading = true
      labMasterError = null
      when (val result = marketplaceRepository.getPartnerLabMasterTestLibrary()) {
        is BackendApiResult.Success -> {
          labMasterLibrary = result.data
          val base = labBasePricePaiseByCode.toMutableMap()
          val fees = labHomeFeePaiseByCode.toMutableMap()
          val home = labHomeCollectionByCode.toMutableMap()
          result.data.items.forEach { item ->
            val config = item.labConfiguration
            if (!base.containsKey(item.testCode)) {
              base[item.testCode] = config?.basePricePaise?.takeIf { it >= 100L }?.toString() ?: ""
            }
            if (!fees.containsKey(item.testCode)) {
              fees[item.testCode] = config?.homeVisitFeePaise?.toString() ?: ""
            }
            if (!home.containsKey(item.testCode)) {
              home[item.testCode] = config?.homeCollectionAvailable ?: false
            }
          }
          labBasePricePaiseByCode = base
          labHomeFeePaiseByCode = fees
          labHomeCollectionByCode = home
        }
        is BackendApiResult.Unauthorized -> {
          labMasterError = if (isHindi) result.messageHi else result.messageEn
          onSessionExpired()
        }
        is BackendApiResult.ValidationError -> labMasterError = if (isHindi) result.messageHi else result.messageEn
        is BackendApiResult.ApiError -> labMasterError = if (isHindi) result.messageHi else result.messageEn
        is BackendApiResult.NetworkError -> labMasterError = if (isHindi) result.messageHi else result.messageEn
        is BackendApiResult.OfflineMode -> labMasterError = if (isHindi) result.messageHi else result.messageEn
      }
      isLabMasterLoading = false
    }
  }

  fun updateDoctorAvailability(nextAcceptingBookings: Boolean) {
    if (isUpdatingDoctorAvailability) return
    isUpdatingDoctorAvailability = true
    coroutineScope.launch {
      when (val result = marketplaceRepository.updatePartnerAvailability(nextAcceptingBookings)) {
        is BackendApiResult.Success -> {
          feedbackBanner = true to if (isHindi) {
            if (nextAcceptingBookings) "आप अब नई कंसल्टेशन बुकिंग स्वीकार कर रहे हैं।"
            else "नई बुकिंग रोक दी गई हैं; पहले से तय अपॉइंटमेंट बनी रहेंगी।"
          } else {
            if (nextAcceptingBookings) "You are now accepting new consultation bookings."
            else "New bookings are paused; existing confirmed appointments remain unchanged."
          }
          refreshPartnerWorkspace()
        }
        is BackendApiResult.Unauthorized -> {
          feedbackBanner = false to if (isHindi) result.messageHi else result.messageEn
          onSessionExpired()
        }
        is BackendApiResult.ValidationError -> {
          feedbackBanner = false to if (isHindi) result.messageHi else result.messageEn
        }
        is BackendApiResult.ApiError -> {
          feedbackBanner = false to if (isHindi) result.messageHi else result.messageEn
        }
        is BackendApiResult.NetworkError -> {
          feedbackBanner = false to if (isHindi) result.messageHi else result.messageEn
        }
        is BackendApiResult.OfflineMode -> {
          feedbackBanner = false to if (isHindi) result.messageHi else result.messageEn
        }
      }
      isUpdatingDoctorAvailability = false
    }
  }

  LaunchedEffect(isServerSessionActive) {
    if (isServerSessionActive) {
      refreshPartnerWorkspace()
      refreshLabMasterLibrary()
    } else {
      marketplaceRepository.clearMarketplaceState()
      labMasterLibrary = null
      labMasterError = null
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
              "प्रोफ़ाइल सत्यापन, सेवा मूल्य (Paise), स्लॉट, बुकिंग OTP व पेआउट ($staffRole)"
            else
              "Partner Verification, Service Catalog (Paise), Slots, Booking OTP & Payouts ($staffRole)",
            fontSize = 12.sp,
            color = TextMuted
          )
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

                if (profile.partnerCategory == "DOCTOR" && profile.verificationStatus == "VERIFIED_APPROVED") {
                  Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                  ) {
                    Column(modifier = Modifier.weight(1f)) {
                      Text(
                        text = if (profile.isAcceptingBookings)
                          (if (isHindi) "ऑनलाइन • नई बुकिंग चालू" else "ONLINE • Accepting bookings")
                        else
                          (if (isHindi) "ऑफलाइन • नई बुकिंग बंद" else "OFFLINE • Bookings paused"),
                        fontWeight = FontWeight.Bold,
                        fontSize = 12.sp,
                        color = if (profile.isAcceptingBookings) SuccessGreen else WarningAmber
                      )
                      Text(
                        text = if (isHindi)
                          "ऑनलाइन रहने पर नई कंसल्टेशन बुकिंग आ सकती हैं। पहले से तय अपॉइंटमेंट प्रभावित नहीं होंगी।"
                        else
                          "Online accepts new consultation bookings. Existing confirmed appointments are not cancelled.",
                        fontSize = 11.sp,
                        color = TextMuted
                      )
                    }
                    Button(
                      onClick = { updateDoctorAvailability(!profile.isAcceptingBookings) },
                      enabled = !isUpdatingDoctorAvailability,
                      modifier = Modifier.testTag("doctor_availability_toggle")
                    ) {
                      Text(
                        text = if (isUpdatingDoctorAvailability)
                          (if (isHindi) "बदल रहा है…" else "Updating…")
                        else if (profile.isAcceptingBookings)
                          (if (isHindi) "ऑफलाइन जाएँ" else "Go Offline")
                        else
                          (if (isHindi) "ऑनलाइन जाएँ" else "Go Online"),
                        fontSize = 12.sp
                      )
                    }
                  }
                }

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
                      val cleanBeneficiary = beneficiaryNameInput.trim().ifBlank { profile.displayName.trim() }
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

                if (profile.partnerCategory == "LABORATORY" || profile.partnerCategory == "HOSPITAL_PARTNER") {
                  HorizontalDivider(modifier = Modifier.padding(vertical = 4.dp))
                  Text(
                    text = if (isHindi) if (profile.partnerCategory == "HOSPITAL_PARTNER") "3. साझा डायग्नोस्टिक टेस्ट मास्टर कैटलॉग" else "3. साझा लैब टेस्ट मास्टर कैटलॉग" else if (profile.partnerCategory == "HOSPITAL_PARTNER") "3. Shared Diagnostic Test Master Catalogue" else "3. Shared Lab Test Master Catalogue",
                    fontWeight = FontWeight.Bold,
                    fontSize = 13.sp,
                    color = TextDark
                  )
                  Text(
                    text = if (isHindi)
                      "केवल वही जाँच चुनें जो आपका केंद्र वास्तव में करता है। अपनी वास्तविक कीमत Paise में भरें। कोई सुझाई हुई कीमत स्वतः नहीं भरी जाती।"
                    else
                      "Select only tests your facility actually performs. Enter your actual price in paise. No suggested price is pre-filled.",
                    fontSize = 11.sp,
                    color = TextMuted
                  )
                  Text(
                    text = if (isHindi)
                      "Reference range केवल जानकारी के लिए है; यह लैब की विधि और Clinical Review के अनुसार सत्यापित होना चाहिए।"
                    else
                      "Reference ranges are informational only and must be validated for your facility method and clinical review.",
                    fontSize = 11.sp,
                    color = WarningAmber
                  )
                  if (profile.verificationStatus != "VERIFIED_APPROVED") {
                    Text(
                      text = if (isHindi) "टेस्ट चुनने और कीमत जमा करने से पहले Owner Verification आवश्यक है।" else "Owner verification is required before you can submit test selections and prices.",
                      fontSize = 11.sp,
                      color = WarningAmber
                    )
                  }
                  if (isLabMasterLoading) {
                    LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                  }
                  labMasterError?.let { error ->
                    Text(error, color = EmergencyRed, fontSize = 11.sp)
                  }
                  Text(
                    text = if (isHindi)
                      "कुल जाँच: ${labMasterLibrary?.totalMasterTestsCount ?: 0} • आपके केंद्र द्वारा चुनी गई: ${labMasterLibrary?.selectedByLabCount ?: 0}"
                    else
                      "Total tests: ${labMasterLibrary?.totalMasterTestsCount ?: 0} • Selected by your facility: ${labMasterLibrary?.selectedByLabCount ?: 0}",
                    fontSize = 11.sp,
                    color = TextMuted
                  )
                  OutlinedButton(
                    onClick = { refreshLabMasterLibrary() },
                    enabled = !isLabMasterLoading,
                    modifier = Modifier.fillMaxWidth().testTag("lab_master_refresh")
                  ) {
                    Text(if (isHindi) "टेस्ट सूची Refresh करें" else "Refresh Test Library")
                  }
                  labMasterLibrary?.items?.forEach { test ->
                    val config = test.labConfiguration
                    val baseText = labBasePricePaiseByCode[test.testCode] ?: ""
                    val feeText = labHomeFeePaiseByCode[test.testCode] ?: ""
                    val homeEnabled = labHomeCollectionByCode[test.testCode] ?: false
                    Card(
                      modifier = Modifier.fillMaxWidth().testTag("lab_master_test_${test.testCode}"),
                      colors = CardDefaults.cardColors(containerColor = SurfaceBackground),
                      border = BorderStroke(1.dp, BorderMuted),
                      shape = RoundedCornerShape(10.dp)
                    ) {
                      Column(
                        modifier = Modifier.padding(10.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                      ) {
                        Text(
                          text = if (isHindi) test.hindiName.ifBlank { test.englishName } else test.englishName,
                          fontWeight = FontWeight.Bold,
                          fontSize = 12.sp,
                          color = TextDark
                        )
                        Text(
                          text = "${test.testCode} • ${test.category} • ${test.itemType}",
                          fontSize = 10.sp,
                          color = TextMuted
                        )
                        Text(
                          text = if (isHindi) "नमूना: ${test.sampleType}" else "Specimen: ${test.sampleType}",
                          fontSize = 10.sp,
                          color = TextDark
                        )
                        Text(
                          text = if (isHindi) test.preparationInstructionsHindi else test.preparationInstructions,
                          fontSize = 10.sp,
                          color = TextMuted
                        )
                        Text(
                          text = if (isHindi) "संदर्भ जानकारी (जाँच विधि से सत्यापित करें): ${test.referenceRangeSummary}" else "Reference information (validate for your testing method): ${test.referenceRangeSummary}",
                          fontSize = 10.sp,
                          color = TextMuted
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                          OutlinedTextField(
                            value = baseText,
                            onValueChange = { value ->
                              labBasePricePaiseByCode = labBasePricePaiseByCode + (test.testCode to value.filter(Char::isDigit).take(9))
                            },
                            label = { Text(if (isHindi) "मूल्य (Paise) *" else "Base Price (Paise) *", fontSize = 10.sp) },
                            singleLine = true,
                            modifier = Modifier.weight(1f).testTag("lab_master_price_${test.testCode}")
                          )
                          OutlinedTextField(
                            value = feeText,
                            onValueChange = { value ->
                              labHomeFeePaiseByCode = labHomeFeePaiseByCode + (test.testCode to value.filter(Char::isDigit).take(9))
                            },
                            label = { Text(if (isHindi) "होम कलेक्शन शुल्क (Paise)" else "Home Collection Fee (Paise)", fontSize = 10.sp) },
                            singleLine = true,
                            enabled = test.homeCollectionSupported && homeEnabled,
                            modifier = Modifier.weight(1f).testTag("lab_master_home_fee_${test.testCode}")
                          )
                        }
                        Row(verticalAlignment = Alignment.CenterVertically) {
                          Text(
                            text = if (isHindi) "घर से सैंपल कलेक्शन" else "Home sample collection",
                            modifier = Modifier.weight(1f),
                            fontSize = 11.sp,
                            color = TextDark
                          )
                          Switch(
                            checked = homeEnabled,
                            onCheckedChange = { checked ->
                              labHomeCollectionByCode = labHomeCollectionByCode + (test.testCode to checked)
                              if (!checked) labHomeFeePaiseByCode = labHomeFeePaiseByCode + (test.testCode to "0")
                            },
                            enabled = test.homeCollectionSupported && profile.verificationStatus == "VERIFIED_APPROVED"
                          )
                        }
                        Text(
                          text = partnerServiceApprovalLabel(config?.approvalStatus, isHindi),
                          fontSize = 10.sp,
                          color = if (config?.approvalStatus == "APPROVED") SuccessGreen else WarningAmber
                        )
                        val pricePaise = baseText.toLongOrNull()
                        val feePaise = feeText.toLongOrNull()
                        val isBasePriceValid = pricePaise != null && pricePaise in 100L..50_000_000L
                        val isHomeFeeValid = !homeEnabled ||
                          (feePaise != null && feePaise in 0L..5_000_000L && test.homeCollectionSupported)
                        if (pricePaise != null && pricePaise > 50_000_000L) {
                          Text(if (isHindi) "अधिकतम टेस्ट मूल्य ₹5,00,000 है।" else "Maximum diagnostic test price is ₹5,00,000.", fontSize = 10.sp, color = EmergencyRed)
                        }
                        if (homeEnabled && feePaise != null && feePaise > 5_000_000L) {
                          Text(if (isHindi) "अधिकतम होम कलेक्शन शुल्क ₹50,000 है।" else "Maximum home collection fee is ₹50,000.", fontSize = 10.sp, color = EmergencyRed)
                        }
                        val canSubmit = profile.verificationStatus == "VERIFIED_APPROVED" &&
                          !isSubmitting && isBasePriceValid && isHomeFeeValid
                        OutlinedButton(
                          onClick = {
                            val input = LabMasterTestSelectionInput(
                              testCode = test.testCode,
                              basePricePaise = pricePaise ?: 0L,
                              homeCollectionAvailable = homeEnabled,
                              homeVisitFeePaise = if (homeEnabled) feePaise ?: 0L else 0L,
                              turnaroundHours = test.defaultTurnaroundHours,
                              durationMinutes = test.defaultDurationMinutes,
                              isEnabled = config?.isEnabled ?: true,
                              // Omit custom instructions here: preserve partner-edited instructions on updates; backend supplies master defaults on first selection.
                            )
                            isSubmitting = true
                            coroutineScope.launch {
                              val result = if (config?.isSelectedByLab == true) {
                                marketplaceRepository.updateLabMasterTest(input)
                              } else {
                                marketplaceRepository.selectLabMasterTest(input)
                              }
                              isSubmitting = false
                              when (result) {
                                is BackendApiResult.Success -> {
                                  feedbackBanner = true to if (isHindi) "जाँच Admin/Clinical Review के लिए भेजी गई।" else "Test submitted for Admin/Clinical review."
                                  refreshLabMasterLibrary()
                                  refreshPartnerWorkspace()
                                }
                                is BackendApiResult.Unauthorized -> {
                                  feedbackBanner = false to if (isHindi) result.messageHi else result.messageEn
                                  onSessionExpired()
                                }
                                is BackendApiResult.ValidationError -> feedbackBanner = false to if (isHindi) result.messageHi else result.messageEn
                                is BackendApiResult.ApiError -> feedbackBanner = false to if (isHindi) result.messageHi else result.messageEn
                                is BackendApiResult.NetworkError -> feedbackBanner = false to if (isHindi) result.messageHi else result.messageEn
                                is BackendApiResult.OfflineMode -> feedbackBanner = false to if (isHindi) result.messageHi else result.messageEn
                              }
                            }
                          },
                          enabled = canSubmit,
                          modifier = Modifier.fillMaxWidth().testTag("lab_master_submit_${test.testCode}")
                        ) {
                          Text(
                            text = if (config?.isSelectedByLab == true) {
                              if (isHindi) "अपडेट करें और Review भेजें" else "Update & Submit for Review"
                            } else {
                              if (isHindi) "केंद्र में जोड़ें और Review भेजें" else "Add to Facility & Submit for Review"
                            },
                            fontSize = 11.sp
                          )
                        }
                      }
                    }
                  }
                }

                if (profile.partnerCategory != "LABORATORY") {
                  // 3. Service Catalog & Integer-Paise Pricing Management
                  HorizontalDivider(modifier = Modifier.padding(vertical = 4.dp))
                Text(
                  text = if (isHindi)
                    "3. सेवा कैटलॉग और मूल्य प्रबंधन (Integer Paise)"
                  else
                    "3. Service Catalog & Integer-Paise Pricing",
                  fontWeight = FontWeight.Bold,
                  fontSize = 13.sp,
                  color = TextDark
                )
                overview.services.forEach { svc ->
                  Text(
                    text = if (isHindi)
                      "${svc.serviceCode}: ${svc.serviceNameHi.ifBlank { svc.serviceNameEn }} • मूल शुल्क (Base): ${BackendMarketplaceRepository.formatPaiseToInr(svc.basePricePaise, true)} • विज़िट (Visit): ${BackendMarketplaceRepository.formatPaiseToInr(svc.homeVisitFeePaise)} • ${partnerServiceApprovalLabel(svc.approvalStatus, true)}"
                    else
                      "${svc.serviceCode}: ${svc.serviceNameEn} • Base: ${BackendMarketplaceRepository.formatPaiseToInr(svc.basePricePaise, true)} • Visit: ${BackendMarketplaceRepository.formatPaiseToInr(svc.homeVisitFeePaise)} • ${partnerServiceApprovalLabel(svc.approvalStatus, false)}",
                    fontSize = 12.sp,
                    color = TextDark,
                    modifier = Modifier.testTag("partner_service_row_${svc.id}")
                  )
                }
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
                OutlinedButton(
                  onClick = {
                    val cleanCode = serviceCodeInput.trim()
                    val basePaise = basePricePaiseInput.trim().toLongOrNull()
                    if (cleanCode.isBlank() || basePaise == null || basePaise <= 0L) {
                      feedbackBanner = false to (
                        if (isHindi)
                          "कृपया सेवा कोड और वैध धनात्मक मूल्य (Paise में) दर्ज करें।"
                        else
                          "Please enter a service code and a valid positive base price in integer paise."
                        )
                      return@OutlinedButton
                    }
                    val resolvedNameEn = serviceNameEnInput.trim().ifBlank { cleanCode }
                    val resolvedNameHi = serviceNameHiInput.trim().ifBlank { resolvedNameEn }
                    val visitPaise = homeVisitFeePaiseInput.trim().toLongOrNull() ?: 0L
                    val durMins = durationMinutesInput.trim().toIntOrNull() ?: 30
                    isSubmitting = true
                    coroutineScope.launch {
                      val res = marketplaceRepository.createServiceCatalogItem(
                        CreatePartnerServiceCatalogInput(
                          serviceCode = cleanCode,
                          serviceNameEn = resolvedNameEn,
                          serviceNameHi = resolvedNameHi,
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
                              "सेवा '${res.data.serviceCode}' बनाई गई (${BackendMarketplaceRepository.formatPaiseToInr(res.data.basePricePaise, true)})।"
                            else
                              "Service '${res.data.serviceCode}' created (${BackendMarketplaceRepository.formatPaiseToInr(res.data.basePricePaise, true)})."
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
                    .testTag("partner_add_service_btn")
                ) {
                  Text(if (isHindi) "नई सेवा जोड़ें (Add Service)" else "Add Service to Catalog", fontSize = 12.sp)
                }

                }

                // 4. Availability Slot Management
                HorizontalDivider(modifier = Modifier.padding(vertical = 4.dp))
                Text(
                  text = if (isHindi) "4. उपलब्धता समय स्लॉट (Availability Slots)" else "4. Availability Slots",
                  fontWeight = FontWeight.Bold,
                  fontSize = 13.sp,
                  color = TextDark
                )
                overview.availabilitySlots.forEach { slot ->
                  Text(
                    text = if (isHindi)
                      "${slot.slotStartTime.take(16)} ➔ ${slot.slotEndTime.take(16)} • बुक किए गए (Booked): ${slot.bookedCount}/${slot.maxConcurrentCapacity}"
                    else
                      "${slot.slotStartTime.take(16)} ➔ ${slot.slotEndTime.take(16)} • Booked: ${slot.bookedCount}/${slot.maxConcurrentCapacity}",
                    fontSize = 12.sp,
                    color = TextDark
                  )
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
                          serviceCatalogId = overview.services.firstOrNull()?.id,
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
                  enabled = !isSubmitting,
                  modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
                    .testTag("partner_add_slot_btn")
                ) {
                  Text(if (isHindi) "उपलब्धता स्लॉट प्रकाशित करें" else "Publish Availability Slot", fontSize = 12.sp)
                }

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
                          "#${b.id.take(8)} • ${partnerBookingStatusLabel(b.bookingStatus, true)} • शुद्ध देय राशि (Net Receivable): ${BackendMarketplaceRepository.formatPaiseToInr(b.partnerNetPayablePaise, true)}"
                        else
                          "#${b.id.take(8)} • ${partnerBookingStatusLabel(b.bookingStatus, false)} • Net Receivable: ${BackendMarketplaceRepository.formatPaiseToInr(b.partnerNetPayablePaise, true)}",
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
                val verifiedPayoutAccount = overview.payoutAccounts.firstOrNull { it.verificationStatus == "VERIFIED" }
                  ?: overview.payoutAccounts.firstOrNull()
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

                PartnerMedicalRecordsSection(
                  partnerCategory = profile.partnerCategory,
                  isVerifiedApproved = profile.verificationStatus == "VERIFIED_APPROVED",
                  isHindi = isHindi,
                  backendClient = backendClient
                )
              }
            }
          }
        }
      }
    }
  }
}
