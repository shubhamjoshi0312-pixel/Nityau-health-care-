package com.example.ui.components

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

  // Partner Profile Registration Form State
  var displayNameInput by remember { mutableStateOf("NityaAyu Verified Partner Clinic") }
  var registrationNumberInput by remember { mutableStateOf("REG-2026-1001") }
  var licenseAuthorityInput by remember { mutableStateOf("State Medical / Nursing Council") }
  var licenseExpiryInput by remember { mutableStateOf("2028-12-31T00:00:00.000Z") }
  var cityInput by remember { mutableStateOf("Todabhim") }
  var pincodeInput by remember { mutableStateOf("321611") }

  // Payout Account Form State
  var beneficiaryNameInput by remember { mutableStateOf("NityaAyu Partner Settlement A/C") }
  var accountNumberInput by remember { mutableStateOf("918273645512") }
  var ifscInput by remember { mutableStateOf("HDFC0001234") }

  // Service Catalog Form State
  var serviceCodeInput by remember { mutableStateOf("HOME_CONSULT_01") }
  var serviceNameEnInput by remember { mutableStateOf("Home Clinical Consultation") }
  var serviceNameHiInput by remember { mutableStateOf("घर पर क्लिनिकल परामर्श") }
  var deliveryModeInput by remember { mutableStateOf("HOME_VISIT") }
  var durationMinutesInput by remember { mutableStateOf("45") }
  var basePricePaiseInput by remember { mutableStateOf("50000") }
  var homeVisitFeePaiseInput by remember { mutableStateOf("10000") }

  // Availability Slot Form State
  var slotStartInput by remember { mutableStateOf("2027-09-15T09:00:00.000Z") }
  var slotEndInput by remember { mutableStateOf("2027-09-15T10:00:00.000Z") }
  var slotCapacityInput by remember { mutableStateOf("1") }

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

  Card(
    shape = RoundedCornerShape(14.dp),
    colors = CardDefaults.cardColors(containerColor = CardWhite),
    elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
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
              "प्रोफ़ाइल सत्यापन, सेवा मूल्य (Paise), स्लॉट, बुकिंग OTP व पेआउट"
            else
              "Partner Verification, Service Catalog (Paise), Slots, Booking OTP & Payouts ($staffRole)",
            fontSize = 11.sp,
            color = TextMuted
          )
        }
        if (isServerSessionActive) {
          IconButton(
            onClick = { refreshPartnerWorkspace() },
            modifier = Modifier.testTag("partner_marketplace_refresh_btn")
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
                modifier = Modifier.testTag("partner_marketplace_retry_btn")
              ) {
                Text(if (isHindi) "पुनः प्रयास करें" else "Retry", fontSize = 11.sp)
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
                    "आपका पार्टनर प्रोफ़ाइल अभी पंजीकृत नहीं है। कृपया सत्यापन के लिए विवरण जमा करें:"
                  else
                    "No Partner Profile registered yet. Submit your credentials for Admin verification:",
                  fontSize = 11.sp,
                  color = TextMuted
                )
                OutlinedTextField(
                  value = displayNameInput,
                  onValueChange = { displayNameInput = it },
                  label = { Text(if (isHindi) "क्लिनिक / पार्टनर का नाम" else "Partner Display Name", fontSize = 11.sp) },
                  singleLine = true,
                  modifier = Modifier.fillMaxWidth().testTag("partner_display_name_input")
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                  OutlinedTextField(
                    value = registrationNumberInput,
                    onValueChange = { registrationNumberInput = it },
                    label = { Text(if (isHindi) "लाइसेंस / पंजीकरण संख्या" else "Registration No.", fontSize = 11.sp) },
                    singleLine = true,
                    modifier = Modifier.weight(1f).testTag("partner_reg_number_input")
                  )
                  OutlinedTextField(
                    value = pincodeInput,
                    onValueChange = { if (it.length <= 6) pincodeInput = it },
                    label = { Text(if (isHindi) "6-अंक पिनकोड" else "Service PIN", fontSize = 11.sp) },
                    singleLine = true,
                    modifier = Modifier.weight(0.8f).testTag("partner_pincode_input")
                  )
                }
                Button(
                  onClick = {
                    isSubmitting = true
                    coroutineScope.launch {
                      val res = marketplaceRepository.registerPartnerProfile(
                        RegisterPartnerProfileInput(
                          displayName = displayNameInput,
                          registrationNumber = registrationNumberInput,
                          licenseAuthority = licenseAuthorityInput,
                          licenseExpiryDate = licenseExpiryInput,
                          serviceCity = cityInput,
                          servicePincode = pincodeInput,
                          submitForVerification = true
                        )
                      )
                      isSubmitting = false
                      when (res) {
                        is BackendApiResult.Success -> {
                          feedbackBanner = true to (
                            if (isHindi) "पार्टनर प्रोफ़ाइल सत्यापन के लिए जमा किया गया (${res.data.verificationStatus})।"
                            else "Partner profile submitted for verification (${res.data.verificationStatus})."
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
                  modifier = Modifier.fillMaxWidth().testTag("partner_register_profile_btn")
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
                      text = "Reg: ${profile.registrationNumber} • ${profile.serviceCity} - ${profile.servicePincode}",
                      fontSize = 11.sp,
                      color = TextMuted
                    )
                  }
                  StatusPill(
                    text = profile.verificationStatus,
                    bg = if (profile.verificationStatus == "VERIFIED_APPROVED") SuccessLight else WarningLight,
                    textColor = if (profile.verificationStatus == "VERIFIED_APPROVED") SuccessGreen else WarningAmber
                  )
                }

                // 2. Payout Account Registration
                HorizontalDivider(modifier = Modifier.padding(vertical = 4.dp))
                Text(
                  text = if (isHindi) "2. पेआउट बैंक खाता (Masked Payout Accounts)" else "2. Masked Payout Accounts",
                  fontWeight = FontWeight.Bold,
                  fontSize = 13.sp,
                  color = TextDark
                )
                overview.payoutAccounts.forEach { acc ->
                  Text(
                    text = "${acc.beneficiaryName} • ${acc.maskedAccountDisplay} • ${acc.verificationStatus}",
                    fontSize = 11.sp,
                    color = TextDark,
                    modifier = Modifier.testTag("partner_payout_account_row_${acc.id}")
                  )
                }
                if (overview.payoutAccounts.isEmpty()) {
                  Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                      value = accountNumberInput,
                      onValueChange = { accountNumberInput = it },
                      label = { Text(if (isHindi) "बैंक खाता संख्या" else "Bank Account No.", fontSize = 11.sp) },
                      singleLine = true,
                      modifier = Modifier.weight(1f).testTag("partner_bank_account_input")
                    )
                    OutlinedTextField(
                      value = ifscInput,
                      onValueChange = { ifscInput = it },
                      label = { Text("IFSC", fontSize = 11.sp) },
                      singleLine = true,
                      modifier = Modifier.weight(0.8f).testTag("partner_ifsc_input")
                    )
                  }
                  OutlinedButton(
                    onClick = {
                      isSubmitting = true
                      coroutineScope.launch {
                        val res = marketplaceRepository.createPayoutAccount(
                          CreatePartnerPayoutAccountInput(
                            payoutMethod = "BANK_IMPS_NEFT",
                            beneficiaryName = beneficiaryNameInput,
                            accountNumber = accountNumberInput,
                            ifscCode = ifscInput
                          )
                        )
                        isSubmitting = false
                        if (res is BackendApiResult.Success) {
                          feedbackBanner = true to "Payout account added (${res.data.maskedAccountDisplay})."
                          refreshPartnerWorkspace()
                        } else if (res is BackendApiResult.ApiError) {
                          feedbackBanner = false to res.messageEn
                        }
                      }
                    },
                    enabled = !isSubmitting,
                    modifier = Modifier.fillMaxWidth().testTag("partner_add_payout_account_btn")
                  ) {
                    Text(if (isHindi) "पेआउट खाता जोड़ें" else "Add Payout Account", fontSize = 11.sp)
                  }
                }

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
                    text = "${svc.serviceCode}: ${svc.serviceNameEn} • Base: ${BackendMarketplaceRepository.formatPaiseToInr(svc.basePricePaise, true)} • Visit: ${BackendMarketplaceRepository.formatPaiseToInr(svc.homeVisitFeePaise)} • [${svc.approvalStatus}]",
                    fontSize = 11.sp,
                    color = TextDark,
                    modifier = Modifier.testTag("partner_service_row_${svc.id}")
                  )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                  OutlinedTextField(
                    value = serviceCodeInput,
                    onValueChange = { serviceCodeInput = it },
                    label = { Text(if (isHindi) "सेवा कोड" else "Service Code", fontSize = 11.sp) },
                    singleLine = true,
                    modifier = Modifier.weight(1f).testTag("partner_service_code_input")
                  )
                  OutlinedTextField(
                    value = basePricePaiseInput,
                    onValueChange = { basePricePaiseInput = it.filter(Char::isDigit) },
                    label = { Text(if (isHindi) "मूल्य (Paise)" else "Base Price (Paise)", fontSize = 11.sp) },
                    singleLine = true,
                    modifier = Modifier.weight(1f).testTag("partner_service_price_paise_input")
                  )
                }
                OutlinedButton(
                  onClick = {
                    val basePaise = basePricePaiseInput.toLongOrNull() ?: 50000L
                    val visitPaise = homeVisitFeePaiseInput.toLongOrNull() ?: 0L
                    val durMins = durationMinutesInput.toIntOrNull() ?: 30
                    isSubmitting = true
                    coroutineScope.launch {
                      val res = marketplaceRepository.createServiceCatalogItem(
                        CreatePartnerServiceCatalogInput(
                          serviceCode = serviceCodeInput,
                          serviceNameEn = serviceNameEnInput,
                          serviceNameHi = serviceNameHiInput,
                          deliveryMode = deliveryModeInput,
                          durationMinutes = durMins,
                          basePricePaise = basePaise,
                          homeVisitFeePaise = visitPaise
                        )
                      )
                      isSubmitting = false
                      if (res is BackendApiResult.Success) {
                        feedbackBanner = true to "Service '${res.data.serviceCode}' created (${BackendMarketplaceRepository.formatPaiseToInr(res.data.basePricePaise, true)})."
                        refreshPartnerWorkspace()
                      } else if (res is BackendApiResult.ApiError) {
                        feedbackBanner = false to res.messageEn
                      }
                    }
                  },
                  enabled = !isSubmitting,
                  modifier = Modifier.fillMaxWidth().testTag("partner_add_service_btn")
                ) {
                  Text(if (isHindi) "नई सेवा जोड़ें (Add Service)" else "Add Service to Catalog", fontSize = 11.sp)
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
                    text = "${slot.slotStartTime.take(16)} ➔ ${slot.slotEndTime.take(16)} • Booked: ${slot.bookedCount}/${slot.maxConcurrentCapacity}",
                    fontSize = 11.sp,
                    color = TextDark
                  )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                  OutlinedTextField(
                    value = slotStartInput,
                    onValueChange = { slotStartInput = it },
                    label = { Text("Start ISO-8601", fontSize = 10.sp) },
                    singleLine = true,
                    modifier = Modifier.weight(1f).testTag("partner_slot_start_input")
                  )
                  OutlinedTextField(
                    value = slotEndInput,
                    onValueChange = { slotEndInput = it },
                    label = { Text("End ISO-8601", fontSize = 10.sp) },
                    singleLine = true,
                    modifier = Modifier.weight(1f).testTag("partner_slot_end_input")
                  )
                }
                OutlinedButton(
                  onClick = {
                    isSubmitting = true
                    coroutineScope.launch {
                      val res = marketplaceRepository.createAvailabilitySlot(
                        CreatePartnerAvailabilitySlotInput(
                          serviceCatalogId = overview.services.firstOrNull()?.id,
                          slotStartTime = slotStartInput,
                          slotEndTime = slotEndInput,
                          maxConcurrentCapacity = slotCapacityInput.toIntOrNull() ?: 1
                        )
                      )
                      isSubmitting = false
                      if (res is BackendApiResult.Success) {
                        feedbackBanner = true to "Availability slot published."
                        refreshPartnerWorkspace()
                      } else if (res is BackendApiResult.ApiError) {
                        feedbackBanner = false to res.messageEn
                      }
                    }
                  },
                  enabled = !isSubmitting,
                  modifier = Modifier.fillMaxWidth().testTag("partner_add_slot_btn")
                ) {
                  Text(if (isHindi) "उपलब्धता स्लॉट प्रकाशित करें" else "Publish Availability Slot", fontSize = 11.sp)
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
                    fontSize = 11.sp,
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
                        text = "#${b.id.take(8)} • ${b.bookingStatus} • Net Receivable: ${BackendMarketplaceRepository.formatPaiseToInr(b.partnerNetPayablePaise, true)}",
                        fontWeight = FontWeight.Bold,
                        fontSize = 12.sp,
                        color = TextDark
                      )
                      b.patientAddress?.let { addr ->
                        Text(
                          text = if (isHindi) "सेवा पता: $addr" else "Authorized Delivery Address: $addr",
                          fontSize = 11.sp,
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
                                    feedbackBanner = true to "Booking accepted."
                                    refreshPartnerWorkspace()
                                  } else if (res is BackendApiResult.ApiError) {
                                    feedbackBanner = false to res.messageEn
                                  }
                                }
                              },
                              enabled = !isSubmitting,
                              colors = ButtonDefaults.buttonColors(containerColor = SuccessGreen),
                              modifier = Modifier.weight(1f).testTag("partner_accept_booking_btn_${b.id}")
                            ) {
                              Text(if (isHindi) "स्वीकार करें" else "Accept", fontSize = 11.sp)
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
                                    feedbackBanner = true to "Booking rejected."
                                    refreshPartnerWorkspace()
                                  }
                                }
                              },
                              enabled = !isSubmitting,
                              modifier = Modifier.weight(1f).testTag("partner_reject_booking_btn_${b.id}")
                            ) {
                              Text(if (isHindi) "अस्वीकार करें" else "Reject", fontSize = 11.sp)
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
                                  feedbackBanner = true to "Service started (IN_PROGRESS)."
                                  refreshPartnerWorkspace()
                                } else if (res is BackendApiResult.ApiError) {
                                  feedbackBanner = false to res.messageEn
                                }
                              }
                            },
                            enabled = !isSubmitting,
                            colors = ButtonDefaults.buttonColors(containerColor = StaffNavy),
                            modifier = Modifier.fillMaxWidth().testTag("partner_start_service_btn_${b.id}")
                          ) {
                            Text(if (isHindi) "सेवा प्रारंभ करें (Start Service)" else "Start Service", fontSize = 11.sp)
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
                                  feedbackBanner = true to "Service marked completed. Enter 6-digit patient OTP to finalize."
                                  refreshPartnerWorkspace()
                                } else if (res is BackendApiResult.ApiError) {
                                  feedbackBanner = false to res.messageEn
                                }
                              }
                            },
                            enabled = !isSubmitting,
                            colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
                            modifier = Modifier.fillMaxWidth().testTag("partner_mark_complete_btn_${b.id}")
                          ) {
                            Text(
                              if (isHindi) "सेवा पूर्ण चिह्नित करें (Generate Patient OTP)" else "Mark Service Completed",
                              fontSize = 11.sp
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
                              label = { Text(if (isHindi) "मरीज का 6-अंकीय OTP" else "Patient 6-Digit OTP", fontSize = 11.sp) },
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
                                      feedbackBanner = true to "OTP verified! Booking COMPLETED & settlement queued."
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
                              modifier = Modifier.testTag("partner_verify_otp_btn_${b.id}")
                            ) {
                              Text(if (isHindi) "OTP सत्यापित करें" else "Verify OTP", fontSize = 11.sp)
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
                  fontSize = 11.sp,
                  fontWeight = FontWeight.SemiBold,
                  color = TealDark
                )
                overview.payoutRequests.forEach { pr ->
                  Text(
                    text = "Payout #${pr.id.take(8)}: Net ${BackendMarketplaceRepository.formatPaiseToInr(pr.netDisbursedPaise, true)} • Status: ${pr.payoutStatus}",
                    fontSize = 11.sp,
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
                          feedbackBanner = true to "Payout request created (#${res.data.id.take(8)}): ${BackendMarketplaceRepository.formatPaiseToInr(res.data.netDisbursedPaise, true)}"
                          refreshPartnerWorkspace()
                        } else if (res is BackendApiResult.ApiError) {
                          feedbackBanner = false to res.messageEn
                        }
                      }
                    },
                    enabled = !isSubmitting,
                    colors = ButtonDefaults.buttonColors(containerColor = StaffNavy),
                    modifier = Modifier.fillMaxWidth().testTag("partner_request_payout_btn")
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
