package com.example

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.*
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.lifecycleScope
import com.example.data.local.GuestSessionCleanupManager
import com.example.data.local.NityaAyuDatabase
import com.example.data.local.dao.CareTaskDao
import com.example.data.local.dao.EmergencyContactDao
import com.example.data.local.dao.MedicineReminderDao
import com.example.data.local.dao.PatientLocalProfileDao
import com.example.data.local.dao.SelfReportedVitalDao
import com.example.data.local.dao.ShiftHandoverDao
import com.example.data.preferences.AppPreferencesRepository
import com.example.data.preferences.AppUserPreferences
import com.example.data.remote.*
import com.example.ui.screens.AuthScreen
import com.example.ui.screens.NavigationTab
import com.example.ui.screens.PatientPortalScreen
import com.example.ui.screens.StaffConsoleScreen
import com.example.ui.theme.NityaAyuTheme
import com.example.ui.theme.TealPrimary
import com.example.ui.theme.TextDark
import com.example.ui.theme.TextMuted
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.util.UUID

enum class ActivePortal {
  AUTH,
  PATIENT_PORTAL,
  STAFF_PORTAL
}

/**
 * Coordinates the Checkpoint 4 Session Restoration State Machine across `MainActivity`,
 * `AuthScreen`, `PatientPortalScreen`, and `HomeCareAndServerSyncSection`.
 *
 * Enforces:
 * 1. Explicit states: `INITIALIZING`, `RESTORING_SESSION`, `SERVER_AUTHENTICATED`,
 *    `UNAUTHENTICATED`, `OFFLINE_UNVERIFIED`, `LOCAL_DEBUG_DEMO`, `GUEST_PREVIEW`,
 *    `SESSION_EXPIRED`, `AUTH_ERROR`.
 * 2. Deduplicated startup session verification (`GET /api/v1/auth/me`).
 * 3. Strict separation between verified server sessions, debug-only demo sandbox, and read-only guest preview.
 * 4. Complete in-memory and multi-DAO Room cache cleanup on logout, account switch (Patient A -> Patient B),
 *    or `401 Unauthorized` session invalidation.
 */
class SessionLifecycleCoordinator(
  val backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance,
  val authRepository: BackendAuthRepository,
  val patientRepository: BackendPatientRepository,
  val homeCareRepository: BackendHomeCareRepository,
  private val profileDao: PatientLocalProfileDao? = null,
  private val vitalDao: SelfReportedVitalDao? = null,
  private val reminderDao: MedicineReminderDao? = null,
  private val emergencyContactDao: EmergencyContactDao? = null,
  private val careTaskDao: CareTaskDao? = null,
  private val shiftHandoverDao: ShiftHandoverDao? = null,
  private val database: NityaAyuDatabase? = null,
  private val appContext: android.content.Context? = null,
  private val alarmCanceller: ((String) -> Unit)? = null,
  val isDebugBuild: Boolean = BuildConfig.DEBUG && DemoCredentialsProvider.isDemoModeActive,
  private val cleanupScope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
) {
  private val lifecycleMutex = Mutex()
  private var initialStartupRestoreCompleted = false

  private val _appSessionState = MutableStateFlow(AppSessionState.INITIALIZING)
  val appSessionState: StateFlow<AppSessionState> = _appSessionState.asStateFlow()

  private val _activePortal = MutableStateFlow(ActivePortal.AUTH)
  val activePortal: StateFlow<ActivePortal> = _activePortal.asStateFlow()

  private val _authenticatedUser = MutableStateFlow<RemoteAuthenticatedUser?>(null)
  val authenticatedUser: StateFlow<RemoteAuthenticatedUser?> = _authenticatedUser.asStateFlow()

  private val _scopedPatientId = MutableStateFlow("unauthenticated_session")
  val scopedPatientId: StateFlow<String> = _scopedPatientId.asStateFlow()

  private val _sessionNoticeEn = MutableStateFlow<String?>(null)
  val sessionNoticeEn: StateFlow<String?> = _sessionNoticeEn.asStateFlow()

  private val _sessionNoticeHi = MutableStateFlow<String?>(null)
  val sessionNoticeHi: StateFlow<String?> = _sessionNoticeHi.asStateFlow()

  private val _lastLocalCleanupSucceeded = MutableStateFlow<Boolean?>(null)
  val lastLocalCleanupSucceeded: StateFlow<Boolean?> = _lastLocalCleanupSucceeded.asStateFlow()

  init {
    authRepository.markInitializing()
    backendClient.addInternalSessionInvalidationObserver { event ->
      val previousUserId = _authenticatedUser.value?.id ?: authRepository.sessionState.value.user?.id
      _authenticatedUser.value = null
      _scopedPatientId.value = "unauthenticated_session"
      _appSessionState.value = AppSessionState.SESSION_EXPIRED
      _activePortal.value = ActivePortal.AUTH
      _sessionNoticeEn.value = event.messageEn
      _sessionNoticeHi.value = event.messageHi
      patientRepository.markSessionUnauthorized(event.messageEn, event.messageHi)
      cleanupScope.launch {
        clearServerPatientRoomCacheSafely(previousUserId, preserveUnauthorizedState = true)
      }
    }
  }

  private suspend fun clearServerPatientRoomCache(
    previousUserId: String?,
    preserveUnauthorizedState: Boolean = false
  ) {
    val resolvedDb = database
    patientRepository.clearPatientSessionAndRoomCache(
      profileDao = profileDao ?: resolvedDb?.patientLocalProfileDao(),
      previousUserId = previousUserId,
      vitalDao = vitalDao ?: resolvedDb?.selfReportedVitalDao(),
      reminderDao = reminderDao ?: resolvedDb?.medicineReminderDao(),
      emergencyContactDao = emergencyContactDao ?: resolvedDb?.emergencyContactDao(),
      careTaskDao = careTaskDao ?: resolvedDb?.careTaskDao(),
      shiftHandoverDao = shiftHandoverDao ?: resolvedDb?.shiftHandoverDao(),
      database = resolvedDb,
      context = appContext,
      alarmCanceller = alarmCanceller,
      preserveUnauthorizedState = preserveUnauthorizedState
    )
  }

  /**
   * Executes [clearServerPatientRoomCache] without allowing a SQLite/DAO failure to crash the
   * caller or leave the UI in an authenticated state, while transparently recording whether
   * local cleanup succeeded in [lastLocalCleanupSucceeded] (never silently claiming success).
   */
  private suspend fun clearServerPatientRoomCacheSafely(
    previousUserId: String?,
    preserveUnauthorizedState: Boolean = false
  ): Boolean {
    return try {
      clearServerPatientRoomCache(
        previousUserId = previousUserId,
        preserveUnauthorizedState = preserveUnauthorizedState
      )
      _lastLocalCleanupSucceeded.value = true
      true
    } catch (c: kotlinx.coroutines.CancellationException) {
      throw c
    } catch (_: Exception) {
      _lastLocalCleanupSucceeded.value = false
      false
    }
  }

  fun canMutateLocalPatientData(): Boolean {
    val state = _appSessionState.value
    return state == AppSessionState.SERVER_AUTHENTICATED || state == AppSessionState.LOCAL_DEBUG_DEMO
  }

  /**
   * Executes startup session restoration and verification against `GET /api/v1/auth/me`.
   * Deduplicated so duplicate startup calls do not trigger redundant network requests.
   */
  suspend fun restoreStartupSession(forceRetry: Boolean = false): SessionRestoreResult {
    lifecycleMutex.withLock {
      if (initialStartupRestoreCompleted && !forceRetry) {
        val currentState = _appSessionState.value
        val currentUser = _authenticatedUser.value
        return when {
          currentState == AppSessionState.SERVER_AUTHENTICATED && currentUser != null ->
            SessionRestoreResult.Verified(currentUser, "deduplicated_startup_restore")
          currentState == AppSessionState.OFFLINE_UNVERIFIED && currentUser != null ->
            SessionRestoreResult.OfflineUnverified(
              cachedUser = currentUser,
              isTimeout = false,
              noticeEn = _sessionNoticeEn.value.orEmpty(),
              noticeHi = _sessionNoticeHi.value.orEmpty()
            )
          else -> SessionRestoreResult.NoStoredSession
        }
      }
      _appSessionState.value = AppSessionState.RESTORING_SESSION
    }

    val preRestoreUserId = _authenticatedUser.value?.id ?: authRepository.sessionState.value.user?.id
    val restoreResult = authRepository.restoreAndVerifyPersistedSession()

    return lifecycleMutex.withLock {
      initialStartupRestoreCompleted = true
      when (restoreResult) {
        is SessionRestoreResult.NoStoredSession -> {
          _authenticatedUser.value = null
          _scopedPatientId.value = "unauthenticated_session"
          _appSessionState.value = AppSessionState.UNAUTHENTICATED
          _activePortal.value = ActivePortal.AUTH
          patientRepository.clearProfileState()
          restoreResult
        }

        is SessionRestoreResult.Verified -> {
          val verifiedUser = restoreResult.user
          _authenticatedUser.value = verifiedUser
          _sessionNoticeEn.value = null
          _sessionNoticeHi.value = null
          _appSessionState.value = AppSessionState.SERVER_AUTHENTICATED
          if (verifiedUser.role in BackendAuthRepository.CLINICAL_STAFF_ROLES) {
            _scopedPatientId.value = "staff_${verifiedUser.id}"
            _activePortal.value = ActivePortal.STAFF_PORTAL
          } else {
            _scopedPatientId.value = BackendAuthRepository.scopedServerPatientId(verifiedUser.id)
            _activePortal.value = ActivePortal.PATIENT_PORTAL
            patientRepository.loadAuthenticatedPatientProfile(
              expectedUser = verifiedUser,
              profileDao = profileDao
            )
          }
          restoreResult
        }

        is SessionRestoreResult.ExpiredOrRevoked -> {
          val prevId = restoreResult.expiredUserId ?: preRestoreUserId ?: _authenticatedUser.value?.id
          _authenticatedUser.value = null
          _scopedPatientId.value = "unauthenticated_session"
          _appSessionState.value = AppSessionState.SESSION_EXPIRED
          _activePortal.value = ActivePortal.AUTH
          _sessionNoticeEn.value = restoreResult.messageEn
          _sessionNoticeHi.value = restoreResult.messageHi
          clearServerPatientRoomCacheSafely(prevId)
          restoreResult
        }

        is SessionRestoreResult.OfflineUnverified -> {
          val cachedUser = restoreResult.cachedUser
          _authenticatedUser.value = cachedUser
          _scopedPatientId.value = BackendAuthRepository.scopedServerPatientId(cachedUser.id)
          _appSessionState.value = AppSessionState.OFFLINE_UNVERIFIED
          _activePortal.value = ActivePortal.PATIENT_PORTAL
          _sessionNoticeEn.value = restoreResult.noticeEn
          _sessionNoticeHi.value = restoreResult.noticeHi
          patientRepository.clearProfileState()
          restoreResult
        }
      }
    }
  }

  /**
   * Handles verified [RemoteAuthSession] handoff from `AuthScreen` to `MainActivity`.
   * Cleans up any previous patient's in-memory and Room profile data before binding the new user.
   */
  suspend fun onVerifiedPatientSessionHandoff(session: RemoteAuthSession): Boolean = lifecycleMutex.withLock {
    val previousUserId = _authenticatedUser.value?.id
    if (previousUserId != null && previousUserId != session.user.id) {
      val cleanupOk = clearServerPatientRoomCacheSafely(previousUserId)
      if (!cleanupOk) {
        authRepository.clearLocalSessionImmediatelyForLogout()
        _authenticatedUser.value = null
        _scopedPatientId.value = "unauthenticated_session"
        _appSessionState.value = AppSessionState.AUTH_ERROR
        _sessionNoticeEn.value = "Account switch blocked because previous local cache cleanup failed."
        _sessionNoticeHi.value = "पिछला लोकल कैश साफ़ न हो पाने के कारण खाता बदलना रोक दिया गया।"
        _activePortal.value = ActivePortal.AUTH
        return@withLock false
      }
    } else {
      patientRepository.clearProfileState()
    }

    val accepted = authRepository.acceptVerifiedAuthSession(session)
    if (!accepted) {
      _authenticatedUser.value = null
      _scopedPatientId.value = "unauthenticated_session"
      _appSessionState.value = AppSessionState.AUTH_ERROR
      _activePortal.value = ActivePortal.AUTH
      return@withLock false
    }

    initialStartupRestoreCompleted = true
    _authenticatedUser.value = session.user
    _scopedPatientId.value = BackendAuthRepository.scopedServerPatientId(session.user.id)
    _appSessionState.value = AppSessionState.SERVER_AUTHENTICATED
    _sessionNoticeEn.value = null
    _sessionNoticeHi.value = null
    _activePortal.value = ActivePortal.PATIENT_PORTAL

    patientRepository.loadAuthenticatedPatientProfile(
      expectedUser = session.user,
      profileDao = profileDao
    )
    return@withLock true
  }

  /**
   * Enters the Debug-only Demo Sandbox (`LOCAL_DEBUG_DEMO`).
   * Strictly rejected in Release builds (`isDebugBuild == false`).
   * Wipes both RAM token and persisted encrypted session token so an old server session is never restored.
   */
  suspend fun onEnterDebugDemoSandbox(demoMobile: String): Boolean = lifecycleMutex.withLock {
    if (!isDebugBuild) {
      return@withLock false
    }
    val previousUserId = _authenticatedUser.value?.id
    val entered = authRepository.enterDebugDemoSandboxSession(demoMobile, isDebugBuild = true)
    if (!entered) {
      return@withLock false
    }
    initialStartupRestoreCompleted = true
    _authenticatedUser.value = null
    _scopedPatientId.value = "demo_patient_${demoMobile.trim()}"
    _appSessionState.value = AppSessionState.LOCAL_DEBUG_DEMO
    _sessionNoticeEn.value = null
    _sessionNoticeHi.value = null
    _activePortal.value = ActivePortal.PATIENT_PORTAL
    clearServerPatientRoomCacheSafely(previousUserId)
    return@withLock true
  }

  /**
   * Enters Read-Only Guest Preview (`GUEST_PREVIEW`).
   * Wipes both RAM token and persisted encrypted session token, and blocks all profile/vital mutations.
   */
  suspend fun onEnterGuestPreview(
    guestId: String = "guest_session_${System.currentTimeMillis()}_${UUID.randomUUID().toString().substring(0, 4)}"
  ): Boolean = lifecycleMutex.withLock {
    val previousUserId = _authenticatedUser.value?.id
    authRepository.enterGuestPreviewSession(guestId)
    initialStartupRestoreCompleted = true
    _authenticatedUser.value = null
    _scopedPatientId.value = "guest_readonly_preview"
    _appSessionState.value = AppSessionState.GUEST_PREVIEW
    _sessionNoticeEn.value = null
    _sessionNoticeHi.value = null
    _activePortal.value = ActivePortal.PATIENT_PORTAL
    clearServerPatientRoomCacheSafely(previousUserId)
    return@withLock true
  }

  /**
   * Performs a complete logout (FIND-CP4-005 & Checkpoint 4.2 Logout Lifecycle Safety):
   * 1. Immediately clears in-memory sensitive profile state and cancels any in-flight GET/PATCH requests.
   * 2. Immediately revokes and wipes local RAM token and encrypted `SecureSessionTokenStore`.
   * 3. Immediately transitions UI state to `UNAUTHENTICATED` / `ActivePortal.AUTH` so the app never
   *    remains on an authenticated screen even if database cleanup throws.
   * 4. Dispatches the server `POST /api/v1/auth/logout` request best-effort in the background so
   *    neither network timeouts nor local SQLite errors block best-effort server token revocation.
   * 5. Executes atomic 6-DAO Room cleanup and post-commit `MedicineAlarmScheduler` cancellation
   *    safely without crashing, returning `true` only when local cleanup succeeded and `false`
   *    (plus setting [lastLocalCleanupSucceeded] = `false` and a non-sensitive notice) if cleanup failed.
   */
  suspend fun performLogout(): Boolean = lifecycleMutex.withLock {
    val activeUserBeforeLogout = _authenticatedUser.value?.id
    patientRepository.clearProfileState()
    val (authPreviousUserId, tokenToRevoke) = authRepository.clearLocalSessionImmediatelyForLogout()
    val previousUserId = activeUserBeforeLogout ?: authPreviousUserId

    _authenticatedUser.value = null
    _scopedPatientId.value = "unauthenticated_session"
    _appSessionState.value = AppSessionState.UNAUTHENTICATED
    _sessionNoticeEn.value = null
    _sessionNoticeHi.value = null
    _activePortal.value = ActivePortal.AUTH

    if (!tokenToRevoke.isNullOrBlank()) {
      cleanupScope.launch {
        runCatching {
          authRepository.dispatchBestEffortServerLogout(tokenToRevoke)
        }
      }
    }

    val cleanupSucceeded = clearServerPatientRoomCacheSafely(previousUserId)
    if (!cleanupSucceeded) {
      _sessionNoticeEn.value = "Signed out, but local cache cleanup encountered an error."
      _sessionNoticeHi.value = "लॉगआउट हो गया है, लेकिन लोकल कैश साफ़ करने में त्रुटि हुई।"
    }
    return@withLock cleanupSucceeded
  }
}

class MainActivity : ComponentActivity() {

  private val openMedicineRemindersTrigger = mutableIntStateOf(0)
  private val notificationPatientIdState = mutableStateOf<String?>(null)

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    enableEdgeToEdge()

    if (intent?.getBooleanExtra("EXTRA_OPEN_MEDICINE_REMINDERS", false) == true) {
      notificationPatientIdState.value = intent.getStringExtra("EXTRA_PATIENT_ID")
      openMedicineRemindersTrigger.intValue++
    }

    setContent {
      val preferencesRepo = remember { AppPreferencesRepository.getInstance(applicationContext) }
      val userPreferences by preferencesRepo.preferencesFlow.collectAsStateWithLifecycle(
        initialValue = AppUserPreferences()
      )

      NityaAyuTheme {
        Surface(
          modifier = Modifier.fillMaxSize(),
          color = MaterialTheme.colorScheme.background
        ) {
          NityaAyuAppRoot(
            initialOpenReminders = openMedicineRemindersTrigger.intValue > 0,
            openRemindersTrigger = openMedicineRemindersTrigger.intValue,
            notificationPatientId = notificationPatientIdState.value,
            userPreferences = userPreferences,
            onToggleLanguage = {
              lifecycleScope.launch(Dispatchers.IO) {
                preferencesRepo.setLanguage(!userPreferences.isHindi)
              }
            },
            onCleanGuestSessions = {
              lifecycleScope.launch(Dispatchers.IO) {
                try {
                  val db = NityaAyuDatabase.getInstance(applicationContext)
                  val cleanupManager = GuestSessionCleanupManager(
                    contactDao = db.emergencyContactDao(),
                    reminderDao = db.medicineReminderDao(),
                    profileDao = db.patientLocalProfileDao(),
                    vitalDao = db.selfReportedVitalDao()
                  )
                  cleanupManager.pruneExpiredGuestData()
                } catch (_: Exception) {}
              }
            }
          )
        }
      }
    }
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    if (intent.getBooleanExtra("EXTRA_OPEN_MEDICINE_REMINDERS", false)) {
      notificationPatientIdState.value = intent.getStringExtra("EXTRA_PATIENT_ID")
      openMedicineRemindersTrigger.intValue++
    }
  }
}

@Composable
fun NityaAyuAppRoot(
  initialOpenReminders: Boolean,
  openRemindersTrigger: Int = 0,
  notificationPatientId: String? = null,
  userPreferences: AppUserPreferences,
  onToggleLanguage: () -> Unit,
  onCleanGuestSessions: () -> Unit
) {
  val context = LocalContext.current
  val coroutineScope = rememberCoroutineScope()
  val backendClient = NityaAyuBackendClient.sharedInstance
  val db = remember(context) { NityaAyuDatabase.getInstance(context.applicationContext) }
  val profileDao = remember(db) { db.patientLocalProfileDao() }
  val vitalDao = remember(db) { db.selfReportedVitalDao() }
  val reminderDao = remember(db) { db.medicineReminderDao() }
  val emergencyContactDao = remember(db) { db.emergencyContactDao() }
  val careTaskDao = remember(db) { db.careTaskDao() }
  val shiftHandoverDao = remember(db) { db.shiftHandoverDao() }
  val tokenStore = remember(context) { SecureSessionTokenStore(context.applicationContext) }
  val authRepository = remember(backendClient, tokenStore) {
    BackendAuthRepository(backendClient = backendClient, tokenStore = tokenStore)
  }
  val patientRepository = remember(backendClient, authRepository, db, context) {
    BackendPatientRepository(
      backendClient = backendClient,
      authRepository = authRepository,
      defaultDatabase = db,
      defaultProfileDao = profileDao,
      defaultVitalDao = vitalDao,
      defaultReminderDao = reminderDao,
      defaultEmergencyContactDao = emergencyContactDao,
      defaultCareTaskDao = careTaskDao,
      defaultShiftHandoverDao = shiftHandoverDao,
      appContext = context.applicationContext
    )
  }
  val homeCareRepository = remember(backendClient, authRepository) {
    BackendHomeCareRepository(backendClient = backendClient, authRepository = authRepository)
  }
  val sessionCoordinator = remember(backendClient, authRepository, patientRepository, homeCareRepository, profileDao, db, context) {
    SessionLifecycleCoordinator(
      backendClient = backendClient,
      authRepository = authRepository,
      patientRepository = patientRepository,
      homeCareRepository = homeCareRepository,
      profileDao = profileDao,
      vitalDao = vitalDao,
      reminderDao = reminderDao,
      emergencyContactDao = emergencyContactDao,
      careTaskDao = careTaskDao,
      shiftHandoverDao = shiftHandoverDao,
      database = db,
      appContext = context.applicationContext,
      isDebugBuild = BuildConfig.DEBUG && DemoCredentialsProvider.isDemoModeActive
    )
  }

  val appSessionState by sessionCoordinator.appSessionState.collectAsStateWithLifecycle()
  val activePortal by sessionCoordinator.activePortal.collectAsStateWithLifecycle()
  val authenticatedUser by sessionCoordinator.authenticatedUser.collectAsStateWithLifecycle()
  val activePatientId by sessionCoordinator.scopedPatientId.collectAsStateWithLifecycle()
  val noticeEn by sessionCoordinator.sessionNoticeEn.collectAsStateWithLifecycle()
  val noticeHi by sessionCoordinator.sessionNoticeHi.collectAsStateWithLifecycle()

  var staffMobile by remember { mutableStateOf("9811122233") }
  var staffRole by remember { mutableStateOf("Staff Nurse (स्टाफ नर्स)") }
  var staffPortalOverride by remember { mutableStateOf(false) }

  // Execute startup session restoration once on cold start
  LaunchedEffect(sessionCoordinator) {
    val res = sessionCoordinator.restoreStartupSession(forceRetry = false)
    if (res is SessionRestoreResult.Verified && res.user.role in BackendAuthRepository.CLINICAL_STAFF_ROLES) {
      staffMobile = res.user.mobile
      staffRole = res.user.role
    }
  }

  fun terminateSessionAndReturnToAuth() {
    staffPortalOverride = false
    coroutineScope.launch {
      sessionCoordinator.performLogout()
      onCleanGuestSessions()
    }
  }

  val isGuest = appSessionState == AppSessionState.GUEST_PREVIEW
  val sessionInvalidationNotice = if (userPreferences.isHindi) noticeHi else noticeEn

  val initialTab = remember(initialOpenReminders, openRemindersTrigger) {
    if (initialOpenReminders || openRemindersTrigger > 0) NavigationTab.MEDICINE else NavigationTab.HOME
  }

  LaunchedEffect(initialOpenReminders, openRemindersTrigger, notificationPatientId, appSessionState) {
    if (
      (initialOpenReminders || openRemindersTrigger > 0) &&
      activePortal == ActivePortal.AUTH &&
      appSessionState != AppSessionState.INITIALIZING &&
      appSessionState != AppSessionState.RESTORING_SESSION
    ) {
      if (notificationPatientId != null && notificationPatientId.startsWith("guest_session_")) {
        sessionCoordinator.onEnterGuestPreview(notificationPatientId)
      } else if (notificationPatientId.isNullOrBlank()) {
        sessionCoordinator.onEnterGuestPreview("guest_session_${System.currentTimeMillis()}_notification")
      }
    }
  }

  if (appSessionState == AppSessionState.INITIALIZING || appSessionState == AppSessionState.RESTORING_SESSION) {
    Box(
      modifier = Modifier.fillMaxSize().testTag("session_restoring_screen"),
      contentAlignment = Alignment.Center
    ) {
      Column(horizontalAlignment = Alignment.CenterHorizontally) {
        CircularProgressIndicator(color = TealPrimary)
        Spacer(modifier = Modifier.height(12.dp))
        Text(
          text = if (userPreferences.isHindi)
            "सुरक्षित सत्र सत्यापित किया जा रहा है..."
          else
            "Restoring and verifying secure session...",
          fontWeight = FontWeight.SemiBold,
          fontSize = 14.sp,
          color = TextDark
        )
        Spacer(modifier = Modifier.height(4.dp))
        Text(
          text = if (userPreferences.isHindi)
            "नित्यायु सर्वर (/api/v1/auth/me) से प्रमाणीकरण जाँचा जा रहा है"
          else
            "Verifying session token with NityaAyu server (/api/v1/auth/me)",
          fontSize = 12.sp,
          color = TextMuted
        )
      }
    }
    return
  }

  val effectivePortal = if (staffPortalOverride) ActivePortal.STAFF_PORTAL else activePortal

  when (effectivePortal) {
    ActivePortal.AUTH -> {
      AuthScreen(
        isHindi = userPreferences.isHindi,
        onLanguageToggle = onToggleLanguage,
        onPatientLoginSuccess = { demoOrFallbackMobile ->
          coroutineScope.launch {
            sessionCoordinator.onEnterDebugDemoSandbox(demoOrFallbackMobile)
          }
        },
        onPatientBackendSessionVerified = { verifiedSession ->
          coroutineScope.launch {
            sessionCoordinator.onVerifiedPatientSessionHandoff(verifiedSession)
          }
        },
        onEnterDebugDemoSandbox = { sandboxMobile ->
          coroutineScope.launch {
            sessionCoordinator.onEnterDebugDemoSandbox(sandboxMobile)
          }
        },
        onStaffLoginSuccess = { mobile, role ->
          staffMobile = mobile
          staffRole = role
          staffPortalOverride = true
        },
        onExploreGuest = {
          coroutineScope.launch {
            sessionCoordinator.onEnterGuestPreview()
          }
        },
        backendClient = backendClient,
        authRepository = authRepository,
        initialSessionNotice = sessionInvalidationNotice
      )
    }

    ActivePortal.PATIENT_PORTAL -> {
      BackHandler {
        terminateSessionAndReturnToAuth()
      }

      key(activePatientId, appSessionState) {
        PatientPortalScreen(
          patientId = activePatientId,
          isGuest = isGuest,
          isHindi = userPreferences.isHindi,
          initialTab = initialTab,
          openRemindersTrigger = openRemindersTrigger,
          onLanguageToggle = onToggleLanguage,
          onLogout = {
            terminateSessionAndReturnToAuth()
          },
          appSessionState = appSessionState,
          authenticatedUser = authenticatedUser,
          backendClient = backendClient,
          authRepository = authRepository,
          patientRepository = patientRepository,
          homeCareRepository = homeCareRepository,
          onRetryOfflineVerification = {
            coroutineScope.launch {
              sessionCoordinator.restoreStartupSession(forceRetry = true)
            }
          }
        )
      }
    }

    ActivePortal.STAFF_PORTAL -> {
      BackHandler {
        terminateSessionAndReturnToAuth()
      }

      StaffConsoleScreen(
        staffMobile = staffMobile,
        staffRole = staffRole,
        isHindi = userPreferences.isHindi,
        onLogout = {
          terminateSessionAndReturnToAuth()
        }
      )
    }
  }
}
