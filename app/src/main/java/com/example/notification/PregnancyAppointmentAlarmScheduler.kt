package com.example.notification

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import com.example.data.local.entity.PregnancyAppointmentEntity

object PregnancyAppointmentAlarmScheduler {
  const val ACTION_APPOINTMENT_REMINDER = "com.example.ACTION_PREGNANCY_APPOINTMENT_REMINDER"
  const val EXTRA_APPOINTMENT_ID = "extra_appointment_id"
  const val EXTRA_PATIENT_ID = "extra_appointment_patient_id"

  fun schedule(context: Context, appointment: PregnancyAppointmentEntity, nowMillis: Long = System.currentTimeMillis()) {
    if (appointment.status != "PLANNED") {
      cancel(context, appointment.id)
      return
    }
    if (appointment.scheduledAt <= nowMillis) {
      cancel(context, appointment.id)
      return
    }
    // If the appointment was entered less than its lead time before it starts, notify promptly.
    val triggerAt = maxOf(nowMillis + 5_000L, appointment.scheduledAt - appointment.reminderMinutesBefore.coerceIn(0, 10080) * 60_000L)
    val manager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
    val intent = Intent(context, PregnancyAppointmentAlarmReceiver::class.java).apply {
      action = ACTION_APPOINTMENT_REMINDER
      data = android.net.Uri.parse("ayuvdwar://pregnancy-appointment/${appointment.id}")
      putExtra(EXTRA_APPOINTMENT_ID, appointment.id)
      putExtra(EXTRA_PATIENT_ID, appointment.patientId)
    }
    val pending = PendingIntent.getBroadcast(
      context, appointment.id.hashCode(), intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      if (manager.canScheduleExactAlarms()) {
        manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pending)
      } else {
        manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pending)
      }
    } else {
      manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pending)
    }
  }

  fun cancel(context: Context, appointmentId: String) {
    val manager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
    val intent = Intent(context, PregnancyAppointmentAlarmReceiver::class.java).apply {
      action = ACTION_APPOINTMENT_REMINDER
      data = android.net.Uri.parse("ayuvdwar://pregnancy-appointment/$appointmentId")
    }
    val pending = PendingIntent.getBroadcast(
      context, appointmentId.hashCode(), intent,
      PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE
    )
    if (pending != null) {
      manager.cancel(pending)
      pending.cancel()
    }
    // Also dismiss a reminder that may already be visible when the appointment is completed,
    // cancelled, or deleted.
    val notifications = context.getSystemService(Context.NOTIFICATION_SERVICE) as? android.app.NotificationManager
    notifications?.cancel(appointmentId, appointmentId.hashCode())
  }
}
