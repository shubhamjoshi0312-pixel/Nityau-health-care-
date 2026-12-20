package com.example.data.remote

import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.nio.charset.StandardCharsets

/**
 * Typed Android repository for NityaAyu patient home-care booking endpoints
 * (`/api/v1/patient/home-care/bookings/...`).
 *
 * Security & Honesty Invariants:
 * 1. Never fabricates a booking reference (`NA-HC-...`) or claims a booking succeeded
 *    unless the server returns HTTP 201/200 with a verified booking payload.
 * 2. Preserves patient-ownership checks enforced by the backend (`403 INSUFFICIENT_PERMISSIONS`
 *    on cross-patient booking access).
 */
class BackendHomeCareRepository(
  private val backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance,
  private val authRepository: BackendAuthRepository? = null
) {
  companion object {
    fun parseBookingJson(json: JSONObject): RemoteHomeCareBookingDto {
      val shiftObj = json.optJSONObject("shiftDisplay")
      val shiftDisplay = RemoteShiftDisplayDto(
        startTime = shiftObj?.optString("startTime", "08:00 AM") ?: "08:00 AM",
        endTime = shiftObj?.optString("endTime", "02:00 PM") ?: "02:00 PM",
        durationHours = shiftObj?.optInt("durationHours", 6) ?: 6
      )

      val addrObj = json.optJSONObject("address")
      val address = RemoteBookingAddressDto(
        line = addrObj?.optString("line", "") ?: "",
        landmark = addrObj?.optString("landmark")?.takeIf { it.isNotBlank() && it != "null" },
        city = addrObj?.optString("city", "") ?: "",
        state = addrObj?.optString("state", "") ?: "",
        pincode = addrObj?.optString("pincode", "") ?: ""
      )

      return RemoteHomeCareBookingDto(
        id = json.getString("id"),
        bookingReference = json.getString("bookingReference"),
        patientId = json.getString("patientId"),
        serviceType = json.getString("serviceType"),
        serviceTypeLabel = json.optString("serviceTypeLabel", json.getString("serviceType")),
        shiftType = json.getString("shiftType"),
        shiftTypeLabel = json.optString("shiftTypeLabel", json.getString("shiftType")),
        serviceDate = json.getString("serviceDate"),
        startDateTime = json.optString("startDateTime", ""),
        endDateTime = json.optString("endDateTime", ""),
        shiftDisplay = shiftDisplay,
        address = address,
        patientNotes = json.optString("patientNotes").takeIf { it.isNotBlank() && it != "null" },
        careRequirements = json.optString("careRequirements").takeIf { it.isNotBlank() && it != "null" },
        status = json.getString("status"),
        statusLabel = json.optString("statusLabel", json.getString("status")),
        cancellationReason = json.optString("cancellationReason").takeIf { it.isNotBlank() && it != "null" },
        cancelledAt = json.optString("cancelledAt").takeIf { it.isNotBlank() && it != "null" },
        isCancellable = json.optBoolean("isCancellable", false),
        createdAt = json.optString("createdAt", ""),
        updatedAt = json.optString("updatedAt", "")
      )
    }

    fun parseBookingListJson(json: JSONObject): RemoteHomeCareBookingListDto {
      val itemsArr = json.optJSONArray("items") ?: JSONArray()
      val items = mutableListOf<RemoteHomeCareBookingDto>()
      for (i in 0 until itemsArr.length()) {
        val obj = itemsArr.optJSONObject(i) ?: continue
        items.add(parseBookingJson(obj))
      }

      val pagObj = json.optJSONObject("pagination")
      val pagination = RemotePaginationMetaDto(
        limit = pagObj?.optInt("limit", 20) ?: 20,
        offset = pagObj?.optInt("offset", 0) ?: 0,
        total = pagObj?.optInt("total", items.size) ?: items.size
      )

      return RemoteHomeCareBookingListDto(
        items = items,
        pagination = pagination
      )
    }
  }

  private fun checkProtectedSessionGuard(): BackendApiResult<Nothing>? {
    val repo = authRepository
    if (repo != null) {
      val currentSession = repo.sessionState.value
      if (currentSession.appSessionState == AppSessionState.OFFLINE_UNVERIFIED) {
        return BackendApiResult.OfflineMode(
          messageEn = "Offline unverified session: Server verification is required before accessing Home-Care bookings.",
          messageHi = "ऑफ़लाइन असत्यापित सत्र: होम-केयर बुकिंग के लिए सर्वर सत्यापन आवश्यक है।"
        )
      }
      if (!repo.isServerAuthenticated()) {
        return BackendApiResult.Unauthorized(
          code = BackendErrorCodes.UNAUTHORIZED,
          reason = SessionInvalidationReason.UNAUTHORIZED,
          messageEn = "Verified server session required for Home-Care booking API.",
          messageHi = "होम-केयर बुकिंग API के लिए सत्यापित सर्वर सत्र आवश्यक है।"
        )
      }
    } else if (!backendClient.hasActiveSessionToken() && backendClient.isBackendConfigured) {
      return BackendApiResult.Unauthorized(
        code = BackendErrorCodes.UNAUTHORIZED,
        reason = SessionInvalidationReason.UNAUTHORIZED,
        messageEn = "Please sign in with your AYUVDWAR account to manage Home-Care bookings.",
        messageHi = "कृपया होम-केयर बुकिंग प्रबंधित करने के लिए अपने आयुव्द्वार खाते से लॉगिन करें।"
      )
    }
    return null
  }

  suspend fun createBooking(
    request: CreateHomeCareBookingRequest
  ): BackendApiResult<RemoteHomeCareBookingDto> {
    checkProtectedSessionGuard()?.let { return it }
    val body = JSONObject().apply {
      put("serviceType", request.serviceType)
      put("shiftType", request.shiftType)
      put("genderPreference", request.genderPreference)
      request.familyMemberPresentAtNight?.let { put("familyMemberPresentAtNight", it) }
      put("serviceDate", request.serviceDate.trim())
      put("address", request.address.trim())
      if (!request.landmark.isNullOrBlank()) {
        put("landmark", request.landmark.trim())
      }
      put("city", request.city.trim())
      put("state", request.state.trim())
      put("pincode", request.pincode.trim())
      if (!request.patientNotes.isNullOrBlank()) {
        put("patientNotes", request.patientNotes.trim())
      }
      if (!request.careRequirements.isNullOrBlank()) {
        put("careRequirements", request.careRequirements.trim())
      }
    }

    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/patient/home-care/bookings",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = ::parseBookingJson
    )
  }

  suspend fun listBookings(
    limit: Int = 20,
    offset: Int = 0,
    status: String? = null
  ): BackendApiResult<RemoteHomeCareBookingListDto> {
    checkProtectedSessionGuard()?.let { return it }
    val boundedLimit = limit.coerceIn(1, 50)
    val boundedOffset = offset.coerceAtLeast(0)
    val queryBuilder = StringBuilder("?limit=$boundedLimit&offset=$boundedOffset")
    if (!status.isNullOrBlank()) {
      val encodedStatus = URLEncoder.encode(status.trim(), StandardCharsets.UTF_8.name())
      queryBuilder.append("&status=$encodedStatus")
    }

    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/patient/home-care/bookings$queryBuilder",
      requiresAuth = true,
      responseParser = ::parseBookingListJson
    )
  }

  suspend fun getBookingById(
    bookingId: String
  ): BackendApiResult<RemoteHomeCareBookingDto> {
    require(bookingId.isNotBlank()) { "bookingId must not be blank" }
    checkProtectedSessionGuard()?.let { return it }
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/patient/home-care/bookings/${bookingId.trim()}",
      requiresAuth = true,
      responseParser = ::parseBookingJson
    )
  }

  suspend fun cancelBooking(
    bookingId: String,
    reason: String
  ): BackendApiResult<RemoteHomeCareBookingDto> {
    require(bookingId.isNotBlank()) { "bookingId must not be blank" }
    checkProtectedSessionGuard()?.let { return it }
    val body = JSONObject().apply {
      put("reason", reason.trim())
    }

    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/patient/home-care/bookings/${bookingId.trim()}/cancel",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = ::parseBookingJson
    )
  }
}
