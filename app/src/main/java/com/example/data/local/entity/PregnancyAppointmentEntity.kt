package com.example.data.local.entity

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

/**
 * Patient-entered appointment/test record. Dates are entered by the patient or care team;
 * this entity does not generate clinical schedules or imply a diagnosis.
 */
@Entity(
  tableName = "pregnancy_appointments",
  indices = [Index(value = ["patient_id"]), Index(value = ["scheduled_at"]), Index(value = ["status"])]
)
data class PregnancyAppointmentEntity(
  @PrimaryKey
  @ColumnInfo(name = "id")
  val id: String,
  @ColumnInfo(name = "patient_id")
  val patientId: String,
  /** DOCTOR_VISIT, ULTRASOUND, LAB_TEST, FOLLOW_UP, OTHER */
  @ColumnInfo(name = "appointment_type")
  val appointmentType: String,
  @ColumnInfo(name = "scheduled_at")
  val scheduledAt: Long,
  @ColumnInfo(name = "clinician_name")
  val clinicianName: String? = null,
  @ColumnInfo(name = "location")
  val location: String? = null,
  @ColumnInfo(name = "note")
  val note: String? = null,
  /** PLANNED, COMPLETED, CANCELLED, MISSED */
  @ColumnInfo(name = "status")
  val status: String = "PLANNED",
  /** One private reminder, scheduled this many minutes before the appointment. */
  @ColumnInfo(name = "reminder_minutes_before")
  val reminderMinutesBefore: Int = 120,
  @ColumnInfo(name = "created_at")
  val createdAt: Long = System.currentTimeMillis(),
  @ColumnInfo(name = "updated_at")
  val updatedAt: Long = System.currentTimeMillis()
)
