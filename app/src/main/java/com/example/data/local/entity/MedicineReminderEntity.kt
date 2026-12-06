package com.example.data.local.entity

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

@Entity(
  tableName = "medicine_reminders",
  indices = [
    Index(value = ["patient_id"]),
    Index(value = ["patient_id", "id"], unique = true)
  ]
)
data class MedicineReminderEntity(
  @PrimaryKey
  @ColumnInfo(name = "id")
  val id: String,

  @ColumnInfo(name = "patient_id")
  val patientId: String,

  @ColumnInfo(name = "medicine_name")
  val medicineName: String,

  @ColumnInfo(name = "dosage_en")
  val dosageInstructionEn: String,

  @ColumnInfo(name = "dosage_hi")
  val dosageInstructionHi: String,

  @ColumnInfo(name = "scheduled_time")
  val scheduledTime: String,

  @ColumnInfo(name = "is_enabled")
  val isEnabled: Boolean = true,

  @ColumnInfo(name = "is_taken")
  val isTaken: Boolean = false,

  @ColumnInfo(name = "last_taken_time")
  val lastTakenTime: String? = null,

  @ColumnInfo(name = "snoozed_until")
  val snoozedUntil: String? = null,

  @ColumnInfo(name = "snoozed_until_epoch_millis")
  val snoozedUntilEpochMillis: Long? = null,

  @ColumnInfo(name = "is_sample_data")
  val isSampleData: Boolean = false,

  @ColumnInfo(name = "created_at")
  val createdAt: Long = System.currentTimeMillis()
)
