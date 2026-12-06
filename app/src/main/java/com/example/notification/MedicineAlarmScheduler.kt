package com.example.notification

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import com.example.data.local.entity.MedicineReminderEntity
import java.text.SimpleDateFormat
import java.util.*

object MedicineAlarmScheduler {

  const val ACTION_MEDICINE_REMINDER = "com.example.ACTION_MEDICINE_REMINDER"
  const val EXTRA_REMINDER_ID = "extra_reminder_id"
  const val EXTRA_PATIENT_ID = "extra_patient_id"
  const val EXTRA_MEDICINE_NAME = "extra_medicine_name"
  const val EXTRA_DOSAGE = "extra_dosage"

  /**
   * Schedules a real Android alarm for the given medicine reminder.
   *
   * System Execution & Battery Optimization Constraints:
   * 1. Exact Alarms: Uses AlarmManager.setExactAndAllowWhileIdle when canScheduleExactAlarms() is true.
   *    If exact alarm access is restricted by OEM or Android 12+ settings, falls back gracefully to
   *    setAndAllowWhileIdle() without crashing or dropping the schedule.
   * 2. Doze Mode: *WhileIdle methods permit the system to wake the application even in deep idle.
   * 3. Force-Stop Restriction: Under standard Android OS architecture, if a user manually force-stops
   *    the app via Settings, all pending alarms and broadcast receivers are cancelled by the OS
   *    (FLAG_EXCLUDE_STOPPED_PACKAGES) until the user manually relaunches the application.
   * 4. WorkManager Note: WorkManager is intentionally NOT used as a replacement for time-sensitive
   *    medication alerts because WorkManager execution is deferrable and does not guarantee exact-minute delivery.
   */
  fun scheduleReminder(context: Context, reminder: MedicineReminderEntity) {
    if (!reminder.isEnabled || reminder.isTaken) {
      cancelReminder(context, reminder.id)
      return
    }

    val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
    val triggerTime = calculateTriggerTime(reminder)

    val intent = Intent(context, MedicineAlarmReceiver::class.java).apply {
      action = ACTION_MEDICINE_REMINDER
      data = android.net.Uri.parse("nityaayu://reminder/${reminder.id}")
      putExtra(EXTRA_REMINDER_ID, reminder.id)
      putExtra(EXTRA_PATIENT_ID, reminder.patientId)
      putExtra(EXTRA_MEDICINE_NAME, reminder.medicineName)
      putExtra(EXTRA_DOSAGE, reminder.dosageInstructionEn)
    }

    val pendingIntent = PendingIntent.getBroadcast(
      context,
      reminder.id.hashCode(),
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      if (alarmManager.canScheduleExactAlarms()) {
        alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerTime, pendingIntent)
      } else {
        alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerTime, pendingIntent)
      }
    } else {
      alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerTime, pendingIntent)
    }
  }

  /**
   * Cancels the scheduled alarm and pending intent for a reminder.
   */
  fun cancelReminder(context: Context, reminderId: String) {
    val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
    val intent = Intent(context, MedicineAlarmReceiver::class.java).apply {
      action = ACTION_MEDICINE_REMINDER
      data = android.net.Uri.parse("nityaayu://reminder/$reminderId")
    }
    val pendingIntent = PendingIntent.getBroadcast(
      context,
      reminderId.hashCode(),
      intent,
      PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE
    )
    if (pendingIntent != null) {
      alarmManager.cancel(pendingIntent)
      pendingIntent.cancel()
    }
  }

  /**
   * Resolves a reminder's next alarm time. A valid absolute snooze timestamp takes precedence;
   * otherwise the regular or legacy string-based schedule is used.
   */
  fun calculateTriggerTime(
    reminder: MedicineReminderEntity,
    nowMillis: Long = System.currentTimeMillis()
  ): Long {
    val absoluteSnooze = reminder.snoozedUntilEpochMillis
    if (absoluteSnooze != null) {
      // An expired absolute snooze must not fall back to its legacy clock string:
      // doing so can incorrectly schedule it again tomorrow after reboot.
      return if (absoluteSnooze > nowMillis) {
        absoluteSnooze
      } else {
        calculateNextTriggerTime(reminder.scheduledTime, nowMillis)
      }
    }
    // Legacy reminders created before schema v4 have no absolute timestamp.
    return calculateNextTriggerTime(reminder.snoozedUntil ?: reminder.scheduledTime, nowMillis)
  }

  /**
   * Computes the next epoch trigger timestamp from a human-readable scheduled time string
   * (e.g. "09:00 AM", "08:30 PM", "14:00"). If the time today has elapsed, rolls forward to tomorrow.
   */
  fun calculateNextTriggerTime(timeStr: String, nowMillis: Long = System.currentTimeMillis()): Long {
    val calendar = Calendar.getInstance().apply {
      timeInMillis = nowMillis
    }

    val parsedCalendar = Calendar.getInstance().apply {
      timeInMillis = nowMillis
    }

    var parsed = false
    val formats = listOf("hh:mm a", "h:mm a", "HH:mm", "H:mm")
    for (pattern in formats) {
      try {
        val sdf = SimpleDateFormat(pattern, Locale.US).apply { isLenient = false }
        val date = sdf.parse(timeStr.trim())
        if (date != null) {
          val tempCal = Calendar.getInstance().apply { time = date }
          parsedCalendar.set(Calendar.HOUR_OF_DAY, tempCal.get(Calendar.HOUR_OF_DAY))
          parsedCalendar.set(Calendar.MINUTE, tempCal.get(Calendar.MINUTE))
          parsedCalendar.set(Calendar.SECOND, 0)
          parsedCalendar.set(Calendar.MILLISECOND, 0)
          parsed = true
          break
        }
      } catch (_: Exception) {}
    }

    if (!parsed) {
      // Default to 1 hour from now if parsing fails
      return nowMillis + 3600000L
    }

    if (parsedCalendar.timeInMillis <= nowMillis) {
      parsedCalendar.add(Calendar.DAY_OF_YEAR, 1)
    }

    return parsedCalendar.timeInMillis
  }

  fun canScheduleExact(context: Context): Boolean {
    val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return false
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      alarmManager.canScheduleExactAlarms()
    } else {
      true
    }
  }
}
