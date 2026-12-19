package com.example.ui.screens

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.DemoCredentialsProvider
import com.example.data.local.NityaAyuDatabase
import com.example.data.local.entity.CareTaskEntity
import com.example.data.local.entity.ShiftHandoverEntity
import com.example.data.remote.NityaAyuBackendClient
import com.example.data.remote.BackendApiResult
import com.example.data.remote.BackendPartnerNotificationsRepository
import com.example.data.remote.RemotePatientNotificationDto
import com.example.security.StaffAccessPolicy
import com.example.ui.components.NityaAyuPortalLogoEmblem
import com.example.ui.components.PartnerMarketplaceConsoleSection
import com.example.ui.components.LabCollectorAssignmentSection
import com.example.ui.components.LabCollectorDashboardSection
import com.example.ui.components.SectionHeader
import com.example.ui.components.StaffServerOperationsSection
import com.example.ui.components.StatusPill
import com.example.ui.theme.*
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.launch
import java.util.UUID

private tailrec fun android.content.Context.findStaffActivitySafely(): android.app.Activity? = when (this) {
  is android.app.Activity -> this
  is android.content.ContextWrapper -> baseContext?.findStaffActivitySafely()
  else -> null
}

private fun moveStaffActivityToBackgroundSafely(context: android.content.Context): Boolean {
  return try {
    val activity = context.findStaffActivitySafely()
    activity?.moveTaskToBack(true) ?: false
  } catch (_: Exception) {
    false
  }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun StaffConsoleScreen(
  staffMobile: String,
  staffRole: String,
  isHindi: Boolean,
  onLogout: () -> Unit,
  isDebugDemoModeEnabled: Boolean = com.example.BuildConfig.DEBUG && DemoCredentialsProvider.isDemoModeActive,
  isServerSessionActiveOverride: Boolean? = null
) {
  val context = LocalContext.current
  val coroutineScope = rememberCoroutineScope()
  val db = remember { NityaAyuDatabase.getInstance(context) }
  val careTaskDao = remember { db.careTaskDao() }
  val handoverDao = remember { db.shiftHandoverDao() }
  val backendClient = remember { NityaAyuBackendClient.sharedInstance }
  val partnerNotificationsRepository = remember(backendClient) { BackendPartnerNotificationsRepository(backendClient) }
  var showPartnerNotifications by remember { mutableStateOf(false) }
  var partnerNotifications by remember { mutableStateOf<List<RemotePatientNotificationDto>>(emptyList()) }
  var partnerUnreadNotifications by remember { mutableStateOf(0) }
  var partnerNotificationsLoading by remember { mutableStateOf(false) }
  var focusPartnerBookingId by remember { mutableStateOf<String?>(null) }
  val isServerSessionActive =
    isServerSessionActiveOverride ?: (backendClient.isBackendConfigured && backendClient.hasActiveSessionToken())
  LaunchedEffect(isServerSessionActive) {
    if (isServerSessionActive) {
      while (true) {
        try {
          when (val result = partnerNotificationsRepository.listNotifications()) {
            is BackendApiResult.Success -> {
              partnerNotifications = result.data.items
              partnerUnreadNotifications = result.data.unreadCount
            }
            else -> Unit
          }
        } catch (_: Exception) {
          // Keep the portal available if the notification service is temporarily unreachable.
        }
        delay(60_000L)
      }
    } else {
      partnerNotifications = emptyList()
      partnerUnreadNotifications = 0
    }
  }
  val showLocalDemoSandboxSections = isDebugDemoModeEnabled && !isServerSessionActive

  val shifts = listOf(
    "MORNING_8AM_2PM" to (if (isHindi) "सुबह शिफ्ट (8 AM – 2 PM)" else "Morning Shift (8 AM – 2 PM)"),
    "AFTERNOON_2PM_8PM" to (if (isHindi) "दोपहर शिफ्ट (2 PM – 8 PM)" else "Afternoon Shift (2 PM – 8 PM)"),
    "NIGHT_8PM_8AM" to (if (isHindi) "रात शिफ्ट (8 PM – 8 AM)" else "Night Shift (8 PM – 8 AM)")
  )
  var selectedShift by remember { mutableStateOf(shifts[0].first) }

  // Isolated staff demo sandbox scope — NEVER uses a shared ward_patient_101 or real patient ID
  val defaultSandboxScope = remember(staffMobile) {
    StaffAccessPolicy.localDemoSandboxScopeForStaff(staffMobile)
  }
  var requestedScopeInput by remember { mutableStateOf("") }
  var activeTargetScope by remember(defaultSandboxScope) { mutableStateOf(defaultSandboxScope) }
  var accessRejectionMessage by remember { mutableStateOf<String?>(null) }

  val accessDecision = remember(staffMobile, activeTargetScope, isDebugDemoModeEnabled) {
    StaffAccessPolicy.evaluateAccess(
      staffMobile = staffMobile,
      targetScopeId = activeTargetScope,
      isDemoModeActive = isDebugDemoModeEnabled,
      hasServerVerifiedAuthorization = false
    )
  }

  val authorizedScopeId: String? = when (accessDecision) {
    is StaffAccessPolicy.AccessDecision.AllowedLocalDemoSandbox -> accessDecision.sandboxScopeId
    is StaffAccessPolicy.AccessDecision.AllowedServerAuthorized -> accessDecision.patientId
    is StaffAccessPolicy.AccessDecision.Denied -> null
  }

  // Observe care tasks and handovers ONLY when access policy explicitly authorizes the scope
  val tasksFlow = remember(authorizedScopeId, selectedShift) {
    if (authorizedScopeId != null) {
      careTaskDao.getTasksForShift(authorizedScopeId, selectedShift)
    } else {
      flowOf(emptyList())
    }
  }
  val handoversFlow = remember(authorizedScopeId) {
    if (authorizedScopeId != null) {
      handoverDao.getHandoversForPatient(authorizedScopeId)
    } else {
      flowOf(emptyList())
    }
  }

  val tasks by tasksFlow.collectAsState(initial = emptyList())
  val handovers by handoversFlow.collectAsState(initial = emptyList())

  var showAddTaskDialog by remember { mutableStateOf(false) }
  var showHandoverDialog by remember { mutableStateOf(false) }

  // Phase 1F-B Always-Enabled Safe BackHandler for Staff Console:
  // Closes open dialogs first, or moves Activity to background at root without invoking onLogout()
  BackHandler(enabled = true) {
    when {
      showAddTaskDialog -> showAddTaskDialog = false
      showHandoverDialog -> showHandoverDialog = false
      else -> moveStaffActivityToBackgroundSafely(context)
    }
  }

  Scaffold(
    topBar = {
      TopAppBar(
        title = {
          Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)
          ) {
            NityaAyuPortalLogoEmblem(size = 38.dp)
            Column(modifier = Modifier.weight(1f, fill = false)) {
              Text(
                text = when {
                  isServerSessionActive ->
                    if (isHindi) "स्टाफ कंसोल (सर्वर-सत्यापित सत्र)" else "Staff Console (Server-Authenticated)"
                  showLocalDemoSandboxSections ->
                    if (isHindi) "स्टाफ कंसोल (लोकल डेमो सैंडबॉक्स)" else "Staff Console (Local Demo Sandbox)"
                  else ->
                    if (isHindi) "स्टाफ कंसोल (सर्वर कनेक्शन आवश्यक)" else "Staff Console (Server Connection Required)"
                },
                style = MaterialTheme.typography.titleMedium.copy(
                  fontWeight = FontWeight.Bold,
                  color = NityaDeepEmerald
                ),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
              )
              Text(
                text = "$staffRole • $staffMobile • ${
                  if (isServerSessionActive) {
                    if (isHindi) "बैकएंड सर्वर सक्रिय" else "Backend Server Active"
                  } else {
                    if (isHindi) "कोई क्लिनिकल सर्वर नहीं" else "No Clinical Server"
                  }
                }",
                style = MaterialTheme.typography.bodySmall.copy(color = TextMuted, fontSize = 11.sp),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
              )
            }
          }
        },
        actions = {
          if (isServerSessionActive) {
            IconButton(
              onClick = {
                showPartnerNotifications = true
                coroutineScope.launch {
                  partnerNotificationsLoading = true
                  try {
                    when (val result = partnerNotificationsRepository.listNotifications()) {
                      is BackendApiResult.Success -> {
                        partnerNotifications = result.data.items
                        partnerUnreadNotifications = result.data.unreadCount
                      }
                      else -> Unit
                    }
                  } catch (_: Exception) {
                    // Keep the staff portal usable when notifications are temporarily unavailable.
                  } finally {
                    partnerNotificationsLoading = false
                  }
                }
              },
            modifier = Modifier.testTag("partner_notifications_button")
          ) {
            BadgedBox(badge = {
              if (partnerUnreadNotifications > 0) Badge { Text(partnerUnreadNotifications.coerceAtMost(99).toString()) }
            }) {
              Icon(Icons.Filled.Notifications, contentDescription = if (isHindi) "सूचनाएँ" else "Notifications", tint = NityaDeepEmerald)
            }
          }
          }
          IconButton(onClick = onLogout, modifier = Modifier.testTag("staff_logout_button")) {
            Icon(Icons.AutoMirrored.Filled.Logout, contentDescription = "Logout", tint = EmergencyRed)
          }
        },
        colors = TopAppBarDefaults.topAppBarColors(containerColor = CardWhite)
      )
    },
    floatingActionButton = {
      if (showLocalDemoSandboxSections && authorizedScopeId != null && staffRole != "PHLEBOTOMIST") {
        ExtendedFloatingActionButton(
          onClick = { showAddTaskDialog = true },
          containerColor = StaffNavy,
          contentColor = Color.White,
          modifier = Modifier.testTag("staff_fab_add_task")
        ) {
          Icon(Icons.Filled.AssignmentTurnedIn, contentDescription = null)
          Spacer(modifier = Modifier.width(8.dp))
          Text(if (isHindi) "डेमो कार्य जोड़ें" else "Add Demo Task")
        }
      }
    },
    containerColor = SurfaceBackground
  ) { padding ->
    LazyColumn(
      modifier = Modifier
        .fillMaxSize()
        .padding(padding)
        .padding(horizontal = 16.dp, vertical = 12.dp),
      verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
      // Phase 8D: Authenticated Staff Home-Care Server Operations (Availability, Assignments, Shift OTP, Care Tasks, Handover)
      item {
        StaffServerOperationsSection(
          staffRole = staffRole,
          isHindi = isHindi,
          backendClient = backendClient,
          onSessionExpired = { onLogout() },
          focusBookingId = focusPartnerBookingId
        )
      }

      // Day 2 / Checkpoint 4.5-B1: Authenticated Partner Marketplace Console (Onboarding, Catalog, Slots, Booking OTP, Payouts)
      item {
        PartnerMarketplaceConsoleSection(
          staffRole = staffRole,
          isHindi = isHindi,
          backendClient = backendClient,
          onSessionExpired = { onLogout() }
        )
      }

      if (staffRole == "LAB") {
        item(key = "lab_collector_assignment") {
          if (isServerSessionActive) {
            LabCollectorAssignmentSection(
              isHindi = isHindi,
              backendClient = backendClient,
              onSessionExpired = onLogout
            )
          }
        }
      }

      if (staffRole == "PHLEBOTOMIST") {
        item(key = "lab_collector_dashboard") {
          if (isServerSessionActive) {
            LabCollectorDashboardSection(
              isHindi = isHindi,
              backendClient = backendClient,
              onSessionExpired = onLogout
            )
          } else {
            Card(
              modifier = Modifier.fillMaxWidth(),
              colors = CardDefaults.cardColors(containerColor = CardWhite)
            ) {
              Text(
                text = if (isHindi) "कलेक्टर की बुकिंग देखने के लिए अपने सत्यापित खाते से लॉगिन करें।"
                  else "Sign in to your verified account to view collector assignments.",
                modifier = Modifier.padding(16.dp),
                color = TextMuted
              )
            }
          }
        }
      }

      if (showLocalDemoSandboxSections && staffRole != "PHLEBOTOMIST") {
        // Prominent Local Demo & Patient Data Protection Banner
        item {
          Card(
          shape = RoundedCornerShape(12.dp),
          colors = CardDefaults.cardColors(containerColor = WarningLight),
          modifier = Modifier.fillMaxWidth().testTag("staff_demo_warning_banner")
        ) {
          Row(
            modifier = Modifier.padding(14.dp),
            verticalAlignment = Alignment.Top
          ) {
            Icon(
              Icons.Filled.Shield,
              contentDescription = null,
              tint = WarningAmber,
              modifier = Modifier.size(22.dp)
            )
            Spacer(modifier = Modifier.width(10.dp))
            Column {
              Text(
                text = if (isHindi)
                  "लोकल डेमो कार्यप्रणाली • वास्तविक क्लिनिकल संचालन नहीं"
                else
                  "LOCAL DEMO WORKFLOW • NOT REAL CLINICAL OPERATIONS",
                fontWeight = FontWeight.Bold,
                fontSize = 12.sp,
                color = WarningAmber
              )
              Spacer(modifier = Modifier.height(4.dp))
              Text(
                text = if (isHindi)
                  "अस्पताल सर्वर प्रमाणीकरण (RBAC) और मरीज की सहमति (ABDM) जुड़ी नहीं है। किसी भी वास्तविक मरीज के रिकॉर्ड को देखना या बदलना अवरुद्ध है। नीचे दिए गए कार्य केवल आपके व्यक्तिगत लोकल डेमो सैंडबॉक्स ($defaultSandboxScope) में सहेजे जाते हैं।"
                else
                  "Hospital RBAC and patient consent verification servers are not connected. Viewing or modifying another patient's clinical records is strictly blocked. Items below are isolated to your personal local demo sandbox ($defaultSandboxScope).",
                fontSize = 11.sp,
                color = TextDark,
                lineHeight = 15.sp
              )
            }
          }
        }
      }

      // Patient Record Authorization Gate Card
      item {
        Card(
          shape = RoundedCornerShape(12.dp),
          colors = CardDefaults.cardColors(containerColor = CardWhite),
          border = BorderStroke(1.dp, BorderMuted),
          modifier = Modifier.fillMaxWidth().testTag("staff_patient_access_gate_card")
        ) {
          Column(modifier = Modifier.padding(12.dp)) {
            Text(
              text = if (isHindi)
                "मरीज रिकॉर्ड एक्सेस सुरक्षा जांच (Patient Record Access Gate)"
              else
                "Patient Record Authorization Gate",
              fontWeight = FontWeight.Bold,
              fontSize = 13.sp,
              color = TextDark
            )
            Text(
              text = if (isHindi)
                "सक्रिय दायरा: ${authorizedScopeId ?: "अवरुद्ध"} (बिना सर्वर अनुमति के वास्तविक मरीज आईडी अस्वीकार कर दी जाएगी)"
              else
                "Active Scope: ${authorizedScopeId ?: "BLOCKED"} (Real patient IDs are rejected without verified server consent)",
              fontSize = 11.sp,
              color = TextMuted
            )
            Spacer(modifier = Modifier.height(8.dp))
            Row(
              modifier = Modifier.fillMaxWidth(),
              verticalAlignment = Alignment.CenterVertically,
              horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
              OutlinedTextField(
                value = requestedScopeInput,
                onValueChange = { requestedScopeInput = it },
                label = {
                  Text(
                    if (isHindi) "मरीज आईडी जांचें (उदा. patient_9876543210)" else "Verify Patient ID Access",
                    fontSize = 11.sp
                  )
                },
                singleLine = true,
                modifier = Modifier.weight(1f).testTag("staff_patient_lookup_input")
              )
              Button(
                onClick = {
                  val check = StaffAccessPolicy.evaluateAccess(
                    staffMobile = staffMobile,
                    targetScopeId = requestedScopeInput,
                    isDemoModeActive = isDebugDemoModeEnabled,
                    hasServerVerifiedAuthorization = false
                  )
                  when (check) {
                    is StaffAccessPolicy.AccessDecision.Denied -> {
                      accessRejectionMessage = if (isHindi) check.reasonHi else check.reasonEn
                    }
                    is StaffAccessPolicy.AccessDecision.AllowedLocalDemoSandbox -> {
                      accessRejectionMessage = null
                      activeTargetScope = check.sandboxScopeId
                    }
                    is StaffAccessPolicy.AccessDecision.AllowedServerAuthorized -> {
                      accessRejectionMessage = null
                      activeTargetScope = check.patientId
                    }
                  }
                },
                colors = ButtonDefaults.buttonColors(containerColor = StaffNavy),
                shape = RoundedCornerShape(8.dp),
                modifier = Modifier.testTag("staff_patient_lookup_btn")
              ) {
                Text(if (isHindi) "जांचें" else "Check", fontSize = 12.sp)
              }
            }

            accessRejectionMessage?.let { msg ->
              Spacer(modifier = Modifier.height(8.dp))
              Card(
                shape = RoundedCornerShape(8.dp),
                colors = CardDefaults.cardColors(containerColor = EmergencyBg),
                modifier = Modifier.fillMaxWidth().testTag("staff_access_denied_banner")
              ) {
                Row(
                  modifier = Modifier.padding(10.dp),
                  verticalAlignment = Alignment.CenterVertically
                ) {
                  Icon(Icons.Filled.Lock, contentDescription = null, tint = EmergencyRed, modifier = Modifier.size(16.dp))
                  Spacer(modifier = Modifier.width(8.dp))
                  Text(text = msg, color = EmergencyRed, fontSize = 11.sp, fontWeight = FontWeight.Medium)
                }
              }
            }
          }
        }
      }

      // Shift selector tabs (Preserves 8 AM–2 PM, 2 PM–8 PM, 8 PM–8 AM)
      item {
        Card(
          shape = RoundedCornerShape(12.dp),
          colors = CardDefaults.cardColors(containerColor = CardWhite),
          border = BorderStroke(1.dp, BorderMuted),
          modifier = Modifier.fillMaxWidth()
        ) {
          Column(modifier = Modifier.padding(12.dp)) {
            Text(
              text = if (isHindi) "सक्रिय शिफ्ट चुनें (Select Shift):" else "Select Active Shift Schedule:",
              fontWeight = FontWeight.SemiBold,
              fontSize = 12.sp,
              color = TextDark
            )
            Spacer(modifier = Modifier.height(8.dp))
            FlowRow(
              modifier = Modifier.fillMaxWidth(),
              horizontalArrangement = Arrangement.spacedBy(6.dp),
              verticalArrangement = Arrangement.spacedBy(4.dp)
            ) {
              shifts.forEach { (shiftCode, label) ->
                FilterChip(
                  selected = selectedShift == shiftCode,
                  onClick = { selectedShift = shiftCode },
                  label = { Text(label, fontSize = 11.sp) }
                )
              }
            }
          }
        }
      }

      // Handover Status Quick Card (Labeled Local Demo)
      item {
        Card(
          shape = RoundedCornerShape(14.dp),
          colors = CardDefaults.cardColors(containerColor = StaffNavy),
          modifier = Modifier.fillMaxWidth()
        ) {
          Column(modifier = Modifier.padding(16.dp)) {
            Row(
              modifier = Modifier.fillMaxWidth(),
              horizontalArrangement = Arrangement.SpaceBetween,
              verticalAlignment = Alignment.CenterVertically
            ) {
              Column(modifier = Modifier.weight(1f)) {
                Text(
                  text = if (isHindi) "शिफ्ट हैंडओवर (लोकल डेमो नोट)" else "Shift Handover (Local Demo Note)",
                  fontWeight = FontWeight.Bold,
                  fontSize = 15.sp,
                  color = Color.White
                )
                Text(
                  text = if (isHindi)
                    "कोई SMS/सर्वर OTP सत्यापन नहीं • केवल लोकल सैंडबॉक्स लॉग"
                  else
                    "No server/SMS OTP verification • Local demo sandbox log only",
                  fontSize = 11.sp,
                  color = Color.White.copy(alpha = 0.8f)
                )
              }
              Spacer(modifier = Modifier.width(8.dp))
              Button(
                onClick = { showHandoverDialog = true },
                enabled = authorizedScopeId != null,
                colors = ButtonDefaults.buttonColors(containerColor = AyushmanOrange),
                shape = RoundedCornerShape(8.dp),
                modifier = Modifier.testTag("staff_record_handover_btn")
              ) {
                Text(
                  if (isHindi) "डेमो हैंडओवर" else "Log Demo Handover",
                  fontWeight = FontWeight.Bold,
                  fontSize = 12.sp
                )
              }
            }
          }
        }
      }

      // Tasks Section Header
      item {
        SectionHeader(
          title = if (isHindi) "लोकल डेमो कार्य सूची (Demo Sandbox Tasks)" else "Local Demo Care Tasks (Sandbox)",
          subtitle = if (isHindi) "गैर-क्लिनिकल डेमो" else "Non-Clinical Demo"
        )
      }

      if (tasks.isEmpty()) {
        item {
          Card(
            shape = RoundedCornerShape(12.dp),
            colors = CardDefaults.cardColors(containerColor = CardWhite),
            border = BorderStroke(1.dp, BorderMuted),
            modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp)
          ) {
            Column(
              modifier = Modifier.padding(24.dp).fillMaxWidth(),
              horizontalAlignment = Alignment.CenterHorizontally
            ) {
              Icon(Icons.Filled.AssignmentLate, contentDescription = null, tint = TextMuted, modifier = Modifier.size(36.dp))
              Spacer(modifier = Modifier.height(8.dp))
              Text(
                text = if (isHindi) "इस शिफ्ट के डेमो सैंडबॉक्स में कोई कार्य नहीं है" else "No demo tasks logged for this shift",
                fontWeight = FontWeight.Bold,
                fontSize = 14.sp,
                color = TextDark
              )
              Text(
                text = if (isHindi)
                  "अपने लोकल सैंडबॉक्स में परीक्षण कार्य जोड़ने के लिए नीचे बटन दबाएं।"
                else
                  "Tap 'Add Demo Task' below to test local Room persistence in your isolated staff sandbox.",
                fontSize = 12.sp,
                color = TextMuted
              )
            }
          }
        }
      }

      items(tasks, key = { it.id }) { task ->
        Card(
          shape = RoundedCornerShape(12.dp),
          colors = CardDefaults.cardColors(
            containerColor = if (task.isCompleted) SuccessLight.copy(alpha = 0.5f) else CardWhite
          ),
          border = BorderStroke(1.dp, if (task.isCompleted) SuccessGreen.copy(alpha = 0.35f) else BorderMuted),
          elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
          modifier = Modifier.fillMaxWidth().testTag("task_item_${task.id}")
        ) {
          Row(
            modifier = Modifier.padding(14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
          ) {
            Row(modifier = Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically) {
              Checkbox(
                checked = task.isCompleted,
                onCheckedChange = { checked ->
                  val scope = authorizedScopeId ?: return@Checkbox
                  coroutineScope.launch {
                    careTaskDao.updateTaskCompletion(
                      patientId = scope,
                      id = task.id,
                      isCompleted = checked,
                      completedAt = if (checked) System.currentTimeMillis() else null,
                      completedByStaffRole = if (checked) staffRole else null
                    )
                  }
                },
                modifier = Modifier.testTag("task_check_${task.id}")
              )
              Spacer(modifier = Modifier.width(8.dp))
              Column {
                Text(
                  text = if (isHindi) task.taskDescriptionHi else task.taskDescriptionEn,
                  fontWeight = FontWeight.SemiBold,
                  fontSize = 14.sp,
                  color = TextDark
                )
                Text(
                  text = if (isHindi) {
                    "निर्धारित समय: ${task.scheduledTime} • [लोकल डेमो / LOCAL DEMO]" +
                      if (task.completedByStaffRole != null) " • पूर्णकर्ता: ${task.completedByStaffRole}" else ""
                  } else {
                    "Scheduled: ${task.scheduledTime} • [LOCAL DEMO]" +
                      if (task.completedByStaffRole != null) " • Marked by: ${task.completedByStaffRole}" else ""
                  },
                  fontSize = 12.sp,
                  color = TextMuted
                )
              }
            }

            IconButton(
              onClick = {
                val scope = authorizedScopeId ?: return@IconButton
                coroutineScope.launch {
                  careTaskDao.delete(scope, task.id)
                }
              }
            ) {
              Icon(Icons.Filled.DeleteOutline, contentDescription = "Delete", tint = TextMuted)
            }
          }
        }
      }

      // Recent Handover Logs
      if (handovers.isNotEmpty()) {
        item {
          Spacer(modifier = Modifier.height(10.dp))
          SectionHeader(
            title = if (isHindi) "लोकल डेमो हैंडओवर लॉग" else "Local Demo Handover History",
            subtitle = if (isHindi) "असत्यापित डेमो" else "Unverified Local Demo"
          )
        }

        items(handovers.take(3), key = { it.id }) { handover ->
          Card(
            shape = RoundedCornerShape(12.dp),
            colors = CardDefaults.cardColors(containerColor = CardWhite),
            border = BorderStroke(1.dp, BorderMuted),
            modifier = Modifier.fillMaxWidth()
          ) {
            Column(modifier = Modifier.padding(12.dp)) {
              Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
              ) {
                Text(
                  text = "${handover.outgoingStaffRole} ➔ ${handover.incomingStaffRole}",
                  fontWeight = FontWeight.Bold,
                  fontSize = 13.sp,
                  color = TextDark,
                  modifier = Modifier.weight(1f).padding(end = 8.dp)
                )
                StatusPill(
                  text = if (handover.isServerVerified) {
                    if (isHindi) "सर्वर सत्यापित (Server Verified)" else "Server Verified"
                  } else {
                    if (isHindi) "लोकल डेमो (असत्यापित)" else "Local Demo (Unverified)"
                  },
                  bg = if (handover.isServerVerified) SuccessLight else WarningLight,
                  textColor = if (handover.isServerVerified) SuccessGreen else WarningAmber
                )
              }
              Spacer(modifier = Modifier.height(4.dp))
              Text(
                text = if (isHindi) "डेमो नोट्स: ${handover.handoverNotes}" else "Demo Notes: ${handover.handoverNotes}",
                fontSize = 12.sp,
                color = TextMuted
              )
              if (!handover.isServerVerified) {
                Text(
                  text = if (isHindi)
                    "• स्थानीय डेमो प्रविष्टि (कोई सर्वर या OTP सत्यापन नहीं)"
                  else
                    "• Local demo sandbox entry (No server authorization or SMS OTP verification)",
                  fontSize = 12.sp,
                  color = TextMuted,
                  modifier = Modifier.padding(top = 2.dp)
                )
              }
            }
          }
        }
        }
      }

      item {
        Spacer(modifier = Modifier.height(72.dp))
      }
    }
  }

  // Add Task Modal
  if (showLocalDemoSandboxSections && showAddTaskDialog && authorizedScopeId != null) {
    var taskDesc by remember { mutableStateOf("") }
    var taskTime by remember { mutableStateOf("10:00 AM") }

    AlertDialog(
      onDismissRequest = { showAddTaskDialog = false },
      title = {
        Text(
          text = if (isHindi) "नया लोकल डेमो कार्य जोड़ें" else "Add Local Demo Care Task",
          fontWeight = FontWeight.Bold
        )
      },
      text = {
        Column(
          modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .imePadding(),
          verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
          Text(
            text = if (isHindi)
              "यह कार्य केवल आपके लोकल डेमो सैंडबॉक्स ($authorizedScopeId) में सहेजा जाएगा।"
            else
              "Saved strictly to your isolated local demo sandbox ($authorizedScopeId), not a real patient record.",
            fontSize = 11.sp,
            color = TextMuted
          )
          OutlinedTextField(
            value = taskDesc,
            onValueChange = { taskDesc = it },
            label = { Text(if (isHindi) "डेमो कार्य विवरण" else "Demo Task Description") },
            modifier = Modifier.fillMaxWidth().testTag("add_task_desc")
          )
          OutlinedTextField(
            value = taskTime,
            onValueChange = { taskTime = it },
            label = { Text(if (isHindi) "समय (उदा. 10:00 AM)" else "Scheduled Time") },
            modifier = Modifier.fillMaxWidth().testTag("add_task_time")
          )
        }
      },
      confirmButton = {
        Button(
          onClick = {
            if (taskDesc.isNotBlank()) {
              val newTask = CareTaskEntity(
                id = "task_${UUID.randomUUID().toString().substring(0, 8)}",
                patientId = authorizedScopeId,
                shiftSchedule = selectedShift,
                taskDescriptionEn = taskDesc.trim(),
                taskDescriptionHi = taskDesc.trim(),
                scheduledTime = taskTime.trim(),
                isCompleted = false,
                isServerVerified = false
              )
              coroutineScope.launch {
                careTaskDao.insert(newTask)
                showAddTaskDialog = false
              }
            }
          },
          colors = ButtonDefaults.buttonColors(containerColor = StaffNavy),
          modifier = Modifier.testTag("add_task_confirm")
        ) {
          Text(if (isHindi) "डेमो कार्य सहेजें" else "Save Demo Task")
        }
      },
      dismissButton = {
        TextButton(onClick = { showAddTaskDialog = false }) {
          Text(if (isHindi) "रद्द करें" else "Cancel")
        }
      }
    )
  }

  // Handover Modal (Honest Local Demo — No Fake OTP Verification)
  if (showLocalDemoSandboxSections && showHandoverDialog && authorizedScopeId != null) {
    var incomingStaffRole by remember { mutableStateOf("Medical Officer (चिकित्सा अधिकारी)") }
    var handoverNotes by remember { mutableStateOf("") }

    AlertDialog(
      onDismissRequest = { showHandoverDialog = false },
      title = {
        Text(
          text = if (isHindi) "लोकल डेमो शिफ्ट हैंडओवर" else "Log Local Demo Shift Handover",
          fontWeight = FontWeight.Bold
        )
      },
      text = {
        Column(
          modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .imePadding(),
          verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
          Card(
            shape = RoundedCornerShape(8.dp),
            colors = CardDefaults.cardColors(containerColor = WarningLight),
            modifier = Modifier.fillMaxWidth()
          ) {
            Text(
              text = if (isHindi)
                "नोट: वास्तविक OTP और सर्वर सत्यापन उपलब्ध नहीं है। यह प्रविष्टि केवल असत्यापित लोकल डेमो के रूप में सहेजी जाएगी।"
              else
                "Notice: Real server authentication and SMS OTP verification are not connected. This entry is saved strictly as an unverified local demo note.",
              fontSize = 11.sp,
              color = TextDark,
              modifier = Modifier.padding(10.dp)
            )
          }
          Text(
            text = if (isHindi) "जाने वाले स्टाफ का पद (Outgoing Role): $staffRole" else "Outgoing Role: $staffRole",
            fontSize = 12.sp,
            fontWeight = FontWeight.SemiBold
          )
          OutlinedTextField(
            value = incomingStaffRole,
            onValueChange = { incomingStaffRole = it },
            label = { Text(if (isHindi) "आने वाले स्टाफ का पद" else "Incoming Staff Role") },
            modifier = Modifier.fillMaxWidth()
          )
          OutlinedTextField(
            value = handoverNotes,
            onValueChange = { handoverNotes = it },
            label = { Text(if (isHindi) "डेमो हैंडओवर नोट्स" else "Local Demo Handover Notes") },
            modifier = Modifier.fillMaxWidth()
          )
        }
      },
      confirmButton = {
        Button(
          onClick = {
            val newHandover = ShiftHandoverEntity(
              id = "handover_${UUID.randomUUID().toString().substring(0, 8)}",
              patientId = authorizedScopeId,
              shiftSchedule = selectedShift,
              outgoingStaffRole = staffRole,
              incomingStaffRole = incomingStaffRole.trim(),
              startOtpVerified = false,
              endOtpVerified = false,
              handoverNotes = handoverNotes.ifBlank { "[LOCAL DEMO] Sample shift note." },
              completedAt = System.currentTimeMillis(),
              isServerVerified = false
            )
            coroutineScope.launch {
              handoverDao.insert(newHandover)
              showHandoverDialog = false
            }
          },
          colors = ButtonDefaults.buttonColors(containerColor = StaffNavy)
        ) {
          Text(if (isHindi) "डेमो नोट सहेजें" else "Save Demo Note")
        }
      },
      dismissButton = {
        TextButton(onClick = { showHandoverDialog = false }) {
          Text(if (isHindi) "रद्द करें" else "Cancel")
        }
      }
    )

  if (showPartnerNotifications) {
    AlertDialog(
      onDismissRequest = { showPartnerNotifications = false },
      title = {
        Row(verticalAlignment = Alignment.CenterVertically) {
          Icon(Icons.Filled.Notifications, contentDescription = null, tint = NityaDeepEmerald)
          Spacer(Modifier.width(8.dp))
          Text(if (isHindi) "आपकी सूचनाएँ" else "Your notifications")
          if (partnerUnreadNotifications > 0) {
            Spacer(Modifier.width(8.dp))
            Badge { Text(partnerUnreadNotifications.coerceAtMost(99).toString()) }
          }
        }
      },
      text = {
        Column(
          modifier = Modifier.fillMaxWidth().heightIn(max = 420.dp).verticalScroll(rememberScrollState()),
          verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
          if (partnerNotificationsLoading) LinearProgressIndicator(Modifier.fillMaxWidth())
          if (!partnerNotificationsLoading && partnerNotifications.isEmpty()) {
            Text(if (isHindi) "अभी कोई सूचना नहीं है।" else "No notifications yet.")
          }
          partnerNotifications.forEach { item ->
            Card(colors = CardDefaults.cardColors(containerColor = if (item.isRead) CardWhite else TealLight.copy(alpha = 0.35f))) {
              Column(Modifier.fillMaxWidth().padding(10.dp)) {
                Text(if (isHindi) item.titleHi else item.titleEn, fontWeight = FontWeight.Bold, color = NityaDeepEmerald)
                Spacer(Modifier.height(4.dp))
                Text(if (isHindi) item.bodyHi else item.bodyEn, fontSize = 13.sp)
                if (item.targetType == "MARKETPLACE_BOOKING" && !item.targetId.isNullOrBlank()) {
                  TextButton(onClick = {
                    focusPartnerBookingId = item.targetId
                    showPartnerNotifications = false
                    if (!item.isRead) {
                      coroutineScope.launch {
                        try {
                          when (val result = partnerNotificationsRepository.markRead(item.id)) {
                            is BackendApiResult.Success -> if (result.data) {
                              partnerNotifications = partnerNotifications.map { row -> if (row.id == item.id) row.copy(readAt = java.time.Instant.now().toString()) else row }
                              partnerUnreadNotifications = (partnerUnreadNotifications - 1).coerceAtLeast(0)
                            }
                            else -> Unit
                          }
                        } catch (_: Exception) {
                          // Keep the item unread until the server confirms it was read.
                        }
                      }
                    }
                  }) { Text(if (isHindi) "बुकिंग खोलें" else "Open booking") }
                }
                if (!item.isRead) {
                  TextButton(onClick = {
                    coroutineScope.launch {
                      try {
                        when (val result = partnerNotificationsRepository.markRead(item.id)) {
                          is BackendApiResult.Success -> if (result.data) {
                            partnerNotifications = partnerNotifications.map { row -> if (row.id == item.id) row.copy(readAt = java.time.Instant.now().toString()) else row }
                            partnerUnreadNotifications = (partnerUnreadNotifications - 1).coerceAtLeast(0)
                          }
                          else -> Unit
                        }
                      } catch (_: Exception) {
                        // Keep the item unread until the server confirms it was read.
                      }
                    }
                  }) { Text(if (isHindi) "पढ़ लिया" else "Mark read") }
                }
              }
            }
          }
        }
      },
      confirmButton = {
        Row(verticalAlignment = Alignment.CenterVertically) {
          if (partnerUnreadNotifications > 0) {
            TextButton(
              enabled = !partnerNotificationsLoading,
              onClick = {
                coroutineScope.launch {
                  partnerNotificationsLoading = true
                  try {
                    when (val result = partnerNotificationsRepository.markAllRead()) {
                      is BackendApiResult.Success -> {
                        val readAt = java.time.Instant.now().toString()
                        partnerNotifications = partnerNotifications.map { row ->
                          if (row.isRead) row else row.copy(readAt = readAt)
                        }
                        partnerUnreadNotifications = 0
                      }
                      else -> Unit
                    }
                  } catch (_: Exception) {
                    // Keep the unread count unless the server confirms the action.
                  } finally {
                    partnerNotificationsLoading = false
                  }
                }
              }
            ) { Text(if (isHindi) "सभी पढ़ें" else "Mark all read") }
          }
          TextButton(onClick = { showPartnerNotifications = false }) {
            Text(if (isHindi) "बंद करें" else "Close")
          }
        }
      }
    )
  }
  }
}
