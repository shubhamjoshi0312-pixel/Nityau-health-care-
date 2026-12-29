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


data class RemoteDoctorNotification(
  val id: String,
  val type: String,
  val titleHi: String,
  val titleEn: String,
  val bodyHi: String,
  val bodyEn: String,
  val createdAt: String,
  val readAt: String?
)

data class RemoteDoctorNotifications(
  val items: List<RemoteDoctorNotification>,
  val unreadCount: Int
)

internal fun parseDoctorNotifications(json: JSONObject): RemoteDoctorNotifications {
  val items = json.optJSONArray("items") ?: JSONArray()
  val parsed = (0 until items.length()).mapNotNull { index ->
    items.optJSONObject(index)?.let { item ->
      val id = item.optString("id")
      if (id.isBlank()) null else RemoteDoctorNotification(
        id = id,
        type = item.optString("type", "GENERAL"),
        titleHi = item.optString("titleHi", "सूचना"),
        titleEn = item.optString("titleEn", "Notification"),
        bodyHi = item.optString("bodyHi", ""),
        bodyEn = item.optString("bodyEn", ""),
        createdAt = item.optString("createdAt"),
        readAt = item.optString("readAt").takeIf { it.isNotBlank() && it != "null" }
      )
    }
  }
  return RemoteDoctorNotifications(parsed, json.optInt("unreadCount", 0).coerceAtLeast(0))
}

data class RemotePatientConsultationStatus(
  val id: String,
  val status: String,
  val mode: String,
  val feePaise: Int,
  val createdAt: String,
  val expiresAt: String?
)

data class RemoteDoctorActiveConsultation(
  val id: String,
  val status: String,
  val mode: String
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


internal fun parseDoctorAvailability(json: JSONObject): RemoteDoctorAvailability {
  val status = json.optString("status", "OFFLINE")
  require(status in setOf("ONLINE", "BUSY", "OFFLINE", "DISCONNECTED")) {
    "Server returned an unsupported doctor availability status."
  }
  return RemoteDoctorAvailability(
    status = status,
    acceptingCalls = json.optBoolean("acceptingCalls", false),
    lastHeartbeatAt = json.optString("lastHeartbeatAt").takeIf { it.isNotBlank() && it != "null" }
  )
}

internal fun parsePatientConsultationStatuses(json: JSONObject): List<RemotePatientConsultationStatus> {
  val items = json.optJSONArray("items") ?: JSONArray()
  return (0 until items.length()).mapNotNull { index ->
    items.optJSONObject(index)?.let { item ->
      val id = item.optString("id")
      val status = item.optString("status")
      val mode = item.optString("mode")
      if (id.isBlank() || status.isBlank() || mode !in setOf("AUDIO", "VIDEO")) null
      else RemotePatientConsultationStatus(
        id = id,
        status = status,
        mode = mode,
        feePaise = item.optInt("feePaise", 0).coerceAtLeast(0),
        createdAt = item.optString("createdAt"),
        expiresAt = item.optString("expiresAt").takeIf { it.isNotBlank() && it != "null" }
      )
    }
  }
}

internal fun parseDoctorActiveConsultations(json: JSONObject): List<RemoteDoctorActiveConsultation> {
  val items = json.optJSONArray("items") ?: JSONArray()
  return (0 until items.length()).mapNotNull { index ->
    items.optJSONObject(index)?.let { item ->
      val id = item.optString("id")
      val status = item.optString("status")
      val mode = item.optString("mode")
      if (id.isBlank() || status !in setOf("ACCEPTED", "CONNECTING", "IN_PROGRESS") || mode !in setOf("AUDIO", "VIDEO")) null
      else RemoteDoctorActiveConsultation(id, status, mode)
    }
  }
}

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

data class RemoteDoctorCompletedConsultation(
  val id: String,
  val mode: String,
  val completedAt: String?,
  val prescriptionStatus: String,
  val prescriptionFinalizedAt: String?
)

data class RemoteConsultationPrescriptionItem(
  val id: String,
  val itemType: String,
  val displayName: String,
  val dosage: String?,
  val route: String?,
  val frequency: String?,
  val durationDays: Int?,
  val instructions: String?
)

data class RemoteDoctorPrescriptionDraft(
  val id: String,
  val consultationId: String,
  val diagnosis: String?,
  val clinicalNotes: String?,
  val advice: String?,
  val followUpInstructions: String?,
  val followUpDays: Int?,
  val items: List<RemoteConsultationPrescriptionItem>
)

data class RemotePatientConsultationPrescription(
  val id: String,
  val consultationId: String,
  val completedAt: String?,
  val mode: String,
  val diagnosis: String?,
  val advice: String?,
  val followUpInstructions: String?,
  val followUpDays: Int?,
  val finalizedAt: String?,
  val items: List<RemoteConsultationPrescriptionItem>
)

data class RemoteDoctorDirectoryItem(
  val id: String,
  val displayName: String,
  val qualification: String?,
  val registrationNumberMasked: String?,
  val registrationAuthority: String?,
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
      responseParser = ::parseDoctorAvailability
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
      responseParser = ::parseDoctorAvailability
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

  suspend fun listDoctorNotifications(): BackendApiResult<RemoteDoctorNotifications> {
    protectedSessionError()?.let { return it }
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/doctors/me/notifications",
      requiresAuth = true,
      responseParser = ::parseDoctorNotifications
    )
  }

  suspend fun markDoctorNotificationRead(notificationId: String): BackendApiResult<Boolean> {
    require(notificationId.isNotBlank()) { "notificationId must not be blank" }
    protectedSessionError()?.let { return it }
    return backendClient.executeJsonRequest(
      method = "PATCH",
      path = "/api/v1/doctors/me/notifications/${Uri.encode(notificationId.trim())}/read",
      requiresAuth = true,
      responseParser = { json -> json.optBoolean("updated", false) }
    )
  }

  suspend fun markAllDoctorNotificationsRead(): BackendApiResult<Int> {
    protectedSessionError()?.let { return it }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/doctors/me/notifications/read-all",
      requiresAuth = true,
      requestBodyJson = JSONObject(),
      responseParser = { json -> json.optInt("updatedCount", 0).coerceAtLeast(0) }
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

  suspend fun listCompletedDoctorConsultations(): BackendApiResult<List<RemoteDoctorCompletedConsultation>> {
    protectedSessionError()?.let { return it }
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/doctors/me/consultations/completed",
      requiresAuth = true,
      responseParser = { json ->
        val items = json.optJSONArray("items") ?: JSONArray()
        (0 until items.length()).mapNotNull { index ->
          items.optJSONObject(index)?.let { item ->
            val id = item.optString("id")
            if (id.isBlank()) null else RemoteDoctorCompletedConsultation(
              id = id,
              mode = item.optString("mode", "CONSULTATION"),
              completedAt = item.optNullableString("completedAt"),
              prescriptionStatus = item.optString("prescriptionStatus", "NOT_CREATED"),
              prescriptionFinalizedAt = item.optNullableString("prescriptionFinalizedAt")
            )
          }
        }
      }
    )
  }

  suspend fun getDoctorPrescriptionDraft(
    consultationId: String
  ): BackendApiResult<RemoteDoctorPrescriptionDraft> {
    require(consultationId.isNotBlank()) { "consultationId must not be blank" }
    protectedSessionError()?.let { return it }
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/doctors/me/consultations/${Uri.encode(consultationId.trim())}/prescription",
      requiresAuth = true,
      responseParser = { json ->
        val items = json.optJSONArray("items") ?: JSONArray()
        val parsedItems = (0 until items.length()).mapNotNull { index ->
          items.optJSONObject(index)?.let { item ->
            val name = item.optString("displayName")
            if (name.isBlank()) null else RemoteConsultationPrescriptionItem(
              id = item.optString("id"),
              itemType = item.optString("itemType", "INSTRUCTION"),
              displayName = name,
              dosage = item.optNullableString("dosage"),
              route = item.optNullableString("route"),
              frequency = item.optNullableString("frequency"),
              durationDays = if (item.has("durationDays") && !item.isNull("durationDays")) item.optInt("durationDays") else null,
              instructions = item.optNullableString("instructions")
            )
          }
        }
        require(parsedItems.isNotEmpty() && parsedItems.size <= 50) { "Server returned an invalid prescription draft." }
        RemoteDoctorPrescriptionDraft(
          id = json.optString("id"),
          consultationId = json.optString("consultationId"),
          diagnosis = json.optNullableString("diagnosis"),
          clinicalNotes = json.optNullableString("clinicalNotes"),
          advice = json.optNullableString("advice"),
          followUpInstructions = json.optNullableString("followUpInstructions"),
          followUpDays = if (json.has("followUpDays") && !json.isNull("followUpDays")) json.optInt("followUpDays") else null,
          items = parsedItems
        ).also { require(it.id.isNotBlank() && it.consultationId == consultationId) { "Draft identity mismatch." } }
      }
    )
  }

  suspend fun saveDoctorPrescription(
    consultationId: String,
    requestBody: JSONObject
  ): BackendApiResult<Pair<String, String>> {
    require(consultationId.isNotBlank()) { "consultationId must not be blank" }
    protectedSessionError()?.let { return it }
    return backendClient.executeJsonRequest(
      method = "PUT",
      path = "/api/v1/doctors/me/consultations/${Uri.encode(consultationId.trim())}/prescription",
      requiresAuth = true,
      requestBodyJson = requestBody,
      responseParser = { json ->
        val id = json.optString("id")
        val status = json.optString("status")
        require(id.isNotBlank() && status in setOf("DRAFT", "FINALIZED")) {
          "Server returned an invalid prescription response."
        }
        id to status
      }
    )
  }

  suspend fun listPatientPrescriptions(): BackendApiResult<List<RemotePatientConsultationPrescription>> {
    protectedSessionError()?.let { return it }
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/doctors/me/prescriptions",
      requiresAuth = true,
      responseParser = { json ->
        val items = json.optJSONArray("items") ?: JSONArray()
        (0 until items.length()).mapNotNull { index ->
          items.optJSONObject(index)?.let { prescription ->
            val prescriptionItems = prescription.optJSONArray("items") ?: JSONArray()
            val parsedItems = (0 until prescriptionItems.length()).mapNotNull { itemIndex ->
              prescriptionItems.optJSONObject(itemIndex)?.let { item ->
                val id = item.optString("id")
                val name = item.optString("displayName")
                if (id.isBlank() || name.isBlank()) null else RemoteConsultationPrescriptionItem(
                  id = id,
                  itemType = item.optString("itemType", "INSTRUCTION"),
                  displayName = name,
                  dosage = item.optNullableString("dosage"),
                  route = item.optNullableString("route"),
                  frequency = item.optNullableString("frequency"),
                  durationDays = if (item.has("durationDays") && !item.isNull("durationDays")) item.optInt("durationDays") else null,
                  instructions = item.optNullableString("instructions")
                )
              }
            }
            val id = prescription.optString("id")
            val consultationId = prescription.optString("consultationId")
            if (id.isBlank() || consultationId.isBlank()) null else RemotePatientConsultationPrescription(
              id = id,
              consultationId = consultationId,
              completedAt = prescription.optNullableString("completedAt"),
              mode = prescription.optString("mode", "CONSULTATION"),
              diagnosis = prescription.optNullableString("diagnosis"),
              advice = prescription.optNullableString("advice"),
              followUpInstructions = prescription.optNullableString("followUpInstructions"),
              followUpDays = if (prescription.has("followUpDays") && !prescription.isNull("followUpDays")) prescription.optInt("followUpDays") else null,
              finalizedAt = prescription.optNullableString("finalizedAt"),
              items = parsedItems
            )
          }
        }
      }
    )
  }

  private fun JSONObject.optNullableString(key: String): String? =
    optString(key).takeIf { it.isNotBlank() && it != "null" }

  suspend fun listDoctorActiveConsultations(): BackendApiResult<List<RemoteDoctorActiveConsultation>> {
    protectedSessionError()?.let { return it }
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/doctors/me/consultations/active",
      requiresAuth = true,
      responseParser = ::parseDoctorActiveConsultations
    )
  }

  suspend fun listPatientConsultations(): BackendApiResult<List<RemotePatientConsultationStatus>> {
    protectedSessionError()?.let { return it }
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/doctors/consultations",
      requiresAuth = true,
      responseParser = ::parsePatientConsultationStatuses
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

  internal fun parseDirectoryDoctor(json: JSONObject) = RemoteDoctorDirectoryItem(
    id = json.optString("id"),
    displayName = json.optString("displayName", "Verified doctor"),
    qualification = json.optString("qualification").takeIf { it.isNotBlank() && it != "null" },
    registrationNumberMasked = json.optString("registrationNumberMasked").takeIf { it.isNotBlank() && it != "null" },
    registrationAuthority = json.optString("registrationAuthority").takeIf { it.isNotBlank() && it != "null" },
    yearsOfExperience = if (json.has("yearsOfExperience") && !json.isNull("yearsOfExperience")) json.optInt("yearsOfExperience") else null,
    city = json.optString("city").takeIf { it.isNotBlank() && it != "null" },
    videoFeePaise = json.optInt("videoFeePaise", 0).coerceAtLeast(0),
    audioFeePaise = json.optInt("audioFeePaise", 0).coerceAtLeast(0),
    availability = json.optString("availability", "OFFLINE"),
    canAcceptLiveCalls = json.optBoolean("canAcceptLiveCalls", false)
  ).takeIf { it.id.isNotBlank() }
}
