package com.example.data.local

import android.content.Context
import com.example.notification.PregnancyAppointmentAlarmScheduler

import com.example.data.local.dao.EmergencyContactDao
import com.example.data.local.dao.MedicineReminderDao
import com.example.data.local.dao.PatientLocalProfileDao
import com.example.data.local.dao.PregnancyProfileDao
import com.example.data.local.dao.PregnancyAppointmentDao
import com.example.data.local.dao.SelfReportedVitalDao

data class GuestCleanupReport(
  val contactsRemoved: Int,
  val remindersRemoved: Int,
  val profilesRemoved: Int = 0,
  val vitalsRemoved: Int = 0,
  val pregnanciesRemoved: Int = 0,
  val appointmentsRemoved: Int = 0
)

class GuestSessionCleanupManager(
  private val contactDao: EmergencyContactDao,
  private val reminderDao: MedicineReminderDao,
  private val profileDao: PatientLocalProfileDao? = null,
  private val vitalDao: SelfReportedVitalDao? = null,
  private val pregnancyDao: PregnancyProfileDao? = null,
  private val appointmentDao: PregnancyAppointmentDao? = null,
  private val appContext: Context? = null
) {

  companion object {
    const val DEFAULT_GUEST_RETENTION_MS = 24 * 60 * 60 * 1000L
  }

  suspend fun pruneExpiredGuestData(
    retentionMs: Long = DEFAULT_GUEST_RETENTION_MS,
    activeGuestSessionId: String? = null
  ): GuestCleanupReport {
    val cutoff = System.currentTimeMillis() - retentionMs
    val contactsDeleted = contactDao.deleteExpiredGuestContacts(cutoff, activeGuestSessionId)
    val remindersDeleted = reminderDao.deleteExpiredGuestReminders(cutoff, activeGuestSessionId)
    val profilesDeleted = profileDao?.deleteExpiredGuestProfiles(cutoff, activeGuestSessionId) ?: 0
    val vitalsDeleted = vitalDao?.deleteExpiredGuestVitals(cutoff, activeGuestSessionId) ?: 0
    val pregnanciesDeleted = pregnancyDao?.deleteExpiredGuestPregnancies(cutoff, activeGuestSessionId) ?: 0
    pregnancyDao?.deleteExpiredGuestPregnancyHistory(cutoff, activeGuestSessionId)
    val expiredAppointmentIds = appointmentDao?.getExpiredGuestAppointmentIds(cutoff, activeGuestSessionId).orEmpty()
    val appointmentsDeleted = appointmentDao?.deleteExpiredGuestAppointments(cutoff, activeGuestSessionId) ?: 0
    val cleanupContext = appContext
    if (cleanupContext != null) expiredAppointmentIds.forEach { id -> runCatching { PregnancyAppointmentAlarmScheduler.cancel(cleanupContext, id) } }
    return GuestCleanupReport(
      contactsRemoved = contactsDeleted,
      remindersRemoved = remindersDeleted,
      profilesRemoved = profilesDeleted,
      vitalsRemoved = vitalsDeleted,
      pregnanciesRemoved = pregnanciesDeleted,
      appointmentsRemoved = appointmentsDeleted
    )
  }

  suspend fun purgeGuestSession(guestSessionId: String): GuestCleanupReport {
    if (!guestSessionId.startsWith("guest_session_")) {
      return GuestCleanupReport(0, 0, 0, 0, 0, 0)
    }
    val contactsDeleted = contactDao.deleteGuestContactsForSession(guestSessionId)
    val remindersDeleted = reminderDao.deleteGuestRemindersForSession(guestSessionId)
    val profilesDeleted = profileDao?.deleteGuestProfileForSession(guestSessionId) ?: 0
    val vitalsDeleted = vitalDao?.deleteGuestVitalsForSession(guestSessionId) ?: 0
    val pregnanciesDeleted = pregnancyDao?.deleteGuestPregnanciesForSession(guestSessionId) ?: 0
    pregnancyDao?.deleteGuestPregnancyHistoryForSession(guestSessionId)
    val appointmentIds = appointmentDao?.getAppointmentIdsForPatient(guestSessionId).orEmpty()
    val appointmentsDeleted = appointmentDao?.deleteGuestAppointmentsForSession(guestSessionId) ?: 0
    val cleanupContext = appContext
    if (cleanupContext != null) appointmentIds.forEach { id -> runCatching { PregnancyAppointmentAlarmScheduler.cancel(cleanupContext, id) } }
    return GuestCleanupReport(
      contactsRemoved = contactsDeleted,
      remindersRemoved = remindersDeleted,
      profilesRemoved = profilesDeleted,
      vitalsRemoved = vitalsDeleted,
      pregnanciesRemoved = pregnanciesDeleted,
      appointmentsRemoved = appointmentsDeleted
    )
  }
}
