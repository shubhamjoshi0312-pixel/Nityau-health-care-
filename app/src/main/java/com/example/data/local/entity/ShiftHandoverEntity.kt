package com.example.data.local.entity

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

@Entity(
  tableName = "shift_handovers",
  indices = [
    Index(value = ["patient_id"]),
    Index(value = ["patient_id", "shift_schedule"]),
    Index(value = ["patient_id", "id"], unique = true)
  ]
)
data class ShiftHandoverEntity(
  @PrimaryKey
  @ColumnInfo(name = "id")
  val id: String,

  @ColumnInfo(name = "patient_id")
  val patientId: String,

  @ColumnInfo(name = "shift_schedule")
  val shiftSchedule: String, // "MORNING_8AM_2PM", "AFTERNOON_2PM_8PM", "NIGHT_8PM_8AM"

  @ColumnInfo(name = "outgoing_staff_role")
  val outgoingStaffRole: String,

  @ColumnInfo(name = "incoming_staff_role")
  val incomingStaffRole: String,

  // SECURITY INVARIANT: Raw OTP values are NEVER stored. Only verified boolean state is persisted.
  @ColumnInfo(name = "start_otp_verified")
  val startOtpVerified: Boolean = false,

  @ColumnInfo(name = "end_otp_verified")
  val endOtpVerified: Boolean = false,

  @ColumnInfo(name = "handover_notes")
  val handoverNotes: String,

  @ColumnInfo(name = "completed_at")
  val completedAt: Long? = null,

  @ColumnInfo(name = "is_server_verified")
  val isServerVerified: Boolean = false,

  @ColumnInfo(name = "created_at")
  val createdAt: Long = System.currentTimeMillis()
)
