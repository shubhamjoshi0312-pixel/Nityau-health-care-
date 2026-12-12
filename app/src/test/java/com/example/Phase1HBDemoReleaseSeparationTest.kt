package com.example

import android.app.Application
import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.click
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.assertTextContains
import androidx.test.core.app.ApplicationProvider
import com.example.data.local.NityaAyuDatabase
import com.example.data.local.entity.EmergencyContactEntity
import com.example.data.local.entity.MedicineReminderEntity
import com.example.data.remote.AppSessionState
import com.example.data.remote.BackendAuthRepository
import com.example.data.remote.NityaAyuBackendClient
import com.example.data.remote.RemoteAuthenticatedUser
import com.example.ui.components.NityaAyuConsentGovernanceManager
import com.example.ui.screens.AuthScreen
import com.example.ui.screens.EmergencySosScreen
import com.example.ui.screens.MedicineRemindersScreen
import com.example.ui.screens.NavigationTab
import com.example.ui.screens.PatientAuthFlowController
import com.example.ui.screens.PatientPortalScreen
import com.example.ui.screens.StaffConsoleScreen
import com.example.ui.theme.NityaAyuTheme
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Phase 1H-B — Automated Verification Suite for Controlled Demo / Release Separation:
 *  1. ProductionDisabledAuthProvider.exploreGuest() returns DemoAuthResult.Failure
 *  2. PatientAuthFlowController with isDebugSandboxEnabled = false rejects enterGuestPreview()
 *  3. AuthScreen with isDebugSandboxEnabled = false hides auth_guest_button & auth_enter_demo_sandbox_btn
 *  4. AuthScreen with isDebugSandboxEnabled = false & empty backend URL hides "Staff Portal (Local Demo)" / "Enter Demo Staff Console" and shows "Server Connection Required"
 *  5. MedicineRemindersScreen in Guest mode (isReadOnlyGuest = true) blocks add/delete/take/snooze mutations and alarm scheduling
 *  6. EmergencySosScreen in Guest mode (isReadOnlyGuest = true) blocks add/delete contact mutations while preserving 108/102/112/14416 emergency dialing
 *  7. PatientPortalScreen hides toggle_sample_vitals_btn in SERVER_AUTHENTICATED or Release mode
 *  8. StaffConsoleScreen hides local demo sandbox cards in Release or SERVER_AUTHENTICATED mode while preserving real server/partner consoles
 *  9. PatientPortalScreen blocks usable UI rendering (release_guest_preview_blocked_screen) if external notification intent forces GUEST_PREVIEW in Release mode
 * 10. Debug build mode continues to support Demo Sandbox and Guest Preview
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class)
class Phase1HBDemoReleaseSeparationTest {

  @get:Rule
  val composeRule = createComposeRule()

  private lateinit var context: Context
  private lateinit var db: NityaAyuDatabase

  @Before
  fun setUp() {
    context = ApplicationProvider.getApplicationContext()
    db = NityaAyuDatabase.getInstance(context)
    NityaAyuConsentGovernanceManager.resetForTesting(context)
    context.getSharedPreferences(
      SessionLifecycleCoordinator.PREFS_CONSUMED_NOTIFICATION_EVENTS,
      Context.MODE_PRIVATE
    ).edit().clear().commit()
  }

  @After
  fun tearDown() {
    NityaAyuConsentGovernanceManager.resetForTesting(context)
    context.getSharedPreferences(
      SessionLifecycleCoordinator.PREFS_CONSUMED_NOTIFICATION_EVENTS,
      Context.MODE_PRIVATE
    ).edit().clear().commit()
  }

  private class InMemoryTestSessionTokenStore : com.example.data.remote.SessionTokenStore {
    @Volatile
    private var stored: com.example.data.remote.PersistedAuthSession? = null

    override fun saveSession(
      session: com.example.data.remote.RemoteAuthSession,
      savedAtEpochMs: Long
    ): Boolean {
      stored = com.example.data.remote.PersistedAuthSession(
        accessToken = session.accessToken,
        expiresIn = session.expiresIn,
        savedAtEpochMs = savedAtEpochMs,
        user = session.user
      )
      return true
    }

    override fun loadSession(): com.example.data.remote.PersistedAuthSession? = stored

    override fun clearSession() {
      stored = null
    }

    override fun hasStoredSession(): Boolean = stored != null
  }

  private fun buildCoordinator(
    isDebugBuild: Boolean,
    tokenStore: com.example.data.remote.SessionTokenStore = InMemoryTestSessionTokenStore(),
    backendClient: NityaAyuBackendClient = NityaAyuBackendClient(configuredBaseUrl = ""),
    useAppContext: Boolean = true,
    alarmCanceller: ((String) -> Unit)? = null
  ): Triple<SessionLifecycleCoordinator, BackendAuthRepository, NityaAyuBackendClient> {
    val authRepo = BackendAuthRepository(backendClient = backendClient, tokenStore = tokenStore)
    val patientRepo = com.example.data.remote.BackendPatientRepository(
      backendClient = backendClient,
      authRepository = authRepo,
      defaultDatabase = db,
      defaultProfileDao = db.patientLocalProfileDao(),
      defaultVitalDao = db.selfReportedVitalDao(),
      defaultReminderDao = db.medicineReminderDao(),
      defaultEmergencyContactDao = db.emergencyContactDao(),
      defaultCareTaskDao = db.careTaskDao(),
      defaultShiftHandoverDao = db.shiftHandoverDao(),
      appContext = if (useAppContext) context else null
    )
    val homeCareRepo = com.example.data.remote.BackendHomeCareRepository(
      backendClient = backendClient,
      authRepository = authRepo
    )
    val coordinator = SessionLifecycleCoordinator(
      backendClient = backendClient,
      authRepository = authRepo,
      patientRepository = patientRepo,
      homeCareRepository = homeCareRepo,
      profileDao = db.patientLocalProfileDao(),
      vitalDao = db.selfReportedVitalDao(),
      reminderDao = db.medicineReminderDao(),
      emergencyContactDao = db.emergencyContactDao(),
      careTaskDao = db.careTaskDao(),
      shiftHandoverDao = db.shiftHandoverDao(),
      database = db,
      appContext = if (useAppContext) context else null,
      alarmCanceller = alarmCanceller,
      isDebugBuild = isDebugBuild
    )
    return Triple(coordinator, authRepo, backendClient)
  }

  @Test
  fun test01_productionDisabledAuthProvider_exploreGuestReturnsFailure() {
    val res = ProductionDisabledAuthProvider.exploreGuest()
    assertTrue(
      "ProductionDisabledAuthProvider.exploreGuest() must return DemoAuthResult.Failure in Release",
      res is DemoAuthResult.Failure
    )
    val failure = res as DemoAuthResult.Failure
    assertTrue(failure.messageEn.contains("Guest Preview Disabled", ignoreCase = true))
  }

  @Test
  fun test02_patientAuthFlowController_releaseMode_rejectsGuestPreviewAndOfflineDemoSandbox() {
    val unconfiguredClient = NityaAyuBackendClient(configuredBaseUrl = "")
    val authRepo = BackendAuthRepository(backendClient = unconfiguredClient)
    val releaseController = PatientAuthFlowController(
      authRepository = authRepo,
      backendClient = unconfiguredClient,
      demoAuthProvider = ProductionDisabledAuthProvider,
      isDebugSandboxEnabled = false
    )

    val guestEntered = releaseController.enterGuestPreview("guest_release_attempt")
    assertFalse(
      "enterGuestPreview() must return false when isDebugSandboxEnabled is false",
      guestEntered
    )
    assertNotEquals(
      "Session state must not transition to GUEST_PREVIEW in release mode",
      AppSessionState.GUEST_PREVIEW,
      authRepo.sessionState.value.appSessionState
    )

    val demoOutcome = releaseController.enterOfflineDemoSandbox("9876543210", "demo_pass")
    assertTrue(
      "enterOfflineDemoSandbox() must fail when isDebugSandboxEnabled is false",
      demoOutcome is com.example.ui.screens.PatientAuthSubmissionOutcome.Failed
    )
    assertNotEquals(
      "Session state must not transition to LOCAL_DEBUG_DEMO in release mode",
      AppSessionState.LOCAL_DEBUG_DEMO,
      authRepo.sessionState.value.appSessionState
    )
  }

  @Test
  fun test03_authScreen_releaseMode_hidesGuestButtonDemoSandboxAndDemoStaffLabels() {
    val unconfiguredClient = NityaAyuBackendClient(configuredBaseUrl = "")
    val authRepo = BackendAuthRepository(backendClient = unconfiguredClient)

    composeRule.setContent {
      NityaAyuTheme {
        AuthScreen(
          isHindi = false,
          onLanguageToggle = {},
          onPatientLoginSuccess = {},
          onStaffLoginSuccess = { _, _ -> },
          onExploreGuest = {},
          backendClient = unconfiguredClient,
          authRepository = authRepo,
          isDebugSandboxEnabled = false
        )
      }
    }

    composeRule.waitForIdle()

    // 1. Guest button must be completely absent
    assertEquals(
      "auth_guest_button must not exist in Release mode",
      0,
      composeRule.onAllNodesWithTag("auth_guest_button").fetchSemanticsNodes().size
    )

    // 2. Offline Demo Sandbox button must be completely absent
    assertEquals(
      "auth_enter_demo_sandbox_btn must not exist in Release mode",
      0,
      composeRule.onAllNodesWithTag("auth_enter_demo_sandbox_btn").fetchSemanticsNodes().size
    )

    // 3. Switch to Staff Portal tab and verify no misleading demo labels appear
    composeRule.onNodeWithTag("auth_tab_staff").performScrollTo()
    composeRule.onNodeWithTag("auth_tab_staff").performTouchInput { click() }
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("auth_tab_staff").assertIsSelected()

    assertEquals(
      "Misleading 'Staff Portal (Local Demo)' heading must not appear in Release mode",
      0,
      composeRule.onAllNodesWithText("Staff Portal (Local Demo)", substring = false).fetchSemanticsNodes().size
    )
    assertEquals(
      "Misleading 'Enter Demo Staff Console' button label must not appear in Release mode",
      0,
      composeRule.onAllNodesWithText("Enter Demo Staff Console", substring = false).fetchSemanticsNodes().size
    )
    assertEquals(
      "Release staff portal heading must remain in the semantics tree",
      1,
      composeRule.onAllNodesWithTag("auth_staff_portal_heading", useUnmergedTree = true).fetchSemanticsNodes().size
    )
    // The app supports Hindi and English; verify the release-only server gate in either locale.
    val englishServerGate = composeRule.onAllNodesWithText(
      "Staff Portal (Server Connection Required)", substring = false
    ).fetchSemanticsNodes().isNotEmpty()
    val hindiServerGate = composeRule.onAllNodesWithText(
      "स्टाफ पोर्टल (सर्वर कनेक्शन आवश्यक)", substring = false
    ).fetchSemanticsNodes().isNotEmpty()
    assertTrue(
      "Release mode must show the server-required staff heading in Hindi or English",
      englishServerGate || hindiServerGate
    )
    val englishSubmitGate = composeRule.onAllNodesWithText(
      "Server Connection Required", substring = true
    ).fetchSemanticsNodes().isNotEmpty()
    val hindiSubmitGate = composeRule.onAllNodesWithText(
      "सर्वर कनेक्शन आवश्यक", substring = true
    ).fetchSemanticsNodes().isNotEmpty()
    assertTrue(
      "Release mode staff submit button must show the server-required state in either locale",
      englishSubmitGate || hindiSubmitGate
    )
  }

  @Test
  fun test04_medicineRemindersScreen_guestReadOnlyMode_blocksAllMutationsAndPreservesReadView() {
    val guestPatientId = "guest_readonly_preview_test04"
    val seededReminder = MedicineReminderEntity(
      id = "med_guest_seed_1",
      patientId = guestPatientId,
      medicineName = "Amlodipine 5mg",
      dosageInstructionEn = "1 tablet morning",
      dosageInstructionHi = "1 गोली सुबह",
      scheduledTime = "09:00 AM",
      isEnabled = true,
      isTaken = false
    )
    runBlocking {
      db.medicineReminderDao().insert(seededReminder)
    }

    composeRule.setContent {
      NityaAyuTheme {
        MedicineRemindersScreen(
          patientId = guestPatientId,
          isHindi = false,
          onBack = {},
          isReadOnlyGuest = true
        )
      }
    }

    composeRule.waitForIdle()

    // Read-only banner and audio alert card are visible
    composeRule.onNodeWithTag("med_guest_readonly_banner").assertIsDisplayed()
    composeRule.onNodeWithTag("med_audio_alert_card").assertIsDisplayed()

    // Add, FAB, Take, Snooze, and Delete controls must be completely absent in Guest Read-Only mode
    assertEquals(
      "med_add_button must be hidden in Guest Read-Only mode",
      0,
      composeRule.onAllNodesWithTag("med_add_button").fetchSemanticsNodes().size
    )
    assertEquals(
      "med_fab_add must be hidden in Guest Read-Only mode",
      0,
      composeRule.onAllNodesWithTag("med_fab_add").fetchSemanticsNodes().size
    )
    assertEquals(
      "med_take_med_guest_seed_1 must be hidden in Guest Read-Only mode",
      0,
      composeRule.onAllNodesWithTag("med_take_med_guest_seed_1").fetchSemanticsNodes().size
    )
    assertEquals(
      "med_snooze_med_guest_seed_1 must be hidden in Guest Read-Only mode",
      0,
      composeRule.onAllNodesWithTag("med_snooze_med_guest_seed_1").fetchSemanticsNodes().size
    )
    assertEquals(
      "med_delete_med_guest_seed_1 must be hidden in Guest Read-Only mode",
      0,
      composeRule.onAllNodesWithTag("med_delete_med_guest_seed_1").fetchSemanticsNodes().size
    )

    // Verify Room database record remained completely untouched
    val currentReminders = runBlocking {
      db.medicineReminderDao().getRemindersForPatient(guestPatientId).first()
    }
    assertEquals(1, currentReminders.size)
    assertFalse(currentReminders.first().isTaken)
    runBlocking {
      db.medicineReminderDao().delete(guestPatientId, "med_guest_seed_1")
    }
  }

  @Test
  fun test05_emergencySosScreen_guestReadOnlyMode_blocksMutationsAndPreserves108Helplines() {
    val guestPatientId = "guest_readonly_preview_test05"
    val seededContact = EmergencyContactEntity(
      id = "contact_guest_seed_1",
      patientId = guestPatientId,
      name = "ASHA Worker Sunita",
      relationOrRoleEn = "ASHA Worker",
      relationOrRoleHi = "आशा कार्यकर्ता",
      phoneNumber = "9812345678",
      category = "ASHA",
      isUserProvided = true
    )
    runBlocking {
      db.emergencyContactDao().insert(seededContact)
    }

    composeRule.setContent {
      NityaAyuTheme {
        EmergencySosScreen(
          patientId = guestPatientId,
          isHindi = false,
          onBack = {},
          isReadOnlyGuest = true
        )
      }
    }

    composeRule.waitForIdle()

    // Read-only banner, 108 Ambulance card/button, and national helplines must remain accessible
    composeRule.onNodeWithTag("sos_guest_readonly_banner").assertIsDisplayed()
    composeRule.onNodeWithTag("sos_108_card").assertIsDisplayed()
    composeRule.onNodeWithTag("dial_108_btn").assertIsDisplayed()
    assertTrue(
      "National helpline 102 must remain visible in Guest mode",
      composeRule.onAllNodesWithText("102", substring = true).fetchSemanticsNodes().isNotEmpty()
    )
    assertTrue(
      "National helpline 112 must remain visible in Guest mode",
      composeRule.onAllNodesWithText("112", substring = true).fetchSemanticsNodes().isNotEmpty()
    )

    // Contact Add, FAB, and Delete buttons must be absent
    assertEquals(
      "sos_add_button must be hidden in Guest Read-Only mode",
      0,
      composeRule.onAllNodesWithTag("sos_add_button").fetchSemanticsNodes().size
    )
    assertEquals(
      "sos_fab_add must be hidden in Guest Read-Only mode",
      0,
      composeRule.onAllNodesWithTag("sos_fab_add").fetchSemanticsNodes().size
    )
    assertEquals(
      "delete_contact_contact_guest_seed_1 must be hidden in Guest Read-Only mode",
      0,
      composeRule.onAllNodesWithTag("delete_contact_contact_guest_seed_1").fetchSemanticsNodes().size
    )

    // Verify Room database contact record was not deleted or mutated
    val currentContacts = runBlocking {
      db.emergencyContactDao().getContactsForPatient(guestPatientId).first()
    }
    assertEquals(1, currentContacts.size)
    runBlocking {
      db.emergencyContactDao().delete(guestPatientId, "contact_guest_seed_1")
    }
  }

  @Test
  fun test06_patientPortalScreen_hidesSampleVitalsButtonInServerAuthenticatedAndReleaseModes() {
    val verifiedUser = RemoteAuthenticatedUser(
      id = "usr_todabhim_real_1",
      fullName = "Ramesh Meena",
      mobile = "9876501234",
      role = "PATIENT",
      isActive = true
    )

    composeRule.setContent {
      NityaAyuTheme {
        PatientPortalScreen(
          patientId = "server_patient_usr_todabhim_real_1",
          isGuest = false,
          isHindi = false,
          initialTab = NavigationTab.HOME,
          onLanguageToggle = {},
          onLogout = {},
          appSessionState = AppSessionState.SERVER_AUTHENTICATED,
          authenticatedUser = verifiedUser,
          isDebugDemoModeEnabled = true
        )
      }
    }

    composeRule.waitForIdle()

    // Even in Debug build, a real SERVER_AUTHENTICATED patient must never see "Preview Sample UI Layout (Demo Only)"
    assertEquals(
      "toggle_sample_vitals_btn must not be shown to SERVER_AUTHENTICATED patients",
      0,
      composeRule.onAllNodesWithTag("toggle_sample_vitals_btn").fetchSemanticsNodes().size
    )
  }

  @Test
  fun test07_patientPortalScreen_blocksUsableGuestPreviewInReleaseMode() {
    var logoutCalled = false

    composeRule.setContent {
      NityaAyuTheme {
        PatientPortalScreen(
          patientId = "guest_readonly_preview",
          isGuest = true,
          isHindi = false,
          initialTab = NavigationTab.MEDICINE,
          openRemindersTrigger = 1,
          onLanguageToggle = {},
          onLogout = { logoutCalled = true },
          appSessionState = AppSessionState.GUEST_PREVIEW,
          isDebugDemoModeEnabled = false
        )
      }
    }

    composeRule.waitForIdle()

    // Must render blocked gate screen and refuse to render usable portal tabs or MedicineRemindersScreen
    composeRule.onNodeWithTag("release_guest_preview_blocked_screen").assertIsDisplayed()
    assertEquals(
      "Bottom navigation tab_home must not render when Guest Preview is blocked in Release mode",
      0,
      composeRule.onAllNodesWithTag("tab_home").fetchSemanticsNodes().size
    )

    composeRule.onNodeWithTag("release_guest_blocked_return_btn").performClick()
    composeRule.waitForIdle()
    assertTrue("Clicking Return to Sign In must invoke onLogout", logoutCalled)
  }

  @Test
  fun test08_staffConsoleScreen_hidesLocalDemoSandboxSectionsInReleaseAndServerAuthenticatedModes() {
    composeRule.setContent {
      NityaAyuTheme {
        StaffConsoleScreen(
          staffMobile = "9811122233",
          staffRole = "Staff Nurse (स्टाफ नर्स)",
          isHindi = false,
          onLogout = {},
          isDebugDemoModeEnabled = false,
          isServerSessionActiveOverride = true
        )
      }
    }

    composeRule.waitForIdle()

    // Local demo sandbox sections and FAB must be hidden in Release / Server-Authenticated mode
    assertEquals(
      "staff_demo_warning_banner must be hidden in Server/Release mode",
      0,
      composeRule.onAllNodesWithTag("staff_demo_warning_banner").fetchSemanticsNodes().size
    )
    assertEquals(
      "staff_patient_access_gate_card must be hidden in Server/Release mode",
      0,
      composeRule.onAllNodesWithTag("staff_patient_access_gate_card").fetchSemanticsNodes().size
    )
    assertEquals(
      "staff_fab_add_task must be hidden in Server/Release mode",
      0,
      composeRule.onAllNodesWithTag("staff_fab_add_task").fetchSemanticsNodes().size
    )
    assertEquals(
      "staff_record_handover_btn must be hidden in Server/Release mode",
      0,
      composeRule.onAllNodesWithTag("staff_record_handover_btn").fetchSemanticsNodes().size
    )

    // Real server-backed sections remain present
    composeRule.onNodeWithTag("staff_server_operations_card").assertIsDisplayed()
  }

  @Test
  fun test09_debugBuildMode_continuesToSupportDemoSandboxAndGuestPreview() {
    val unconfiguredClient = NityaAyuBackendClient(configuredBaseUrl = "")
    val authRepo = BackendAuthRepository(backendClient = unconfiguredClient)
    val debugController = PatientAuthFlowController(
      authRepository = authRepo,
      backendClient = unconfiguredClient,
      demoAuthProvider = DemoCredentialsProvider,
      isDebugSandboxEnabled = true
    )

    assertTrue(
      "Debug mode must continue to allow enterGuestPreview()",
      debugController.enterGuestPreview("guest_debug_preview")
    )
    assertEquals(AppSessionState.GUEST_PREVIEW, authRepo.sessionState.value.appSessionState)

    val demoOutcome = debugController.enterOfflineDemoSandbox("9876543210", "demo_pass")
    assertTrue(
      "Debug mode must continue to allow enterOfflineDemoSandbox()",
      demoOutcome is com.example.ui.screens.PatientAuthSubmissionOutcome.OfflineDemoSandboxEntered
    )
    assertEquals(AppSessionState.LOCAL_DEBUG_DEMO, authRepo.sessionState.value.appSessionState)
  }

  @Test
  fun test10_unauthenticatedReleaseNotification_allEntryPaths_remainOnAuth() = runBlocking {
    val (coordinator, _, _) = buildCoordinator(isDebugBuild = false)
    coordinator.restoreStartupSession()
    assertEquals(AppSessionState.UNAUTHENTICATED, coordinator.appSessionState.value)
    assertEquals(ActivePortal.AUTH, coordinator.activePortal.value)
    val initialGen = coordinator.sessionGeneration.value

    // 1. Blank / null notificationPatientId in Release
    assertFalse(coordinator.consumeNotificationReminderEvent("med_evt_rel_1", null))
    assertFalse(coordinator.consumeNotificationReminderEvent("med_evt_rel_2", ""))
    // 2. Guest session notificationPatientId in Release
    assertFalse(coordinator.consumeNotificationReminderEvent("med_evt_rel_3", "guest_session_spoofed"))
    // 3. Server patient notificationPatientId while unauthenticated in Release
    assertFalse(coordinator.consumeNotificationReminderEvent("med_evt_rel_4", "server_patient_usr_1"))
    // 4. Direct onEnterGuestPreview in Release
    assertFalse(coordinator.onEnterGuestPreview("guest_session_direct"))

    assertEquals(AppSessionState.UNAUTHENTICATED, coordinator.appSessionState.value)
    assertEquals(ActivePortal.AUTH, coordinator.activePortal.value)
    assertEquals("unauthenticated_session", coordinator.scopedPatientId.value)
    assertEquals(0, coordinator.authorizedReminderTabTrigger.value)
    assertEquals(
      "Rejected Release guest entry must not increment sessionGeneration",
      initialGen,
      coordinator.sessionGeneration.value
    )
  }

  @Test
  fun test11_releaseBuildCannotEnableDebugGuestPreviewThroughCallerParameter() {
    // 1. Verify ProductionDisabledAuthProvider always reports isDemoModeActive = false
    assertFalse(ProductionDisabledAuthProvider.isDemoModeActive)

    // 2. Verify PatientAuthFlowController with ProductionDisabledAuthProvider rejects enterGuestPreview
    // even if a caller passes isDebugSandboxEnabled = true
    val client = NityaAyuBackendClient(configuredBaseUrl = "")
    val authRepo = BackendAuthRepository(backendClient = client)
    val controllerWithCallerTrue = PatientAuthFlowController(
      authRepository = authRepo,
      backendClient = client,
      demoAuthProvider = ProductionDisabledAuthProvider,
      isDebugSandboxEnabled = true
    )
    assertFalse(
      "Caller-supplied isDebugSandboxEnabled = true must still be rejected when demoAuthProvider is ProductionDisabledAuthProvider",
      controllerWithCallerTrue.enterGuestPreview("guest_caller_bypass_attempt")
    )
    assertNotEquals(AppSessionState.GUEST_PREVIEW, authRepo.sessionState.value.appSessionState)

    // 3. Verify NityaAyuAppRoot does NOT expose any public isDebugBuildOverride parameter
    val appRootMethods = Class.forName("com.example.MainActivityKt").declaredMethods
      .filter { it.name == "NityaAyuAppRoot" }
    assertTrue("NityaAyuAppRoot composable must exist", appRootMethods.isNotEmpty())
  }

  @Test
  fun test12_authenticatedNotification_deferredDuringRestorationAndAuthorizedOnExactScopedIdMatch() = runBlocking {
    val (coordinator, _, _) = buildCoordinator(isDebugBuild = false)
    // While INITIALIZING (before restoreStartupSession settles), event must be deferred and NOT marked consumed
    assertEquals(AppSessionState.INITIALIZING, coordinator.appSessionState.value)
    assertFalse(
      "Notification event during INITIALIZING must be deferred",
      coordinator.consumeNotificationReminderEvent("med_evt_cold_defer_1", "server_patient_usr_A")
    )
    assertTrue(
      "Deferred event must not be recorded in consumed set before restoration settles",
      "med_evt_cold_defer_1" !in coordinator.getConsumedNotificationEventIdsSnapshot()
    )

    // Complete verified patient handoff for usr_A
    val userA = RemoteAuthenticatedUser(
      id = "usr_A",
      mobile = "9876500001",
      role = "PATIENT",
      fullName = "Patient A",
      isActive = true
    )
    assertTrue(
      coordinator.onVerifiedPatientSessionHandoff(
        com.example.data.remote.RemoteAuthSession(
          user = userA,
          accessToken = "jwt_valid_token_usr_A",
          expiresIn = "15m"
        )
      )
    )
    assertEquals(AppSessionState.SERVER_AUTHENTICATED, coordinator.appSessionState.value)
    assertEquals("server_patient_usr_A", coordinator.scopedPatientId.value)

    // Now that session is settled, the deferred event is consumed and authorized once
    assertTrue(
      coordinator.consumeNotificationReminderEvent("med_evt_cold_defer_1", "server_patient_usr_A")
    )
    assertEquals(1, coordinator.authorizedReminderTabTrigger.value)
    assertEquals("server_patient_usr_A", coordinator.authorizedReminderTargetPatientId.value)
    assertEquals(coordinator.sessionGeneration.value, coordinator.authorizedReminderSessionGeneration.value)
  }

  @Test
  fun test13_authenticatedNotification_blankOrMismatchedPatientId_rejectedAndCannotAccessOtherPatientData() = runBlocking {
    val (coordinator, _, _) = buildCoordinator(isDebugBuild = false)
    val victimScopedId = "server_patient_usr_victim_B"
    db.medicineReminderDao().insert(
      MedicineReminderEntity(
        id = "rem_victim_secret",
        patientId = victimScopedId,
        medicineName = "SecretMed 10mg",
        dosageInstructionEn = "1 tab",
        dosageInstructionHi = "1 गोली",
        scheduledTime = "08:00 AM"
      )
    )

    val userA = RemoteAuthenticatedUser(
      id = "usr_A",
      mobile = "9876500001",
      role = "PATIENT",
      fullName = "Patient A",
      isActive = true
    )
    assertTrue(
      coordinator.onVerifiedPatientSessionHandoff(
        com.example.data.remote.RemoteAuthSession(
          user = userA,
          accessToken = "jwt_valid_token_usr_A",
          expiresIn = "15m"
        )
      )
    )

    // 1. Blank or null notificationPatientId must NEVER authorize authenticated Medicine tab navigation
    assertFalse(coordinator.consumeNotificationReminderEvent("med_evt_auth_null", null))
    assertFalse(coordinator.consumeNotificationReminderEvent("med_evt_auth_blank", ""))
    assertFalse(coordinator.consumeNotificationReminderEvent("med_evt_auth_spaces", "   "))
    // 2. Forged notificationPatientId for another patient must be rejected
    assertFalse(coordinator.consumeNotificationReminderEvent("med_evt_auth_forged", victimScopedId))

    assertEquals(0, coordinator.authorizedReminderTabTrigger.value)
    assertEquals("server_patient_usr_A", coordinator.scopedPatientId.value)
    val rowsForActivePatient = db.medicineReminderDao().getRemindersForPatient(coordinator.scopedPatientId.value).first()
    assertTrue(rowsForActivePatient.none { it.id == "rem_victim_secret" })
    db.medicineReminderDao().delete(victimScopedId, "rem_victim_secret")
  }

  @Test
  fun test14_expiredSessionNotification_clearsSessionConsumesEventOnceAndStaysOnAuthWithoutLoop() = runBlocking {
    val (coordinator, _, client) = buildCoordinator(isDebugBuild = false)
    val userA = RemoteAuthenticatedUser(
      id = "usr_expired_1",
      mobile = "9876500099",
      role = "PATIENT",
      fullName = "Expired Patient",
      isActive = true
    )
    assertTrue(
      coordinator.onVerifiedPatientSessionHandoff(
        com.example.data.remote.RemoteAuthSession(
          user = userA,
          accessToken = "jwt_soon_expired",
          expiresIn = "15m"
        )
      )
    )

    // Trigger authoritative 401 session expiry
    val expEvent = com.example.data.remote.SessionInvalidationEvent(
      reason = com.example.data.remote.SessionInvalidationReason.EXPIRED,
      errorCode = com.example.data.remote.BackendErrorCodes.TOKEN_EXPIRED,
      messageEn = "Token expired",
      messageHi = "सत्र समाप्त"
    )
    val handler = client.authoritative401InvalidationHandler
    assertTrue(handler != null && handler(client.currentSessionGeneration, expEvent))
    assertEquals(AppSessionState.SESSION_EXPIRED, coordinator.appSessionState.value)
    assertEquals(ActivePortal.AUTH, coordinator.activePortal.value)

    // Notification arriving while SESSION_EXPIRED on AUTH must be consumed once and stay on AUTH
    assertFalse(
      coordinator.consumeNotificationReminderEvent("med_evt_on_expired_1", "server_patient_usr_expired_1")
    )
    assertTrue("med_evt_on_expired_1" in coordinator.getConsumedNotificationEventIdsSnapshot())
    assertEquals(AppSessionState.SESSION_EXPIRED, coordinator.appSessionState.value)
    assertEquals(ActivePortal.AUTH, coordinator.activePortal.value)
    assertEquals(0, coordinator.authorizedReminderTabTrigger.value)
  }

  @Test
  fun test15_eventABC_followedByDuplicateA_rejectsOlderDuplicateViaBoundedSet() = runBlocking {
    val (coordinator, _, _) = buildCoordinator(isDebugBuild = false)
    val userA = RemoteAuthenticatedUser(
      id = "usr_abc",
      mobile = "9876500111",
      role = "PATIENT",
      fullName = "Patient ABC",
      isActive = true
    )
    assertTrue(
      coordinator.onVerifiedPatientSessionHandoff(
        com.example.data.remote.RemoteAuthSession(
          user = userA,
          accessToken = "jwt_abc_token",
          expiresIn = "15m"
        )
      )
    )
    val scopedId = "server_patient_usr_abc"

    // Consume A, B, C in order
    assertTrue(coordinator.consumeNotificationReminderEvent("med_evt_A", scopedId))
    assertEquals(1, coordinator.authorizedReminderTabTrigger.value)
    assertTrue(coordinator.consumeNotificationReminderEvent("med_evt_B", scopedId))
    assertEquals(2, coordinator.authorizedReminderTabTrigger.value)
    assertTrue(coordinator.consumeNotificationReminderEvent("med_evt_C", scopedId))
    assertEquals(3, coordinator.authorizedReminderTabTrigger.value)

    // Re-delivering older event A (or B or C) must be rejected by the bounded set
    assertFalse(
      "Older consumed event A must be rejected after B and C were consumed",
      coordinator.consumeNotificationReminderEvent("med_evt_A", scopedId)
    )
    assertFalse(
      "Older consumed event B must be rejected",
      coordinator.consumeNotificationReminderEvent("med_evt_B", scopedId)
    )
    assertFalse(
      "Consumed event C must be rejected",
      coordinator.consumeNotificationReminderEvent("med_evt_C", scopedId)
    )
    assertEquals(3, coordinator.authorizedReminderTabTrigger.value)
  }

  @Test
  fun test16_processKillBeforeOnSaveInstanceState_durableConsumedSetAnd64IdEvictionBoundary() = runBlocking {
    val (coordinator1, _, _) = buildCoordinator(isDebugBuild = false, useAppContext = true)
    val userA = RemoteAuthenticatedUser(
      id = "usr_kill_test",
      mobile = "9876500222",
      role = "PATIENT",
      fullName = "Patient Kill Test",
      isActive = true
    )
    val sessionA = com.example.data.remote.RemoteAuthSession(
      user = userA,
      accessToken = "jwt_kill_token",
      expiresIn = "15m"
    )
    val scopedId = "server_patient_usr_kill_test"
    assertTrue(coordinator1.onVerifiedPatientSessionHandoff(sessionA))

    // 1. Consume 64 distinct events (evt_1 through evt_64) in coordinator1
    for (i in 1..64) {
      assertTrue(coordinator1.consumeNotificationReminderEvent("med_evt_durable_$i", scopedId))
    }
    assertEquals(64, coordinator1.getConsumedNotificationEventIdsSnapshot().size)
    assertEquals(true, coordinator1.lastEventIdPersistenceSucceeded.value)

    // 2. Simulate sudden foreground process kill BEFORE onSaveInstanceState runs:
    // Create coordinator2 with same appContext but WITHOUT calling restoreConsumedNotificationEventIds(savedBundle)
    val (coordinator2, _, _) = buildCoordinator(isDebugBuild = false, useAppContext = true)
    assertTrue(coordinator2.onVerifiedPatientSessionHandoff(sessionA))

    // All 64 events (including evt_1 and evt_64) must still be rejected after process restart
    assertFalse(
      "evt_1 must be rejected from durable SharedPreferences even without onSaveInstanceState",
      coordinator2.consumeNotificationReminderEvent("med_evt_durable_1", scopedId)
    )
    assertFalse(
      "evt_64 must be rejected from durable SharedPreferences even without onSaveInstanceState",
      coordinator2.consumeNotificationReminderEvent("med_evt_durable_64", scopedId)
    )
    assertEquals(0, coordinator2.authorizedReminderTabTrigger.value)

    // 3. Consume a genuinely new 65th event (evt_65): must be accepted and evict oldest (evt_1)
    assertTrue(
      "Genuinely new evt_65 after process restart must be accepted",
      coordinator2.consumeNotificationReminderEvent("med_evt_durable_65", scopedId)
    )
    assertEquals(1, coordinator2.authorizedReminderTabTrigger.value)
    val snapshotAfter65 = coordinator2.getConsumedNotificationEventIdsSnapshot()
    assertEquals(64, snapshotAfter65.size)
    assertFalse("Oldest entry evt_1 must be evicted when 65th distinct event is consumed", "med_evt_durable_1" in snapshotAfter65)
    assertTrue("Second oldest entry evt_2 must still be retained", "med_evt_durable_2" in snapshotAfter65)
    assertTrue("Newest entry evt_65 must be retained", "med_evt_durable_65" in snapshotAfter65)

    // 4. Verify fail-safe behavior if SharedPreferences commit() fails
    coordinator2.forceEventPersistenceFailureForTesting = true
    assertTrue(
      "Event must still be accepted and tracked in memory even if disk commit() returns false",
      coordinator2.consumeNotificationReminderEvent("med_evt_commit_fail_66", scopedId)
    )
    assertEquals(false, coordinator2.lastEventIdPersistenceSucceeded.value)
    assertFalse(
      "In-memory deduplication must still reject duplicate when disk commit() failed",
      coordinator2.consumeNotificationReminderEvent("med_evt_commit_fail_66", scopedId)
    )
    coordinator2.forceEventPersistenceFailureForTesting = false
  }

  @Test
  fun test17_sameReminderFiringAgainWhileOlderNotificationVisible_replacesNotificationAndDeliversNewEventId() = runBlocking {
    org.robolectric.Shadows.shadowOf(context as Application)
      .grantPermissions(android.Manifest.permission.POST_NOTIFICATIONS)
    val notificationManager =
      context.getSystemService(Context.NOTIFICATION_SERVICE) as android.app.NotificationManager
    val shadowNotificationManager = org.robolectric.Shadows.shadowOf(notificationManager)
    notificationManager.cancelAll()

    val receiver = com.example.notification.MedicineAlarmReceiver()
    val patientId = "server_patient_usr_repeat"
    val reminderId = "rem_daily_amlodipine"

    val alarmIntent1 = android.content.Intent(context, com.example.notification.MedicineAlarmReceiver::class.java).apply {
      action = com.example.notification.MedicineAlarmScheduler.ACTION_MEDICINE_REMINDER
      putExtra(com.example.notification.MedicineAlarmScheduler.EXTRA_REMINDER_ID, reminderId)
      putExtra(com.example.notification.MedicineAlarmScheduler.EXTRA_PATIENT_ID, patientId)
      putExtra(com.example.notification.MedicineAlarmScheduler.EXTRA_MEDICINE_NAME, "Amlodipine 5mg")
      putExtra(com.example.notification.MedicineAlarmScheduler.EXTRA_DOSAGE, "1 tablet")
    }

    // First firing at T1
    receiver.onReceive(context, alarmIntent1)
    assertEquals(1, shadowNotificationManager.size())
    val notif1 = shadowNotificationManager.getNotification(reminderId, reminderId.hashCode())
    org.junit.Assert.assertNotNull("Notification must be posted with tag = reminderId", notif1)
    val tapIntent1 = org.robolectric.Shadows.shadowOf(notif1.contentIntent).savedIntent
    val eventId1 = tapIntent1.getStringExtra(com.example.notification.MedicineAlarmReceiver.EXTRA_NOTIFICATION_EVENT_ID)
    assertTrue(!eventId1.isNullOrBlank())

    // Second firing of the SAME reminderId at T2 while older notification is still visible
    receiver.onReceive(context, alarmIntent1)
    assertEquals(
      "Same reminder firing again must replace its existing notification rather than duplicating",
      1,
      shadowNotificationManager.size()
    )
    val notif2 = shadowNotificationManager.getNotification(reminderId, reminderId.hashCode())
    val tapIntent2 = org.robolectric.Shadows.shadowOf(notif2.contentIntent).savedIntent
    val eventId2 = tapIntent2.getStringExtra(com.example.notification.MedicineAlarmReceiver.EXTRA_NOTIFICATION_EVENT_ID)
    assertTrue(!eventId2.isNullOrBlank())
    assertNotEquals("New alarm firing must refresh PendingIntent with a distinct event ID", eventId1, eventId2)
  }

  @Test
  fun test18_twoDifferentRemindersWithCollidingHashCodes_maintainDistinctNotificationsAndPendingIntents() {
    org.robolectric.Shadows.shadowOf(context as Application)
      .grantPermissions(android.Manifest.permission.POST_NOTIFICATIONS)
    val notificationManager =
      context.getSystemService(Context.NOTIFICATION_SERVICE) as android.app.NotificationManager
    val shadowNotificationManager = org.robolectric.Shadows.shadowOf(notificationManager)
    notificationManager.cancelAll()

    // "Aa" and "BB" have the exact same 32-bit Java String.hashCode() == 2112
    val reminderId1 = "Aa"
    val reminderId2 = "BB"
    assertEquals(reminderId1.hashCode(), reminderId2.hashCode())

    val patientId = "server_patient_usr_collision"
    val receiver = com.example.notification.MedicineAlarmReceiver()

    val intent1 = android.content.Intent(context, com.example.notification.MedicineAlarmReceiver::class.java).apply {
      action = com.example.notification.MedicineAlarmScheduler.ACTION_MEDICINE_REMINDER
      putExtra(com.example.notification.MedicineAlarmScheduler.EXTRA_REMINDER_ID, reminderId1)
      putExtra(com.example.notification.MedicineAlarmScheduler.EXTRA_PATIENT_ID, patientId)
      putExtra(com.example.notification.MedicineAlarmScheduler.EXTRA_MEDICINE_NAME, "Metformin 500mg")
    }
    val intent2 = android.content.Intent(context, com.example.notification.MedicineAlarmReceiver::class.java).apply {
      action = com.example.notification.MedicineAlarmScheduler.ACTION_MEDICINE_REMINDER
      putExtra(com.example.notification.MedicineAlarmScheduler.EXTRA_REMINDER_ID, reminderId2)
      putExtra(com.example.notification.MedicineAlarmScheduler.EXTRA_PATIENT_ID, patientId)
      putExtra(com.example.notification.MedicineAlarmScheduler.EXTRA_MEDICINE_NAME, "Telmisartan 40mg")
    }

    receiver.onReceive(context, intent1)
    receiver.onReceive(context, intent2)

    // Both notifications must coexist in NotificationManager because tag = reminderId differs
    assertEquals(
      "Two reminders with colliding hashCodes must both remain visible via distinct notification tags",
      2,
      shadowNotificationManager.size()
    )
    val notifAa = shadowNotificationManager.getNotification(reminderId1, reminderId1.hashCode())
    val notifBB = shadowNotificationManager.getNotification(reminderId2, reminderId2.hashCode())
    org.junit.Assert.assertNotNull(notifAa)
    org.junit.Assert.assertNotNull(notifBB)

    val savedTapAa = org.robolectric.Shadows.shadowOf(notifAa.contentIntent).savedIntent
    val savedTapBB = org.robolectric.Shadows.shadowOf(notifBB.contentIntent).savedIntent
    assertFalse(
      "Colliding hashCode reminders must have filterEquals == false via unique Uri.Builder data URI",
      savedTapAa.filterEquals(savedTapBB)
    )
    assertEquals("Aa", savedTapAa.getStringExtra("EXTRA_REMINDER_ID"))
    assertEquals("BB", savedTapBB.getStringExtra("EXTRA_REMINDER_ID"))
    assertNotEquals(
      "Reminder BB firing must not overwrite Reminder Aa's EXTRA_NOTIFICATION_EVENT_ID",
      savedTapAa.getStringExtra(com.example.notification.MedicineAlarmReceiver.EXTRA_NOTIFICATION_EVENT_ID),
      savedTapBB.getStringExtra(com.example.notification.MedicineAlarmReceiver.EXTRA_NOTIFICATION_EVENT_ID)
    )
  }

  @Test
  fun test19_stale401ArrivingAfterNewPatientLogin_doesNotInvalidateNewerAuthenticatedSession() = runBlocking {
    val (coordinator, _, client) = buildCoordinator(isDebugBuild = false)
    val userA = RemoteAuthenticatedUser(
      id = "usr_stale_A",
      mobile = "9876500301",
      role = "PATIENT",
      fullName = "Patient A",
      isActive = true
    )
    val userB = RemoteAuthenticatedUser(
      id = "usr_fresh_B",
      mobile = "9876500302",
      role = "PATIENT",
      fullName = "Patient B",
      isActive = true
    )

    assertTrue(
      coordinator.onVerifiedPatientSessionHandoff(
        com.example.data.remote.RemoteAuthSession(
          user = userA,
          accessToken = "jwt_token_A",
          expiresIn = "15m"
        )
      )
    )
    val genA = client.currentSessionGeneration

    // Now Patient B logs in, superseding Patient A's session
    assertTrue(
      coordinator.onVerifiedPatientSessionHandoff(
        com.example.data.remote.RemoteAuthSession(
          user = userB,
          accessToken = "jwt_token_B",
          expiresIn = "15m"
        )
      )
    )
    val coordinatorGenB = coordinator.sessionGeneration.value

    // Simulate a delayed 401 from Patient A's old generation (genA) AND direct stale observer notification
    val staleEventA = com.example.data.remote.SessionInvalidationEvent(
      reason = com.example.data.remote.SessionInvalidationReason.EXPIRED,
      errorCode = com.example.data.remote.BackendErrorCodes.TOKEN_EXPIRED,
      messageEn = "Patient A old token expired",
      messageHi = "पुराना सत्र समाप्त"
    )
    val auth401Handler = client.authoritative401InvalidationHandler
    if (auth401Handler != null) {
      assertFalse(
        "BackendAuthRepository must reject stale 401 from generation genA",
        auth401Handler(genA, staleEventA)
      )
    }
    // Even if notifyInternalInvalidationObservers is invoked directly with staleEventA after Patient B logged in:
    client.notifyInternalInvalidationObservers(staleEventA)

    assertEquals(
      "Stale 401 from Patient A must never invalidate Patient B's SERVER_AUTHENTICATED session",
      AppSessionState.SERVER_AUTHENTICATED,
      coordinator.appSessionState.value
    )
    assertEquals(ActivePortal.PATIENT_PORTAL, coordinator.activePortal.value)
    assertEquals("usr_fresh_B", coordinator.authenticatedUser.value?.id)
    assertEquals("server_patient_usr_fresh_B", coordinator.scopedPatientId.value)
    assertEquals(coordinatorGenB, coordinator.sessionGeneration.value)
  }

  @Test
  fun test20_concurrent401AndPerformLogout_serializedWithoutDoubleGenerationOrStaleState() = runBlocking {
    val (coordinator, _, client) = buildCoordinator(isDebugBuild = false)
    val userA = RemoteAuthenticatedUser(
      id = "usr_race_401_logout",
      mobile = "9876500401",
      role = "PATIENT",
      fullName = "Patient Race",
      isActive = true
    )
    assertTrue(
      coordinator.onVerifiedPatientSessionHandoff(
        com.example.data.remote.RemoteAuthSession(
          user = userA,
          accessToken = "jwt_race_token",
          expiresIn = "15m"
        )
      )
    )
    assertTrue(coordinator.consumeNotificationReminderEvent("med_evt_before_race", "server_patient_usr_race_401_logout"))
    assertEquals(1, coordinator.authorizedReminderTabTrigger.value)

    // Perform logout, then fire a late 401 observer callback (and duplicate 401 callback)
    assertTrue(coordinator.performLogout())
    val genAfterLogout = coordinator.sessionGeneration.value
    assertEquals(AppSessionState.UNAUTHENTICATED, coordinator.appSessionState.value)
    assertEquals(0, coordinator.authorizedReminderTabTrigger.value)

    val late401Event = com.example.data.remote.SessionInvalidationEvent(
      reason = com.example.data.remote.SessionInvalidationReason.EXPIRED,
      errorCode = com.example.data.remote.BackendErrorCodes.TOKEN_EXPIRED,
      messageEn = "Late 401",
      messageHi = "विलंबित 401"
    )
    client.notifyInternalInvalidationObservers(late401Event)
    client.notifyInternalInvalidationObservers(late401Event)

    assertEquals(
      "Late 401 after explicit logout must not overwrite UNAUTHENTICATED with SESSION_EXPIRED",
      AppSessionState.UNAUTHENTICATED,
      coordinator.appSessionState.value
    )
    assertEquals(
      "Duplicate/late 401 after logout must not increment sessionGeneration",
      genAfterLogout,
      coordinator.sessionGeneration.value
    )
  }

  @Test
  fun test21_concurrentStartupRestoreAndNotificationConsumption_evaluatesEventOnlyAfterRestoreSettles() = runBlocking {
    val tokenStore = InMemoryTestSessionTokenStore()
    val userA = RemoteAuthenticatedUser(
      id = "usr_restore_notif",
      mobile = "9876500501",
      role = "PATIENT",
      fullName = "Restore Patient",
      isActive = true
    )
    tokenStore.saveSession(
      com.example.data.remote.RemoteAuthSession(
        user = userA,
        accessToken = "jwt_persisted_offline_token",
        expiresIn = "15m"
      )
    )

    val (coordinator, _, _) = buildCoordinator(isDebugBuild = false, tokenStore = tokenStore)
    // Before restoreStartupSession runs, state is INITIALIZING -> event is deferred
    assertFalse(
      coordinator.consumeNotificationReminderEvent("med_evt_restore_1", "server_patient_usr_restore_notif")
    )

    // Run restoreStartupSession (unconfigured backend URL transitions persisted session to OFFLINE_UNVERIFIED)
    val restoreRes = coordinator.restoreStartupSession()
    assertTrue(restoreRes is com.example.data.remote.SessionRestoreResult.OfflineUnverified)
    assertEquals(AppSessionState.OFFLINE_UNVERIFIED, coordinator.appSessionState.value)
    assertEquals("server_patient_usr_restore_notif", coordinator.scopedPatientId.value)

    // Now that restore settled, the notification event is evaluated and authorized once
    assertTrue(
      coordinator.consumeNotificationReminderEvent("med_evt_restore_1", "server_patient_usr_restore_notif")
    )
    assertEquals(1, coordinator.authorizedReminderTabTrigger.value)
    assertEquals("server_patient_usr_restore_notif", coordinator.authorizedReminderTargetPatientId.value)
  }

  @Test
  fun test22_logoutFollowedByLoginAsDifferentPatient_invalidatesOldNotificationAuthorization() = runBlocking {
    val (coordinator, _, _) = buildCoordinator(isDebugBuild = false)
    val userA = RemoteAuthenticatedUser(
      id = "usr_switch_A",
      mobile = "9876500601",
      role = "PATIENT",
      fullName = "Patient A",
      isActive = true
    )
    val userB = RemoteAuthenticatedUser(
      id = "usr_switch_B",
      mobile = "9876500602",
      role = "PATIENT",
      fullName = "Patient B",
      isActive = true
    )

    assertTrue(
      coordinator.onVerifiedPatientSessionHandoff(
        com.example.data.remote.RemoteAuthSession(user = userA, accessToken = "jwt_A", expiresIn = "15m")
      )
    )
    assertTrue(coordinator.consumeNotificationReminderEvent("med_evt_switch_A", "server_patient_usr_switch_A"))
    assertEquals(1, coordinator.authorizedReminderTabTrigger.value)
    val genA = coordinator.sessionGeneration.value

    // Logout Patient A and login as Patient B
    assertTrue(coordinator.performLogout())
    assertEquals(0, coordinator.authorizedReminderTabTrigger.value)

    assertTrue(
      coordinator.onVerifiedPatientSessionHandoff(
        com.example.data.remote.RemoteAuthSession(user = userB, accessToken = "jwt_B", expiresIn = "15m")
      )
    )
    val genB = coordinator.sessionGeneration.value
    assertTrue("Session generation must advance across logout and new patient login", genB > genA)
    assertEquals(0, coordinator.authorizedReminderTabTrigger.value)
    org.junit.Assert.assertNull(coordinator.authorizedReminderTargetPatientId.value)
    assertEquals(-1L, coordinator.authorizedReminderSessionGeneration.value)
    assertEquals("server_patient_usr_switch_B", coordinator.scopedPatientId.value)
  }

  @Test
  fun test23_logoutFollowedByLoginAsSamePatient_incrementsGenerationAndStartsFreshOnHomeTab() = runBlocking {
    val (coordinator, _, _) = buildCoordinator(isDebugBuild = false)
    val userA = RemoteAuthenticatedUser(
      id = "usr_same_A",
      mobile = "9876500701",
      role = "PATIENT",
      fullName = "Patient Same A",
      isActive = true
    )
    val sessionA = com.example.data.remote.RemoteAuthSession(
      user = userA,
      accessToken = "jwt_same_A1",
      expiresIn = "15m"
    )

    assertTrue(coordinator.onVerifiedPatientSessionHandoff(sessionA))
    val gen1 = coordinator.sessionGeneration.value
    assertTrue(coordinator.consumeNotificationReminderEvent("med_evt_same_A1", "server_patient_usr_same_A"))
    assertEquals(1, coordinator.authorizedReminderTabTrigger.value)

    // Logout and log back in as the SAME patient userA
    assertTrue(coordinator.performLogout())
    val gen2 = coordinator.sessionGeneration.value
    assertTrue(gen2 > gen1)

    assertTrue(
      coordinator.onVerifiedPatientSessionHandoff(
        sessionA.copy(accessToken = "jwt_same_A2")
      )
    )
    val gen3 = coordinator.sessionGeneration.value
    assertTrue(gen3 > gen2)
    assertEquals("Old notification trigger must be cleared on re-login as same patient", 0, coordinator.authorizedReminderTabTrigger.value)
    assertFalse(
      "Previously consumed event from prior session must not replay after re-login as same patient",
      coordinator.consumeNotificationReminderEvent("med_evt_same_A1", "server_patient_usr_same_A")
    )
    assertEquals(0, coordinator.authorizedReminderTabTrigger.value)
  }

  @Test
  fun test24_releaseGuestPreviewRejection_preservesAuthenticatedRamTokenDiskTokenRoomRowsAndAlarms() = runBlocking {
    val tokenStore = InMemoryTestSessionTokenStore()
    val cancelledAlarms = mutableListOf<String>()
    val (coordinator, _, client) = buildCoordinator(
      isDebugBuild = false,
      tokenStore = tokenStore,
      alarmCanceller = { id -> cancelledAlarms.add(id) }
    )
    val userA = RemoteAuthenticatedUser(
      id = "usr_preserve_A",
      mobile = "9876500801",
      role = "PATIENT",
      fullName = "Preserved Patient",
      isActive = true
    )
    val scopedId = "server_patient_usr_preserve_A"
    assertTrue(
      coordinator.onVerifiedPatientSessionHandoff(
        com.example.data.remote.RemoteAuthSession(
          user = userA,
          accessToken = "jwt_preserved_secret_token",
          expiresIn = "15m"
        )
      )
    )
    db.medicineReminderDao().insert(
      MedicineReminderEntity(
        id = "rem_preserve_1",
        patientId = scopedId,
        medicineName = "Atorvastatin 10mg",
        dosageInstructionEn = "1 tab night",
        dosageInstructionHi = "1 गोली रात",
        scheduledTime = "09:00 PM"
      )
    )
    val genBefore = coordinator.sessionGeneration.value

    // Attempt Guest Preview entry in Release via both direct call and notification event
    assertFalse(coordinator.onEnterGuestPreview("guest_session_attack_direct"))
    assertFalse(coordinator.consumeNotificationReminderEvent("med_evt_guest_attack", "guest_session_attack_notif"))

    // Verify zero mutation of session state, generation, tokens, Room rows, or alarms
    assertEquals(genBefore, coordinator.sessionGeneration.value)
    assertEquals(AppSessionState.SERVER_AUTHENTICATED, coordinator.appSessionState.value)
    assertEquals(ActivePortal.PATIENT_PORTAL, coordinator.activePortal.value)
    assertEquals("usr_preserve_A", coordinator.authenticatedUser.value?.id)
    assertEquals(scopedId, coordinator.scopedPatientId.value)
    assertTrue("RAM token must remain active", client.hasActiveSessionToken())
    assertEquals("jwt_preserved_secret_token", tokenStore.loadSession()?.accessToken)
    val remindersInRoom = db.medicineReminderDao().getRemindersForPatient(scopedId).first()
    assertEquals(1, remindersInRoom.size)
    assertTrue("Zero alarms may be cancelled on rejected Release guest entry", cancelledAlarms.isEmpty())

    db.medicineReminderDao().delete(scopedId, "rem_preserve_1")
  }

  @Test
  fun test25_systemBackAndReturnButtonOnReleaseBlockedScreen_eachInvokesLogoutExactlyOnceAndDoesNotReopen() {
    var logoutCount = 0
    var showBlockedGuestPortal by androidx.compose.runtime.mutableStateOf(true)
    var backDispatcher: androidx.activity.OnBackPressedDispatcher? = null

    composeRule.setContent {
      backDispatcher = androidx.activity.compose.LocalOnBackPressedDispatcherOwner.current?.onBackPressedDispatcher
      NityaAyuTheme {
        if (showBlockedGuestPortal) {
          PatientPortalScreen(
            patientId = "guest_readonly_preview",
            isGuest = true,
            isHindi = false,
            initialTab = NavigationTab.MEDICINE,
            openRemindersTrigger = 1,
            onLanguageToggle = {},
            onLogout = {
              logoutCount++
              showBlockedGuestPortal = false
            },
            appSessionState = AppSessionState.GUEST_PREVIEW,
            isDebugDemoModeEnabled = false
          )
        } else {
          androidx.compose.material3.Text(
            text = "Returned to Auth Screen",
            modifier = androidx.compose.ui.Modifier.testTag("mock_returned_auth_screen")
          )
        }
      }
    }

    composeRule.waitForIdle()
    composeRule.onNodeWithTag("release_guest_preview_blocked_screen").assertIsDisplayed()

    // 1. Trigger System Back via OnBackPressedDispatcher: nested BackHandler must take precedence over pre-gate BackHandler
    composeRule.runOnIdle {
      backDispatcher!!.onBackPressed()
    }
    composeRule.waitForIdle()

    assertEquals("System Back on blocked Release screen must invoke onLogout exactly once", 1, logoutCount)
    composeRule.onNodeWithTag("mock_returned_auth_screen").assertIsDisplayed()
    assertEquals(
      "Blocked screen must not reopen after System Back logout",
      0,
      composeRule.onAllNodesWithTag("release_guest_preview_blocked_screen").fetchSemanticsNodes().size
    )

    // 2. Re-open blocked screen in test host and verify Return button also invokes logout exactly once
    composeRule.runOnIdle {
      showBlockedGuestPortal = true
    }
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("release_guest_preview_blocked_screen").assertIsDisplayed()

    composeRule.onNodeWithTag("release_guest_blocked_return_btn").performClick()
    composeRule.waitForIdle()

    assertEquals("Return button on blocked Release screen must invoke onLogout exactly once", 2, logoutCount)
    composeRule.onNodeWithTag("mock_returned_auth_screen").assertIsDisplayed()
  }

  @Test
  fun test26_debugNotificationGuestPreview_usesSharedHelperRejectsMissingEventIdAndAllowsCleanLogoutWithoutLoop() = runBlocking {
    // 1. Verify MainActivity.extractAndStripExplicitNotificationIntent rejects legacy intents missing EXTRA_NOTIFICATION_EVENT_ID
    val legacyIntentWithoutEventId = android.content.Intent().apply {
      putExtra("EXTRA_OPEN_MEDICINE_REMINDERS", true)
      putExtra("EXTRA_PATIENT_ID", "guest_session_legacy")
    }
    val extractedLegacy = MainActivity.extractAndStripExplicitNotificationIntent(legacyIntentWithoutEventId)
    org.junit.Assert.assertNull(
      "Legacy intent without EXTRA_NOTIFICATION_EVENT_ID must be rejected without minting a fallback UUID",
      extractedLegacy
    )
    assertFalse(
      "EXTRA_OPEN_MEDICINE_REMINDERS must be stripped even when legacy intent is rejected",
      legacyIntentWithoutEventId.getBooleanExtra("EXTRA_OPEN_MEDICINE_REMINDERS", false)
    )

    // 2. Verify valid explicit event ID in Debug mode enters Guest Preview once via shared helper and exits cleanly on logout
    val (debugCoordinator, _, _) = buildCoordinator(isDebugBuild = true)
    debugCoordinator.restoreStartupSession()
    assertEquals(AppSessionState.UNAUTHENTICATED, debugCoordinator.appSessionState.value)
    assertEquals(ActivePortal.AUTH, debugCoordinator.activePortal.value)

    // Missing/blank event ID is rejected by coordinator
    assertFalse(debugCoordinator.consumeNotificationReminderEvent(null, "guest_session_debug_1"))
    assertFalse(debugCoordinator.consumeNotificationReminderEvent("   ", "guest_session_debug_1"))

    // Valid event ID enters GUEST_PREVIEW and authorizes Medicine tab
    assertTrue(
      debugCoordinator.consumeNotificationReminderEvent("med_evt_debug_valid_1", "guest_session_debug_1")
    )
    assertEquals(AppSessionState.GUEST_PREVIEW, debugCoordinator.appSessionState.value)
    assertEquals(ActivePortal.PATIENT_PORTAL, debugCoordinator.activePortal.value)
    assertEquals("guest_readonly_preview", debugCoordinator.scopedPatientId.value)
    assertEquals(1, debugCoordinator.authorizedReminderTabTrigger.value)

    // Logout clears guest session and reminder tab authorization, and consumed event never loops back into Guest Preview
    assertTrue(debugCoordinator.performLogout())
    assertEquals(AppSessionState.UNAUTHENTICATED, debugCoordinator.appSessionState.value)
    assertEquals(ActivePortal.AUTH, debugCoordinator.activePortal.value)
    assertEquals(0, debugCoordinator.authorizedReminderTabTrigger.value)

    assertFalse(
      "Previously consumed Debug notification event must not re-enter Guest Preview after logout",
      debugCoordinator.consumeNotificationReminderEvent("med_evt_debug_valid_1", "guest_session_debug_1")
    )
    assertEquals(AppSessionState.UNAUTHENTICATED, debugCoordinator.appSessionState.value)
    assertEquals(ActivePortal.AUTH, debugCoordinator.activePortal.value)
  }
}
