package com.example.data.remote

import com.example.AuthInputValidator
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONObject

/**
 * Explicit application-level session state machine for Checkpoint 4.
 *
 * Enforces strict separation between verified server sessions, unverified offline cached
 * sessions, debug-only demo sandbox sessions, and read-only guest preview sessions.
 */
enum class AppSessionState {
  INITIALIZING,
  RESTORING_SESSION,
  SERVER_AUTHENTICATED,
  UNAUTHENTICATED,
  OFFLINE_UNVERIFIED,
  LOCAL_DEBUG_DEMO,
  GUEST_PREVIEW,
  SESSION_EXPIRED,
  AUTH_ERROR
}

/**
 * Explicit verification status of the current authentication session.
 * Distinguishes verified server sessions from offline cached (unverified) sessions.
 */
enum class SessionVerificationStatus {
  UNAUTHENTICATED,
  VERIFYING,
  SERVER_VERIFIED,
  OFFLINE_CACHED_UNVERIFIED,
  EXPIRED_OR_REVOKED
}

/**
 * Observable authentication state exposed by [BackendAuthRepository].
 *
 * [isServerAuthenticated] is `true` strictly when the session has been verified by the backend
 * server (`SERVER_VERIFIED` + `SessionSyncOrigin.SERVER_AUTHENTICATED` + `AppSessionState.SERVER_AUTHENTICATED`).
 * Offline cached sessions, guest preview sessions, or local demo sessions never report
 * `isServerAuthenticated = true`.
 */
data class BackendAuthSessionState(
  val appSessionState: AppSessionState = AppSessionState.UNAUTHENTICATED,
  val isLoading: Boolean = false,
  val isRestoringSession: Boolean = false,
  val verificationStatus: SessionVerificationStatus = SessionVerificationStatus.UNAUTHENTICATED,
  val syncOrigin: SessionSyncOrigin = SessionSyncOrigin.LOCAL_OFFLINE_DEV,
  val user: RemoteAuthenticatedUser? = null,
  val demoMobile: String? = null,
  val guestSessionId: String? = null,
  val errorEn: String? = null,
  val errorHi: String? = null
) {
  val isServerAuthenticated: Boolean
    get() = appSessionState == AppSessionState.SERVER_AUTHENTICATED &&
      verificationStatus == SessionVerificationStatus.SERVER_VERIFIED &&
      syncOrigin == SessionSyncOrigin.SERVER_AUTHENTICATED &&
      user != null

  val isReadOnlyGuest: Boolean
    get() = appSessionState == AppSessionState.GUEST_PREVIEW

  val isLocalDebugDemo: Boolean
    get() = appSessionState == AppSessionState.LOCAL_DEBUG_DEMO

  val isOfflineUnverified: Boolean
    get() = appSessionState == AppSessionState.OFFLINE_UNVERIFIED
}

/**
 * Outcome of [BackendAuthRepository.restoreAndVerifyPersistedSession].
 */
sealed class SessionRestoreResult {
  object NoStoredSession : SessionRestoreResult()

  data class Verified(
    val user: RemoteAuthenticatedUser,
    val requestId: String
  ) : SessionRestoreResult()

  data class ExpiredOrRevoked(
    val code: String,
    val reason: SessionInvalidationReason,
    val messageEn: String,
    val messageHi: String,
    val expiredUserId: String? = null
  ) : SessionRestoreResult()

  data class OfflineUnverified(
    val cachedUser: RemoteAuthenticatedUser,
    val isTimeout: Boolean,
    val noticeEn: String,
    val noticeHi: String
  ) : SessionRestoreResult()
}

/**
 * Typed Android repository for NityaAyu backend authentication endpoints (`/api/v1/auth/...`).
 *
 * Security & Honesty Invariants:
 * 1. Never fabricates a successful login, fake OTP, or fake session token, and never falls back to Local Demo.
 * 2. Serializes all login/register/restore/logout operations with an internal [Mutex] so concurrent
 *    authentication requests cannot race, and deduplicates concurrent startup restoration calls.
 * 3. When [tokenStore] is provided, persists the encrypted session (`AES/GCM/NoPadding`) on successful
 *    login/registration. If encrypted storage fails, aborts login fail-closed rather than keeping an
 *    unpersisted RAM-only session.
 * 4. On `401 TOKEN_EXPIRED` / `INVALID_TOKEN` / `UNAUTHORIZED` or explicit logout, wipes both RAM and
 *    encrypted [tokenStore] state immediately and notifies registered session cleanup listeners.
 * 5. On `NetworkError` or timeout during session restore, preserves the encrypted token in [tokenStore]
 *    for later retry, but marks the state as [AppSessionState.OFFLINE_UNVERIFIED] and
 *    [SessionVerificationStatus.OFFLINE_CACHED_UNVERIFIED] (`isServerAuthenticated = false`).
 */
class BackendAuthRepository(
  private val backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance,
  private val tokenStore: SessionTokenStore? = null
) {
  companion object {
    val CLINICAL_STAFF_ROLES = setOf(
      "STAFF_NURSE",
      "GDA",
      "CRITICAL_CARE_NURSE",
      "ICU_NURSE",
      "DOCTOR",
      "PHYSIOTHERAPIST",
      "LAB",
      "PHLEBOTOMIST",
      "PHARMACY",
      "DELIVERY",
      "HOSPITAL",
      "OPERATIONS_ADMIN",
      "SUPER_ADMIN",
      "FINANCE_ADMIN",
      "CLINICAL_ADMIN",
      "SUPPORT_ADMIN"
    )

    fun scopedServerPatientId(userId: String): String {
      require(userId.isNotBlank()) { "Authenticated server userId must not be blank" }
      return "server_patient_${userId.trim()}"
    }

    fun parseUserJson(json: JSONObject): RemoteAuthenticatedUser {
      return RemoteAuthenticatedUser(
        id = json.getString("id"),
        mobile = json.getString("mobile"),
        role = json.getString("role"),
        fullName = json.optString("fullName").takeIf { it.isNotBlank() && it != "null" },
        isActive = json.optBoolean("isActive", true),
        lastLoginAt = json.optString("lastLoginAt").takeIf { it.isNotBlank() && it != "null" },
        createdAt = json.optString("createdAt", ""),
        updatedAt = json.optString("updatedAt", ""),
        preferredLocale = json.optString("preferredLocale", "hi-IN").takeIf { it.isNotBlank() && it != "null" } ?: "hi-IN"
      )
    }

    fun parseAuthSessionJson(json: JSONObject): RemoteAuthSession {
      val userObj = json.getJSONObject("user")
      val accessToken = json.getString("accessToken")
      require(accessToken.isNotBlank()) { "Server response missing accessToken" }
      return RemoteAuthSession(
        user = parseUserJson(userObj),
        accessToken = accessToken,
        expiresIn = json.optString("expiresIn", "15m")
      )
    }
  }

  private val authMutex = Mutex()
  private val tokenStoreIoLock = Any()
  private val sessionStateLock = Any()
  private var authoritativeSessionGeneration: Long = 0L
  private var restoreTicketCounter: Long = 0L
  private var minimumValidRestoreTicket: Long = 0L
  private var inFlightRestore: kotlinx.coroutines.CompletableDeferred<SessionRestoreResult>? = null
  private var inFlightRestoreTicket: Long = 0L
  private var inFlightRestoreHttpJob: Job? = null
  private val sessionCleanupListeners = java.util.concurrent.CopyOnWriteArrayList<(previousUserId: String?) -> Unit>()
  private val _sessionState = MutableStateFlow(BackendAuthSessionState())
  val sessionState: StateFlow<BackendAuthSessionState> = _sessionState.asStateFlow()

  val currentAuthoritativeGeneration: Long
    get() = synchronized(sessionStateLock) { authoritativeSessionGeneration }

  init {
    synchronized(sessionStateLock) {
      val clientGen = backendClient.attachAuthRepositoryHandlers(
        directMutationHandler = ::handleDirectClientMutation,
        authoritative401Handler = ::handleAuthoritative401Invalidation
      )
      authoritativeSessionGeneration = maxOf(authoritativeSessionGeneration, clientGen)
    }
  }

  internal fun seedAuthoritativeGenerationForTesting(generation: Long) {
    if (generation < 0L) {
      throw IllegalStateException("Session generation corrupted: negative generation value detected.")
    }
    synchronized(sessionStateLock) {
      authoritativeSessionGeneration = generation
      backendClient.seedSessionGenerationForTesting(generation)
    }
  }

  private fun commitClientSessionLocked(
    user: RemoteAuthenticatedUser?,
    accessToken: String
  ): Pair<Long, List<java.net.HttpURLConnection>> {
    val (committedGen, detachedConnections) = backendClient.commitAuthenticatedSessionAtomically(
      user = user,
      accessToken = accessToken,
      minGenerationFloor = authoritativeSessionGeneration
    )
    authoritativeSessionGeneration = committedGen
    return committedGen to detachedConnections
  }

  private fun clearClientSessionLocked(
    invalidationEvent: SessionInvalidationEvent? = null
  ): Pair<Long, List<java.net.HttpURLConnection>> {
    val (committedGen, detachedConnections) = backendClient.clearSessionAccessTokenAtomically(
      minGenerationFloor = authoritativeSessionGeneration,
      invalidationEvent = invalidationEvent
    )
    authoritativeSessionGeneration = committedGen
    return committedGen to detachedConnections
  }

  private fun handleDirectClientMutation(command: DirectClientMutationCommand) {
    var httpJobToCancel: Job? = null
    var detachedConnections: List<java.net.HttpURLConnection> = emptyList()
    synchronized(sessionStateLock) {
      httpJobToCancel = invalidateRestoreTicketLocked(cancelInFlightHttp = true)
      when (command) {
        is DirectClientMutationCommand.SetAuthenticatedSession -> {
          val (_, detached) = commitClientSessionLocked(
            user = command.user,
            accessToken = command.accessToken
          )
          detachedConnections = detached
        }

        is DirectClientMutationCommand.SetSessionAccessToken -> {
          val normalized = command.accessToken?.trim()?.takeIf { it.isNotEmpty() }
          if (normalized == null) {
            val (_, detached) = clearClientSessionLocked()
            detachedConnections = detached
          } else {
            val existingUser = backendClient.getAuthenticatedSessionUser() ?: _sessionState.value.user
            val (_, detached) = commitClientSessionLocked(
              user = existingUser,
              accessToken = normalized
            )
            detachedConnections = detached
          }
        }

        is DirectClientMutationCommand.ClearSessionAccessToken -> {
          val (_, detached) = clearClientSessionLocked()
          detachedConnections = detached
        }
      }
    }
    httpJobToCancel?.cancel(
      CancellationException("Session restore superseded by direct client session mutation.")
    )
    backendClient.disconnectConnectionsSafely(detachedConnections)
  }

  /**
   * Authoritative HTTP 401 session invalidation gate (C1-2).
   *
   * Strict execution order:
   * 1. Complete authoritative state transition under [sessionStateLock] (acquiring leaf [clientSessionLock]).
   * 2. Release all JVM monitors and disconnect detached sockets.
   * 3. Clear persisted token using generation-safe synchronization ([tokenStoreIoLock] -> [sessionStateLock]).
   * 4. Invoke session cleanup listeners.
   * 5. Invoke internal invalidation observers.
   * 6. Invoke external invalidation listener.
   */
  internal fun handleAuthoritative401Invalidation(
    expectedGeneration: Long,
    event: SessionInvalidationEvent
  ): Boolean {
    var previousUserId: String? = null
    var httpJobToCancel: Job? = null
    var detachedConnections: List<java.net.HttpURLConnection> = emptyList()
    var committedGeneration = 0L

    // 1. Complete authoritative state transition under sessionStateLock
    val invalidated = synchronized(sessionStateLock) {
      val currentState = _sessionState.value
      val hasActiveToken = backendClient.hasActiveSessionToken()
      if (
        expectedGeneration <= 0L ||
        authoritativeSessionGeneration != expectedGeneration ||
        (!currentState.isServerAuthenticated && !hasActiveToken)
      ) {
        return@synchronized false
      }
      previousUserId = currentState.user?.id ?: backendClient.getAuthenticatedSessionUser()?.id
      httpJobToCancel = invalidateRestoreTicketLocked(cancelInFlightHttp = true)
      val (committedGen, detached) = clearClientSessionLocked(invalidationEvent = event)
      committedGeneration = committedGen
      detachedConnections = detached
      _sessionState.value = BackendAuthSessionState(
        appSessionState = AppSessionState.SESSION_EXPIRED,
        isLoading = false,
        isRestoringSession = false,
        verificationStatus = SessionVerificationStatus.EXPIRED_OR_REVOKED,
        syncOrigin = SessionSyncOrigin.LOCAL_OFFLINE_DEV,
        user = null,
        errorEn = event.messageEn,
        errorHi = event.messageHi
      )
      true
    }

    // 2. Release all JVM monitors and disconnect detached connections
    if (!invalidated) {
      return false
    }
    httpJobToCancel?.cancel(
      CancellationException("Session restore invalidated by 401 unauthorized event.")
    )
    backendClient.disconnectConnectionsSafely(detachedConnections)

    // 3. Clear persisted token using generation-safe synchronization
    synchronized(tokenStoreIoLock) {
      val shouldClearStore = synchronized(sessionStateLock) {
        authoritativeSessionGeneration == committedGeneration &&
          _sessionState.value.appSessionState != AppSessionState.SERVER_AUTHENTICATED
      }
      if (shouldClearStore) {
        tokenStore?.clearSession()
      }
    }

    // 4. Invoke session cleanup listeners
    notifySessionCleanupListeners(previousUserId)

    // 5. Invoke internal invalidation observers
    backendClient.notifyInternalInvalidationObservers(event)

    // 6. Invoke external invalidation listener
    backendClient.notifyExternalSessionInvalidationListener(event)
    return true
  }

  private fun isRestoreTicketStillValidLocked(restoreTicket: Long): Boolean {
    return restoreTicket > 0L &&
      restoreTicket >= minimumValidRestoreTicket &&
      inFlightRestoreTicket == restoreTicket
  }

  private fun invalidateRestoreTicketLocked(cancelInFlightHttp: Boolean): Job? {
    val nextTicket = NityaAyuBackendClient.computeNextGenerationOrThrow(
      currentClientGeneration = restoreTicketCounter,
      minGenerationFloor = minimumValidRestoreTicket
    )
    restoreTicketCounter = nextTicket
    minimumValidRestoreTicket = nextTicket
    inFlightRestore = null
    inFlightRestoreTicket = 0L
    val activeJob = if (cancelInFlightHttp) inFlightRestoreHttpJob else null
    if (cancelInFlightHttp) {
      inFlightRestoreHttpJob = null
    }
    return activeJob
  }

  fun addSessionCleanupListener(listener: (previousUserId: String?) -> Unit) {
    sessionCleanupListeners.add(listener)
  }

  private fun notifySessionCleanupListeners(previousUserId: String?) {
    for (listener in sessionCleanupListeners) {
      runCatching { listener(previousUserId) }
    }
  }

  fun markInitializing() {
    synchronized(sessionStateLock) {
      _sessionState.value = _sessionState.value.copy(
        appSessionState = AppSessionState.INITIALIZING,
        isLoading = true,
        errorEn = null,
        errorHi = null
      )
    }
  }

  fun isServerAuthenticated(): Boolean =
    synchronized(sessionStateLock) {
      _sessionState.value.isServerAuthenticated && backendClient.hasActiveSessionToken()
    }

  fun canExecuteProtectedServerCall(): Boolean = isServerAuthenticated()

  fun canMutatePatientDataInCurrentMode(): Boolean {
    val state = synchronized(sessionStateLock) { _sessionState.value.appSessionState }
    return state == AppSessionState.SERVER_AUTHENTICATED || state == AppSessionState.LOCAL_DEBUG_DEMO
  }

  /**
   * Transitions into Debug Demo Sandbox strictly when [isDebugBuild] is true.
   * Wipes both RAM bearer token and persisted encrypted [tokenStore] session so an old server
   * session can never be accidentally restored later.
   */
  fun enterDebugDemoSandboxSession(
    demoMobile: String,
    isDebugBuild: Boolean = com.example.DemoCredentialsProvider.isDemoModeActive
  ): Boolean {
    if (!isDebugBuild) {
      return false
    }
    var previousUserId: String? = null
    var httpJobToCancel: Job? = null
    var detachedConnections: List<java.net.HttpURLConnection> = emptyList()

    synchronized(tokenStoreIoLock) {
      synchronized(sessionStateLock) {
        previousUserId = _sessionState.value.user?.id
        httpJobToCancel = invalidateRestoreTicketLocked(cancelInFlightHttp = true)
        val (_, detached) = clearClientSessionLocked()
        detachedConnections = detached
        _sessionState.value = BackendAuthSessionState(
          appSessionState = AppSessionState.LOCAL_DEBUG_DEMO,
          isLoading = false,
          isRestoringSession = false,
          verificationStatus = SessionVerificationStatus.UNAUTHENTICATED,
          syncOrigin = SessionSyncOrigin.LOCAL_OFFLINE_DEV,
          user = null,
          demoMobile = demoMobile.trim(),
          guestSessionId = null,
          errorEn = null,
          errorHi = null
        )
      }
      tokenStore?.clearSession()
    }

    httpJobToCancel?.cancel(
      CancellationException("Session restore cancelled by entering debug demo sandbox.")
    )
    backendClient.disconnectConnectionsSafely(detachedConnections)
    notifySessionCleanupListeners(previousUserId)
    return true
  }

  /**
   * Transitions into Read-Only Guest Preview mode.
   * Wipes both RAM bearer token and persisted encrypted [tokenStore] session so Guest Preview
   * is completely isolated from any prior server session.
   */
  fun enterGuestPreviewSession(guestSessionId: String) {
    var previousUserId: String? = null
    var httpJobToCancel: Job? = null
    var detachedConnections: List<java.net.HttpURLConnection> = emptyList()

    synchronized(tokenStoreIoLock) {
      synchronized(sessionStateLock) {
        previousUserId = _sessionState.value.user?.id
        httpJobToCancel = invalidateRestoreTicketLocked(cancelInFlightHttp = true)
        val (_, detached) = clearClientSessionLocked()
        detachedConnections = detached
        _sessionState.value = BackendAuthSessionState(
          appSessionState = AppSessionState.GUEST_PREVIEW,
          isLoading = false,
          isRestoringSession = false,
          verificationStatus = SessionVerificationStatus.UNAUTHENTICATED,
          syncOrigin = SessionSyncOrigin.LOCAL_OFFLINE_DEV,
          user = null,
          demoMobile = null,
          guestSessionId = guestSessionId.trim(),
          errorEn = null,
          errorHi = null
        )
      }
      tokenStore?.clearSession()
    }

    httpJobToCancel?.cancel(
      CancellationException("Session restore cancelled by entering guest preview.")
    )
    backendClient.disconnectConnectionsSafely(detachedConnections)
    notifySessionCleanupListeners(previousUserId)
  }

  /**
   * Accepts a verified [RemoteAuthSession] handed off from `AuthScreen` to `MainActivity`.
   * If switching from a different user ID, invokes session cleanup listeners for the previous user.
   */
  fun acceptVerifiedAuthSession(session: RemoteAuthSession): Boolean {
    if (session.accessToken.isBlank() || session.user.id.isBlank()) {
      return false
    }
    var cleanupUserId: String? = null
    var httpJobToCancel: Job? = null
    var detachedConnections: List<java.net.HttpURLConnection> = emptyList()

    val accepted = synchronized(tokenStoreIoLock) {
      val store = tokenStore
      val saved = store?.saveSession(session) ?: true
      val committed = synchronized(sessionStateLock) {
        httpJobToCancel = invalidateRestoreTicketLocked(cancelInFlightHttp = true)
        val previousUserId = _sessionState.value.user?.id
        if (previousUserId != null && previousUserId != session.user.id) {
          cleanupUserId = previousUserId
        }
        if (!saved) {
          val (_, detached) = clearClientSessionLocked()
          detachedConnections = detached
          _sessionState.value = BackendAuthSessionState(
            appSessionState = AppSessionState.AUTH_ERROR,
            isLoading = false,
            verificationStatus = SessionVerificationStatus.UNAUTHENTICATED,
            syncOrigin = SessionSyncOrigin.LOCAL_OFFLINE_DEV,
            user = null,
            errorEn = "Secure session storage failed on this device.",
            errorHi = "डिवाइस पर सुरक्षित सत्र संग्रहण विफल रहा।"
          )
          false
        } else {
          val (_, detached) = commitClientSessionLocked(session.user, session.accessToken)
          detachedConnections = detached
          _sessionState.value = BackendAuthSessionState(
            appSessionState = AppSessionState.SERVER_AUTHENTICATED,
            isLoading = false,
            isRestoringSession = false,
            verificationStatus = SessionVerificationStatus.SERVER_VERIFIED,
            syncOrigin = SessionSyncOrigin.SERVER_AUTHENTICATED,
            user = session.user,
            demoMobile = null,
            guestSessionId = null,
            errorEn = null,
            errorHi = null
          )
          true
        }
      }
      if (!committed) {
        store?.clearSession()
      }
      committed
    }

    httpJobToCancel?.cancel(
      CancellationException("Session restore superseded by verified session handoff.")
    )
    backendClient.disconnectConnectionsSafely(detachedConnections)
    if (cleanupUserId != null) {
      notifySessionCleanupListeners(cleanupUserId)
    }
    return accepted
  }

  fun clearError() {
    synchronized(sessionStateLock) {
      val current = _sessionState.value
      if (current.errorEn != null || current.errorHi != null) {
        _sessionState.value = current.copy(errorEn = null, errorHi = null)
      }
    }
  }

  suspend fun registerPatientWithBackend(
    fullName: String,
    mobile: String,
    password: String
  ): BackendApiResult<RemoteAuthSession> = registerPatient(fullName, mobile, password)

  suspend fun registerPatient(
    fullName: String,
    mobile: String,
    password: String
  ): BackendApiResult<RemoteAuthSession> = authMutex.withLock {
    if (!backendClient.isBackendConfigured) {
      return@withLock BackendApiResult.OfflineMode(
        messageEn = "Local Offline Development Mode: Backend URL is not configured or verified. Patient data is kept strictly on-device.",
        messageHi = "लोकल ऑफ़लाइन डेवलपमेंट मोड: बैकएंड सर्वर कॉन्फ़िगर नहीं है। मरीज का डेटा केवल डिवाइस पर सुरक्षित है।"
      )
    }

    val cleanMobile = AuthInputValidator.normalizeMobileInput(mobile)
    val validation = AuthInputValidator.validateBackendRegistrationInput(fullName, cleanMobile, password)
    if (!validation.isValid) {
      synchronized(sessionStateLock) {
        _sessionState.value = _sessionState.value.copy(
          isLoading = false,
          errorEn = validation.errorEn,
          errorHi = validation.errorHi
        )
      }
      return@withLock BackendApiResult.ValidationError(
        messageEn = validation.errorEn,
        messageHi = validation.errorHi,
        fieldIssues = listOf(validation.errorEn)
      )
    }

    synchronized(sessionStateLock) {
      _sessionState.value = _sessionState.value.copy(
        isLoading = true,
        errorEn = null,
        errorHi = null
      )
    }

    val payload = JSONObject().apply {
      put("mobile", cleanMobile)
      put("password", password)
      put("fullName", fullName.trim())
      put("role", "PATIENT")
    }

    val result = backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/auth/register",
      requiresAuth = false,
      requestBodyJson = payload,
      responseParser = ::parseAuthSessionJson
    )

    return@withLock finalizeAuthenticatedSessionResult(
      result = result,
      expectedPatientPortal = true,
      expectedStaffPortal = false
    )
  }

  suspend fun loginWithBackend(
    mobile: String,
    password: String
  ): BackendApiResult<RemoteAuthSession> = loginPatient(mobile, password)

  suspend fun loginPatient(
    mobile: String,
    password: String
  ): BackendApiResult<RemoteAuthSession> = authMutex.withLock {
    if (!backendClient.isBackendConfigured) {
      return@withLock BackendApiResult.OfflineMode(
        messageEn = "Local Offline Development Mode: Backend URL is not configured or verified. Patient data is kept strictly on-device.",
        messageHi = "लोकल ऑफ़लाइन डेवलपमेंट मोड: बैकएंड सर्वर कॉन्फ़िगर नहीं है। मरीज का डेटा केवल डिवाइस पर सुरक्षित है।"
      )
    }

    val cleanMobile = AuthInputValidator.normalizeMobileInput(mobile)
    val validation = AuthInputValidator.validateBackendLoginInput(cleanMobile, password)
    if (!validation.isValid) {
      synchronized(sessionStateLock) {
        _sessionState.value = _sessionState.value.copy(
          isLoading = false,
          errorEn = validation.errorEn,
          errorHi = validation.errorHi
        )
      }
      return@withLock BackendApiResult.ValidationError(
        messageEn = validation.errorEn,
        messageHi = validation.errorHi,
        fieldIssues = listOf(validation.errorEn)
      )
    }

    synchronized(sessionStateLock) {
      _sessionState.value = _sessionState.value.copy(
        isLoading = true,
        errorEn = null,
        errorHi = null
      )
    }

    val payload = JSONObject().apply {
      put("mobile", cleanMobile)
      put("password", password)
    }

    val result = backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/auth/login",
      requiresAuth = false,
      requestBodyJson = payload,
      responseParser = ::parseAuthSessionJson
    )

    return@withLock finalizeAuthenticatedSessionResult(
      result = result,
      expectedPatientPortal = true,
      expectedStaffPortal = false
    )
  }

  suspend fun loginStaff(
    mobile: String,
    password: String
  ): BackendApiResult<RemoteAuthSession> = authMutex.withLock {
    if (!backendClient.isBackendConfigured) {
      return@withLock BackendApiResult.OfflineMode(
        messageEn = "Local Offline Development Mode: Backend URL is not configured or verified.",
        messageHi = "लोकल ऑफ़लाइन डेवलपमेंट मोड: बैकएंड सर्वर कॉन्फ़िगर नहीं है।"
      )
    }

    val cleanMobile = AuthInputValidator.normalizeMobileInput(mobile)
    val validation = AuthInputValidator.validateBackendLoginInput(cleanMobile, password)
    if (!validation.isValid) {
      synchronized(sessionStateLock) {
        _sessionState.value = _sessionState.value.copy(
          isLoading = false,
          errorEn = validation.errorEn,
          errorHi = validation.errorHi
        )
      }
      return@withLock BackendApiResult.ValidationError(
        messageEn = validation.errorEn,
        messageHi = validation.errorHi,
        fieldIssues = listOf(validation.errorEn)
      )
    }

    synchronized(sessionStateLock) {
      _sessionState.value = _sessionState.value.copy(
        isLoading = true,
        errorEn = null,
        errorHi = null
      )
    }

    val payload = JSONObject().apply {
      put("mobile", cleanMobile)
      put("password", password)
    }

    val result = backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/auth/login",
      requiresAuth = false,
      requestBodyJson = payload,
      responseParser = ::parseAuthSessionJson
    )

    return@withLock finalizeAuthenticatedSessionResult(
      result = result,
      expectedPatientPortal = false,
      expectedStaffPortal = true
    )
  }

  /**
   * Restores an encrypted session from [tokenStore] and verifies it against `GET /api/v1/auth/me`.
   *
   * - If no session exists (or corrupted ciphertext was wiped fail-closed): returns [SessionRestoreResult.NoStoredSession].
   * - If `200 OK`: updates encrypted store and marks [BackendAuthSessionState.isServerAuthenticated] = `true`.
   * - If `401` (`TOKEN_EXPIRED`, `INVALID_TOKEN`, `UNAUTHORIZED`) or deactivated account: wipes [tokenStore]
   *   and RAM token, returning [SessionRestoreResult.ExpiredOrRevoked].
   * - If `NetworkError` / timeout / offline: keeps encrypted token intact in [tokenStore] for later retry,
   *   clears active RAM bearer token, and marks state as [SessionVerificationStatus.OFFLINE_CACHED_UNVERIFIED]
   *   (`isServerAuthenticated = false`).
   */
  suspend fun restoreAndVerifyPersistedSession(): SessionRestoreResult {
    val callerJob = currentCoroutineContext()[Job]
    val existingDeferred: kotlinx.coroutines.CompletableDeferred<SessionRestoreResult>?
    val ownDeferred: kotlinx.coroutines.CompletableDeferred<SessionRestoreResult>?
    val allocatedTicket: Long
    val createdHttpJob: Job?

    synchronized(sessionStateLock) {
      val current = inFlightRestore
      if (
        current != null &&
        current.isActive &&
        inFlightRestoreTicket > 0L &&
        inFlightRestoreTicket >= minimumValidRestoreTicket
      ) {
        existingDeferred = current
        ownDeferred = null
        allocatedTicket = inFlightRestoreTicket
        createdHttpJob = null
      } else {
        existingDeferred = null
        val nextTicket = NityaAyuBackendClient.computeNextGenerationOrThrow(
          currentClientGeneration = restoreTicketCounter,
          minGenerationFloor = minimumValidRestoreTicket
        )
        restoreTicketCounter = nextTicket
        allocatedTicket = nextTicket
        val created = kotlinx.coroutines.CompletableDeferred<SessionRestoreResult>()
        val job = Job(callerJob)
        inFlightRestore = created
        inFlightRestoreTicket = allocatedTicket
        inFlightRestoreHttpJob = job
        ownDeferred = created
        createdHttpJob = job
      }
    }

    if (existingDeferred != null) {
      return existingDeferred.await()
    }

    val deferred = checkNotNull(ownDeferred)
    val restoreHttpJob = checkNotNull(createdHttpJob)
    return try {
      val outcome = executeRestoreAndVerifyPersistedSessionInternal(
        restoreTicket = allocatedTicket,
        restoreHttpJob = restoreHttpJob
      )
      deferred.complete(outcome)
      outcome
    } catch (t: Throwable) {
      deferred.completeExceptionally(t)
      throw t
    } finally {
      restoreHttpJob.cancel()
      backendClient.abortActiveRestoreConnections(allocatedTicket)
      synchronized(sessionStateLock) {
        if (inFlightRestore === deferred) {
          inFlightRestore = null
        }
        if (inFlightRestoreTicket == allocatedTicket) {
          inFlightRestoreTicket = 0L
        }
        if (inFlightRestoreHttpJob === restoreHttpJob) {
          inFlightRestoreHttpJob = null
        }
      }
    }
  }

  private suspend fun executeRestoreAndVerifyPersistedSessionInternal(
    restoreTicket: Long,
    restoreHttpJob: Job
  ): SessionRestoreResult {
    val store = tokenStore
    if (store == null) {
      var detachedConnections: List<java.net.HttpURLConnection> = emptyList()
      synchronized(sessionStateLock) {
        if (!isRestoreTicketStillValidLocked(restoreTicket)) {
          return SessionRestoreResult.NoStoredSession
        }
        val (_, detached) = clearClientSessionLocked()
        detachedConnections = detached
        _sessionState.value = BackendAuthSessionState(
          appSessionState = AppSessionState.UNAUTHENTICATED
        )
      }
      backendClient.disconnectConnectionsSafely(detachedConnections)
      return SessionRestoreResult.NoStoredSession
    }

    val canLoad = synchronized(sessionStateLock) {
      isRestoreTicketStillValidLocked(restoreTicket)
    }
    if (!canLoad) {
      return SessionRestoreResult.NoStoredSession
    }

    val persisted = synchronized(tokenStoreIoLock) {
      store.loadSession()
    }
    if (persisted == null) {
      var detachedConnections: List<java.net.HttpURLConnection> = emptyList()
      synchronized(sessionStateLock) {
        if (!isRestoreTicketStillValidLocked(restoreTicket)) {
          return SessionRestoreResult.NoStoredSession
        }
        val (_, detached) = clearClientSessionLocked()
        detachedConnections = detached
        _sessionState.value = BackendAuthSessionState(
          appSessionState = AppSessionState.UNAUTHENTICATED
        )
      }
      backendClient.disconnectConnectionsSafely(detachedConnections)
      return SessionRestoreResult.NoStoredSession
    }

    var preRestoreDetached: List<java.net.HttpURLConnection> = emptyList()
    val preparedRestore = synchronized(sessionStateLock) {
      if (!isRestoreTicketStillValidLocked(restoreTicket)) {
        false
      } else {
        // Blocker 1 (Restore Token Isolation):
        // Never set persisted.accessToken globally via backendClient.setSessionAccessToken() before
        // GET /api/v1/auth/me succeeds. Keep global ephemeralAccessToken cleared while the restore
        // verification request is in flight.
        val (_, detached) = clearClientSessionLocked()
        preRestoreDetached = detached
        _sessionState.value = BackendAuthSessionState(
          appSessionState = AppSessionState.RESTORING_SESSION,
          isLoading = true,
          isRestoringSession = true,
          verificationStatus = SessionVerificationStatus.VERIFYING,
          syncOrigin = SessionSyncOrigin.LOCAL_OFFLINE_DEV,
          user = persisted.user
        )
        true
      }
    }
    backendClient.disconnectConnectionsSafely(preRestoreDetached)
    if (!preparedRestore) {
      return SessionRestoreResult.NoStoredSession
    }

    val meResult = try {
      withContext(restoreHttpJob) {
        backendClient.executeJsonRequest(
          method = "GET",
          path = "/api/v1/auth/me",
          requiresAuth = true,
          bearerTokenOverride = persisted.accessToken,
          expectedSessionGeneration = 0L,
          restoreRequestTicket = restoreTicket,
          registerInActiveConnectionsWhenOverridePresent = true,
          suppressSessionInvalidationOn401 = true,
          responseParser = ::parseUserJson
        )
      }
    } catch (cancelEx: CancellationException) {
      currentCoroutineContext().ensureActive()
      return SessionRestoreResult.NoStoredSession
    } finally {
      backendClient.abortActiveRestoreConnections(restoreTicket)
    }

    val validAfterHttp = synchronized(sessionStateLock) {
      isRestoreTicketStillValidLocked(restoreTicket)
    }
    if (!validAfterHttp) {
      return SessionRestoreResult.NoStoredSession
    }

    when (meResult) {
      is BackendApiResult.Success -> {
        val verifiedUser = meResult.data
        if (!verifiedUser.isActive) {
          val msgEn = "Account is deactivated. Please contact hospital support."
          val msgHi = "खाता निष्क्रिय कर दिया गया है। कृपया अस्पताल सहायता से संपर्क करें।"
          var detachedConnections: List<java.net.HttpURLConnection> = emptyList()
          val expiredApplied = synchronized(tokenStoreIoLock) {
            val applied = synchronized(sessionStateLock) {
              if (!isRestoreTicketStillValidLocked(restoreTicket)) {
                false
              } else {
                val (_, detached) = clearClientSessionLocked()
                detachedConnections = detached
                _sessionState.value = BackendAuthSessionState(
                  appSessionState = AppSessionState.SESSION_EXPIRED,
                  isLoading = false,
                  isRestoringSession = false,
                  verificationStatus = SessionVerificationStatus.EXPIRED_OR_REVOKED,
                  syncOrigin = SessionSyncOrigin.LOCAL_OFFLINE_DEV,
                  user = null,
                  errorEn = msgEn,
                  errorHi = msgHi
                )
                true
              }
            }
            if (applied) {
              store.clearSession()
            }
            applied
          }
          backendClient.disconnectConnectionsSafely(detachedConnections)
          if (!expiredApplied) {
            return SessionRestoreResult.NoStoredSession
          }
          notifySessionCleanupListeners(persisted.user.id)
          return SessionRestoreResult.ExpiredOrRevoked(
            code = BackendErrorCodes.INSUFFICIENT_PERMISSIONS,
            reason = SessionInvalidationReason.REVOKED_OR_INVALID,
            messageEn = msgEn,
            messageHi = msgHi,
            expiredUserId = persisted.user.id
          )
        }

        val refreshedSession = RemoteAuthSession(
          user = verifiedUser,
          accessToken = persisted.accessToken,
          expiresIn = persisted.expiresIn
        )
        var storageFailedDuringCommit = false
        var detachedConnections: List<java.net.HttpURLConnection> = emptyList()
        val committed = synchronized(tokenStoreIoLock) {
          val stillValidBeforeSave = synchronized(sessionStateLock) {
            isRestoreTicketStillValidLocked(restoreTicket)
          }
          if (!stillValidBeforeSave) {
            false
          } else {
            val saved = store.saveSession(refreshedSession, savedAtEpochMs = persisted.savedAtEpochMs)
            val applied = synchronized(sessionStateLock) {
              if (!isRestoreTicketStillValidLocked(restoreTicket)) {
                false
              } else if (!saved) {
                storageFailedDuringCommit = true
                val (_, detached) = clearClientSessionLocked()
                detachedConnections = detached
                val msgEn = "Unable to update secure session storage on this device. Please sign in again."
                val msgHi = "डिवाइस पर सुरक्षित सत्र संग्रहण अपडेट नहीं हो सका। कृपया पुनः लॉगिन करें।"
                _sessionState.value = BackendAuthSessionState(
                  appSessionState = AppSessionState.UNAUTHENTICATED,
                  isLoading = false,
                  isRestoringSession = false,
                  verificationStatus = SessionVerificationStatus.UNAUTHENTICATED,
                  syncOrigin = SessionSyncOrigin.LOCAL_OFFLINE_DEV,
                  user = null,
                  errorEn = msgEn,
                  errorHi = msgHi
                )
                false
              } else {
                val (_, detached) = commitClientSessionLocked(verifiedUser, persisted.accessToken)
                detachedConnections = detached
                _sessionState.value = BackendAuthSessionState(
                  appSessionState = AppSessionState.SERVER_AUTHENTICATED,
                  isLoading = false,
                  isRestoringSession = false,
                  verificationStatus = SessionVerificationStatus.SERVER_VERIFIED,
                  syncOrigin = SessionSyncOrigin.SERVER_AUTHENTICATED,
                  user = verifiedUser,
                  errorEn = null,
                  errorHi = null
                )
                true
              }
            }
            if (!applied && storageFailedDuringCommit) {
              store.clearSession()
            }
            applied
          }
        }
        backendClient.disconnectConnectionsSafely(detachedConnections)
        if (!committed) {
          if (storageFailedDuringCommit) {
            notifySessionCleanupListeners(persisted.user.id)
          }
          return SessionRestoreResult.NoStoredSession
        }
        return SessionRestoreResult.Verified(
          user = verifiedUser,
          requestId = meResult.requestId
        )
      }

      is BackendApiResult.Unauthorized -> {
        var detachedConnections: List<java.net.HttpURLConnection> = emptyList()
        val expiredApplied = synchronized(tokenStoreIoLock) {
          val applied = synchronized(sessionStateLock) {
            if (!isRestoreTicketStillValidLocked(restoreTicket)) {
              false
            } else {
              val (_, detached) = clearClientSessionLocked()
              detachedConnections = detached
              _sessionState.value = BackendAuthSessionState(
                appSessionState = AppSessionState.SESSION_EXPIRED,
                isLoading = false,
                isRestoringSession = false,
                verificationStatus = SessionVerificationStatus.EXPIRED_OR_REVOKED,
                syncOrigin = SessionSyncOrigin.LOCAL_OFFLINE_DEV,
                user = null,
                errorEn = meResult.messageEn,
                errorHi = meResult.messageHi
              )
              true
            }
          }
          if (applied) {
            store.clearSession()
          }
          applied
        }
        backendClient.disconnectConnectionsSafely(detachedConnections)
        if (!expiredApplied) {
          return SessionRestoreResult.NoStoredSession
        }
        notifySessionCleanupListeners(persisted.user.id)
        return SessionRestoreResult.ExpiredOrRevoked(
          code = meResult.code,
          reason = meResult.reason,
          messageEn = meResult.messageEn,
          messageHi = meResult.messageHi,
          expiredUserId = persisted.user.id
        )
      }

      is BackendApiResult.NetworkError -> {
        // Keep encrypted token in SecureSessionTokenStore, but clear active RAM bearer token
        // and never claim verified server authentication while offline.
        var detachedConnections: List<java.net.HttpURLConnection> = emptyList()
        val offlineApplied = synchronized(sessionStateLock) {
          if (!isRestoreTicketStillValidLocked(restoreTicket)) {
            false
          } else {
            val (_, detached) = clearClientSessionLocked()
            detachedConnections = detached
            _sessionState.value = BackendAuthSessionState(
              appSessionState = AppSessionState.OFFLINE_UNVERIFIED,
              isLoading = false,
              isRestoringSession = false,
              verificationStatus = SessionVerificationStatus.OFFLINE_CACHED_UNVERIFIED,
              syncOrigin = SessionSyncOrigin.LOCAL_OFFLINE_DEV,
              user = persisted.user,
              errorEn = meResult.messageEn,
              errorHi = meResult.messageHi
            )
            true
          }
        }
        backendClient.disconnectConnectionsSafely(detachedConnections)
        if (!offlineApplied) {
          return SessionRestoreResult.NoStoredSession
        }
        return SessionRestoreResult.OfflineUnverified(
          cachedUser = persisted.user,
          isTimeout = meResult.isTimeout,
          noticeEn = meResult.messageEn,
          noticeHi = meResult.messageHi
        )
      }

      is BackendApiResult.OfflineMode -> {
        var detachedConnections: List<java.net.HttpURLConnection> = emptyList()
        val offlineApplied = synchronized(sessionStateLock) {
          if (!isRestoreTicketStillValidLocked(restoreTicket)) {
            false
          } else {
            val (_, detached) = clearClientSessionLocked()
            detachedConnections = detached
            _sessionState.value = BackendAuthSessionState(
              appSessionState = AppSessionState.OFFLINE_UNVERIFIED,
              isLoading = false,
              isRestoringSession = false,
              verificationStatus = SessionVerificationStatus.OFFLINE_CACHED_UNVERIFIED,
              syncOrigin = SessionSyncOrigin.LOCAL_OFFLINE_DEV,
              user = persisted.user,
              errorEn = meResult.messageEn,
              errorHi = meResult.messageHi
            )
            true
          }
        }
        backendClient.disconnectConnectionsSafely(detachedConnections)
        if (!offlineApplied) {
          return SessionRestoreResult.NoStoredSession
        }
        return SessionRestoreResult.OfflineUnverified(
          cachedUser = persisted.user,
          isTimeout = false,
          noticeEn = meResult.messageEn,
          noticeHi = meResult.messageHi
        )
      }

      is BackendApiResult.ApiError -> {
        if (meResult.statusCode == 403 || meResult.statusCode == 404) {
          var detachedConnections: List<java.net.HttpURLConnection> = emptyList()
          val expiredApplied = synchronized(tokenStoreIoLock) {
            val applied = synchronized(sessionStateLock) {
              if (!isRestoreTicketStillValidLocked(restoreTicket)) {
                false
              } else {
                val (_, detached) = clearClientSessionLocked()
                detachedConnections = detached
                _sessionState.value = BackendAuthSessionState(
                  appSessionState = AppSessionState.SESSION_EXPIRED,
                  isLoading = false,
                  isRestoringSession = false,
                  verificationStatus = SessionVerificationStatus.EXPIRED_OR_REVOKED,
                  syncOrigin = SessionSyncOrigin.LOCAL_OFFLINE_DEV,
                  user = null,
                  errorEn = meResult.messageEn,
                  errorHi = meResult.messageHi
                )
                true
              }
            }
            if (applied) {
              store.clearSession()
            }
            applied
          }
          backendClient.disconnectConnectionsSafely(detachedConnections)
          if (!expiredApplied) {
            return SessionRestoreResult.NoStoredSession
          }
          notifySessionCleanupListeners(persisted.user.id)
          return SessionRestoreResult.ExpiredOrRevoked(
            code = meResult.code,
            reason = SessionInvalidationReason.REVOKED_OR_INVALID,
            messageEn = meResult.messageEn,
            messageHi = meResult.messageHi,
            expiredUserId = persisted.user.id
          )
        }

        // Transient 5xx server error: preserve encrypted token, mark unverified offline cached
        var detachedConnections: List<java.net.HttpURLConnection> = emptyList()
        val offlineApplied = synchronized(sessionStateLock) {
          if (!isRestoreTicketStillValidLocked(restoreTicket)) {
            false
          } else {
            val (_, detached) = clearClientSessionLocked()
            detachedConnections = detached
            _sessionState.value = BackendAuthSessionState(
              appSessionState = AppSessionState.OFFLINE_UNVERIFIED,
              isLoading = false,
              isRestoringSession = false,
              verificationStatus = SessionVerificationStatus.OFFLINE_CACHED_UNVERIFIED,
              syncOrigin = SessionSyncOrigin.LOCAL_OFFLINE_DEV,
              user = persisted.user,
              errorEn = meResult.messageEn,
              errorHi = meResult.messageHi
            )
            true
          }
        }
        backendClient.disconnectConnectionsSafely(detachedConnections)
        if (!offlineApplied) {
          return SessionRestoreResult.NoStoredSession
        }
        return SessionRestoreResult.OfflineUnverified(
          cachedUser = persisted.user,
          isTimeout = false,
          noticeEn = meResult.messageEn,
          noticeHi = meResult.messageHi
        )
      }

      is BackendApiResult.ValidationError -> {
        var detachedConnections: List<java.net.HttpURLConnection> = emptyList()
        val expiredApplied = synchronized(tokenStoreIoLock) {
          val applied = synchronized(sessionStateLock) {
            if (!isRestoreTicketStillValidLocked(restoreTicket)) {
              false
            } else {
              val (_, detached) = clearClientSessionLocked()
              detachedConnections = detached
              _sessionState.value = BackendAuthSessionState(
                appSessionState = AppSessionState.SESSION_EXPIRED,
                isLoading = false,
                isRestoringSession = false,
                verificationStatus = SessionVerificationStatus.EXPIRED_OR_REVOKED,
                syncOrigin = SessionSyncOrigin.LOCAL_OFFLINE_DEV,
                user = null,
                errorEn = meResult.messageEn,
                errorHi = meResult.messageHi
              )
              true
            }
          }
          if (applied) {
            store.clearSession()
          }
          applied
        }
        backendClient.disconnectConnectionsSafely(detachedConnections)
        if (!expiredApplied) {
          return SessionRestoreResult.NoStoredSession
        }
        notifySessionCleanupListeners(persisted.user.id)
        return SessionRestoreResult.ExpiredOrRevoked(
          code = BackendErrorCodes.VALIDATION_ERROR,
          reason = SessionInvalidationReason.REVOKED_OR_INVALID,
          messageEn = meResult.messageEn,
          messageHi = meResult.messageHi,
          expiredUserId = persisted.user.id
        )
      }
    }
  }

  suspend fun getMe(): BackendApiResult<RemoteAuthenticatedUser> = authMutex.withLock {
    val expectedGeneration = currentAuthoritativeGeneration
    val result = backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/auth/me",
      requiresAuth = true,
      expectedSessionGeneration = expectedGeneration,
      responseParser = ::parseUserJson
    )

    when (result) {
      is BackendApiResult.Success -> {
        var detachedConnections: List<java.net.HttpURLConnection> = emptyList()
        synchronized(tokenStoreIoLock) {
          var tokenToPersist: String? = null
          synchronized(sessionStateLock) {
            if (authoritativeSessionGeneration == expectedGeneration && backendClient.hasActiveSessionToken()) {
              val existingToken = backendClient.peekAccessTokenForRevocation()
              if (!existingToken.isNullOrBlank()) {
                val (_, detached) = commitClientSessionLocked(result.data, existingToken)
                detachedConnections = detached
                tokenToPersist = existingToken
                _sessionState.value = BackendAuthSessionState(
                  appSessionState = AppSessionState.SERVER_AUTHENTICATED,
                  isLoading = false,
                  isRestoringSession = false,
                  verificationStatus = SessionVerificationStatus.SERVER_VERIFIED,
                  syncOrigin = SessionSyncOrigin.SERVER_AUTHENTICATED,
                  user = result.data
                )
              }
            }
          }
          if (!tokenToPersist.isNullOrBlank()) {
            tokenStore?.saveSession(
              RemoteAuthSession(
                user = result.data,
                accessToken = tokenToPersist!!,
                expiresIn = "15m"
              )
            )
          }
        }
        backendClient.disconnectConnectionsSafely(detachedConnections)
      }
      is BackendApiResult.Unauthorized -> {
        // If handleAuthoritative401Invalidation already transitioned the session, do not duplicate.
        var previousUserId: String? = null
        var detachedConnections: List<java.net.HttpURLConnection> = emptyList()
        var transitionedHere = false
        synchronized(tokenStoreIoLock) {
          synchronized(sessionStateLock) {
            if (
              authoritativeSessionGeneration == expectedGeneration &&
              _sessionState.value.appSessionState != AppSessionState.SESSION_EXPIRED
            ) {
              previousUserId = _sessionState.value.user?.id
              val (_, detached) = clearClientSessionLocked()
              detachedConnections = detached
              _sessionState.value = BackendAuthSessionState(
                appSessionState = AppSessionState.SESSION_EXPIRED,
                isLoading = false,
                isRestoringSession = false,
                verificationStatus = SessionVerificationStatus.EXPIRED_OR_REVOKED,
                syncOrigin = SessionSyncOrigin.LOCAL_OFFLINE_DEV,
                user = null,
                errorEn = result.messageEn,
                errorHi = result.messageHi
              )
              transitionedHere = true
            }
          }
          if (transitionedHere) {
            tokenStore?.clearSession()
          }
        }
        backendClient.disconnectConnectionsSafely(detachedConnections)
        if (transitionedHere) {
          notifySessionCleanupListeners(previousUserId)
        }
      }
      else -> Unit
    }
    return@withLock result
  }

  /**
   * Immediately revokes and clears local session state (RAM token, encrypted [tokenStore],
   * active authenticated HTTP connections, and [_sessionState]) without waiting for network I/O.
   *
   * Returns the captured `(previousUserId, tokenToRevoke)` pair so the caller can perform
   * immediate local Room cleanup and dispatch [dispatchBestEffortServerLogout] asynchronously.
   */
  fun clearLocalSessionImmediatelyForLogout(): Pair<String?, String?> {
    var previousUserId: String? = null
    var tokenToRevoke: String? = null
    var httpJobToCancel: Job? = null
    var detachedConnections: List<java.net.HttpURLConnection> = emptyList()

    synchronized(tokenStoreIoLock) {
      val persistedSession = tokenStore?.loadSession()
      synchronized(sessionStateLock) {
        previousUserId = _sessionState.value.user?.id ?: persistedSession?.user?.id
        tokenToRevoke = backendClient.peekAccessTokenForRevocation() ?: persistedSession?.accessToken
        httpJobToCancel = invalidateRestoreTicketLocked(cancelInFlightHttp = true)
        val (_, detached) = clearClientSessionLocked()
        detachedConnections = detached
        _sessionState.value = BackendAuthSessionState(
          appSessionState = AppSessionState.UNAUTHENTICATED
        )
      }
      tokenStore?.clearSession()
    }

    httpJobToCancel?.cancel(
      CancellationException("Session restore cancelled by explicit logout.")
    )
    backendClient.disconnectConnectionsSafely(detachedConnections)
    notifySessionCleanupListeners(previousUserId)
    return previousUserId to tokenToRevoke
  }

  /**
   * Sends a best-effort `POST /api/v1/auth/logout` request using the already-revoked local token
   * snapshot so the server can record the `jti` revocation without holding up local UI or Room cleanup,
   * and without ever re-activating the logged-out session if a stale response arrives.
   */
  suspend fun dispatchBestEffortServerLogout(tokenToRevoke: String?): BackendApiResult<RemoteLogoutResponse> {
    if (tokenToRevoke.isNullOrBlank()) {
      return BackendApiResult.Unauthorized(
        code = BackendErrorCodes.UNAUTHORIZED,
        reason = SessionInvalidationReason.UNAUTHORIZED,
        messageEn = "Session already cleared locally.",
        messageHi = "सत्र पहले ही स्थानीय रूप से समाप्त कर दिया गया है।"
      )
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/auth/logout",
      requiresAuth = true,
      requestBodyJson = JSONObject(),
      bearerTokenOverride = tokenToRevoke,
      suppressSessionInvalidationOn401 = true,
      responseParser = { json ->
        RemoteLogoutResponse(
          loggedOut = json.optBoolean("loggedOut", true),
          revokedAt = json.optString("revokedAt", "")
        )
      }
    )
  }

  /**
   * Synchronizes the signed-in account's language preference with the shared backend profile.
   * The caller persists locally first, so language switching remains available offline.
   */
  suspend fun updatePreferredLocale(locale: String): BackendApiResult<RemoteAuthenticatedUser> {
    val supportedLocales = setOf(
      "hi-IN", "en-IN", "hi-Latn-IN", "mr-IN", "gu-IN", "ta-IN", "te-IN", "bn-IN", "pa-IN"
    )
    if (locale !in supportedLocales) {
      return BackendApiResult.ValidationError(
        messageEn = "Unsupported language selection.",
        messageHi = "चुनी गई भाषा उपलब्ध नहीं है।",
        fieldIssues = listOf("preferredLocale")
      )
    }
    if (!_sessionState.value.isServerAuthenticated) {
      return BackendApiResult.Unauthorized(
        code = BackendErrorCodes.UNAUTHORIZED,
        reason = SessionInvalidationReason.UNAUTHORIZED,
        messageEn = "Sign in to synchronize your language preference.",
        messageHi = "भाषा सभी डिवाइस पर सहेजने के लिए लॉगिन करें।"
      )
    }
    return backendClient.executeJsonRequest(
      method = "PATCH",
      path = "/api/v1/auth/preferences/language",
      requiresAuth = true,
      requestBodyJson = JSONObject().put("preferredLocale", locale),
      responseParser = ::parseUserJson
    )
  }

  suspend fun logoutSession(): BackendApiResult<RemoteLogoutResponse> = logout()

  suspend fun logout(): BackendApiResult<RemoteLogoutResponse> = authMutex.withLock {
    val (_, tokenToRevoke) = clearLocalSessionImmediatelyForLogout()
    return@withLock dispatchBestEffortServerLogout(tokenToRevoke)
  }

  private fun finalizeAuthenticatedSessionResult(
    result: BackendApiResult<RemoteAuthSession>,
    expectedPatientPortal: Boolean,
    expectedStaffPortal: Boolean
  ): BackendApiResult<RemoteAuthSession> {
    return when (result) {
      is BackendApiResult.Success -> {
        val session = result.data
        var cleanupUserId: String? = null
        var httpJobToCancel: Job? = null
        var detachedConnections: List<java.net.HttpURLConnection> = emptyList()

        val outcome = synchronized(tokenStoreIoLock) {
          val roleMismatchPatient = expectedPatientPortal && session.user.role != "PATIENT"
          val roleMismatchStaff = expectedStaffPortal && session.user.role !in CLINICAL_STAFF_ROLES

          if (roleMismatchPatient || roleMismatchStaff) {
            val apiError = synchronized(sessionStateLock) {
              httpJobToCancel = invalidateRestoreTicketLocked(cancelInFlightHttp = false)
              val (_, detached) = clearClientSessionLocked()
              detachedConnections = detached
              val msgEn = if (roleMismatchPatient) {
                "Role mismatch: Account role '${session.user.role}' cannot sign in to the Patient Portal."
              } else {
                "Unauthorized clinical role: Account role '${session.user.role}' is not authorized for the Clinical Staff Portal."
              }
              val msgHi = if (roleMismatchPatient) {
                "खाता भूमिका असंगत: '${session.user.role}' मरीज पोर्टल में लॉगिन नहीं कर सकता।"
              } else {
                "अनधिकृत क्लिनिकल भूमिका: '${session.user.role}' को स्टाफ पोर्टल की अनुमति नहीं है।"
              }
              _sessionState.value = BackendAuthSessionState(
                appSessionState = AppSessionState.AUTH_ERROR,
                isLoading = false,
                verificationStatus = SessionVerificationStatus.UNAUTHENTICATED,
                syncOrigin = SessionSyncOrigin.LOCAL_OFFLINE_DEV,
                user = null,
                errorEn = msgEn,
                errorHi = msgHi
              )
              BackendApiResult.ApiError(
                statusCode = 403,
                code = BackendErrorCodes.INSUFFICIENT_PERMISSIONS,
                messageEn = msgEn,
                messageHi = msgHi,
                requestId = result.requestId
              )
            }
            tokenStore?.clearSession()
            apiError
          } else {
            val store = tokenStore
            val saved = store?.saveSession(session) ?: true
            if (!saved) {
              val storageError = synchronized(sessionStateLock) {
                httpJobToCancel = invalidateRestoreTicketLocked(cancelInFlightHttp = false)
                val (_, detached) = clearClientSessionLocked()
                detachedConnections = detached
                val msgEn = "Secure session storage failed on this device. Sign-in was aborted for safety."
                val msgHi = "डिवाइस पर सुरक्षित सत्र संग्रहण विफल रहा। सुरक्षा कारणों से लॉगिन रोक दिया गया है।"
                _sessionState.value = BackendAuthSessionState(
                  appSessionState = AppSessionState.AUTH_ERROR,
                  isLoading = false,
                  verificationStatus = SessionVerificationStatus.UNAUTHENTICATED,
                  syncOrigin = SessionSyncOrigin.LOCAL_OFFLINE_DEV,
                  user = null,
                  errorEn = msgEn,
                  errorHi = msgHi
                )
                BackendApiResult.ApiError(
                  statusCode = 500,
                  code = BackendErrorCodes.INTERNAL_ERROR,
                  messageEn = msgEn,
                  messageHi = msgHi,
                  requestId = result.requestId
                )
              }
              store?.clearSession()
              storageError
            } else {
              synchronized(sessionStateLock) {
                httpJobToCancel = invalidateRestoreTicketLocked(cancelInFlightHttp = false)
                val previousUserId = _sessionState.value.user?.id
                if (previousUserId != null && previousUserId != session.user.id) {
                  cleanupUserId = previousUserId
                }
                val (_, detached) = commitClientSessionLocked(session.user, session.accessToken)
                detachedConnections = detached
                _sessionState.value = BackendAuthSessionState(
                  appSessionState = AppSessionState.SERVER_AUTHENTICATED,
                  isLoading = false,
                  isRestoringSession = false,
                  verificationStatus = SessionVerificationStatus.SERVER_VERIFIED,
                  syncOrigin = SessionSyncOrigin.SERVER_AUTHENTICATED,
                  user = session.user,
                  errorEn = null,
                  errorHi = null
                )
                result
              }
            }
          }
        }

        httpJobToCancel?.cancel(
          CancellationException("Session restore superseded by new login.")
        )
        backendClient.disconnectConnectionsSafely(detachedConnections)
        if (cleanupUserId != null) {
          notifySessionCleanupListeners(cleanupUserId)
        }
        outcome
      }

      is BackendApiResult.Unauthorized -> {
        var detachedConnections: List<java.net.HttpURLConnection> = emptyList()
        synchronized(sessionStateLock) {
          val current = _sessionState.value
          if (current.isServerAuthenticated && backendClient.hasActiveSessionToken()) {
            _sessionState.value = current.copy(
              isLoading = false,
              errorEn = result.messageEn,
              errorHi = result.messageHi
            )
          } else {
            val (_, detached) = clearClientSessionLocked()
            detachedConnections = detached
            _sessionState.value = BackendAuthSessionState(
              appSessionState = AppSessionState.AUTH_ERROR,
              isLoading = false,
              verificationStatus = SessionVerificationStatus.UNAUTHENTICATED,
              syncOrigin = SessionSyncOrigin.LOCAL_OFFLINE_DEV,
              user = null,
              errorEn = result.messageEn,
              errorHi = result.messageHi
            )
          }
        }
        backendClient.disconnectConnectionsSafely(detachedConnections)
        result
      }

      is BackendApiResult.ValidationError -> {
        synchronized(sessionStateLock) {
          val current = _sessionState.value
          _sessionState.value = current.copy(
            appSessionState = if (current.isServerAuthenticated) AppSessionState.SERVER_AUTHENTICATED else AppSessionState.AUTH_ERROR,
            isLoading = false,
            errorEn = result.messageEn,
            errorHi = result.messageHi
          )
        }
        result
      }

      is BackendApiResult.ApiError -> {
        synchronized(sessionStateLock) {
          val current = _sessionState.value
          _sessionState.value = current.copy(
            appSessionState = if (current.isServerAuthenticated) AppSessionState.SERVER_AUTHENTICATED else AppSessionState.AUTH_ERROR,
            isLoading = false,
            errorEn = result.messageEn,
            errorHi = result.messageHi
          )
        }
        result
      }

      is BackendApiResult.NetworkError -> {
        synchronized(sessionStateLock) {
          val current = _sessionState.value
          _sessionState.value = current.copy(
            appSessionState = if (current.isServerAuthenticated) AppSessionState.SERVER_AUTHENTICATED else AppSessionState.AUTH_ERROR,
            isLoading = false,
            errorEn = result.messageEn,
            errorHi = result.messageHi
          )
        }
        result
      }

      is BackendApiResult.OfflineMode -> {
        synchronized(sessionStateLock) {
          val current = _sessionState.value
          _sessionState.value = current.copy(
            appSessionState = if (current.isServerAuthenticated) AppSessionState.SERVER_AUTHENTICATED else AppSessionState.AUTH_ERROR,
            isLoading = false,
            errorEn = result.messageEn,
            errorHi = result.messageHi
          )
        }
        result
      }
    }
  }
}
