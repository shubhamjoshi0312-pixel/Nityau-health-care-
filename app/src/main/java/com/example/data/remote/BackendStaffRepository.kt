package com.example.data.remote

import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.nio.charset.StandardCharsets

/**
 * Typed Android repository for NityaAyu clinical staff home-care workflows
 * (`/api/v1/staff/home-care/...`).
 *
 * Security & Honesty Invariants:
 * 1. Never generates fake OTPs, fake assignments, fake attendance, or fake completion records.
 * 2. Surfaces 503 SERVICE_UNAVAILABLE (`OTP_PROVIDER_UNCONFIGURED`) truthfully when SMS OTP
 *    delivery is disabled on the backend.
 * 3. Enforces server-side RBAC, assignment ownership, and attendance-coupled task transitions.
 */
class BackendStaffRepository(
  private val backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance
) {
  companion object {
    fun parseAvailabilityJson(json: JSONObject): RemoteStaffAvailabilityDto {
      val shiftObj = json.optJSONObject("shiftDisplay")
      val shiftDisplay = RemoteShiftDisplayDto(
        startTime = shiftObj?.optString("startTime", "08:00 AM") ?: "08:00 AM",
        endTime = shiftObj?.optString("endTime", "02:00 PM") ?: "02:00 PM",
        durationHours = shiftObj?.optInt("durationHours", 6) ?: 6
      )

      return RemoteStaffAvailabilityDto(
        id = json.getString("id"),
        userId = json.optString("userId", ""),
        professionalId = json.optString("professionalId", ""),
        serviceType = json.getString("serviceType"),
        serviceTypeLabel = json.optString("serviceTypeLabel", json.getString("serviceType")),
        shiftType = json.getString("shiftType"),
        shiftTypeLabel = json.optString("shiftTypeLabel", json.getString("shiftType")),
        serviceDate = json.getString("serviceDate"),
        startDateTime = json.optString("startDateTime", ""),
        endDateTime = json.optString("endDateTime", ""),
        shiftDisplay = shiftDisplay,
        status = json.getString("status"),
        statusLabel = json.optString("statusLabel", json.getString("status")),
        cancellationReason = json.optString("cancellationReason").takeIf { it.isNotBlank() && it != "null" },
        cancelledAt = json.optString("cancelledAt").takeIf { it.isNotBlank() && it != "null" },
        isCancellable = json.optBoolean("isCancellable", false),
        createdAt = json.optString("createdAt", ""),
        updatedAt = json.optString("updatedAt", "")
      )
    }

    fun parseAvailabilityListJson(json: JSONObject): List<RemoteStaffAvailabilityDto> {
      val arr = json.optJSONArray("items") ?: JSONArray()
      val list = mutableListOf<RemoteStaffAvailabilityDto>()
      for (i in 0 until arr.length()) {
        val obj = arr.optJSONObject(i) ?: continue
        list.add(parseAvailabilityJson(obj))
      }
      return list
    }

    fun parseAssignmentJson(json: JSONObject): RemoteStaffAssignmentDto {
      return RemoteStaffAssignmentDto(
        id = json.getString("id"),
        bookingId = json.getString("bookingId"),
        staffUserId = json.getString("staffUserId"),
        availabilityId = json.getString("availabilityId"),
        status = json.getString("status"),
        rejectionReason = json.optString("rejectionReason").takeIf { it.isNotBlank() && it != "null" },
        acceptedAt = json.optString("acceptedAt").takeIf { it.isNotBlank() && it != "null" },
        rejectedAt = json.optString("rejectedAt").takeIf { it.isNotBlank() && it != "null" },
        createdAt = json.optString("createdAt", ""),
        updatedAt = json.optString("updatedAt", "")
      )
    }

    fun parseAssignmentListJson(json: JSONObject): List<RemoteStaffAssignmentDto> {
      val arr = json.optJSONArray("items") ?: JSONArray()
      val list = mutableListOf<RemoteStaffAssignmentDto>()
      for (i in 0 until arr.length()) {
        val obj = arr.optJSONObject(i) ?: continue
        list.add(parseAssignmentJson(obj))
      }
      return list
    }

    fun parseMatchingCandidatesJson(json: JSONObject): RemoteMatchingCandidatesDto {
      val bookingId = json.optString("bookingId", "")
      val arr = json.optJSONArray("candidates") ?: JSONArray()
      val candidates = mutableListOf<RemoteStaffAvailabilityDto>()
      for (i in 0 until arr.length()) {
        val obj = arr.optJSONObject(i) ?: continue
        candidates.add(parseAvailabilityJson(obj))
      }
      return RemoteMatchingCandidatesDto(
        bookingId = bookingId,
        candidates = candidates
      )
    }

    fun parseShiftOtpDispatchJson(json: JSONObject): RemoteShiftOtpDispatchDto {
      return RemoteShiftOtpDispatchDto(
        assignmentId = json.getString("assignmentId"),
        otpSent = json.optBoolean("otpSent", false),
        otpProviderStatus = json.optString("otpProviderStatus", "DISABLED"),
        testOtp = json.optString("testOtp").takeIf { it.isNotBlank() && it != "null" }
      )
    }

    fun parseShiftAttendanceJson(json: JSONObject): RemoteShiftAttendanceDto {
      return RemoteShiftAttendanceDto(
        id = json.getString("id"),
        assignmentId = json.getString("assignmentId"),
        status = json.getString("status"),
        startedAt = json.optString("startedAt").takeIf { it.isNotBlank() && it != "null" },
        completedAt = json.optString("completedAt").takeIf { it.isNotBlank() && it != "null" }
      )
    }

    fun parseCareTaskJson(json: JSONObject): RemoteCareTaskDto {
      return RemoteCareTaskDto(
        id = json.getString("id"),
        assignmentId = json.getString("assignmentId"),
        title = json.getString("title"),
        category = json.getString("category"),
        description = json.optString("description").takeIf { it.isNotBlank() && it != "null" },
        status = json.getString("status"),
        completionNotes = json.optString("completionNotes").takeIf { it.isNotBlank() && it != "null" },
        skippedReason = json.optString("skippedReason").takeIf { it.isNotBlank() && it != "null" },
        completedByUserId = json.optString("completedByUserId").takeIf { it.isNotBlank() && it != "null" },
        startedAt = json.optString("startedAt").takeIf { it.isNotBlank() && it != "null" },
        completedAt = json.optString("completedAt").takeIf { it.isNotBlank() && it != "null" },
        createdAt = json.optString("createdAt", ""),
        updatedAt = json.optString("updatedAt", "")
      )
    }

    fun parseCareTaskListJson(json: JSONObject): List<RemoteCareTaskDto> {
      val arr = json.optJSONArray("items") ?: JSONArray()
      val list = mutableListOf<RemoteCareTaskDto>()
      for (i in 0 until arr.length()) {
        val obj = arr.optJSONObject(i) ?: continue
        list.add(parseCareTaskJson(obj))
      }
      return list
    }

    fun parseShiftHandoverJson(json: JSONObject): RemoteShiftHandoverDto {
      return RemoteShiftHandoverDto(
        id = json.getString("id"),
        assignmentId = json.getString("assignmentId"),
        outgoingShift = json.getString("outgoingShift"),
        incomingShift = json.getString("incomingShift"),
        handoverNotes = json.getString("handoverNotes"),
        recordedByUserId = json.optString("recordedByUserId", ""),
        attendanceStatus = json.optString("attendanceStatus", "IN_PROGRESS"),
        recordedAt = json.optString("recordedAt", "")
      )
    }

    fun parseShiftHandoverListJson(json: JSONObject): List<RemoteShiftHandoverDto> {
      val arr = json.optJSONArray("items") ?: JSONArray()
      val list = mutableListOf<RemoteShiftHandoverDto>()
      for (i in 0 until arr.length()) {
        val obj = arr.optJSONObject(i) ?: continue
        list.add(parseShiftHandoverJson(obj))
      }
      return list
    }
  }

  // ===========================================================================
  // 1. STAFF AVAILABILITY (/api/v1/staff/home-care/availability)
  // ===========================================================================

  suspend fun publishAvailability(
    request: CreateStaffAvailabilityRequest
  ): BackendApiResult<RemoteStaffAvailabilityDto> {
    val body = JSONObject().apply {
      put("serviceDate", request.serviceDate.trim())
      put("shiftType", request.shiftType.trim())
      put("serviceType", request.serviceType.trim())
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/staff/home-care/availability",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = ::parseAvailabilityJson
    )
  }

  suspend fun listAvailabilities(
    limit: Int = 20,
    offset: Int = 0
  ): BackendApiResult<List<RemoteStaffAvailabilityDto>> {
    val boundedLimit = limit.coerceIn(1, 50)
    val boundedOffset = offset.coerceAtLeast(0)
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/staff/home-care/availability?limit=$boundedLimit&offset=$boundedOffset",
      requiresAuth = true,
      responseParser = ::parseAvailabilityListJson
    )
  }

  // ===========================================================================
  // 2. STAFF ASSIGNMENTS (/api/v1/staff/home-care/assignments)
  // ===========================================================================

  suspend fun findMatchingCandidates(
    bookingId: String
  ): BackendApiResult<RemoteMatchingCandidatesDto> {
    require(bookingId.isNotBlank()) { "bookingId must not be blank" }
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/staff/home-care/matching/${bookingId.trim()}",
      requiresAuth = true,
      responseParser = ::parseMatchingCandidatesJson
    )
  }

  suspend fun createAssignmentOffer(
    request: CreateStaffAssignmentRequest
  ): BackendApiResult<RemoteStaffAssignmentDto> {
    val body = JSONObject().apply {
      put("bookingId", request.bookingId.trim())
      put("staffUserId", request.staffUserId.trim())
      put("availabilityId", request.availabilityId.trim())
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/staff/home-care/assignments",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = ::parseAssignmentJson
    )
  }

  suspend fun listAssignments(
    status: String? = null,
    limit: Int = 20,
    offset: Int = 0
  ): BackendApiResult<List<RemoteStaffAssignmentDto>> {
    val boundedLimit = limit.coerceIn(1, 50)
    val boundedOffset = offset.coerceAtLeast(0)
    val queryBuilder = StringBuilder("?limit=$boundedLimit&offset=$boundedOffset")
    if (!status.isNullOrBlank()) {
      val encoded = URLEncoder.encode(status.trim(), StandardCharsets.UTF_8.name())
      queryBuilder.append("&status=$encoded")
    }
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/staff/home-care/assignments$queryBuilder",
      requiresAuth = true,
      responseParser = ::parseAssignmentListJson
    )
  }

  suspend fun getAssignmentById(
    assignmentId: String
  ): BackendApiResult<RemoteStaffAssignmentDto> {
    require(assignmentId.isNotBlank()) { "assignmentId must not be blank" }
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/staff/home-care/assignments/${assignmentId.trim()}",
      requiresAuth = true,
      responseParser = ::parseAssignmentJson
    )
  }

  suspend fun acceptAssignment(
    assignmentId: String
  ): BackendApiResult<RemoteStaffAssignmentDto> {
    require(assignmentId.isNotBlank()) { "assignmentId must not be blank" }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/staff/home-care/assignments/${assignmentId.trim()}/accept",
      requiresAuth = true,
      requestBodyJson = JSONObject(),
      responseParser = ::parseAssignmentJson
    )
  }

  suspend fun rejectAssignment(
    assignmentId: String,
    rejectionReason: String
  ): BackendApiResult<RemoteStaffAssignmentDto> {
    require(assignmentId.isNotBlank()) { "assignmentId must not be blank" }
    val body = JSONObject().apply {
      put("rejectionReason", rejectionReason.trim())
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/staff/home-care/assignments/${assignmentId.trim()}/reject",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = ::parseAssignmentJson
    )
  }

  // ===========================================================================
  // 3. PATIENT-CONTROLLED SHIFT APPROVAL (SMS-FREE)
  // ===========================================================================

  data class RemoteShiftApprovalRequestDto(
    val id: String,
    val assignmentId: String,
    val action: String,
    val status: String,
    val expiresAt: String
  )

  private fun parseShiftApprovalRequestJson(json: JSONObject) = RemoteShiftApprovalRequestDto(
    id = json.getString("id"),
    assignmentId = json.getString("assignmentId"),
    action = json.getString("action"),
    status = json.getString("status"),
    expiresAt = json.getString("expiresAt")
  )

  suspend fun requestPatientShiftApproval(
    assignmentId: String,
    action: String
  ): BackendApiResult<RemoteShiftApprovalRequestDto> {
    require(assignmentId.isNotBlank()) { "assignmentId must not be blank" }
    require(action == "START" || action == "END") { "action must be START or END" }
    val body = JSONObject().put("action", action)
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/staff/home-care/assignments/${assignmentId.trim()}/approval-request",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = ::parseShiftApprovalRequestJson
    )
  }

  // ===========================================================================
  // 4. LEGACY SHIFT OTP ATTENDANCE (kept only for old client compatibility)
  // ===========================================================================

  suspend fun requestStartOtp(
    assignmentId: String
  ): BackendApiResult<RemoteShiftOtpDispatchDto> {
    require(assignmentId.isNotBlank()) { "assignmentId must not be blank" }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/staff/home-care/assignments/${assignmentId.trim()}/start-otp/request",
      requiresAuth = true,
      requestBodyJson = JSONObject(),
      responseParser = ::parseShiftOtpDispatchJson
    )
  }

  suspend fun verifyStartOtp(
    assignmentId: String,
    otp: String
  ): BackendApiResult<RemoteShiftAttendanceDto> {
    require(assignmentId.isNotBlank()) { "assignmentId must not be blank" }
    val body = JSONObject().apply {
      put("otp", otp.trim())
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/staff/home-care/assignments/${assignmentId.trim()}/start-otp/verify",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = ::parseShiftAttendanceJson
    )
  }

  suspend fun requestEndOtp(
    assignmentId: String
  ): BackendApiResult<RemoteShiftOtpDispatchDto> {
    require(assignmentId.isNotBlank()) { "assignmentId must not be blank" }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/staff/home-care/assignments/${assignmentId.trim()}/end-otp/request",
      requiresAuth = true,
      requestBodyJson = JSONObject(),
      responseParser = ::parseShiftOtpDispatchJson
    )
  }

  suspend fun verifyEndOtp(
    assignmentId: String,
    otp: String
  ): BackendApiResult<RemoteShiftAttendanceDto> {
    require(assignmentId.isNotBlank()) { "assignmentId must not be blank" }
    val body = JSONObject().apply {
      put("otp", otp.trim())
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/staff/home-care/assignments/${assignmentId.trim()}/end-otp/verify",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = ::parseShiftAttendanceJson
    )
  }

  // ===========================================================================
  // 4. ATTENDANCE-COUPLED CARE TASKS
  // ===========================================================================

  suspend fun listCareTasks(
    assignmentId: String
  ): BackendApiResult<List<RemoteCareTaskDto>> {
    require(assignmentId.isNotBlank()) { "assignmentId must not be blank" }
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/staff/home-care/assignments/${assignmentId.trim()}/tasks",
      requiresAuth = true,
      responseParser = ::parseCareTaskListJson
    )
  }

  suspend fun initializeDefaultCareTasks(
    assignmentId: String
  ): BackendApiResult<List<RemoteCareTaskDto>> {
    require(assignmentId.isNotBlank()) { "assignmentId must not be blank" }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/staff/home-care/assignments/${assignmentId.trim()}/tasks/initialize",
      requiresAuth = true,
      requestBodyJson = JSONObject(),
      responseParser = ::parseCareTaskListJson
    )
  }

  suspend fun createCareTask(
    assignmentId: String,
    request: CreateRemoteCareTaskRequest
  ): BackendApiResult<RemoteCareTaskDto> {
    require(assignmentId.isNotBlank()) { "assignmentId must not be blank" }
    val body = JSONObject().apply {
      put("title", request.title.trim())
      put("category", request.category.trim())
      if (!request.description.isNullOrBlank()) {
        put("description", request.description.trim())
      }
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/staff/home-care/assignments/${assignmentId.trim()}/tasks",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = ::parseCareTaskJson
    )
  }

  suspend fun updateCareTaskStatus(
    assignmentId: String,
    taskId: String,
    request: UpdateRemoteCareTaskStatusRequest
  ): BackendApiResult<RemoteCareTaskDto> {
    require(assignmentId.isNotBlank()) { "assignmentId must not be blank" }
    require(taskId.isNotBlank()) { "taskId must not be blank" }
    val body = JSONObject().apply {
      put("status", request.status.trim())
      if (!request.completionNotes.isNullOrBlank()) {
        put("completionNotes", request.completionNotes.trim())
      }
      if (!request.skippedReason.isNullOrBlank()) {
        put("skippedReason", request.skippedReason.trim())
      }
    }
    return backendClient.executeJsonRequest(
      method = "PATCH",
      path = "/api/v1/staff/home-care/assignments/${assignmentId.trim()}/tasks/${taskId.trim()}/status",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = ::parseCareTaskJson
    )
  }

  suspend fun skipCareTask(
    assignmentId: String,
    taskId: String,
    skippedReason: String
  ): BackendApiResult<RemoteCareTaskDto> {
    require(assignmentId.isNotBlank()) { "assignmentId must not be blank" }
    require(taskId.isNotBlank()) { "taskId must not be blank" }
    val body = JSONObject().apply {
      put("skippedReason", skippedReason.trim())
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/staff/home-care/assignments/${assignmentId.trim()}/tasks/${taskId.trim()}/skip",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = ::parseCareTaskJson
    )
  }

  suspend fun completeCareTask(
    assignmentId: String,
    taskId: String,
    completionNotes: String? = null
  ): BackendApiResult<RemoteCareTaskDto> {
    require(assignmentId.isNotBlank()) { "assignmentId must not be blank" }
    require(taskId.isNotBlank()) { "taskId must not be blank" }
    val body = JSONObject().apply {
      if (!completionNotes.isNullOrBlank()) {
        put("completionNotes", completionNotes.trim())
      }
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/staff/home-care/assignments/${assignmentId.trim()}/tasks/${taskId.trim()}/complete",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = ::parseCareTaskJson
    )
  }

  // ===========================================================================
  // 5. SERVER-AUDITED SHIFT HANDOVER NOTES
  // ===========================================================================

  suspend fun recordShiftHandover(
    assignmentId: String,
    request: CreateShiftHandoverRequest
  ): BackendApiResult<RemoteShiftHandoverDto> {
    require(assignmentId.isNotBlank()) { "assignmentId must not be blank" }
    val body = JSONObject().apply {
      put("outgoingShift", request.outgoingShift.trim())
      put("incomingShift", request.incomingShift.trim())
      put("handoverNotes", request.handoverNotes.trim())
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/staff/home-care/assignments/${assignmentId.trim()}/handover",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = ::parseShiftHandoverJson
    )
  }

  suspend fun listShiftHandovers(
    assignmentId: String
  ): BackendApiResult<List<RemoteShiftHandoverDto>> {
    require(assignmentId.isNotBlank()) { "assignmentId must not be blank" }
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/staff/home-care/assignments/${assignmentId.trim()}/handover",
      requiresAuth = true,
      responseParser = ::parseShiftHandoverListJson
    )
  }
}
