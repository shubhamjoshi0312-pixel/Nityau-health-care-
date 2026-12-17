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
