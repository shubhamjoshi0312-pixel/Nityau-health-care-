package com.example.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.data.local.NityaAyuDatabase
import com.example.data.local.entity.PatientLocalProfileEntity
import com.example.data.local.entity.SelfReportedVitalEntity
import com.example.data.remote.NityaAyuBackendClient
import com.example.ui.components.HomeCareAndServerSyncSection
import com.example.ui.components.SectionHeader
import com.example.ui.components.StatusPill
import com.example.ui.components.VitalMetricCard
import com.example.ui.components.VoiceAssistantActionType
import com.example.ui.components.VoiceAssistantContextSummary
import com.example.ui.components.VoiceAssistantDialog
import com.example.ui.theme.*
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID

enum class NavigationTab {
  HOME,
  MEDICINE,
  EMERGENCY,
  FAMILY,
  RECORDS
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PatientPortalScreen(
  patientId: String,
  isGuest: Boolean,
  isHindi: Boolean,
  initialTab: NavigationTab = NavigationTab.HOME,
  openRemindersTrigger: Int = 0,
  onLanguageToggle: () -> Unit,
  onLogout: () -> Unit
) {
  val context = LocalContext.current
  val coroutineScope = rememberCoroutineScope()
  val db = remember { NityaAyuDatabase.getInstance(context) }
  val profileDao = remember { db.patientLocalProfileDao() }
  val vitalDao = remember { db.selfReportedVitalDao() }
  val reminderDao = remember { db.medicineReminderDao() }
  val contactDao = remember { db.emergencyContactDao() }

  val patientProfile by profileDao.getProfileForPatient(patientId).collectAsState(initial = null)
  val selfReportedVitals by vitalDao.getVitalsForPatient(patientId).collectAsState(initial = emptyList())
  val reminders by reminderDao.getRemindersForPatient(patientId).collectAsState(initial = emptyList())
  val contacts by contactDao.getContactsForPatient(patientId).collectAsState(initial = emptyList())

  var activeTab by remember { mutableStateOf(initialTab) }
  var showVoiceModal by remember { mutableStateOf(false) }

  LaunchedEffect(initialTab, openRemindersTrigger) {
    if (initialTab == NavigationTab.MEDICINE || openRemindersTrigger > 0) {
      activeTab = NavigationTab.MEDICINE
    }
  }

  val voiceContextSummary = remember(reminders, contacts, selfReportedVitals, patientProfile) {
    val activeReminders = reminders.filter { it.isEnabled && !it.isTaken }
    val nextRem = activeReminders.firstOrNull()?.let { "${it.medicineName} @ ${it.snoozedUntil ?: it.scheduledTime}" }
    val hasProfile = patientProfile != null && (
      patientProfile!!.bloodGroup.isNotBlank() ||
        patientProfile!!.allergies.isNotBlank() ||
        patientProfile!!.city.isNotBlank() ||
        patientProfile!!.pincode.isNotBlank()
      )
    VoiceAssistantContextSummary(
      activeRemindersCount = activeReminders.size,
      nextReminderSummary = nextRem,
      emergencyContactsCount = contacts.size,
      selfReportedVitalsCount = selfReportedVitals.size,
      hasProfileSaved = hasProfile,
      isBackendConnected = NityaAyuBackendClient.sharedInstance.isBackendConfigured &&
        NityaAyuBackendClient.sharedInstance.hasActiveSessionToken()
    )
  }

  Scaffold(
    topBar = {
      TopAppBar(
        title = {
          Column {
            Text(
              text = if (isHindi) "नित्यायु स्वास्थ्य पोर्टल" else "NityaAyu Patient Care",
              style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold)
            )
            Text(
              text = if (isGuest) {
                if (isHindi) "अतिथि सत्र (अस्थायी पूर्वावलोकन)" else "Guest Session (Ephemeral Preview)"
              } else {
                if (isHindi) "सक्रिय मरीज: $patientId" else "Patient ID: $patientId"
              },
              style = MaterialTheme.typography.bodySmall.copy(color = TextMuted, fontSize = 11.sp)
            )
          }
        },
        actions = {
          IconButton(
            onClick = { showVoiceModal = true },
            modifier = Modifier.testTag("portal_voice_btn")
          ) {
            Icon(Icons.Filled.Mic, contentDescription = "Voice Assistant", tint = TealPrimary)
          }
          TextButton(onClick = onLanguageToggle, modifier = Modifier.testTag("portal_lang_toggle")) {
            Text(if (isHindi) "EN" else "हिंदी", color = TealPrimary, fontWeight = FontWeight.Bold)
          }
          IconButton(onClick = onLogout, modifier = Modifier.testTag("portal_logout_btn")) {
            Icon(Icons.AutoMirrored.Filled.Logout, contentDescription = "Logout", tint = EmergencyRed)
          }
        },
        colors = TopAppBarDefaults.topAppBarColors(containerColor = CardWhite)
      )
    },
    bottomBar = {
      NavigationBar(containerColor = CardWhite) {
        NavigationBarItem(
          selected = activeTab == NavigationTab.HOME,
          onClick = { activeTab = NavigationTab.HOME },
          icon = { Icon(Icons.Filled.Home, contentDescription = null) },
          label = { Text(if (isHindi) "होम" else "Home", fontSize = 11.sp) },
          modifier = Modifier.testTag("tab_home")
        )
        NavigationBarItem(
          selected = activeTab == NavigationTab.MEDICINE,
          onClick = { activeTab = NavigationTab.MEDICINE },
          icon = { Icon(Icons.Filled.Medication, contentDescription = null) },
          label = { Text(if (isHindi) "दवाएं" else "Medicines", fontSize = 11.sp) },
          modifier = Modifier.testTag("tab_medicine")
        )
        NavigationBarItem(
          selected = activeTab == NavigationTab.EMERGENCY,
          onClick = { activeTab = NavigationTab.EMERGENCY },
          icon = { Icon(Icons.Filled.Emergency, contentDescription = null, tint = EmergencyRed) },
          label = { Text(if (isHindi) "SOS" else "SOS", fontSize = 11.sp, color = EmergencyRed) },
          modifier = Modifier.testTag("tab_sos")
        )
        NavigationBarItem(
          selected = activeTab == NavigationTab.FAMILY,
          onClick = { activeTab = NavigationTab.FAMILY },
          icon = { Icon(Icons.Filled.Groups, contentDescription = null) },
          label = { Text(if (isHindi) "परिवार" else "Family", fontSize = 11.sp) },
          modifier = Modifier.testTag("tab_family")
        )
        NavigationBarItem(
          selected = activeTab == NavigationTab.RECORDS,
          onClick = { activeTab = NavigationTab.RECORDS },
          icon = { Icon(Icons.Filled.Badge, contentDescription = null) },
          label = { Text(if (isHindi) "ABHA" else "Records", fontSize = 11.sp) },
          modifier = Modifier.testTag("tab_records")
        )
      }
    },
    containerColor = SurfaceBackground
  ) { padding ->
    Box(modifier = Modifier.fillMaxSize().padding(padding)) {
      when (activeTab) {
        NavigationTab.HOME -> {
          HomeDashboardContent(
            patientId = patientId,
            isHindi = isHindi,
            patientProfile = patientProfile,
            selfReportedVitals = selfReportedVitals,
            onSaveProfile = { bloodGroup, allergies, city, pincode ->
              coroutineScope.launch {
                val now = System.currentTimeMillis()
                profileDao.upsert(
                  PatientLocalProfileEntity(
                    patientId = patientId,
                    bloodGroup = bloodGroup.trim(),
                    allergies = allergies.trim(),
                    city = city.trim(),
                    pincode = pincode.trim(),
                    isClinicianVerified = false,
                    updatedAt = now,
                    createdAt = patientProfile?.createdAt ?: now
                  )
                )
              }
            },
            onLogSelfVital = { sys, dia, pulse, spo2, glucose, notes ->
              coroutineScope.launch {
                val now = System.currentTimeMillis()
                vitalDao.insert(
                  SelfReportedVitalEntity(
                    id = "vital_${UUID.randomUUID().toString().substring(0, 8)}",
                    patientId = patientId,
                    systolicBp = sys,
                    diastolicBp = dia,
                    pulseBpm = pulse,
                    spo2Percent = spo2,
                    bloodGlucoseMgDl = glucose,
                    notes = notes.trim(),
                    isClinicianVerified = false,
                    recordedAt = now,
                    createdAt = now
                  )
                )
              }
            },
            onDeleteSelfVital = { id ->
              coroutineScope.launch {
                vitalDao.delete(patientId, id)
              }
            },
            onOpenMedicines = { activeTab = NavigationTab.MEDICINE },
            onOpenEmergency = { activeTab = NavigationTab.EMERGENCY },
            onOpenVoice = { showVoiceModal = true },
            isGuest = isGuest,
            onSessionExpiredOrRevoked = onLogout
          )
        }
        NavigationTab.MEDICINE -> {
          MedicineRemindersScreen(
            patientId = patientId,
            isHindi = isHindi,
            onBack = { activeTab = NavigationTab.HOME }
          )
        }
        NavigationTab.EMERGENCY -> {
          EmergencySosScreen(
            patientId = patientId,
            isHindi = isHindi,
            onBack = { activeTab = NavigationTab.HOME }
          )
        }
        NavigationTab.FAMILY -> {
          FamilyCareCircleContent(
            patientId = patientId,
            isHindi = isHindi,
            onOpenEmergency = { activeTab = NavigationTab.EMERGENCY }
          )
        }
        NavigationTab.RECORDS -> {
          AbhaRecordsContent(
            patientId = patientId,
            isHindi = isHindi
          )
        }
      }
    }
  }

  // Voice Assistant Modal wired to real local state and real navigation actions
  if (showVoiceModal) {
    VoiceAssistantDialog(
      isHindi = isHindi,
      contextSummary = voiceContextSummary,
      onDismiss = { showVoiceModal = false },
      onAction = { _ -> },
      onNavigateAction = { actionType ->
        when (actionType) {
          VoiceAssistantActionType.OPEN_MEDICINES -> activeTab = NavigationTab.MEDICINE
          VoiceAssistantActionType.OPEN_EMERGENCY -> activeTab = NavigationTab.EMERGENCY
          VoiceAssistantActionType.OPEN_RECORDS -> activeTab = NavigationTab.RECORDS
          VoiceAssistantActionType.EXPLAIN_UNAVAILABLE_STAFF_TELECONSULT -> {
            // Truthfully explains offline status in-dialog; no fake screen exists
          }
        }
      }
    )
  }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun HomeDashboardContent(
  patientId: String,
  isHindi: Boolean,
  patientProfile: PatientLocalProfileEntity?,
  selfReportedVitals: List<SelfReportedVitalEntity>,
  onSaveProfile: (bloodGroup: String, allergies: String, city: String, pincode: String) -> Unit,
  onLogSelfVital: (sys: Int?, dia: Int?, pulse: Int?, spo2: Int?, glucose: Int?, notes: String) -> Unit,
  onDeleteSelfVital: (id: String) -> Unit,
  onOpenMedicines: () -> Unit,
  onOpenEmergency: () -> Unit,
  onOpenVoice: () -> Unit,
  isGuest: Boolean = false,
  onSessionExpiredOrRevoked: () -> Unit = {}
) {
  // Normal patient dashboard never displays fabricated clinical readings by default
  var showSampleVitalsPreview by remember { mutableStateOf(false) }
  var showEditProfileDialog by remember { mutableStateOf(false) }
  var showLogVitalDialog by remember { mutableStateOf(false) }

  val latestSelfVital = selfReportedVitals.firstOrNull()
  val hasProfileDetails = patientProfile != null && (
    patientProfile.bloodGroup.isNotBlank() ||
      patientProfile.allergies.isNotBlank() ||
      patientProfile.city.isNotBlank() ||
      patientProfile.pincode.isNotBlank()
    )

  LazyColumn(
    modifier = Modifier
      .fillMaxSize()
      .padding(horizontal = 16.dp, vertical = 12.dp),
    verticalArrangement = Arrangement.spacedBy(14.dp)
  ) {
    // Hero Rural Vani Banner
    item {
      Card(
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = TealLight),
        modifier = Modifier.fillMaxWidth().clickable { onOpenVoice() }
      ) {
        Row(
          modifier = Modifier.padding(16.dp),
          verticalAlignment = Alignment.CenterVertically
        ) {
          Box(
            modifier = Modifier
              .size(48.dp)
              .clip(CircleShape)
              .background(TealPrimary),
            contentAlignment = Alignment.Center
          ) {
            Icon(Icons.Filled.Mic, contentDescription = null, tint = Color.White, modifier = Modifier.size(24.dp))
          }
          Spacer(modifier = Modifier.width(14.dp))
          Column(modifier = Modifier.weight(1f)) {
            Text(
              text = if (isHindi) "नित्यायु वाणी सहायक (बोलकर पूछें)" else "NityaAyu Voice Assistant (Speak)",
              fontWeight = FontWeight.Bold,
              fontSize = 15.sp,
              color = TealDark
            )
            Spacer(modifier = Modifier.height(2.dp))
            Text(
              text = if (isHindi)
                "दवाओं का समय, आपातकालीन सहायता व स्वास्थ्य मार्गदर्शन जानें।"
              else
                "Tap to ask dose timings, emergency helpline & health guidance.",
              fontSize = 11.sp,
              color = TextDark,
              lineHeight = 15.sp
            )
          }
          Icon(Icons.Filled.ChevronRight, contentDescription = null, tint = TealPrimary)
        }
      }
    }

    // Emergency Quick Strip
    item {
      Card(
        shape = RoundedCornerShape(14.dp),
        colors = CardDefaults.cardColors(containerColor = EmergencyBg),
        modifier = Modifier.fillMaxWidth().clickable { onOpenEmergency() }.testTag("home_sos_strip")
      ) {
        Row(
          modifier = Modifier.padding(14.dp),
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.SpaceBetween
        ) {
          Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Filled.Warning, contentDescription = null, tint = EmergencyRed)
            Spacer(modifier = Modifier.width(10.dp))
            Column {
              Text(
                text = if (isHindi) "108 आपातकालीन एम्बुलेंस सहायता" else "108 Emergency Ambulance Call",
                fontWeight = FontWeight.Bold,
                fontSize = 14.sp,
                color = EmergencyRed
              )
              Text(
                text = if (isHindi) "तत्काल सहायता हेतु एक टैप में कॉल करें" else "One-tap emergency dialing & care network",
                fontSize = 11.sp,
                color = TextDark
              )
            }
          }
          Icon(Icons.Filled.Call, contentDescription = null, tint = EmergencyRed)
        }
      }
    }

    // Patient Local Profile Section (Self-Reported, Never Labeled Clinician-Verified)
    item {
      SectionHeader(
        title = if (isHindi) "स्थानीय स्वास्थ्य प्रोफ़ाइल (Local Profile)" else "Local Patient Profile",
        subtitle = if (isHindi) "रोगी द्वारा स्वयं दर्ज" else "Patient Self-Reported"
      )
    }

    item {
      Card(
        shape = RoundedCornerShape(14.dp),
        colors = CardDefaults.cardColors(containerColor = CardWhite),
        elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
        modifier = Modifier.fillMaxWidth().testTag("patient_profile_card")
      ) {
        Column(modifier = Modifier.padding(16.dp)) {
          Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
          ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
              Icon(Icons.Filled.Person, contentDescription = null, tint = TealPrimary, modifier = Modifier.size(20.dp))
              Spacer(modifier = Modifier.width(8.dp))
              Text(
                text = if (isHindi) "रोगी विवरण ($patientId)" else "Profile Details ($patientId)",
                fontWeight = FontWeight.Bold,
                fontSize = 14.sp,
                color = TextDark
              )
            }
            StatusPill(
              text = if (isHindi) "स्वयं दर्ज (असत्यापित)" else "Self-Reported • Unverified",
              bg = WarningLight,
              textColor = WarningAmber
            )
          }

          Spacer(modifier = Modifier.height(10.dp))

          if (!hasProfileDetails) {
            Text(
              text = if (isHindi)
                "रक्त समूह (Blood Group), एलर्जी, शहर और पिनकोड अभी दर्ज नहीं हैं।"
              else
                "No blood group, allergies, city, or pincode saved for this patient yet.",
              fontSize = 12.sp,
              color = TextMuted
            )
          } else {
            val profile = patientProfile!!
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
              Column(modifier = Modifier.weight(1f)) {
                Text(
                  text = if (isHindi) "रक्त समूह (Blood Group)" else "Blood Group",
                  fontSize = 11.sp,
                  color = TextMuted
                )
                Text(
                  text = profile.bloodGroup.ifBlank { "--" },
                  fontWeight = FontWeight.Bold,
                  fontSize = 14.sp,
                  color = TextDark
                )
              }
              Column(modifier = Modifier.weight(1f)) {
                Text(
                  text = if (isHindi) "शहर / पिनकोड" else "City / Pincode",
                  fontSize = 11.sp,
                  color = TextMuted
                )
                val locStr = listOf(profile.city, profile.pincode).filter { it.isNotBlank() }.joinToString(" - ")
                Text(
                  text = locStr.ifBlank { "--" },
                  fontWeight = FontWeight.Bold,
                  fontSize = 13.sp,
                  color = TextDark
                )
              }
            }
            Spacer(modifier = Modifier.height(8.dp))
            Text(
              text = if (isHindi) "एलर्जी (Allergies)" else "Known Allergies (Self-Reported)",
              fontSize = 11.sp,
              color = TextMuted
            )
            Text(
              text = profile.allergies.ifBlank { if (isHindi) "कोई उल्लेख नहीं" else "None reported" },
              fontWeight = FontWeight.Medium,
              fontSize = 13.sp,
              color = TextDark
            )
          }

          Spacer(modifier = Modifier.height(12.dp))
          OutlinedButton(
            onClick = { showEditProfileDialog = true },
            shape = RoundedCornerShape(8.dp),
            modifier = Modifier.fillMaxWidth().testTag("edit_profile_btn")
          ) {
            Icon(Icons.Filled.Edit, contentDescription = null, modifier = Modifier.size(16.dp))
            Spacer(modifier = Modifier.width(6.dp))
            Text(
              text = if (isHindi) "प्रोफ़ाइल संपादित करें (Edit Profile)" else "Edit Local Profile (Blood Group, Allergies, City)",
              fontSize = 12.sp
            )
          }
        }
      }
    }

    // Backend Profile Sync & Home-Care Nursing Bookings Integration (Phase 8C)
    item {
      HomeCareAndServerSyncSection(
        patientId = patientId,
        isGuest = isGuest,
        isHindi = isHindi,
        localProfile = patientProfile,
        onSessionExpiredOrRevoked = onSessionExpiredOrRevoked
      )
    }

    // Vitals Section (Truthful Empty State by Default; Self-Reported Vitals Explicitly Labeled)
    item {
      SectionHeader(
        title = if (isHindi) "दैनिक स्वास्थ्य संकेत (Patient Vitals)" else "Patient Clinical Vitals",
        subtitle = when {
          showSampleVitalsPreview -> if (isHindi) "केवल नमूना/डेमो डेटा" else "SAMPLE / DEMO ONLY"
          selfReportedVitals.isNotEmpty() -> if (isHindi) "रोगी द्वारा स्वयं दर्ज" else "PATIENT SELF-REPORTED"
          else -> if (isHindi) "कोई रीडिंग दर्ज नहीं" else "No Recorded Data"
        }
      )
    }

    if (selfReportedVitals.isNotEmpty() && !showSampleVitalsPreview) {
      item {
        val latest = latestSelfVital!!
        val timeFmt = remember { SimpleDateFormat("dd MMM yyyy, hh:mm a", Locale.US) }
        val formattedTime = timeFmt.format(Date(latest.recordedAt))

        Card(
          shape = RoundedCornerShape(14.dp),
          colors = CardDefaults.cardColors(containerColor = CardWhite),
          elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
          modifier = Modifier.fillMaxWidth().testTag("self_reported_vitals_card")
        ) {
          Column(modifier = Modifier.padding(14.dp)) {
            Row(
              modifier = Modifier.fillMaxWidth(),
              horizontalArrangement = Arrangement.SpaceBetween,
              verticalAlignment = Alignment.CenterVertically
            ) {
              StatusPill(
                text = if (isHindi)
                  "रोगी द्वारा स्वयं दर्ज • चिकित्सक द्वारा सत्यापित नहीं"
                else
                  "PATIENT SELF-REPORTED • NOT CLINICIAN-VERIFIED",
                bg = WarningLight,
                textColor = WarningAmber
              )
              IconButton(
                onClick = { onDeleteSelfVital(latest.id) },
                modifier = Modifier.size(28.dp).testTag("delete_latest_vital_btn")
              ) {
                Icon(Icons.Filled.DeleteOutline, contentDescription = "Delete Vital Entry", tint = TextMuted, modifier = Modifier.size(18.dp))
              }
            }

            Spacer(modifier = Modifier.height(6.dp))
            Text(
              text = if (isHindi) "दर्ज समय: $formattedTime" else "Recorded at: $formattedTime",
              fontSize = 11.sp,
              color = TextMuted
            )

            Spacer(modifier = Modifier.height(10.dp))
            Row(
              modifier = Modifier.fillMaxWidth(),
              horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
              val bpValue = if (latest.systolicBp != null && latest.diastolicBp != null) {
                "${latest.systolicBp}/${latest.diastolicBp}"
              } else {
                "--/--"
              }
              VitalMetricCard(
                title = if (isHindi) "रक्तचाप (स्वयं दर्ज)" else "BP (Self-Reported)",
                value = bpValue,
                unit = "mmHg",
                status = if (isHindi) "चिकित्सक असत्यापित" else "Unverified Self-Entry",
                icon = Icons.Filled.Favorite,
                statusColor = WarningAmber,
                modifier = Modifier.weight(1f)
              )
              VitalMetricCard(
                title = if (isHindi) "पल्स (स्वयं दर्ज)" else "Pulse (Self-Reported)",
                value = latest.pulseBpm?.toString() ?: "--",
                unit = "bpm",
                status = if (isHindi) "चिकित्सक असत्यापित" else "Unverified Self-Entry",
                icon = Icons.Filled.MonitorHeart,
                statusColor = WarningAmber,
                modifier = Modifier.weight(1f)
              )
            }

            Spacer(modifier = Modifier.height(10.dp))
            Row(
              modifier = Modifier.fillMaxWidth(),
              horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
              VitalMetricCard(
                title = if (isHindi) "SpO2 (स्वयं दर्ज)" else "SpO2 (Self-Reported)",
                value = latest.spo2Percent?.let { "$it%" } ?: "--%",
                unit = "%",
                status = if (isHindi) "चिकित्सक असत्यापित" else "Unverified Self-Entry",
                icon = Icons.Filled.Air,
                statusColor = WarningAmber,
                modifier = Modifier.weight(1f)
              )
              VitalMetricCard(
                title = if (isHindi) "शर्करा (स्वयं दर्ज)" else "Glucose (Self-Reported)",
                value = latest.bloodGlucoseMgDl?.toString() ?: "--",
                unit = "mg/dL",
                status = if (isHindi) "चिकित्सक असत्यापित" else "Unverified Self-Entry",
                icon = Icons.Filled.Bloodtype,
                statusColor = WarningAmber,
                modifier = Modifier.weight(1f)
              )
            }

            if (latest.notes.isNotBlank()) {
              Spacer(modifier = Modifier.height(8.dp))
              Text(
                text = if (isHindi) "टिप्पणी: ${latest.notes}" else "Note: ${latest.notes}",
                fontSize = 11.sp,
                color = TextDark
              )
            }

            Spacer(modifier = Modifier.height(12.dp))
            Button(
              onClick = { showLogVitalDialog = true },
              colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
              shape = RoundedCornerShape(8.dp),
              modifier = Modifier.fillMaxWidth().testTag("log_self_vitals_btn")
            ) {
              Icon(Icons.Filled.AddChart, contentDescription = null, modifier = Modifier.size(16.dp))
              Spacer(modifier = Modifier.width(6.dp))
              Text(
                text = if (isHindi) "नया स्वयं दर्ज संकेत जोड़ें" else "Log New Self-Reported Vitals",
                fontSize = 12.sp
              )
            }
          }
        }
      }
    } else if (!showSampleVitalsPreview) {
      item {
        Card(
          shape = RoundedCornerShape(14.dp),
          colors = CardDefaults.cardColors(containerColor = CardWhite),
          elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
          modifier = Modifier.fillMaxWidth().testTag("vitals_empty_state")
        ) {
          Column(
            modifier = Modifier.padding(20.dp).fillMaxWidth(),
            horizontalAlignment = Alignment.CenterHorizontally
          ) {
            Icon(
              Icons.Filled.MonitorHeart,
              contentDescription = null,
              tint = TextMuted,
              modifier = Modifier.size(36.dp)
            )
            Spacer(modifier = Modifier.height(8.dp))
            Text(
              text = if (isHindi)
                "कोई सत्यापित स्वास्थ्य संकेत उपलब्ध नहीं है"
              else
                "No Verified Clinical Vitals Available",
              fontWeight = FontWeight.Bold,
              fontSize = 14.sp,
              color = TextDark,
              textAlign = TextAlign.Center
            )
            Spacer(modifier = Modifier.height(4.dp))
            Text(
              text = if (isHindi)
                "इस खाते के लिए रक्तचाप (BP), हृदय गति (Pulse), ऑक्सीजन (SpO2) या रक्त शर्करा की कोई वास्तविक रीडिंग दर्ज नहीं है। भ्रामक स्वास्थ्य जानकारी से बचने के लिए काल्पनिक आंकड़े नहीं दिखाए जाते।"
              else
                "No real blood pressure, pulse, SpO2, or blood glucose readings are recorded for this patient. Fabricated clinical values are hidden to prevent misleading medical interpretation.",
              fontSize = 11.sp,
              color = TextMuted,
              textAlign = TextAlign.Center,
              lineHeight = 16.sp
            )
            Spacer(modifier = Modifier.height(12.dp))
            Button(
              onClick = { showLogVitalDialog = true },
              colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
              shape = RoundedCornerShape(8.dp),
              modifier = Modifier.fillMaxWidth().testTag("log_self_vitals_btn")
            ) {
              Icon(Icons.Filled.AddChart, contentDescription = null, modifier = Modifier.size(16.dp))
              Spacer(modifier = Modifier.width(6.dp))
              Text(
                text = if (isHindi) "स्वयं मापे गए संकेत दर्ज करें (Self-Report Vitals)" else "Log Self-Reported Vitals (BP, Pulse, SpO2, Glucose)",
                fontSize = 11.sp
              )
            }
            Spacer(modifier = Modifier.height(8.dp))
            OutlinedButton(
              onClick = { showSampleVitalsPreview = true },
              shape = RoundedCornerShape(8.dp),
              modifier = Modifier.testTag("toggle_sample_vitals_btn")
            ) {
              Text(
                text = if (isHindi) "नमूना लेआउट देखें (Sample Demo Data)" else "Preview Sample UI Layout (Demo Only)",
                fontSize = 11.sp
              )
            }
          }
        }
      }
    } else {
      item {
        Card(
          shape = RoundedCornerShape(10.dp),
          colors = CardDefaults.cardColors(containerColor = WarningLight),
          modifier = Modifier.fillMaxWidth().testTag("vitals_sample_warning_banner")
        ) {
          Row(
            modifier = Modifier.padding(12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
          ) {
            Column(modifier = Modifier.weight(1f)) {
              Text(
                text = if (isHindi)
                  "नमूना/डेमो डेटा — वास्तविक मरीज के संकेत नहीं"
                else
                  "SAMPLE / DEMO DATA — NOT REAL PATIENT VITALS",
                fontWeight = FontWeight.Bold,
                fontSize = 11.sp,
                color = WarningAmber
              )
              Text(
                text = if (isHindi)
                  "नीचे दिए गए मान केवल यूआई पूर्वावलोकन के लिए हैं, इनका क्लिनिकल उपयोग न करें।"
                else
                  "Values below are static UI layout placeholders only and must never be used for clinical decisions.",
                fontSize = 10.sp,
                color = TextDark
              )
            }
            TextButton(
              onClick = { showSampleVitalsPreview = false },
              modifier = Modifier.testTag("hide_sample_vitals_btn")
            ) {
              Text(if (isHindi) "छुपाएं" else "Hide Sample", fontSize = 11.sp, fontWeight = FontWeight.Bold)
            }
          }
        }
      }

      item {
        Row(
          modifier = Modifier.fillMaxWidth(),
          horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
          VitalMetricCard(
            title = if (isHindi) "रक्तचाप (नमूना)" else "BP [SAMPLE]",
            value = "--/--",
            unit = "Sample UI",
            status = if (isHindi) "डेमो प्लेसहोल्डर" else "Demo Placeholder",
            icon = Icons.Filled.Favorite,
            modifier = Modifier.weight(1f)
          )
          VitalMetricCard(
            title = if (isHindi) "पल्स (नमूना)" else "Pulse [SAMPLE]",
            value = "--",
            unit = "Sample UI",
            status = if (isHindi) "डेमो प्लेसहोल्डर" else "Demo Placeholder",
            icon = Icons.Filled.MonitorHeart,
            modifier = Modifier.weight(1f)
          )
        }
      }

      item {
        Row(
          modifier = Modifier.fillMaxWidth(),
          horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
          VitalMetricCard(
            title = if (isHindi) "SpO2 (नमूना)" else "SpO2 [SAMPLE]",
            value = "--%",
            unit = "Sample UI",
            status = if (isHindi) "डेमो प्लेसहोल्डर" else "Demo Placeholder",
            icon = Icons.Filled.Air,
            modifier = Modifier.weight(1f)
          )
          VitalMetricCard(
            title = if (isHindi) "शर्करा (नमूना)" else "Glucose [SAMPLE]",
            value = "--",
            unit = "Sample UI",
            status = if (isHindi) "डेमो प्लेसहोल्डर" else "Demo Placeholder",
            icon = Icons.Filled.Bloodtype,
            modifier = Modifier.weight(1f)
          )
        }
      }
    }

    // Medication & Teleconsultation Quick Actions
    item {
      SectionHeader(
        title = if (isHindi) "दवा अनुस्मारक एवं परामर्श स्थिति" else "Medication Reminders & Consultations",
        subtitle = if (isHindi) "स्थानीय अनुस्मारक सक्रिय" else "Local Alarms Active"
      )
    }

    item {
      Card(
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = CardWhite),
        elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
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
                text = if (isHindi) "कोई निर्धारित टेली-परामर्श नहीं" else "No Scheduled Teleconsultations",
                fontWeight = FontWeight.Bold,
                fontSize = 15.sp,
                color = TextDark
              )
              Text(
                text = if (isHindi)
                  "टेली-परामर्श हेतु अस्पताल सर्वर एकीकरण आवश्यक है। स्थानीय दवा अलार्म नीचे उपलब्ध हैं।"
                else
                  "Live doctor teleconsultation requires backend hospital integration. Manage local dose reminders below.",
                fontSize = 11.sp,
                color = TextMuted,
                lineHeight = 15.sp
              )
            }
            Spacer(modifier = Modifier.width(8.dp))
            StatusPill(
              text = if (isHindi) "ऑफ़लाइन" else "Not Linked",
              bg = WarningLight,
              textColor = WarningAmber
            )
          }

          Spacer(modifier = Modifier.height(12.dp))

          Button(
            onClick = onOpenMedicines,
            colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
            shape = RoundedCornerShape(8.dp),
            modifier = Modifier.fillMaxWidth().testTag("home_open_medicines_btn")
          ) {
            Icon(Icons.Filled.Alarm, contentDescription = null, modifier = Modifier.size(16.dp))
            Spacer(modifier = Modifier.width(6.dp))
            Text(if (isHindi) "दवा समय और अनुस्मारक देखें" else "Manage Medicine Reminders", fontSize = 12.sp)
          }
        }
      }
    }

    item {
      Spacer(modifier = Modifier.height(24.dp))
    }
  }

  // Edit Local Patient Profile Dialog
  if (showEditProfileDialog) {
    var bloodGroup by remember { mutableStateOf(patientProfile?.bloodGroup ?: "") }
    var allergies by remember { mutableStateOf(patientProfile?.allergies ?: "") }
    var city by remember { mutableStateOf(patientProfile?.city ?: "") }
    var pincode by remember { mutableStateOf(patientProfile?.pincode ?: "") }
    val bloodGroups = listOf("A+", "B+", "O+", "AB+", "A-", "B-", "O-", "AB-")

    AlertDialog(
      onDismissRequest = { showEditProfileDialog = false },
      title = {
        Column {
          Text(
            text = if (isHindi) "स्थानीय प्रोफ़ाइल संपादित करें" else "Edit Local Patient Profile",
            fontWeight = FontWeight.Bold,
            fontSize = 17.sp
          )
          Text(
            text = if (isHindi)
              "रोगी द्वारा स्वयं दर्ज • चिकित्सक द्वारा सत्यापित नहीं"
            else
              "Patient Self-Reported • Not Clinician-Verified",
            fontSize = 11.sp,
            color = WarningAmber
          )
        }
      },
      text = {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
          Text(
            text = if (isHindi) "रक्त समूह चुनें (Blood Group):" else "Select Blood Group:",
            fontSize = 12.sp,
            fontWeight = FontWeight.SemiBold
          )
          Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(6.dp)
          ) {
            bloodGroups.take(4).forEach { bg ->
              FilterChip(
                selected = bloodGroup == bg,
                onClick = { bloodGroup = bg },
                label = { Text(bg, fontSize = 11.sp) }
              )
            }
          }
          Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(6.dp)
          ) {
            bloodGroups.drop(4).forEach { bg ->
              FilterChip(
                selected = bloodGroup == bg,
                onClick = { bloodGroup = bg },
                label = { Text(bg, fontSize = 11.sp) }
              )
            }
          }
          OutlinedTextField(
            value = bloodGroup,
            onValueChange = { bloodGroup = it },
            label = { Text(if (isHindi) "रक्त समूह (Blood Group)" else "Blood Group") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().testTag("profile_input_blood_group")
          )
          OutlinedTextField(
            value = allergies,
            onValueChange = { allergies = it },
            label = { Text(if (isHindi) "एलर्जी (उदा. Penicillin, Dust)" else "Allergies (Self-Reported)") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().testTag("profile_input_allergies")
          )
          OutlinedTextField(
            value = city,
            onValueChange = { city = it },
            label = { Text(if (isHindi) "शहर / गाँव (City/Village)" else "City / Village") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().testTag("profile_input_city")
          )
          OutlinedTextField(
            value = pincode,
            onValueChange = { pincode = it.filter { ch -> ch.isDigit() }.take(6) },
            label = { Text(if (isHindi) "पिनकोड (Pincode)" else "Pincode") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().testTag("profile_input_pincode")
          )
        }
      },
      confirmButton = {
        Button(
          onClick = {
            onSaveProfile(bloodGroup, allergies, city, pincode)
            showEditProfileDialog = false
          },
          colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
          modifier = Modifier.testTag("save_profile_btn")
        ) {
          Text(if (isHindi) "सुरक्षित करें" else "Save Profile")
        }
      },
      dismissButton = {
        TextButton(onClick = { showEditProfileDialog = false }) {
          Text(if (isHindi) "रद्द करें" else "Cancel")
        }
      }
    )
  }

  // Log Self-Reported Vitals Dialog
  if (showLogVitalDialog) {
    var sysText by remember { mutableStateOf("") }
    var diaText by remember { mutableStateOf("") }
    var pulseText by remember { mutableStateOf("") }
    var spo2Text by remember { mutableStateOf("") }
    var glucoseText by remember { mutableStateOf("") }
    var notesText by remember { mutableStateOf("") }

    AlertDialog(
      onDismissRequest = { showLogVitalDialog = false },
      title = {
        Column {
          Text(
            text = if (isHindi) "स्वयं मापे गए स्वास्थ्य संकेत दर्ज करें" else "Log Self-Reported Vitals",
            fontWeight = FontWeight.Bold,
            fontSize = 16.sp
          )
          Text(
            text = if (isHindi)
              "रोगी द्वारा स्वयं दर्ज • चिकित्सक द्वारा सत्यापित नहीं"
            else
              "Patient Self-Reported • Never Labeled Clinician-Verified",
            fontSize = 11.sp,
            color = WarningAmber
          )
        }
      },
      text = {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
          Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(
              value = sysText,
              onValueChange = { sysText = it.filter { ch -> ch.isDigit() }.take(3) },
              label = { Text(if (isHindi) "सिस्टोलिक BP" else "Systolic BP") },
              singleLine = true,
              modifier = Modifier.weight(1f).testTag("vital_input_sys")
            )
            OutlinedTextField(
              value = diaText,
              onValueChange = { diaText = it.filter { ch -> ch.isDigit() }.take(3) },
              label = { Text(if (isHindi) "डायस्टोलिक BP" else "Diastolic BP") },
              singleLine = true,
              modifier = Modifier.weight(1f).testTag("vital_input_dia")
            )
          }
          Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(
              value = pulseText,
              onValueChange = { pulseText = it.filter { ch -> ch.isDigit() }.take(3) },
              label = { Text(if (isHindi) "पल्स (bpm)" else "Pulse (bpm)") },
              singleLine = true,
              modifier = Modifier.weight(1f).testTag("vital_input_pulse")
            )
            OutlinedTextField(
              value = spo2Text,
              onValueChange = { spo2Text = it.filter { ch -> ch.isDigit() }.take(3) },
              label = { Text(if (isHindi) "SpO2 (%)" else "SpO2 (%)") },
              singleLine = true,
              modifier = Modifier.weight(1f).testTag("vital_input_spo2")
            )
          }
          OutlinedTextField(
            value = glucoseText,
            onValueChange = { glucoseText = it.filter { ch -> ch.isDigit() }.take(3) },
            label = { Text(if (isHindi) "रक्त शर्करा (Glucose mg/dL)" else "Blood Glucose (mg/dL)") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().testTag("vital_input_glucose")
          )
          OutlinedTextField(
            value = notesText,
            onValueChange = { notesText = it },
            label = { Text(if (isHindi) "टिप्पणी (उदा. सुबह नाश्ते से पहले)" else "Optional Note (e.g. Fasting)") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().testTag("vital_input_notes")
          )
        }
      },
      confirmButton = {
        Button(
          onClick = {
            val sys = sysText.toIntOrNull()
            val dia = diaText.toIntOrNull()
            val pulse = pulseText.toIntOrNull()
            val spo2 = spo2Text.toIntOrNull()
            val glucose = glucoseText.toIntOrNull()
            if (sys != null || dia != null || pulse != null || spo2 != null || glucose != null) {
              onLogSelfVital(sys, dia, pulse, spo2, glucose, notesText)
              showLogVitalDialog = false
            }
          },
          colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
          modifier = Modifier.testTag("save_vital_btn")
        ) {
          Text(if (isHindi) "सुरक्षित करें" else "Save Reading")
        }
      },
      dismissButton = {
        TextButton(onClick = { showLogVitalDialog = false }) {
          Text(if (isHindi) "रद्द करें" else "Cancel")
        }
      }
    )
  }
}

@Composable
private fun FamilyCareCircleContent(
  patientId: String,
  isHindi: Boolean,
  onOpenEmergency: () -> Unit
) {
  LazyColumn(
    modifier = Modifier
      .fillMaxSize()
      .padding(horizontal = 16.dp, vertical = 12.dp),
    verticalArrangement = Arrangement.spacedBy(14.dp)
  ) {
    item {
      SectionHeader(
        title = if (isHindi) "परिवार एवं देखभाल नेटवर्क" else "Family & Care Circle",
        subtitle = "Caregiver Coordination"
      )
    }

    item {
      Card(
        shape = RoundedCornerShape(14.dp),
        colors = CardDefaults.cardColors(containerColor = CardWhite),
        elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
        modifier = Modifier.fillMaxWidth()
      ) {
        Column(modifier = Modifier.padding(16.dp)) {
          Text(
            text = if (isHindi) "स्थानीय प्राथमिक देखभालकर्ता (Primary Caregivers)" else "Local Care Circle",
            fontWeight = FontWeight.Bold,
            fontSize = 15.sp,
            color = TextDark
          )
          Spacer(modifier = Modifier.height(8.dp))
          Text(
            text = if (isHindi)
              "आपातकाल के समय संपर्क हेतु अपने विश्वसनीय परिजनों के नंबर Room डेटाबेस में सुरक्षित रखें।"
            else
              "Save trusted family and community emergency contacts locally in your isolated Room database profile.",
            fontSize = 12.sp,
            color = TextMuted,
            lineHeight = 17.sp
          )
          Spacer(modifier = Modifier.height(14.dp))
          Button(
            onClick = onOpenEmergency,
            colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
            shape = RoundedCornerShape(8.dp),
            modifier = Modifier.fillMaxWidth()
          ) {
            Icon(Icons.Filled.Phone, contentDescription = null, modifier = Modifier.size(16.dp))
            Spacer(modifier = Modifier.width(8.dp))
            Text(if (isHindi) "आपातकालीन संपर्क सूची देखें" else "Manage Emergency Contacts")
          }
        }
      }
    }
  }
}

@Composable
private fun AbhaRecordsContent(
  patientId: String,
  isHindi: Boolean
) {
  LazyColumn(
    modifier = Modifier
      .fillMaxSize()
      .padding(horizontal = 16.dp, vertical = 12.dp),
    verticalArrangement = Arrangement.spacedBy(14.dp)
  ) {
    item {
      SectionHeader(
        title = if (isHindi) "आयुष्मान भारत स्वास्थ्य खाता (ABHA)" else "Ayushman Bharat Digital Health (ABHA)",
        subtitle = if (isHindi) "असंबद्ध (Not Connected)" else "ABDM Gateway Not Connected"
      )
    }

    item {
      // Truthful ABHA Status Card — Never invents an ABHA number or implies ABDM connectivity
      Card(
        shape = RoundedCornerShape(18.dp),
        colors = CardDefaults.cardColors(containerColor = StaffNavy),
        elevation = CardDefaults.cardElevation(defaultElevation = 4.dp),
        modifier = Modifier.fillMaxWidth().testTag("abha_card")
      ) {
        Column(modifier = Modifier.padding(20.dp)) {
          Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
          ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
              Box(
                modifier = Modifier
                  .size(36.dp)
                  .clip(CircleShape)
                  .background(WarningAmber),
                contentAlignment = Alignment.Center
              ) {
                Icon(Icons.Filled.LinkOff, contentDescription = null, tint = Color.White)
              }
              Spacer(modifier = Modifier.width(10.dp))
              Column {
                Text(
                  text = if (isHindi) "ABHA / ABDM स्थिति" else "ABHA / ABDM STATUS",
                  fontWeight = FontWeight.Bold,
                  color = Color.White,
                  fontSize = 14.sp
                )
                Text(
                  text = if (isHindi) "कोई राष्ट्रीय स्वास्थ्य आईडी लिंक नहीं है" else "No National Health ID Linked",
                  color = Color.White.copy(alpha = 0.75f),
                  fontSize = 10.sp
                )
              }
            }
            StatusPill(
              text = if (isHindi) "असंबद्ध" else "NOT CONNECTED",
              bg = WarningLight,
              textColor = WarningAmber
            )
          }

          Spacer(modifier = Modifier.height(16.dp))

          Text(
            text = if (isHindi)
              "कोई ABHA संख्या जारी या सत्यापित नहीं"
            else
              "No ABHA Number Linked",
            fontWeight = FontWeight.Bold,
            fontSize = 17.sp,
            color = Color.White
          )

          Spacer(modifier = Modifier.height(8.dp))

          Text(
            text = if (isHindi)
              "इस बिल्ड में ABDM (आयुष्मान भारत डिजिटल मिशन) सर्वर गेटवे जुड़ा नहीं है। किसी भी नकली ABHA नंबर या पहचान का निर्माण नहीं किया जाता है।"
            else
              "The Ayushman Bharat Digital Mission (ABDM) gateway is not connected in this build. No ABHA number or ABHA address is fabricated or auto-generated.",
            fontSize = 12.sp,
            color = Color.White.copy(alpha = 0.85f),
            lineHeight = 17.sp
          )
        }
      }
    }

    item {
      SectionHeader(
        title = if (isHindi) "क्लिनिकल पर्चे एवं स्वास्थ्य रिकॉर्ड" else "Clinical Prescriptions & Health Records",
        subtitle = if (isHindi) "कोई रिकॉर्ड नहीं" else "Empty"
      )
    }

    item {
      // Truthful Empty State for Clinical Records — Never auto-populates fake prescriptions or lab results
      Card(
        shape = RoundedCornerShape(14.dp),
        colors = CardDefaults.cardColors(containerColor = CardWhite),
        elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
        modifier = Modifier.fillMaxWidth().testTag("records_empty_state")
      ) {
        Column(
          modifier = Modifier.padding(24.dp).fillMaxWidth(),
          horizontalAlignment = Alignment.CenterHorizontally
        ) {
          Icon(
            Icons.Filled.FolderOff,
            contentDescription = null,
            tint = TextMuted,
            modifier = Modifier.size(40.dp)
          )
          Spacer(modifier = Modifier.height(10.dp))
          Text(
            text = if (isHindi)
              "कोई क्लिनिकल रिकॉर्ड उपलब्ध नहीं है"
            else
              "No Clinical Records Available",
            fontWeight = FontWeight.Bold,
            fontSize = 15.sp,
            color = TextDark,
            textAlign = TextAlign.Center
          )
          Spacer(modifier = Modifier.height(6.dp))
          Text(
            text = if (isHindi)
              "इस खाते ($patientId) के लिए कोई डॉक्टर पर्चा, लैब रिपोर्ट या टीकाकरण रिकॉर्ड संग्रहीत नहीं है। प्रमाणित स्वास्थ्य केंद्र से जुड़ने के बाद ही वास्तविक रिकॉर्ड यहाँ दिखाई देंगे।"
            else
              "No OPD prescriptions, pathology lab reports, or immunization records exist for this account ($patientId). Clinical records are never invented or automatically populated.",
            fontSize = 12.sp,
            color = TextMuted,
            textAlign = TextAlign.Center,
            lineHeight = 17.sp
          )
        }
      }
    }
  }
}
