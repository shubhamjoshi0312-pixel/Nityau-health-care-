package com.example.notification

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import android.Manifest
import android.content.pm.PackageManager
import androidx.core.content.ContextCompat
import com.example.MainActivity
import com.example.data.preferences.AppPreferencesRepository
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking

class MedicineAlarmReceiver : BroadcastReceiver() {

  companion object {
    const val CHANNEL_ID = "nitya_ayu_med_reminders"
  }

  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != MedicineAlarmScheduler.ACTION_MEDICINE_REMINDER) return

    val reminderId = intent.getStringExtra(MedicineAlarmScheduler.EXTRA_REMINDER_ID) ?: return
    val patientId = intent.getStringExtra(MedicineAlarmScheduler.EXTRA_PATIENT_ID) ?: ""
    val medName = intent.getStringExtra(MedicineAlarmScheduler.EXTRA_MEDICINE_NAME) ?: "Prescribed Medication"
    val dosage = intent.getStringExtra(MedicineAlarmScheduler.EXTRA_DOSAGE) ?: "Scheduled Dose"

    val notificationManager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return

    // Runtime permission guard for Android 13+ (API 33+)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      val hasPermission = ContextCompat.checkSelfPermission(
        context,
        Manifest.permission.POST_NOTIFICATIONS
      ) == PackageManager.PERMISSION_GRANTED
      if (!hasPermission) return
    }

    // Ensure Notification Channel is created
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel(
        CHANNEL_ID,
        "Medication Reminders (दवा अनुस्मारक)",
        NotificationManager.IMPORTANCE_HIGH
      ).apply {
        description = "Timely scheduled alerts for patient doses"
        enableVibration(true)
      }
      notificationManager.createNotificationChannel(channel)
    }

    // Tap action opens MainActivity to Medicine Reminders screen
    val tapIntent = Intent(context, MainActivity::class.java).apply {
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
      putExtra("EXTRA_OPEN_MEDICINE_REMINDERS", true)
      putExtra("EXTRA_PATIENT_ID", patientId)
    }
    val contentPendingIntent = PendingIntent.getActivity(
      context,
      reminderId.hashCode(),
      tapIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    // Check user preference for audio alerts
    val audioAlertsEnabled = try {
      runBlocking {
        AppPreferencesRepository.getInstance(context).preferencesFlow.first().audioAlertsEnabled
      }
    } catch (_: Exception) {
      true
    }

    // Build discreet notification to protect healthcare privacy on lock screens
    val publicNotification = NotificationCompat.Builder(context, CHANNEL_ID)
      .setSmallIcon(android.R.drawable.ic_popup_reminder)
      .setContentTitle("NityaAyu: Health Reminder")
      .setContentText("A scheduled dose alert is due now.")
      .setAutoCancel(true)
      .build()

    val notification = NotificationCompat.Builder(context, CHANNEL_ID)
      .setSmallIcon(android.R.drawable.ic_popup_reminder)
      .setContentTitle("NityaAyu: Scheduled Medication")
      .setContentText("$medName ($dosage) — Scheduled dose due now.")
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
      .setPublicVersion(publicNotification)
      .setContentIntent(contentPendingIntent)
      .setAutoCancel(true)
      .setSilent(!audioAlertsEnabled)
      .build()

    notificationManager.notify(reminderId.hashCode(), notification)
  }
}
