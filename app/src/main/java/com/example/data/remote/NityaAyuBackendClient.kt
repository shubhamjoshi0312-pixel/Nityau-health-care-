package com.example.data.remote

import com.example.BuildConfig
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.ProtocolException
import java.net.SocketTimeoutException
import java.net.URI
import java.net.URL
import java.nio.charset.StandardCharsets
import java.util.Locale
import java.util.UUID

/**
 * Shift attendance status mirroring the NityaAyu clinical backend contract
 * (`backend/src/modules/home-care-attendance/home-care-attendance.service.ts`).
 */
enum class ShiftAttendanceState {
  NONE,
  PENDING_START,
  IN_PROGRESS,
  COMPLETED
}

/**
 * Care task lifecycle status mirroring the backend state machine
 * (`backend/src/modules/home-care-care-task/home-care-care-task.service.ts`).
 */
enum class RemoteCareTaskStatus {
  PENDING,
  IN_PROGRESS,
  COMPLETED,
  SKIPPED
}

/**
 * Explicit SMS OTP gateway contract (Decision 3).
 * Prevents fake OTP acceptance in production/release builds until an approved DLT SMS gateway is configured.
 */
interface OtpGatewayProvider {
  val isLiveGatewayConfigured: Boolean
  fun verifyOtpChallenge(mobileNumber: String, submittedOtp: String): Result<Boolean>
}

class UnconfiguredOtpGatewayProvider : OtpGatewayProvider {
  override val isLiveGatewayConfigured: Boolean = false

  override fun verifyOtpChallenge(mobileNumber: String, submittedOtp: String): Result<Boolean> {
    return Result.failure(
      IllegalStateException(
        "SMS OTP verification is unavailable: an approved DLT SMS OTP gateway is not configured."
      )
    )
  }
}

/**
 * Explicit ABDM / ABHA gateway contract (Decision 3).
 * Never fabricates ABHA identifiers or implies live NHA connectivity when unconfigured.
 */
interface AbdmGatewayClient {
  val isAbdmConfigured: Boolean
  fun getLinkedAbhaId(patientUserId: String): String?
}

class UnconfiguredAbdmGatewayClient : AbdmGatewayClient {
  override val isAbdmConfigured: Boolean = false
  override fun getLinkedAbhaId(patientUserId: String): String? = null
}

/**
 * Explicit backend connection mode so unconfigured builds clearly identify as
 * local/offline development and never send patient data to an external or fake server.
 */
enum class BackendConnectionMode {
  LOCAL_OFFLINE_DEV,
  REMOTE_CONFIGURED
}

/**
 * Typed Android-to-Backend HTTP client & integration policy (Phase 7 + Phase 8C).
 *
 * Security invariants:
 * 1. Base URL is read from `BuildConfig.NITYAAYU_API_BASE_URL` (defaults to `""` in `app/build.gradle.kts`
 *    so AI Studio does not prompt for a secret URL when the backend is not hosted yet).
 * 2. When unconfigured or set to a placeholder/unverified host, operates in
 *    `BackendConnectionMode.LOCAL_OFFLINE_DEV` (local on-device Room storage only)
 *    and never transmits patient data to any external or fake server.
 * 3. Every request attaches a unique `X-Request-Id` header and bounded connect/read timeouts.
 * 4. Every authenticated request attaches `Authorization: Bearer <jwt>`.
 * 5. Tokens are held strictly in ephemeral memory for the active session and are NEVER persisted in Room entities
 *    or written to logs.
 * 6. Expired (`TOKEN_EXPIRED`) or revoked (`INVALID_TOKEN` / `401`) sessions automatically clear the ephemeral
 *    token and notify registered session-invalidation listeners.
 */
class NityaAyuBackendClient(
  configuredBaseUrl: String = resolveDefaultBaseUrl(),
  connectTimeoutMs: Int = DEFAULT_CONNECT_TIMEOUT_MS,
  readTimeoutMs: Int = DEFAULT_READ_TIMEOUT_MS,
  private val ioDispatcher: CoroutineDispatcher = Dispatchers.IO
) {
  companion object {
    const val DEFAULT_CONNECT_TIMEOUT_MS = 8_000
    const val DEFAULT_READ_TIMEOUT_MS = 10_000
    const val MIN_TIMEOUT_MS = 200
    const val MAX_CONNECT_TIMEOUT_MS = 15_000
    const val MAX_READ_TIMEOUT_MS = 20_000

    private val BLOCKED_PLACEHOLDER_HOSTS = setOf(
      "example.com",
      "www.example.com",
      "your-hosted-backend.example.com",
      "placeholder.example.com",
      "fake.example.com",
      "dummy.example.com",
      "placeholder.local",
      "fake-server.local",
      "unconfigured.local",
      "todo.local",
      "invalid",
      "test.invalid"
    )

    @Volatile
    var sharedInstance: NityaAyuBackendClient = NityaAyuBackendClient()

    fun resolveDefaultBaseUrl(): String {
      return runCatching {
        val field = BuildConfig::class.java.getDeclaredField("NITYAAYU_API_BASE_URL")
        (field.get(null) as? String).orEmpty().trim()
      }.getOrDefault("")
    }

    fun isLoopbackHost(host: String): Boolean {
      val clean = host.lowercase(Locale.US).trim()
      return clean == "127.0.0.1" || clean == "localhost"
    }

    /**
     * Validates that a candidate base URL is a genuine HTTPS endpoint (or local loopback HTTP for local test harness)
     * and not an empty value, template placeholder, cleartext remote URL, or unverified fake host.
     */
    fun isVerifiedBackendBaseUrl(rawUrl: String): Boolean {
      val trimmed = rawUrl.trim()
      if (trimmed.isBlank()) return false
      if (trimmed.equals("UNCONFIGURED_API_BASE_URL", ignoreCase = true)) return false
      if (trimmed.contains("your-hosted-backend", ignoreCase = true)) return false
      if (trimmed.contains("placeholder", ignoreCase = true)) return false
      if (trimmed.contains("fake-api", ignoreCase = true) || trimmed.contains("fake-server", ignoreCase = true)) {
        return false
      }

      return runCatching {
        val uri = URI(trimmed)
        val scheme = uri.scheme?.lowercase(Locale.US) ?: return@runCatching false
        if (scheme != "https" && scheme != "http") return@runCatching false
        val host = uri.host?.lowercase(Locale.US)?.trim() ?: return@runCatching false
        if (host.isBlank()) return@runCatching false
        if (host in BLOCKED_PLACEHOLDER_HOSTS) return@runCatching false
        if (host.endsWith(".invalid") || host.endsWith(".placeholder")) return@runCatching false
        // Enforce HTTPS for all non-loopback remote hosts so patient/staff data never travels over cleartext HTTP
        if (scheme == "http" && !isLoopbackHost(host)) return@runCatching false
        true
      }.getOrDefault(false)
    }
  }

  private val normalizedBaseUrl: String = configuredBaseUrl.trim().trimEnd('/')

  val boundedConnectTimeoutMs: Int = connectTimeoutMs.coerceIn(MIN_TIMEOUT_MS, MAX_CONNECT_TIMEOUT_MS)
  val boundedReadTimeoutMs: Int = readTimeoutMs.coerceIn(MIN_TIMEOUT_MS, MAX_READ_TIMEOUT_MS)

  @Volatile
  private var ephemeralAccessToken: String? = null

  @Volatile
  private var activeSessionUser: RemoteAuthenticatedUser? = null

  @Volatile
  var lastSessionInvalidation: SessionInvalidationEvent? = null
    private set

  @Volatile
  private var sessionInvalidationListener: ((SessionInvalidationEvent) -> Unit)? = null

  private val internalInvalidationObservers =
    java.util.concurrent.CopyOnWriteArrayList<(SessionInvalidationEvent) -> Unit>()

  private val activeAuthenticatedConnections =
    java.util.Collections.newSetFromMap(java.util.concurrent.ConcurrentHashMap<HttpURLConnection, Boolean>())

  val isBackendConfigured: Boolean
    get() = isVerifiedBackendBaseUrl(normalizedBaseUrl)

  val connectionMode: BackendConnectionMode
    get() = if (isBackendConfigured) {
      BackendConnectionMode.REMOTE_CONFIGURED
    } else {
      BackendConnectionMode.LOCAL_OFFLINE_DEV
    }

  val connectionStatusLabelEn: String
    get() = if (isBackendConfigured) {
      "Remote Clinical Server Configured ($normalizedBaseUrl)"
    } else {
      "Local Offline Development Mode (On-Device Room Only • No External Server)"
    }

  val connectionStatusLabelHi: String
    get() = if (isBackendConfigured) {
      "रिमोट क्लिनिकल सर्वर कॉन्फ़िगर किया गया ($normalizedBaseUrl)"
    } else {
      "लोकल ऑफ़लाइन डेवलपमेंट मोड (केवल डिवाइस स्टोरेज • कोई बाहरी सर्वर नहीं)"
    }

  fun setOnSessionInvalidatedListener(listener: ((SessionInvalidationEvent) -> Unit)?) {
    sessionInvalidationListener = listener
  }

  internal fun addInternalSessionInvalidationObserver(observer: (SessionInvalidationEvent) -> Unit) {
    if (!internalInvalidationObservers.contains(observer)) {
      internalInvalidationObservers.add(observer)
    }
  }

  fun setSessionAccessToken(token: String?) {
    ephemeralAccessToken = token?.takeIf { it.isNotBlank() }
    if (ephemeralAccessToken != null) {
      lastSessionInvalidation = null
    }
  }

  fun setAuthenticatedSession(user: RemoteAuthenticatedUser, accessToken: String) {
    require(accessToken.isNotBlank()) { "Access token must not be blank" }
    activeSessionUser = user
    ephemeralAccessToken = accessToken
    lastSessionInvalidation = null
  }

  fun getAuthenticatedSessionUser(): RemoteAuthenticatedUser? = activeSessionUser

  internal fun peekAccessTokenForRevocation(): String? = ephemeralAccessToken

  fun clearSessionAccessToken() {
    ephemeralAccessToken = null
    activeSessionUser = null
    abortActiveAuthenticatedConnections()
  }

  fun abortActiveAuthenticatedConnections() {
    val snapshot = activeAuthenticatedConnections.toList()
    activeAuthenticatedConnections.clear()
    for (conn in snapshot) {
      runCatching { conn.disconnect() }
    }
  }

  fun hasActiveSessionToken(): Boolean = !ephemeralAccessToken.isNullOrBlank()

  /**
   * Builds standard tracing and authorization headers for backend API calls.
   */
  fun buildAuthenticatedHeaders(
    requestId: String = UUID.randomUUID().toString(),
    bearerTokenOverride: String? = null
  ): Map<String, String> {
    val token = bearerTokenOverride?.takeIf { it.isNotBlank() }
      ?: ephemeralAccessToken
      ?: throw IllegalStateException("Missing active Bearer access token for authenticated backend request")
    require(requestId.isNotBlank()) { "X-Request-Id must not be blank" }

    return mapOf(
      "Authorization" to "Bearer $token",
      "X-Request-Id" to requestId,
      "Accept" to "application/json",
      "Content-Type" to "application/json"
    )
  }

  /**
   * Builds public tracing headers for unauthenticated endpoints (`/api/v1/auth/login`, `/api/v1/auth/register`).
   */
  fun buildPublicHeaders(requestId: String = UUID.randomUUID().toString()): Map<String, String> {
    require(requestId.isNotBlank()) { "X-Request-Id must not be blank" }
    return mapOf(
      "X-Request-Id" to requestId,
      "Accept" to "application/json",
      "Content-Type" to "application/json"
    )
  }

  /**
   * Executes a real HTTP JSON request against the configured backend with bounded timeouts,
   * coroutine cancellation, request-ID tracing, and session expiry/revocation handling.
   *
   * Never sends data when `isBackendConfigured == false`.
   * Never logs passwords, tokens, OTPs, or patient medical data.
   */
  suspend fun <T> executeJsonRequest(
    method: String,
    path: String,
    requiresAuth: Boolean = true,
    requestBodyJson: JSONObject? = null,
    requestId: String = UUID.randomUUID().toString(),
    bearerTokenOverride: String? = null,
    responseParser: (JSONObject) -> T
  ): BackendApiResult<T> = withContext(ioDispatcher) {
    coroutineContext.ensureActive()

    if (!isBackendConfigured) {
      return@withContext BackendApiResult.OfflineMode(
        messageEn = "Local Offline Development Mode: Backend URL is not configured or verified. Patient data is kept strictly on-device.",
        messageHi = "लोकल ऑफ़लाइन डेवलपमेंट मोड: बैकएंड सर्वर कॉन्फ़िगर नहीं है। मरीज का डेटा केवल डिवाइस पर सुरक्षित है।"
      )
    }

    val cleanRequestId = requestId.ifBlank { UUID.randomUUID().toString() }
    val headers = if (requiresAuth) {
      val token = bearerTokenOverride?.takeIf { it.isNotBlank() } ?: ephemeralAccessToken
      if (token.isNullOrBlank()) {
        val reason = SessionInvalidationReason.UNAUTHORIZED
        val event = SessionInvalidationEvent(
          reason = reason,
          errorCode = BackendErrorCodes.UNAUTHORIZED,
          messageEn = "Session not authenticated. Please sign in to synchronize with the server.",
          messageHi = "सत्र प्रमाणित नहीं है। सर्वर से जुड़ने के लिए कृपया लॉगिन करें।",
          requestId = cleanRequestId
        )
        lastSessionInvalidation = event
        return@withContext BackendApiResult.Unauthorized(
          code = BackendErrorCodes.UNAUTHORIZED,
          reason = reason,
          messageEn = event.messageEn,
          messageHi = event.messageHi,
          requestId = cleanRequestId
        )
      }
      buildAuthenticatedHeaders(cleanRequestId, token)
    } else {
      buildPublicHeaders(cleanRequestId)
    }

    val normalizedPath = if (path.startsWith("/")) path else "/$path"
    val targetUrl = URL("$normalizedBaseUrl$normalizedPath")
    var connection: HttpURLConnection? = null
    var cancelDisconnectHandle: kotlinx.coroutines.DisposableHandle? = null

    try {
      coroutineContext.ensureActive()
      val openedConnection = (targetUrl.openConnection() as HttpURLConnection).apply {
        connectTimeout = boundedConnectTimeoutMs
        readTimeout = boundedReadTimeoutMs
        useCaches = false
        instanceFollowRedirects = false
      }
      connection = openedConnection
      if (requiresAuth && bearerTokenOverride == null) {
        activeAuthenticatedConnections.add(openedConnection)
      }
      cancelDisconnectHandle = coroutineContext[kotlinx.coroutines.Job]?.invokeOnCompletion { cause ->
        if (cause is CancellationException) {
          runCatching { openedConnection.disconnect() }
        }
      }

      val upperMethod = method.uppercase(Locale.US)
      var usePatchOverride = false
      try {
        openedConnection.requestMethod = upperMethod
      } catch (_: ProtocolException) {
        if (upperMethod == "PATCH") {
          openedConnection.requestMethod = "POST"
          usePatchOverride = true
        } else {
          throw ProtocolException("Unsupported HTTP method: $upperMethod")
        }
      }

      headers.forEach { (key, value) ->
        openedConnection.setRequestProperty(key, value)
      }
      if (usePatchOverride) {
        openedConnection.setRequestProperty("X-HTTP-Method-Override", "PATCH")
      }

      if (requestBodyJson != null && (upperMethod == "POST" || upperMethod == "PUT" || upperMethod == "PATCH")) {
        openedConnection.doOutput = true
        OutputStreamWriter(openedConnection.outputStream, StandardCharsets.UTF_8).use { writer ->
          writer.write(requestBodyJson.toString())
          writer.flush()
        }
      }

      coroutineContext.ensureActive()
      val statusCode = openedConnection.responseCode
      val serverRequestId = openedConnection.getHeaderField("X-Request-Id")
        ?: openedConnection.getHeaderField("x-request-id")
        ?: cleanRequestId

      val stream = if (statusCode in 200..299) {
        openedConnection.inputStream
      } else {
        openedConnection.errorStream ?: openedConnection.inputStream
      }

      val rawResponseText = stream?.let { input ->
        BufferedReader(InputStreamReader(input, StandardCharsets.UTF_8)).use { reader ->
          reader.readText()
        }
      }.orEmpty()

      coroutineContext.ensureActive()
      parseEnvelopeResponse(
        statusCode = statusCode,
        rawResponseText = rawResponseText,
        fallbackRequestId = serverRequestId,
        requiresAuth = requiresAuth,
        requestPath = normalizedPath,
        responseParser = responseParser
      )
    } catch (cancelEx: CancellationException) {
      throw cancelEx
    } catch (_: SocketTimeoutException) {
      coroutineContext.ensureActive()
      BackendApiResult.NetworkError(
        isTimeout = true,
        messageEn = "Server request timed out after ${boundedReadTimeoutMs}ms. Local data remains intact.",
        messageHi = "सर्वर अनुरोध का समय समाप्त हो गया (${boundedReadTimeoutMs}ms)। स्थानीय डेटा सुरक्षित है।",
        requestId = cleanRequestId
      )
    } catch (ioEx: Exception) {
      coroutineContext.ensureActive()
      val safeReason = SensitiveDataRedactor.sanitizeMessage(ioEx.message)
      BackendApiResult.NetworkError(
        isTimeout = false,
        messageEn = "Unable to reach NityaAyu server${if (safeReason.isNotBlank()) " ($safeReason)" else ""}. Operating with local device storage.",
        messageHi = "नित्यायु सर्वर से संपर्क नहीं हो सका। स्थानीय डिवाइस स्टोरेज सक्रिय है।",
        requestId = cleanRequestId
      )
    } finally {
      cancelDisconnectHandle?.dispose()
      connection?.let { activeAuthenticatedConnections.remove(it) }
      runCatching { connection?.disconnect() }
    }
  }

  private fun <T> parseEnvelopeResponse(
    statusCode: Int,
    rawResponseText: String,
    fallbackRequestId: String,
    requiresAuth: Boolean,
    requestPath: String = "",
    responseParser: (JSONObject) -> T
  ): BackendApiResult<T> {
    val rootJson = runCatching {
      if (rawResponseText.isBlank()) JSONObject() else JSONObject(rawResponseText)
    }.getOrElse {
      return BackendApiResult.ApiError(
        statusCode = statusCode,
        code = BackendErrorCodes.INTERNAL_ERROR,
        messageEn = "Server returned a non-JSON response (HTTP $statusCode).",
        messageHi = "सर्वर से अमान्य उत्तर प्राप्त हुआ (HTTP $statusCode)।",
        requestId = fallbackRequestId
      )
    }

    val metaJson = rootJson.optJSONObject("meta")
    val resolvedRequestId = metaJson?.optString("requestId")?.takeIf { it.isNotBlank() } ?: fallbackRequestId
    val timestamp = metaJson?.optString("timestamp")?.takeIf { it.isNotBlank() }
    val isSuccess = rootJson.optBoolean("success", statusCode in 200..299)

    if (statusCode in 200..299 && isSuccess) {
      return try {
        val dataNode = when {
          rootJson.has("data") && rootJson.optJSONObject("data") != null -> rootJson.getJSONObject("data")
          rootJson.has("data") && rootJson.optJSONArray("data") != null -> {
            JSONObject().put("items", rootJson.getJSONArray("data"))
          }
          else -> rootJson
        }
        val parsed = responseParser(dataNode)
        BackendApiResult.Success(
          data = parsed,
          statusCode = statusCode,
          requestId = resolvedRequestId,
          timestamp = timestamp
        )
      } catch (parseEx: Exception) {
        BackendApiResult.ApiError(
          statusCode = statusCode,
          code = BackendErrorCodes.INTERNAL_ERROR,
          messageEn = "Failed to parse server response contract: ${SensitiveDataRedactor.sanitizeMessage(parseEx.message)}",
          messageHi = "सर्वर डेटा पढ़ने में त्रुटि हुई।",
          requestId = resolvedRequestId
        )
      }
    }

    val errorJson = rootJson.optJSONObject("error")
    val rawErrorCode = errorJson?.optString("code")?.takeIf { it.isNotBlank() }
    val errorCode = rawErrorCode
      ?: when (statusCode) {
        401 -> BackendErrorCodes.UNAUTHORIZED
        403 -> BackendErrorCodes.INSUFFICIENT_PERMISSIONS
        404 -> BackendErrorCodes.RESOURCE_NOT_FOUND
        409 -> BackendErrorCodes.CONFLICT
        422 -> BackendErrorCodes.VALIDATION_ERROR
        429 -> BackendErrorCodes.RATE_LIMIT_EXCEEDED
        503 -> BackendErrorCodes.SERVICE_UNAVAILABLE
        else -> BackendErrorCodes.INTERNAL_ERROR
      }

    val rawServerMessage = errorJson?.optString("message")?.takeIf { it.isNotBlank() }
      ?: "Request failed with HTTP $statusCode"
    val safeMessageEn = SensitiveDataRedactor.sanitizeMessage(rawServerMessage)

    val isLoginCredentialError =
      errorCode == BackendErrorCodes.INVALID_CREDENTIALS ||
        (!requiresAuth &&
          requestPath.endsWith("/auth/login") &&
          (statusCode == 401 || errorCode == BackendErrorCodes.UNAUTHORIZED))

    if (
      isLoginCredentialError ||
      statusCode == 401 ||
      errorCode == BackendErrorCodes.UNAUTHORIZED ||
      errorCode == BackendErrorCodes.TOKEN_EXPIRED ||
      errorCode == BackendErrorCodes.INVALID_TOKEN
    ) {
      if (isLoginCredentialError) {
        val credentialMessageEn =
          if (safeMessageEn.isNotBlank() && !safeMessageEn.startsWith("Request failed")) {
            safeMessageEn
          } else {
            "Invalid mobile number or password. Please verify your credentials and try again."
          }
        val credentialMessageHi =
          "मोबाइल नंबर या पासवर्ड गलत है। कृपया अपनी जानकारी जाँचकर पुनः प्रयास करें।"
        return BackendApiResult.Unauthorized(
          code = BackendErrorCodes.INVALID_CREDENTIALS,
          reason = SessionInvalidationReason.UNAUTHORIZED,
          messageEn = credentialMessageEn,
          messageHi = credentialMessageHi,
          requestId = resolvedRequestId
        )
      }

      val reason = when (errorCode) {
        BackendErrorCodes.TOKEN_EXPIRED -> SessionInvalidationReason.EXPIRED
        BackendErrorCodes.INVALID_TOKEN -> SessionInvalidationReason.REVOKED_OR_INVALID
        else -> SessionInvalidationReason.UNAUTHORIZED
      }
      val messageHi = when (reason) {
        SessionInvalidationReason.EXPIRED -> "आपका सत्र समाप्त हो गया है। कृपया पुनः लॉगिन करें।"
        SessionInvalidationReason.REVOKED_OR_INVALID -> "आपका सत्र अमान्य या निरस्त कर दिया गया है। कृपया पुनः लॉगिन करें।"
        else -> "प्रमाणीकरण विफल: कृपया पुनः लॉगिन करें।"
      }

      if (requiresAuth || hasActiveSessionToken()) {
        clearSessionAccessToken()
        val event = SessionInvalidationEvent(
          reason = reason,
          errorCode = errorCode,
          messageEn = safeMessageEn,
          messageHi = messageHi,
          requestId = resolvedRequestId
        )
        lastSessionInvalidation = event
        sessionInvalidationListener?.invoke(event)
        internalInvalidationObservers.forEach { observer ->
          runCatching { observer(event) }
        }
      }

      return BackendApiResult.Unauthorized(
        code = errorCode,
        reason = reason,
        messageEn = safeMessageEn,
        messageHi = messageHi,
        requestId = resolvedRequestId
      )
    }

    if (statusCode == 422 || errorCode == BackendErrorCodes.VALIDATION_ERROR) {
      val issues = mutableListOf<String>()
      val detailsArr: JSONArray? = errorJson?.optJSONArray("details")
      if (detailsArr != null) {
        for (i in 0 until detailsArr.length()) {
          val issueObj = detailsArr.optJSONObject(i)
          val msg = issueObj?.optString("message")?.takeIf { it.isNotBlank() }
          if (msg != null) issues.add(SensitiveDataRedactor.sanitizeMessage(msg))
        }
      }
      val validationMsgEn =
        if (safeMessageEn.isNotBlank() && !safeMessageEn.startsWith("Request failed")) {
          safeMessageEn
        } else if (issues.isNotEmpty()) {
          issues.joinToString("; ")
        } else {
          "Please check the entered details and try again."
        }
      return BackendApiResult.ValidationError(
        messageEn = validationMsgEn,
        messageHi = "डेटा सत्यापन त्रुटि: कृपया दर्ज की गई जानकारी जाँचें ($validationMsgEn)",
        fieldIssues = issues,
        requestId = resolvedRequestId
      )
    }

    val isDuplicateMobileConflict =
      errorCode == BackendErrorCodes.DUPLICATE_MOBILE ||
        (statusCode == 409 &&
          (requestPath.endsWith("/auth/register") ||
            safeMessageEn.contains("already registered", ignoreCase = true) ||
            safeMessageEn.contains("mobile number", ignoreCase = true)))

    if (isDuplicateMobileConflict) {
      val dupMsgEn =
        if (safeMessageEn.isNotBlank() && !safeMessageEn.startsWith("Request failed")) {
          safeMessageEn
        } else {
          "An account with this mobile number is already registered. Please sign in instead."
        }
      val dupMsgHi = "यह मोबाइल नंबर पहले से पंजीकृत है। कृपया अपने पासवर्ड से लॉगिन करें।"
      return BackendApiResult.ApiError(
        statusCode = if (statusCode == 200) 409 else statusCode,
        code = BackendErrorCodes.DUPLICATE_MOBILE,
        messageEn = dupMsgEn,
        messageHi = dupMsgHi,
        requestId = resolvedRequestId
      )
    }

    if (
      statusCode == 429 ||
      errorCode == BackendErrorCodes.RATE_LIMITED ||
      errorCode == BackendErrorCodes.RATE_LIMIT_EXCEEDED
    ) {
      val resolvedRateCode =
        if (rawErrorCode == BackendErrorCodes.RATE_LIMITED) BackendErrorCodes.RATE_LIMITED
        else BackendErrorCodes.RATE_LIMIT_EXCEEDED
      val rateMsgEn =
        if (safeMessageEn.isNotBlank() && !safeMessageEn.startsWith("Request failed")) {
          safeMessageEn
        } else {
          "Too many requests. Please wait a moment and try again."
        }
      val rateMsgHi = "अधिक प्रयास किए गए हैं। कृपया कुछ समय प्रतीक्षा करके पुनः प्रयास करें।"
      return BackendApiResult.ApiError(
        statusCode = if (statusCode == 200) 429 else statusCode,
        code = resolvedRateCode,
        messageEn = rateMsgEn,
        messageHi = rateMsgHi,
        requestId = resolvedRequestId
      )
    }

    val localizedErrorHi = when (errorCode) {
      BackendErrorCodes.CONFLICT -> "डेटा विरोध (409): $safeMessageEn"
      BackendErrorCodes.INSUFFICIENT_PERMISSIONS -> "अनुमति अस्वीकृत (403): $safeMessageEn"
      BackendErrorCodes.RESOURCE_NOT_FOUND -> "रिकॉर्ड नहीं मिला (404): $safeMessageEn"
      BackendErrorCodes.SERVICE_UNAVAILABLE -> "सर्वर अस्थायी रूप से अनुपलब्ध है (503)।"
      else -> "सर्वर त्रुटि ($errorCode): $safeMessageEn"
    }

    return BackendApiResult.ApiError(
      statusCode = statusCode,
      code = errorCode,
      messageEn = safeMessageEn,
      messageHi = localizedErrorHi,
      requestId = resolvedRequestId
    )
  }

  /**
   * Validates that a care-task mutation is permitted under the attendance-coupling and
   * state-machine rules enforced by `/api/v1/staff/home-care/assignments/:id/tasks`.
   */
  fun validateCareTaskMutation(
    attendanceState: ShiftAttendanceState,
    currentStatus: RemoteCareTaskStatus,
    targetStatus: RemoteCareTaskStatus
  ): Result<Unit> {
    if (attendanceState != ShiftAttendanceState.IN_PROGRESS) {
      return Result.failure(
        IllegalStateException(
          "Active shift attendance (IN_PROGRESS) is required: care task operation requires an active shift attendance"
        )
      )
    }

    if (
      currentStatus == RemoteCareTaskStatus.SKIPPED &&
      (targetStatus == RemoteCareTaskStatus.COMPLETED || targetStatus == RemoteCareTaskStatus.IN_PROGRESS)
    ) {
      return Result.failure(
        IllegalArgumentException(
          "409 CONFLICT: Invalid state transition from $currentStatus to $targetStatus"
        )
      )
    }

    if (currentStatus == RemoteCareTaskStatus.COMPLETED && targetStatus != RemoteCareTaskStatus.COMPLETED) {
      return Result.failure(
        IllegalArgumentException(
          "409 CONFLICT: Invalid state transition from $currentStatus to $targetStatus"
        )
      )
    }

    return Result.success(Unit)
  }
}
