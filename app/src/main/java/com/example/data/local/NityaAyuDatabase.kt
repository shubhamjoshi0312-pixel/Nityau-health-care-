package com.example.data.local

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase
import com.example.data.local.dao.CareTaskDao
import com.example.data.local.dao.EmergencyContactDao
import com.example.data.local.dao.MedicineReminderDao
import com.example.data.local.dao.PatientLocalProfileDao
import com.example.data.local.dao.PregnancyProfileDao
import com.example.data.local.dao.PregnancyAppointmentDao
import com.example.data.local.dao.SelfReportedVitalDao
import com.example.data.local.dao.ShiftHandoverDao
import com.example.data.local.entity.CareTaskEntity
import com.example.data.local.entity.EmergencyContactEntity
import com.example.data.local.entity.MedicineReminderEntity
import com.example.data.local.entity.PatientLocalProfileEntity
import com.example.data.local.entity.PregnancyProfileEntity
import com.example.data.local.entity.PregnancyProfileHistoryEntity
import com.example.data.local.entity.PregnancyAppointmentEntity
import com.example.data.local.entity.SelfReportedVitalEntity
import com.example.data.local.entity.ShiftHandoverEntity

/**
 * Android Room Database for NityaAyu Healthcare.
 *
 * Provides safe local persistence for:
 * 1. Emergency Contacts & Care Circle
 * 2. Medicine Reminders & Snooze Records
 * 3. Clinical Care Tasks (Shift schedules: 8 AM–2 PM, 2 PM–8 PM, 8 PM–8 AM)
 * 4. Shift Handover & OTP Verification Outcomes
 * 5. Patient-Scoped Local Profile (Blood Group, Allergies, City, Pincode — Self-Reported)
 * 6. Timestamped Patient Self-Reported Vitals (BP, Pulse, SpO2, Glucose — Never labeled Clinician-Verified)
 *
 * Database Name: "nitya_ayu_local.db"
 */
@Database(
  entities = [
    EmergencyContactEntity::class,
    MedicineReminderEntity::class,
    CareTaskEntity::class,
    ShiftHandoverEntity::class,
    PatientLocalProfileEntity::class,
    SelfReportedVitalEntity::class,
    PregnancyProfileEntity::class,
    PregnancyProfileHistoryEntity::class,
    PregnancyAppointmentEntity::class
  ],
  version = 6,
  exportSchema = false
)
abstract class NityaAyuDatabase : RoomDatabase() {

  abstract fun emergencyContactDao(): EmergencyContactDao
  abstract fun medicineReminderDao(): MedicineReminderDao
  abstract fun careTaskDao(): CareTaskDao
  abstract fun shiftHandoverDao(): ShiftHandoverDao
  abstract fun patientLocalProfileDao(): PatientLocalProfileDao
  abstract fun selfReportedVitalDao(): SelfReportedVitalDao
  abstract fun pregnancyProfileDao(): PregnancyProfileDao
  abstract fun pregnancyAppointmentDao(): PregnancyAppointmentDao

  companion object {
    const val DATABASE_NAME = "nitya_ayu_local.db"

    /**
     * Explicit, non-destructive migration from Schema v1 to v2.
     * Preserves all existing patient emergency contacts and medicine reminders without data loss.
     */
    val MIGRATION_1_2 = object : Migration(1, 2) {
      override fun migrate(db: SupportSQLiteDatabase) {
        // Create care_tasks table
        db.execSQL(
          """
          CREATE TABLE IF NOT EXISTS `care_tasks` (
            `id` TEXT NOT NULL,
            `patient_id` TEXT NOT NULL,
            `shift_schedule` TEXT NOT NULL,
            `task_desc_en` TEXT NOT NULL,
            `task_desc_hi` TEXT NOT NULL,
            `scheduled_time` TEXT NOT NULL,
            `is_completed` INTEGER NOT NULL,
            `completed_at` INTEGER,
            `completed_by_staff_role` TEXT,
            `is_server_verified` INTEGER NOT NULL,
            `created_at` INTEGER NOT NULL,
            PRIMARY KEY(`id`)
          )
          """.trimIndent()
        )
        db.execSQL("CREATE INDEX IF NOT EXISTS `index_care_tasks_patient_id` ON `care_tasks` (`patient_id`)")
        db.execSQL("CREATE INDEX IF NOT EXISTS `index_care_tasks_patient_id_shift_schedule` ON `care_tasks` (`patient_id`, `shift_schedule`)")
        db.execSQL("CREATE UNIQUE INDEX IF NOT EXISTS `index_care_tasks_patient_id_id` ON `care_tasks` (`patient_id`, `id`)")

        // Create shift_handovers table
        db.execSQL(
          """
          CREATE TABLE IF NOT EXISTS `shift_handovers` (
            `id` TEXT NOT NULL,
            `patient_id` TEXT NOT NULL,
            `shift_schedule` TEXT NOT NULL,
            `outgoing_staff_role` TEXT NOT NULL,
            `incoming_staff_role` TEXT NOT NULL,
            `start_otp_verified` INTEGER NOT NULL,
            `end_otp_verified` INTEGER NOT NULL,
            `handover_notes` TEXT NOT NULL,
            `completed_at` INTEGER,
            `is_server_verified` INTEGER NOT NULL,
            `created_at` INTEGER NOT NULL,
            PRIMARY KEY(`id`)
          )
          """.trimIndent()
        )
        db.execSQL("CREATE INDEX IF NOT EXISTS `index_shift_handovers_patient_id` ON `shift_handovers` (`patient_id`)")
        db.execSQL("CREATE INDEX IF NOT EXISTS `index_shift_handovers_patient_id_shift_schedule` ON `shift_handovers` (`patient_id`, `shift_schedule`)")
        db.execSQL("CREATE UNIQUE INDEX IF NOT EXISTS `index_shift_handovers_patient_id_id` ON `shift_handovers` (`patient_id`, `id`)")
      }
    }

    /**
     * Explicit, non-destructive migration from Schema v2 to v3.
     * Preserves all existing v1/v2 data (emergency_contacts, medicine_reminders, care_tasks, shift_handovers)
     * and adds patient-scoped `patient_profiles` and `self_reported_vitals` tables.
     */
    val MIGRATION_2_3 = object : Migration(2, 3) {
      override fun migrate(db: SupportSQLiteDatabase) {
        // Create patient_profiles table
        db.execSQL(
          """
          CREATE TABLE IF NOT EXISTS `patient_profiles` (
            `patient_id` TEXT NOT NULL,
            `blood_group` TEXT NOT NULL,
            `allergies` TEXT NOT NULL,
            `city` TEXT NOT NULL,
            `pincode` TEXT NOT NULL,
            `is_clinician_verified` INTEGER NOT NULL,
            `updated_at` INTEGER NOT NULL,
            `created_at` INTEGER NOT NULL,
            PRIMARY KEY(`patient_id`)
          )
          """.trimIndent()
        )
        db.execSQL("CREATE UNIQUE INDEX IF NOT EXISTS `index_patient_profiles_patient_id` ON `patient_profiles` (`patient_id`)")

        // Create self_reported_vitals table
        db.execSQL(
          """
          CREATE TABLE IF NOT EXISTS `self_reported_vitals` (
            `id` TEXT NOT NULL,
            `patient_id` TEXT NOT NULL,
            `systolic_bp` INTEGER,
            `diastolic_bp` INTEGER,
            `pulse_bpm` INTEGER,
            `spo2_percent` INTEGER,
            `blood_glucose_mg_dl` INTEGER,
            `notes` TEXT NOT NULL,
            `is_clinician_verified` INTEGER NOT NULL,
            `recorded_at` INTEGER NOT NULL,
            `created_at` INTEGER NOT NULL,
            PRIMARY KEY(`id`)
          )
          """.trimIndent()
        )
        db.execSQL("CREATE INDEX IF NOT EXISTS `index_self_reported_vitals_patient_id` ON `self_reported_vitals` (`patient_id`)")
        db.execSQL("CREATE UNIQUE INDEX IF NOT EXISTS `index_self_reported_vitals_patient_id_id` ON `self_reported_vitals` (`patient_id`, `id`)")
      }
    }

    /**
     * Non-destructive v3 to v4 migration adding patient-scoped pregnancy timelines.
     * Existing patient, reminder, emergency, and clinical data is preserved.
     */
    val MIGRATION_3_4 = object : Migration(3, 4) {
      override fun migrate(db: SupportSQLiteDatabase) {
        db.execSQL(
          """
          CREATE TABLE IF NOT EXISTS `pregnancy_profiles` (
            `id` TEXT NOT NULL,
            `patient_id` TEXT NOT NULL,
            `lmp_date` TEXT,
            `lmp_date_certain` INTEGER NOT NULL,
            `reported_clinician_edd` TEXT,
            `edd_confirmation_source` TEXT,
            `actual_delivery_date` TEXT,
            `pregnancy_status` TEXT NOT NULL,
            `created_at` INTEGER NOT NULL,
            `updated_at` INTEGER NOT NULL,
            PRIMARY KEY(`id`)
          )
          """.trimIndent()
        )
        db.execSQL("CREATE INDEX IF NOT EXISTS `index_pregnancy_profiles_patient_id` ON `pregnancy_profiles` (`patient_id`)")
        db.execSQL("CREATE INDEX IF NOT EXISTS `index_pregnancy_profiles_pregnancy_status` ON `pregnancy_profiles` (`pregnancy_status`)")
      }
    }

    /** Non-destructive v4 to v5 migration for patient-scoped appointments. */
    val MIGRATION_4_5 = object : Migration(4, 5) {
      override fun migrate(db: SupportSQLiteDatabase) {
        db.execSQL(
          """
          CREATE TABLE IF NOT EXISTS `pregnancy_appointments` (
            `id` TEXT NOT NULL,
            `patient_id` TEXT NOT NULL,
            `appointment_type` TEXT NOT NULL,
            `scheduled_at` INTEGER NOT NULL,
            `clinician_name` TEXT,
            `location` TEXT,
            `note` TEXT,
            `status` TEXT NOT NULL,
            `reminder_minutes_before` INTEGER NOT NULL,
            `created_at` INTEGER NOT NULL,
            `updated_at` INTEGER NOT NULL,
            PRIMARY KEY(`id`)
          )
          """.trimIndent()
        )
        db.execSQL("CREATE INDEX IF NOT EXISTS `index_pregnancy_appointments_patient_id` ON `pregnancy_appointments` (`patient_id`)")
        db.execSQL("CREATE INDEX IF NOT EXISTS `index_pregnancy_appointments_scheduled_at` ON `pregnancy_appointments` (`scheduled_at`)")
        db.execSQL("CREATE INDEX IF NOT EXISTS `index_pregnancy_appointments_status` ON `pregnancy_appointments` (`status`)")
      }
    }


    /** Non-destructive v5 to v6 migration for append-only pregnancy date audit history. */
    val MIGRATION_5_6 = object : Migration(5, 6) {
      override fun migrate(db: SupportSQLiteDatabase) {
        db.execSQL(
          """
          CREATE TABLE IF NOT EXISTS `pregnancy_profile_history` (
            `id` TEXT NOT NULL,
            `patient_id` TEXT NOT NULL,
            `pregnancy_id` TEXT NOT NULL,
            `event_type` TEXT NOT NULL,
            `previous_lmp_date` TEXT,
            `new_lmp_date` TEXT,
            `previous_lmp_certain` INTEGER,
            `new_lmp_certain` INTEGER NOT NULL,
            `previous_reported_edd` TEXT,
            `new_reported_edd` TEXT,
            `previous_edd_source` TEXT,
            `new_edd_source` TEXT,
            `change_reason` TEXT NOT NULL,
            `changed_at` INTEGER NOT NULL,
            PRIMARY KEY(`id`)
          )
          """.trimIndent()
        )
        db.execSQL("CREATE INDEX IF NOT EXISTS `index_pregnancy_profile_history_patient_id_pregnancy_id` ON `pregnancy_profile_history` (`patient_id`, `pregnancy_id`)")
        db.execSQL("CREATE INDEX IF NOT EXISTS `index_pregnancy_profile_history_changed_at` ON `pregnancy_profile_history` (`changed_at`)")
      }
    }

    @Volatile
    private var INSTANCE: NityaAyuDatabase? = null

    fun getInstance(context: Context): NityaAyuDatabase {
      return INSTANCE ?: synchronized(this) {
        val instance = Room.databaseBuilder(
          context.applicationContext,
          NityaAyuDatabase::class.java,
          DATABASE_NAME
        )
          .addMigrations(MIGRATION_1_2, MIGRATION_2_3, MIGRATION_3_4, MIGRATION_4_5, MIGRATION_5_6)
          // Strictly non-destructive migration policy:
          // We intentionally avoid fallbackToDestructiveMigration() so patient records are never wiped.
          .build()
        INSTANCE = instance
        instance
      }
    }

    /**
     * Creates an in-memory database instance for isolated JVM / Robolectric tests.
     */
    fun createInMemory(context: Context): NityaAyuDatabase {
      return Room.inMemoryDatabaseBuilder(
        context.applicationContext,
        NityaAyuDatabase::class.java
      )
        .allowMainThreadQueries()
        .build()
    }
  }
}
