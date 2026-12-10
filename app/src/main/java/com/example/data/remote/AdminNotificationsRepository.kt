package com.example.data.remote

import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.nio.charset.StandardCharsets

data class RemoteAdminNotification(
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

data class RemoteAdminNotificationsResponse(
  val unreadCount: Int,
  val totalCount: Int,
  val generatedAt: String,
  val items: List<RemoteAdminNotification>
)

/**
 * Uses the authenticated in-memory session already owned by NityaAyuBackendClient.
 * No token is copied into UI state, persistent storage, or URL parameters.
 */
class AdminNotificationsRepository(
  private val backendClient: NityaAyuBackendClient
) {
  suspend fun loadNotifications(
    unreadOnly: Boolean = false
  ): BackendApiResult<RemoteAdminNotificationsResponse> {
    val path = if (unreadOnly) {
      "/api/v1/admin/notifications?unreadOnly=true"
    } else {
      "/api/v1/admin/notifications"
    }
    return backendClient.executeJsonRequest(
      method = "GET",
      path = path,
      requiresAuth = true
    ) { json ->
      val array = json.optJSONArray("items") ?: JSONArray()
      val items = mutableListOf<RemoteAdminNotification>()
      for (index in 0 until array.length()) {
        val item = array.optJSONObject(index) ?: continue
        items.add(
          RemoteAdminNotification(
            id = item.optString("id", ""),
            category = item.optString("category", "SYSTEM_ALERT"),
            severity = item.optString("severity", "INFO"),
            title = item.optString("title", ""),
            message = item.optString("message", ""),
            resourceType = item.optString("resourceType", ""),
            resourceId = item.optString("resourceId", ""),
            targetScreen = item.optString("targetScreen", "overview"),
            targetSection = item.optString("targetSection", ""),
            createdAt = item.optString("createdAt", ""),
            isRead = item.optBoolean("isRead", false),
            readAt = item.optString("readAt").takeIf { it.isNotBlank() && it != "null" }
          )
        )
      }
      RemoteAdminNotificationsResponse(
        unreadCount = json.optInt("unreadCount", 0),
        totalCount = json.optInt("totalCount", items.size),
        generatedAt = json.optString("generatedAt", ""),
        items = items
      )
    }
  }

  suspend fun markRead(notificationId: String): BackendApiResult<Boolean> {
    val encodedId = URLEncoder.encode(notificationId, StandardCharsets.UTF_8.name())
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/admin/notifications/" + encodedId + "/read",
      requiresAuth = true,
      requestBodyJson = JSONObject()
    ) { json ->
      json.optBoolean("isRead", false)
    }
  }

  suspend fun markAllRead(): BackendApiResult<Int> {
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/admin/notifications/read-all",
      requiresAuth = true,
      requestBodyJson = JSONObject()
    ) { json ->
      json.optInt("markedReadCount", 0)
    }
  }
}
