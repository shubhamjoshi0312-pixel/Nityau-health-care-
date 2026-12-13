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
  companion object {
    const val MAX_CONSUMED_NOTIFICATION_EVENT_IDS = 64
    const val PREFS_CONSUMED_NOTIFICATION_EVENTS = "nityaayu_consumed_notification_events"
    const val KEY_CONSUMED_EVENT_IDS_JSON = "consumed_event_ids_ordered_v1"

    internal fun isValidNotificationEventId(rawEventId: String?): Boolean {
      if (rawEventId == null) return false
      val trimmed = rawEventId.trim()
      if (trimmed.isEmpty() || trimmed.length > 256) return false
      return trimmed.none { it == '\n' || it == '\r' || it.isISOControl() }
    }
  }

  /**
   * Compile-time and provider-enforced debug boundary:
   * In Release builds (`BuildConfig.DEBUG == false` and `DemoCredentialsProvider.isDemoModeActive == false`),
   * [effectiveIsDebugBuild] is unconditionally `false` regardless of any caller-supplied [isDebugBuild] argument.
   */
  val effectiveIsDebugBuild: Boolean =
    BuildConfig.DEBUG && DemoCredentialsProvider.isDemoModeActive && isDebugBuild

  private val lifecycleMutex = Mutex()

  /**
   * Pure leaf JVM monitor guarding in-memory state commits of [SessionLifecycleCoordinator].
   * LOCK CONTRACT: Never invoke any external repository/client getter, callback, I/O, or suspend
   * function while holding [stateCommitLock].
   */
  private val stateCommitLock = Any()

  /**
   * Dedicated leaf JVM monitor guarding the bounded 64-event [consumedNotificationEventIds] FIFO/LRU set
   * and its synchronous `SharedPreferences` JSON array persistence.
   */
  private val consumedEventsPersistenceLock = Any()

  private var initialStartupRestoreCompleted = false
  private var boundAuthRepositoryGeneration: Long = 0L
  private var boundAuthenticatedUserId: String? = null

  private var consumedEventsInitialized = false
  private val consumedNotificationEventIds = LinkedHashSet<String>()

  @Volatile
  internal var forceEventPersistenceFailureForTesting: Boolean = false

  private val _lastEventIdPersistenceSucceeded = MutableStateFlow<Boolean?>(null)
  val lastEventIdPersistenceSucceeded: StateFlow<Boolean?> = _lastEventIdPersistenceSucceeded.asStateFlow()

  private val _sessionGeneration = MutableStateFlow(0L)
  val sessionGeneration: StateFlow<Long> = _sessionGeneration.asStateFlow()

  private val _authorizedReminderTabTrigger = MutableStateFlow(0)
  val authorizedReminderTabTrigger: StateFlow<Int> = _authorizedReminderTabTrigger.asStateFlow()

  private val _authorizedReminderTargetPatientId = MutableStateFlow<String?>(null)
  val authorizedReminderTargetPatientId: StateFlow<String?> = _authorizedReminderTargetPatientId.asStateFlow()

  private val _authorizedReminderSessionGeneration = MutableStateFlow(-1L)
  val authorizedReminderSessionGeneration: StateFlow<Long> = _authorizedReminderSessionGeneration.asStateFlow()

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

  private fun clearAuthorizedReminderNavigationLocked() {
    _authorizedReminderTabTrigger.value = 0
    _authorizedReminderTargetPatientId.value = null
    _authorizedReminderSessionGeneration.value = -1L
  }

  private fun ensureConsumedEventIdsInitializedLocked() {
    if (consumedEventsInitialized) return
    consumedEventsInitialized = true
    val ctx = appContext ?: return
    runCatching {
      val prefs = ctx.getSharedPreferences(PREFS_CONSUMED_NOTIFICATION_EVENTS, android.content.Context.MODE_PRIVATE)
      val rawJson = prefs.getString(KEY_CONSUMED_EVENT_IDS_JSON, null)
      if (!rawJson.isNullOrBlank()) {
        val arr = org.json.JSONArray(rawJson)
        val loaded = ArrayList<String>(arr.length())
        for (i in 0 until arr.length()) {
          val candidate = arr.optString(i, "").trim()
          if (isValidNotificationEventId(candidate)) {
            loaded.add(candidate)
          }
        }
        val startIndex = (loaded.size - MAX_CONSUMED_NOTIFICATION_EVENT_IDS).coerceAtLeast(0)
        for (i in startIndex until loaded.size) {
          val id = loaded[i]
          consumedNotificationEventIds.remove(id)
          consumedNotificationEventIds.add(id)
        }
      }
    }
  }

  private fun trimConsumedEventIdsToBoundLocked() {
    while (consumedNotificationEventIds.size > MAX_CONSUMED_NOTIFICATION_EVENT_IDS) {
      val iterator = consumedNotificationEventIds.iterator()
      if (iterator.hasNext()) {
        iterator.next()
        iterator.remove()
      } else {
        break
      }
    }
  }

  private fun persistConsumedEventIdsLocked(): Boolean {
    if (forceEventPersistenceFailureForTesting) {
      _lastEventIdPersistenceSucceeded.value = false
      return false
    }
    val ctx = appContext
    if (ctx == null) {
      _lastEventIdPersistenceSucceeded.value = true
      return true
    }
    val succeeded = runCatching {
      val arr = org.json.JSONArray()
      for (id in consumedNotificationEventIds) {
        arr.put(id)
      }
      val prefs = ctx.getSharedPreferences(PREFS_CONSUMED_NOTIFICATION_EVENTS, android.content.Context.MODE_PRIVATE)
      prefs.edit().putString(KEY_CONSUMED_EVENT_IDS_JSON, arr.toString()).commit()
    }.getOrDefault(false)
    _lastEventIdPersistenceSucceeded.value = succeeded
    return succeeded
  }

  /**
   * Restores previously consumed event IDs (e.g. from Activity `savedInstanceState` / `rememberSaveable`),
   * merging them in order with any durable `SharedPreferences` entries up to [MAX_CONSUMED_NOTIFICATION_EVENT_IDS].
   */
  fun restoreConsumedNotificationEventIds(savedIds: Collection<String>?) {
    if (savedIds.isNullOrEmpty()) return
    synchronized(consumedEventsPersistenceLock) {
      ensureConsumedEventIdsInitializedLocked()
      var mutated = false
      for (raw in savedIds) {
        val clean = raw.trim()
        if (isValidNotificationEventId(clean) && clean !in consumedNotificationEventIds) {
          consumedNotificationEventIds.add(clean)
          mutated = true
        }
      }
      if (mutated) {
        trimConsumedEventIdsToBoundLocked()
        persistConsumedEventIdsLocked()
      }
    }
  }

  fun getConsumedNotificationEventIdsSnapshot(): List<String> =
    synchronized(consumedEventsPersistenceLock) {
      ensureConsumedEventIdsInitializedLocked()
      consumedNotificationEventIds.toList()
    }

  private fun checkAndRecordConsumedEventIdAtomically(cleanEventId: String): Boolean =
    synchronized(consumedEventsPersistenceLock) {
      ensureConsumedEventIdsInitializedLocked()
      if (cleanEventId in consumedNotificationEventIds) {
        return@synchronized false
      }
      consumedNotificationEventIds.add(cleanEventId)
      trimConsumedEventIdsToBoundLocked()
      persistConsumedEventIdsLocked()
      true
    }

  init {
    synchronized(consumedEventsPersistenceLock) {
      ensureConsumedEventIdsInitializedLocked()
    }
    authRepository.markInitializing()
    backendClient.addInternalSessionInvalidationObserver { event ->
      // 1. Capture all external snapshots BEFORE acquiring leaf stateCommitLock:
      val repoStateSnapshot = authRepository.sessionState.value
      val repoAuthoritativeGen = authRepository.currentAuthoritativeGeneration
      val clientAuthoritativeGen = backendClient.currentSessionGeneration
      val clientLastInvalidation = backendClient.lastSessionInvalidation
      val clientHasActiveToken = backendClient.hasActiveSessionToken()

      // Verify authoritative 401 identity:
      // The event must be the active invalidation recorded by NityaAyuBackendClient,
      // and BackendAuthRepository must not have already transitioned to a newer SERVER_AUTHENTICATED session.
      val isAuthoritativeInvalidationEvent =
        clientLastInvalidation === event &&
          !clientHasActiveToken &&
          repoStateSnapshot.appSessionState != AppSessionState.SERVER_AUTHENTICATED &&
          !repoStateSnapshot.isServerAuthenticated &&
          repoStateSnapshot.user == null

      if (!isAuthoritativeInvalidationEvent) {
        return@addInternalSessionInvalidationObserver
      }

      val candidateInvalidationGen = maxOf(repoAuthoritativeGen, clientAuthoritativeGen)

      // 2. Commit coordinator state atomically under leaf stateCommitLock (ZERO external calls):
      val committedExpiry: Pair<String?, Long>? = synchronized(stateCommitLock) {
        val currentState = _appSessionState.value
        val currentUser = _authenticatedUser.value

        val isEligibleAuthenticatedSession =
          (currentState == AppSessionState.SERVER_AUTHENTICATED ||
            currentState == AppSessionState.OFFLINE_UNVERIFIED) &&
            currentUser != null &&
            boundAuthenticatedUserId != null &&
            currentUser.id == boundAuthenticatedUserId

        // Reject stale 401 if coordinator is not in the bound authenticated session
        // or if boundAuthRepositoryGeneration has already advanced to/beyond candidateInvalidationGen.
        if (
          !isEligibleAuthenticatedSession ||
            (boundAuthRepositoryGeneration > 0L && candidateInvalidationGen <= boundAuthRepositoryGeneration)
        ) {
          return@synchronized null
        }

        val previousUserId = currentUser?.id
        _sessionGeneration.value += 1L
        boundAuthRepositoryGeneration = candidateInvalidationGen
        boundAuthenticatedUserId = null
        clearAuthorizedReminderNavigationLocked()
        _authenticatedUser.value = null
        _scopedPatientId.value = "unauthenticated_session"
        _appSessionState.value = AppSessionState.SESSION_EXPIRED
        _activePortal.value = ActivePortal.AUTH
        _sessionNoticeEn.value = event.messageEn
        _sessionNoticeHi.value = event.messageHi
        previousUserId to _sessionGeneration.value
      }

      // 3. Perform external repository notification and mutex-serialized Room cleanup outside stateCommitLock:
      if (committedExpiry != null) {
        val (previousUserId, expiredCoordinatorGen) = committedExpiry
        if (
          authRepository.currentAuthoritativeGeneration == repoAuthoritativeGen &&
            authRepository.sessionState.value.appSessionState != AppSessionState.SERVER_AUTHENTICATED
        ) {
          patientRepository.markSessionUnauthorized(event.messageEn, event.messageHi)
        }
        cleanupScope.launch {
          lifecycleMutex.withLock {
            val shouldCleanPreviousUser = synchronized(stateCommitLock) {
              _sessionGeneration.value == expiredCoordinatorGen ||
                _authenticatedUser.value?.id != previousUserId
            }
            if (shouldCleanPreviousUser) {
              clearServerPatientRoomCacheSafely(previousUserId, preserveUnauthorizedState = true)
            }
          }
        }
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
      pregnancyProfileDao = resolvedDb?.pregnancyProfileDao(),
      pregnancyAppointmentDao = resolvedDb?.pregnancyAppointmentDao(),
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
    val state = synchronized(stateCommitLock) { _appSessionState.value }
    return state == AppSessionState.SERVER_AUTHENTICATED || state == AppSessionState.LOCAL_DEBUG_DEMO
  }

  /**
   * Executes startup session restoration and verification against `GET /api/v1/auth/me`.
   * Deduplicated so duplicate startup calls do not trigger redundant network requests.
   */
  suspend fun restoreStartupSession(forceRetry: Boolean = false): SessionRestoreResult {
    val preRestoreUserId: String? = lifecycleMutex.withLock {
      val cachedShortcut: SessionRestoreResult? = synchronized(stateCommitLock) {
        if (initialStartupRestoreCompleted && !forceRetry) {
          val currentState = _appSessionState.value
          val currentUser = _authenticatedUser.value
          when {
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
        } else {
          _appSessionState.value = AppSessionState.RESTORING_SESSION
          null
        }
      }
      if (cachedShortcut != null) {
        return cachedShortcut
      }
      val coordinatorUserId = synchronized(stateCommitLock) { _authenticatedUser.value?.id }
      coordinatorUserId ?: authRepository.sessionState.value.user?.id
    }

    val restoreResult = authRepository.restoreAndVerifyPersistedSession()

    return lifecycleMutex.withLock {
      val postRestoreAuthGen = maxOf(
        authRepository.currentAuthoritativeGeneration,
        backendClient.currentSessionGeneration
      )
      when (restoreResult) {
        is SessionRestoreResult.NoStoredSession -> {
          synchronized(stateCommitLock) {
            initialStartupRestoreCompleted = true
            _sessionGeneration.value += 1L
            boundAuthRepositoryGeneration = postRestoreAuthGen
            boundAuthenticatedUserId = null
            clearAuthorizedReminderNavigationLocked()
            _authenticatedUser.value = null
            _scopedPatientId.value = "unauthenticated_session"
            _appSessionState.value = AppSessionState.UNAUTHENTICATED
            _activePortal.value = ActivePortal.AUTH
          }
          patientRepository.clearProfileState()
          restoreResult
        }

        is SessionRestoreResult.Verified -> {
          val verifiedUser = restoreResult.user
          val isClinicalStaff = verifiedUser.role in BackendAuthRepository.CLINICAL_STAFF_ROLES
          val targetScopedId =
            if (isClinicalStaff) "staff_${verifiedUser.id}"
            else BackendAuthRepository.scopedServerPatientId(verifiedUser.id)
          val targetPortal =
            if (isClinicalStaff) ActivePortal.STAFF_PORTAL
            else ActivePortal.PATIENT_PORTAL

          synchronized(stateCommitLock) {
            initialStartupRestoreCompleted = true
            _sessionGeneration.value += 1L
            boundAuthRepositoryGeneration = postRestoreAuthGen
            boundAuthenticatedUserId = verifiedUser.id
            clearAuthorizedReminderNavigationLocked()
            _authenticatedUser.value = verifiedUser
            _sessionNoticeEn.value = null
            _sessionNoticeHi.value = null
            _appSessionState.value = AppSessionState.SERVER_AUTHENTICATED
            _scopedPatientId.value = targetScopedId
            _activePortal.value = targetPortal
          }
          if (!isClinicalStaff) {
            patientRepository.loadAuthenticatedPatientProfile(
              expectedUser = verifiedUser,
              profileDao = profileDao
            )
          }
          restoreResult
        }

        is SessionRestoreResult.ExpiredOrRevoked -> {
          val prevId = synchronized(stateCommitLock) {
            val resolvedPrev =
              restoreResult.expiredUserId ?: preRestoreUserId ?: _authenticatedUser.value?.id
            initialStartupRestoreCompleted = true
            _sessionGeneration.value += 1L
            boundAuthRepositoryGeneration = postRestoreAuthGen
            boundAuthenticatedUserId = null
            clearAuthorizedReminderNavigationLocked()
            _authenticatedUser.value = null
            _scopedPatientId.value = "unauthenticated_session"
            _appSessionState.value = AppSessionState.SESSION_EXPIRED
            _activePortal.value = ActivePortal.AUTH
            _sessionNoticeEn.value = restoreResult.messageEn
            _sessionNoticeHi.value = restoreResult.messageHi
            resolvedPrev
          }
          clearServerPatientRoomCacheSafely(prevId)
          restoreResult
        }

        is SessionRestoreResult.OfflineUnverified -> {
          val cachedUser = restoreResult.cachedUser
          val targetScopedId = BackendAuthRepository.scopedServerPatientId(cachedUser.id)
          synchronized(stateCommitLock) {
            initialStartupRestoreCompleted = true
            _sessionGeneration.value += 1L
            boundAuthRepositoryGeneration = postRestoreAuthGen
            boundAuthenticatedUserId = cachedUser.id
            clearAuthorizedReminderNavigationLocked()
            _authenticatedUser.value = cachedUser
            _scopedPatientId.value = targetScopedId
            _appSessionState.value = AppSessionState.OFFLINE_UNVERIFIED
            _activePortal.value = ActivePortal.PATIENT_PORTAL
            _sessionNoticeEn.value = restoreResult.noticeEn
            _sessionNoticeHi.value = restoreResult.noticeHi
          }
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
    val previousUserId = synchronized(stateCommitLock) { _authenticatedUser.value?.id }
    if (previousUserId != null && previousUserId != session.user.id) {
      val cleanupOk = clearServerPatientRoomCacheSafely(previousUserId)
      if (!cleanupOk) {
        authRepository.clearLocalSessionImmediatelyForLogout()
        val errGen = maxOf(
          authRepository.currentAuthoritativeGeneration,
          backendClient.currentSessionGeneration
        )
        synchronized(stateCommitLock) {
          _sessionGeneration.value += 1L
          boundAuthRepositoryGeneration = errGen
          boundAuthenticatedUserId = null
          clearAuthorizedReminderNavigationLocked()
          _authenticatedUser.value = null
          _scopedPatientId.value = "unauthenticated_session"
          _appSessionState.value = AppSessionState.AUTH_ERROR
          _sessionNoticeEn.value = "Account switch blocked because previous local cache cleanup failed."
          _sessionNoticeHi.value = "पिछला लोकल कैश साफ़ न हो पाने के कारण खाता बदलना रोक दिया गया।"
          _activePortal.value = ActivePortal.AUTH
        }
        return@withLock false
      }
    } else {
      patientRepository.clearProfileState()
    }

    val accepted = authRepository.acceptVerifiedAuthSession(session)
    if (!accepted) {
      val errGen = maxOf(
        authRepository.currentAuthoritativeGeneration,
        backendClient.currentSessionGeneration
      )
      synchronized(stateCommitLock) {
        _sessionGeneration.value += 1L
        boundAuthRepositoryGeneration = errGen
        boundAuthenticatedUserId = null
        clearAuthorizedReminderNavigationLocked()
        _authenticatedUser.value = null
        _scopedPatientId.value = "unauthenticated_session"
        _appSessionState.value = AppSessionState.AUTH_ERROR
        _activePortal.value = ActivePortal.AUTH
      }
      return@withLock false
    }

    val committedAuthGen = maxOf(
      authRepository.currentAuthoritativeGeneration,
      backendClient.currentSessionGeneration
    )
    val scopedId = BackendAuthRepository.scopedServerPatientId(session.user.id)
    synchronized(stateCommitLock) {
      initialStartupRestoreCompleted = true
      _sessionGeneration.value += 1L
      boundAuthRepositoryGeneration = committedAuthGen
      boundAuthenticatedUserId = session.user.id
      clearAuthorizedReminderNavigationLocked()
      _authenticatedUser.value = session.user
      _scopedPatientId.value = scopedId
      _appSessionState.value = AppSessionState.SERVER_AUTHENTICATED
      _sessionNoticeEn.value = null
      _sessionNoticeHi.value = null
      _activePortal.value = ActivePortal.PATIENT_PORTAL
    }

    patientRepository.loadAuthenticatedPatientProfile(
      expectedUser = session.user,
      profileDao = profileDao
    )
    return@withLock true
  }

  /**
   * Enters the Debug-only Demo Sandbox (`LOCAL_DEBUG_DEMO`).
   * Strictly rejected in Release builds (`effectiveIsDebugBuild == false`).
   * Wipes both RAM token and persisted encrypted session token so an old server session is never restored.
   */
  suspend fun onEnterDebugDemoSandbox(demoMobile: String): Boolean = lifecycleMutex.withLock {
    if (!effectiveIsDebugBuild) {
      return@withLock false
    }
    val previousUserId = synchronized(stateCommitLock) { _authenticatedUser.value?.id }
    val entered = authRepository.enterDebugDemoSandboxSession(demoMobile, isDebugBuild = true)
    if (!entered) {
      return@withLock false
    }
    val demoAuthGen = maxOf(
      authRepository.currentAuthoritativeGeneration,
      backendClient.currentSessionGeneration
    )
    val cleanDemoScopedId = "demo_patient_${demoMobile.trim()}"
    synchronized(stateCommitLock) {
      initialStartupRestoreCompleted = true
      _sessionGeneration.value += 1L
      boundAuthRepositoryGeneration = demoAuthGen
      boundAuthenticatedUserId = null
      clearAuthorizedReminderNavigationLocked()
      _authenticatedUser.value = null
      _scopedPatientId.value = cleanDemoScopedId
      _appSessionState.value = AppSessionState.LOCAL_DEBUG_DEMO
      _sessionNoticeEn.value = null
      _sessionNoticeHi.value = null
      _activePortal.value = ActivePortal.PATIENT_PORTAL
    }
    clearServerPatientRoomCacheSafely(previousUserId)
    return@withLock true
  }

  /**
   * Shared internal Guest Preview transition implementation.
   *
   * PRECONDITION: [lifecycleMutex] MUST already be held by the caller.
   * Strictly rejects Release builds (`!effectiveIsDebugBuild`) on line 1 before any token, state,
   * Room, or alarm mutation.
   */
  private suspend fun enterGuestPreviewLocked(
    guestId: String,
    authorizeMedicineRemindersTab: Boolean
  ): Boolean {
    if (!effectiveIsDebugBuild) {
      return false
    }
    val previousUserId = synchronized(stateCommitLock) { _authenticatedUser.value?.id }
    authRepository.enterGuestPreviewSession(guestId)
    val guestAuthGen = maxOf(
      authRepository.currentAuthoritativeGeneration,
      backendClient.currentSessionGeneration
    )
    synchronized(stateCommitLock) {
      initialStartupRestoreCompleted = true
      _sessionGeneration.value += 1L
      boundAuthRepositoryGeneration = guestAuthGen
      boundAuthenticatedUserId = null
      _authenticatedUser.value = null
      _scopedPatientId.value = "guest_readonly_preview"
      _appSessionState.value = AppSessionState.GUEST_PREVIEW
      _sessionNoticeEn.value = null
      _sessionNoticeHi.value = null
      _activePortal.value = ActivePortal.PATIENT_PORTAL
      if (authorizeMedicineRemindersTab) {
        _authorizedReminderTabTrigger.value += 1
        _authorizedReminderTargetPatientId.value = "guest_readonly_preview"
        _authorizedReminderSessionGeneration.value = _sessionGeneration.value
      } else {
        clearAuthorizedReminderNavigationLocked()
      }
    }
    clearServerPatientRoomCacheSafely(previousUserId)
    return true
  }

  /**
   * Enters Read-Only Guest Preview (`GUEST_PREVIEW`).
   * Strictly rejected in Release builds (`effectiveIsDebugBuild == false`) before any mutation.
   * Wipes both RAM token and persisted encrypted session token, and blocks all profile/vital mutations.
   */
  suspend fun onEnterGuestPreview(
    guestId: String = "guest_session_${System.currentTimeMillis()}_${UUID.randomUUID().toString().substring(0, 4)}"
  ): Boolean = lifecycleMutex.withLock {
    enterGuestPreviewLocked(
      guestId = guestId,
      authorizeMedicineRemindersTab = false
    )
  }

  /**
   * Evaluates and consumes an explicit, non-blank [notificationEventId] at most once within the
   * bounded 64-event deduplication window after startup session restoration settles.
   *
   * Replay-Protection & Persistence Contract:
   * 1. Rejects missing, blank, or malformed [notificationEventId] values (`false`); never mints
   *    fallback UUIDs or process-local counter IDs.
   * 2. Defers evaluation while `INITIALIZING` or `RESTORING_SESSION` without marking the event consumed.
   * 3. Atomically checks and records [notificationEventId] in the ordered 64-ID FIFO/LRU set backed
   *    by `SharedPreferences` JSON array (`consumed_event_ids_ordered_v1`). Replay protection is
   *    guaranteed across the 64 most recently consumed distinct notification events; if `commit()`
   *    returns `false` or throws, [lastEventIdPersistenceSucceeded] is recorded as `false` while
   *    retaining the consumed ID in memory fail-safely.
   * 4. Authenticated patient navigation (`SERVER_AUTHENTICATED` or `OFFLINE_UNVERIFIED`) requires
   *    exact non-blank equality between [notificationPatientId] and the current patient's
   *    `BackendAuthRepository.scopedServerPatientId(authenticatedUser.id)`.
   * 5. Unauthenticated notification in Release (`!effectiveIsDebugBuild`) is consumed and rejected
   *    without leaving `ActivePortal.AUTH`.
   */
  suspend fun consumeNotificationReminderEvent(
    notificationEventId: String?,
    notificationPatientId: String?
  ): Boolean = lifecycleMutex.withLock {
    if (!isValidNotificationEventId(notificationEventId)) {
      return@withLock false
    }
    val cleanEventId = notificationEventId!!.trim()

    val isRestoringOrInitializing = synchronized(stateCommitLock) {
      val currentState = _appSessionState.value
      currentState == AppSessionState.INITIALIZING ||
        currentState == AppSessionState.RESTORING_SESSION
    }
    if (isRestoringOrInitializing) {
      return@withLock false
    }

    if (!checkAndRecordConsumedEventIdAtomically(cleanEventId)) {
      return@withLock false
    }

    val directPortalDecision: Boolean? = synchronized(stateCommitLock) {
      val currentState = _appSessionState.value
      val currentPortal = _activePortal.value
      val currentUser = _authenticatedUser.value
      val currentScopedId = _scopedPatientId.value

      val expectedServerScopedId =
        currentUser?.id?.takeIf { it.isNotBlank() }?.let {
          BackendAuthRepository.scopedServerPatientId(it)
        }

      val isVerifiedAuthenticatedPatientPortal =
        (currentState == AppSessionState.SERVER_AUTHENTICATED ||
          currentState == AppSessionState.OFFLINE_UNVERIFIED) &&
          currentPortal == ActivePortal.PATIENT_PORTAL &&
          !expectedServerScopedId.isNullOrBlank() &&
          currentScopedId == expectedServerScopedId

      if (isVerifiedAuthenticatedPatientPortal) {
        if (!notificationPatientId.isNullOrBlank() && notificationPatientId == expectedServerScopedId) {
          _authorizedReminderTabTrigger.value += 1
          _authorizedReminderTargetPatientId.value = expectedServerScopedId
          _authorizedReminderSessionGeneration.value = _sessionGeneration.value
          return@synchronized true
        }
        return@synchronized false
      }

      if (
        currentState == AppSessionState.LOCAL_DEBUG_DEMO &&
          currentPortal == ActivePortal.PATIENT_PORTAL &&
          effectiveIsDebugBuild
      ) {
        if (!notificationPatientId.isNullOrBlank() && notificationPatientId == currentScopedId) {
          _authorizedReminderTabTrigger.value += 1
          _authorizedReminderTargetPatientId.value = currentScopedId
          _authorizedReminderSessionGeneration.value = _sessionGeneration.value
          return@synchronized true
        }
        return@synchronized false
      }

      if (currentPortal == ActivePortal.AUTH && effectiveIsDebugBuild) {
        null // Delegate to shared enterGuestPreviewLocked outside stateCommitLock
      } else {
        false
      }
    }

    if (directPortalDecision != null) {
      return@withLock directPortalDecision
    }

    val guestIdToEnter =
      when {
        notificationPatientId != null && notificationPatientId.startsWith("guest_session_") ->
          notificationPatientId
        notificationPatientId.isNullOrBlank() ->
          "guest_session_${System.currentTimeMillis()}_notification"
        else -> null
      }

    if (guestIdToEnter != null) {
      return@withLock enterGuestPreviewLocked(
        guestId = guestIdToEnter,
        authorizeMedicineRemindersTab = true
      )
    }

    return@withLock false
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
    val activeUserBeforeLogout = synchronized(stateCommitLock) { _authenticatedUser.value?.id }
    patientRepository.clearProfileState()
    val (authPreviousUserId, tokenToRevoke) = authRepository.clearLocalSessionImmediatelyForLogout()
    val previousUserId = activeUserBeforeLogout ?: authPreviousUserId
    val logoutAuthGen = maxOf(
      authRepository.currentAuthoritativeGeneration,
      backendClient.currentSessionGeneration
    )

    synchronized(stateCommitLock) {
      _sessionGeneration.value += 1L
      boundAuthRepositoryGeneration = logoutAuthGen
      boundAuthenticatedUserId = null
      clearAuthorizedReminderNavigationLocked()
      _authenticatedUser.value = null
      _scopedPatientId.value = "unauthenticated_session"
      _appSessionState.value = AppSessionState.UNAUTHENTICATED
      _sessionNoticeEn.value = null
      _sessionNoticeHi.value = null
      _activePortal.value = ActivePortal.AUTH
    }

    if (!tokenToRevoke.isNullOrBlank()) {
      cleanupScope.launch {
        runCatching {
          authRepository.dispatchBestEffortServerLogout(tokenToRevoke)
        }
      }
    }

    val cleanupSucceeded = clearServerPatientRoomCacheSafely(previousUserId)
    if (!cleanupSucceeded) {
      synchronized(stateCommitLock) {
        if (_appSessionState.value == AppSessionState.UNAUTHENTICATED) {
          _sessionNoticeEn.value = "Signed out, but local cache cleanup encountered an error."
          _sessionNoticeHi.value = "लॉगआउट हो गया है, लेकिन लोकल कैश साफ़ करने में त्रुटि हुई।"
        }
      }
    }
    return@withLock cleanupSucceeded
  }
}

class MainActivity : ComponentActivity() {

  companion object {
    private const val KEY_PENDING_NOTIFICATION_EVENT_ID = "key_pending_notification_event_id"
    private const val KEY_PENDING_NOTIFICATION_PATIENT_ID = "key_pending_notification_patient_id"
    private const val KEY_PENDING_PREGNANCY_APPOINTMENT_OPEN = "key_pending_pregnancy_appointment_open"
    internal const val ACTION_OPEN_PREGNANCY_APPOINTMENT = "com.example.ACTION_OPEN_PREGNANCY_APPOINTMENT"

    internal fun isPregnancyAppointmentReminderIntent(intent: Intent?): Boolean =
      intent?.action == ACTION_OPEN_PREGNANCY_APPOINTMENT

    /**
     * Extracts an explicit, valid `EXTRA_NOTIFICATION_EVENT_ID` from [intent] if and only if
     * `EXTRA_OPEN_MEDICINE_REMINDERS == true` and the launch is not a historical Recents replay.
     *
     * Never mints fallback UUIDs or counter IDs for legacy/malformed intents lacking an event ID,
     * and always strips the consumed extras from [intent].
     */
    internal fun extractAndStripExplicitNotificationIntent(
      intent: Intent?
    ): Pair<String, String?>? {
      if (intent == null) return null
      val isLaunchedFromHistory =
        (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0
      val hasOpenReminderFlag =
        intent.getBooleanExtra("EXTRA_OPEN_MEDICINE_REMINDERS", false)
      val rawEventId = intent.getStringExtra("EXTRA_NOTIFICATION_EVENT_ID")
      val rawPatientId = intent.getStringExtra("EXTRA_PATIENT_ID")

      if (hasOpenReminderFlag || rawEventId != null) {
        intent.removeExtra("EXTRA_OPEN_MEDICINE_REMINDERS")
        intent.removeExtra("EXTRA_NOTIFICATION_EVENT_ID")
      }

      if (!hasOpenReminderFlag || isLaunchedFromHistory) {
        return null
      }
      if (!SessionLifecycleCoordinator.isValidNotificationEventId(rawEventId)) {
        return null
      }
      return rawEventId!!.trim() to rawPatientId
    }
  }

  private val openMedicineRemindersTrigger = mutableIntStateOf(0)
  private val notificationPatientIdState = mutableStateOf<String?>(null)
  private val notificationEventIdState = mutableStateOf<String?>(null)
  private val openPregnancyAppointmentTrigger = mutableIntStateOf(0)

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    enableEdgeToEdge()

    notificationEventIdState.value =
      savedInstanceState?.getString(KEY_PENDING_NOTIFICATION_EVENT_ID)
    notificationPatientIdState.value =
      savedInstanceState?.getString(KEY_PENDING_NOTIFICATION_PATIENT_ID)
    openPregnancyAppointmentTrigger.intValue =
      savedInstanceState?.getInt(KEY_PENDING_PREGNANCY_APPOINTMENT_OPEN) ?: 0

    if (isPregnancyAppointmentReminderIntent(intent)) {
      openPregnancyAppointmentTrigger.intValue++
    }

    if (isPregnancyAppointmentReminderIntent(intent)) {
      openPregnancyAppointmentTrigger.intValue++
    }
    val extracted = extractAndStripExplicitNotificationIntent(intent)
    if (extracted != null) {
      val (explicitEventId, patientId) = extracted
      notificationEventIdState.value = explicitEventId
      notificationPatientIdState.value = patientId
      openMedicineRemindersTrigger.intValue++
    }

    setContent {
      val preferencesRepo = remember { AppPreferencesRepository.getInstance(applicationContext) }
      val userPreferences by preferencesRepo.preferencesFlow.collectAsStateWithLifecycle(
        initialValue = AppUserPreferences()
      )

      NityaAyuTheme(isHindi = userPreferences.isHindi) {
        Surface(
          modifier = Modifier.fillMaxSize(),
          color = MaterialTheme.colorScheme.background
        ) {
          NityaAyuAppRoot(
            initialOpenReminders = openMedicineRemindersTrigger.intValue > 0,
            openRemindersTrigger = openMedicineRemindersTrigger.intValue,
            openPregnancyTrigger = openPregnancyAppointmentTrigger.intValue,
            notificationPatientId = notificationPatientIdState.value,
            notificationEventId = notificationEventIdState.value,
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
                    pregnancyDao = db.pregnancyProfileDao(),
                    appointmentDao = db.pregnancyAppointmentDao(),
                    vitalDao = db.selfReportedVitalDao(),
                    appContext = applicationContext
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

  override fun onSaveInstanceState(outState: Bundle) {
    super.onSaveInstanceState(outState)
    outState.putString(KEY_PENDING_NOTIFICATION_EVENT_ID, notificationEventIdState.value)
    outState.putString(KEY_PENDING_NOTIFICATION_PATIENT_ID, notificationPatientIdState.value)
    outState.putInt(KEY_PENDING_PREGNANCY_APPOINTMENT_OPEN, openPregnancyAppointmentTrigger.intValue)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    val extracted = extractAndStripExplicitNotificationIntent(intent)
    if (extracted != null) {
      val (explicitEventId, patientId) = extracted
      notificationEventIdState.value = explicitEventId
      notificationPatientIdState.value = patientId
      openMedicineRemindersTrigger.intValue++
    }
    setIntent(intent)
  }
}

@Composable
fun NityaAyuAppRoot(
  initialOpenReminders: Boolean,
  openRemindersTrigger: Int = 0,
  openPregnancyTrigger: Int = 0,
  notificationPatientId: String? = null,
  notificationEventId: String? = null,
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
  val pregnancyAppointmentDao = remember(db) { db.pregnancyAppointmentDao() }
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
      defaultPregnancyAppointmentDao = pregnancyAppointmentDao,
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
  val sessionGeneration by sessionCoordinator.sessionGeneration.collectAsStateWithLifecycle()
  val authorizedReminderTabTrigger by sessionCoordinator.authorizedReminderTabTrigger.collectAsStateWithLifecycle()
  val authorizedReminderTargetPatientId by sessionCoordinator.authorizedReminderTargetPatientId.collectAsStateWithLifecycle()
  val authorizedReminderSessionGeneration by sessionCoordinator.authorizedReminderSessionGeneration.collectAsStateWithLifecycle()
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

  LaunchedEffect(
    notificationEventId,
    notificationPatientId,
    appSessionState,
    activePortal,
    activePatientId,
    sessionGeneration
  ) {
    if (
      !notificationEventId.isNullOrBlank() &&
        appSessionState != AppSessionState.INITIALIZING &&
        appSessionState != AppSessionState.RESTORING_SESSION
    ) {
      sessionCoordinator.consumeNotificationReminderEvent(
        notificationEventId = notificationEventId,
        notificationPatientId = notificationPatientId
      )
    }
  }

  val isReminderNavigationValidForActiveSession =
    authorizedReminderTabTrigger > 0 &&
      authorizedReminderSessionGeneration == sessionGeneration &&
      authorizedReminderTargetPatientId == activePatientId

  val initialTab =
    if (isReminderNavigationValidForActiveSession) NavigationTab.MEDICINE
    else NavigationTab.HOME
  val effectivePortalRemindersTrigger =
    if (isReminderNavigationValidForActiveSession) authorizedReminderTabTrigger
    else 0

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
            "आयुव्द्वार सर्वर (/api/v1/auth/me) से प्रमाणीकरण जाँचा जा रहा है"
          else
            "Verifying session token with AYUVDWAR server (/api/v1/auth/me)",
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
          openRemindersTrigger = effectivePortalRemindersTrigger,
          openPregnancyTrigger = openPregnancyTrigger,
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
          },
          isDebugDemoModeEnabled = sessionCoordinator.effectiveIsDebugBuild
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
