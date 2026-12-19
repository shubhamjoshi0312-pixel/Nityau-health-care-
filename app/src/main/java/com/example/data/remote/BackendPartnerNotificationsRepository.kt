package com.example.data.remote

import org.json.JSONArray

data class RemotePartnerNotificationInboxDto(
  val items: List<RemotePatientNotificationDto>,
  val unreadCount: Int
)

/** Partner-only inbox using the same account-scoped notification records as the website. */
class BackendPartnerNotificationsRepository(
  private val backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance
) {
  suspend fun listNotifications(limit: Int = 20): BackendApiResult<RemotePartnerNotificationInboxDto> {
    val safeLimit = limit.coerceIn(1, 50)
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/partner/marketplace/notifications?limit=$safeLimit",
      requiresAuth = true,
      responseParser = { json ->
        val items = json.optJSONArray("items") ?: JSONArray()
        RemotePartnerNotificationInboxDto(
          items = (0 until items.length()).mapNotNull { index ->
            items.optJSONObject(index)?.let { item ->
              RemotePatientNotificationDto(
                id = item.optString("id"),
                type = item.optString("type"),
                titleHi = item.optString("titleHi"),
                titleEn = item.optString("titleEn"),
                bodyHi = item.optString("bodyHi"),
                bodyEn = item.optString("bodyEn"),
                targetType = item.optString("targetType").takeIf { it.isNotBlank() && it != "null" },
                targetId = item.optString("targetId").takeIf { it.isNotBlank() && it != "null" },
                readAt = item.optString("readAt").takeIf { it.isNotBlank() && it != "null" },
                createdAt = item.optString("createdAt")
              )
            }
          },
          unreadCount = json.optInt("unreadCount", 0).coerceAtLeast(0)
        )
      }
    )
  }

  suspend fun markRead(notificationId: String): BackendApiResult<Boolean> {
    require(notificationId.isNotBlank()) { "notificationId must not be blank" }
    return backendClient.executeJsonRequest(
      method = "PATCH",
      path = "/api/v1/partner/marketplace/notifications/${android.net.Uri.encode(notificationId.trim())}/read",
      requiresAuth = true,
      responseParser = { json -> json.optBoolean("updated", false) }
    )
  }


  suspend fun markAllRead(): BackendApiResult<Int> {
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/partner/marketplace/notifications/read-all",
      requiresAuth = true,
      responseParser = { json -> json.optInt("updatedCount", 0).coerceAtLeast(0) }
    )
  }
}
