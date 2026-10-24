package com.example

import android.content.Context
import android.content.Intent
import androidx.room.Room
import androidx.sqlite.db.SupportSQLiteOpenHelper
import androidx.sqlite.db.framework.FrameworkSQLiteOpenHelperFactory
import androidx.test.core.app.ApplicationProvider
import com.example.data.local.GuestSessionCleanupManager
import com.example.data.local.NityaAyuDatabase
import com.example.data.local.entity.CareTaskEntity
import com.example.data.local.entity.EmergencyContactEntity
import com.example.data.local.entity.MedicineReminderEntity
import com.example.data.local.entity.ShiftHandoverEntity
import com.example.notification.BootAndRescheduleReceiver
import com.example.notification.MedicineAlarmScheduler
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.util.UUID

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class NityaAyuSecurityAndPersistenceTest {

  private lateinit var db: NityaAyuDatabase
  private lateinit var context: Context

  @Before
  fun setup() {
    context = ApplicationProvider.getApplicationContext()
    db = NityaAyuDatabase.createInMemory(context)
  }

  @After
  fun teardown() {
    db.close()
  }

  // ==============================================================================
  // 1. PATIENT ACCOUNT ISOLATION TESTS
  // ==============================================================================

  @Test
  fun testPatientAccountIsolation_patientANeverExposedToPatientB() = runBlocking {
    val patientA = "patient_9876543210"
    val patientB = "patient_9123456789"

    val contactDao = db.emergencyContactDao()
    val reminderDao = db.medicineReminderDao()

    // Patient A inserts an emergency contact and a medicine reminder
    contactDao.insert(
      EmergencyContactEntity(
        id = "c1",
        patientId = patientA,
        name = "A's Son",
        relationOrRoleEn = "Son",
        relationOrRoleHi = "बेटा",
        phoneNumber = "9876500001",
        category = "FAMILY"
      )
    )

    reminderDao.insert(
      MedicineReminderEntity(
        id = "m1",
        patientId = patientA,
        medicineName = "Metformin 500mg",
        dosageInstructionEn = "1 tab after meal",
        dosageInstructionHi = "1 गोली नाश्ते के बाद",
        scheduledTime = "09:00 AM"
      )
    )

    // Patient A sees their own records
    val contactsA = contactDao.getContactsForPatient(patientA).first()
    assertEquals(1, contactsA.size)
    assertEquals("A's Son", contactsA[0].name)

    val remindersA = reminderDao.getRemindersForPatient(patientA).first()
    assertEquals(1, remindersA.size)
    assertEquals("Metformin 500mg", remindersA[0].medicineName)

    // Patient B queries contacts and reminders: MUST BE EMPTY!
    val contactsB = contactDao.getContactsForPatient(patientB).first()
    assertTrue("Patient B must never see Patient A's emergency contacts", contactsB.isEmpty())

    val remindersB = reminderDao.getRemindersForPatient(patientB).first()
    assertTrue("Patient B must never see Patient A's medicine reminders", remindersB.isEmpty())
  }

  @Test
  fun testGuestSessionsAreIsolated_neverShareData() = runBlocking {
    val guestSession1 = "guest_session_1001"
    val guestSession2 = "guest_session_1002"

    val contactDao = db.emergencyContactDao()

    contactDao.insert(
      EmergencyContactEntity(
        id = "gc1",
        patientId = guestSession1,
        name = "Guest 1 Caregiver",
        relationOrRoleEn = "Caregiver",
        relationOrRoleHi = "देखभालकर्ता",
        phoneNumber = "9811100000",
        category = "LOCAL"
      )
    )

    val session1Contacts = contactDao.getContactsForPatient(guestSession1).first()
    assertEquals(1, session1Contacts.size)

    val session2Contacts = contactDao.getContactsForPatient(guestSession2).first()
    assertTrue("Guest session 2 must not see records from guest session 1", session2Contacts.isEmpty())
  }

  @Test
  fun testGuestSessionCleanup_prunesOnlyExpiredGuestData() = runBlocking {
    val registeredPatient = "patient_9998887776"
    val expiredGuest = "guest_session_expired"
    val activeGuest = "guest_session_active"

    val contactDao = db.emergencyContactDao()
    val reminderDao = db.medicineReminderDao()
    val cleanupManager = GuestSessionCleanupManager(contactDao, reminderDao)

    val now = System.currentTimeMillis()
    val twoDaysAgo = now - (48 * 60 * 60 * 1000L)

    // Insert records
    contactDao.insert(
      EmergencyContactEntity(
        id = "reg_c",
        patientId = registeredPatient,
        name = "Permanent Contact",
        relationOrRoleEn = "Family",
        relationOrRoleHi = "परिवार",
        phoneNumber = "9998887776",
        category = "FAMILY",
        createdAt = twoDaysAgo
      )
    )

    contactDao.insert(
      EmergencyContactEntity(
        id = "exp_c",
        patientId = expiredGuest,
        name = "Temporary Guest Contact",
        relationOrRoleEn = "Guest",
        relationOrRoleHi = "अतिथि",
        phoneNumber = "9111111111",
        category = "GUEST",
        createdAt = twoDaysAgo // Older than 24h retention
      )
    )

    contactDao.insert(
      EmergencyContactEntity(
        id = "act_c",
        patientId = activeGuest,
        name = "Active Guest Contact",
        relationOrRoleEn = "Guest Active",
        relationOrRoleHi = "सक्रिय अतिथि",
        phoneNumber = "9222222222",
        category = "GUEST",
        createdAt = now // Fresh
      )
    )

    // Run pruning with activeGuest exempt
    val report = cleanupManager.pruneExpiredGuestData(
      retentionMs = 24 * 60 * 60 * 1000L,
      activeGuestSessionId = activeGuest
    )

    assertEquals(1, report.contactsRemoved)

    // Registered patient contact was NOT deleted
    val regContacts = contactDao.getContactsForPatient(registeredPatient).first()
    assertEquals(1, regContacts.size)
    assertEquals("Permanent Contact", regContacts[0].name)

    // Active guest was NOT deleted
    val actContacts = contactDao.getContactsForPatient(activeGuest).first()
    assertEquals(1, actContacts.size)

    // Expired guest was deleted
    val expContacts = contactDao.getContactsForPatient(expiredGuest).first()
    assertTrue(expContacts.isEmpty())
  }

  // ==============================================================================
  // 2. MEDICINE ALARMS & SCHEDULER TESTS
  // ==============================================================================

  @Test
  fun testMedicineAlarmScheduler_calculateNextTriggerTime() {
    val fixedNow = 1700000000000L // arbitrary fixed time
    val nextTrigger = MedicineAlarmScheduler.calculateNextTriggerTime("09:00 AM", fixedNow)
    assertTrue("Next trigger time must be strictly in the future", nextTrigger > fixedNow)

    val afternoonTrigger = MedicineAlarmScheduler.calculateNextTriggerTime("02:30 PM", fixedNow)
    assertTrue("Afternoon trigger must be in the future", afternoonTrigger > fixedNow)

    val twentyFourHourTrigger = MedicineAlarmScheduler.calculateNextTriggerTime("20:00", fixedNow)
    assertTrue("24h format trigger must be in the future", twentyFourHourTrigger > fixedNow)
  }

  @Test
  fun testMedicineAlarmScheduler_uniquePendingIntentRequestCodePerReminder() {
    val reminder1 = MedicineReminderEntity(
      id = "med_001_morning",
      patientId = "p1",
      medicineName = "Amlodipine",
      dosageInstructionEn = "5mg once",
      dosageInstructionHi = "5mg",
      scheduledTime = "08:00 AM"
    )
    val reminder2 = MedicineReminderEntity(
      id = "med_002_evening",
      patientId = "p1",
      medicineName = "Metformin",
      dosageInstructionEn = "500mg after dinner",
      dosageInstructionHi = "500mg",
      scheduledTime = "08:00 PM"
    )

    // Assert that distinct reminder IDs generate distinct PendingIntent requestCodes
    assertNotEquals(reminder1.id.hashCode(), reminder2.id.hashCode())
  }

  @Test
  fun testMedicineAlarmScheduler_scheduleAndCancelReminderDoesNotThrow() {
    val reminder = MedicineReminderEntity(
      id = "med_test_schedule",
      patientId = "p_test",
      medicineName = "Paracetamol 650mg",
      dosageInstructionEn = "1 tab SOS",
      dosageInstructionHi = "1 गोली",
      scheduledTime = "10:00 AM",
      isEnabled = true,
      isTaken = false
    )

    // 1. Schedule active reminder and verify PendingIntent exists
    MedicineAlarmScheduler.scheduleReminder(context, reminder)
    val checkIntent = Intent(context, com.example.notification.MedicineAlarmReceiver::class.java).apply {
      action = MedicineAlarmScheduler.ACTION_MEDICINE_REMINDER
      data = android.net.Uri.parse("nityaayu://reminder/${reminder.id}")
    }
    val scheduledPi = android.app.PendingIntent.getBroadcast(
      context,
      reminder.id.hashCode(),
      checkIntent,
      android.app.PendingIntent.FLAG_NO_CREATE or android.app.PendingIntent.FLAG_IMMUTABLE
    )
    assertNotNull("PendingIntent must exist after scheduling active reminder", scheduledPi)

    // 2. Reschedule with snoozedUntil and verify same PendingIntent identity is updated (no orphan/duplicate)
    val snoozedReminder = reminder.copy(snoozedUntil = "10:15 AM")
    MedicineAlarmScheduler.scheduleReminder(context, snoozedReminder)
    val updatedPi = android.app.PendingIntent.getBroadcast(
      context,
      reminder.id.hashCode(),
      checkIntent,
      android.app.PendingIntent.FLAG_NO_CREATE or android.app.PendingIntent.FLAG_IMMUTABLE
    )
    assertNotNull("PendingIntent must remain active after snooze update", updatedPi)
    assertEquals("Snooze update must reuse the exact PendingIntent identity", scheduledPi, updatedPi)

    // 3. Marking reminder as taken and calling scheduleReminder must cancel the PendingIntent
    MedicineAlarmScheduler.scheduleReminder(context, reminder.copy(isTaken = true))
    val afterTakenPi = android.app.PendingIntent.getBroadcast(
      context,
      reminder.id.hashCode(),
      checkIntent,
      android.app.PendingIntent.FLAG_NO_CREATE or android.app.PendingIntent.FLAG_IMMUTABLE
    )
    assertNull("PendingIntent must be null after reminder is marked taken", afterTakenPi)

    // 4. Re-schedule after reset status, then explicitly cancelReminder
    MedicineAlarmScheduler.scheduleReminder(context, reminder.copy(isTaken = false))
    MedicineAlarmScheduler.cancelReminder(context, reminder.id)
    val afterCancelPi = android.app.PendingIntent.getBroadcast(
      context,
      reminder.id.hashCode(),
      checkIntent,
      android.app.PendingIntent.FLAG_NO_CREATE or android.app.PendingIntent.FLAG_IMMUTABLE
    )
    assertNull("PendingIntent must be null after cancelReminder()", afterCancelPi)
  }

  @Test
  fun testBootAndRescheduleReceiver_executesSafelyOnRebootAndPkgReplace() = runBlocking {
    val reminderDao = db.medicineReminderDao()
    reminderDao.insert(
      MedicineReminderEntity(
        id = "boot_med_1",
        patientId = "p_boot",
        medicineName = "Atorvastatin",
        dosageInstructionEn = "10mg bedtime",
        dosageInstructionHi = "10mg सोने से पहले",
        scheduledTime = "09:30 PM",
        isEnabled = true,
        isTaken = false
      )
    )

    val receiver = BootAndRescheduleReceiver()
    val bootIntent = Intent(Intent.ACTION_BOOT_COMPLETED)
    receiver.onReceive(context, bootIntent)

    val tzIntent = Intent(Intent.ACTION_TIMEZONE_CHANGED)
    receiver.onReceive(context, tzIntent)
  }

  // ==============================================================================
  // 3. CLINICAL CARE TASKS & SHIFT HANDOVERS TESTS
  // ==============================================================================

  @Test
  fun testClinicalCareTasksAndShiftHandover_fullCycle() = runBlocking {
    val careTaskDao = db.careTaskDao()
    val handoverDao = db.shiftHandoverDao()

    val patientId = "ward_bed_1"
    val shift = "MORNING_8AM_2PM"

    // Insert care task
    careTaskDao.insert(
      CareTaskEntity(
        id = "t1",
        patientId = patientId,
        shiftSchedule = shift,
        taskDescriptionEn = "Check blood pressure and vitals",
        taskDescriptionHi = "रक्तचाप एवं संकेत जांच",
        scheduledTime = "09:00 AM",
        isCompleted = false
      )
    )

    val tasks = careTaskDao.getTasksForShift(patientId, shift).first()
    assertEquals(1, tasks.size)
    assertFalse(tasks[0].isCompleted)

    // Mark task completed
    careTaskDao.updateTaskCompletion(
      patientId = patientId,
      id = "t1",
      isCompleted = true,
      completedAt = System.currentTimeMillis(),
      completedByStaffRole = "Staff Nurse"
    )

    val updatedTasks = careTaskDao.getTasksForShift(patientId, shift).first()
    assertTrue(updatedTasks[0].isCompleted)
    assertEquals("Staff Nurse", updatedTasks[0].completedByStaffRole)

    // Insert shift handover
    handoverDao.insert(
      ShiftHandoverEntity(
        id = "h1",
        patientId = patientId,
        shiftSchedule = shift,
        outgoingStaffRole = "Staff Nurse",
        incomingStaffRole = "Medical Officer",
        startOtpVerified = true,
        endOtpVerified = true,
        handoverNotes = "Patient vitals stable, blood pressure normal."
      )
    )

    val handovers = handoverDao.getHandoversForPatient(patientId).first()
    assertEquals(1, handovers.size)
    assertTrue(handovers[0].startOtpVerified)
    assertTrue(handovers[0].endOtpVerified)
    assertEquals("Patient vitals stable, blood pressure normal.", handovers[0].handoverNotes)
  }

  @Test
  fun testShiftSchedulePreserved_allThreeShiftsSupported() = runBlocking {
    val careTaskDao = db.careTaskDao()
    val patientId = "ward_bed_schedule"

    careTaskDao.insert(
      CareTaskEntity(
        id = "t_morning",
        patientId = patientId,
        shiftSchedule = "MORNING_8AM_2PM",
        taskDescriptionEn = "Morning rounds",
        taskDescriptionHi = "सुबह जांच",
        scheduledTime = "08:30 AM"
      )
    )
    careTaskDao.insert(
      CareTaskEntity(
        id = "t_afternoon",
        patientId = patientId,
        shiftSchedule = "AFTERNOON_2PM_8PM",
        taskDescriptionEn = "Afternoon medication",
        taskDescriptionHi = "दोपहर दवा",
        scheduledTime = "03:00 PM"
      )
    )
    careTaskDao.insert(
      CareTaskEntity(
        id = "t_night",
        patientId = patientId,
        shiftSchedule = "NIGHT_8PM_8AM",
        taskDescriptionEn = "Night vitals check",
        taskDescriptionHi = "रात संकेत जांच",
        scheduledTime = "11:00 PM"
      )
    )

    val morningTasks = careTaskDao.getTasksForShift(patientId, "MORNING_8AM_2PM").first()
    assertEquals(1, morningTasks.size)
    assertEquals("t_morning", morningTasks[0].id)

    val afternoonTasks = careTaskDao.getTasksForShift(patientId, "AFTERNOON_2PM_8PM").first()
    assertEquals(1, afternoonTasks.size)
    assertEquals("t_afternoon", afternoonTasks[0].id)

    val nightTasks = careTaskDao.getTasksForShift(patientId, "NIGHT_8PM_8AM").first()
    assertEquals(1, nightTasks.size)
    assertEquals("t_night", nightTasks[0].id)
  }

  @Test
  fun testNoRawOtpOrSecretsPersistedInEntities() {
    val handoverFields = ShiftHandoverEntity::class.java.declaredFields.map { it.name }
    assertFalse("Raw OTP string must NEVER be a persisted field in ShiftHandoverEntity", handoverFields.contains("rawOtp"))
    assertFalse("Raw OTP string must NEVER be a persisted field in ShiftHandoverEntity", handoverFields.contains("otp"))
    assertFalse("Password must NEVER be a persisted field in ShiftHandoverEntity", handoverFields.contains("password"))

    // Verify boolean flags are used instead
    assertTrue("startOtpVerified boolean must exist", handoverFields.contains("startOtpVerified"))
    assertTrue("endOtpVerified boolean must exist", handoverFields.contains("endOtpVerified"))
  }

  @Test
  fun testCareTasksAndHandoversPatientIsolation() = runBlocking {
    val careTaskDao = db.careTaskDao()
    val handoverDao = db.shiftHandoverDao()

    val patientA = "ward_patient_A"
    val patientB = "ward_patient_B"

    careTaskDao.insert(
      CareTaskEntity(
        id = "task_A",
        patientId = patientA,
        shiftSchedule = "MORNING_8AM_2PM",
        taskDescriptionEn = "Confidential wound dressing",
        taskDescriptionHi = "ड्रेसिंग",
        scheduledTime = "10:00 AM"
      )
    )

    handoverDao.insert(
      ShiftHandoverEntity(
        id = "handover_A",
        patientId = patientA,
        shiftSchedule = "MORNING_8AM_2PM",
        outgoingStaffRole = "Nurse A",
        incomingStaffRole = "Nurse B",
        startOtpVerified = true,
        endOtpVerified = true,
        handoverNotes = "Patient A specific clinical history"
      )
    )

    // Patient B queries: must be strictly empty!
    val tasksB = careTaskDao.getTasksForPatient(patientB).first()
    assertTrue("Patient B must not access Patient A's care tasks", tasksB.isEmpty())

    val handoversB = handoverDao.getHandoversForPatient(patientB).first()
    assertTrue("Patient B must not access Patient A's shift handovers", handoversB.isEmpty())
  }

  // ==============================================================================
  // 4. DATABASE REOPEN & REAL MIGRATION 1->2 TESTS
  // ==============================================================================

  @Test
  fun testPersistenceSurvivesClosingAndReopeningDatabase(): Unit = runBlocking {
    val dbFile = File(context.cacheDir, "test_reopen_${UUID.randomUUID()}.db")
    if (dbFile.exists()) dbFile.delete()

    // 1. Open database, write records, then close
    var fileDb = Room.databaseBuilder(context, NityaAyuDatabase::class.java, dbFile.absolutePath)
      .addMigrations(NityaAyuDatabase.MIGRATION_1_2, NityaAyuDatabase.MIGRATION_2_3)
      .build()

    fileDb.careTaskDao().insert(
      CareTaskEntity(
        id = "reopen_task_1",
        patientId = "patient_disk",
        shiftSchedule = "MORNING_8AM_2PM",
        taskDescriptionEn = "Persistent task",
        taskDescriptionHi = "स्थायी कार्य",
        scheduledTime = "09:00 AM"
      )
    )
    fileDb.close()

    // 2. Re-open database from the exact same file
    fileDb = Room.databaseBuilder(context, NityaAyuDatabase::class.java, dbFile.absolutePath)
      .addMigrations(NityaAyuDatabase.MIGRATION_1_2, NityaAyuDatabase.MIGRATION_2_3)
      .build()

    val persistedTasks = fileDb.careTaskDao().getTasksForPatient("patient_disk").first()
    assertEquals(1, persistedTasks.size)
    assertEquals("reopen_task_1", persistedTasks[0].id)
    assertEquals("Persistent task", persistedTasks[0].taskDescriptionEn)

    fileDb.close()
    dbFile.delete()
    Unit
  }

  @Test
  fun testMigration1To2_executesRealMigrationAndPreservesAllV1Data() {
    val dbFile = File(context.cacheDir, "migration_test_${UUID.randomUUID()}.db")
    if (dbFile.exists()) dbFile.delete()

    val factory = FrameworkSQLiteOpenHelperFactory()
    val config = SupportSQLiteOpenHelper.Configuration.builder(context)
      .name(dbFile.absolutePath)
      .callback(object : SupportSQLiteOpenHelper.Callback(1) {
        override fun onCreate(db: androidx.sqlite.db.SupportSQLiteDatabase) {
          // Schema Version 1 Tables
          db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS `emergency_contacts` (
              `id` TEXT NOT NULL,
              `patient_id` TEXT NOT NULL,
              `name` TEXT NOT NULL,
              `relation_en` TEXT NOT NULL,
              `relation_hi` TEXT NOT NULL,
              `phone_number` TEXT NOT NULL,
              `category` TEXT NOT NULL,
              `is_user_provided` INTEGER NOT NULL,
              `created_at` INTEGER NOT NULL,
              PRIMARY KEY(`id`)
            )
            """.trimIndent()
          )
          db.execSQL("CREATE INDEX IF NOT EXISTS `index_emergency_contacts_patient_id` ON `emergency_contacts` (`patient_id`)")
          db.execSQL("CREATE UNIQUE INDEX IF NOT EXISTS `index_emergency_contacts_patient_id_id` ON `emergency_contacts` (`patient_id`, `id`)")

          db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS `medicine_reminders` (
              `id` TEXT NOT NULL,
              `patient_id` TEXT NOT NULL,
              `medicine_name` TEXT NOT NULL,
              `dosage_en` TEXT NOT NULL,
              `dosage_hi` TEXT NOT NULL,
              `scheduled_time` TEXT NOT NULL,
              `is_enabled` INTEGER NOT NULL,
              `is_taken` INTEGER NOT NULL,
              `last_taken_time` TEXT,
              `snoozed_until` TEXT,
              `is_sample_data` INTEGER NOT NULL,
              `created_at` INTEGER NOT NULL,
              PRIMARY KEY(`id`)
            )
            """.trimIndent()
          )
          db.execSQL("CREATE INDEX IF NOT EXISTS `index_medicine_reminders_patient_id` ON `medicine_reminders` (`patient_id`)")
          db.execSQL("CREATE UNIQUE INDEX IF NOT EXISTS `index_medicine_reminders_patient_id_id` ON `medicine_reminders` (`patient_id`, `id`)")
        }

        override fun onUpgrade(db: androidx.sqlite.db.SupportSQLiteDatabase, oldVersion: Int, newVersion: Int) {}
      })
      .build()

    val helper = factory.create(config)
    val sqliteDb = helper.writableDatabase

    // Insert V1 test records
    sqliteDb.execSQL(
      """
      INSERT INTO `emergency_contacts` (`id`, `patient_id`, `name`, `relation_en`, `relation_hi`, `phone_number`, `category`, `is_user_provided`, `created_at`)
      VALUES ('c_v1_001', 'patient_legacy', 'Old Contact', 'Uncle', 'चाचा', '9800011111', 'FAMILY', 1, 100000)
      """.trimIndent()
    )

    sqliteDb.execSQL(
      """
      INSERT INTO `medicine_reminders` (`id`, `patient_id`, `medicine_name`, `dosage_en`, `dosage_hi`, `scheduled_time`, `is_enabled`, `is_taken`, `last_taken_time`, `snoozed_until`, `is_sample_data`, `created_at`)
      VALUES ('m_v1_001', 'patient_legacy', 'Legacy Medicine', '1 tab', '1 गोली', '08:00 AM', 1, 0, NULL, NULL, 0, 100000)
      """.trimIndent()
    )

    // Execute the actual Migration 1 -> 2
    NityaAyuDatabase.MIGRATION_1_2.migrate(sqliteDb)

    // 1. Verify new table `care_tasks` exists and is writable
    sqliteDb.execSQL(
      """
      INSERT INTO `care_tasks` (`id`, `patient_id`, `shift_schedule`, `task_desc_en`, `task_desc_hi`, `scheduled_time`, `is_completed`, `completed_at`, `completed_by_staff_role`, `is_server_verified`, `created_at`)
      VALUES ('task_migrated_1', 'patient_legacy', 'MORNING_8AM_2PM', 'Vitals check', 'संकेत जांच', '09:00 AM', 0, NULL, NULL, 0, 200000)
      """.trimIndent()
    )

    val careTaskCursor = sqliteDb.query("SELECT COUNT(*) FROM `care_tasks` WHERE `id` = 'task_migrated_1'")
    assertTrue(careTaskCursor.moveToFirst())
    assertEquals(1, careTaskCursor.getInt(0))
    careTaskCursor.close()

    // 2. Verify new table `shift_handovers` exists
    sqliteDb.execSQL(
      """
      INSERT INTO `shift_handovers` (`id`, `patient_id`, `shift_schedule`, `outgoing_staff_role`, `incoming_staff_role`, `start_otp_verified`, `end_otp_verified`, `handover_notes`, `completed_at`, `is_server_verified`, `created_at`)
      VALUES ('handover_migrated_1', 'patient_legacy', 'MORNING_8AM_2PM', 'Nurse 1', 'Nurse 2', 1, 1, 'Notes', NULL, 0, 200000)
      """.trimIndent()
    )

    val handoverCursor = sqliteDb.query("SELECT COUNT(*) FROM `shift_handovers` WHERE `id` = 'handover_migrated_1'")
    assertTrue(handoverCursor.moveToFirst())
    assertEquals(1, handoverCursor.getInt(0))
    handoverCursor.close()

    // 3. ZERO DATA LOSS: Verify pre-existing V1 records in emergency_contacts & medicine_reminders are 100% intact
    val contactCursor = sqliteDb.query("SELECT `name`, `phone_number` FROM `emergency_contacts` WHERE `id` = 'c_v1_001'")
    assertTrue("Pre-existing emergency contact must survive migration", contactCursor.moveToFirst())
    assertEquals("Old Contact", contactCursor.getString(0))
    assertEquals("9800011111", contactCursor.getString(1))
    contactCursor.close()

    val reminderCursor = sqliteDb.query("SELECT `medicine_name`, `scheduled_time` FROM `medicine_reminders` WHERE `id` = 'm_v1_001'")
    assertTrue("Pre-existing medicine reminder must survive migration", reminderCursor.moveToFirst())
    assertEquals("Legacy Medicine", reminderCursor.getString(0))
    assertEquals("08:00 AM", reminderCursor.getString(1))
    reminderCursor.close()

    helper.close()
    dbFile.delete()
  }

  // ==============================================================================
  // 5. PHASE 6F: PATIENT DATA PROTECTION, AUTH HONESTY & RELEASE SIGNING TESTS
  // ==============================================================================

  @Test
  fun testStaffAccessPolicy_blocksHardcodedWardIdAndUnauthorizedPatientAccess() {
    val staffA = "9811122233"
    val staffB = "9999988888"

    // 1. Hardcoded shared ward_patient_101 is strictly denied
    val wardDecision = com.example.security.StaffAccessPolicy.evaluateAccess(
      staffMobile = staffA,
      targetScopeId = "ward_patient_101",
      isDemoModeActive = true,
      hasServerVerifiedAuthorization = false
    )
    assertTrue("Hardcoded ward_patient_101 must be denied", wardDecision is com.example.security.StaffAccessPolicy.AccessDecision.Denied)

    // 2. Real patient record access without verified server authorization is strictly denied
    val patientDecision = com.example.security.StaffAccessPolicy.evaluateAccess(
      staffMobile = staffA,
      targetScopeId = "patient_9876543210",
      isDemoModeActive = true,
      hasServerVerifiedAuthorization = false
    )
    assertTrue("Staff must not access real patient records without server authorization", patientDecision is com.example.security.StaffAccessPolicy.AccessDecision.Denied)

    // 3. Guest session access by staff is strictly denied even if server flag were true
    val guestDecision = com.example.security.StaffAccessPolicy.evaluateAccess(
      staffMobile = staffA,
      targetScopeId = "guest_session_12345",
      isDemoModeActive = true,
      hasServerVerifiedAuthorization = true
    )
    assertTrue("Staff must never access guest sessions", guestDecision is com.example.security.StaffAccessPolicy.AccessDecision.Denied)

    // 4. Staff A cannot access Staff B's local demo sandbox
    val crossStaffSandbox = com.example.security.StaffAccessPolicy.localDemoSandboxScopeForStaff(staffB)
    val crossStaffDecision = com.example.security.StaffAccessPolicy.evaluateAccess(
      staffMobile = staffA,
      targetScopeId = crossStaffSandbox,
      isDemoModeActive = true,
      hasServerVerifiedAuthorization = false
    )
    assertTrue("Staff A must not access Staff B's sandbox", crossStaffDecision is com.example.security.StaffAccessPolicy.AccessDecision.Denied)

    // 5. Staff A can access their own local demo sandbox ONLY in debug demo mode
    val ownSandbox = com.example.security.StaffAccessPolicy.localDemoSandboxScopeForStaff(staffA)
    val debugSandboxDecision = com.example.security.StaffAccessPolicy.evaluateAccess(
      staffMobile = staffA,
      targetScopeId = ownSandbox,
      isDemoModeActive = true,
      hasServerVerifiedAuthorization = false
    )
    assertTrue("Staff A should be allowed into their isolated demo sandbox in debug mode", debugSandboxDecision is com.example.security.StaffAccessPolicy.AccessDecision.AllowedLocalDemoSandbox)

    val releaseSandboxDecision = com.example.security.StaffAccessPolicy.evaluateAccess(
      staffMobile = staffA,
      targetScopeId = ownSandbox,
      isDemoModeActive = false,
      hasServerVerifiedAuthorization = false
    )
    assertTrue("Local demo staff sandbox must be denied in release builds", releaseSandboxDecision is com.example.security.StaffAccessPolicy.AccessDecision.Denied)
  }

  @Test
  fun testProductionDisabledAuthProvider_blocksAllDemoLoginsAndFakeOtpsInRelease() {
    // Verify release provider strictly rejects demo patient and staff credentials
    assertFalse(ProductionDisabledAuthProvider.isDemoModeActive)

    assertTrue(
      "Release build must reject patient password login without production server",
      ProductionDisabledAuthProvider.authenticatePatientPassword("9876543210", "anypass") is DemoAuthResult.Failure
    )
    assertTrue(
      "Release build must reject staff demo credentials",
      ProductionDisabledAuthProvider.authenticateStaff("9811122233", "staff@123", "Staff Nurse") is DemoAuthResult.Failure
    )
    assertTrue(
      "Release build must reject OTP dispatch without SMS provider",
      ProductionDisabledAuthProvider.dispatchPatientOtp("9876543210") is DemoAuthResult.Failure
    )
    assertTrue(
      "Release build must reject fake OTP verification",
      ProductionDisabledAuthProvider.verifyPatientOtp("9876543210", "123456") is DemoAuthResult.Failure
    )

    // Verify debug provider also blocks fake OTP verification and rejects arbitrary staff passwords
    assertTrue(
      "Debug build must not fake SMS OTP dispatch",
      DemoCredentialsProvider.dispatchPatientOtp("9876543210") is DemoAuthResult.Failure
    )
    assertTrue(
      "Debug build must not fake SMS OTP verification",
      DemoCredentialsProvider.verifyPatientOtp("9876543210", "123456") is DemoAuthResult.Failure
    )
    assertTrue(
      "Debug build must reject unauthorized/arbitrary staff credentials",
      DemoCredentialsProvider.authenticateStaff("9811122233", "wrong_pass", "Staff Nurse") is DemoAuthResult.Failure
    )
  }

  @Test
  fun testReleaseSigningAudit_detectsDebugKeystoreInReleaseBuild() {
    // 1. Release build signed with Android debug certificate -> flagged as unsafe blocker
    val unsafeRelease = com.example.security.ReleaseSigningAudit.evaluateSigningState(
      isDebugBuild = false,
      certificateSubjectDn = "CN=Android Debug,O=Android,C=US"
    )
    assertTrue(unsafeRelease.isSignedWithDebugKeystore)
    assertTrue("Release build using debug keystore must be flagged as unsafe", unsafeRelease.isUnsafeReleaseSignedWithDebugKey)

    // 2. Debug build signed with Android debug certificate -> normal for debug
    val normalDebug = com.example.security.ReleaseSigningAudit.evaluateSigningState(
      isDebugBuild = true,
      certificateSubjectDn = "CN=Android Debug,O=Android,C=US"
    )
    assertTrue(normalDebug.isSignedWithDebugKeystore)
    assertFalse("Debug build using debug keystore is expected for local debugging", normalDebug.isUnsafeReleaseSignedWithDebugKey)

    // 3. Release build signed with production certificate -> safe
    val safeRelease = com.example.security.ReleaseSigningAudit.evaluateSigningState(
      isDebugBuild = false,
      certificateSubjectDn = "CN=NityaAyu Release,OU=Healthcare,O=NityaAyu,C=IN"
    )
    assertFalse(safeRelease.isSignedWithDebugKeystore)
    assertFalse(safeRelease.isUnsafeReleaseSignedWithDebugKey)
  }

  // ==============================================================================
  // 6. PHASE 7: ANDROID-TO-BACKEND INTEGRATION, ATTENDANCE COUPLING & GATEWAYS
  // ==============================================================================

  @Test
  fun testBackendClient_ephemeralTokenHeadersAndAttendanceCoupledTaskRules() {
    val unconfiguredClient = com.example.data.remote.NityaAyuBackendClient(configuredBaseUrl = "")
    assertFalse("Empty base URL must report backend as unconfigured", unconfiguredClient.isBackendConfigured)
    assertEquals(
      com.example.data.remote.BackendConnectionMode.LOCAL_OFFLINE_DEV,
      unconfiguredClient.connectionMode
    )
    assertTrue(
      unconfiguredClient.connectionStatusLabelEn.contains("Local Offline Development Mode")
    )
    assertFalse(unconfiguredClient.hasActiveSessionToken())

    val configuredClient = com.example.data.remote.NityaAyuBackendClient(
      configuredBaseUrl = "https://api.nityaayu.example.com"
    )
    assertTrue(configuredClient.isBackendConfigured)
    assertEquals(
      com.example.data.remote.BackendConnectionMode.REMOTE_CONFIGURED,
      configuredClient.connectionMode
    )

    configuredClient.setSessionAccessToken("eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.test")
    assertTrue(configuredClient.hasActiveSessionToken())

    val headers = configuredClient.buildAuthenticatedHeaders(requestId = "req-uuid-9001")
    assertEquals("Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.test", headers["Authorization"])
    assertEquals("req-uuid-9001", headers["X-Request-Id"])

    // Attendance coupling: reject mutations when shift is NONE or COMPLETED
    val beforeStartResult = configuredClient.validateCareTaskMutation(
      attendanceState = com.example.data.remote.ShiftAttendanceState.NONE,
      currentStatus = com.example.data.remote.RemoteCareTaskStatus.PENDING,
      targetStatus = com.example.data.remote.RemoteCareTaskStatus.IN_PROGRESS
    )
    assertTrue("Task mutation before Start OTP must fail", beforeStartResult.isFailure)

    val afterShiftCompletedResult = configuredClient.validateCareTaskMutation(
      attendanceState = com.example.data.remote.ShiftAttendanceState.COMPLETED,
      currentStatus = com.example.data.remote.RemoteCareTaskStatus.PENDING,
      targetStatus = com.example.data.remote.RemoteCareTaskStatus.COMPLETED
    )
    assertTrue("Task mutation after End OTP must fail", afterShiftCompletedResult.isFailure)

    // State-machine hardening: prohibit SKIPPED -> COMPLETED and SKIPPED -> IN_PROGRESS
    val skippedToCompleted = configuredClient.validateCareTaskMutation(
      attendanceState = com.example.data.remote.ShiftAttendanceState.IN_PROGRESS,
      currentStatus = com.example.data.remote.RemoteCareTaskStatus.SKIPPED,
      targetStatus = com.example.data.remote.RemoteCareTaskStatus.COMPLETED
    )
    assertTrue("SKIPPED -> COMPLETED transition must be blocked (409 Conflict)", skippedToCompleted.isFailure)

    val skippedToInProgress = configuredClient.validateCareTaskMutation(
      attendanceState = com.example.data.remote.ShiftAttendanceState.IN_PROGRESS,
      currentStatus = com.example.data.remote.RemoteCareTaskStatus.SKIPPED,
      targetStatus = com.example.data.remote.RemoteCareTaskStatus.IN_PROGRESS
    )
    assertTrue("SKIPPED -> IN_PROGRESS transition must be blocked (409 Conflict)", skippedToInProgress.isFailure)

    // Valid active-shift transition succeeds
    val validTransition = configuredClient.validateCareTaskMutation(
      attendanceState = com.example.data.remote.ShiftAttendanceState.IN_PROGRESS,
      currentStatus = com.example.data.remote.RemoteCareTaskStatus.PENDING,
      targetStatus = com.example.data.remote.RemoteCareTaskStatus.COMPLETED
    )
    assertTrue("Valid PENDING -> COMPLETED during IN_PROGRESS shift must succeed", validTransition.isSuccess)

    // Clearing token wipes ephemeral session state
    configuredClient.clearSessionAccessToken()
    assertFalse(configuredClient.hasActiveSessionToken())
  }

  @Test
  fun testGatewayBoundaries_neverAcceptFakeOtpOrFabricateAbhaId() {
    val otpGateway = com.example.data.remote.UnconfiguredOtpGatewayProvider()
    assertFalse(otpGateway.isLiveGatewayConfigured)
    assertTrue(
      "Unconfigured OTP gateway must reject OTP verification",
      otpGateway.verifyOtpChallenge("9876543210", "123456").isFailure
    )

    val abdmGateway = com.example.data.remote.UnconfiguredAbdmGatewayClient()
    assertFalse(abdmGateway.isAbdmConfigured)
    assertNull(
      "Unconfigured ABDM gateway must never return a fabricated ABHA number",
      abdmGateway.getLinkedAbhaId("patient-uuid-1111")
    )
  }

  // ==============================================================================
  // 7. PHASE 8A: MIGRATION 2->3, PROFILE & VITALS ISOLATION, TRUTHFUL VOICE ASSISTANT
  // ==============================================================================

  @Test
  fun testMigration2To3_executesRealMigrationAndPreservesAllV1AndV2Data(): Unit = runBlocking {
    val dbFile = File(context.cacheDir, "migration_2_3_test_${UUID.randomUUID()}.db")
    if (dbFile.exists()) dbFile.delete()

    val factory = FrameworkSQLiteOpenHelperFactory()
    val config = SupportSQLiteOpenHelper.Configuration.builder(context)
      .name(dbFile.absolutePath)
      .callback(object : SupportSQLiteOpenHelper.Callback(1) {
        override fun onCreate(db: androidx.sqlite.db.SupportSQLiteDatabase) {
          db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS `emergency_contacts` (
              `id` TEXT NOT NULL,
              `patient_id` TEXT NOT NULL,
              `name` TEXT NOT NULL,
              `relation_en` TEXT NOT NULL,
              `relation_hi` TEXT NOT NULL,
              `phone_number` TEXT NOT NULL,
              `category` TEXT NOT NULL,
              `is_user_provided` INTEGER NOT NULL,
              `created_at` INTEGER NOT NULL,
              PRIMARY KEY(`id`)
            )
            """.trimIndent()
          )
          db.execSQL("CREATE INDEX IF NOT EXISTS `index_emergency_contacts_patient_id` ON `emergency_contacts` (`patient_id`)")
          db.execSQL("CREATE UNIQUE INDEX IF NOT EXISTS `index_emergency_contacts_patient_id_id` ON `emergency_contacts` (`patient_id`, `id`)")

          db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS `medicine_reminders` (
              `id` TEXT NOT NULL,
              `patient_id` TEXT NOT NULL,
              `medicine_name` TEXT NOT NULL,
              `dosage_en` TEXT NOT NULL,
              `dosage_hi` TEXT NOT NULL,
              `scheduled_time` TEXT NOT NULL,
              `is_enabled` INTEGER NOT NULL,
              `is_taken` INTEGER NOT NULL,
              `last_taken_time` TEXT,
              `snoozed_until` TEXT,
              `is_sample_data` INTEGER NOT NULL,
              `created_at` INTEGER NOT NULL,
              PRIMARY KEY(`id`)
            )
            """.trimIndent()
          )
          db.execSQL("CREATE INDEX IF NOT EXISTS `index_medicine_reminders_patient_id` ON `medicine_reminders` (`patient_id`)")
          db.execSQL("CREATE UNIQUE INDEX IF NOT EXISTS `index_medicine_reminders_patient_id_id` ON `medicine_reminders` (`patient_id`, `id`)")
        }

        override fun onUpgrade(db: androidx.sqlite.db.SupportSQLiteDatabase, oldVersion: Int, newVersion: Int) {}
      })
      .build()

    val helper = factory.create(config)
    val sqliteDb = helper.writableDatabase

    // Insert V1 records
    sqliteDb.execSQL(
      """
      INSERT INTO `emergency_contacts` (`id`, `patient_id`, `name`, `relation_en`, `relation_hi`, `phone_number`, `category`, `is_user_provided`, `created_at`)
      VALUES ('c_v1_keep', 'patient_v123', 'Saved Brother', 'Brother', 'भाई', '9811122233', 'FAMILY', 1, 100000)
      """.trimIndent()
    )
    sqliteDb.execSQL(
      """
      INSERT INTO `medicine_reminders` (`id`, `patient_id`, `medicine_name`, `dosage_en`, `dosage_hi`, `scheduled_time`, `is_enabled`, `is_taken`, `last_taken_time`, `snoozed_until`, `is_sample_data`, `created_at`)
      VALUES ('m_v1_keep', 'patient_v123', 'Telmisartan 40mg', '1 tab morning', '1 गोली सुबह', '08:30 AM', 1, 0, NULL, NULL, 0, 100000)
      """.trimIndent()
    )

    // Migrate 1 -> 2 and insert V2 records
    NityaAyuDatabase.MIGRATION_1_2.migrate(sqliteDb)
    sqliteDb.execSQL(
      """
      INSERT INTO `care_tasks` (`id`, `patient_id`, `shift_schedule`, `task_desc_en`, `task_desc_hi`, `scheduled_time`, `is_completed`, `completed_at`, `completed_by_staff_role`, `is_server_verified`, `created_at`)
      VALUES ('t_v2_keep', 'local_demo_staff_9811122233', 'MORNING_8AM_2PM', 'Check pulse', 'पल्स जांच', '09:00 AM', 1, 200000, 'Staff Nurse', 0, 200000)
      """.trimIndent()
    )
    sqliteDb.execSQL(
      """
      INSERT INTO `shift_handovers` (`id`, `patient_id`, `shift_schedule`, `outgoing_staff_role`, `incoming_staff_role`, `start_otp_verified`, `end_otp_verified`, `handover_notes`, `completed_at`, `is_server_verified`, `created_at`)
      VALUES ('h_v2_keep', 'local_demo_staff_9811122233', 'MORNING_8AM_2PM', 'Nurse A', 'Nurse B', 1, 1, 'Stable shift', 200500, 0, 200000)
      """.trimIndent()
    )

    // Execute Migration 2 -> 3 and bump SQLite version to 3 so Room validates schema on open
    NityaAyuDatabase.MIGRATION_2_3.migrate(sqliteDb)
    sqliteDb.version = 3
    helper.close()

    // Open migrated DB via Room to trigger RoomOpenHelper's strict schema validation
    val migratedRoomDb = Room.databaseBuilder(context, NityaAyuDatabase::class.java, dbFile.absolutePath)
      .addMigrations(NityaAyuDatabase.MIGRATION_1_2, NityaAyuDatabase.MIGRATION_2_3)
      .allowMainThreadQueries()
      .build()

    // Verify all V1 and V2 data survived intact
    val contacts = migratedRoomDb.emergencyContactDao().getContactsForPatientOnce("patient_v123")
    assertEquals(1, contacts.size)
    assertEquals("Saved Brother", contacts[0].name)

    val reminders = migratedRoomDb.medicineReminderDao().getRemindersForPatientOnce("patient_v123")
    assertEquals(1, reminders.size)
    assertEquals("Telmisartan 40mg", reminders[0].medicineName)

    val tasks = migratedRoomDb.careTaskDao().getTasksForPatient("local_demo_staff_9811122233").first()
    assertEquals(1, tasks.size)
    assertEquals("Check pulse", tasks[0].taskDescriptionEn)

    val handovers = migratedRoomDb.shiftHandoverDao().getHandoversForPatient("local_demo_staff_9811122233").first()
    assertEquals(1, handovers.size)
    assertEquals("Stable shift", handovers[0].handoverNotes)

    // Verify V3 tables (`patient_profiles` and `self_reported_vitals`) work via Room DAOs
    migratedRoomDb.patientLocalProfileDao().upsert(
      com.example.data.local.entity.PatientLocalProfileEntity(
        patientId = "patient_v123",
        bloodGroup = "O+",
        allergies = "Penicillin",
        city = "Jaipur",
        pincode = "302001",
        isClinicianVerified = false
      )
    )
    val savedProfile = migratedRoomDb.patientLocalProfileDao().getProfileForPatientOnce("patient_v123")
    assertNotNull(savedProfile)
    assertEquals("O+", savedProfile?.bloodGroup)
    assertEquals("Penicillin", savedProfile?.allergies)
    assertEquals("Jaipur", savedProfile?.city)
    assertEquals("302001", savedProfile?.pincode)
    assertFalse("Self-reported profile must never be marked clinician-verified", savedProfile!!.isClinicianVerified)

    migratedRoomDb.selfReportedVitalDao().insert(
      com.example.data.local.entity.SelfReportedVitalEntity(
        id = "vital_v3_1",
        patientId = "patient_v123",
        systolicBp = 122,
        diastolicBp = 78,
        pulseBpm = 74,
        spo2Percent = 98,
        bloodGlucoseMgDl = 108,
        notes = "Morning reading",
        isClinicianVerified = false
      )
    )
    val savedVitals = migratedRoomDb.selfReportedVitalDao().getVitalsForPatientOnce("patient_v123")
    assertEquals(1, savedVitals.size)
    assertEquals(122, savedVitals[0].systolicBp)
    assertEquals(78, savedVitals[0].diastolicBp)
    assertEquals(74, savedVitals[0].pulseBpm)
    assertEquals(98, savedVitals[0].spo2Percent)
    assertEquals(108, savedVitals[0].bloodGlucoseMgDl)
    assertFalse("Self-reported vital must never be marked clinician-verified", savedVitals[0].isClinicianVerified)

    migratedRoomDb.close()
    dbFile.delete()
    Unit
  }

  @Test
  fun testPhase8A_patientProfileAndSelfReportedVitalsIsolationAndCleanup(): Unit = runBlocking {
    val patientA = "patient_9800000001"
    val patientB = "patient_9800000002"
    val expiredGuest = "guest_session_old_999"
    val activeGuest = "guest_session_live_888"

    val profileDao = db.patientLocalProfileDao()
    val vitalDao = db.selfReportedVitalDao()

    val now = System.currentTimeMillis()
    val twoDaysAgo = now - (48 * 60 * 60 * 1000L)

    // Patient A saves profile and self-reported vitals
    profileDao.upsert(
      com.example.data.local.entity.PatientLocalProfileEntity(
        patientId = patientA,
        bloodGroup = "B+",
        allergies = "Sulfa drugs",
        city = "Bhopal",
        pincode = "462001",
        isClinicianVerified = false,
        updatedAt = now,
        createdAt = now
      )
    )
    vitalDao.insert(
      com.example.data.local.entity.SelfReportedVitalEntity(
        id = "va_1",
        patientId = patientA,
        systolicBp = 118,
        diastolicBp = 76,
        pulseBpm = 70,
        spo2Percent = 99,
        bloodGlucoseMgDl = 95,
        notes = "Fasting",
        isClinicianVerified = false,
        recordedAt = now,
        createdAt = now
      )
    )

    // Patient B must never see Patient A's profile or self-reported vitals
    assertNull("Patient B must not see Patient A's local profile", profileDao.getProfileForPatientOnce(patientB))
    assertTrue("Patient B must not see Patient A's self-reported vitals", vitalDao.getVitalsForPatientOnce(patientB).isEmpty())

    // Expired guest and active guest save profile and vitals
    profileDao.upsert(
      com.example.data.local.entity.PatientLocalProfileEntity(
        patientId = expiredGuest,
        bloodGroup = "A-",
        allergies = "Dust",
        city = "Kota",
        pincode = "324001",
        updatedAt = twoDaysAgo,
        createdAt = twoDaysAgo
      )
    )
    vitalDao.insert(
      com.example.data.local.entity.SelfReportedVitalEntity(
        id = "v_exp_1",
        patientId = expiredGuest,
        systolicBp = 130,
        diastolicBp = 85,
        recordedAt = twoDaysAgo,
        createdAt = twoDaysAgo
      )
    )

    profileDao.upsert(
      com.example.data.local.entity.PatientLocalProfileEntity(
        patientId = activeGuest,
        bloodGroup = "AB+",
        allergies = "None",
        city = "Indore",
        pincode = "452001",
        updatedAt = now,
        createdAt = now
      )
    )
    vitalDao.insert(
      com.example.data.local.entity.SelfReportedVitalEntity(
        id = "v_act_1",
        patientId = activeGuest,
        systolicBp = 120,
        diastolicBp = 80,
        recordedAt = now,
        createdAt = now
      )
    )

    val cleanupManager = GuestSessionCleanupManager(
      contactDao = db.emergencyContactDao(),
      reminderDao = db.medicineReminderDao(),
      profileDao = profileDao,
      vitalDao = vitalDao
    )
    val report = cleanupManager.pruneExpiredGuestData(
      retentionMs = 24 * 60 * 60 * 1000L,
      activeGuestSessionId = activeGuest
    )

    assertEquals(1, report.profilesRemoved)
    assertEquals(1, report.vitalsRemoved)

    // Expired guest data removed; active guest and registered patient A preserved
    assertNull(profileDao.getProfileForPatientOnce(expiredGuest))
    assertTrue(vitalDao.getVitalsForPatientOnce(expiredGuest).isEmpty())
    assertNotNull(profileDao.getProfileForPatientOnce(activeGuest))
    assertEquals(1, vitalDao.getVitalsForPatientOnce(activeGuest).size)
    assertNotNull(profileDao.getProfileForPatientOnce(patientA))
    assertEquals(1, vitalDao.getVitalsForPatientOnce(patientA).size)
    Unit
  }

  @Test
  fun testPhase8A_voiceAssistantNeverFabricatesClinicalDataAndSupportsBilingualActions() {
    // 1. Empty patient context (no reminders, no contacts, no vitals, offline mode)
    val emptySummary = com.example.ui.components.VoiceAssistantContextSummary(
      activeRemindersCount = 0,
      nextReminderSummary = null,
      emergencyContactsCount = 0,
      selfReportedVitalsCount = 0,
      hasProfileSaved = false,
      isBackendConnected = false
    )
    val emptyPrompts = com.example.ui.components.VoiceAssistantHelper.buildPrompts(emptySummary)
    assertEquals(4, emptyPrompts.size)

    emptyPrompts.forEach { prompt ->
      assertTrue("Hindi query must be non-blank", prompt.queryHi.isNotBlank())
      assertTrue("English query must be non-blank", prompt.queryEn.isNotBlank())
      assertTrue("Hindi reply must be non-blank", prompt.replyHi.isNotBlank())
      assertTrue("English reply must be non-blank", prompt.replyEn.isNotBlank())

      val combinedText = "${prompt.queryHi} ${prompt.queryEn} ${prompt.replyHi} ${prompt.replyEn}"
      assertFalse("Must never fabricate Metformin when user has no reminders", combinedText.contains("Metformin", ignoreCase = true))
      assertFalse("Must never fabricate Sister Kavita", combinedText.contains("Kavita", ignoreCase = true))
      assertFalse("Must never fabricate सिस्टर कविता", combinedText.contains("कविता"))
      assertFalse("Must never fabricate Dr. Priya Deshmukh", combinedText.contains("Deshmukh", ignoreCase = true))
      assertFalse("Must never fabricate डॉ. प्रिया देशमुख", combinedText.contains("देशमुख"))
    }

    // Verify staff/teleconsult prompt clearly states the action cannot be completed offline
    val staffPrompt = emptyPrompts.first {
      it.actionType == com.example.ui.components.VoiceAssistantActionType.EXPLAIN_UNAVAILABLE_STAFF_TELECONSULT
    }
    assertTrue(
      "English reply must clearly state action cannot be completed offline",
      staffPrompt.replyEn.contains("Action cannot be completed") && staffPrompt.replyEn.contains("Local Offline Development Mode")
    )
    assertTrue(
      "Hindi reply must clearly state action cannot be completed offline",
      staffPrompt.replyHi.contains("यह कार्य पूरा नहीं किया जा सकता") && staffPrompt.replyHi.contains("लोकल ऑफ़लाइन")
    )

    // 2. Populated patient context reflects real user data accurately
    val activeSummary = com.example.ui.components.VoiceAssistantContextSummary(
      activeRemindersCount = 2,
      nextReminderSummary = "Paracetamol @ 01:00 PM",
      emergencyContactsCount = 3,
      selfReportedVitalsCount = 4,
      hasProfileSaved = true,
      isBackendConnected = false
    )
    val activePrompts = com.example.ui.components.VoiceAssistantHelper.buildPrompts(activeSummary)
    val medPrompt = activePrompts.first { it.actionType == com.example.ui.components.VoiceAssistantActionType.OPEN_MEDICINES }
    assertTrue(medPrompt.replyEn.contains("2 local medicine reminder(s)"))
    assertTrue(medPrompt.replyEn.contains("Paracetamol @ 01:00 PM"))
    assertTrue(medPrompt.replyHi.contains("2 स्थानीय दवा अनुस्मारक"))

    val vitalPrompt = activePrompts.first { it.actionType == com.example.ui.components.VoiceAssistantActionType.OPEN_RECORDS }
    assertTrue(vitalPrompt.replyEn.contains("4 patient self-reported vital entry(s)"))
    assertTrue(vitalPrompt.replyEn.contains("not clinician-verified"))
  }

  @Test
  fun testPhase8A_audioAlertToggleAndReminderPermissionEvaluation(): Unit = runBlocking {
    val prefsRepo = com.example.data.preferences.AppPreferencesRepository.getInstance(context)

    // Toggle audio alerts off and verify persistence
    prefsRepo.setAudioAlertsEnabled(false)
    assertFalse(prefsRepo.preferencesFlow.first().audioAlertsEnabled)

    // Toggle audio alerts back on and verify persistence
    prefsRepo.setAudioAlertsEnabled(true)
    assertTrue(prefsRepo.preferencesFlow.first().audioAlertsEnabled)

    // Verify permission evaluation helper executes safely on resume
    val (hasNotificationPerm, canScheduleExact) = com.example.ui.screens.evaluateReminderPermissions(context)
    // Both booleans are evaluated without throwing
    assertNotNull(hasNotificationPerm)
    assertNotNull(canScheduleExact)
    Unit
  }
}
