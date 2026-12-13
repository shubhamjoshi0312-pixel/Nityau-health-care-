package com.example.data.local.dao

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import com.example.data.local.entity.PregnancyProfileEntity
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

  @Query("UPDATE pregnancy_profiles SET actual_delivery_date = :deliveryDate, pregnancy_status = 'POSTPARTUM', updated_at = :updatedAt WHERE patient_id = :patientId AND id = :pregnancyId")
  suspend fun recordDelivery(patientId: String, pregnancyId: String, deliveryDate: String, updatedAt: Long): Int

  @Query("UPDATE pregnancy_profiles SET pregnancy_status = 'COMPLETED', updated_at = :updatedAt WHERE patient_id = :patientId AND id = :pregnancyId")
  suspend fun completePregnancy(patientId: String, pregnancyId: String, updatedAt: Long = System.currentTimeMillis()): Int

  @Query("DELETE FROM pregnancy_profiles WHERE patient_id = :patientId AND id = :pregnancyId")
  suspend fun delete(patientId: String, pregnancyId: String)

  @Query("DELETE FROM pregnancy_profiles WHERE patient_id = :patientId")
  suspend fun deleteAllForPatient(patientId: String)

  @Query("DELETE FROM pregnancy_profiles WHERE patient_id LIKE 'guest_session_%' AND updated_at < :cutoffTimestamp AND (:activeGuestSessionId IS NULL OR patient_id != :activeGuestSessionId)")
  suspend fun deleteExpiredGuestPregnancies(cutoffTimestamp: Long, activeGuestSessionId: String?): Int

  @Query("DELETE FROM pregnancy_profiles WHERE patient_id LIKE 'guest_session_%' AND patient_id = :guestSessionId")
  suspend fun deleteGuestPregnanciesForSession(guestSessionId: String): Int
}
