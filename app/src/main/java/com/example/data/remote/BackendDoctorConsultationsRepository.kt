package com.example.data.remote

import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject

internal fun isConfirmedDoctorConsultationAction(action: String, status: String): Boolean = when (action) {
  "accept" -> status == "ACCEPTED"
  "decline" -> status == "DOCTOR_DECLINED"
  else -> false
}

data class RemoteDoctorIncomingConsultation(
  val id: String,
  val mode: String,
  val feePaise: Int,
  val currency: String,
  val createdAt: String,
  val expiresAt: String
)


data class RemoteDoctorAvailability(
  val status: String,
  val acceptingCalls: Boolean,
  val lastHeartbeatAt: String?
)

data class RemoteLiveKitJoinCredentials(
  val serverUrl: String,
  val participantToken: String,
  val roomName: String,
  val expiresInSeconds: Int
)

internal fun parseLiveKitJoinCredentials(json: JSONObject): RemoteLiveKitJoinCredentials {
  val serverUrl = json.optString("serverUrl")
  val serverUri = runCatching { java.net.URI(serverUrl) }.getOrNull()
  require(serverUri != null && serverUri.scheme.equals("wss", ignoreCase = true) && !serverUri.host.isNullOrBlank()) {
    "LiveKit server URL must use a secure WebSocket endpoint."
  }
  val participantToken = json.optString("participantToken")
  val roomName = json.optString("roomName")
  val expiresInSeconds = json.optInt("expiresInSeconds", 0)
  require(participantToken.isNotBlank() && roomName.isNotBlank() && expiresInSeconds in 1..300) {
    "LiveKit join credentials are incomplete or have an invalid expiry."
  }
  return RemoteLiveKitJoinCredentials(serverUrl, participantToken, roomName, expiresInSeconds)
}

data class RemoteDoctorDirectoryItem(
  val id: String,
  val displayName: String,
  val qualification: String?,
  val registrationNumberMasked: String?,
  val yearsOfExperience: Int?,
  val city: String?,
  val videoFeePaise: Int,
  val audioFeePaise: Int,
  val availability: String,
  val canAcceptLiveCalls: Boolean
)

/**
 * Android adapter for the doctor consultation foundation.
 * It never starts a call or marks a payment as verified: only trusted backend payment
 * authorization can place a consultation into the doctor's incoming ring queue.
 */
class BackendDoctorConsultationsRepository(
  private val backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance,
  private val authRepository: BackendAuthRepository? = null
) {
  private fun protectedSessionError(): BackendApiResult<Nothing>? {
    val session = authRepository?.sessionState?.value
    if (session != null && !authRepository.isServerAuthenticated()) {
      return if (session.appSessionState == AppSessionState.OFFLINE_UNVERIFIED) {
        BackendApiResult.OfflineMode(
          messageEn = "Reconnect and verify your account before using doctor consultations.",
          messageHi = "डॉक्टर परामर्श उपयोग करने से पहले इंटरनेट से जुड़कर अपना खाता सत्यापित करें।"
        )
      } else {
        BackendApiResult.Unauthorized(
          code = BackendErrorCodes.UNAUTHORIZED,
          reason = SessionInvalidationReason.UNAUTHORIZED,
          messageEn = "A verified server session is required.",
          messageHi = "सत्यापित सर्वर सत्र आवश्यक है।"
        )
      }
    }
    if (!backendClient.hasActiveSessionToken()) {
      return BackendApiResult.Unauthorized(
        code = BackendErrorCodes.UNAUTHORIZED,
        reason = SessionInvalidationReason.UNAUTHORIZED,
        messageEn = "Please sign in with your AYUVDWAR account.",
        messageHi = "कृपया अपने AYUVDWAR खाते से लॉगिन करें।"
      )
    }
    return null
  }


  suspend fun getAvailability(): BackendApiResult<RemoteDoctorAvailability> {
    protectedSessionError()?.let { return it }
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/doctors/me/availability",
      requiresAuth = true,
      responseParser = { json ->
        val status = json.optString("status", "OFFLINE")
        require(status in setOf("ONLINE", "BUSY", "OFFLINE", "DISCONNECTED")) {
          "Server returned an unsupported doctor availability status."
        }
        RemoteDoctorAvailability(
          status = status,
          acceptingCalls = json.optBoolean("acceptingCalls", false),
          lastHeartbeatAt = json.optString("lastHeartbeatAt").takeIf { it.isNotBlank() && it != "null" }
        )
      }
    )
  }

  suspend fun setAvailability(status: String): BackendApiResult<RemoteDoctorAvailability> {
    require(status in setOf("ONLINE", "BUSY", "OFFLINE")) { "Unsupported doctor availability status." }
    protectedSessionError()?.let { return it }
    return backendClient.executeJsonRequest(
      method = "PATCH",
      path = "/api/v1/doctors/me/availability",
      requiresAuth = true,
      requestBodyJson = JSONObject().put("status", status),
      responseParser = { json ->
        RemoteDoctorAvailability(
          status = json.optString("status", "OFFLINE"),
          acceptingCalls = json.optBoolean("acceptingCalls", false),
          lastHeartbeatAt = json.optString("lastHeartbeatAt").takeIf { it.isNotBlank() && it != "null" }
        )
      }
    )
  }

  suspend fun sendAvailabilityHeartbeat(): BackendApiResult<Boolean> {
    protectedSessionError()?.let { return it }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/doctors/me/heartbeat",
      requiresAuth = true,
      requestBodyJson = JSONObject(),
      responseParser = { json -> json.optBoolean("heartbeatAccepted", false) }
    )
  }

  suspend fun listIncoming(): BackendApiResult<List<RemoteDoctorIncomingConsultation>> {
    protectedSessionError()?.let { return it }
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/doctors/me/consultations/incoming",
      requiresAuth = true,
      responseParser = { json ->
        val items = json.optJSONArray("items") ?: JSONArray()
        (0 until items.length()).mapNotNull { index ->
          items.optJSONObject(index)?.let(::parseIncoming)
        }
      }
    )
  }

  /**
   * Requests a short-lived room token from the backend. The server remains authoritative:
   * unpaid, unaccepted, expired, or unauthorized consultations are rejected there.
   */
  suspend fun requestLiveKitJoinCredentials(
    consultationId: String
  ): BackendApiResult<RemoteLiveKitJoinCredentials> {
    require(consultationId.isNotBlank()) { "consultationId must not be blank" }
    protectedSessionError()?.let { return it }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/doctors/consultations/${Uri.encode(consultationId.trim())}/token",
      requiresAuth = true,
      requestBodyJson = JSONObject(),
      responseParser = ::parseLiveKitJoinCredentials
    )
  }

  suspend fun accept(consultationId: String): BackendApiResult<Boolean> =
    respond(consultationId, "accept")

  suspend fun decline(consultationId: String): BackendApiResult<Boolean> =
    respond(consultationId, "decline")

  private suspend fun respond(consultationId: String, action: String): BackendApiResult<Boolean> {
    require(consultationId.isNotBlank()) { "consultationId must not be blank" }
    protectedSessionError()?.let { return it }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/doctors/me/consultations/${Uri.encode(consultationId.trim())}/$action",
      requiresAuth = true,
      requestBodyJson = JSONObject(),
      responseParser = { json ->
        isConfirmedDoctorConsultationAction(action, json.optString("status"))
      }
    )
  }

  suspend fun listPublicDoctors(): BackendApiResult<List<RemoteDoctorDirectoryItem>> =
    backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/doctors",
      requiresAuth = false,
      responseParser = { json ->
        val items = json.optJSONArray("items") ?: JSONArray()
        (0 until items.length()).mapNotNull { index ->
          items.optJSONObject(index)?.let(::parseDirectoryDoctor)
        }
      }
    )

  private fun parseIncoming(json: JSONObject) = RemoteDoctorIncomingConsultation(
    id = json.optString("id"),
    mode = json.optString("mode"),
    feePaise = json.optInt("feePaise", 0).coerceAtLeast(0),
    currency = json.optString("currency", "INR"),
    createdAt = json.optString("createdAt"),
    expiresAt = json.optString("expiresAt")
  ).takeIf { it.id.isNotBlank() && it.expiresAt.isNotBlank() }

  private fun parseDirectoryDoctor(json: JSONObject) = RemoteDoctorDirectoryItem(
    id = json.optString("id"),
    displayName = json.optString("displayName", "Verified doctor"),
    qualification = json.optString("qualification").takeIf { it.isNotBlank() && it != "null" },
    registrationNumberMasked = json.optString("registrationNumberMasked").takeIf { it.isNotBlank() && it != "null" },
    yearsOfExperience = if (json.has("yearsOfExperience") && !json.isNull("yearsOfExperience")) json.optInt("yearsOfExperience") else null,
    city = json.optString("city").takeIf { it.isNotBlank() && it != "null" },
    videoFeePaise = json.optInt("videoFeePaise", 0).coerceAtLeast(0),
    audioFeePaise = json.optInt("audioFeePaise", 0).coerceAtLeast(0),
    availability = json.optString("availability", "OFFLINE"),
    canAcceptLiveCalls = json.optBoolean("canAcceptLiveCalls", false)
  ).takeIf { it.id.isNotBlank() }
}
