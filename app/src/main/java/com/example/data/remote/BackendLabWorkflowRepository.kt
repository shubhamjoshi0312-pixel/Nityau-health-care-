package com.example.data.remote

import org.json.JSONObject

data class RemoteLabSampleTrackingDto(
  val id: String,
  val bookingId: String,
  val sampleBarcode: String,
  val sampleType: String,
  val collectionMode: String,
  val status: String,
  val collectorName: String?,
  val collectorMobile: String?,
  val collectionAddress: String?,
  val collectedAt: String?,
  val receivedAtLabAt: String?,
  val processingStartedAt: String?,
  val reportReadyAt: String?
)

data class RemoteLabCollectorRosterMember(val id: String, val userId: String, val fullName: String, val isActive: Boolean, val approvedAt: String?)

data class RemoteLabCollectorAvailability(
  val status: String,
  val servicePinCodes: List<String>,
  val serviceRadiusKm: Int,
  val etaMinutes: Int?,
  val availableAt: String?,
  val lastHeartbeatAt: String?
)

data class RemoteLabSpecimen(
  val id: String,
  val bookingId: String,
  val barcode: String,
  val specimenType: String,
  val status: String,
  val collectedAt: String
)

data class RemoteLabCollectorAssignment(
  val id: String,
  val bookingId: String,
  val status: String,
  val createdAt: String,
  val trackingStoppedAt: String? = null,
  val collectorName: String? = null,
  val collectorLocationConsent: Boolean = false
)

data class RemoteLabCollectorLocation(
  val latitude: Double,
  val longitude: Double,
  val accuracyM: Double?,
  val recordedAt: String
)

data class RemoteLabCollectorTracking(
  val assignmentId: String,
  val status: String,
  val locationSharing: String,
  val collectorName: String?,
  val location: RemoteLabCollectorLocation?,
  val etaMinutes: Int? = null,
  val patientLocationConsent: Boolean = false,
  val specimens: List<RemoteLabSpecimen> = emptyList()
)

data class RemoteLabEligibleBookingDto(
  val bookingId: String,
  val bookingStatus: String,
  val deliveryMode: String,
  val startDateTime: String,
  val patientCode: String,
  val patientFullName: String,
  val patientMobile: String?,
  val patientCity: String?,
  val patientPincode: String?,
  val serviceAddressLine: String?,
  val serviceTitle: String,
  val sampleStatus: String,
  val sampleBarcode: String?,
  val sampleType: String?,
  val sampleTracking: RemoteLabSampleTrackingDto?,
  val uploadedReportCount: Int
)

/**
 * Android adapter for the same verified-lab sample lifecycle used by the web portal.
 * All writes are sent to the authenticated backend; this class has no local/demo fallback.
 */
class BackendLabWorkflowRepository(
  private val backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance
) {
  suspend fun getEligibleBookings(): BackendApiResult<List<RemoteLabEligibleBookingDto>> {
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/partner/medical-records/eligible-bookings",
      requiresAuth = true,
      responseParser = { response ->
        val payload = response.optJSONObject("data") ?: response
        val items = payload.optJSONArray("items")
        buildList {
          if (items != null) {
            for (index in 0 until items.length()) {
              val item = items.optJSONObject(index) ?: continue
              val trackingJson = item.optJSONObject("sampleTracking")
              add(
                RemoteLabEligibleBookingDto(
                  bookingId = item.optString("bookingId", ""),
                  bookingStatus = item.optString("bookingStatus", ""),
                  deliveryMode = item.optString("deliveryMode", ""),
                  startDateTime = item.optString("startDateTime", ""),
                  patientCode = item.optString("patientCode", ""),
                  patientFullName = item.optString("patientFullName", ""),
                  patientMobile = item.nullableString("patientMobile"),
                  patientCity = item.nullableString("patientCity"),
                  patientPincode = item.nullableString("patientPincode"),
                  serviceAddressLine = item.nullableString("serviceAddressLine"),
                  serviceTitle = item.optString("serviceTitle", ""),
                  sampleStatus = item.optString("sampleStatus", "PENDING_COLLECTION"),
                  sampleBarcode = item.nullableString("sampleBarcode"),
                  sampleType = item.nullableString("sampleType"),
                  sampleTracking = trackingJson?.let(::parseTracking),
                  uploadedReportCount = item.optInt("uploadedReportCount", 0)
                )
              )
            }
          }
        }
      }
    )
  }

  suspend fun updateSampleStatus(
    bookingId: String,
    status: String,
    sampleType: String? = null,
    collectionMode: String,
    collectorName: String? = null,
    collectorMobile: String? = null,
    collectionAddress: String? = null,
    notes: String? = null,
    reason: String? = null
  ): BackendApiResult<RemoteLabSampleTrackingDto> {
    require(bookingId.isNotBlank()) { "bookingId must not be blank" }
    val body = JSONObject().apply {
      put("status", status)
      if (!sampleType.isNullOrBlank()) put("sampleType", sampleType)
      put("collectionMode", collectionMode)
      if (!collectorName.isNullOrBlank()) put("collectorName", collectorName.trim())
      if (!collectorMobile.isNullOrBlank()) put("collectorMobile", collectorMobile.trim())
      if (!collectionAddress.isNullOrBlank()) put("collectionAddress", collectionAddress.trim())
      if (!notes.isNullOrBlank()) put("notes", notes.trim())
      if (!reason.isNullOrBlank()) put("reason", reason.trim())
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/partner/lab-bookings/${bookingId.trim()}/sample-status",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = { response ->
        val payload = response.optJSONObject("data") ?: response
        parseTracking(payload)
      }
    )
  }

  suspend fun uploadLabReport(
    bookingId: String,
    title: String,
    reportDate: String,
    fileName: String,
    mimeType: String,
    fileContentBase64: String,
    notes: String? = null
  ): BackendApiResult<JSONObject> {
    require(bookingId.isNotBlank()) { "bookingId must not be blank" }
    val body = JSONObject().apply {
      put("bookingId", bookingId)
      put("title", title.trim())
      put("reportDate", reportDate)
      put("fileName", fileName)
      put("mimeType", mimeType)
      put("fileContentBase64", fileContentBase64)
      if (!notes.isNullOrBlank()) put("notes", notes.trim())
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/partner/medical-records/lab-reports",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = { response -> response.optJSONObject("data") ?: response }
    )
  }

  suspend fun listMyCollectorAssignments(): BackendApiResult<List<RemoteLabCollectorAssignment>> {
    return backendClient.executeJsonRequest(
      method = "GET", path = "/api/v1/collector/lab-assignments", requiresAuth = true
    ) { json ->
      val items = json.optJSONArray("items") ?: json.optJSONArray("assignments") ?: org.json.JSONArray()
      buildList {
        for (i in 0 until items.length()) {
          val item = items.optJSONObject(i) ?: continue
          add(RemoteLabCollectorAssignment(
            id = item.optString("id"), bookingId = item.optString("bookingId"),
            status = item.optString("status"), createdAt = item.optString("createdAt"),
            trackingStoppedAt = item.nullableString("trackingStoppedAt"),
            collectorLocationConsent = item.optBoolean("collectorLocationConsent", false)
          ))
        }
      }
    }
  }

  suspend fun scanCollectorSpecimenBarcode(assignmentId: String, barcode: String, specimenType: String): BackendApiResult<RemoteLabSpecimen> {
    require(barcode.matches(Regex("^[A-Za-z0-9_-]{6,64}$")))
    require(specimenType in setOf("EDTA", "SERUM", "FLUORIDE", "URINE", "OTHER"))
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/collector/lab-assignments/$assignmentId/specimens/scan",
      requiresAuth = true,
      requestBodyJson = JSONObject().put("barcode", barcode.trim()).put("specimenType", specimenType)
    ) { json ->
      RemoteLabSpecimen(
        id = json.optString("id"),
        bookingId = json.optString("bookingId"),
        barcode = json.optString("barcode"),
        specimenType = json.optString("specimenType"),
        status = json.optString("status"),
        collectedAt = json.optString("collectedAt")
      )
    }
  }

  suspend fun getMyCollectorAvailability(): BackendApiResult<RemoteLabCollectorAvailability> {
    return backendClient.executeJsonRequest(
      method = "GET", path = "/api/v1/collector/availability", requiresAuth = true
    ) { json ->
      val pins = json.optJSONArray("servicePinCodes") ?: org.json.JSONArray()
      RemoteLabCollectorAvailability(
        status = json.optString("status", "OFFLINE"),
        servicePinCodes = buildList { for (i in 0 until pins.length()) add(pins.optString(i)) },
        serviceRadiusKm = json.optInt("serviceRadiusKm", 10),
        etaMinutes = if (json.isNull("etaMinutes")) null else json.optInt("etaMinutes"),
        availableAt = json.nullableString("availableAt"),
        lastHeartbeatAt = json.nullableString("lastHeartbeatAt")
      )
    }
  }

  suspend fun updateMyCollectorAvailability(status: String, servicePinCodes: List<String>, serviceRadiusKm: Int, etaMinutes: Int?): BackendApiResult<RemoteLabCollectorAvailability> {
    require(status in setOf("ONLINE", "BUSY", "OFFLINE"))
    require(servicePinCodes.isNotEmpty() && servicePinCodes.all { it.matches(Regex("^[1-9]\\d{5}$")) })
    val body = JSONObject().apply {
      put("status", status)
      put("servicePinCodes", org.json.JSONArray(servicePinCodes))
      put("serviceRadiusKm", serviceRadiusKm)
      if (etaMinutes != null) put("etaMinutes", etaMinutes)
    }
    return backendClient.executeJsonRequest(
      method = "PUT", path = "/api/v1/collector/availability", requiresAuth = true, requestBodyJson = body
    ) { json ->
      val pins = json.optJSONArray("servicePinCodes") ?: org.json.JSONArray()
      RemoteLabCollectorAvailability(
        status = json.optString("status", "OFFLINE"),
        servicePinCodes = buildList { for (i in 0 until pins.length()) add(pins.optString(i)) },
        serviceRadiusKm = json.optInt("serviceRadiusKm", 10),
        etaMinutes = if (json.isNull("etaMinutes")) null else json.optInt("etaMinutes"),
        availableAt = json.nullableString("availableAt"),
        lastHeartbeatAt = json.nullableString("lastHeartbeatAt")
      )
    }
  }

  suspend fun heartbeatMyCollectorAvailability(): BackendApiResult<Boolean> {
    return backendClient.executeJsonRequest(
      method = "POST", path = "/api/v1/collector/availability/heartbeat", requiresAuth = true
    ) { json -> json.optBoolean("heartbeatAccepted", false) }
  }

  suspend fun respondToCollectorAssignment(assignmentId: String, accept: Boolean): BackendApiResult<Boolean> {
    return backendClient.executeJsonRequest(
      method = "POST", path = "/api/v1/collector/lab-assignments/$assignmentId/respond",
      requiresAuth = true, requestBodyJson = JSONObject().put("accept", accept)
    ) { json -> json.optString("status").isNotBlank() }
  }

  suspend fun updateCollectorAssignmentStatus(assignmentId: String, status: String): BackendApiResult<Boolean> {
    require(status in setOf("EN_ROUTE", "ARRIVED"))
    return backendClient.executeJsonRequest(
      method = "POST", path = "/api/v1/collector/lab-assignments/$assignmentId/status",
      requiresAuth = true, requestBodyJson = JSONObject().put("status", status)
    ) { json -> json.optString("status").isNotBlank() }
  }

  suspend fun verifyCollectorPickupOtp(assignmentId: String, otp: String): BackendApiResult<Boolean> {
    require(otp.matches(Regex("^\\d{4}$")))
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/collector/lab-assignments/$assignmentId/pickup-verification/verify",
      requiresAuth = true,
      requestBodyJson = JSONObject().put("otp", otp)
    ) { json -> json.optString("status") == "SAMPLE_COLLECTED" }
  }

  suspend fun issuePatientPickupOtp(bookingId: String): BackendApiResult<String> {
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/patient/lab-bookings/$bookingId/pickup-verification/issue",
      requiresAuth = true
    ) { json -> json.optString("pickupOtp").takeIf { it.matches(Regex("^\\d{4}$")) } ?: "" }
  }

  suspend fun setCollectorLocationConsent(assignmentId: String, granted: Boolean): BackendApiResult<Boolean> {
    return backendClient.executeJsonRequest(
      method = "POST", path = "/api/v1/collector/lab-assignments/$assignmentId/location-consent",
      requiresAuth = true, requestBodyJson = JSONObject().put("granted", granted)
    ) { json -> json.optString("locationSharing").isNotBlank() }
  }

  suspend fun updateCollectorLocation(assignmentId: String, latitude: Double, longitude: Double, accuracyM: Double?): BackendApiResult<Boolean> {
    val body = JSONObject().apply {
      put("latitude", latitude); put("longitude", longitude); put("consentConfirmed", true)
      if (accuracyM != null && accuracyM.isFinite()) put("accuracyM", accuracyM.coerceIn(0.0, 10000.0))
    }
    return backendClient.executeJsonRequest(
      method = "POST", path = "/api/v1/collector/lab-assignments/$assignmentId/location",
      requiresAuth = true, requestBodyJson = body
    ) { json -> json.optString("recordedAt").isNotBlank() }
  }

  suspend fun getCollectorPatientPickupLocation(assignmentId: String): BackendApiResult<RemoteLabCollectorTracking> {
    return backendClient.executeJsonRequest(
      method = "GET", path = "/api/v1/collector/lab-assignments/$assignmentId/patient-pickup-location",
      requiresAuth = true
    ) { json -> parseCollectorTracking(json) }
  }

  suspend fun setPatientCollectorLocationConsent(bookingId: String, granted: Boolean): BackendApiResult<Boolean> {
    return backendClient.executeJsonRequest(
      method = "POST", path = "/api/v1/patient/lab-bookings/$bookingId/collector-location-consent",
      requiresAuth = true, requestBodyJson = JSONObject().put("granted", granted)
    ) { json -> json.optString("locationSharing").isNotBlank() }
  }

  suspend fun updatePatientPickupLocation(bookingId: String, latitude: Double, longitude: Double, accuracyM: Double?): BackendApiResult<Boolean> {
    val body = JSONObject().apply {
      put("latitude", latitude); put("longitude", longitude); put("consentConfirmed", true)
      if (accuracyM != null && accuracyM.isFinite()) put("accuracyM", accuracyM.coerceIn(0.0, 10000.0))
    }
    return backendClient.executeJsonRequest(
      method = "POST", path = "/api/v1/patient/lab-bookings/$bookingId/collector-pickup-location",
      requiresAuth = true, requestBodyJson = body
    ) { json -> json.optString("recordedAt").isNotBlank() }
  }

  suspend fun getPatientCollectorTracking(bookingId: String): BackendApiResult<RemoteLabCollectorTracking> {
    return backendClient.executeJsonRequest(
      method = "GET", path = "/api/v1/patient/lab-bookings/$bookingId/collector-tracking",
      requiresAuth = true
    ) { json -> parseCollectorTracking(json) }
  }

  suspend fun registerLabCollector(staffMobile: String): BackendApiResult<Boolean> {
    require(staffMobile.matches(Regex("^[6-9]\\d{9}$")))
    return backendClient.executeJsonRequest(
      method = "POST", path = "/api/v1/partner/lab-staff", requiresAuth = true,
      requestBodyJson = JSONObject().put("staffMobile", staffMobile)
    ) { json -> json.optString("id").isNotBlank() }
  }

  suspend fun listLabCollectorRoster(): BackendApiResult<List<RemoteLabCollectorRosterMember>> {
    return backendClient.executeJsonRequest(
      method = "GET", path = "/api/v1/partner/lab-staff", requiresAuth = true
    ) { json ->
      val items = json.optJSONArray("items") ?: json.optJSONArray("staff") ?: org.json.JSONArray()
      buildList {
        for (i in 0 until items.length()) {
          val item = items.optJSONObject(i) ?: continue
          add(RemoteLabCollectorRosterMember(item.optString("id"), item.optString("userId"), item.optString("fullName"), item.optBoolean("isActive"), item.nullableString("approvedAt")))
        }
      }
    }
  }

  suspend fun listLabCollectorAssignments(): BackendApiResult<List<RemoteLabCollectorAssignment>> {
    return backendClient.executeJsonRequest(
      method = "GET", path = "/api/v1/partner/lab-collector-assignments", requiresAuth = true
    ) { json ->
      val items = json.optJSONArray("items") ?: json.optJSONArray("assignments") ?: org.json.JSONArray()
      buildList {
        for (i in 0 until items.length()) {
          val item = items.optJSONObject(i) ?: continue
          add(RemoteLabCollectorAssignment(
            id = item.optString("id"), bookingId = item.optString("bookingId"),
            status = item.optString("status"), createdAt = item.optString("createdAt"),
            trackingStoppedAt = item.nullableString("trackingStoppedAt"),
            collectorName = item.nullableString("collectorName")
          ))
        }
      }
    }
  }

  suspend fun listLabSpecimensForBooking(bookingId: String): BackendApiResult<List<RemoteLabSpecimen>> {
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/partner/lab-bookings/$bookingId/specimens",
      requiresAuth = true
    ) { json ->
      val items = json.optJSONArray("items") ?: json.optJSONArray("data") ?: org.json.JSONArray()
      buildList {
        for (index in 0 until items.length()) {
          val item = items.optJSONObject(index) ?: continue
          add(RemoteLabSpecimen(
            id = item.optString("id"),
            bookingId = bookingId,
            barcode = item.optString("barcode"),
            specimenType = item.optString("specimenType"),
            status = item.optString("status"),
            collectedAt = item.optString("collectedAt")
          ))
        }
      }
    }
  }

  suspend fun assignLabCollector(bookingId: String, staffMembershipId: String): BackendApiResult<Boolean> {
    return backendClient.executeJsonRequest(
      method = "POST", path = "/api/v1/partner/lab-bookings/$bookingId/collector-assignment",
      requiresAuth = true, requestBodyJson = JSONObject().put("staffMembershipId", staffMembershipId)
    ) { json -> json.optString("id").isNotBlank() || json.optString("status").isNotBlank() }
  }

  private fun parseCollectorTracking(json: JSONObject): RemoteLabCollectorTracking {
    val locationJson = json.optJSONObject("location")
    val location = if (locationJson == null || locationJson.isNull("latitude") || locationJson.isNull("longitude")) null else {
      RemoteLabCollectorLocation(
        latitude = locationJson.optDouble("latitude"),
        longitude = locationJson.optDouble("longitude"),
        accuracyM = if (locationJson.isNull("accuracyM")) null else locationJson.optDouble("accuracyM"),
        recordedAt = locationJson.optString("recordedAt")
      )
    }
    return RemoteLabCollectorTracking(
      assignmentId = json.optString("assignmentId"), status = json.optString("status"),
      locationSharing = json.optString("locationSharing", "NOT_AVAILABLE"),
      collectorName = json.nullableString("collectorName"), location = location,
      etaMinutes = if (json.isNull("etaMinutes")) null else json.optInt("etaMinutes"),
      patientLocationConsent = json.optBoolean("patientLocationConsent", false),
      specimens = buildList {
        val items = json.optJSONArray("specimens") ?: org.json.JSONArray()
        for (index in 0 until items.length()) {
          val item = items.optJSONObject(index) ?: continue
          add(RemoteLabSpecimen(
            id = item.optString("id"),
            bookingId = item.optString("bookingId"),
            barcode = item.optString("barcode"),
            specimenType = item.optString("specimenType"),
            status = item.optString("status"),
            collectedAt = item.optString("collectedAt")
          ))
        }
      }
    )
  }

  private fun parseTracking(json: JSONObject): RemoteLabSampleTrackingDto {
    return RemoteLabSampleTrackingDto(
      id = json.optString("id", ""),
      bookingId = json.optString("bookingId", ""),
      sampleBarcode = json.optString("sampleBarcode", ""),
      sampleType = json.optString("sampleType", ""),
      collectionMode = json.optString("collectionMode", ""),
      status = json.optString("status", ""),
      collectorName = json.nullableString("collectorName"),
      collectorMobile = json.nullableString("collectorMobile"),
      collectionAddress = json.nullableString("collectionAddress"),
      collectedAt = json.nullableString("collectedAt"),
      receivedAtLabAt = json.nullableString("receivedAtLabAt"),
      processingStartedAt = json.nullableString("processingStartedAt"),
      reportReadyAt = json.nullableString("reportReadyAt")
    )
  }

  private fun JSONObject.nullableString(key: String): String? {
    if (isNull(key)) return null
    return optString(key).takeIf { it.isNotBlank() && it != "null" }
  }
}
