package com.example.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.platform.LocalContext
import android.Manifest
import android.os.Build
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.compose.ui.unit.dp
import com.example.data.local.dao.PregnancyProfileDao
import com.example.data.local.dao.PregnancyAppointmentDao
import com.example.data.local.entity.PregnancyProfileEntity
import com.example.data.local.entity.PregnancyProfileHistoryEntity
import com.example.data.local.entity.PregnancyAppointmentEntity
import com.example.domain.PregnancyDateCalculator
import kotlinx.coroutines.launch
import kotlinx.coroutines.flow.flowOf
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.ResolverStyle
import java.util.UUID
import com.example.notification.PregnancyAppointmentAlarmScheduler

@Composable
fun PregnancySupportScreen(
  patientId: String,
  dao: PregnancyProfileDao,
  isHindi: Boolean,
  canEdit: Boolean,
  appointmentDao: PregnancyAppointmentDao? = null,
  onBack: () -> Unit
) {
  val scope = rememberCoroutineScope()
  val context = LocalContext.current.applicationContext
  val lifecycleOwner = LocalLifecycleOwner.current
  val appointments by remember(appointmentDao, patientId) {
    appointmentDao?.getAppointmentsForPatient(patientId) ?: flowOf(emptyList<PregnancyAppointmentEntity>())
  }.collectAsState(initial = emptyList())
  var hasNotificationPermission by remember {
    mutableStateOf(Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED)
  }
  val notificationPermissionLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
    hasNotificationPermission = granted
    if (granted && appointmentDao != null) {
      scope.launch {
        appointments.filter { it.status == "PLANNED" }.forEach { PregnancyAppointmentAlarmScheduler.schedule(context, it) }
      }
    }
  }
  DisposableEffect(lifecycleOwner, context, appointments, appointmentDao, hasNotificationPermission) {
    val observer = LifecycleEventObserver { _, event ->
      if (event == Lifecycle.Event.ON_RESUME) {
        val granted = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
          ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        if (granted && !hasNotificationPermission && appointmentDao != null) {
          scope.launch {
            appointments.filter { it.status == "PLANNED" }.forEach { PregnancyAppointmentAlarmScheduler.schedule(context, it) }
          }
        }
        hasNotificationPermission = granted
      }
    }
    lifecycleOwner.lifecycle.addObserver(observer)
    onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
  }
  val pregnancies by dao.getPregnanciesForPatient(patientId).collectAsState(initial = emptyList())
  val activePregnancy by dao.getActivePregnancy(patientId).collectAsState(initial = null)
  val pregnancyHistory by remember(activePregnancy?.id, patientId) {
    if (activePregnancy == null) flowOf(emptyList<PregnancyProfileHistoryEntity>())
    else dao.getHistory(patientId, activePregnancy!!.id)
  }.collectAsState(initial = emptyList())
  var lmpText by remember(activePregnancy?.id) { mutableStateOf(activePregnancy?.lmpDate.orEmpty()) }
  var reportedEddText by remember(activePregnancy?.id) { mutableStateOf(activePregnancy?.reportedClinicianEdd.orEmpty()) }
  var sourceText by remember(activePregnancy?.id) { mutableStateOf(activePregnancy?.eddConfirmationSource.orEmpty()) }
  var changeReasonText by remember(activePregnancy?.id) { mutableStateOf("") }
  var lmpDateCertain by remember(activePregnancy?.id) { mutableStateOf(activePregnancy?.lmpDateCertain ?: false) }
  var dateError by remember { mutableStateOf<String?>(null) }
  var showConsent by remember { mutableStateOf(false) }
  var showDeliveryEntry by remember { mutableStateOf(false) }
  var deliveryText by remember { mutableStateOf("") }
  var savedMessage by remember { mutableStateOf<String?>(null) }
  var appointmentTypeText by remember { mutableStateOf(if (isHindi) "डॉक्टर से मिलना" else "Doctor visit") }
  var appointmentDateText by remember { mutableStateOf("") }
  var appointmentTimeText by remember { mutableStateOf("") }
  var appointmentClinicianText by remember { mutableStateOf("") }
  var appointmentLocationText by remember { mutableStateOf("") }
  var appointmentNoteText by remember { mutableStateOf("") }
  var appointmentError by remember { mutableStateOf<String?>(null) }
  var appointmentSavedMessage by remember { mutableStateOf<String?>(null) }
  var showAppointmentConsent by remember { mutableStateOf(false) }
  val lmp = PregnancyDateCalculator.parseLmp(lmpText)
  val estimate = if (lmpDateCertain) lmp?.let { PregnancyDateCalculator.estimate(it, LocalDate.now()) } else null

  Column(
    modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
    verticalArrangement = Arrangement.spacedBy(12.dp)
  ) {
    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
      Text(if (isHindi) "मातृ एवं गर्भावस्था सहायता" else "Maternal & Pregnancy Support", style = MaterialTheme.typography.titleLarge)
      TextButton(onClick = onBack) { Text(if (isHindi) "वापस" else "Back") }
    }
    Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.secondaryContainer)) {
      Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(if (isHindi) "महत्वपूर्ण सुरक्षा सूचना" else "Important safety information", style = MaterialTheme.typography.titleMedium)
        Text(if (isHindi)
          "यह सुविधा डॉक्टर का विकल्प या बीमारी की जाँच नहीं है। खून आना, तेज पेट दर्द, बेहोशी, दौरा, साँस लेने में कठिनाई, तेज सिरदर्द/धुंधला दिखना या बच्चे की हलचल कम होना—तुरंत नज़दीकी अस्पताल/आपातकालीन सेवा से संपर्क करें।"
        else
          "This feature does not diagnose or replace a clinician. Bleeding, severe abdominal pain, fainting, seizure, breathing difficulty, severe headache/vision changes, or reduced fetal movement need immediate emergency assessment.")
      }
    }
    Text(if (isHindi) "गर्भावस्था की तारीखें" else "Pregnancy dates", style = MaterialTheme.typography.titleMedium)
    OutlinedTextField(
      value = lmpText,
      onValueChange = { lmpText = it.trim(); dateError = null; savedMessage = null },
      label = { Text(if (isHindi) "अंतिम माहवारी का पहला दिन (YYYY-MM-DD)" else "First day of last period (YYYY-MM-DD)") },
      supportingText = { Text(if (isHindi) "तारीख पक्की न हो तो डॉक्टर से पुष्टि करें।" else "If unsure, ask a clinician to confirm.") },
      isError = dateError != null,
      modifier = Modifier.fillMaxWidth().testTag("pregnancy_lmp_input")
    )
    if (dateError != null) Text(dateError!!, color = MaterialTheme.colorScheme.error)
    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Start) {
      Checkbox(checked = lmpDateCertain, onCheckedChange = { lmpDateCertain = it })
      Text(if (isHindi) "मुझे यह तारीख निश्चित रूप से याद है" else "I am sure about this date", modifier = Modifier.padding(top = 12.dp))
    }
    if (estimate != null) {
      Card {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
          Text(if (isHindi) "अनुमानित गर्भ-अवधि" else "Estimated gestational age", style = MaterialTheme.typography.titleSmall)
          Text(estimate.gestationalAgeLabel, style = MaterialTheme.typography.headlineSmall)
          Text((if (isHindi) "अनुमानित प्रसव तिथि: " else "Estimated due date: ") + estimate.estimatedDueDate)
          Text(if (isHindi) "यह केवल LMP से निकला अनुमान है; डॉक्टर/अल्ट्रासाउंड की पुष्टि अलग से आवश्यक हो सकती है।" else "This is an LMP-based estimate only; clinician/ultrasound dating may differ.")
        }
      }
    } else if (lmpText.isNotBlank()) {
      Text(
        if (!lmpDateCertain) {
          if (isHindi) "अंतिम माहवारी की तारीख निश्चित नहीं है। सही गर्भ-अवधि और प्रसव तारीख के लिए डॉक्टर/अल्ट्रासाउंड से पुष्टि करें।"
          else "The last-period date is uncertain. Ask a clinician or use ultrasound dating to confirm gestational age and due date."
        } else {
          if (isHindi) "इस तारीख से सुरक्षित अनुमान नहीं बन पाया। तारीख जाँचें या डॉक्टर से पुष्टि करें।"
          else "A safe estimate cannot be calculated from this date. Check it or ask a clinician."
        }
      )
    }
    OutlinedTextField(
      value = reportedEddText,
      onValueChange = { reportedEddText = it.trim(); savedMessage = null },
      label = { Text(if (isHindi) "डॉक्टर द्वारा बताई गई तारीख (यदि हो)" else "Due date told by clinician (if any)") },
      supportingText = { Text(if (isHindi) "यह मरीज द्वारा बताई गई जानकारी है—ऐप इसे सत्यापित नहीं मानता।" else "Patient-reported only; the app does not verify it.") },
      modifier = Modifier.fillMaxWidth().testTag("pregnancy_reported_edd_input")
    )
    OutlinedTextField(
      value = sourceText,
      onValueChange = { sourceText = it },
      label = { Text(if (isHindi) "तारीख का स्रोत / नोट (वैकल्पिक)" else "Source / note (optional)") },
      modifier = Modifier.fillMaxWidth()
    )
    if (activePregnancy != null) {
      OutlinedTextField(
        value = changeReasonText,
        onValueChange = { changeReasonText = it.take(240) },
        label = { Text(if (isHindi) "तारीख बदलने का कारण (ज़रूरी)" else "Reason for changing dates (required)") },
        supportingText = { Text(if (isHindi) "उदाहरण: डॉक्टर की नई सलाह या रिपोर्ट के अनुसार" else "Example: updated clinician advice or report") },
        modifier = Modifier.fillMaxWidth().testTag("pregnancy_change_reason")
      )
    }
    if (canEdit) {
      Button(onClick = {
        val parsed = if (lmpText.isBlank()) null else PregnancyDateCalculator.parseLmp(lmpText)
        val reported = if (reportedEddText.isBlank()) null else runCatching { LocalDate.parse(reportedEddText) }.getOrNull()
        if (lmpText.isBlank() && reportedEddText.isBlank()) {
          dateError = if (isHindi) "कम-से-कम अंतिम माहवारी या डॉक्टर द्वारा बताई गई प्रसव तारीख दर्ज करें।" else "Enter at least the last-period date or the due date reported by a clinician."
        } else if (lmpText.isNotBlank() && parsed == null) {
          dateError = if (isHindi) "तारीख YYYY-MM-DD में सही लिखें।" else "Enter a valid date in YYYY-MM-DD format."
        } else if (parsed != null && parsed.isAfter(LocalDate.now())) {
          dateError = if (isHindi) "अंतिम माहवारी की तारीख भविष्य की नहीं हो सकती।" else "The last-period date cannot be in the future."
        } else if (reportedEddText.isNotBlank() && reported == null) {
          dateError = if (isHindi) "डॉक्टर द्वारा बताई गई तारीख सही लिखें।" else "Enter a valid reported due date."
        } else if (activePregnancy != null && changeReasonText.isBlank()) {
          dateError = if (isHindi) "तारीख बदलने का कारण लिखें।" else "Enter a reason for changing the dates."
        } else {
          showConsent = true
        }
      }, modifier = Modifier.fillMaxWidth().testTag("pregnancy_save_button")) {
        Text(if (isHindi) "सुरक्षित करें" else "Save")
      }
    } else {
      Text(if (isHindi) "रिकॉर्ड बदलने के लिए सक्रिय सर्वर-प्रमाणित मरीज लॉगिन आवश्यक है।" else "An active server-authenticated patient session is required to edit this record.")
    }
    if (savedMessage != null) Text(savedMessage!!, color = MaterialTheme.colorScheme.primary)
    if (activePregnancy != null && pregnancyHistory.isNotEmpty()) {
      Text(if (isHindi) "तारीखों में बदलाव का इतिहास" else "Date change history", style = MaterialTheme.typography.titleMedium)
      pregnancyHistory.forEach { entry ->
        Card {
          Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(if (entry.eventType == "CREATED") {
              if (isHindi) "पहली बार दर्ज" else "Initial entry"
            } else {
              if (isHindi) "तारीखें बदली गईं" else "Dates updated"
            })
            Text((if (isHindi) "LMP: " else "LMP: ") + (entry.previousLmpDate ?: "—") + " → " + (entry.newLmpDate ?: "—"))
            Text((if (isHindi) "डॉक्टर द्वारा बताई EDD: " else "Reported clinician EDD: ") + (entry.previousReportedEdd ?: "—") + " → " + (entry.newReportedEdd ?: "—"))
            Text((if (isHindi) "कारण: " else "Reason: ") + entry.changeReason)
            Text(java.time.Instant.ofEpochMilli(entry.changedAt).atZone(ZoneId.systemDefault()).toLocalDateTime().toString())
          }
        }
      }
    }
    if (activePregnancy != null && canEdit) {
      TextButton(onClick = { showDeliveryEntry = true }) {
        Text(if (isHindi) "प्रसव हो गया है — तारीख दर्ज करें" else "Delivery completed — record date")
      }
    }
    if (pregnancies.any { it.pregnancyStatus != "ACTIVE" }) {
      Text(if (isHindi) "पिछले गर्भावस्था रिकॉर्ड" else "Previous pregnancy records", style = MaterialTheme.typography.titleMedium)
      pregnancies.filter { it.pregnancyStatus != "ACTIVE" }.forEach { item ->
        Text("• " + (item.actualDeliveryDate ?: item.lmpDate ?: "") + " — " + item.pregnancyStatus)
      }
    }
    if (appointmentDao != null) {
      Text(if (isHindi) "डॉक्टर की तय मुलाकात और जाँच" else "Appointments and tests entered by your care team", style = MaterialTheme.typography.titleMedium)
      Text(if (isHindi)
        "यहाँ केवल डॉक्टर/मरीज द्वारा तय तारीख दर्ज करें। ऐप अपने-आप कोई गर्भावस्था जाँच या तारीख तय नहीं करता।"
      else
        "Enter only dates agreed with your clinician. The app does not invent or automatically prescribe an ANC schedule.")
      if (!hasNotificationPermission && canEdit && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer)) {
          Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(if (isHindi)
              "रिमाइंडर सूचना बंद है। अनुमति देने पर ही समय पर अलर्ट दिखाई देगा।"
            else
              "Appointment notifications are off. Allow notification permission to receive reminder alerts.")
            Button(onClick = {
              runCatching { notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS) }
            }) {
              Text(if (isHindi) "सूचना अनुमति दें" else "Allow notifications")
            }
          }
        }
      }
      if (canEdit) {
        OutlinedTextField(
          value = appointmentTypeText,
          onValueChange = { appointmentTypeText = it; appointmentError = null },
          label = { Text(if (isHindi) "मुलाकात / जाँच का नाम" else "Appointment / test name") },
          modifier = Modifier.fillMaxWidth().testTag("pregnancy_appointment_type")
        )
        OutlinedTextField(
          value = appointmentDateText,
          onValueChange = { appointmentDateText = it; appointmentError = null },
          label = { Text(if (isHindi) "तारीख (YYYY-MM-DD)" else "Date (YYYY-MM-DD)") },
          modifier = Modifier.fillMaxWidth().testTag("pregnancy_appointment_date")
        )
        OutlinedTextField(
          value = appointmentTimeText,
          onValueChange = { appointmentTimeText = it; appointmentError = null },
          label = { Text(if (isHindi) "समय (24 घंटे, HH:MM)" else "Time (24-hour, HH:MM)") },
          modifier = Modifier.fillMaxWidth().testTag("pregnancy_appointment_time")
        )
        OutlinedTextField(
          value = appointmentClinicianText,
          onValueChange = { appointmentClinicianText = it },
          label = { Text(if (isHindi) "डॉक्टर / स्टाफ (वैकल्पिक)" else "Doctor / staff (optional)") },
          modifier = Modifier.fillMaxWidth()
        )
        OutlinedTextField(
          value = appointmentLocationText,
          onValueChange = { appointmentLocationText = it },
          label = { Text(if (isHindi) "अस्पताल / लैब (वैकल्पिक)" else "Hospital / lab (optional)") },
          modifier = Modifier.fillMaxWidth()
        )
        OutlinedTextField(
          value = appointmentNoteText,
          onValueChange = { appointmentNoteText = it },
          label = { Text(if (isHindi) "नोट (वैकल्पिक)" else "Note (optional)") },
          modifier = Modifier.fillMaxWidth()
        )
        if (appointmentError != null) Text(appointmentError!!, color = MaterialTheme.colorScheme.error)
        Button(onClick = {
          val parsed = runCatching {
            LocalDateTime.parse(
              "$appointmentDateText $appointmentTimeText",
              DateTimeFormatter.ofPattern("uuuu-MM-dd HH:mm").withResolverStyle(ResolverStyle.STRICT)
            )
          }.getOrNull()
          val millis = parsed?.atZone(ZoneId.systemDefault())?.toInstant()?.toEpochMilli()
          if (appointmentTypeText.isBlank()) {
            appointmentError = if (isHindi) "मुलाकात या जाँच का नाम लिखें।" else "Enter an appointment or test name."
          } else if (millis == null) {
            appointmentError = if (isHindi) "तारीख और समय सही लिखें।" else "Enter a valid date and time."
          } else if (millis <= System.currentTimeMillis()) {
            appointmentError = if (isHindi) "मुलाकात की तारीख और समय भविष्य में होना चाहिए।" else "Appointment date and time must be in the future."
          } else {
            showAppointmentConsent = true
          }
        }, modifier = Modifier.fillMaxWidth().testTag("pregnancy_appointment_save")) {
          Text(if (isHindi) "मुलाकात सेव करें" else "Save appointment")
        }
      }
      if (appointmentSavedMessage != null) Text(appointmentSavedMessage!!, color = MaterialTheme.colorScheme.primary)
      appointments.forEach { appointment ->
        Card {
          Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            val whenText = runCatching {
              java.time.Instant.ofEpochMilli(appointment.scheduledAt).atZone(ZoneId.systemDefault())
                .format(DateTimeFormatter.ofPattern("dd MMM yyyy, hh:mm a"))
            }.getOrDefault("")
            Text(appointment.appointmentType, style = MaterialTheme.typography.titleSmall)
            Text(whenText)
            appointment.clinicianName?.takeIf { it.isNotBlank() }?.let { Text(it) }
            appointment.location?.takeIf { it.isNotBlank() }?.let { Text(it) }
            appointment.note?.takeIf { it.isNotBlank() }?.let { Text(it) }
            Text(
              when (appointment.status) {
                "COMPLETED" -> if (isHindi) "पूरा हुआ" else "Completed"
                "CANCELLED" -> if (isHindi) "रद्द" else "Cancelled"
                "MISSED" -> if (isHindi) "छूट गया" else "Missed"
                else -> if (isHindi) "बाकी" else "Planned"
              }
            )
            if (canEdit && appointment.status == "PLANNED") {
              Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                TextButton(onClick = {
                  scope.launch {
                    appointmentDao.updateStatus(patientId, appointment.id, "COMPLETED", System.currentTimeMillis())
                    PregnancyAppointmentAlarmScheduler.cancel(context, appointment.id)
                  }
                }) { Text(if (isHindi) "पूरा हुआ" else "Completed") }
                TextButton(onClick = {
                  scope.launch {
                    appointmentDao.updateStatus(patientId, appointment.id, "CANCELLED", System.currentTimeMillis())
                    PregnancyAppointmentAlarmScheduler.cancel(context, appointment.id)
                  }
                }) { Text(if (isHindi) "रद्द करें" else "Cancel") }
              }
            }
          }
        }
      }
    }
    Text(if (isHindi)
      "अभी रिकॉर्ड इसी डिवाइस के ऐप डेटाबेस में रहता है; वेबसाइट/दूसरे डिवाइस से सिंक उपलब्ध नहीं है। फोन पर स्क्रीन लॉक रखें और साझा फोन पर यह रिकॉर्ड सेव न करें।"
    else
      "At this stage, this record stays in this device's app database only; website and cross-device sync are unavailable. Keep the phone screen-locked and avoid saving this record on a shared device.",
      style = MaterialTheme.typography.bodySmall)
  }

  if (showConsent) {
    AlertDialog(
      onDismissRequest = { showConsent = false },
      title = { Text(if (isHindi) "गर्भावस्था रिकॉर्ड की सहमति" else "Consent to save pregnancy record") },
      text = { Text(if (isHindi)
        "आपकी गर्भावस्था की तारीखें इस डिवाइस के ऐप डेटाबेस में सेव होंगी; अभी सर्वर/वेबसाइट पर सिंक नहीं होंगी। फोन लॉक रखें और साझा फोन पर सेव न करें। क्या आप सहमत हैं?"
      else
        "Your pregnancy dates will be saved in this device's app database and will not sync to the server or website yet. Keep the phone locked and do not save on a shared device. Do you consent?") },
      confirmButton = {
        TextButton(onClick = {
          showConsent = false
          scope.launch {
            val now = System.currentTimeMillis()
            val saveResult = runCatching {
              dao.upsertWithHistory(PregnancyProfileEntity(
                id = activePregnancy?.id ?: UUID.randomUUID().toString(),
                patientId = patientId,
                lmpDate = lmpText.takeIf { it.isNotBlank() },
                lmpDateCertain = lmpDateCertain,
                reportedClinicianEdd = reportedEddText.takeIf { it.isNotBlank() },
                eddConfirmationSource = sourceText.takeIf { it.isNotBlank() },
                pregnancyStatus = "ACTIVE",
                createdAt = activePregnancy?.createdAt ?: now,
                updatedAt = now
              ), changeReason = changeReasonText.ifBlank { if (isHindi) "पहली बार मरीज द्वारा दर्ज" else "Initial patient entry" })
            }
            savedMessage = if (saveResult.isSuccess) {
              if (isHindi) "गर्भावस्था रिकॉर्ड इस डिवाइस पर सेव हो गया।" else "Pregnancy record saved on this device."
            } else {
              if (isHindi) "रिकॉर्ड सेव नहीं हुआ। कृपया दोबारा कोशिश करें।" else "The record could not be saved. Please try again."
            }
          }
        }) { Text(if (isHindi) "सहमत हूँ और सेव करें" else "Agree & save") }
      },
      dismissButton = { TextButton(onClick = { showConsent = false }) { Text(if (isHindi) "रद्द करें" else "Cancel") } }
    )
  }
  if (showAppointmentConsent && appointmentDao != null) {
    AlertDialog(
      onDismissRequest = { showAppointmentConsent = false },
      title = { Text(if (isHindi) "मुलाकात रिमाइंडर की सहमति" else "Appointment reminder consent") },
      text = { Text(if (isHindi)
        "यह मुलाकात और इसकी तारीख इसी डिवाइस पर सेव होगी। सामान्य रिमाइंडर तय समय से 2 घंटे पहले लगेगा; यदि मुलाकात 2 घंटे से कम समय बाद है, तो अनुमति होने पर जल्द अलर्ट आएगा। लॉक स्क्रीन पर जाँच या गर्भावस्था का नाम नहीं दिखेगा। क्या आप सहमत हैं?"
      else
        "This appointment is stored on this device. A private, generic reminder is scheduled 2 hours before it; if the appointment is less than 2 hours away, an alert is scheduled as soon as possible when notifications are allowed. The lock screen will not show the test or pregnancy details. Do you consent?") },
      confirmButton = {
        TextButton(onClick = {
          showAppointmentConsent = false
          val parsed = runCatching {
            LocalDateTime.parse(
              "$appointmentDateText $appointmentTimeText",
              DateTimeFormatter.ofPattern("uuuu-MM-dd HH:mm").withResolverStyle(ResolverStyle.STRICT)
            )
          }.getOrNull()
          val scheduledAt = parsed?.atZone(ZoneId.systemDefault())?.toInstant()?.toEpochMilli()
          if (scheduledAt != null && scheduledAt > System.currentTimeMillis()) {
            val now = System.currentTimeMillis()
            val appointment = PregnancyAppointmentEntity(
              id = UUID.randomUUID().toString(),
              patientId = patientId,
              appointmentType = appointmentTypeText.trim(),
              scheduledAt = scheduledAt,
              clinicianName = appointmentClinicianText.trim().takeIf { it.isNotBlank() },
              location = appointmentLocationText.trim().takeIf { it.isNotBlank() },
              note = appointmentNoteText.trim().takeIf { it.isNotBlank() },
              reminderMinutesBefore = 120,
              createdAt = now,
              updatedAt = now
            )
            scope.launch {
              val saved = runCatching { appointmentDao.upsert(appointment) }
              if (saved.isFailure) {
                appointmentError = if (isHindi) "मुलाकात सेव नहीं हुई। कृपया दोबारा कोशिश करें।" else "Appointment could not be saved. Please try again."
              } else {
                val reminderScheduled = if (hasNotificationPermission) {
                  runCatching { PregnancyAppointmentAlarmScheduler.schedule(context, appointment) }.isSuccess
                } else false
                appointmentSavedMessage = when {
                  !hasNotificationPermission -> if (isHindi) "मुलाकात सेव हो गई। अलर्ट पाने के लिए सूचना अनुमति दें।" else "Appointment saved. Allow notifications to receive the reminder alert."
                  reminderScheduled -> if (isHindi) "मुलाकात सेव हो गई और रिमाइंडर लगाया गया।" else "Appointment saved and reminder scheduled."
                  else -> if (isHindi) "मुलाकात सेव हो गई, लेकिन रिमाइंडर नहीं लग पाया। ऐप में तारीख देखें।" else "Appointment saved, but its reminder could not be scheduled. Please check the date in the app."
                }
                appointmentDateText = ""
                appointmentTimeText = ""
                appointmentClinicianText = ""
                appointmentLocationText = ""
                appointmentNoteText = ""
              }
            }
          } else {
            appointmentError = if (isHindi) "तारीख और समय अब भविष्य में नहीं हैं। दोबारा जाँचें।" else "The date and time are no longer in the future. Please check again."
          }
        }) { Text(if (isHindi) "सहमत हूँ और सेव करें" else "Agree & save") }
      },
      dismissButton = { TextButton(onClick = { showAppointmentConsent = false }) { Text(if (isHindi) "रद्द करें" else "Cancel") } }
    )
  }
  if (showDeliveryEntry) {
    AlertDialog(
      onDismissRequest = { showDeliveryEntry = false },
      title = { Text(if (isHindi) "प्रसव की तारीख" else "Delivery date") },
      text = {
        OutlinedTextField(
          value = deliveryText,
          onValueChange = { deliveryText = it },
          label = { Text("YYYY-MM-DD") }
        )
      },
      confirmButton = {
        TextButton(onClick = {
          val parsed = runCatching { LocalDate.parse(deliveryText) }.getOrNull()
          val current = activePregnancy
          val lmpDate = current?.lmpDate?.let { PregnancyDateCalculator.parseLmp(it) }
          if (parsed != null && current != null && !parsed.isAfter(LocalDate.now()) && (lmpDate == null || !parsed.isBefore(lmpDate))) {
            scope.launch {
              val updatedRows = dao.recordDelivery(patientId, current.id, parsed.toString(), System.currentTimeMillis())
              if (updatedRows == 1) {
                savedMessage = if (isHindi) "प्रसव की तारीख सेव हो गई।" else "Delivery date saved."
              } else {
                dateError = if (isHindi) "रिकॉर्ड अपडेट नहीं हुआ। कृपया दोबारा खोलकर जाँचें।" else "The record was not updated. Reopen it and try again."
              }
              showDeliveryEntry = false
            }
          } else {
            dateError = if (isHindi) "प्रसव की सही पिछली तारीख लिखें।" else "Enter a valid past delivery date."
            showDeliveryEntry = false
          }
        }) { Text(if (isHindi) "सेव करें" else "Save") }
      },
      dismissButton = { TextButton(onClick = { showDeliveryEntry = false }) { Text(if (isHindi) "रद्द करें" else "Cancel") } }
    )
  }
}
