package com.example.notification

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.example.MainActivity
import com.example.data.preferences.AppPreferencesRepository
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking

class MedicineAlarmReceiver : BroadcastReceiver() {

  companion object {
    const val CHANNEL_ID_AUDIO = "nitya_ayu_med_reminders_audio_v2"
    const val CHANNEL_ID_SILENT = "nitya_ayu_med_reminders_silent_v2"
    const val ACTION_OPEN_MEDICINE_REMINDER_NOTIFICATION =
      "com.example.ACTION_OPEN_MEDICINE_REMINDER_NOTIFICATION"
    const val EXTRA_NOTIFICATION_EVENT_ID = "EXTRA_NOTIFICATION_EVENT_ID"
  }

  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != MedicineAlarmScheduler.ACTION_MEDICINE_REMINDER) return

    val reminderId = intent.getStringExtra(MedicineAlarmScheduler.EXTRA_REMINDER_ID) ?: return
    val patientId = intent.getStringExtra(MedicineAlarmScheduler.EXTRA_PATIENT_ID) ?: ""
    val medName = intent.getStringExtra(MedicineAlarmScheduler.EXTRA_MEDICINE_NAME) ?: "Prescribed Medication"
    val dosage = intent.getStringExtra(MedicineAlarmScheduler.EXTRA_DOSAGE) ?: "Scheduled Dose"
    val notificationManager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return

    // Notification permission controls the visual notification only. Do not
    // suppress the audible/TTS reminder when Android 13+ notification permission
    // has not been granted.
    val canPostNotification = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
      ContextCompat.checkSelfPermission(
        context, Manifest.permission.POST_NOTIFICATIONS
      ) == PackageManager.PERMISSION_GRANTED

    val audioPreference = try {
      runBlocking {
        val prefs = AppPreferencesRepository.getInstance(context).preferencesFlow.first()
        Pair(prefs.audioAlertsEnabled, prefs.isHindi)
      }
    } catch (_: Exception) {
      Pair(true, false)
    }
    val audioAlertsEnabled = audioPreference.first
    val isHindi = audioPreference.second

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val alarmAudioAttributes = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_ALARM)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .build()
      val channelId = if (audioAlertsEnabled) CHANNEL_ID_AUDIO else CHANNEL_ID_SILENT
      val channel = NotificationChannel(
        channelId,
        if (audioAlertsEnabled) "Medication Reminders — Sound" else "Medication Reminders — Silent",
        NotificationManager.IMPORTANCE_HIGH
      ).apply {
        description = if (audioAlertsEnabled) {
          "Audible and spoken scheduled medication alerts"
        } else {
          "Silent scheduled medication notifications"
        }
        enableVibration(true)
        if (audioAlertsEnabled) {
          setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM), alarmAudioAttributes)
        } else {
          setSound(null, null)
        }
      }
      notificationManager.createNotificationChannel(channel)
    }

    val notificationEventId =
      "med_evt_${reminderId}_${System.currentTimeMillis()}_${java.util.UUID.randomUUID()}"
    val tapIntent = Intent(context, MainActivity::class.java).apply {
      action = ACTION_OPEN_MEDICINE_REMINDER_NOTIFICATION
      data = android.net.Uri.Builder()
        .scheme("nityaayu")
        .authority("medicine_reminder_tap")
        .appendPath(patientId)
        .appendPath(reminderId)
        .build()
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
      putExtra("EXTRA_OPEN_MEDICINE_REMINDERS", true)
      putExtra("EXTRA_PATIENT_ID", patientId)
      putExtra("EXTRA_REMINDER_ID", reminderId)
      putExtra(EXTRA_NOTIFICATION_EVENT_ID, notificationEventId)
    }
    val contentPendingIntent = PendingIntent.getActivity(
      context, reminderId.hashCode(), tapIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    val selectedChannelId = if (audioAlertsEnabled) CHANNEL_ID_AUDIO else CHANNEL_ID_SILENT
    val brandAccentColor = 0xFF087A55.toInt()
    val publicNotification = NotificationCompat.Builder(context, selectedChannelId)
      .setSmallIcon(com.example.R.drawable.ic_stat_ayuvdwar_reminder)
      .setColor(brandAccentColor)
      .setContentTitle("AYUVDWAR: Health Reminder")
      .setContentText("A scheduled dose alert is due now.")
      .setAutoCancel(true)
      .build()

    val notification = NotificationCompat.Builder(context, selectedChannelId)
      .setSmallIcon(com.example.R.drawable.ic_stat_ayuvdwar_reminder)
      .setColor(brandAccentColor)
      .setContentTitle("AYUVDWAR: Scheduled Medication")
      .setContentText("$medName ($dosage) — Scheduled dose due now.")
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
      .setPublicVersion(publicNotification)
      .setContentIntent(contentPendingIntent)
      .setAutoCancel(true)
      .build()

    if (canPostNotification) {
      notificationManager.notify(reminderId, reminderId.hashCode(), notification)
    }

    if (audioAlertsEnabled) {
      val pendingResult = goAsync()
      MedicineReminderSpeech.speak(context.applicationContext, isHindi) {
        pendingResult.finish()
      }
    }
  }
}
