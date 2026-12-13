package com.example.notification

import java.util.Calendar
import org.junit.Assert.assertEquals
import org.junit.Test

class MedicineAlarmSchedulerTest {

  private fun fixedNow(hour: Int, minute: Int = 0): Long =
    Calendar.getInstance().apply {
      set(2026, Calendar.JANUARY, 15, hour, minute, 0)
      set(Calendar.MILLISECOND, 0)
    }.timeInMillis

  @Test
  fun confirmingDoseEarlySchedulesNextOccurrenceTomorrowNotLaterToday() {
    val trigger = MedicineAlarmScheduler.calculateNextTriggerTime(
      timeStr = "08:00 PM",
      nowMillis = fixedNow(hour = 19),
      forceNextDay = true
    )
    val result = Calendar.getInstance().apply { timeInMillis = trigger }

    assertEquals(2026, result.get(Calendar.YEAR))
    assertEquals(Calendar.JANUARY, result.get(Calendar.MONTH))
    assertEquals(16, result.get(Calendar.DAY_OF_MONTH))
    assertEquals(20, result.get(Calendar.HOUR_OF_DAY))
    assertEquals(0, result.get(Calendar.MINUTE))
  }

  @Test
  fun ordinarySchedulingStillUsesTodayWhenScheduledTimeIsInFuture() {
    val trigger = MedicineAlarmScheduler.calculateNextTriggerTime(
      timeStr = "08:00 PM",
      nowMillis = fixedNow(hour = 19)
    )
    val result = Calendar.getInstance().apply { timeInMillis = trigger }

    assertEquals(15, result.get(Calendar.DAY_OF_MONTH))
    assertEquals(20, result.get(Calendar.HOUR_OF_DAY))
  }

  @Test
  fun ordinarySchedulingMovesPastTimeToTomorrow() {
    val trigger = MedicineAlarmScheduler.calculateNextTriggerTime(
      timeStr = "06:00 PM",
      nowMillis = fixedNow(hour = 19)
    )
    val result = Calendar.getInstance().apply { timeInMillis = trigger }

    assertEquals(16, result.get(Calendar.DAY_OF_MONTH))
    assertEquals(18, result.get(Calendar.HOUR_OF_DAY))
  }
}
