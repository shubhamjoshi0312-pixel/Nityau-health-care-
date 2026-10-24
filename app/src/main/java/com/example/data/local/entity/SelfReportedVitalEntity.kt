package com.example.data.local.entity

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

/**
 * Timestamped patient self-reported vital readings (BP, pulse, SpO2, blood glucose).
 * Strictly isolated per [patientId] and explicitly flagged with [isClinicianVerified] = false
 * so patient-entered measurements are never confused with clinician-verified vitals.
 */
@Entity(
  tableName = "self_reported_vitals",
  indices = [
    Index(value = ["patient_id"]),
    Index(value = ["patient_id", "id"], unique = true)
  ]
)
data class SelfReportedVitalEntity(
  @PrimaryKey
  @ColumnInfo(name = "id")
  val id: String,

  @ColumnInfo(name = "patient_id")
  val patientId: String,

  @ColumnInfo(name = "systolic_bp")
  val systolicBp: Int? = null,

  @ColumnInfo(name = "diastolic_bp")
  val diastolicBp: Int? = null,

  @ColumnInfo(name = "pulse_bpm")
  val pulseBpm: Int? = null,

  @ColumnInfo(name = "spo2_percent")
  val spo2Percent: Int? = null,

  @ColumnInfo(name = "blood_glucose_mg_dl")
  val bloodGlucoseMgDl: Int? = null,

  @ColumnInfo(name = "notes")
  val notes: String = "",

  @ColumnInfo(name = "is_clinician_verified")
  val isClinicianVerified: Boolean = false,

  @ColumnInfo(name = "recorded_at")
  val recordedAt: Long = System.currentTimeMillis(),

  @ColumnInfo(name = "created_at")
  val createdAt: Long = System.currentTimeMillis()
)
