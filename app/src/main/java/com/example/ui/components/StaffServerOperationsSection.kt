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
import java.time.LocalDate
import java.time.ZoneId
import com.example.data.remote.*
import com.example.ui.theme.*
import kotlinx.coroutines.launch

/**
 * Authenticated Staff Server Operations section for `StaffConsoleScreen` (Phase 8D).
 *
 * Connects clinical staff workflows to `/api/v1/staff/home-care/...`:
 * 1. Publishing & listing staff availability (`POST/GET /availability`).
 * 2. Viewing & accepting/rejecting assigned bookings (`GET /assignments`, `POST .../accept`, `POST .../reject`).
 * 3. Requesting & verifying shift Start/End OTP via configured provider only (`POST .../start-otp/...`, `.../end-otp/...`).
 * 4. Viewing, initializing, creating, completing & skipping care tasks only during valid `IN_PROGRESS` attendance.
 * 5. Recording & listing server-audited shift handover notes (`POST/GET .../handover`).
 * 6. Truthfully displaying Offline (`LOCAL_OFFLINE_DEV`), Unconfigured SMS OTP Provider (`503 SERVICE_UNAVAILABLE`),
 *    Loading, Validation (`422`), Conflict (`409`), Unauthorized (`401`/`403`), and Server Error states.
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun StaffServerOperationsSection(
  staffRole: String,
  isHindi: Boolean,
  backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance,
  staffRepository: BackendStaffRepository = remember(backendClient) { BackendStaffRepository(backendClient) },
  onSessionExpired: (SessionInvalidationEvent) -> Unit = {}
) {
  val coroutineScope = rememberCoroutineScope()
  val isServerSessionActive = backendClient.isBackendConfigured && backendClient.hasActiveSessionToken()

  var availabilityState by remember {
    mutableStateOf<RemoteResourceState<List<RemoteStaffAvailabilityDto>>>(RemoteResourceState.Idle)
  }
  var assignmentsState by remember {
    mutableStateOf<RemoteResourceState<List<RemoteStaffAssignmentDto>>>(RemoteResourceState.Idle)
  }
  var selectedAssignment by remember { mutableStateOf<RemoteStaffAssignmentDto?>(null) }
  var careTasksState by remember {
    mutableStateOf<RemoteResourceState<List<RemoteCareTaskDto>>>(RemoteResourceState.Idle)
  }
  var handoversState by remember {
    mutableStateOf<RemoteResourceState<List<RemoteShiftHandoverDto>>>(RemoteResourceState.Idle)
  }

  // Availability form state
  var selectedServiceType by remember(staffRole) {
    mutableStateOf(
      when {
        staffRole.contains("GDA", ignoreCase = true) -> "GDA"
        staffRole.contains("Critical", ignoreCase = true) -> "CRITICAL_CARE_NURSE"
        staffRole.contains("ICU", ignoreCase = true) -> "ICU_NURSE"
        staffRole.contains("PHYSIO", ignoreCase = true) -> "PHYSIOTHERAPY"
        else -> "STAFF_NURSE"
      }
    )
  }
  var selectedShiftType by remember { mutableStateOf("MORNING") }
  var serviceDateInput by remember { mutableStateOf(LocalDate.now(ZoneId.of("Asia/Kolkata")).plusDays(1).toString()) }
  var servicePincodeInput by remember { mutableStateOf("") }

  // Assignment rejection input
  var rejectionReasonInput by remember { mutableStateOf("") }

  // Shift OTP attendance state (strictly server-confirmed)
  var attendanceStatus by remember { mutableStateOf("PENDING_START") }
  var otpInput by remember { mutableStateOf("") }
  var otpProviderWarning by remember { mutableStateOf<String?>(null) }

  // Care task & handover inputs
  var newTaskTitle by remember { mutableStateOf("") }
  var skipReasonInput by remember { mutableStateOf("") }
  var handoverOutgoingShift by remember { mutableStateOf("MORNING (8 AM - 2 PM)") }
  var handoverIncomingShift by remember { mutableStateOf("AFTERNOON (2 PM - 8 PM)") }
  var handoverNotesInput by remember { mutableStateOf("") }

  // Action feedback banner
  var feedbackBanner by remember { mutableStateOf<Pair<Boolean, String>?>(null) }
  var isSubmitting by remember { mutableStateOf(false) }

  fun handleApiErrorResult(res: BackendApiResult<*>) {
    when (res) {
      is BackendApiResult.OfflineMode -> {
        feedbackBanner = false to (if (isHindi) res.messageHi else res.messageEn)
      }
      is BackendApiResult.Unauthorized -> {
        val msg = if (isHindi) res.messageHi else res.messageEn
        feedbackBanner = false to msg
        backendClient.lastSessionInvalidation?.let(onSessionExpired)
      }
      is BackendApiResult.ValidationError -> {
        val detail = if (res.fieldIssues.isNotEmpty()) " (${res.fieldIssues.joinToString("; ")})" else ""
        feedbackBanner = false to "${if (isHindi) res.messageHi else res.messageEn}$detail"
      }
      is BackendApiResult.ApiError -> {
        if (res.statusCode == 503 || res.code == BackendErrorCodes.SERVICE_UNAVAILABLE) {
          val unconfiguredMsg = if (isHindi) {
            "503 SMS OTP गेटवे कॉन्फ़िगर नहीं है: बिना अनुमोदित SMS गेटवे के शिफ्ट OTP भेजा नहीं जा सकता।"
          } else {
            "503 SMS OTP Provider Unconfigured: ${res.messageEn}"
          }
          otpProviderWarning = unconfiguredMsg
          feedbackBanner = false to unconfiguredMsg
        } else {
          feedbackBanner = false to (if (isHindi) res.messageHi else res.messageEn)
        }
      }
      is BackendApiResult.NetworkError -> {
        feedbackBanner = false to (if (isHindi) res.messageHi else res.messageEn)
      }
      is BackendApiResult.Success -> Unit
    }
  }

  fun loadAssignmentDetails(assignment: RemoteStaffAssignmentDto) {
    selectedAssignment = assignment
    if (assignment.status == "IN_PROGRESS") {
      attendanceStatus = "IN_PROGRESS"
    } else if (assignment.status == "COMPLETED") {
      attendanceStatus = "COMPLETED"
    } else {
      attendanceStatus = "PENDING_START"
    }

    coroutineScope.launch {
      careTasksState = RemoteResourceState.Loading
      handoversState = RemoteResourceState.Loading

      when (val tasksRes = staffRepository.listCareTasks(assignment.id)) {
        is BackendApiResult.Success -> {
          careTasksState = if (tasksRes.data.isEmpty()) {
            RemoteResourceState.Empty(
              messageEn = "No server care tasks recorded for this assignment yet.",
              messageHi = "इस ड्यूटी के लिए अभी कोई सर्वर केयर कार्य दर्ज नहीं है।",
              requestId = tasksRes.requestId
            )
          } else {
            RemoteResourceState.Success(tasksRes.data, tasksRes.requestId)
          }
        }
        else -> {
          handleApiErrorResult(tasksRes)
          careTasksState = RemoteResourceState.ServerError(
            code = "TASK_LOAD_FAILED",
            messageEn = "Could not load care tasks from server.",
            messageHi = "सर्वर से केयर कार्य लोड नहीं हो सके।"
          )
        }
      }

      when (val handoversRes = staffRepository.listShiftHandovers(assignment.id)) {
        is BackendApiResult.Success -> {
          handoversState = if (handoversRes.data.isEmpty()) {
            RemoteResourceState.Empty(
              messageEn = "No server shift handovers recorded for this assignment.",
              messageHi = "इस ड्यूटी के लिए अभी कोई सर्वर शिफ्ट हैंडओवर दर्ज नहीं है।",
              requestId = handoversRes.requestId
            )
          } else {
            RemoteResourceState.Success(handoversRes.data, handoversRes.requestId)
          }
        }
        else -> {
          handleApiErrorResult(handoversRes)
          handoversState = RemoteResourceState.ServerError(
            code = "HANDOVER_LOAD_FAILED",
            messageEn = "Could not load shift handovers from server.",
            messageHi = "सर्वर से शिफ्ट हैंडओवर लोड नहीं हो सके।"
          )
        }
      }
    }
  }

  fun refreshStaffWorkspace() {
    if (!backendClient.isBackendConfigured || !backendClient.hasActiveSessionToken()) {
      availabilityState = RemoteResourceState.OfflineLocalOnly(
        noticeEn = "Local Offline / Sandbox Mode: Backend staff server is not connected. Operations below remain in local demo sandbox only.",
        noticeHi = "लोकल ऑफ़लाइन / सैंडबॉक्स मोड: बैकएंड स्टाफ सर्वर कनेक्ट नहीं है। नीचे के कार्य केवल लोकल डेमो सैंडबॉक्स में हैं।"
      )
      assignmentsState = RemoteResourceState.OfflineLocalOnly(
        noticeEn = "No remote assignments loaded in Local Offline Mode.",
        noticeHi = "लोकल ऑफ़लाइन मोड में कोई रिमोट ड्यूटी उपलब्ध नहीं है।"
      )
      return
    }

    coroutineScope.launch {
      availabilityState = RemoteResourceState.Loading
      assignmentsState = RemoteResourceState.Loading

      when (val availRes = staffRepository.listAvailabilities()) {
        is BackendApiResult.Success -> {
          availabilityState = if (availRes.data.isEmpty()) {
            RemoteResourceState.Empty(
              messageEn = "No staff availability slots published on server yet.",
              messageHi = "सर्वर पर अभी कोई स्टाफ उपलब्धता स्लॉट प्रकाशित नहीं है।",
              requestId = availRes.requestId
            )
          } else {
            RemoteResourceState.Success(availRes.data, availRes.requestId)
          }
        }
        else -> {
          handleApiErrorResult(availRes)
          availabilityState = RemoteResourceState.ServerError(
            code = "AVAILABILITY_ERROR",
            messageEn = "Unable to load staff availability from server.",
            messageHi = "सर्वर से स्टाफ उपलब्धता लोड नहीं हो सकी।"
          )
        }
      }

      when (val assignRes = staffRepository.listAssignments()) {
        is BackendApiResult.Success -> {
          assignmentsState = if (assignRes.data.isEmpty()) {
            RemoteResourceState.Empty(
              messageEn = "No home-care bookings assigned to your account on the server.",
              messageHi = "सर्वर पर आपके खाते में कोई होम-केयर बुकिंग आवंटित नहीं है।",
              requestId = assignRes.requestId
            )
          } else {
            val first = selectedAssignment?.let { sel ->
              assignRes.data.find { it.id == sel.id }
            } ?: assignRes.data.first()
            loadAssignmentDetails(first)
            RemoteResourceState.Success(assignRes.data, assignRes.requestId)
          }
        }
        else -> {
          handleApiErrorResult(assignRes)
          assignmentsState = RemoteResourceState.ServerError(
            code = "ASSIGNMENTS_ERROR",
            messageEn = "Unable to load assigned bookings from server.",
            messageHi = "सर्वर से आवंटित बुकिंग लोड नहीं हो सकीं।"
          )
        }
      }
    }
  }

  LaunchedEffect(isServerSessionActive) {
    refreshStaffWorkspace()
  }

  Card(
    shape = RoundedCornerShape(16.dp),
    colors = CardDefaults.cardColors(containerColor = CardWhite),
    border = BorderStroke(1.dp, BorderMuted),
    elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
    modifier = Modifier
      .fillMaxWidth()
      .testTag("staff_server_operations_card")
  ) {
    Column(
      modifier = Modifier.padding(16.dp),
      verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
      Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
      ) {
        Column(modifier = Modifier.weight(1f)) {
          Text(
            text = if (isHindi)
              "सर्वर-सत्यापित स्टाफ होम-केयर संचालन"
            else
              "Server-Authenticated Staff Home-Care Operations",
            fontWeight = FontWeight.Bold,
            fontSize = 15.sp,
            color = TextDark
          )
          Text(
            text = if (isServerSessionActive) {
              if (isHindi) "सक्रिय बैकएंड सत्र • वास्तविक API अनुबंध" else "Active Backend Session • Real API Contracts"
            } else {
              if (isHindi) "ऑफ़लाइन / लोकल सैंडबॉक्स मोड (कोई लाइव सर्वर सत्र नहीं)" else "Offline / Local Sandbox Mode (No Live Server Session)"
            },
            fontSize = 11.sp,
            color = if (isServerSessionActive) SuccessGreen else WarningAmber,
            fontWeight = FontWeight.SemiBold
          )
        }

        if (isServerSessionActive) {
          IconButton(
            onClick = { refreshStaffWorkspace() },
            modifier = Modifier
              .sizeIn(minWidth = 48.dp, minHeight = 48.dp)
              .minimumInteractiveComponentSize()
              .testTag("staff_server_refresh_btn")
          ) {
            Icon(Icons.Filled.Refresh, contentDescription = "Refresh Staff Server Data", tint = TealPrimary)
          }
        }
      }

      if (!isServerSessionActive) {
        Surface(
          shape = RoundedCornerShape(10.dp),
          color = WarningAmber.copy(alpha = 0.12f),
          modifier = Modifier.fillMaxWidth().testTag("staff_server_offline_notice")
        ) {
          Text(
            text = if (isHindi)
              "बैकएंड सर्वर कॉन्फ़िगर नहीं है या स्टाफ टोकन सक्रिय नहीं है। स्टाफ उपलब्धता, बुकिंग आवंटन, शिफ्ट OTP और सर्वर केयर टास्क केवल वास्तविक बैकएंड लॉगिन के साथ सक्रिय होते हैं।"
            else
              "Backend server is unconfigured or staff session token is inactive. Publishing availability, accepting assigned bookings, shift OTP verification, and server care tasks require an authenticated backend session.",
            fontSize = 12.sp,
            color = TextDark,
            modifier = Modifier.padding(12.dp)
          )
        }
        return@Column
      }

      // Feedback banner for server responses / 409 conflicts / 422 validation / 503 OTP provider
      feedbackBanner?.let { (isOk, msg) ->
        Surface(
          shape = RoundedCornerShape(10.dp),
          color = if (isOk) SuccessGreen.copy(alpha = 0.12f) else EmergencyRed.copy(alpha = 0.12f),
          modifier = Modifier.fillMaxWidth().testTag("staff_server_feedback_banner")
        ) {
          Row(
            modifier = Modifier.padding(10.dp),
            verticalAlignment = Alignment.CenterVertically
          ) {
            Icon(
              imageVector = if (isOk) Icons.Filled.CheckCircle else Icons.Filled.ErrorOutline,
              contentDescription = null,
              tint = if (isOk) SuccessGreen else EmergencyRed,
              modifier = Modifier.size(18.dp)
            )
            Spacer(modifier = Modifier.width(8.dp))
            Text(
              text = msg,
              fontSize = 12.sp,
              color = if (isOk) SuccessGreen else EmergencyRed,
              fontWeight = FontWeight.SemiBold
            )
          }
        }
      }

      // 1. Publish Staff Availability
      HorizontalDivider(color = BorderMuted)
      Text(
        text = if (isHindi) "1. स्टाफ उपलब्धता प्रकाशित करें (Availability)" else "1. Publish Staff Availability",
        fontWeight = FontWeight.Bold,
        fontSize = 13.sp,
        color = TealPrimary
      )

      FlowRow(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp)
      ) {
        listOf("MORNING", "AFTERNOON", "NIGHT").forEach { shift ->
          FilterChip(
            selected = selectedShiftType == shift,
            onClick = { selectedShiftType = shift },
            label = { Text(shift, fontSize = 11.sp) },
            modifier = Modifier.testTag("staff_avail_shift_$shift")
          )
        }
      }

      OutlinedTextField(
        value = servicePincodeInput,
        onValueChange = { servicePincodeInput = it.filter(Char::isDigit).take(6) },
        label = { Text(if (isHindi) "आपका सेवा PIN code (6 अंक)" else "Your service PIN code (6 digits)", fontSize = 11.sp) },
        singleLine = true,
        modifier = Modifier.fillMaxWidth().testTag("staff_avail_pincode_input")
      )

      Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically
      ) {
        OutlinedTextField(
          value = serviceDateInput,
          onValueChange = { serviceDateInput = it },
          label = { Text(if (isHindi) "सेवा तिथि (YYYY-MM-DD)" else "Service Date (YYYY-MM-DD)", fontSize = 11.sp) },
          singleLine = true,
          modifier = Modifier.weight(1f).testTag("staff_avail_date_input")
        )
        Button(
          onClick = {
            if (isSubmitting) return@Button
            if (!Regex("^[1-9][0-9]{5}$").matches(servicePincodeInput.trim())) {
              feedbackBanner = false to (if (isHindi) "सही 6-अंकीय सेवा PIN code दर्ज करें।" else "Enter a valid 6-digit Indian service PIN code.")
              return@Button
            }
            isSubmitting = true
            coroutineScope.launch {
              val res = staffRepository.publishAvailability(
                CreateStaffAvailabilityRequest(
                  serviceDate = serviceDateInput,
                  servicePincode = servicePincodeInput.trim(),
                  shiftType = selectedShiftType,
                  serviceType = selectedServiceType
                )
              )
              isSubmitting = false
              when (res) {
                is BackendApiResult.Success -> {
                  feedbackBanner = true to (
                    if (isHindi) "उपलब्धता सर्वर पर दर्ज की गई (${res.data.serviceDate} • ${res.data.shiftType})"
                    else "Availability published on server (${res.data.serviceDate} • ${res.data.shiftType})"
                  )
                  refreshStaffWorkspace()
                }
                else -> handleApiErrorResult(res)
              }
            }
          },
          enabled = !isSubmitting && serviceDateInput.isNotBlank() && Regex("^[1-9][0-9]{5}$").matches(servicePincodeInput.trim()),
          colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
          modifier = Modifier.testTag("staff_publish_avail_btn")
        ) {
          Text(if (isHindi) "प्रकाशित करें" else "Publish", fontSize = 12.sp)
        }
      }

      when (val avState = availabilityState) {
        is RemoteResourceState.Loading -> LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
        is RemoteResourceState.Empty -> Text(
          text = if (isHindi) avState.messageHi else avState.messageEn,
          fontSize = 12.sp,
          color = TextMuted
        )
        is RemoteResourceState.Success -> {
          Text(
            text = if (isHindi)
              "प्रकाशित स्लॉट (${avState.data.size}): " + avState.data.joinToString { "${it.serviceDate} PIN ${it.servicePincode ?: "-"} ${it.shiftType} [${it.status}]" }
            else
              "Published Slots (${avState.data.size}): " + avState.data.joinToString { "${it.serviceDate} PIN ${it.servicePincode ?: "-"} ${it.shiftType} [${it.status}]" },
            fontSize = 11.sp,
            color = TextMuted
          )
        }
        else -> Unit
      }

      // 2. Assigned Bookings & Accept / Reject
      HorizontalDivider(color = BorderMuted)
      Text(
        text = if (isHindi) "2. आवंटित बुकिंग (Accept / Reject)" else "2. Assigned Bookings (Accept / Reject)",
        fontWeight = FontWeight.Bold,
        fontSize = 13.sp,
        color = TealPrimary
      )

      when (val asState = assignmentsState) {
        is RemoteResourceState.Loading -> CircularProgressIndicator(modifier = Modifier.size(22.dp))
        is RemoteResourceState.Empty -> Text(
          text = if (isHindi) asState.messageHi else asState.messageEn,
          fontSize = 12.sp,
          color = TextMuted,
          modifier = Modifier.testTag("staff_assignments_empty_text")
        )
        is RemoteResourceState.Success -> {
          asState.data.forEach { assignment ->
            val isSelected = selectedAssignment?.id == assignment.id
            Surface(
              shape = RoundedCornerShape(10.dp),
              color = if (isSelected) TealPrimary.copy(alpha = 0.08f) else SurfaceBackground,
              modifier = Modifier
                .fillMaxWidth()
                .testTag("staff_assignment_item_${assignment.id}")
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
                  Column(modifier = Modifier.weight(1f)) {
                    Text(
                      text = "Assignment #${assignment.id.take(8)} • Booking #${assignment.bookingId.take(8)}",
                      fontWeight = FontWeight.Bold,
                      fontSize = 13.sp,
                      color = TextDark
                    )
                    Text(
                      text = "Status: ${assignment.status}",
                      fontSize = 11.sp,
                      color = when (assignment.status) {
                        "ACCEPTED", "IN_PROGRESS", "COMPLETED" -> SuccessGreen
                        "REJECTED" -> EmergencyRed
                        else -> WarningAmber
                      },
                      fontWeight = FontWeight.SemiBold
                    )
                  }
                  TextButton(
                    onClick = { loadAssignmentDetails(assignment) },
                    modifier = Modifier.testTag("staff_select_assignment_${assignment.id}")
                  ) {
                    Text(if (isSelected) (if (isHindi) "चयनित" else "Selected") else (if (isHindi) "चुनें" else "Select"))
                  }
                }

                if (assignment.status == "OFFERED") {
                  OutlinedTextField(
                    value = rejectionReasonInput,
                    onValueChange = { rejectionReasonInput = it },
                    label = {
                      Text(
                        if (isHindi) "अस्वीकृति का कारण (यदि अस्वीकार कर रहे हैं)" else "Rejection Reason (if declining)",
                        fontSize = 11.sp
                      )
                    },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth().testTag("staff_reject_reason_input_${assignment.id}")
                  )
                  Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                      onClick = {
                        coroutineScope.launch {
                          when (val res = staffRepository.acceptAssignment(assignment.id)) {
                            is BackendApiResult.Success -> {
                              feedbackBanner = true to (
                                if (isHindi) "ड्यूटी स्वीकार की गई (ACCEPTED)।" else "Assignment ACCEPTED on server."
                              )
                              refreshStaffWorkspace()
                            }
                            else -> handleApiErrorResult(res)
                          }
                        }
                      },
                      colors = ButtonDefaults.buttonColors(containerColor = SuccessGreen),
                      modifier = Modifier.weight(1f).testTag("staff_accept_assignment_btn_${assignment.id}")
                    ) {
                      Text(if (isHindi) "स्वीकार करें (Accept)" else "Accept Offer", fontSize = 12.sp)
                    }

                    OutlinedButton(
                      onClick = {
                        coroutineScope.launch {
                          val reason = rejectionReasonInput.ifBlank { "Declined by staff" }
                          when (val res = staffRepository.rejectAssignment(assignment.id, reason)) {
                            is BackendApiResult.Success -> {
                              feedbackBanner = true to (
                                if (isHindi) "ड्यूटी अस्वीकार की गई (REJECTED)।" else "Assignment REJECTED on server."
                              )
                              refreshStaffWorkspace()
                            }
                            else -> handleApiErrorResult(res)
                          }
                        }
                      },
                      modifier = Modifier.weight(1f).testTag("staff_reject_assignment_btn_${assignment.id}")
                    ) {
                      Text(if (isHindi) "अस्वीकार करें (Reject)" else "Reject Offer", fontSize = 12.sp, color = EmergencyRed)
                    }
                  }
                }
              }
            }
          }
        }
        else -> Unit
      }

      // 3. Shift Start / End OTP & Attendance-Coupled Care Tasks & Handover for Selected Assignment
      val activeAssignment = selectedAssignment
      if (activeAssignment != null && (activeAssignment.status == "ACCEPTED" || activeAssignment.status == "IN_PROGRESS" || activeAssignment.status == "COMPLETED")) {
        HorizontalDivider(color = BorderMuted)
        Text(
          text = if (isHindi)
            "3. शिफ्ट उपस्थिति OTP सत्यापन (केवल कॉन्फ़िगर किए गए प्रदाता द्वारा)"
          else
            "3. Shift Start/End OTP Verification (Configured Provider Only)",
          fontWeight = FontWeight.Bold,
          fontSize = 13.sp,
          color = TealPrimary
        )

        Text(
          text = if (isHindi)
            "वर्तमान उपस्थिति स्थिति: $attendanceStatus"
          else
            "Current Server Attendance Status: $attendanceStatus",
          fontSize = 12.sp,
          fontWeight = FontWeight.SemiBold,
          color = if (attendanceStatus == "IN_PROGRESS" || attendanceStatus == "COMPLETED") SuccessGreen else WarningAmber,
          modifier = Modifier.testTag("staff_server_attendance_status")
        )

        otpProviderWarning?.let { warning ->
          Surface(
            shape = RoundedCornerShape(8.dp),
            color = WarningAmber.copy(alpha = 0.15f),
            modifier = Modifier.fillMaxWidth().testTag("staff_otp_provider_unconfigured_banner")
          ) {
            Text(
              text = warning,
              fontSize = 11.sp,
              color = TextDark,
              modifier = Modifier.padding(10.dp)
            )
          }
        }

        Row(
          modifier = Modifier.fillMaxWidth(),
          horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
          OutlinedButton(
            onClick = {
              coroutineScope.launch {
                when (val res = staffRepository.requestStartOtp(activeAssignment.id)) {
                  is BackendApiResult.Success -> {
                    otpProviderWarning = null
                    feedbackBanner = true to (
                      if (isHindi) "प्रारंभ OTP अनुरोध सफल (प्रदाता: ${res.data.otpProviderStatus})।"
                      else "Start OTP requested via provider (${res.data.otpProviderStatus})."
                    )
                  }
                  else -> handleApiErrorResult(res)
                }
              }
            },
            enabled = attendanceStatus == "PENDING_START",
            modifier = Modifier.weight(1f).testTag("staff_request_start_otp_btn")
          ) {
            Text(if (isHindi) "Start OTP माँगें" else "Request Start OTP", fontSize = 11.sp)
          }

          OutlinedButton(
            onClick = {
              coroutineScope.launch {
                when (val res = staffRepository.requestEndOtp(activeAssignment.id)) {
                  is BackendApiResult.Success -> {
                    otpProviderWarning = null
                    feedbackBanner = true to (
                      if (isHindi) "समाप्ति OTP अनुरोध सफल (प्रदाता: ${res.data.otpProviderStatus})।"
                      else "End OTP requested via provider (${res.data.otpProviderStatus})."
                    )
                  }
                  else -> handleApiErrorResult(res)
                }
              }
            },
            enabled = attendanceStatus == "IN_PROGRESS",
            modifier = Modifier.weight(1f).testTag("staff_request_end_otp_btn")
          ) {
            Text(if (isHindi) "End OTP माँगें" else "Request End OTP", fontSize = 11.sp)
          }
        }

        Row(
          modifier = Modifier.fillMaxWidth(),
          horizontalArrangement = Arrangement.spacedBy(8.dp),
          verticalAlignment = Alignment.CenterVertically
        ) {
          OutlinedTextField(
            value = otpInput,
            onValueChange = { if (it.length <= 6 && it.all(Char::isDigit)) otpInput = it },
            label = { Text(if (isHindi) "6-अंकीय शिफ्ट OTP" else "6-Digit Shift OTP", fontSize = 11.sp) },
            singleLine = true,
            modifier = Modifier.weight(1f).testTag("staff_server_otp_input")
          )

          Button(
            onClick = {
              coroutineScope.launch {
                if (attendanceStatus == "PENDING_START") {
                  when (val res = staffRepository.verifyStartOtp(activeAssignment.id, otpInput)) {
                    is BackendApiResult.Success -> {
                      attendanceStatus = res.data.status
                      otpInput = ""
                      feedbackBanner = true to (
                        if (isHindi) "शिफ्ट प्रारंभ सत्यापित (IN_PROGRESS)।" else "Shift Start OTP verified (IN_PROGRESS)."
                      )
                      refreshStaffWorkspace()
                    }
                    else -> handleApiErrorResult(res)
                  }
                } else if (attendanceStatus == "IN_PROGRESS") {
                  when (val res = staffRepository.verifyEndOtp(activeAssignment.id, otpInput)) {
                    is BackendApiResult.Success -> {
                      attendanceStatus = res.data.status
                      otpInput = ""
                      feedbackBanner = true to (
                        if (isHindi) "शिफ्ट पूर्ण सत्यापित (COMPLETED)।" else "Shift End OTP verified (COMPLETED)."
                      )
                      refreshStaffWorkspace()
                    }
                    else -> handleApiErrorResult(res)
                  }
                }
              }
            },
            enabled = otpInput.length == 6 && attendanceStatus != "COMPLETED",
            colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
            modifier = Modifier.testTag("staff_verify_server_otp_btn")
          ) {
            Text(
              text = if (attendanceStatus == "PENDING_START") {
                if (isHindi) "प्रारंभ सत्यापित करें" else "Verify Start"
              } else {
                if (isHindi) "समाप्ति सत्यापित करें" else "Verify End"
              },
              fontSize = 11.sp
            )
          }
        }

        // 4. Attendance-Coupled Care Tasks
        HorizontalDivider(color = BorderMuted)
        Row(
          modifier = Modifier.fillMaxWidth(),
          horizontalArrangement = Arrangement.SpaceBetween,
          verticalAlignment = Alignment.CenterVertically
        ) {
          Text(
            text = if (isHindi)
              "4. उपस्थिति-आधारित केयर कार्य (IN_PROGRESS आवश्यक)"
            else
              "4. Attendance-Gated Care Tasks (IN_PROGRESS Required)",
            fontWeight = FontWeight.Bold,
            fontSize = 13.sp,
            color = TealPrimary
          )
          TextButton(
            onClick = {
              coroutineScope.launch {
                when (val res = staffRepository.initializeDefaultCareTasks(activeAssignment.id)) {
                  is BackendApiResult.Success -> {
                    feedbackBanner = true to (
                      if (isHindi) "मानक केयर कार्य प्रारंभ किए गए (${res.data.size})।"
                      else "Default care tasks initialized (${res.data.size})."
                    )
                    loadAssignmentDetails(activeAssignment)
                  }
                  else -> handleApiErrorResult(res)
                }
              }
            },
            enabled = attendanceStatus == "IN_PROGRESS",
            modifier = Modifier.testTag("staff_init_care_tasks_btn")
          ) {
            Text(if (isHindi) "मानक कार्य जोड़ें" else "Init Default Tasks", fontSize = 11.sp)
          }
        }

        Row(
          modifier = Modifier.fillMaxWidth(),
          horizontalArrangement = Arrangement.spacedBy(8.dp),
          verticalAlignment = Alignment.CenterVertically
        ) {
          OutlinedTextField(
            value = newTaskTitle,
            onValueChange = { newTaskTitle = it },
            label = { Text(if (isHindi) "नया केयर कार्य" else "New Care Task Title", fontSize = 11.sp) },
            singleLine = true,
            enabled = attendanceStatus == "IN_PROGRESS",
            modifier = Modifier.weight(1f).testTag("staff_new_care_task_input")
          )
          Button(
            onClick = {
              coroutineScope.launch {
                when (
                  val res = staffRepository.createCareTask(
                    activeAssignment.id,
                    CreateRemoteCareTaskRequest(
                      title = newTaskTitle,
                      category = "CLINICAL_CARE"
                    )
                  )
                ) {
                  is BackendApiResult.Success -> {
                    newTaskTitle = ""
                    feedbackBanner = true to (
                      if (isHindi) "केयर कार्य जोड़ा गया।" else "Care task created on server."
                    )
                    loadAssignmentDetails(activeAssignment)
                  }
                  else -> handleApiErrorResult(res)
                }
              }
            },
            enabled = attendanceStatus == "IN_PROGRESS" && newTaskTitle.isNotBlank(),
            modifier = Modifier.testTag("staff_add_care_task_btn")
          ) {
            Text(if (isHindi) "जोड़ें" else "Add", fontSize = 11.sp)
          }
        }

        OutlinedTextField(
          value = skipReasonInput,
          onValueChange = { skipReasonInput = it },
          label = {
            Text(
              if (isHindi) "कार्य छोड़ने का कारण (Skip करने के लिए आवश्यक)" else "Skip Reason (Required when skipping a task)",
              fontSize = 11.sp
            )
          },
          singleLine = true,
          enabled = attendanceStatus == "IN_PROGRESS",
          modifier = Modifier.fillMaxWidth().testTag("staff_skip_task_reason_input")
        )

        when (val ctState = careTasksState) {
          is RemoteResourceState.Loading -> LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
          is RemoteResourceState.Empty -> Text(
            text = if (isHindi) ctState.messageHi else ctState.messageEn,
            fontSize = 12.sp,
            color = TextMuted
          )
          is RemoteResourceState.Success -> {
            ctState.data.forEach { task ->
              Surface(
                shape = RoundedCornerShape(8.dp),
                color = SurfaceBackground,
                modifier = Modifier.fillMaxWidth().testTag("staff_remote_task_${task.id}")
              ) {
                Row(
                  modifier = Modifier.padding(10.dp),
                  horizontalArrangement = Arrangement.SpaceBetween,
                  verticalAlignment = Alignment.CenterVertically
                ) {
                  Column(modifier = Modifier.weight(1f)) {
                    Text(task.title, fontWeight = FontWeight.SemiBold, fontSize = 12.sp, color = TextDark)
                    Text(
                      text = "${task.category} • Status: ${task.status}",
                      fontSize = 11.sp,
                      color = when (task.status) {
                        "COMPLETED" -> SuccessGreen
                        "SKIPPED" -> EmergencyRed
                        else -> TextMuted
                      }
                    )
                  }
                  if (task.status == "PENDING" || task.status == "IN_PROGRESS") {
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                      TextButton(
                        onClick = {
                          coroutineScope.launch {
                            when (val res = staffRepository.completeCareTask(activeAssignment.id, task.id, "Completed by $staffRole")) {
                              is BackendApiResult.Success -> {
                                feedbackBanner = true to (if (isHindi) "कार्य पूर्ण हुआ।" else "Task marked COMPLETED.")
                                loadAssignmentDetails(activeAssignment)
                              }
                              else -> handleApiErrorResult(res)
                            }
                          }
                        },
                        enabled = attendanceStatus == "IN_PROGRESS",
                        modifier = Modifier.testTag("staff_complete_task_btn_${task.id}")
                      ) {
                        Text(if (isHindi) "पूर्ण" else "Complete", fontSize = 11.sp, color = SuccessGreen)
                      }
                      TextButton(
                        onClick = {
                          coroutineScope.launch {
                            val reason = skipReasonInput.ifBlank { "Clinical deferral documented by staff" }
                            when (val res = staffRepository.skipCareTask(activeAssignment.id, task.id, reason)) {
                              is BackendApiResult.Success -> {
                                feedbackBanner = true to (if (isHindi) "कार्य छोड़ा गया (SKIPPED)।" else "Task marked SKIPPED.")
                                loadAssignmentDetails(activeAssignment)
                              }
                              else -> handleApiErrorResult(res)
                            }
                          }
                        },
                        enabled = attendanceStatus == "IN_PROGRESS",
                        modifier = Modifier.testTag("staff_skip_task_btn_${task.id}")
                      ) {
                        Text(if (isHindi) "छोड़ें" else "Skip", fontSize = 11.sp, color = EmergencyRed)
                      }
                    }
                  }
                }
              }
            }
          }
          else -> Unit
        }

        // 5. Server-Audited Shift Handover Notes
        HorizontalDivider(color = BorderMuted)
        Text(
          text = if (isHindi)
            "5. सर्वर-ऑडिटेड शिफ्ट हैंडओवर नोट्स (Handover)"
          else
            "5. Server-Audited Shift Handover Notes",
          fontWeight = FontWeight.Bold,
          fontSize = 13.sp,
          color = TealPrimary
        )

        Row(
          modifier = Modifier.fillMaxWidth(),
          horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
          OutlinedTextField(
            value = handoverOutgoingShift,
            onValueChange = { handoverOutgoingShift = it },
            label = { Text(if (isHindi) "निर्गमन शिफ्ट" else "Outgoing Shift", fontSize = 11.sp) },
            singleLine = true,
            modifier = Modifier.weight(1f).testTag("staff_handover_outgoing_input")
          )
          OutlinedTextField(
            value = handoverIncomingShift,
            onValueChange = { handoverIncomingShift = it },
            label = { Text(if (isHindi) "आगमन शिफ्ट" else "Incoming Shift", fontSize = 11.sp) },
            singleLine = true,
            modifier = Modifier.weight(1f).testTag("staff_handover_incoming_input")
          )
        }

        OutlinedTextField(
          value = handoverNotesInput,
          onValueChange = { handoverNotesInput = it },
          label = {
            Text(
              if (isHindi) "शिफ्ट हैंडओवर क्लिनिकल सारांश" else "Shift Handover Clinical Summary",
              fontSize = 11.sp
            )
          },
          modifier = Modifier.fillMaxWidth().testTag("staff_server_handover_notes_input")
        )

        Button(
          onClick = {
            coroutineScope.launch {
              when (
                val res = staffRepository.recordShiftHandover(
                  activeAssignment.id,
                  CreateShiftHandoverRequest(
                    outgoingShift = handoverOutgoingShift,
                    incomingShift = handoverIncomingShift,
                    handoverNotes = handoverNotesInput
                  )
                )
              ) {
                is BackendApiResult.Success -> {
                  handoverNotesInput = ""
                  feedbackBanner = true to (
                    if (isHindi) "शिफ्ट हैंडओवर सर्वर ऑडिट लॉग के साथ सहेजा गया।"
                    else "Shift handover recorded on server with audit log."
                  )
                  loadAssignmentDetails(activeAssignment)
                }
                else -> handleApiErrorResult(res)
              }
            }
          },
          enabled = (attendanceStatus == "IN_PROGRESS" || attendanceStatus == "COMPLETED") && handoverNotesInput.trim().length >= 3,
          colors = ButtonDefaults.buttonColors(containerColor = SuccessGreen),
          modifier = Modifier.fillMaxWidth().testTag("staff_submit_server_handover_btn")
        ) {
          Text(
            if (isHindi) "सर्वर पर शिफ्ट हैंडओवर दर्ज करें" else "Record Server-Audited Shift Handover",
            fontSize = 12.sp,
            fontWeight = FontWeight.Bold
          )
        }

        when (val hoState = handoversState) {
          is RemoteResourceState.Success -> {
            hoState.data.forEach { ho ->
              Surface(
                shape = RoundedCornerShape(8.dp),
                color = SuccessGreen.copy(alpha = 0.08f),
                modifier = Modifier.fillMaxWidth().testTag("staff_server_handover_item_${ho.id}")
              ) {
                Column(modifier = Modifier.padding(10.dp)) {
                  Text(
                    text = "${ho.outgoingShift} → ${ho.incomingShift} (${ho.attendanceStatus})",
                    fontWeight = FontWeight.Bold,
                    fontSize = 11.sp,
                    color = SuccessGreen
                  )
                  Text(
                    text = ho.handoverNotes,
                    fontSize = 12.sp,
                    color = TextDark
                  )
                }
              }
            }
          }
          else -> Unit
        }
      }
    }
  }
}
