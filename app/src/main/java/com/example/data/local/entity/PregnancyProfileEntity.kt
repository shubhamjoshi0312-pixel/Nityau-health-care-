package com.example.data.local.entity

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

/**
 * Patient-entered pregnancy timeline. Dates remain self-reported until a clinician
 * explicitly verifies them. One row represents one pregnancy; completed rows are retained.
 */
@Entity(
  tableName = "pregnancy_profiles",
  indices = [Index(value = ["patient_id"]), Index(value = ["pregnancy_status"])]
)
data class PregnancyProfileEntity(
  @PrimaryKey
  @ColumnInfo(name = "id")
  val id: String,

  @ColumnInfo(name = "patient_id")
  val patientId: String,

  /** ISO yyyy-MM-dd; first day of last menstrual period, if known. */
  @ColumnInfo(name = "lmp_date")
  val lmpDate: String? = null,

  @ColumnInfo(name = "lmp_date_certain")
  val lmpDateCertain: Boolean = false,

  /** EDD date reported by the patient as having been given by a clinician; not verified by the app. */
  @ColumnInfo(name = "reported_clinician_edd")
  val reportedClinicianEdd: String? = null,

  @ColumnInfo(name = "edd_confirmation_source")
  val eddConfirmationSource: String? = null,

  /** Actual delivery date, entered after delivery. */
  @ColumnInfo(name = "actual_delivery_date")
  val actualDeliveryDate: String? = null,

  /** ACTIVE, POSTPARTUM, or COMPLETED; not a clinical diagnosis. */
  @ColumnInfo(name = "pregnancy_status")
  val pregnancyStatus: String = "ACTIVE",

  @ColumnInfo(name = "created_at")
  val createdAt: Long = System.currentTimeMillis(),

  @ColumnInfo(name = "updated_at")
  val updatedAt: Long = System.currentTimeMillis()
)
