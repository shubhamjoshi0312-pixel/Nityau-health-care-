package com.example.data.remote

import org.json.JSONObject

/**
 * Typed Android repository for NityaAyu backend authentication endpoints (`/api/v1/auth/...`).
 *
 * Security & Honesty Invariants:
 * 1. Never fabricates a successful login, fake OTP, or fake session token.
 * 2. When `backendClient.isBackendConfigured == false`, returns `BackendApiResult.OfflineMode`
 *    without opening a network connection or transmitting credentials.
 * 3. Stores verified JWT access tokens strictly in ephemeral memory inside [NityaAyuBackendClient].
 * 4. Enforces role separation between Patient Portal (`PATIENT`) and Clinical Staff Portal.
 */
class BackendAuthRepository(
  private val backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance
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

  suspend fun registerPatient(
    fullName: String,
    mobile: String,
    password: String
  ): BackendApiResult<RemoteAuthSession> {
    val payload = JSONObject().apply {
      put("mobile", mobile.trim())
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

    if (result is BackendApiResult.Success) {
      backendClient.setAuthenticatedSession(result.data.user, result.data.accessToken)
    }
    return result
  }

  suspend fun loginPatient(
    mobile: String,
    password: String
  ): BackendApiResult<RemoteAuthSession> {
    val payload = JSONObject().apply {
      put("mobile", mobile.trim())
      put("password", password)
    }

    val result = backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/auth/login",
      requiresAuth = false,
      requestBodyJson = payload,
      responseParser = ::parseAuthSessionJson
    )

    if (result is BackendApiResult.Success) {
      val session = result.data
      if (session.user.role != "PATIENT") {
        backendClient.clearSessionAccessToken()
        return BackendApiResult.ApiError(
          statusCode = 403,
          code = BackendErrorCodes.INSUFFICIENT_PERMISSIONS,
          messageEn = "Role mismatch: Account role '${session.user.role}' cannot sign in to the Patient Portal.",
          messageHi = "खाता भूमिका असंगत: '${session.user.role}' मरीज पोर्टल में लॉगिन नहीं कर सकता।",
          requestId = result.requestId
        )
      }
      backendClient.setAuthenticatedSession(session.user, session.accessToken)
    }
    return result
  }

  suspend fun loginStaff(
    mobile: String,
    password: String
  ): BackendApiResult<RemoteAuthSession> {
    val payload = JSONObject().apply {
      put("mobile", mobile.trim())
      put("password", password)
    }

    val result = backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/auth/login",
      requiresAuth = false,
      requestBodyJson = payload,
      responseParser = ::parseAuthSessionJson
    )

    if (result is BackendApiResult.Success) {
      val session = result.data
      if (session.user.role !in CLINICAL_STAFF_ROLES) {
        backendClient.clearSessionAccessToken()
        return BackendApiResult.ApiError(
          statusCode = 403,
          code = BackendErrorCodes.INSUFFICIENT_PERMISSIONS,
          messageEn = "Unauthorized clinical role: Account role '${session.user.role}' is not authorized for the Clinical Staff Portal.",
          messageHi = "अनधिकृत क्लिनिकल भूमिका: '${session.user.role}' को स्टाफ पोर्टल की अनुमति नहीं है।",
          requestId = result.requestId
        )
      }
      backendClient.setAuthenticatedSession(session.user, session.accessToken)
    }
    return result
  }

  suspend fun getMe(): BackendApiResult<RemoteAuthenticatedUser> {
    val result = backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/auth/me",
      requiresAuth = true,
      responseParser = ::parseUserJson
    )

    if (result is BackendApiResult.Success) {
      val currentToken = backendClient.hasActiveSessionToken()
      if (currentToken) {
        // Refresh cached user profile in memory while preserving active token
        val existingTokenHeader = runCatching {
          backendClient.buildAuthenticatedHeaders()["Authorization"]?.removePrefix("Bearer ")?.trim()
        }.getOrNull()
        if (!existingTokenHeader.isNullOrBlank()) {
          backendClient.setAuthenticatedSession(result.data, existingTokenHeader)
        }
      }
    }
    return result
  }

  suspend fun logout(): BackendApiResult<RemoteLogoutResponse> {
    return try {
      backendClient.executeJsonRequest(
        method = "POST",
        path = "/api/v1/auth/logout",
        requiresAuth = true,
        requestBodyJson = JSONObject(),
        responseParser = { json ->
          RemoteLogoutResponse(
            loggedOut = json.optBoolean("loggedOut", true),
            revokedAt = json.optString("revokedAt", "")
          )
        }
      )
    } finally {
      backendClient.clearSessionAccessToken()
    }
  }
}
