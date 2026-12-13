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
import com.example.data.local.entity.PregnancyProfileEntity
import com.example.data.local.entity.ShiftHandoverEntity
import com.example.notification.BootAndRescheduleReceiver
import com.example.notification.MedicineAlarmScheduler
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextReplacement
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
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
  @Test
  fun pregnancyProfilesArePatientScopedAndExpiredGuestDataIsPurged() = runBlocking {
    val patientA = "patient_pregnancy_A"
    val patientB = "patient_pregnancy_B"
    val expiredGuest = "guest_session_pregnancy_expired"
    val pregnancyDao = db.pregnancyProfileDao()
    val appointmentDao = db.pregnancyAppointmentDao()

    pregnancyDao.upsert(
      PregnancyProfileEntity(
        id = "preg_A",
        patientId = patientA,
        lmpDate = "2026-01-01",
        lmpDateCertain = true
      )
    )
    pregnancyDao.upsert(
      PregnancyProfileEntity(
        id = "preg_guest",
        patientId = expiredGuest,
        lmpDate = "2026-02-01",
        lmpDateCertain = false,
        updatedAt = System.currentTimeMillis() - (48 * 60 * 60 * 1000L)
      )
    )

    assertEquals(1, pregnancyDao.getPregnanciesForPatient(patientA).first().size)
    appointmentDao.upsert(
      com.example.data.local.entity.PregnancyAppointmentEntity(
        id = "appointment_A",
        patientId = patientA,
        appointmentType = "Doctor visit",
        scheduledAt = System.currentTimeMillis() + 86_400_000L
      )
    )
    appointmentDao.upsert(
      com.example.data.local.entity.PregnancyAppointmentEntity(
        id = "appointment_guest",
        patientId = expiredGuest,
        appointmentType = "Lab test",
        scheduledAt = System.currentTimeMillis() + 86_400_000L,
        updatedAt = System.currentTimeMillis() - (48 * 60 * 60 * 1000L)
      )
    )
    val deliveryUpdated = pregnancyDao.recordDelivery(
      patientId = patientA,
      pregnancyId = "preg_A",
      deliveryDate = "2026-10-05",
      updatedAt = System.currentTimeMillis()
    )
    assertEquals(1, deliveryUpdated)
    val postpartumRecord = pregnancyDao.getById(patientA, "preg_A")
    assertEquals("2026-10-05", postpartumRecord?.actualDeliveryDate)
    assertEquals("POSTPARTUM", postpartumRecord?.pregnancyStatus)
    assertTrue("Another patient must not see pregnancy records", pregnancyDao.getPregnanciesForPatient(patientB).first().isEmpty())

    val cleanup = GuestSessionCleanupManager(
      contactDao = db.emergencyContactDao(),
      reminderDao = db.medicineReminderDao(),
      pregnancyDao = pregnancyDao,
      appointmentDao = appointmentDao
    )
    val report = cleanup.pruneExpiredGuestData(activeGuestSessionId = null)

    assertEquals(1, report.pregnanciesRemoved)
    assertEquals(1, report.appointmentsRemoved)
    assertEquals(1, appointmentDao.getAppointmentsForPatient(patientA).first().size)
    assertTrue("Expired guest appointment must be removed", appointmentDao.getAppointmentsForPatient(expiredGuest).first().isEmpty())
    assertTrue("Registered patient pregnancy history must remain intact", pregnancyDao.getPregnanciesForPatient(patientA).first().isNotEmpty())
    assertTrue("Expired guest pregnancy data must be removed", pregnancyDao.getPregnanciesForPatient(expiredGuest).first().isEmpty())
  }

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
      .addMigrations(NityaAyuDatabase.MIGRATION_1_2, NityaAyuDatabase.MIGRATION_2_3, NityaAyuDatabase.MIGRATION_3_4, NityaAyuDatabase.MIGRATION_4_5, NityaAyuDatabase.MIGRATION_5_6)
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
      .addMigrations(NityaAyuDatabase.MIGRATION_1_2, NityaAyuDatabase.MIGRATION_2_3, NityaAyuDatabase.MIGRATION_3_4, NityaAyuDatabase.MIGRATION_4_5, NityaAyuDatabase.MIGRATION_5_6)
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

    // Add an existing pregnancy row before the v6 audit-history migration.
    NityaAyuDatabase.MIGRATION_2_3.migrate(sqliteDb)
    NityaAyuDatabase.MIGRATION_3_4.migrate(sqliteDb)
    NityaAyuDatabase.MIGRATION_4_5.migrate(sqliteDb)
    sqliteDb.execSQL(
      """
      INSERT INTO `pregnancy_profiles` (`id`, `patient_id`, `lmp_date`, `lmp_date_certain`, `reported_clinician_edd`, `edd_confirmation_source`, `actual_delivery_date`, `pregnancy_status`, `created_at`, `updated_at`)
      VALUES ('pregnancy_v5_keep', 'patient_v123', '2026-01-01', 1, '2026-10-08', 'Patient reported clinician advice', NULL, 'ACTIVE', 100000, 100000)
      """.trimIndent()
    )
    NityaAyuDatabase.MIGRATION_5_6.migrate(sqliteDb)
    sqliteDb.version = 6
    helper.close()

    // Open migrated DB via Room to trigger RoomOpenHelper's strict schema validation
    val migratedRoomDb = Room.databaseBuilder(context, NityaAyuDatabase::class.java, dbFile.absolutePath)
      .addMigrations(NityaAyuDatabase.MIGRATION_1_2, NityaAyuDatabase.MIGRATION_2_3, NityaAyuDatabase.MIGRATION_3_4, NityaAyuDatabase.MIGRATION_4_5, NityaAyuDatabase.MIGRATION_5_6)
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

    val preservedPregnancy = migratedRoomDb.pregnancyProfileDao().getById("patient_v123", "pregnancy_v5_keep")
    assertNotNull("V5 pregnancy data must survive the non-destructive v5->v6 migration", preservedPregnancy)
    assertEquals("2026-01-01", preservedPregnancy?.lmpDate)
    assertTrue("New audit history table must be readable after migration", migratedRoomDb.pregnancyProfileDao().getHistory("patient_v123", "pregnancy_v5_keep").first().isEmpty())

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

    migratedRoomDb.pregnancyProfileDao().upsert(
      PregnancyProfileEntity(
        id = "pregnancy_v4_1",
        patientId = "patient_v123",
        lmpDate = "2026-01-01",
        lmpDateCertain = true,
        reportedClinicianEdd = "2026-10-01",
        eddConfirmationSource = "Patient reported: clinician advised",
        pregnancyStatus = "ACTIVE"
      )
    )
    val savedPregnancy = migratedRoomDb.pregnancyProfileDao().getById("patient_v123", "pregnancy_v4_1")
    assertNotNull("V4 pregnancy timeline must be available after migration", savedPregnancy)
    assertEquals("2026-01-01", savedPregnancy?.lmpDate)
    assertEquals("2026-10-01", savedPregnancy?.reportedClinicianEdd)
    assertEquals("Patient reported: clinician advised", savedPregnancy?.eddConfirmationSource)
    migratedRoomDb.pregnancyAppointmentDao().upsert(
      com.example.data.local.entity.PregnancyAppointmentEntity(
        id = "appt_migration_1",
        patientId = "patient_v123",
        appointmentType = "Doctor visit",
        scheduledAt = System.currentTimeMillis() + 86_400_000L
      )
    )
    assertEquals(1, migratedRoomDb.pregnancyAppointmentDao().getAppointmentsForPatient("patient_v123").first().size)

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

  // ==============================================================================
  // 7. CHECKPOINT 4 SECURITY REMEDIATION TESTS (FIND-CP4-001 & FIND-CP4-002)
  // ==============================================================================

  @get:org.junit.Rule
  val composeTestRule = androidx.compose.ui.test.junit4.createComposeRule()

  @Test
  fun testFindCp4001_authScreenRealBackendLoginAndSignup_neverInvokesDemoCallbackInDebugOrRelease() {
    val server = com.sun.net.httpserver.HttpServer.create(java.net.InetSocketAddress("127.0.0.1", 0), 0)
    server.createContext("/api/v1/auth/login") { exchange ->
      val bodyBytes = JSONObject()
        .put("success", true)
        .put(
          "data",
          JSONObject()
            .put(
              "user",
              JSONObject()
                .put("id", "usr-ui-cp4-login")
                .put("mobile", "9876543210")
                .put("role", "PATIENT")
                .put("fullName", "Ramesh Kumar")
                .put("isActive", true)
            )
            .put("accessToken", "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.uilogin.sig")
            .put("expiresIn", "12h")
        )
        .toString()
        .toByteArray(Charsets.UTF_8)
      exchange.responseHeaders.set("Content-Type", "application/json")
      exchange.sendResponseHeaders(200, bodyBytes.size.toLong())
      exchange.responseBody.use { it.write(bodyBytes) }
    }
    server.createContext("/api/v1/auth/register") { exchange ->
      val bodyBytes = JSONObject()
        .put("success", true)
        .put(
          "data",
          JSONObject()
            .put(
              "user",
              JSONObject()
                .put("id", "usr-ui-cp4-signup")
                .put("mobile", "9876501234")
                .put("role", "PATIENT")
                .put("fullName", "Sunita Devi")
                .put("isActive", true)
            )
            .put("accessToken", "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.uisignup.sig")
            .put("expiresIn", "12h")
        )
        .toString()
        .toByteArray(Charsets.UTF_8)
      exchange.responseHeaders.set("Content-Type", "application/json")
      exchange.sendResponseHeaders(201, bodyBytes.size.toLong())
      exchange.responseBody.use { it.write(bodyBytes) }
    }
    server.createContext("/api/v1/patient/profile") { exchange ->
      val bodyBytes = JSONObject()
        .put("success", true)
        .put(
          "data",
          JSONObject()
            .put("id", "prof-ui-1")
            .put("patientId", "NA-PAT-UI-01")
            .put("userId", "usr-ui-cp4-login")
            .put("mobile", "9876543210")
            .put("fullName", "Ramesh Kumar")
            .put("bloodGroup", "O_POS")
            .put("bloodGroupDisplay", "O+")
            .put("importantMedicalInfo", JSONObject().put("classification", "PATIENT_REPORTED"))
        )
        .toString()
        .toByteArray(Charsets.UTF_8)
      exchange.responseHeaders.set("Content-Type", "application/json")
      exchange.sendResponseHeaders(200, bodyBytes.size.toLong())
      exchange.responseBody.use { it.write(bodyBytes) }
    }
    server.start()

    try {
      val baseUrl = "http://127.0.0.1:${server.address.port}"
      val client = com.example.data.remote.NityaAyuBackendClient(configuredBaseUrl = baseUrl)
      val backingMap = java.util.concurrent.ConcurrentHashMap<String, String>()
      val backingStore = object : com.example.data.remote.SessionKeyValueBackingStore {
        override fun readRaw(key: String): String? = backingMap[key]
        override fun writeRaw(key: String, value: String) { backingMap[key] = value }
        override fun removeRaw(key: String) { backingMap.remove(key) }
      }
      val jvmCipher = object : com.example.data.remote.SessionCipherEngine {
        private val rng = java.security.SecureRandom()
        private var secretKey = javax.crypto.KeyGenerator.getInstance("AES").apply { init(256, rng) }.generateKey()
        override fun encrypt(
          plaintext: ByteArray,
          aad: ByteArray
        ): com.example.data.remote.CiphertextEnvelope {
          val iv = ByteArray(12).also { rng.nextBytes(it) }
          val cipher = javax.crypto.Cipher.getInstance("AES/GCM/NoPadding")
          cipher.init(javax.crypto.Cipher.ENCRYPT_MODE, secretKey, javax.crypto.spec.GCMParameterSpec(128, iv))
          cipher.updateAAD(aad)
          return com.example.data.remote.CiphertextEnvelope(iv = iv, ciphertextWithTag = cipher.doFinal(plaintext))
        }
        override fun decrypt(
          envelope: com.example.data.remote.CiphertextEnvelope,
          aad: ByteArray
        ): ByteArray {
          val cipher = javax.crypto.Cipher.getInstance("AES/GCM/NoPadding")
          cipher.init(javax.crypto.Cipher.DECRYPT_MODE, secretKey, javax.crypto.spec.GCMParameterSpec(128, envelope.iv))
          cipher.updateAAD(aad)
          return cipher.doFinal(envelope.ciphertextWithTag)
        }
        override fun resetKeyOnCorruption() {
          secretKey = javax.crypto.KeyGenerator.getInstance("AES").apply { init(256, rng) }.generateKey()
        }
      }
      val tokenStore = com.example.data.remote.SecureSessionTokenStore(
        backingStore = backingStore,
        cipherEngine = jvmCipher
      )
      val authRepo = com.example.data.remote.BackendAuthRepository(backendClient = client, tokenStore = tokenStore)
      val patientRepo = com.example.data.remote.BackendPatientRepository(
        backendClient = client,
        authRepository = authRepo,
        defaultDatabase = db
      )
      val homeCareRepo = com.example.data.remote.BackendHomeCareRepository(
        backendClient = client,
        authRepository = authRepo
      )

      // Test in Debug Mode (isDebugBuild = true) where onEnterDebugDemoSandbox WOULD overwrite SERVER_AUTHENTICATED if onPatientLoginSuccess were called!
      val debugCoordinator = SessionLifecycleCoordinator(
        backendClient = client,
        authRepository = authRepo,
        patientRepository = patientRepo,
        homeCareRepository = homeCareRepo,
        profileDao = db.patientLocalProfileDao(),
        database = db,
        isDebugBuild = true
      )

      val loginDemoCallbackCount = java.util.concurrent.atomic.AtomicInteger(0)
      val verifiedCallbackCount = java.util.concurrent.atomic.AtomicInteger(0)
      var currentModeIsRelease by androidx.compose.runtime.mutableStateOf(false)

      composeTestRule.setContent {
        com.example.ui.theme.NityaAyuTheme {
          com.example.ui.screens.AuthScreen(
            isHindi = false,
            onLanguageToggle = {},
            onPatientLoginSuccess = { demoMobile ->
              loginDemoCallbackCount.incrementAndGet()
              kotlinx.coroutines.runBlocking {
                debugCoordinator.onEnterDebugDemoSandbox(demoMobile)
              }
            },
            onPatientBackendSessionVerified = { verifiedSession ->
              verifiedCallbackCount.incrementAndGet()
              kotlinx.coroutines.runBlocking {
                if (!currentModeIsRelease) {
                  debugCoordinator.onVerifiedPatientSessionHandoff(verifiedSession)
                }
              }
            },
            onStaffLoginSuccess = { _, _ -> },
            onExploreGuest = {},
            backendClient = client,
            authRepository = authRepo
          )
        }
      }

      // 1. Real Backend Login in Debug mode via Compose UI click on auth_submit_button
      composeTestRule.onNode(androidx.compose.ui.test.hasTestTag("auth_mobile_input"))
        .performScrollTo()
        .performTextReplacement("9876543210")
      composeTestRule.onNode(androidx.compose.ui.test.hasTestTag("auth_password_input"))
        .performScrollTo()
        .performTextReplacement("ValidPass123")
      composeTestRule.onNode(androidx.compose.ui.test.hasTestTag("auth_submit_button"))
        .performScrollTo()
        .performClick()

      composeTestRule.waitUntil(timeoutMillis = 5_000) {
        composeTestRule.onAllNodes(androidx.compose.ui.test.hasTestTag("post_login_legal_consent_gate_dialog"))
          .fetchSemanticsNodes().isNotEmpty() || verifiedCallbackCount.get() >= 1
      }
      if (
        composeTestRule.onAllNodes(androidx.compose.ui.test.hasTestTag("post_login_legal_consent_gate_dialog"))
          .fetchSemanticsNodes().isNotEmpty()
      ) {
        composeTestRule.onNode(androidx.compose.ui.test.hasTestTag("post_login_terms_checkbox")).performClick()
        composeTestRule.onNode(androidx.compose.ui.test.hasTestTag("post_login_privacy_checkbox")).performClick()
        composeTestRule.onNode(androidx.compose.ui.test.hasTestTag("post_login_legal_accept_continue_btn")).performClick()
      }

      composeTestRule.waitUntil(timeoutMillis = 5_000) {
        verifiedCallbackCount.get() >= 1
      }
      composeTestRule.waitForIdle()

      assertEquals("onPatientBackendSessionVerified must be called exactly once on Real Login", 1, verifiedCallbackCount.get())
      assertEquals("onPatientLoginSuccess (demo callback) must NEVER be called on Real Backend Login", 0, loginDemoCallbackCount.get())
      assertEquals(
        "Session state in Debug build must remain SERVER_AUTHENTICATED and never be overwritten by LOCAL_DEBUG_DEMO",
        com.example.data.remote.AppSessionState.SERVER_AUTHENTICATED,
        debugCoordinator.appSessionState.value
      )
      assertEquals("server_patient_usr-ui-cp4-login", debugCoordinator.scopedPatientId.value)
      assertTrue("RAM Bearer token must remain active after Real Login in Debug mode", client.hasActiveSessionToken())

      // 2. Real Backend Signup via Compose UI click on auth_submit_button (requires both registration checkboxes)
      composeTestRule.onNode(androidx.compose.ui.test.hasTestTag("auth_register_mode_toggle"))
        .performScrollTo()
        .performClick()
      composeTestRule.waitForIdle()

      composeTestRule.onNode(androidx.compose.ui.test.hasTestTag("auth_name_input"))
        .performScrollTo()
        .performTextReplacement("Sunita Devi")
      composeTestRule.onNode(androidx.compose.ui.test.hasTestTag("auth_mobile_input"))
        .performScrollTo()
        .performTextReplacement("9876501234")
      composeTestRule.onNode(androidx.compose.ui.test.hasTestTag("auth_password_input"))
        .performScrollTo()
        .performTextReplacement("ValidPass123")
      composeTestRule.onNode(androidx.compose.ui.test.hasTestTag("auth_register_terms_checkbox"))
        .performScrollTo()
        .performClick()
      composeTestRule.onNode(androidx.compose.ui.test.hasTestTag("auth_register_privacy_checkbox"))
        .performScrollTo()
        .performClick()
      composeTestRule.onNode(androidx.compose.ui.test.hasTestTag("auth_submit_button"))
        .performScrollTo()
        .performClick()

      composeTestRule.waitUntil(timeoutMillis = 5_000) {
        verifiedCallbackCount.get() >= 2
      }
      composeTestRule.waitForIdle()

      assertEquals("onPatientBackendSessionVerified must be called on Real Signup", 2, verifiedCallbackCount.get())
      assertEquals("onPatientLoginSuccess (demo callback) must NEVER be called on Real Signup", 0, loginDemoCallbackCount.get())
      assertEquals(
        "Session state after Real Signup must remain SERVER_AUTHENTICATED",
        com.example.data.remote.AppSessionState.SERVER_AUTHENTICATED,
        debugCoordinator.appSessionState.value
      )
      assertEquals("server_patient_usr-ui-cp4-signup", debugCoordinator.scopedPatientId.value)

      // 3. Also verify Release Coordinator (isDebugBuild = false) keeps SERVER_AUTHENTICATED and blocks Demo Sandbox
      val releaseCoordinator = SessionLifecycleCoordinator(
        backendClient = client,
        authRepository = authRepo,
        patientRepository = patientRepo,
        homeCareRepository = homeCareRepo,
        profileDao = db.patientLocalProfileDao(),
        database = db,
        isDebugBuild = false
      )
      currentModeIsRelease = true
      kotlinx.coroutines.runBlocking {
        val accepted = releaseCoordinator.onVerifiedPatientSessionHandoff(
          com.example.data.remote.RemoteAuthSession(
            user = com.example.data.remote.RemoteAuthenticatedUser(
              id = "usr-ui-cp4-login",
              mobile = "9876543210",
              role = "PATIENT",
              fullName = "Ramesh Kumar",
              isActive = true
            ),
            accessToken = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.uilogin.sig",
            expiresIn = "12h"
          )
        )
        assertTrue(accepted)
        assertEquals(com.example.data.remote.AppSessionState.SERVER_AUTHENTICATED, releaseCoordinator.appSessionState.value)
      }
    } finally {
      server.stop(0)
    }
  }

  @Test
  fun testFindCp4002_multiDaoRoomCleanupAndNoPlaintextBloodGroupInSqlite() = runBlocking {
    val profileDao = db.patientLocalProfileDao()
    val vitalDao = db.selfReportedVitalDao()
    val reminderDao = db.medicineReminderDao()
    val contactDao = db.emergencyContactDao()
    val careTaskDao = db.careTaskDao()
    val handoverDao = db.shiftHandoverDao()

    val client = com.example.data.remote.NityaAyuBackendClient(configuredBaseUrl = "http://127.0.0.1:65530")
    val backingStore = object : com.example.data.remote.SessionKeyValueBackingStore {
      private val backingMap = java.util.concurrent.ConcurrentHashMap<String, String>()
      override fun readRaw(key: String): String? = backingMap[key]
      override fun writeRaw(key: String, value: String) { backingMap[key] = value }
      override fun removeRaw(key: String) { backingMap.remove(key) }
    }
    val jvmCipher = object : com.example.data.remote.SessionCipherEngine {
      private val rng = java.security.SecureRandom()
      private var secretKey = javax.crypto.KeyGenerator.getInstance("AES").apply { init(256, rng) }.generateKey()
      override fun encrypt(
        plaintext: ByteArray,
        aad: ByteArray
      ): com.example.data.remote.CiphertextEnvelope {
        val iv = ByteArray(12).also { rng.nextBytes(it) }
        val cipher = javax.crypto.Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(javax.crypto.Cipher.ENCRYPT_MODE, secretKey, javax.crypto.spec.GCMParameterSpec(128, iv))
        cipher.updateAAD(aad)
        return com.example.data.remote.CiphertextEnvelope(iv = iv, ciphertextWithTag = cipher.doFinal(plaintext))
      }
      override fun decrypt(
        envelope: com.example.data.remote.CiphertextEnvelope,
        aad: ByteArray
      ): ByteArray {
        val cipher = javax.crypto.Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(javax.crypto.Cipher.DECRYPT_MODE, secretKey, javax.crypto.spec.GCMParameterSpec(128, envelope.iv))
        cipher.updateAAD(aad)
        return cipher.doFinal(envelope.ciphertextWithTag)
      }
      override fun resetKeyOnCorruption() {
        secretKey = javax.crypto.KeyGenerator.getInstance("AES").apply { init(256, rng) }.generateKey()
      }
    }
    val tokenStore = com.example.data.remote.SecureSessionTokenStore(
      backingStore = backingStore,
      cipherEngine = jvmCipher
    )
    val authRepo = com.example.data.remote.BackendAuthRepository(backendClient = client, tokenStore = tokenStore)
    val cancelledAlarmIds = java.util.concurrent.CopyOnWriteArrayList<String>()
    val patientRepo = com.example.data.remote.BackendPatientRepository(
      backendClient = client,
      authRepository = authRepo,
      defaultDatabase = db,
      appContext = context,
      reminderAlarmCanceller = { reminderId -> cancelledAlarmIds.add(reminderId) }
    )

    val userA = com.example.data.remote.RemoteAuthenticatedUser(
      id = "usr-phi-A",
      mobile = "9876543210",
      role = "PATIENT",
      fullName = "Patient PHI A",
      isActive = true
    )
    val userB = com.example.data.remote.RemoteAuthenticatedUser(
      id = "usr-phi-B",
      mobile = "9123456789",
      role = "PATIENT",
      fullName = "Patient PHI B",
      isActive = true
    )
    val scopedA = com.example.data.remote.BackendAuthRepository.scopedServerPatientId(userA.id)
    val scopedB = com.example.data.remote.BackendAuthRepository.scopedServerPatientId(userB.id)
    val demoScoped = "demo_patient_9876543210"
    val guestScoped = "guest_session_cp4_test"

    // Verify none of the 6 DAO interfaces declare deleteAllServerPatients()
    val daoClasses = listOf(
      com.example.data.local.dao.PatientLocalProfileDao::class.java,
      com.example.data.local.dao.SelfReportedVitalDao::class.java,
      com.example.data.local.dao.MedicineReminderDao::class.java,
      com.example.data.local.dao.EmergencyContactDao::class.java,
      com.example.data.local.dao.CareTaskDao::class.java,
      com.example.data.local.dao.ShiftHandoverDao::class.java
    )
    for (daoClass in daoClasses) {
      val methodNames = daoClass.declaredMethods.map { it.name }
      assertFalse(
        "${daoClass.simpleName} must NOT contain broad deleteAllServerPatients()",
        methodNames.contains("deleteAllServerPatients")
      )
    }

    // Verify buildMinimalRoomCacheEntity never writes bloodGroup or allergies to plaintext SQLite
    val serverDtoA = com.example.data.remote.RemotePatientProfileDto(
      id = "prof-phi-A",
      patientId = "NA-PAT-PHIA",
      userId = userA.id,
      mobile = userA.mobile,
      fullName = userA.fullName ?: "",
      bloodGroup = "AB_NEG",
      bloodGroupDisplay = "AB-",
      address = com.example.data.remote.RemotePatientAddressDto(city = "Jaipur", pincode = "302001"),
      allergies = listOf(com.example.data.remote.RemoteAllergyDto(allergen = "Penicillin", severity = "SEVERE"))
    )
    val minimalEntityA = com.example.data.remote.BackendPatientRepository.buildMinimalRoomCacheEntity(userA.id, serverDtoA)
    assertEquals("Plaintext bloodGroup in Room entity MUST be empty string", "", minimalEntityA.bloodGroup)
    assertEquals("Plaintext allergies in Room entity MUST be empty string", "", minimalEntityA.allergies)
    assertEquals("Jaipur", minimalEntityA.city)
    assertEquals("302001", minimalEntityA.pincode)

    // Helper to seed all 6 Room tables + schedule OS AlarmManager reminder for a patientId
    suspend fun seedAllTablesFor(scopedId: String, suffix: String) {
      profileDao.upsert(
        com.example.data.local.entity.PatientLocalProfileEntity(
          patientId = scopedId,
          bloodGroup = "",
          allergies = "",
          city = "City-$suffix",
          pincode = "302001"
        )
      )
      db.pregnancyProfileDao().upsert(
        PregnancyProfileEntity(
          id = "preg_$suffix",
          patientId = scopedId,
          lmpDate = "2026-01-01",
          lmpDateCertain = true
        )
      )
      db.pregnancyAppointmentDao().upsert(
        com.example.data.local.entity.PregnancyAppointmentEntity(
          id = "appt_$suffix",
          patientId = scopedId,
          appointmentType = "ANC visit",
          scheduledAt = System.currentTimeMillis() + 86_400_000L
        )
      )
      vitalDao.insert(
        com.example.data.local.entity.SelfReportedVitalEntity(
          id = "vital_$suffix",
          patientId = scopedId,
          systolicBp = 120,
          diastolicBp = 80,
          pulseBpm = 72,
          spo2Percent = 98,
          bloodGlucoseMgDl = 95,
          notes = "Note $suffix"
        )
      )
      val reminder = MedicineReminderEntity(
        id = "rem_$suffix",
        patientId = scopedId,
        medicineName = "Med $suffix",
        dosageInstructionEn = "1 tab",
        dosageInstructionHi = "1 गोली",
        scheduledTime = "08:00 AM",
        isEnabled = true,
        isTaken = false
      )
      reminderDao.insert(reminder)
      com.example.notification.MedicineAlarmScheduler.scheduleReminder(context, reminder)

      contactDao.insert(
        EmergencyContactEntity(
          id = "cnt_$suffix",
          patientId = scopedId,
          name = "Contact $suffix",
          relationOrRoleEn = "Spouse",
          relationOrRoleHi = "जीवनसाथी",
          phoneNumber = "9876543210",
          category = "FAMILY"
        )
      )
      careTaskDao.insert(
        CareTaskEntity(
          id = "task_$suffix",
          patientId = scopedId,
          shiftSchedule = "MORNING_8AM_2PM",
          taskDescriptionEn = "Task $suffix",
          taskDescriptionHi = "कार्य $suffix",
          scheduledTime = "09:00 AM"
        )
      )
      handoverDao.insert(
        ShiftHandoverEntity(
          id = "ho_$suffix",
          patientId = scopedId,
          shiftSchedule = "MORNING_8AM_2PM",
          outgoingStaffRole = "Staff Nurse",
          incomingStaffRole = "GDA",
          startOtpVerified = true,
          endOtpVerified = true,
          handoverNotes = "Handover $suffix"
        )
      )
    }

    fun hasScheduledAlarmPendingIntent(reminderId: String): Boolean {
      val intent = android.content.Intent(context, com.example.notification.MedicineAlarmReceiver::class.java).apply {
        action = com.example.notification.MedicineAlarmScheduler.ACTION_MEDICINE_REMINDER
        data = android.net.Uri.parse("nityaayu://reminder/$reminderId")
      }
      val flags = android.app.PendingIntent.FLAG_NO_CREATE or android.app.PendingIntent.FLAG_IMMUTABLE
      return android.app.PendingIntent.getBroadcast(context, reminderId.hashCode(), intent, flags) != null
    }

    seedAllTablesFor(scopedA, "A")
    seedAllTablesFor(scopedB, "B")
    seedAllTablesFor(demoScoped, "DEMO")
    seedAllTablesFor(guestScoped, "GUEST")

    assertTrue("Patient A alarm PendingIntent must be scheduled initially", hasScheduledAlarmPendingIntent("rem_A"))
    assertTrue("Patient B alarm PendingIntent must be scheduled initially", hasScheduledAlarmPendingIntent("rem_B"))
    assertTrue("Demo alarm PendingIntent must be scheduled initially", hasScheduledAlarmPendingIntent("rem_DEMO"))
    assertTrue("Guest alarm PendingIntent must be scheduled initially", hasScheduledAlarmPendingIntent("rem_GUEST"))

    // Test 2: previousUserId = null — NO broad deletion occurs; Patient A and Patient B remain intact
    patientRepo.clearPatientSessionAndRoomCache(
      profileDao = profileDao,
      previousUserId = null,
      database = db
    )
    assertNotNull("Patient A profile must remain intact when previousUserId is null", profileDao.getProfileForPatientOnce(scopedA))
    assertNotNull("Patient B profile must remain intact when previousUserId is null", profileDao.getProfileForPatientOnce(scopedB))
    assertTrue("No alarms should be cancelled when previousUserId is null", cancelledAlarmIds.isEmpty())

    // Tests 4 & 5: Guest Preview entry and Debug Sandbox entry from unauthenticated state — server patient records remain safe
    val homeCareRepo = com.example.data.remote.BackendHomeCareRepository(backendClient = client, authRepository = authRepo)
    val coordinator = SessionLifecycleCoordinator(
      backendClient = client,
      authRepository = authRepo,
      patientRepository = patientRepo,
      homeCareRepository = homeCareRepo,
      profileDao = profileDao,
      database = db,
      appContext = context,
      isDebugBuild = true
    )
    coordinator.onEnterGuestPreview("guest_session_new")
    assertNotNull("Patient A data must survive entering Guest Preview from unauthenticated state", profileDao.getProfileForPatientOnce(scopedA))
    assertNotNull("Patient B data must survive entering Guest Preview from unauthenticated state", profileDao.getProfileForPatientOnce(scopedB))

    coordinator.performLogout()
    assertTrue(coordinator.onEnterDebugDemoSandbox("9876543210"))
    assertNotNull("Patient A data must survive entering Debug Demo Sandbox from unauthenticated state", profileDao.getProfileForPatientOnce(scopedA))
    assertNotNull("Patient B data must survive entering Debug Demo Sandbox from unauthenticated state", profileDao.getProfileForPatientOnce(scopedB))
    coordinator.performLogout()

    // Tests 1, 6, 8, 9, 10: Patient A logout — all 7 DAOs cleaned for Patient A, Patient A's alarm cancelled, while Patient B, Demo, and Guest data + alarms remain untouched
    cancelledAlarmIds.clear()
    patientRepo.clearPatientSessionAndRoomCache(
      profileDao = profileDao,
      previousUserId = userA.id,
      database = db
    )

    // Test 6: All 8 tables for Patient A are completely empty
    assertNull("Patient A profile must be deleted", profileDao.getProfileForPatientOnce(scopedA))
    assertTrue("Patient A self_reported_vitals must be deleted", vitalDao.getVitalsForPatientOnce(scopedA).isEmpty())
    assertTrue("Patient A medicine_reminders must be deleted", reminderDao.getRemindersForPatient(scopedA).first().isEmpty())
    assertTrue("Patient A emergency_contacts must be deleted", contactDao.getContactsForPatient(scopedA).first().isEmpty())
    assertTrue("Patient A care_tasks must be deleted", careTaskDao.getTasksForShift(scopedA, "MORNING_8AM_2PM").first().isEmpty())
    assertTrue("Patient A shift_handovers must be deleted", handoverDao.getHandoversForPatient(scopedA).first().isEmpty())
    assertTrue("Patient A pregnancy_profiles must be deleted", db.pregnancyProfileDao().getPregnanciesForPatient(scopedA).first().isEmpty())
    assertTrue("Patient A pregnancy_appointments must be deleted", db.pregnancyAppointmentDao().getAppointmentsForPatient(scopedA).first().isEmpty())

    // Test 8: Patient A's scheduled alarm is cancelled
    assertTrue("Patient A's reminder ID must be passed to alarmCanceller", cancelledAlarmIds.contains("rem_A"))
    assertFalse("Patient B's reminder ID must NOT be cancelled", cancelledAlarmIds.contains("rem_B"))
    assertFalse("Patient A's OS AlarmManager PendingIntent must be cancelled", hasScheduledAlarmPendingIntent("rem_A"))

    // Tests 1, 9, 10: Patient B, Demo, and Guest records and alarms remain untouched
    assertNotNull("Patient B profile must remain intact", profileDao.getProfileForPatientOnce(scopedB))
    assertEquals(1, vitalDao.getVitalsForPatientOnce(scopedB).size)
    assertEquals(1, reminderDao.getRemindersForPatient(scopedB).first().size)
    assertEquals(1, contactDao.getContactsForPatient(scopedB).first().size)
    assertEquals(1, careTaskDao.getTasksForShift(scopedB, "MORNING_8AM_2PM").first().size)
    assertEquals(1, handoverDao.getHandoversForPatient(scopedB).first().size)
    assertEquals(1, db.pregnancyProfileDao().getPregnanciesForPatient(scopedB).first().size)
    assertEquals(1, db.pregnancyAppointmentDao().getAppointmentsForPatient(scopedB).first().size)
    assertTrue("Patient B alarm PendingIntent must remain active", hasScheduledAlarmPendingIntent("rem_B"))

    assertNotNull("Demo patient profile must remain intact", profileDao.getProfileForPatientOnce(demoScoped))
    assertEquals(1, reminderDao.getRemindersForPatient(demoScoped).first().size)
    assertTrue("Demo alarm PendingIntent must remain active", hasScheduledAlarmPendingIntent("rem_DEMO"))

    assertNotNull("Guest patient profile must remain intact", profileDao.getProfileForPatientOnce(guestScoped))
    assertEquals(1, reminderDao.getRemindersForPatient(guestScoped).first().size)
    assertTrue("Guest alarm PendingIntent must remain active", hasScheduledAlarmPendingIntent("rem_GUEST"))

    // Test 3: Cold-start expired session (401 on /api/v1/auth/me) cleans up ONLY the expired user's Room data and alarms; Patient B remains safe
    seedAllTablesFor(scopedA, "A")
    assertNotNull(profileDao.getProfileForPatientOnce(scopedA))
    assertTrue(hasScheduledAlarmPendingIntent("rem_A"))

    val server401 = com.sun.net.httpserver.HttpServer.create(java.net.InetSocketAddress("127.0.0.1", 0), 0)
    server401.createContext("/api/v1/auth/me") { exchange ->
      val body = """{"success":false,"error":{"code":"AUTH_TOKEN_EXPIRED","message":"Session expired"}}""".toByteArray()
      exchange.responseHeaders.add("Content-Type", "application/json")
      exchange.sendResponseHeaders(401, body.size.toLong())
      exchange.responseBody.use { it.write(body) }
    }
    server401.start()
    try {
      val port401 = server401.address.port
      val client401 = com.example.data.remote.NityaAyuBackendClient(configuredBaseUrl = "http://127.0.0.1:$port401")
      val authRepo401 = com.example.data.remote.BackendAuthRepository(backendClient = client401, tokenStore = tokenStore)
      val patientRepo401 = com.example.data.remote.BackendPatientRepository(
        backendClient = client401,
        authRepository = authRepo401,
        defaultDatabase = db,
        appContext = context,
        reminderAlarmCanceller = { reminderId -> cancelledAlarmIds.add(reminderId) }
      )
      val homeCareRepo401 = com.example.data.remote.BackendHomeCareRepository(backendClient = client401, authRepository = authRepo401)
      val coordinator401 = SessionLifecycleCoordinator(
        backendClient = client401,
        authRepository = authRepo401,
        patientRepository = patientRepo401,
        homeCareRepository = homeCareRepo401,
        profileDao = profileDao,
        database = db,
        appContext = context,
        isDebugBuild = true
      )

      // Persist Patient A's session in SecureSessionTokenStore as if saved in a previous app run
      assertTrue(
        tokenStore.saveSession(
          com.example.data.remote.RemoteAuthSession(
            user = userA,
            accessToken = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.expiredA.sig",
            expiresIn = "12h"
          )
        )
      )

      val coldStartResult = coordinator401.restoreStartupSession(forceRetry = true)
      assertTrue("Cold start with 401 must return ExpiredOrRevoked", coldStartResult is com.example.data.remote.SessionRestoreResult.ExpiredOrRevoked)
      assertEquals(
        "ExpiredOrRevoked must carry recovered expiredUserId",
        userA.id,
        (coldStartResult as com.example.data.remote.SessionRestoreResult.ExpiredOrRevoked).expiredUserId
      )
      assertNull("Expired user A's Room profile must be cleaned up on cold-start 401", profileDao.getProfileForPatientOnce(scopedA))
      assertTrue("Expired user A's vitals must be cleaned up on cold-start 401", vitalDao.getVitalsForPatientOnce(scopedA).isEmpty())
      assertFalse("Expired user A's alarm must be cancelled on cold-start 401", hasScheduledAlarmPendingIntent("rem_A"))
      assertNotNull("Patient B's Room profile must remain completely untouched after User A cold-start 401", profileDao.getProfileForPatientOnce(scopedB))
      assertEquals(1, vitalDao.getVitalsForPatientOnce(scopedB).size)
    } finally {
      server401.stop(0)
    }

    // Test 7: Transaction rollback on failure — if a DAO deletion throws inside database.withTransaction,
    // all earlier table deletions in the same transaction roll back AND scheduled alarms remain intact!
    cancelledAlarmIds.clear()
    seedAllTablesFor(scopedA, "A")
    assertNotNull(profileDao.getProfileForPatientOnce(scopedA))
    assertEquals(1, vitalDao.getVitalsForPatientOnce(scopedA).size)
    assertEquals(1, reminderDao.getRemindersForPatient(scopedA).first().size)
    assertEquals(1, contactDao.getContactsForPatient(scopedA).first().size)
    assertEquals(1, careTaskDao.getTasksForShift(scopedA, "MORNING_8AM_2PM").first().size)
    assertEquals(1, handoverDao.getHandoversForPatient(scopedA).first().size)
    assertTrue("Patient A alarm PendingIntent must exist before rollback test", hasScheduledAlarmPendingIntent("rem_A"))

    val failingHandoverDao = object : com.example.data.local.dao.ShiftHandoverDao by handoverDao {
      override suspend fun deleteAllForPatient(patientId: String) {
        throw IllegalStateException("Simulated SQLite failure on handover DAO inside 8-table transaction")
      }
    }

    var transactionThrew = false
    try {
      patientRepo.clearPatientSessionAndRoomCache(
        profileDao = profileDao,
        previousUserId = userA.id,
        database = db,
        vitalDao = vitalDao,
        reminderDao = reminderDao,
        emergencyContactDao = contactDao,
        careTaskDao = careTaskDao,
        shiftHandoverDao = failingHandoverDao
      )
    } catch (_: IllegalStateException) {
      transactionThrew = true
    }
    assertTrue("Failing DAO inside database.withTransaction must propagate exception", transactionThrew)

    // Because all 8 DAO deletions run inside db.withTransaction, the earlier 5 table deletions for Patient A must have rolled back!
    assertNotNull("Transaction rollback must preserve Patient A profile", profileDao.getProfileForPatientOnce(scopedA))
    assertEquals("Transaction rollback must preserve Patient A vitals", 1, vitalDao.getVitalsForPatientOnce(scopedA).size)
    assertEquals("Transaction rollback must preserve Patient A reminders", 1, reminderDao.getRemindersForPatient(scopedA).first().size)
    assertEquals("Transaction rollback must preserve Patient A contacts", 1, contactDao.getContactsForPatient(scopedA).first().size)
    assertEquals("Transaction rollback must preserve Patient A care tasks", 1, careTaskDao.getTasksForShift(scopedA, "MORNING_8AM_2PM").first().size)
    assertEquals("Transaction rollback must preserve Patient A handovers", 1, handoverDao.getHandoversForPatient(scopedA).first().size)
    assertEquals("Transaction rollback must preserve Patient A appointments", 1, db.pregnancyAppointmentDao().getAppointmentsForPatient(scopedA).first().size)
    // And because alarm cancellation runs ONLY after transaction commit, Patient A's scheduled alarm must still be active!
    assertTrue(
      "Transaction rollback must NOT cancel scheduled OS AlarmManager PendingIntent for rolled-back reminder",
      hasScheduledAlarmPendingIntent("rem_A")
    )
    assertFalse(
      "Transaction rollback must NOT invoke reminderAlarmCanceller for rolled-back reminder",
      cancelledAlarmIds.contains("rem_A")
    )

    // Test 11 (Checkpoint 4.1): Database unavailable -> fail closed without partial deletion or alarm cancellation
    val repoWithoutDefaultDb = com.example.data.remote.BackendPatientRepository(
      backendClient = client,
      authRepository = authRepo,
      defaultDatabase = null,
      appContext = context,
      reminderAlarmCanceller = { reminderId -> cancelledAlarmIds.add(reminderId) }
    )
    var dbUnavailableThrew = false
    try {
      repoWithoutDefaultDb.clearPatientSessionAndRoomCache(
        profileDao = profileDao,
        previousUserId = userA.id,
        database = null,
        vitalDao = vitalDao,
        reminderDao = reminderDao,
        emergencyContactDao = contactDao,
        careTaskDao = careTaskDao,
        shiftHandoverDao = handoverDao
      )
    } catch (_: IllegalStateException) {
      dbUnavailableThrew = true
    }
    assertTrue("Unavailable Room database must fail closed with IllegalStateException", dbUnavailableThrew)
    assertNotNull("Database unavailable must NOT partially delete Patient A profile", profileDao.getProfileForPatientOnce(scopedA))
    assertEquals("Database unavailable must NOT delete Patient A vitals", 1, vitalDao.getVitalsForPatientOnce(scopedA).size)
    assertEquals("Database unavailable must NOT delete Patient A reminders", 1, reminderDao.getRemindersForPatient(scopedA).first().size)
    assertTrue("Database unavailable must NOT cancel Patient A scheduled alarm", hasScheduledAlarmPendingIntent("rem_A"))

    // Test 12 (Checkpoint 4.1): Any required DAO unavailable -> fail closed without partial deletion or alarm cancellation
    var daoUnavailableThrew = false
    try {
      repoWithoutDefaultDb.clearPatientSessionAndRoomCache(
        profileDao = profileDao,
        previousUserId = userA.id,
        database = db,
        vitalDao = vitalDao,
        reminderDao = reminderDao,
        emergencyContactDao = contactDao,
        careTaskDao = careTaskDao,
        shiftHandoverDao = null // 6th DAO unavailable while defaultDatabase = null
      )
    } catch (_: IllegalStateException) {
      daoUnavailableThrew = true
    }
    assertTrue("Unavailable required DAO must fail closed with IllegalStateException", daoUnavailableThrew)
    assertNotNull("DAO unavailable must NOT partially delete Patient A profile", profileDao.getProfileForPatientOnce(scopedA))
    assertEquals("DAO unavailable must NOT delete Patient A vitals", 1, vitalDao.getVitalsForPatientOnce(scopedA).size)
    assertEquals("DAO unavailable must NOT delete Patient A reminders", 1, reminderDao.getRemindersForPatient(scopedA).first().size)
    assertEquals("DAO unavailable must NOT delete Patient A contacts", 1, contactDao.getContactsForPatient(scopedA).first().size)
    assertEquals("DAO unavailable must NOT delete Patient A care tasks", 1, careTaskDao.getTasksForShift(scopedA, "MORNING_8AM_2PM").first().size)
    assertEquals("DAO unavailable must NOT delete Patient A handovers", 1, handoverDao.getHandoversForPatient(scopedA).first().size)
    assertTrue("DAO unavailable must NOT cancel Patient A scheduled alarm", hasScheduledAlarmPendingIntent("rem_A"))

    // Test 13 (Checkpoint 4.2 — Alarm Failure Isolation): One failed alarm cancellation must not prevent cancellation attempts for other reminder IDs
    for (extraId in listOf("rem_A2", "rem_A3")) {
      val extraRem = com.example.data.local.entity.MedicineReminderEntity(
        id = extraId,
        patientId = scopedA,
        medicineName = "Med $extraId",
        dosageInstructionEn = "1 tab",
        dosageInstructionHi = "1 गोली",
        scheduledTime = "10:00 AM",
        isEnabled = true
      )
      reminderDao.insert(extraRem)
      com.example.notification.MedicineAlarmScheduler.scheduleReminder(context, extraRem)
      assertTrue("Extra alarm $extraId must be scheduled before cleanup", hasScheduledAlarmPendingIntent(extraId))
    }

    val attemptedCancellations = java.util.concurrent.CopyOnWriteArrayList<String>()
    patientRepo.clearPatientSessionAndRoomCache(
      profileDao = profileDao,
      previousUserId = userA.id,
      database = db,
      vitalDao = vitalDao,
      reminderDao = reminderDao,
      emergencyContactDao = contactDao,
      careTaskDao = careTaskDao,
      shiftHandoverDao = handoverDao,
      context = context,
      alarmCanceller = { reminderId ->
        attemptedCancellations.add(reminderId)
        if (reminderId == "rem_A2") {
          throw IllegalStateException("Simulated failure cancelling alarm for rem_A2")
        }
      }
    )

    assertTrue("All 3 reminder IDs must be attempted despite rem_A2 throwing", attemptedCancellations.containsAll(listOf("rem_A", "rem_A2", "rem_A3")))
    assertFalse("OS AlarmManager PendingIntent for rem_A must be cancelled", hasScheduledAlarmPendingIntent("rem_A"))
    assertFalse("OS AlarmManager PendingIntent for rem_A2 must be cancelled", hasScheduledAlarmPendingIntent("rem_A2"))
    assertFalse("OS AlarmManager PendingIntent for rem_A3 must be cancelled", hasScheduledAlarmPendingIntent("rem_A3"))
    assertTrue("All Patient A reminders must be deleted from Room", reminderDao.getRemindersForPatient(scopedA).first().isEmpty())

    // Test 14 (Checkpoint 4.2 — Logout Lifecycle Safety): If database cleanup throws an exception during performLogout():
    // - The app does NOT crash
    // - UI immediately reaches UNAUTHENTICATED + ActivePortal.AUTH and clears authenticatedUser
    // - Best-effort server logout still executes
    // - Logout does NOT silently claim local cleanup succeeded (returns false, sets lastLocalCleanupSucceeded = false, and sets non-sensitive notice)
    seedAllTablesFor(scopedA, "A")
    val logoutCalledLatch = java.util.concurrent.CountDownLatch(1)
    val logoutServer = com.sun.net.httpserver.HttpServer.create(java.net.InetSocketAddress("127.0.0.1", 0), 0)
    logoutServer.createContext("/api/v1/patient/profile") { exchange ->
      val body = """{"success":true,"data":{"id":"prof-a","patientId":"NA-PAT-A","userId":"${userA.id}","mobile":"9876543210","fullName":"Patient A"}}""".toByteArray()
      exchange.responseHeaders.add("Content-Type", "application/json")
      exchange.sendResponseHeaders(200, body.size.toLong())
      exchange.responseBody.use { it.write(body) }
    }
    logoutServer.createContext("/api/v1/auth/logout") { exchange ->
      logoutCalledLatch.countDown()
      val body = """{"success":true,"data":{"loggedOut":true}}""".toByteArray()
      exchange.responseHeaders.add("Content-Type", "application/json")
      exchange.sendResponseHeaders(200, body.size.toLong())
      exchange.responseBody.use { it.write(body) }
    }
    logoutServer.start()
    try {
      val logoutPort = logoutServer.address.port
      val logoutClient = com.example.data.remote.NityaAyuBackendClient(configuredBaseUrl = "http://127.0.0.1:$logoutPort")
      val logoutAuthRepo = com.example.data.remote.BackendAuthRepository(backendClient = logoutClient, tokenStore = tokenStore)
      val logoutPatientRepo = com.example.data.remote.BackendPatientRepository(
        backendClient = logoutClient,
        authRepository = logoutAuthRepo,
        defaultDatabase = db,
        defaultProfileDao = profileDao,
        defaultVitalDao = vitalDao,
        defaultReminderDao = reminderDao,
        defaultEmergencyContactDao = contactDao,
        defaultCareTaskDao = careTaskDao,
        defaultShiftHandoverDao = failingHandoverDao,
        appContext = context
      )
      val logoutHomeCareRepo = com.example.data.remote.BackendHomeCareRepository(backendClient = logoutClient, authRepository = logoutAuthRepo)
      val failingCleanupCoordinator = SessionLifecycleCoordinator(
        backendClient = logoutClient,
        authRepository = logoutAuthRepo,
        patientRepository = logoutPatientRepo,
        homeCareRepository = logoutHomeCareRepo,
        profileDao = profileDao,
        vitalDao = vitalDao,
        reminderDao = reminderDao,
        emergencyContactDao = contactDao,
        careTaskDao = careTaskDao,
        shiftHandoverDao = failingHandoverDao,
        database = db,
        appContext = context,
        isDebugBuild = true
      )

      assertTrue(
        failingCleanupCoordinator.onVerifiedPatientSessionHandoff(
          com.example.data.remote.RemoteAuthSession(
            user = userA,
            accessToken = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.logoutSafetyA.sig",
            expiresIn = "12h"
          )
        )
      )
      assertEquals(com.example.data.remote.AppSessionState.SERVER_AUTHENTICATED, failingCleanupCoordinator.appSessionState.value)
      assertEquals(ActivePortal.PATIENT_PORTAL, failingCleanupCoordinator.activePortal.value)

      val cleanupSuccessOnLogout = failingCleanupCoordinator.performLogout()
      assertFalse("performLogout() must return false when local Room cleanup throws", cleanupSuccessOnLogout)
      assertEquals("lastLocalCleanupSucceeded must be false when Room cleanup fails", false, failingCleanupCoordinator.lastLocalCleanupSucceeded.value)
      assertEquals("UI must still reach UNAUTHENTICATED when cleanup throws", com.example.data.remote.AppSessionState.UNAUTHENTICATED, failingCleanupCoordinator.appSessionState.value)
      assertEquals("UI must still transition to ActivePortal.AUTH when cleanup throws", ActivePortal.AUTH, failingCleanupCoordinator.activePortal.value)
      assertNull("Authenticated user must be cleared even when cleanup throws", failingCleanupCoordinator.authenticatedUser.value)
      assertFalse("Encrypted session token must be wiped even when cleanup throws", tokenStore.hasStoredSession())
      assertTrue(
        "Best-effort server logout must still execute when local cleanup throws",
        logoutCalledLatch.await(2, java.util.concurrent.TimeUnit.SECONDS)
      )
      assertNotNull("Non-sensitive cleanup error notice (EN) must be set", failingCleanupCoordinator.sessionNoticeEn.value)
      assertNotNull("Non-sensitive cleanup error notice (HI) must be set", failingCleanupCoordinator.sessionNoticeHi.value)
      assertFalse("Cleanup error notice must never leak patient ID or mobile", failingCleanupCoordinator.sessionNoticeEn.value!!.contains(userA.id))
    } finally {
      logoutServer.stop(0)
    }
  }

  @Test
  fun pregnancyDateEditsAppendPatientScopedHistoryWithoutDuplicateNoOpEvents() = runBlocking {
    val dao = db.pregnancyProfileDao()
    val original = PregnancyProfileEntity(
      id = "preg_history_1",
      patientId = "patient_history_A",
      lmpDate = "2026-01-10",
      lmpDateCertain = true,
      reportedClinicianEdd = "2026-10-17",
      eddConfirmationSource = "Patient reported clinician advice",
      createdAt = 100L,
      updatedAt = 100L
    )

    dao.upsertWithHistory(original, "Initial patient entry")
    val changed = original.copy(
      lmpDate = "2026-01-14",
      lmpDateCertain = false,
      reportedClinicianEdd = "2026-10-21",
      eddConfirmationSource = "Updated after clinician review",
      updatedAt = 200L
    )
    dao.upsertWithHistory(changed, "Updated according to ultrasound report")

    val history = dao.getHistory("patient_history_A", "preg_history_1").first()
    assertEquals("Both initial entry and date edit must be recorded", 2, history.size)
    val edit = history.first { it.eventType == "DATES_UPDATED" }
    assertEquals("2026-01-10", edit.previousLmpDate)
    assertEquals("2026-01-14", edit.newLmpDate)
    assertEquals(true, edit.previousLmpCertain)
    assertEquals(false, edit.newLmpCertain)
    assertEquals("2026-10-17", edit.previousReportedEdd)
    assertEquals("2026-10-21", edit.newReportedEdd)
    assertEquals("Updated according to ultrasound report", edit.changeReason)
    assertTrue("Another patient must not read this pregnancy history", dao.getHistory("patient_history_B", "preg_history_1").first().isEmpty())
    assertEquals("Patient history view must include all pregnancy date events", 2, dao.getHistoryForPatient("patient_history_A").first().size)
    assertTrue("Another patient must not see any pregnancy date history", dao.getHistoryForPatient("patient_history_B").first().isEmpty())

    // Saving unchanged dates updates the current row but must not create a misleading audit event.
    dao.upsertWithHistory(changed.copy(updatedAt = 300L), "No date change")
    assertEquals("No-op save must not add another history event", 2, dao.getHistory("patient_history_A", "preg_history_1").first().size)

    assertEquals(2, dao.deleteAllHistoryForPatient("patient_history_A"))
    assertTrue("Patient logout cleanup must remove date history", dao.getHistory("patient_history_A", "preg_history_1").first().isEmpty())
  }


  @Test
  fun pregnancyAppointmentReminderIntentIsRecognizedOnlyForExactAction() {
    assertTrue(MainActivity.isPregnancyAppointmentReminderIntent(Intent(MainActivity.ACTION_OPEN_PREGNANCY_APPOINTMENT)))
    assertFalse(MainActivity.isPregnancyAppointmentReminderIntent(Intent("com.example.UNRELATED_ACTION")))
    assertFalse(MainActivity.isPregnancyAppointmentReminderIntent(null))
  }
}
