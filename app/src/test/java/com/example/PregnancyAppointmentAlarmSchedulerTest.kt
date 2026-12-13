package com.example

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.test.core.app.ApplicationProvider
import com.example.data.local.entity.PregnancyAppointmentEntity
import com.example.notification.PregnancyAppointmentAlarmReceiver
import com.example.notification.PregnancyAppointmentAlarmScheduler
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.assertFalse
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class PregnancyAppointmentAlarmSchedulerTest {
  private val context: Context = ApplicationProvider.getApplicationContext()

  private fun pendingIntent(appointmentId: String): PendingIntent? {
    val intent = Intent(context, PregnancyAppointmentAlarmReceiver::class.java).apply {
      action = PregnancyAppointmentAlarmScheduler.ACTION_APPOINTMENT_REMINDER
      data = android.net.Uri.parse("ayuvdwar://pregnancy-appointment/$appointmentId")
    }
    return PendingIntent.getBroadcast(
      context,
      appointmentId.hashCode(),
      intent,
      PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE
    )
  }

  private fun appointment(id: String, scheduledAt: Long, status: String = "PLANNED") =
    PregnancyAppointmentEntity(
      id = id,
      patientId = "server_patient_test",
      appointmentType = "ULTRASOUND",
      scheduledAt = scheduledAt,
      status = status,
      reminderMinutesBefore = 120
    )

  @Test
  fun schedulesFutureAppointmentReminder() {
    val id = "future-appointment"
    PregnancyAppointmentAlarmScheduler.schedule(context, appointment(id, System.currentTimeMillis() + 6 * 60 * 60_000L))
    assertNotNull("Future appointment must create a unique alarm PendingIntent", pendingIntent(id))
    PregnancyAppointmentAlarmScheduler.cancel(context, id)
    assertNull("Cancelled appointment alarm must no longer exist", pendingIntent(id))
  }

  @Test
  fun nearTermAppointmentStillGetsReminderInsteadOfBeingDropped() {
    val id = "near-term-appointment"
    PregnancyAppointmentAlarmScheduler.schedule(context, appointment(id, System.currentTimeMillis() + 30 * 60_000L))
    assertNotNull("Appointment within two hours must still schedule an immediate private reminder", pendingIntent(id))
    PregnancyAppointmentAlarmScheduler.cancel(context, id)
  }

  @Test
  fun completedOrPastAppointmentDoesNotKeepAlarm() {
    val completedId = "completed-appointment"
    PregnancyAppointmentAlarmScheduler.schedule(context, appointment(completedId, System.currentTimeMillis() + 60 * 60_000L, "COMPLETED"))
    assertNull("Completed appointment must not retain an alarm", pendingIntent(completedId))

    val pastId = "past-appointment"
    PregnancyAppointmentAlarmScheduler.schedule(context, appointment(pastId, System.currentTimeMillis() - 60_000L))
    assertNull("Past appointment must not retain an alarm", pendingIntent(pastId))
  }
  @Test
  fun cancelAlsoDismissesAlreadyVisibleAppointmentNotification() {
    val id = "visible-appointment"
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as android.app.NotificationManager
    val channelId = "appointment-test-channel"
    if (android.os.Build.VERSION.SDK_INT >= 26) {
      manager.createNotificationChannel(android.app.NotificationChannel(channelId, "Test", android.app.NotificationManager.IMPORTANCE_DEFAULT))
    }
    val notification = androidx.core.app.NotificationCompat.Builder(context, channelId)
      .setSmallIcon(com.example.R.drawable.ic_stat_ayuvdwar_reminder)
      .setContentTitle("Health Reminder")
      .setContentText("Appointment")
      .build()
    manager.notify(id, id.hashCode(), notification)
    assertTrue(manager.activeNotifications.any { it.tag == id })
    PregnancyAppointmentAlarmScheduler.cancel(context, id)
    assertFalse("Cancelling an appointment must dismiss an already visible notification", manager.activeNotifications.any { it.tag == id })
  }

}
