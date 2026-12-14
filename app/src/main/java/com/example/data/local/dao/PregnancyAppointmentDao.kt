package com.example.data.local.dao

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import com.example.data.local.entity.PregnancyAppointmentEntity
import kotlinx.coroutines.flow.Flow

@Dao
interface PregnancyAppointmentDao {
  @Query("SELECT * FROM pregnancy_appointments WHERE patient_id = :patientId ORDER BY scheduled_at ASC")
  fun getAppointmentsForPatient(patientId: String): Flow<List<PregnancyAppointmentEntity>>

  @Query("SELECT * FROM pregnancy_appointments WHERE patient_id = :patientId AND status = 'PLANNED' ORDER BY scheduled_at ASC")
  fun getPlannedAppointmentsForPatient(patientId: String): Flow<List<PregnancyAppointmentEntity>>

  @Query("SELECT id FROM pregnancy_appointments WHERE patient_id LIKE 'guest_session_%' AND updated_at < :cutoffTimestamp AND (:activeGuestSessionId IS NULL OR patient_id != :activeGuestSessionId)")
  suspend fun getExpiredGuestAppointmentIds(cutoffTimestamp: Long, activeGuestSessionId: String?): List<String>

  @Query("SELECT * FROM pregnancy_appointments WHERE status = 'PLANNED' AND scheduled_at > :nowMillis")
  suspend fun getAllFuturePlannedAppointments(nowMillis: Long): List<PregnancyAppointmentEntity>

  @Query("SELECT id FROM pregnancy_appointments WHERE patient_id = :patientId")
  suspend fun getAppointmentIdsForPatient(patientId: String): List<String>

  @Query("SELECT * FROM pregnancy_appointments WHERE patient_id = :patientId AND id = :appointmentId LIMIT 1")
  suspend fun getById(patientId: String, appointmentId: String): PregnancyAppointmentEntity?

  @Insert(onConflict = OnConflictStrategy.REPLACE)
  suspend fun upsert(appointment: PregnancyAppointmentEntity)

  @Query("UPDATE pregnancy_appointments SET status = :status, updated_at = :updatedAt WHERE patient_id = :patientId AND id = :appointmentId")
  suspend fun updateStatus(patientId: String, appointmentId: String, status: String, updatedAt: Long): Int

  @Query("DELETE FROM pregnancy_appointments WHERE patient_id = :patientId AND id = :appointmentId")
  suspend fun delete(patientId: String, appointmentId: String): Int

  @Query("DELETE FROM pregnancy_appointments WHERE patient_id = :patientId")
  suspend fun deleteAllForPatient(patientId: String)

  @Query("DELETE FROM pregnancy_appointments WHERE patient_id LIKE 'guest_session_%' AND updated_at < :cutoffTimestamp AND (:activeGuestSessionId IS NULL OR patient_id != :activeGuestSessionId)")
  suspend fun deleteExpiredGuestAppointments(cutoffTimestamp: Long, activeGuestSessionId: String?): Int

  @Query("DELETE FROM pregnancy_appointments WHERE patient_id LIKE 'guest_session_%' AND patient_id = :guestSessionId")
  suspend fun deleteGuestAppointmentsForSession(guestSessionId: String): Int
}
