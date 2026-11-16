package com.example.data.remote

import com.example.AuthInputValidator
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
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
      "OPERATIONS_ADMIN",
      "SUPER_ADMIN"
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
        updatedAt = json.optString("updatedAt", "")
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
  private val restoreCoordinationLock = Any()
  private var inFlightRestore: kotlinx.coroutines.CompletableDeferred<SessionRestoreResult>? = null
  private val sessionCleanupListeners = java.util.concurrent.CopyOnWriteArrayList<(previousUserId: String?) -> Unit>()
  private val _sessionState = MutableStateFlow(BackendAuthSessionState())
  val sessionState: StateFlow<BackendAuthSessionState> = _sessionState.asStateFlow()

  init {
    backendClient.addInternalSessionInvalidationObserver { event ->
      val previousUserId = _sessionState.value.user?.id
      tokenStore?.clearSession()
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
      notifySessionCleanupListeners(previousUserId)
    }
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
    _sessionState.value = _sessionState.value.copy(
      appSessionState = AppSessionState.INITIALIZING,
      isLoading = true,
      errorEn = null,
      errorHi = null
    )
  }

  fun isServerAuthenticated(): Boolean =
    _sessionState.value.isServerAuthenticated && backendClient.hasActiveSessionToken()

  fun canExecuteProtectedServerCall(): Boolean = isServerAuthenticated()

  fun canMutatePatientDataInCurrentMode(): Boolean {
    val state = _sessionState.value.appSessionState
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
    val previousUserId = _sessionState.value.user?.id
    tokenStore?.clearSession()
    backendClient.clearSessionAccessToken()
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
    notifySessionCleanupListeners(previousUserId)
    return true
  }

  /**
   * Transitions into Read-Only Guest Preview mode.
   * Wipes both RAM bearer token and persisted encrypted [tokenStore] session so Guest Preview
   * is completely isolated from any prior server session.
   */
  fun enterGuestPreviewSession(guestSessionId: String) {
    val previousUserId = _sessionState.value.user?.id
    tokenStore?.clearSession()
    backendClient.clearSessionAccessToken()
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
    val previousUserId = _sessionState.value.user?.id
    if (previousUserId != null && previousUserId != session.user.id) {
      notifySessionCleanupListeners(previousUserId)
    }
    val store = tokenStore
    if (store != null) {
      val saved = store.saveSession(session)
      if (!saved) {
        store.clearSession()
        backendClient.clearSessionAccessToken()
        _sessionState.value = BackendAuthSessionState(
          appSessionState = AppSessionState.AUTH_ERROR,
          isLoading = false,
          verificationStatus = SessionVerificationStatus.UNAUTHENTICATED,
          syncOrigin = SessionSyncOrigin.LOCAL_OFFLINE_DEV,
          user = null,
          errorEn = "Secure session storage failed on this device.",
          errorHi = "डिवाइस पर सुरक्षित सत्र संग्रहण विफल रहा।"
        )
        return false
      }
    }
    backendClient.setAuthenticatedSession(session.user, session.accessToken)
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
    return true
  }

  fun clearError() {
    val current = _sessionState.value
    if (current.errorEn != null || current.errorHi != null) {
      _sessionState.value = current.copy(errorEn = null, errorHi = null)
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
      _sessionState.value = _sessionState.value.copy(
        isLoading = false,
        errorEn = validation.errorEn,
        errorHi = validation.errorHi
      )
      return@withLock BackendApiResult.ValidationError(
        messageEn = validation.errorEn,
        messageHi = validation.errorHi,
        fieldIssues = listOf(validation.errorEn)
      )
    }

    _sessionState.value = _sessionState.value.copy(
      isLoading = true,
      errorEn = null,
      errorHi = null
    )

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
      _sessionState.value = _sessionState.value.copy(
        isLoading = false,
        errorEn = validation.errorEn,
        errorHi = validation.errorHi
      )
      return@withLock BackendApiResult.ValidationError(
        messageEn = validation.errorEn,
        messageHi = validation.errorHi,
        fieldIssues = listOf(validation.errorEn)
      )
    }

    _sessionState.value = _sessionState.value.copy(
      isLoading = true,
      errorEn = null,
      errorHi = null
    )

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
      _sessionState.value = _sessionState.value.copy(
        isLoading = false,
        errorEn = validation.errorEn,
        errorHi = validation.errorHi
      )
      return@withLock BackendApiResult.ValidationError(
        messageEn = validation.errorEn,
        messageHi = validation.errorHi,
        fieldIssues = listOf(validation.errorEn)
      )
    }

    _sessionState.value = _sessionState.value.copy(
      isLoading = true,
      errorEn = null,
      errorHi = null
    )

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
    val existingDeferred: kotlinx.coroutines.CompletableDeferred<SessionRestoreResult>?
    val ownDeferred: kotlinx.coroutines.CompletableDeferred<SessionRestoreResult>?
    synchronized(restoreCoordinationLock) {
      val current = inFlightRestore
      if (current != null && current.isActive) {
        existingDeferred = current
        ownDeferred = null
      } else {
        existingDeferred = null
        val created = kotlinx.coroutines.CompletableDeferred<SessionRestoreResult>()
        inFlightRestore = created
        ownDeferred = created
      }
    }

    if (existingDeferred != null) {
      return existingDeferred.await()
    }

    val deferred = checkNotNull(ownDeferred)
    return try {
      val outcome = executeRestoreAndVerifyPersistedSessionInternal()
      deferred.complete(outcome)
      outcome
    } catch (t: Throwable) {
      deferred.completeExceptionally(t)
      throw t
    } finally {
      synchronized(restoreCoordinationLock) {
        if (inFlightRestore === deferred) {
          inFlightRestore = null
        }
      }
    }
  }

  private suspend fun executeRestoreAndVerifyPersistedSessionInternal(): SessionRestoreResult = authMutex.withLock {
    val store = tokenStore
    if (store == null) {
      backendClient.clearSessionAccessToken()
      _sessionState.value = BackendAuthSessionState(
        appSessionState = AppSessionState.UNAUTHENTICATED
      )
      return@withLock SessionRestoreResult.NoStoredSession
    }

    val persisted = store.loadSession()
    if (persisted == null) {
      backendClient.clearSessionAccessToken()
      _sessionState.value = BackendAuthSessionState(
        appSessionState = AppSessionState.UNAUTHENTICATED
      )
      return@withLock SessionRestoreResult.NoStoredSession
    }

    _sessionState.value = BackendAuthSessionState(
      appSessionState = AppSessionState.RESTORING_SESSION,
      isLoading = true,
      isRestoringSession = true,
      verificationStatus = SessionVerificationStatus.VERIFYING,
      syncOrigin = SessionSyncOrigin.LOCAL_OFFLINE_DEV,
      user = persisted.user
    )

    backendClient.setSessionAccessToken(persisted.accessToken)
    val meResult = backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/auth/me",
      requiresAuth = true,
      responseParser = ::parseUserJson
    )

    when (meResult) {
      is BackendApiResult.Success -> {
        val verifiedUser = meResult.data
        if (!verifiedUser.isActive) {
          store.clearSession()
          backendClient.clearSessionAccessToken()
          val msgEn = "Account is deactivated. Please contact hospital support."
          val msgHi = "खाता निष्क्रिय कर दिया गया है। कृपया अस्पताल सहायता से संपर्क करें।"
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
          notifySessionCleanupListeners(persisted.user.id)
          return@withLock SessionRestoreResult.ExpiredOrRevoked(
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
        val saved = store.saveSession(refreshedSession, savedAtEpochMs = persisted.savedAtEpochMs)
        if (!saved) {
          store.clearSession()
          backendClient.clearSessionAccessToken()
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
          notifySessionCleanupListeners(persisted.user.id)
          return@withLock SessionRestoreResult.NoStoredSession
        }

        backendClient.setAuthenticatedSession(verifiedUser, persisted.accessToken)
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
        return@withLock SessionRestoreResult.Verified(
          user = verifiedUser,
          requestId = meResult.requestId
        )
      }

      is BackendApiResult.Unauthorized -> {
        store.clearSession()
        backendClient.clearSessionAccessToken()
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
        notifySessionCleanupListeners(persisted.user.id)
        return@withLock SessionRestoreResult.ExpiredOrRevoked(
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
        backendClient.clearSessionAccessToken()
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
        return@withLock SessionRestoreResult.OfflineUnverified(
          cachedUser = persisted.user,
          isTimeout = meResult.isTimeout,
          noticeEn = meResult.messageEn,
          noticeHi = meResult.messageHi
        )
      }

      is BackendApiResult.OfflineMode -> {
        backendClient.clearSessionAccessToken()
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
        return@withLock SessionRestoreResult.OfflineUnverified(
          cachedUser = persisted.user,
          isTimeout = false,
          noticeEn = meResult.messageEn,
          noticeHi = meResult.messageHi
        )
      }

      is BackendApiResult.ApiError -> {
        if (meResult.statusCode == 403 || meResult.statusCode == 404) {
          store.clearSession()
          backendClient.clearSessionAccessToken()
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
          notifySessionCleanupListeners(persisted.user.id)
          return@withLock SessionRestoreResult.ExpiredOrRevoked(
            code = meResult.code,
            reason = SessionInvalidationReason.REVOKED_OR_INVALID,
            messageEn = meResult.messageEn,
            messageHi = meResult.messageHi,
            expiredUserId = persisted.user.id
          )
        }

        // Transient 5xx server error: preserve encrypted token, mark unverified offline cached
        backendClient.clearSessionAccessToken()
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
        return@withLock SessionRestoreResult.OfflineUnverified(
          cachedUser = persisted.user,
          isTimeout = false,
          noticeEn = meResult.messageEn,
          noticeHi = meResult.messageHi
        )
      }

      is BackendApiResult.ValidationError -> {
        store.clearSession()
        backendClient.clearSessionAccessToken()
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
        notifySessionCleanupListeners(persisted.user.id)
        return@withLock SessionRestoreResult.ExpiredOrRevoked(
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
    val result = backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/auth/me",
      requiresAuth = true,
      responseParser = ::parseUserJson
    )

    when (result) {
      is BackendApiResult.Success -> {
        if (backendClient.hasActiveSessionToken()) {
          val existingTokenHeader = runCatching {
            backendClient.buildAuthenticatedHeaders()["Authorization"]?.removePrefix("Bearer ")?.trim()
          }.getOrNull()
          if (!existingTokenHeader.isNullOrBlank()) {
            backendClient.setAuthenticatedSession(result.data, existingTokenHeader)
            tokenStore?.saveSession(
              RemoteAuthSession(
                user = result.data,
                accessToken = existingTokenHeader,
                expiresIn = "15m"
              )
            )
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
      is BackendApiResult.Unauthorized -> {
        val previousUserId = _sessionState.value.user?.id
        tokenStore?.clearSession()
        backendClient.clearSessionAccessToken()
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
        notifySessionCleanupListeners(previousUserId)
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
    val previousUserId = _sessionState.value.user?.id ?: tokenStore?.loadSession()?.user?.id
    val tokenToRevoke = backendClient.peekAccessTokenForRevocation() ?: tokenStore?.loadSession()?.accessToken
    tokenStore?.clearSession()
    backendClient.clearSessionAccessToken()
    _sessionState.value = BackendAuthSessionState(
      appSessionState = AppSessionState.UNAUTHENTICATED
    )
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
      responseParser = { json ->
        RemoteLogoutResponse(
          loggedOut = json.optBoolean("loggedOut", true),
          revokedAt = json.optString("revokedAt", "")
        )
      }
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
    val previousUserId = _sessionState.value.user?.id
    return when (result) {
      is BackendApiResult.Success -> {
        val session = result.data
        if (previousUserId != null && previousUserId != session.user.id) {
          notifySessionCleanupListeners(previousUserId)
        }
        if (expectedPatientPortal && session.user.role != "PATIENT") {
          tokenStore?.clearSession()
          backendClient.clearSessionAccessToken()
          val msgEn = "Role mismatch: Account role '${session.user.role}' cannot sign in to the Patient Portal."
          val msgHi = "खाता भूमिका असंगत: '${session.user.role}' मरीज पोर्टल में लॉगिन नहीं कर सकता।"
          _sessionState.value = BackendAuthSessionState(
            appSessionState = AppSessionState.AUTH_ERROR,
            isLoading = false,
            verificationStatus = SessionVerificationStatus.UNAUTHENTICATED,
            syncOrigin = SessionSyncOrigin.LOCAL_OFFLINE_DEV,
            user = null,
            errorEn = msgEn,
            errorHi = msgHi
          )
          return BackendApiResult.ApiError(
            statusCode = 403,
            code = BackendErrorCodes.INSUFFICIENT_PERMISSIONS,
            messageEn = msgEn,
            messageHi = msgHi,
            requestId = result.requestId
          )
        }

        if (expectedStaffPortal && session.user.role !in CLINICAL_STAFF_ROLES) {
          tokenStore?.clearSession()
          backendClient.clearSessionAccessToken()
          val msgEn =
            "Unauthorized clinical role: Account role '${session.user.role}' is not authorized for the Clinical Staff Portal."
          val msgHi = "अनधिकृत क्लिनिकल भूमिका: '${session.user.role}' को स्टाफ पोर्टल की अनुमति नहीं है।"
          _sessionState.value = BackendAuthSessionState(
            appSessionState = AppSessionState.AUTH_ERROR,
            isLoading = false,
            verificationStatus = SessionVerificationStatus.UNAUTHENTICATED,
            syncOrigin = SessionSyncOrigin.LOCAL_OFFLINE_DEV,
            user = null,
            errorEn = msgEn,
            errorHi = msgHi
          )
          return BackendApiResult.ApiError(
            statusCode = 403,
            code = BackendErrorCodes.INSUFFICIENT_PERMISSIONS,
            messageEn = msgEn,
            messageHi = msgHi,
            requestId = result.requestId
          )
        }

        val store = tokenStore
        if (store != null) {
          val saved = store.saveSession(session)
          if (!saved) {
            store.clearSession()
            backendClient.clearSessionAccessToken()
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
            return BackendApiResult.ApiError(
              statusCode = 500,
              code = BackendErrorCodes.INTERNAL_ERROR,
              messageEn = msgEn,
              messageHi = msgHi,
              requestId = result.requestId
            )
          }
        }

        backendClient.setAuthenticatedSession(session.user, session.accessToken)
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

      is BackendApiResult.Unauthorized -> {
        backendClient.clearSessionAccessToken()
        _sessionState.value = BackendAuthSessionState(
          appSessionState = AppSessionState.AUTH_ERROR,
          isLoading = false,
          verificationStatus = SessionVerificationStatus.UNAUTHENTICATED,
          syncOrigin = SessionSyncOrigin.LOCAL_OFFLINE_DEV,
          user = null,
          errorEn = result.messageEn,
          errorHi = result.messageHi
        )
        result
      }

      is BackendApiResult.ValidationError -> {
        _sessionState.value = _sessionState.value.copy(
          appSessionState = AppSessionState.AUTH_ERROR,
          isLoading = false,
          errorEn = result.messageEn,
          errorHi = result.messageHi
        )
        result
      }

      is BackendApiResult.ApiError -> {
        _sessionState.value = _sessionState.value.copy(
          appSessionState = AppSessionState.AUTH_ERROR,
          isLoading = false,
          errorEn = result.messageEn,
          errorHi = result.messageHi
        )
        result
      }

      is BackendApiResult.NetworkError -> {
        _sessionState.value = _sessionState.value.copy(
          appSessionState = AppSessionState.AUTH_ERROR,
          isLoading = false,
          errorEn = result.messageEn,
          errorHi = result.messageHi
        )
        result
      }

      is BackendApiResult.OfflineMode -> {
        _sessionState.value = _sessionState.value.copy(
          appSessionState = AppSessionState.AUTH_ERROR,
          isLoading = false,
          errorEn = result.messageEn,
          errorHi = result.messageHi
        )
        result
      }
    }
  }
}
