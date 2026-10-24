package com.example.data.local.dao

import androidx.room.*
import com.example.data.local.entity.EmergencyContactEntity
import kotlinx.coroutines.flow.Flow

@Dao
interface EmergencyContactDao {

  @Query("SELECT * FROM emergency_contacts WHERE patient_id = :patientId ORDER BY created_at ASC")
  fun getContactsForPatient(patientId: String): Flow<List<EmergencyContactEntity>>

  @Query("SELECT * FROM emergency_contacts WHERE patient_id = :patientId ORDER BY created_at ASC")
  suspend fun getContactsForPatientOnce(patientId: String): List<EmergencyContactEntity>

  @Query("SELECT * FROM emergency_contacts WHERE patient_id = :patientId AND id = :id LIMIT 1")
  suspend fun getContactById(patientId: String, id: String): EmergencyContactEntity?

  @Insert(onConflict = OnConflictStrategy.REPLACE)
  suspend fun insert(contact: EmergencyContactEntity)

  @Insert(onConflict = OnConflictStrategy.REPLACE)
  suspend fun insertAll(contacts: List<EmergencyContactEntity>)

  @Update
  suspend fun update(contact: EmergencyContactEntity)

  @Query("DELETE FROM emergency_contacts WHERE patient_id = :patientId AND id = :id")
  suspend fun delete(patientId: String, id: String)

  @Query("DELETE FROM emergency_contacts WHERE patient_id = :patientId")
  suspend fun deleteAllForPatient(patientId: String)

  @Query("SELECT COUNT(*) FROM emergency_contacts WHERE patient_id = :patientId")
  suspend fun countForPatient(patientId: String): Int

  @Query("DELETE FROM emergency_contacts WHERE patient_id LIKE 'guest_session_%' AND created_at < :cutoffTimestamp AND (:activeGuestSessionId IS NULL OR patient_id != :activeGuestSessionId)")
  suspend fun deleteExpiredGuestContacts(cutoffTimestamp: Long, activeGuestSessionId: String?): Int

  @Query("DELETE FROM emergency_contacts WHERE patient_id LIKE 'guest_session_%' AND patient_id = :guestSessionId")
  suspend fun deleteGuestContactsForSession(guestSessionId: String): Int
}
