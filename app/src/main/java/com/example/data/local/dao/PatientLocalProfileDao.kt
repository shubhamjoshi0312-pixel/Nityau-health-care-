package com.example.data.local.dao

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import com.example.data.local.entity.PatientLocalProfileEntity
import kotlinx.coroutines.flow.Flow

@Dao
interface PatientLocalProfileDao {

  @Query("SELECT * FROM patient_profiles WHERE patient_id = :patientId LIMIT 1")
  fun getProfileForPatient(patientId: String): Flow<PatientLocalProfileEntity?>

  @Query("SELECT * FROM patient_profiles WHERE patient_id = :patientId LIMIT 1")
  suspend fun getProfileForPatientOnce(patientId: String): PatientLocalProfileEntity?

  @Insert(onConflict = OnConflictStrategy.REPLACE)
  suspend fun upsert(profile: PatientLocalProfileEntity)

  @Query("DELETE FROM patient_profiles WHERE patient_id = :patientId")
  suspend fun deleteForPatient(patientId: String)

  @Query("DELETE FROM patient_profiles WHERE patient_id LIKE 'guest_session_%' AND updated_at < :cutoffTimestamp AND (:activeGuestSessionId IS NULL OR patient_id != :activeGuestSessionId)")
  suspend fun deleteExpiredGuestProfiles(cutoffTimestamp: Long, activeGuestSessionId: String?): Int

  @Query("DELETE FROM patient_profiles WHERE patient_id LIKE 'guest_session_%' AND patient_id = :guestSessionId")
  suspend fun deleteGuestProfileForSession(guestSessionId: String): Int
}
