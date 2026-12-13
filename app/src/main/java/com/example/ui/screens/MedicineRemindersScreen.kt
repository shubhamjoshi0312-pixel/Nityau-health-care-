package com.example.ui.screens

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.VolumeOff
import androidx.compose.material.icons.automirrored.filled.VolumeUp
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
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.example.data.local.NityaAyuDatabase
import com.example.data.local.entity.MedicineReminderEntity
import com.example.data.preferences.AppPreferencesRepository
import com.example.data.preferences.AppUserPreferences
import com.example.notification.MedicineAlarmScheduler
import com.example.ui.components.NityaAyuPortalLogoEmblem
import com.example.ui.components.StatusPill
import com.example.ui.theme.*
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.*

fun evaluateReminderPermissions(context: Context): Pair<Boolean, Boolean> {
  val hasNotification = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
    ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
  } else {
    true
  }
  val canExact = MedicineAlarmScheduler.canScheduleExact(context)
  return hasNotification to canExact
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun MedicineRemindersScreen(
  patientId: String,
  isHindi: Boolean,
  onBack: () -> Unit,
  initialHasNotificationPermissionOverride: Boolean? = null,
  onNotificationPermissionRequested: ((String) -> Unit)? = null,
  isReadOnlyGuest: Boolean = false
) {
  val context = LocalContext.current
  val lifecycleOwner = LocalLifecycleOwner.current
  val coroutineScope = rememberCoroutineScope()
  val db = remember { NityaAyuDatabase.getInstance(context) }
  val reminderDao = remember { db.medicineReminderDao() }
  val preferencesRepo = remember { AppPreferencesRepository.getInstance(context) }
  val userPreferences by preferencesRepo.preferencesFlow.collectAsStateWithLifecycle(
    initialValue = AppUserPreferences()
  )

  // Reactive Room Flow observing the active patient's medicine reminders
  val reminders by reminderDao.getRemindersForPatient(patientId).collectAsState(initial = emptyList())

  var showAddDialog by remember { mutableStateOf(false) }

  val initialPermissions = remember { evaluateReminderPermissions(context) }
  var hasNotificationPermission by remember(initialHasNotificationPermissionOverride) {
    mutableStateOf(initialHasNotificationPermissionOverride ?: initialPermissions.first)
  }
  var canScheduleExact by remember { mutableStateOf(initialPermissions.second) }
  var showPermissionDeniedGracefulNotice by remember { mutableStateOf(false) }

  // Refresh notification permission and exact-alarm status when resuming from Android Settings
  DisposableEffect(lifecycleOwner, context, initialHasNotificationPermissionOverride) {
    val observer = LifecycleEventObserver { _, event ->
      if (event == Lifecycle.Event.ON_RESUME) {
        val (notifGranted, exactAllowed) = evaluateReminderPermissions(context)
        if (initialHasNotificationPermissionOverride == null) {
          hasNotificationPermission = notifGranted
        }
        canScheduleExact = exactAllowed
      }
    }
    lifecycleOwner.lifecycle.addObserver(observer)
    onDispose {
      lifecycleOwner.lifecycle.removeObserver(observer)
    }
  }

  val notificationPermissionLauncher = rememberLauncherForActivityResult(
    contract = ActivityResultContracts.RequestPermission()
  ) { isGranted ->
    hasNotificationPermission = isGranted
    showPermissionDeniedGracefulNotice = !isGranted
  }

  fun requestNotificationPermissionContextually() {
    onNotificationPermissionRequested?.invoke(Manifest.permission.POST_NOTIFICATIONS)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !hasNotificationPermission) {
      try {
        notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
      } catch (_: Exception) {
        showPermissionDeniedGracefulNotice = true
      }
    }
    if (!hasNotificationPermission) {
      showPermissionDeniedGracefulNotice = true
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
            NityaAyuPortalLogoEmblem(size = 36.dp)
            Column(modifier = Modifier.weight(1f, fill = false)) {
              Text(
                text = if (isHindi) "दवा अनुस्मारक (Medicine Reminders)" else "Medicine Reminders",
                style = MaterialTheme.typography.titleMedium.copy(
                  fontWeight = FontWeight.Bold,
                  color = NityaDeepEmerald
                ),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
              )
              Text(
                text = if (isHindi) "समय पर दवा सेवन ट्रैकिंग" else "Timely Prescribed Doses & Alarms",
                style = MaterialTheme.typography.bodySmall.copy(color = TextMuted, fontSize = 11.sp),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
              )
            }
          }
        },
        navigationIcon = {
          IconButton(onClick = onBack, modifier = Modifier.testTag("med_back_button")) {
            Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
          }
        },
        actions = {
          if (!isReadOnlyGuest) {
            IconButton(
              onClick = { showAddDialog = true },
              modifier = Modifier.testTag("med_add_button")
            ) {
              Icon(Icons.Filled.Add, contentDescription = "Add Reminder", tint = TealPrimary)
            }
          }
        },
        colors = TopAppBarDefaults.topAppBarColors(containerColor = CardWhite)
      )
    },
    floatingActionButton = {
      if (!isReadOnlyGuest) {
        ExtendedFloatingActionButton(
          onClick = { showAddDialog = true },
          containerColor = TealPrimary,
          contentColor = Color.White,
          modifier = Modifier.testTag("med_fab_add")
        ) {
          Icon(Icons.Filled.AlarmAdd, contentDescription = null)
          Spacer(modifier = Modifier.width(8.dp))
          Text(if (isHindi) "नई दवा जोड़ें" else "Add Medicine")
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
      verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
      if (isReadOnlyGuest) {
        item {
          Card(
            shape = RoundedCornerShape(12.dp),
            colors = CardDefaults.cardColors(containerColor = WarningLight),
            border = BorderStroke(1.dp, WarningAmber.copy(alpha = 0.35f)),
            modifier = Modifier.fillMaxWidth().testTag("med_guest_readonly_banner")
          ) {
            Row(
              modifier = Modifier.padding(12.dp),
              verticalAlignment = Alignment.CenterVertically
            ) {
              Icon(Icons.Filled.Lock, contentDescription = null, tint = WarningAmber, modifier = Modifier.size(20.dp))
              Spacer(modifier = Modifier.width(10.dp))
              Text(
                text = if (isHindi)
                  "अतिथि पूर्वावलोकन (केवल पढ़ने के लिए): दवा अनुस्मारक जोड़ना, बदलना, हटाना या अलार्म शेड्यूल करना बंद है।"
                else
                  "Guest Preview (Read-Only): Adding, editing, deleting, or scheduling medicine alarms is disabled.",
                fontSize = 11.sp,
                fontWeight = FontWeight.SemiBold,
                color = TextDark
              )
            }
          }
        }
      }

      // Notification permission warning banner if notifications are disabled (Contextual — never auto-prompted on entry)
      if (!hasNotificationPermission && !isReadOnlyGuest) {
        item {
          Card(
            shape = RoundedCornerShape(12.dp),
            colors = CardDefaults.cardColors(containerColor = EmergencyBg),
            border = BorderStroke(1.dp, EmergencyRed.copy(alpha = 0.25f)),
            modifier = Modifier.fillMaxWidth().testTag("med_notification_perm_banner")
          ) {
            Column(modifier = Modifier.padding(12.dp)) {
              Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Filled.NotificationsOff, contentDescription = null, tint = EmergencyRed, modifier = Modifier.size(24.dp))
                Spacer(modifier = Modifier.width(10.dp))
                Column(modifier = Modifier.weight(1f)) {
                  Text(
                    text = if (isHindi) "सूचना अनुमति आवश्यक है (ऐच्छिक)" else "Notification Permission Needed (Contextual)",
                    fontWeight = FontWeight.Bold,
                    fontSize = 12.sp,
                    color = EmergencyRed
                  )
                  Text(
                    text = if (isHindi)
                      "समय पर दवा अनुस्मारक अलर्ट प्राप्त करने के लिए सूचना अनुमति दें। अनुमति न देने पर भी आपकी दवा सूची स्थानीय Room डेटाबेस में सुरक्षित रहेगी।"
                    else
                      "Allow notifications to receive dose pop-up alerts. Even without notification permission, your reminders are safely saved in local Room storage.",
                    fontSize = 11.sp,
                    color = TextDark
                  )
                }
              }
              Spacer(modifier = Modifier.height(8.dp))
              Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.End
              ) {
                OutlinedButton(
                  onClick = { requestNotificationPermissionContextually() },
                  modifier = Modifier.heightIn(min = 48.dp).testTag("med_request_notification_perm_btn")
                ) {
                  Text(
                    text = if (isHindi) "अनुमति दें" else "Allow Notifications",
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    color = TealPrimary
                  )
                }
                Spacer(modifier = Modifier.width(8.dp))
                TextButton(
                  onClick = {
                    try {
                      val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                        data = Uri.parse("package:${context.packageName}")
                      }
                      context.startActivity(intent)
                    } catch (_: Exception) {}
                  },
                  modifier = Modifier.heightIn(min = 48.dp).testTag("med_open_notification_settings_btn")
                ) {
                  Text(if (isHindi) "सेटिंग्स" else "Settings", color = EmergencyRed, fontWeight = FontWeight.Bold)
                }
              }
            }
          }
        }
      }

      if (showPermissionDeniedGracefulNotice && !hasNotificationPermission) {
        item {
          Card(
            shape = RoundedCornerShape(10.dp),
            colors = CardDefaults.cardColors(containerColor = WarningLight),
            border = BorderStroke(1.dp, WarningAmber.copy(alpha = 0.35f)),
            modifier = Modifier.fillMaxWidth().testTag("med_permission_denied_graceful_notice")
          ) {
            Text(
              text = if (isHindi)
                "सूचना अनुमति अस्वीकृत है, परंतु आपका दवा अनुस्मारक स्थानीय Room डेटाबेस में सफलतापूर्वक सहेज लिया गया है। आप इसे नीचे सूची में देख और ट्रैक कर सकते हैं।"
              else
                "Notification permission is not granted, but your medicine reminder has been safely saved in your local Room schedule below.",
              fontSize = 11.sp,
              fontWeight = FontWeight.Medium,
              color = TextDark,
              modifier = Modifier.padding(10.dp)
            )
          }
        }
      }

      // Alarm permission warning banner if exact alarms are restricted
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !canScheduleExact) {
        item {
          Card(
            shape = RoundedCornerShape(12.dp),
            colors = CardDefaults.cardColors(containerColor = WarningLight),
            border = BorderStroke(1.dp, WarningAmber.copy(alpha = 0.35f)),
            modifier = Modifier.fillMaxWidth()
          ) {
            Row(
              modifier = Modifier.padding(12.dp),
              verticalAlignment = Alignment.CenterVertically
            ) {
              Icon(Icons.Filled.Schedule, contentDescription = null, tint = WarningAmber, modifier = Modifier.size(24.dp))
              Spacer(modifier = Modifier.width(10.dp))
              Column(modifier = Modifier.weight(1f)) {
                Text(
                  text = if (isHindi) "सटीक अलार्म अनुमति आवश्यक है" else "Exact Alarm Access Recommended",
                  fontWeight = FontWeight.Bold,
                  fontSize = 12.sp,
                  color = WarningAmber
                )
                Text(
                  text = if (isHindi)
                    "समय पर दवा सूचनाएं प्राप्त करने के लिए सिस्टम सेटिंग्स में 'Alarms & Reminders' चालू करें।"
                  else
                    "Grant 'Alarms & Reminders' access in device settings to receive strictly on-time dose alerts.",
                  fontSize = 11.sp,
                  color = TextDark
                )
              }
              TextButton(
                onClick = {
                  try {
                    val intent = Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM).apply {
                      data = Uri.parse("package:${context.packageName}")
                    }
                    context.startActivity(intent)
                  } catch (_: Exception) {}
                }
              ) {
                Text(if (isHindi) "सेटिंग्स" else "Settings", color = WarningAmber, fontWeight = FontWeight.Bold)
              }
            }
          }
        }
      }

      // Patient Identity Scope Notice
      item {
        Card(
          shape = RoundedCornerShape(12.dp),
          colors = CardDefaults.cardColors(containerColor = CardWhite),
          border = BorderStroke(1.dp, BorderMuted),
          modifier = Modifier.fillMaxWidth()
        ) {
          Row(
            modifier = Modifier.padding(12.dp),
            verticalAlignment = Alignment.CenterVertically
          ) {
            Box(
              modifier = Modifier
                .size(32.dp)
                .clip(CircleShape)
                .background(TealLight),
              contentAlignment = Alignment.Center
            ) {
              Icon(Icons.Filled.Lock, contentDescription = null, tint = TealPrimary, modifier = Modifier.size(16.dp))
            }
            Spacer(modifier = Modifier.width(10.dp))
            Column {
              Text(
                text = if (isHindi) "स्थानीय सुरक्षित भंडारण • मरीज दायरा" else "Encrypted Local Storage • Patient Scope",
                fontWeight = FontWeight.Bold,
                fontSize = 12.sp,
                color = TextDark
              )
              Text(
                text = if (isHindi) "सक्रिय आईडी: $patientId" else "Active Patient ID: $patientId",
                fontSize = 11.sp,
                color = TextMuted
              )
            }
          }
        }
      }

      // Audio Alerts Toggle connected to AppPreferencesRepository
      item {
        Card(
          shape = RoundedCornerShape(12.dp),
          colors = CardDefaults.cardColors(containerColor = CardWhite),
          border = BorderStroke(1.dp, BorderMuted),
          modifier = Modifier.fillMaxWidth().testTag("med_audio_alert_card")
        ) {
          Row(
            modifier = Modifier
              .fillMaxWidth()
              .padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
          ) {
            Row(
              verticalAlignment = Alignment.CenterVertically,
              modifier = Modifier.weight(1f).padding(end = 8.dp)
            ) {
              Box(
                modifier = Modifier
                  .size(32.dp)
                  .clip(CircleShape)
                  .background(if (userPreferences.audioAlertsEnabled) TealLight else WarningLight),
                contentAlignment = Alignment.Center
              ) {
                Icon(
                  imageVector = if (userPreferences.audioAlertsEnabled) Icons.AutoMirrored.Filled.VolumeUp else Icons.AutoMirrored.Filled.VolumeOff,
                  contentDescription = if (userPreferences.audioAlertsEnabled) "Audio Alerts Enabled" else "Silent Reminders",
                  tint = if (userPreferences.audioAlertsEnabled) TealPrimary else WarningAmber,
                  modifier = Modifier.size(16.dp)
                )
              }
              Spacer(modifier = Modifier.width(10.dp))
              Column {
                Text(
                  text = if (isHindi) "दवा अलार्म ध्वनि (Audio Alerts)" else "Medicine Reminder Audio Alerts",
                  fontWeight = FontWeight.Bold,
                  fontSize = 12.sp,
                  color = TextDark
                )
                Text(
                  text = if (userPreferences.audioAlertsEnabled) {
                    if (isHindi) "ध्वनि चालू है (Sound Enabled)" else "Sound enabled for scheduled dose notifications"
                  } else {
                    if (isHindi) "मौन मोड (Silent Notifications)" else "Silent mode active for dose notifications"
                  },
                  fontSize = 11.sp,
                  color = TextMuted
                )
              }
            }
            Switch(
              checked = userPreferences.audioAlertsEnabled,
              enabled = !isReadOnlyGuest,
              onCheckedChange = { enabled ->
                if (isReadOnlyGuest) return@Switch
                coroutineScope.launch {
                  preferencesRepo.setAudioAlertsEnabled(enabled)
                }
              },
              modifier = Modifier.testTag("med_audio_alert_switch")
            )
          }
        }
      }

      // Empty State
      if (reminders.isEmpty()) {
        item {
          Card(
            shape = RoundedCornerShape(16.dp),
            colors = CardDefaults.cardColors(containerColor = CardWhite),
            border = BorderStroke(1.dp, BorderMuted),
            modifier = Modifier.fillMaxWidth().padding(top = 24.dp)
          ) {
            Column(
              modifier = Modifier.padding(32.dp).fillMaxWidth(),
              horizontalAlignment = Alignment.CenterHorizontally
            ) {
              Icon(Icons.Filled.Medication, contentDescription = null, tint = TealPrimary, modifier = Modifier.size(56.dp))
              Spacer(modifier = Modifier.height(12.dp))
              Text(
                text = if (isHindi) "कोई दवा अनुस्मारक निर्धारित नहीं है" else "No Scheduled Medicine Reminders",
                fontWeight = FontWeight.Bold,
                fontSize = 16.sp,
                color = TextDark
              )
              Spacer(modifier = Modifier.height(6.dp))
              Text(
                text = if (isHindi)
                  "अपनी दैनिक खुराक के लिए अलार्म सेट करने हेतु 'नई दवा जोड़ें' पर टैप करें।"
                else
                  "Tap 'Add Medicine' below to schedule timely notification alarms for your daily doses.",
                fontSize = 12.sp,
                color = TextMuted,
                lineHeight = 17.sp
              )
            }
          }
        }
      }

      // Reminders List
      items(reminders, key = { it.id }) { reminder ->
        Card(
          shape = RoundedCornerShape(16.dp),
          colors = CardDefaults.cardColors(
            containerColor = if (reminder.isTaken) SuccessLight.copy(alpha = 0.5f) else CardWhite
          ),
          border = BorderStroke(1.dp, if (reminder.isTaken) SuccessGreen.copy(alpha = 0.35f) else BorderMuted),
          elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
          modifier = Modifier.fillMaxWidth().testTag("med_item_${reminder.id}")
        ) {
          Column(modifier = Modifier.padding(16.dp)) {
            Row(
              modifier = Modifier.fillMaxWidth(),
              horizontalArrangement = Arrangement.SpaceBetween,
              verticalAlignment = Alignment.CenterVertically
            ) {
              Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.weight(1f).padding(end = 8.dp)
              ) {
                Box(
                  modifier = Modifier
                    .size(40.dp)
                    .clip(CircleShape)
                    .background(if (reminder.isTaken) SuccessGreen else TealLight),
                  contentAlignment = Alignment.Center
                ) {
                  Icon(
                    imageVector = if (reminder.isTaken) Icons.Filled.Check else Icons.Filled.Medication,
                    contentDescription = null,
                    tint = if (reminder.isTaken) Color.White else TealPrimary,
                    modifier = Modifier.size(20.dp)
                  )
                }
                Spacer(modifier = Modifier.width(12.dp))
                Column {
                  Text(
                    text = reminder.medicineName,
                    fontWeight = FontWeight.Bold,
                    fontSize = 16.sp,
                    color = TextDark
                  )
                  Text(
                    text = if (isHindi) reminder.dosageInstructionHi else reminder.dosageInstructionEn,
                    fontSize = 12.sp,
                    color = TextMuted
                  )
                }
              }

              // Status Pill
              if (reminder.isTaken) {
                StatusPill(
                  text = if (isHindi) "ली गई" else "Taken",
                  bg = SuccessLight,
                  textColor = SuccessGreen
                )
              } else if (reminder.snoozedUntil != null) {
                StatusPill(
                  text = if (isHindi) "स्थगित: ${reminder.snoozedUntil}" else "Snoozed: ${reminder.snoozedUntil}",
                  bg = WarningLight,
                  textColor = WarningAmber
                )
              } else {
                StatusPill(
                  text = reminder.scheduledTime,
                  bg = TealLight,
                  textColor = TealDark
                )
              }
            }

            if (!isReadOnlyGuest) {
              Spacer(modifier = Modifier.height(12.dp))

              // Action Row
              FlowRow(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End),
                verticalArrangement = Arrangement.Center
              ) {
                Row(
                  verticalAlignment = Alignment.CenterVertically,
                  modifier = Modifier.padding(end = 4.dp)
                ) {
                  Text(
                    text = if (isHindi) {
                      if (reminder.isEnabled) "रिमाइंडर चालू" else "रिमाइंडर बंद"
                    } else {
                      if (reminder.isEnabled) "Reminder on" else "Reminder off"
                    },
                    fontSize = 11.sp,
                    color = if (reminder.isEnabled) TealPrimary else TextMuted
                  )
                  Switch(
                    checked = reminder.isEnabled,
                    onCheckedChange = { enabled ->
                      if (isReadOnlyGuest) return@Switch
                      coroutineScope.launch {
                        reminderDao.updateEnabled(patientId, reminder.id, enabled)
                        if (enabled) {
                          reminderDao.updateTakenStatus(patientId, reminder.id, false, null)
                          MedicineAlarmScheduler.scheduleReminder(
                            context,
                            reminder.copy(isEnabled = true, isTaken = false, snoozedUntil = null, lastTakenTime = null)
                          )
                        } else {
                          MedicineAlarmScheduler.cancelReminder(context, reminder.id)
                        }
                      }
                    },
                    modifier = Modifier.testTag("med_enabled_${reminder.id}")
                  )
                }

                if (!reminder.isTaken && reminder.isEnabled) {
                  // Snooze 15m
                  OutlinedButton(
                    onClick = {
                      if (isReadOnlyGuest) return@OutlinedButton
                      coroutineScope.launch {
                        val cal = Calendar.getInstance().apply { add(Calendar.MINUTE, 15) }
                        val snoozeTime = SimpleDateFormat("hh:mm a", Locale.US).format(cal.time)
                        reminderDao.updateSnooze(patientId, reminder.id, snoozeTime)
                        MedicineAlarmScheduler.scheduleReminder(
                          context,
                          reminder.copy(snoozedUntil = snoozeTime, isTaken = false)
                        )
                      }
                    },
                    shape = RoundedCornerShape(8.dp),
                    modifier = Modifier.heightIn(min = 48.dp).testTag("med_snooze_${reminder.id}")
                  ) {
                    Icon(Icons.Filled.Snooze, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.width(4.dp))
                    Text(if (isHindi) "15 मिनट बाद" else "Snooze 15m", fontSize = 12.sp)
                  }

                  // Mark Taken
                  Button(
                    onClick = {
                      if (isReadOnlyGuest) return@Button
                      coroutineScope.launch {
                        val nowTime = SimpleDateFormat("hh:mm a", Locale.US).format(Date())
                        reminderDao.updateTakenStatus(patientId, reminder.id, true, nowTime)
                        // Keep the next daily dose scheduled; if this dose was snoozed,
                        // restore the normal prescribed time for the following day.
                        MedicineAlarmScheduler.scheduleReminder(
                          context,
                          reminder.copy(isTaken = false, snoozedUntil = null),
                          forceNextDay = true
                        )
                      }
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = SuccessGreen),
                    shape = RoundedCornerShape(8.dp),
                    modifier = Modifier.heightIn(min = 48.dp).testTag("med_take_${reminder.id}")
                  ) {
                    Icon(Icons.Filled.Check, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.width(4.dp))
                    Text(if (isHindi) "दवा ली" else "Take Dose", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                  }
                } else if (reminder.isTaken) {
                  TextButton(
                    onClick = {
                      if (isReadOnlyGuest) return@TextButton
                      coroutineScope.launch {
                        reminderDao.updateTakenStatus(patientId, reminder.id, false, null)
                        MedicineAlarmScheduler.scheduleReminder(
                          context,
                          reminder.copy(isTaken = false, lastTakenTime = null, snoozedUntil = null)
                        )
                      }
                    },
                    modifier = Modifier.heightIn(min = 48.dp)
                  ) {
                    Text(if (isHindi) "पुनः सक्रिय करें" else "Reset Status", fontSize = 12.sp, color = TealPrimary)
                  }
                }

                // Delete button
                IconButton(
                  onClick = {
                    if (isReadOnlyGuest) return@IconButton
                    coroutineScope.launch {
                      reminderDao.delete(patientId, reminder.id)
                      MedicineAlarmScheduler.cancelReminder(context, reminder.id)
                    }
                  },
                  modifier = Modifier.testTag("med_delete_${reminder.id}")
                ) {
                  Icon(Icons.Filled.DeleteOutline, contentDescription = "Delete", tint = TextMuted)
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

  // Add Reminder Modal
  if (showAddDialog && !isReadOnlyGuest) {
    var medName by remember { mutableStateOf("") }
    var dosage by remember { mutableStateOf("") }
    var timeStr by remember { mutableStateOf("09:00 AM") }
    var timeValidationError by remember { mutableStateOf<String?>(null) }
    val timeOptions = listOf("08:00 AM", "09:00 AM", "01:00 PM", "02:00 PM", "08:00 PM", "09:30 PM")

    fun normalizeAndValidateScheduleTime(raw: String): String? {
      val trimmed = raw.trim().uppercase(Locale.US)
      val formats = listOf("hh:mm a", "h:mm a", "HH:mm", "H:mm")
      for (pattern in formats) {
        try {
          val parser = SimpleDateFormat(pattern, Locale.US).apply { isLenient = false }
          val parsedDate = parser.parse(trimmed)
          if (parsedDate != null) {
            return SimpleDateFormat("hh:mm a", Locale.US).format(parsedDate)
          }
        } catch (_: Exception) {}
      }
      return null
    }

    AlertDialog(
      onDismissRequest = { showAddDialog = false },
      title = {
        Text(
          text = if (isHindi) "नई दवा अनुस्मारक जोड़ें" else "Add Medicine Reminder",
          fontWeight = FontWeight.Bold,
          fontSize = 18.sp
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
          OutlinedTextField(
            value = medName,
            onValueChange = { medName = it },
            label = { Text(if (isHindi) "दवा का नाम (उदा. Metformin 500mg)" else "Medicine Name") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().testTag("add_med_name")
          )
          OutlinedTextField(
            value = dosage,
            onValueChange = { dosage = it },
            label = { Text(if (isHindi) "खुराक निर्देश (उदा. 1 गोली नाश्ते के बाद)" else "Dosage Instruction") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().testTag("add_med_dosage")
          )
          Text(
            text = if (isHindi) "निर्धारित समय चुनें या कस्टम समय लिखें:" else "Select or Enter Scheduled Time:",
            fontSize = 12.sp,
            fontWeight = FontWeight.SemiBold
          )
          OutlinedTextField(
            value = timeStr,
            onValueChange = {
              timeStr = it
              timeValidationError = null
            },
            label = { Text(if (isHindi) "समय (उदा. 07:30 AM या 21:15)" else "Time (e.g. 07:30 AM or 21:15)") },
            singleLine = true,
            isError = timeValidationError != null,
            supportingText = timeValidationError?.let { err -> { Text(err, color = EmergencyRed, fontSize = 11.sp) } },
            modifier = Modifier.fillMaxWidth().testTag("add_med_custom_time")
          )
          FlowRow(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp)
          ) {
            timeOptions.forEach { t ->
              FilterChip(
                selected = timeStr.equals(t, ignoreCase = true),
                onClick = {
                  timeStr = t
                  timeValidationError = null
                },
                label = { Text(t, fontSize = 11.sp) }
              )
            }
          }
        }
      },
      confirmButton = {
        Button(
          onClick = {
            if (isReadOnlyGuest) return@Button
            if (medName.isNotBlank()) {
              val formattedTime = normalizeAndValidateScheduleTime(timeStr)
              if (formattedTime == null) {
                timeValidationError = if (isHindi) {
                  "कृपया मान्य समय लिखें (जैसे 07:30 AM या 20:30)।"
                } else {
                  "Please enter a valid time (e.g. 07:30 AM or 20:30)."
                }
                return@Button
              }
              val newReminder = MedicineReminderEntity(
                id = "med_${UUID.randomUUID().toString().substring(0, 8)}",
                patientId = patientId,
                medicineName = medName.trim(),
                dosageInstructionEn = dosage.ifBlank { "1 dose with water" },
                dosageInstructionHi = dosage.ifBlank { "1 खुराक पानी के साथ" },
                scheduledTime = formattedTime,
                isEnabled = true,
                isTaken = false
              )
              if (!hasNotificationPermission) {
                requestNotificationPermissionContextually()
              }
              coroutineScope.launch {
                reminderDao.insert(newReminder)
                MedicineAlarmScheduler.scheduleReminder(context, newReminder)
                showAddDialog = false
              }
            }
          },
          colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
          modifier = Modifier.heightIn(min = 48.dp).testTag("add_med_confirm")
        ) {
          Text(if (isHindi) "सुरक्षित करें" else "Save Reminder")
        }
      },
      dismissButton = {
        TextButton(
          onClick = { showAddDialog = false },
          modifier = Modifier.heightIn(min = 48.dp)
        ) {
          Text(if (isHindi) "रद्द करें" else "Cancel")
        }
      }
    )
  }
}
