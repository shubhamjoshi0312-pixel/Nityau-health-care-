package com.example.data.remote

import org.json.JSONArray
import org.json.JSONObject

data class RemotePatientNotificationDto(
  val id: String,
  val type: String,
  val titleHi: String,
  val titleEn: String,
  val bodyHi: String,
  val bodyEn: String,
  val targetType: String?,
  val targetId: String?,
  val readAt: String?,
  val createdAt: String
) {
  val isRead: Boolean get() = !readAt.isNullOrBlank()
}

data class RemotePatientNotificationInboxDto(
  val items: List<RemotePatientNotificationDto>,
  val unreadCount: Int
)

class BackendPatientNotificationsRepository(
  private val backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance,
  private val authRepository: BackendAuthRepository? = null
) {
  private fun checkProtectedSessionGuard(): BackendApiResult<Nothing>? {
    val repo = authRepository
    if (repo != null) {
      val currentSession = repo.sessionState.value
      if (currentSession.appSessionState == AppSessionState.OFFLINE_UNVERIFIED) {
        return BackendApiResult.OfflineMode(
          messageEn = "Server verification is required before loading notifications.",
          messageHi = "नोटिफिकेशन देखने के लिए सर्वर सत्यापन आवश्यक है।"
        )
      }
      if (!repo.isServerAuthenticated()) {
        return BackendApiResult.Unauthorized(
          code = BackendErrorCodes.UNAUTHORIZED,
          reason = SessionInvalidationReason.UNAUTHORIZED,
          messageEn = "A verified server session is required.",
          messageHi = "सत्यापित सर्वर सत्र आवश्यक है।"
        )
      }
    } else if (!backendClient.hasActiveSessionToken() && backendClient.isBackendConfigured) {
      return BackendApiResult.Unauthorized(
        code = BackendErrorCodes.UNAUTHORIZED,
        reason = SessionInvalidationReason.UNAUTHORIZED,
        messageEn = "Please sign in to view notifications.",
        messageHi = "नोटिफिकेशन देखने के लिए लॉगिन करें।"
      )
    }
    return null
  }

  suspend fun listNotifications(limit: Int = 30): BackendApiResult<RemotePatientNotificationInboxDto> {
    checkProtectedSessionGuard()?.let { return it }
    val safeLimit = limit.coerceIn(1, 50)
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/patient/notifications?limit=$safeLimit",
      requiresAuth = true,
      responseParser = { json ->
        val items = json.optJSONArray("items") ?: JSONArray()
        RemotePatientNotificationInboxDto(
          items = (0 until items.length()).mapNotNull { index ->
            items.optJSONObject(index)?.let(::parseNotification)
          },
          unreadCount = json.optInt("unreadCount", 0).coerceAtLeast(0)
        )
      }
    )
  }

  suspend fun markRead(notificationId: String): BackendApiResult<Boolean> {
    require(notificationId.isNotBlank()) { "notificationId must not be blank" }
    checkProtectedSessionGuard()?.let { return it }
    return backendClient.executeJsonRequest(
      method = "PATCH",
      path = "/api/v1/patient/notifications/${android.net.Uri.encode(notificationId.trim())}/read",
      requiresAuth = true,
      responseParser = { json -> json.optBoolean("updated", false) }
    )
  }

  suspend fun markAllRead(): BackendApiResult<Int> {
    checkProtectedSessionGuard()?.let { return it }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/patient/notifications/read-all",
      requiresAuth = true,
      requestBodyJson = JSONObject(),
      responseParser = { json -> json.optInt("updatedCount", 0).coerceAtLeast(0) }
    )
  }

  private fun parseNotification(json: JSONObject) = RemotePatientNotificationDto(
    id = json.optString("id"),
    type = json.optString("type"),
    titleHi = json.optString("titleHi"),
    titleEn = json.optString("titleEn"),
    bodyHi = json.optString("bodyHi"),
    bodyEn = json.optString("bodyEn"),
    targetType = json.optString("targetType").takeIf { it.isNotBlank() && it != "null" },
    targetId = json.optString("targetId").takeIf { it.isNotBlank() && it != "null" },
    readAt = json.optString("readAt").takeIf { it.isNotBlank() && it != "null" },
    createdAt = json.optString("createdAt")
  )
}
