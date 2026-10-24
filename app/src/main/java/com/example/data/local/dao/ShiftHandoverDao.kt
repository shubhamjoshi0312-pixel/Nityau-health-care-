package com.example.data.local.dao

import androidx.room.*
import com.example.data.local.entity.ShiftHandoverEntity
import kotlinx.coroutines.flow.Flow

@Dao
interface ShiftHandoverDao {

  @Query("SELECT * FROM shift_handovers WHERE patient_id = :patientId ORDER BY created_at DESC")
  fun getHandoversForPatient(patientId: String): Flow<List<ShiftHandoverEntity>>

  @Query("SELECT * FROM shift_handovers WHERE patient_id = :patientId ORDER BY created_at DESC")
  suspend fun getHandoversForPatientOnce(patientId: String): List<ShiftHandoverEntity>

  @Query("SELECT * FROM shift_handovers WHERE patient_id = :patientId AND shift_schedule = :shiftSchedule ORDER BY created_at DESC LIMIT 1")
  suspend fun getLatestHandoverForShift(patientId: String, shiftSchedule: String): ShiftHandoverEntity?

  @Insert(onConflict = OnConflictStrategy.REPLACE)
  suspend fun insert(handover: ShiftHandoverEntity)

  @Update
  suspend fun update(handover: ShiftHandoverEntity)

  @Query("DELETE FROM shift_handovers WHERE patient_id = :patientId AND id = :id")
  suspend fun delete(patientId: String, id: String)

  @Query("DELETE FROM shift_handovers WHERE patient_id = :patientId")
  suspend fun deleteAllForPatient(patientId: String)

  @Query("SELECT COUNT(*) FROM shift_handovers WHERE patient_id = :patientId")
  suspend fun countForPatient(patientId: String): Int
}
