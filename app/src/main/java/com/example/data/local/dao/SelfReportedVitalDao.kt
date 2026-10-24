package com.example.data.local.dao

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import com.example.data.local.entity.SelfReportedVitalEntity
import kotlinx.coroutines.flow.Flow

@Dao
interface SelfReportedVitalDao {

  @Query("SELECT * FROM self_reported_vitals WHERE patient_id = :patientId ORDER BY recorded_at DESC")
  fun getVitalsForPatient(patientId: String): Flow<List<SelfReportedVitalEntity>>

  @Query("SELECT * FROM self_reported_vitals WHERE patient_id = :patientId ORDER BY recorded_at DESC")
  suspend fun getVitalsForPatientOnce(patientId: String): List<SelfReportedVitalEntity>

  @Insert(onConflict = OnConflictStrategy.REPLACE)
  suspend fun insert(vital: SelfReportedVitalEntity)

  @Query("DELETE FROM self_reported_vitals WHERE patient_id = :patientId AND id = :id")
  suspend fun delete(patientId: String, id: String)

  @Query("DELETE FROM self_reported_vitals WHERE patient_id = :patientId")
  suspend fun deleteAllForPatient(patientId: String)

  @Query("DELETE FROM self_reported_vitals WHERE patient_id LIKE 'guest_session_%' AND created_at < :cutoffTimestamp AND (:activeGuestSessionId IS NULL OR patient_id != :activeGuestSessionId)")
  suspend fun deleteExpiredGuestVitals(cutoffTimestamp: Long, activeGuestSessionId: String?): Int

  @Query("DELETE FROM self_reported_vitals WHERE patient_id LIKE 'guest_session_%' AND patient_id = :guestSessionId")
  suspend fun deleteGuestVitalsForSession(guestSessionId: String): Int
}
