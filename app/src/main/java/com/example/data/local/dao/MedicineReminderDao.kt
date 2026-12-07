package com.example.data.local.dao

import androidx.room.*
import com.example.data.local.entity.MedicineReminderEntity
import kotlinx.coroutines.flow.Flow

@Dao
interface MedicineReminderDao {

  @Query("SELECT * FROM medicine_reminders WHERE patient_id = :patientId ORDER BY created_at ASC")
  fun getRemindersForPatient(patientId: String): Flow<List<MedicineReminderEntity>>

  @Query("SELECT * FROM medicine_reminders WHERE patient_id = :patientId ORDER BY created_at ASC")
  suspend fun getRemindersForPatientOnce(patientId: String): List<MedicineReminderEntity>

  @Query("SELECT * FROM medicine_reminders WHERE is_enabled = 1")
  suspend fun getAllEnabledReminders(): List<MedicineReminderEntity>

  @Query("SELECT * FROM medicine_reminders WHERE patient_id = :patientId AND id = :id LIMIT 1")
  suspend fun getReminderById(patientId: String, id: String): MedicineReminderEntity?

  @Insert(onConflict = OnConflictStrategy.REPLACE)
  suspend fun insert(reminder: MedicineReminderEntity)

  @Insert(onConflict = OnConflictStrategy.REPLACE)
  suspend fun insertAll(reminders: List<MedicineReminderEntity>)

  @Update
  suspend fun update(reminder: MedicineReminderEntity)

  @Query("UPDATE medicine_reminders SET is_taken = :isTaken, last_taken_time = :lastTakenTime, snoozed_until = NULL WHERE patient_id = :patientId AND id = :id")
  suspend fun updateTakenStatus(patientId: String, id: String, isTaken: Boolean, lastTakenTime: String?)

  @Query("UPDATE medicine_reminders SET snoozed_until = :snoozedUntil, is_taken = 0 WHERE patient_id = :patientId AND id = :id")
  suspend fun updateSnooze(patientId: String, id: String, snoozedUntil: String)

  // Clear a one-time snooze after its alarm fires so the next occurrence uses the
  // patient's regular daily scheduled time rather than repeating the snooze time.
  @Query("UPDATE medicine_reminders SET snoozed_until = NULL WHERE patient_id = :patientId AND id = :id AND is_enabled = 1 AND is_taken = 0")
  suspend fun clearSnoozeForNextOccurrence(patientId: String, id: String)

  @Query("UPDATE medicine_reminders SET is_enabled = :isEnabled WHERE patient_id = :patientId AND id = :id")
  suspend fun updateEnabled(patientId: String, id: String, isEnabled: Boolean)

  @Query("DELETE FROM medicine_reminders WHERE patient_id = :patientId AND id = :id")
  suspend fun delete(patientId: String, id: String)

  @Query("SELECT id FROM medicine_reminders WHERE patient_id = :patientId")
  suspend fun getReminderIdsForPatient(patientId: String): List<String>

  @Query("DELETE FROM medicine_reminders WHERE patient_id = :patientId")
  suspend fun deleteAllForPatient(patientId: String)

  @Query("SELECT COUNT(*) FROM medicine_reminders WHERE patient_id = :patientId")
  suspend fun countForPatient(patientId: String): Int

  @Query("DELETE FROM medicine_reminders WHERE patient_id LIKE 'guest_session_%' AND created_at < :cutoffTimestamp AND (:activeGuestSessionId IS NULL OR patient_id != :activeGuestSessionId)")
  suspend fun deleteExpiredGuestReminders(cutoffTimestamp: Long, activeGuestSessionId: String?): Int

  @Query("DELETE FROM medicine_reminders WHERE patient_id LIKE 'guest_session_%' AND patient_id = :guestSessionId")
  suspend fun deleteGuestRemindersForSession(guestSessionId: String): Int
}
