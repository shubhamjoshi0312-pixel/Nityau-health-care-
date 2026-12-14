package com.example.data.local.dao

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.Transaction
import androidx.room.OnConflictStrategy
import androidx.room.Query
import com.example.data.local.entity.PregnancyProfileEntity
import com.example.data.local.entity.PregnancyProfileHistoryEntity
import java.util.UUID
import kotlinx.coroutines.flow.Flow

@Dao
interface PregnancyProfileDao {

  @Query("SELECT * FROM pregnancy_profiles WHERE patient_id = :patientId ORDER BY created_at DESC")
  fun getPregnanciesForPatient(patientId: String): Flow<List<PregnancyProfileEntity>>

  @Query("SELECT * FROM pregnancy_profiles WHERE patient_id = :patientId AND pregnancy_status = 'ACTIVE' ORDER BY updated_at DESC LIMIT 1")
  fun getActivePregnancy(patientId: String): Flow<PregnancyProfileEntity?>

  @Query("SELECT * FROM pregnancy_profiles WHERE patient_id = :patientId AND id = :pregnancyId LIMIT 1")
  suspend fun getById(patientId: String, pregnancyId: String): PregnancyProfileEntity?

  @Insert(onConflict = OnConflictStrategy.REPLACE)
  suspend fun upsert(profile: PregnancyProfileEntity)


  @Query("SELECT * FROM pregnancy_profile_history WHERE patient_id = :patientId AND pregnancy_id = :pregnancyId ORDER BY changed_at DESC")
  fun getHistory(patientId: String, pregnancyId: String): Flow<List<PregnancyProfileHistoryEntity>>

  @Query("SELECT * FROM pregnancy_profile_history WHERE patient_id = :patientId ORDER BY changed_at DESC")
  fun getHistoryForPatient(patientId: String): Flow<List<PregnancyProfileHistoryEntity>>

  @Insert(onConflict = OnConflictStrategy.ABORT)
  suspend fun insertHistory(entry: PregnancyProfileHistoryEntity)

  /**
   * Saves the current patient-entered dates and their prior snapshot atomically.
   * History is append-only; no clinician verification is implied.
   */
  @Transaction
  suspend fun upsertWithHistory(profile: PregnancyProfileEntity, changeReason: String) {
    val previous = getById(profile.patientId, profile.id)
    val datesChanged = previous == null ||
      previous.lmpDate != profile.lmpDate ||
      previous.lmpDateCertain != profile.lmpDateCertain ||
      previous.reportedClinicianEdd != profile.reportedClinicianEdd ||
      previous.eddConfirmationSource != profile.eddConfirmationSource
    if (datesChanged) {
      insertHistory(
        PregnancyProfileHistoryEntity(
          id = UUID.randomUUID().toString(),
          patientId = profile.patientId,
          pregnancyId = profile.id,
          eventType = if (previous == null) "CREATED" else "DATES_UPDATED",
          previousLmpDate = previous?.lmpDate,
          newLmpDate = profile.lmpDate,
          previousLmpCertain = previous?.lmpDateCertain,
          newLmpCertain = profile.lmpDateCertain,
          previousReportedEdd = previous?.reportedClinicianEdd,
          newReportedEdd = profile.reportedClinicianEdd,
          previousEddSource = previous?.eddConfirmationSource,
          newEddSource = profile.eddConfirmationSource,
          changeReason = changeReason.trim().take(240).ifBlank { "Patient-entered update" },
          changedAt = profile.updatedAt
        )
      )
    }
    upsert(profile)
  }

  @Query("DELETE FROM pregnancy_profile_history WHERE patient_id = :patientId")
  suspend fun deleteAllHistoryForPatient(patientId: String): Int

  @Query("DELETE FROM pregnancy_profile_history WHERE patient_id LIKE 'guest_session_%' AND changed_at < :cutoffTimestamp AND (:activeGuestSessionId IS NULL OR patient_id != :activeGuestSessionId)")
  suspend fun deleteExpiredGuestPregnancyHistory(cutoffTimestamp: Long, activeGuestSessionId: String?): Int

  @Query("DELETE FROM pregnancy_profile_history WHERE patient_id LIKE 'guest_session_%' AND patient_id = :guestSessionId")
  suspend fun deleteGuestPregnancyHistoryForSession(guestSessionId: String): Int

  @Query("UPDATE pregnancy_profiles SET actual_delivery_date = :deliveryDate, pregnancy_status = 'POSTPARTUM', updated_at = :updatedAt WHERE patient_id = :patientId AND id = :pregnancyId")
  suspend fun recordDelivery(patientId: String, pregnancyId: String, deliveryDate: String, updatedAt: Long): Int

  @Query("UPDATE pregnancy_profiles SET pregnancy_status = 'COMPLETED', updated_at = :updatedAt WHERE patient_id = :patientId AND id = :pregnancyId")
  suspend fun completePregnancy(patientId: String, pregnancyId: String, updatedAt: Long = System.currentTimeMillis()): Int

  @Query("DELETE FROM pregnancy_profiles WHERE patient_id = :patientId AND id = :pregnancyId")
  suspend fun deleteProfileRow(patientId: String, pregnancyId: String): Int

  /** Remove one profile and its local audit snapshots atomically. */
  @Transaction
  suspend fun delete(patientId: String, pregnancyId: String) {
    deletePregnancyHistory(patientId, pregnancyId)
    deleteProfileRow(patientId, pregnancyId)
  }

  @Query("DELETE FROM pregnancy_profile_history WHERE patient_id = :patientId AND pregnancy_id = :pregnancyId")
  suspend fun deletePregnancyHistory(patientId: String, pregnancyId: String): Int

  /** Patient-wide deletion also removes the corresponding date history atomically. */
  @Transaction
  suspend fun deleteAllForPatient(patientId: String) {
    deleteAllHistoryForPatient(patientId)
    deleteAllPregnancyRowsForPatient(patientId)
  }

  @Query("DELETE FROM pregnancy_profiles WHERE patient_id = :patientId")
  suspend fun deleteAllPregnancyRowsForPatient(patientId: String): Int

  @Query("DELETE FROM pregnancy_profiles WHERE patient_id LIKE 'guest_session_%' AND updated_at < :cutoffTimestamp AND (:activeGuestSessionId IS NULL OR patient_id != :activeGuestSessionId)")
  suspend fun deleteExpiredGuestPregnancies(cutoffTimestamp: Long, activeGuestSessionId: String?): Int

  @Query("DELETE FROM pregnancy_profiles WHERE patient_id LIKE 'guest_session_%' AND patient_id = :guestSessionId")
  suspend fun deleteGuestPregnanciesForSession(guestSessionId: String): Int
}
