package com.example.data.local.entity

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

/**
 * Append-only local audit snapshot for patient-entered pregnancy date changes.
 * This is not a clinician verification record and does not sync to the server.
 */
@Entity(
  tableName = "pregnancy_profile_history",
  indices = [
    Index(value = ["patient_id", "pregnancy_id"]),
    Index(value = ["changed_at"])
  ]
)
data class PregnancyProfileHistoryEntity(
  @PrimaryKey
  @ColumnInfo(name = "id")
  val id: String,
  @ColumnInfo(name = "patient_id")
  val patientId: String,
  @ColumnInfo(name = "pregnancy_id")
  val pregnancyId: String,
  @ColumnInfo(name = "event_type")
  val eventType: String,
  @ColumnInfo(name = "previous_lmp_date")
  val previousLmpDate: String?,
  @ColumnInfo(name = "new_lmp_date")
  val newLmpDate: String?,
  @ColumnInfo(name = "previous_lmp_certain")
  val previousLmpCertain: Boolean?,
  @ColumnInfo(name = "new_lmp_certain")
  val newLmpCertain: Boolean,
  @ColumnInfo(name = "previous_reported_edd")
  val previousReportedEdd: String?,
  @ColumnInfo(name = "new_reported_edd")
  val newReportedEdd: String?,
  @ColumnInfo(name = "previous_edd_source")
  val previousEddSource: String?,
  @ColumnInfo(name = "new_edd_source")
  val newEddSource: String?,
  @ColumnInfo(name = "change_reason")
  val changeReason: String,
  @ColumnInfo(name = "changed_at")
  val changedAt: Long
)
