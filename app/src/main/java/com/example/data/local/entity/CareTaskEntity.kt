package com.example.data.local.entity

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

@Entity(
  tableName = "care_tasks",
  indices = [
    Index(value = ["patient_id"]),
    Index(value = ["patient_id", "shift_schedule"]),
    Index(value = ["patient_id", "id"], unique = true)
  ]
)
data class CareTaskEntity(
  @PrimaryKey
  @ColumnInfo(name = "id")
  val id: String,

  @ColumnInfo(name = "patient_id")
  val patientId: String,

  @ColumnInfo(name = "shift_schedule")
  val shiftSchedule: String, // "MORNING_8AM_2PM", "AFTERNOON_2PM_8PM", "NIGHT_8PM_8AM"

  @ColumnInfo(name = "task_desc_en")
  val taskDescriptionEn: String,

  @ColumnInfo(name = "task_desc_hi")
  val taskDescriptionHi: String,

  @ColumnInfo(name = "scheduled_time")
  val scheduledTime: String,

  @ColumnInfo(name = "is_completed")
  val isCompleted: Boolean = false,

  @ColumnInfo(name = "completed_at")
  val completedAt: Long? = null,

  @ColumnInfo(name = "completed_by_staff_role")
  val completedByStaffRole: String? = null,

  @ColumnInfo(name = "is_server_verified")
  val isServerVerified: Boolean = false,

  @ColumnInfo(name = "created_at")
  val createdAt: Long = System.currentTimeMillis()
)
