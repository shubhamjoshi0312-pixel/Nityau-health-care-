package com.example.notification

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.example.MainActivity
import com.example.data.local.NityaAyuDatabase
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

class PregnancyAppointmentAlarmReceiver : BroadcastReceiver() {
  companion object {
    const val CHANNEL_ID = "ayuvdwar_private_appointment_reminders_v1"
  }

  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != PregnancyAppointmentAlarmScheduler.ACTION_APPOINTMENT_REMINDER) return
    val appointmentId = intent.getStringExtra(PregnancyAppointmentAlarmScheduler.EXTRA_APPOINTMENT_ID) ?: return
    val patientId = intent.getStringExtra(PregnancyAppointmentAlarmScheduler.EXTRA_PATIENT_ID) ?: return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
      ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
    ) return

    val pendingResult = goAsync()
    CoroutineScope(Dispatchers.IO).launch {
      try {
        // Re-check the patient-scoped row at fire time. A stale/cancelled alarm must never
        // notify after the appointment was completed, cancelled, deleted, or account-cleaned.
        val appointment = NityaAyuDatabase.getInstance(context).pregnancyAppointmentDao()
          .getById(patientId, appointmentId) ?: return@launch
        if (appointment.status != "PLANNED" || appointment.scheduledAt <= System.currentTimeMillis()) return@launch

        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return@launch
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          manager.createNotificationChannel(
            NotificationChannel(CHANNEL_ID, "AYUVDWAR Health Reminders", NotificationManager.IMPORTANCE_DEFAULT).apply {
              description = "Private reminders for appointments entered by you or your care team."
              setShowBadge(false)
            }
          )
        }
        val openIntent = Intent(context, MainActivity::class.java).apply {
          action = "com.example.ACTION_OPEN_PREGNANCY_APPOINTMENT"
          data = android.net.Uri.parse("ayuvdwar://appointment-open/$patientId/$appointmentId")
          flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val contentIntent = PendingIntent.getActivity(
          context, appointmentId.hashCode(), openIntent,
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
          .setSmallIcon(com.example.R.drawable.ic_stat_ayuvdwar_reminder)
          .setContentTitle("AYUVDWAR: Health Reminder")
          .setContentText("You have a scheduled appointment. Open the app to view details.")
          .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
          .setPublicVersion(
            NotificationCompat.Builder(context, CHANNEL_ID)
              .setSmallIcon(com.example.R.drawable.ic_stat_ayuvdwar_reminder)
              .setContentTitle("Health Reminder")
              .setContentText("You have a scheduled reminder.")
              .build()
          )
          .setContentIntent(contentIntent)
          .setAutoCancel(true)
          .build()
        manager.notify(appointmentId, appointmentId.hashCode(), notification)
      } catch (_: Exception) {
        // Fail closed: do not show a notification when the current patient record cannot be verified.
      } finally {
        pendingResult.finish()
      }
    }
  }
}
