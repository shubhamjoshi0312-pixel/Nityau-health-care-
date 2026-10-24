package com.example.data.local.dao

import androidx.room.*
import com.example.data.local.entity.CareTaskEntity
import kotlinx.coroutines.flow.Flow

@Dao
interface CareTaskDao {

  @Query("SELECT * FROM care_tasks WHERE patient_id = :patientId AND shift_schedule = :shiftSchedule ORDER BY scheduled_time ASC")
  fun getTasksForShift(patientId: String, shiftSchedule: String): Flow<List<CareTaskEntity>>

  @Query("SELECT * FROM care_tasks WHERE patient_id = :patientId AND shift_schedule = :shiftSchedule ORDER BY scheduled_time ASC")
  suspend fun getTasksForShiftOnce(patientId: String, shiftSchedule: String): List<CareTaskEntity>

  @Query("SELECT * FROM care_tasks WHERE patient_id = :patientId ORDER BY scheduled_time ASC")
  fun getTasksForPatient(patientId: String): Flow<List<CareTaskEntity>>

  @Query("SELECT * FROM care_tasks WHERE patient_id = :patientId ORDER BY scheduled_time ASC")
  suspend fun getTasksForPatientOnce(patientId: String): List<CareTaskEntity>

  @Insert(onConflict = OnConflictStrategy.REPLACE)
  suspend fun insert(task: CareTaskEntity)

  @Insert(onConflict = OnConflictStrategy.REPLACE)
  suspend fun insertAll(tasks: List<CareTaskEntity>)

  @Update
  suspend fun update(task: CareTaskEntity)

  @Query("UPDATE care_tasks SET is_completed = :isCompleted, completed_at = :completedAt, completed_by_staff_role = :completedByStaffRole WHERE patient_id = :patientId AND id = :id")
  suspend fun updateTaskCompletion(
    patientId: String,
    id: String,
    isCompleted: Boolean,
    completedAt: Long?,
    completedByStaffRole: String?
  )

  @Query("DELETE FROM care_tasks WHERE patient_id = :patientId AND id = :id")
  suspend fun delete(patientId: String, id: String)

  @Query("DELETE FROM care_tasks WHERE patient_id = :patientId")
  suspend fun deleteAllForPatient(patientId: String)

  @Query("SELECT COUNT(*) FROM care_tasks WHERE patient_id = :patientId AND shift_schedule = :shiftSchedule")
  suspend fun countForShift(patientId: String, shiftSchedule: String): Int
}
