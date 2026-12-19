package com.example.data.remote

import org.json.JSONArray
import org.json.JSONObject

data class RemoteAdminNotificationDto(
  val id: String,
  val category: String,
  val severity: String,
  val title: String,
  val message: String,
  val resourceType: String,
  val resourceId: String,
  val targetScreen: String,
  val targetSection: String,
  val createdAt: String,
  val isRead: Boolean,
  val readAt: String?
)

data class RemoteAdminNotificationInboxDto(
  val items: List<RemoteAdminNotificationDto>,
  val unreadCount: Int,
  val totalCount: Int,
  val generatedAt: String?
)

/**
 * Admin-only notification client. Server RBAC remains authoritative; this client
 * never attempts to elevate a staff or patient session.
 */
class BackendAdminNotificationsRepository(
  private val backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance
) {
  suspend fun listNotifications(limit: Int = 50): BackendApiResult<RemoteAdminNotificationInboxDto> {
    if (!backendClient.isBackendConfigured || !backendClient.hasActiveSessionToken()) {
      return BackendApiResult.Unauthorized(
        code = BackendErrorCodes.UNAUTHORIZED,
        reason = SessionInvalidationReason.UNAUTHORIZED,
        messageEn = "A verified Admin session is required.",
        messageHi = "एडमिन नोटिफिकेशन देखने के लिए सत्यापित एडमिन लॉगिन आवश्यक है।"
      )
    }
    val safeLimit = limit.coerceIn(1, 50)
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/admin/notifications?limit=$safeLimit",
      requiresAuth = true,
      responseParser = { json ->
        val items = json.optJSONArray("items") ?: JSONArray()
        RemoteAdminNotificationInboxDto(
          items = (0 until items.length()).mapNotNull { index ->
            items.optJSONObject(index)?.let(::parseNotification)
          },
          unreadCount = json.optInt("unreadCount", 0).coerceAtLeast(0),
          totalCount = json.optInt("totalCount", 0).coerceAtLeast(0),
          generatedAt = json.optString("generatedAt").takeIf { it.isNotBlank() && it != "null" }
        )
      }
    )
  }

  suspend fun markRead(notificationId: String): BackendApiResult<Boolean> {
    require(notificationId.isNotBlank()) { "notificationId must not be blank" }
    if (!backendClient.isBackendConfigured || !backendClient.hasActiveSessionToken()) {
      return BackendApiResult.Unauthorized(
        code = BackendErrorCodes.UNAUTHORIZED,
        reason = SessionInvalidationReason.UNAUTHORIZED,
        messageEn = "A verified Admin session is required.",
        messageHi = "एडमिन नोटिफिकेशन अपडेट करने के लिए सत्यापित एडमिन लॉगिन आवश्यक है।"
      )
    }
    val safeId = java.net.URLEncoder.encode(notificationId.trim(), Charsets.UTF_8.name())
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/admin/notifications/$safeId/read",
      requiresAuth = true,
      requestBodyJson = JSONObject(),
      responseParser = { json -> json.optBoolean("isRead", false) }
    )
  }

  suspend fun markAllRead(): BackendApiResult<Int> {
    if (!backendClient.isBackendConfigured || !backendClient.hasActiveSessionToken()) {
      return BackendApiResult.Unauthorized(
        code = BackendErrorCodes.UNAUTHORIZED,
        reason = SessionInvalidationReason.UNAUTHORIZED,
        messageEn = "A verified Admin session is required.",
        messageHi = "एडमिन नोटिफिकेशन अपडेट करने के लिए सत्यापित एडमिन लॉगिन आवश्यक है।"
      )
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/admin/notifications/read-all",
      requiresAuth = true,
      requestBodyJson = JSONObject(),
      responseParser = { json -> json.optInt("markedReadCount", 0).coerceAtLeast(0) }
    )
  }

  private fun parseNotification(json: JSONObject) = RemoteAdminNotificationDto(
    id = json.optString("id"),
    category = json.optString("category"),
    severity = json.optString("severity"),
    title = json.optString("title"),
    message = json.optString("message"),
    resourceType = json.optString("resourceType"),
    resourceId = json.optString("resourceId"),
    targetScreen = json.optString("targetScreen"),
    targetSection = json.optString("targetSection"),
    createdAt = json.optString("createdAt"),
    isRead = json.optBoolean("isRead", false),
    readAt = json.optString("readAt").takeIf { it.isNotBlank() && it != "null" }
  )
}
