package com.example.data.local.entity

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

/**
 * Patient-scoped local demographic and allergy profile.
 * Always marked with [isClinicianVerified] = false when entered locally by the patient
 * so self-reported data is never misrepresented as clinician-verified medical records.
 */
@Entity(
  tableName = "patient_profiles",
  indices = [
    Index(value = ["patient_id"], unique = true)
  ]
)
data class PatientLocalProfileEntity(
  @PrimaryKey
  @ColumnInfo(name = "patient_id")
  val patientId: String,

  @ColumnInfo(name = "blood_group")
  val bloodGroup: String = "",

  @ColumnInfo(name = "allergies")
  val allergies: String = "",

  @ColumnInfo(name = "city")
  val city: String = "",

  @ColumnInfo(name = "pincode")
  val pincode: String = "",

  @ColumnInfo(name = "is_clinician_verified")
  val isClinicianVerified: Boolean = false,

  @ColumnInfo(name = "updated_at")
  val updatedAt: Long = System.currentTimeMillis(),

  @ColumnInfo(name = "created_at")
  val createdAt: Long = System.currentTimeMillis()
)
