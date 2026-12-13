package com.example.notification

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.example.data.local.NityaAyuDatabase
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

class BootAndRescheduleReceiver : BroadcastReceiver() {

  override fun onReceive(context: Context, intent: Intent) {
    val action = intent.action ?: return
    if (action != Intent.ACTION_BOOT_COMPLETED &&
      action != Intent.ACTION_TIME_CHANGED &&
      action != Intent.ACTION_TIMEZONE_CHANGED &&
      action != Intent.ACTION_MY_PACKAGE_REPLACED
    ) {
      return
    }

    val pendingResult = goAsync()
    CoroutineScope(Dispatchers.IO).launch {
      try {
        val db = NityaAyuDatabase.getInstance(context)
        val activeReminders = db.medicineReminderDao().getAllEnabledReminders()
        for (reminder in activeReminders) {
          MedicineAlarmScheduler.scheduleReminder(context, reminder)
        }
        val appointments = db.pregnancyAppointmentDao().getAllFuturePlannedAppointments(System.currentTimeMillis())
        for (appointment in appointments) {
          PregnancyAppointmentAlarmScheduler.schedule(context, appointment)
        }
      } catch (_: Exception) {
        // Safe no-op on exception
      } finally {
        pendingResult?.finish()
      }
    }
  }
}
