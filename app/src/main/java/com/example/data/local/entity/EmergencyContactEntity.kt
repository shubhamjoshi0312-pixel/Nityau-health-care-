package com.example.data.local.entity

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

@Entity(
  tableName = "emergency_contacts",
  indices = [
    Index(value = ["patient_id"]),
    Index(value = ["patient_id", "id"], unique = true)
  ]
)
data class EmergencyContactEntity(
  @PrimaryKey
  @ColumnInfo(name = "id")
  val id: String,

  @ColumnInfo(name = "patient_id")
  val patientId: String,

  @ColumnInfo(name = "name")
  val name: String,

  @ColumnInfo(name = "relation_en")
  val relationOrRoleEn: String,

  @ColumnInfo(name = "relation_hi")
  val relationOrRoleHi: String,

  @ColumnInfo(name = "phone_number")
  val phoneNumber: String,

  @ColumnInfo(name = "category")
  val category: String,

  @ColumnInfo(name = "is_user_provided")
  val isUserProvided: Boolean = true,

  @ColumnInfo(name = "created_at")
  val createdAt: Long = System.currentTimeMillis()
)
