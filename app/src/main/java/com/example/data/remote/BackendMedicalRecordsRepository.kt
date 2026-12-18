package com.example.data.remote

import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.nio.charset.StandardCharsets

enum class MedicalRecordCategoryOption(
  val apiCode: String,
  val labelEn: String,
  val labelHi: String
) {
  PRESCRIPTION("PRESCRIPTION", "Doctor Prescription", "डॉक्टर का पर्चा (Prescription)"),
  LAB_REPORT("LAB_REPORT", "Pathology Lab Report", "पैथोलॉजी लैब रिपोर्ट (Lab Report)"),
  DIAGNOSTIC_REPORT("DIAGNOSTIC_REPORT", "Diagnostic Report", "डायग्नोस्टिक जांच (Diagnostic)"),
  IMAGING_SCAN("IMAGING_SCAN", "X-Ray / Ultrasound / Scan", "एक्स-रे / स्कैन (Imaging)"),
  DISCHARGE_SUMMARY("DISCHARGE_SUMMARY", "Discharge Summary", "डिस्चार्ज समरी (Discharge)"),
  VACCINATION_RECORD("VACCINATION_RECORD", "Vaccination Record", "टीकाकरण रिकॉर्ड (Vaccination)"),
  OTHER("OTHER", "Other Medical Document", "अन्य स्वास्थ्य दस्तावेज़ (Other)");

  companion object {
    fun fromApiCode(code: String?): MedicalRecordCategoryOption =
      entries.firstOrNull { it.apiCode.equals(code?.trim(), ignoreCase = true) } ?: OTHER
  }


}

data class RemoteMedicalDocumentShare(
  val id: String,
  val documentId: String,
  val documentTitle: String,
  val recipientPartnerProfileId: String,
  val recipientDisplayName: String,
  val recipientCategory: String,
  val purpose: String,
  val status: String,
  val expiresAt: String,
  val revokedAt: String?,
  val accessCount: Int,
  val lastAccessedAt: String?,
  val createdAt: String
)

data class RemoteMedicalDocumentAccessLog(
  val id: String,
  val documentId: String,
  val documentTitle: String,
  val shareId: String?,
  val accessorUserId: String,
  val accessorRole: String,
  val accessorName: String?,
  val actionType: String,
  val createdAt: String
)

data class RemoteLabSampleEvent(
  val status: String,
  val timestamp: String,
  val actorUserId: String,
  val barcode: String,
  val sampleType: String,
  val reason: String? = null,
  val notes: String? = null
)

data class RemoteLabSampleTracking(
  val id: String,
  val marketplaceBookingId: String,
  val patientId: String,
  val partnerProfileId: String,
  val sampleType: String,
  val sampleBarcode: String,
  val status: String,
  val collectedAt: String?,
  val receivedAtLabAt: String?,
  val processingStartedAt: String?,
  val reportReadyAt: String?,
  val recollectionRequestedAt: String?,
  val rejectedAt: String?,
  val statusReason: String?,
  val collectorName: String?,
  val notes: String?,
  val eventHistory: List<RemoteLabSampleEvent>,
  val updatedAt: String,
  val collectorPhone: String? = null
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
  val patientLocationConsent: Boolean = false
)

data class RemoteLabDashboardSummary(
  val totalBookings: Int = 0,
  val newBookingsCount: Int = 0,
  val acceptedBookingsCount: Int = 0,
  val inProgressBookingsCount: Int = 0,
  val completedBookingsCount: Int = 0,
  val samplesInProcessingCount: Int = 0,
  val reportsReadyCount: Int = 0,
  val recollectionOrRejectedCount: Int = 0
)

data class RemoteLabPayoutSummary(
  val payoutMode: String = "UPI_VPA_ONLY",
  val verifiedUpiVpaMasked: String? = null,
  val hasVerifiedUpiAccount: Boolean = false,
  val totalCompletedBookingsCount: Int = 0,
  val totalEarnedNetPaise: Long = 0L,
  val totalPaidOutNetPaise: Long = 0L,
  val pendingPayoutNetPaise: Long = 0L
)

data class RemoteMedicalDocument(
  val id: String,
  val patientId: String,
  val patientUserId: String,
  val sourceType: String,
  val marketplaceBookingId: String?,
  val partnerProfileId: String?,
  val partnerDisplayName: String?,
  val title: String,
  val category: String,
  val hospitalOrLabName: String?,
  val doctorName: String?,
  val reportDate: String,
  val notes: String?,
  val originalFileName: String,
  val safeFileName: String,
  val mimeType: String,
  val fileSizeBytes: Int,
  val checksumSha256: String,
  val storageProvider: String,
  val status: String,
  val isLabVerifiedReport: Boolean,
  val canPatientDelete: Boolean,
  val activeShareCount: Int,
  val shares: List<RemoteMedicalDocumentShare>,
  val accessLogs: List<RemoteMedicalDocumentAccessLog>,
  val createdAt: String,
  val patientCode: String? = null,
  val patientFullName: String? = null,
  val sampleStatus: String? = null,
  val sampleBarcode: String? = null,
  val sampleType: String? = null,
  val sampleEventHistory: List<RemoteLabSampleEvent> = emptyList()
)

data class RemotePatientMedicalRecordsOverview(
  val patientId: String,
  val storageReady: Boolean,
  val storageStatus: String,
  val totalCount: Int,
  val patientUploadedCount: Int,
  val labReportCount: Int,
  val items: List<RemoteMedicalDocument>,
  val sampleTrackings: List<RemoteLabSampleTracking> = emptyList()
)

data class RemoteVerifiedHealthcareProvider(
  val partnerProfileId: String,
  val userId: String,
  val displayName: String,
  val partnerCategory: String,
  val qualificationSummary: String,
  val serviceCity: String,
  val licenseAuthority: String,
  val licenseNumberMasked: String
)

data class RemotePatientSharesAndLogsOverview(
  val shares: List<RemoteMedicalDocumentShare>,
  val accessLogs: List<RemoteMedicalDocumentAccessLog>
)

data class RemoteDownloadedMedicalFile(
  val document: RemoteMedicalDocument,
  val fileName: String,
  val mimeType: String,
  val fileSizeBytes: Int,
  val checksumSha256: String,
  val fileContentBase64: String
)

data class RemoteLabEligibleBooking(
  val bookingId: String,
  val bookingReference: String = "",
  val bookingStatus: String,
  val deliveryMode: String,
  val startDateTime: String,
  val patientInternalId: String,
  val patientId: String = "",
  val patientCode: String,
  val patientFullName: String,
  val serviceTitle: String,
  val serviceCode: String,
  val totalPayablePaise: Long = 0L,
  val partnerNetPayoutPaise: Long = 0L,
  val uploadedReportCount: Int,
  val sampleTracking: RemoteLabSampleTracking? = null,
  val latestSampleStatus: String? = null,
  val latestSampleBarcode: String? = null,
  val latestSampleType: String? = null,
  val latestReportStatus: String = "PENDING_UPLOAD"
)

data class RemoteLabDashboardOverview(
  val summary: RemoteLabDashboardSummary,
  val payoutSummary: RemoteLabPayoutSummary,
  val items: List<RemoteLabEligibleBooking>
)

data class RemoteSharedWithProviderRecord(
  val shareId: String,
  val documentId: String,
  val patientCode: String,
  val patientFullName: String,
  val title: String,
  val category: String,
  val sourceType: String,
  val hospitalOrLabName: String?,
  val doctorName: String?,
  val reportDate: String,
  val safeFileName: String,
  val mimeType: String,
  val fileSizeBytes: Int,
  val purpose: String,
  val expiresAt: String,
  val accessCount: Int,
  val sharedAt: String
)

class BackendMedicalRecordsRepository(
  private val backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance
) {
  companion object {
    fun formatFileSize(bytes: Int): String {
      if (bytes < 1024) return "$bytes B"
      if (bytes < 1024 * 1024) return String.format(java.util.Locale.US, "%.1f KB", bytes / 1024.0)
      return String.format(java.util.Locale.US, "%.2f MB", bytes / (1024.0 * 1024.0))
    }

    internal fun parseSampleEvent(json: JSONObject): RemoteLabSampleEvent {
      return RemoteLabSampleEvent(
        status = json.optString("status", "SAMPLE_COLLECTED"),
        timestamp = json.optString("timestamp"),
        actorUserId = json.optString("actorUserId"),
        barcode = json.optString("barcode"),
        sampleType = json.optString("sampleType", "BLOOD"),
        reason = json.optString("reason").takeIf { it.isNotBlank() && it != "null" },
        notes = json.optString("notes").takeIf { it.isNotBlank() && it != "null" }
      )
    }

    internal fun parseSampleTracking(json: JSONObject): RemoteLabSampleTracking {
      val eventsArr = json.optJSONArray("eventHistory") ?: JSONArray()
      val events = buildList {
        for (i in 0 until eventsArr.length()) {
          eventsArr.optJSONObject(i)?.let { add(parseSampleEvent(it)) }
        }
      }
      return RemoteLabSampleTracking(
        id = json.optString("id"),
        marketplaceBookingId = json.optString("marketplaceBookingId"),
        patientId = json.optString("patientId"),
        partnerProfileId = json.optString("partnerProfileId"),
        sampleType = json.optString("sampleType", "BLOOD"),
        sampleBarcode = json.optString("sampleBarcode"),
        status = json.optString("status", "SAMPLE_COLLECTED"),
        collectedAt = json.optString("collectedAt").takeIf { it.isNotBlank() && it != "null" },
        receivedAtLabAt = json.optString("receivedAtLabAt").takeIf { it.isNotBlank() && it != "null" },
        processingStartedAt = json.optString("processingStartedAt").takeIf { it.isNotBlank() && it != "null" },
        reportReadyAt = json.optString("reportReadyAt").takeIf { it.isNotBlank() && it != "null" },
        recollectionRequestedAt = json.optString("recollectionRequestedAt").takeIf { it.isNotBlank() && it != "null" },
        rejectedAt = json.optString("rejectedAt").takeIf { it.isNotBlank() && it != "null" },
        statusReason = json.optString("statusReason").takeIf { it.isNotBlank() && it != "null" },
        collectorName = json.optString("collectorName").takeIf { it.isNotBlank() && it != "null" },
        notes = json.optString("notes").takeIf { it.isNotBlank() && it != "null" },
        eventHistory = events,
        updatedAt = json.optString("updatedAt"),
        collectorPhone = json.optString("collectorPhone").takeIf { it.isNotBlank() && it != "null" }
      )
    }

    internal fun parseShare(json: JSONObject): RemoteMedicalDocumentShare {
      return RemoteMedicalDocumentShare(
        id = json.optString("id"),
        documentId = json.optString("documentId"),
        documentTitle = json.optString("documentTitle", "Medical Document"),
        recipientPartnerProfileId = json.optString("recipientPartnerProfileId"),
        recipientDisplayName = json.optString("recipientDisplayName"),
        recipientCategory = json.optString("recipientCategory"),
        purpose = json.optString("purpose"),
        status = json.optString("status", "ACTIVE"),
        expiresAt = json.optString("expiresAt"),
        revokedAt = json.optString("revokedAt").takeIf { it.isNotBlank() && it != "null" },
        accessCount = json.optInt("accessCount", 0),
        lastAccessedAt = json.optString("lastAccessedAt").takeIf { it.isNotBlank() && it != "null" },
        createdAt = json.optString("createdAt")
      )
    }

    internal fun parseAccessLog(json: JSONObject): RemoteMedicalDocumentAccessLog {
      return RemoteMedicalDocumentAccessLog(
        id = json.optString("id"),
        documentId = json.optString("documentId"),
        documentTitle = json.optString("documentTitle", "Medical Document"),
        shareId = json.optString("shareId").takeIf { it.isNotBlank() && it != "null" },
        accessorUserId = json.optString("accessorUserId"),
        accessorRole = json.optString("accessorRole"),
        accessorName = json.optString("accessorName").takeIf { it.isNotBlank() && it != "null" },
        actionType = json.optString("actionType"),
        createdAt = json.optString("createdAt")
      )
    }

    internal fun parseDocument(json: JSONObject): RemoteMedicalDocument {
      val sharesArr = json.optJSONArray("shares") ?: JSONArray()
      val sharesList = buildList {
        for (i in 0 until sharesArr.length()) {
          sharesArr.optJSONObject(i)?.let { add(parseShare(it)) }
        }
      }
      val logsArr = json.optJSONArray("accessLogs") ?: JSONArray()
      val logsList = buildList {
        for (i in 0 until logsArr.length()) {
          logsArr.optJSONObject(i)?.let { add(parseAccessLog(it)) }
        }
      }
      val sampleEventsArr = json.optJSONArray("sampleEventHistory") ?: JSONArray()
      val sampleEventsList = buildList {
        for (i in 0 until sampleEventsArr.length()) {
          sampleEventsArr.optJSONObject(i)?.let { add(parseSampleEvent(it)) }
        }
      }
      return RemoteMedicalDocument(
        id = json.optString("id"),
        patientId = json.optString("patientId"),
        patientUserId = json.optString("patientUserId"),
        sourceType = json.optString("sourceType", "PATIENT_UPLOADED"),
        marketplaceBookingId = json.optString("marketplaceBookingId").takeIf { it.isNotBlank() && it != "null" },
        partnerProfileId = json.optString("partnerProfileId").takeIf { it.isNotBlank() && it != "null" },
        partnerDisplayName = json.optString("partnerDisplayName").takeIf { it.isNotBlank() && it != "null" },
        title = json.optString("title"),
        category = json.optString("category", "OTHER"),
        hospitalOrLabName = json.optString("hospitalOrLabName").takeIf { it.isNotBlank() && it != "null" },
        doctorName = json.optString("doctorName").takeIf { it.isNotBlank() && it != "null" },
        reportDate = json.optString("reportDate"),
        notes = json.optString("notes").takeIf { it.isNotBlank() && it != "null" },
        originalFileName = json.optString("originalFileName"),
        safeFileName = json.optString("safeFileName"),
        mimeType = json.optString("mimeType", "application/pdf"),
        fileSizeBytes = json.optInt("fileSizeBytes", 0),
        checksumSha256 = json.optString("checksumSha256"),
        storageProvider = json.optString("storageProvider", "GOOGLE_DRIVE"),
        status = json.optString("status", "ACTIVE"),
        isLabVerifiedReport = json.optBoolean("isLabVerifiedReport", false),
        canPatientDelete = json.optBoolean("canPatientDelete", true),
        activeShareCount = json.optInt("activeShareCount", 0),
        shares = sharesList,
        accessLogs = logsList,
        createdAt = json.optString("createdAt"),
        patientCode = json.optString("patientCode").takeIf { it.isNotBlank() && it != "null" },
        patientFullName = json.optString("patientFullName").takeIf { it.isNotBlank() && it != "null" },
        sampleStatus = json.optString("sampleStatus").takeIf { it.isNotBlank() && it != "null" },
        sampleBarcode = json.optString("sampleBarcode").takeIf { it.isNotBlank() && it != "null" },
        sampleType = json.optString("sampleType").takeIf { it.isNotBlank() && it != "null" },
        sampleEventHistory = sampleEventsList
      )
    }
  }

  private fun encodeParam(v: String): String =
    URLEncoder.encode(v.trim(), StandardCharsets.UTF_8.name())

  suspend fun listMyMedicalRecords(
    category: String? = null,
    sourceType: String? = null,
    fromDate: String? = null,
    toDate: String? = null,
    search: String? = null
  ): BackendApiResult<RemotePatientMedicalRecordsOverview> {
    val queryParts = mutableListOf<String>()
    if (!category.isNullOrBlank()) queryParts.add("category=${encodeParam(category)}")
    if (!sourceType.isNullOrBlank()) queryParts.add("sourceType=${encodeParam(sourceType)}")
    if (!fromDate.isNullOrBlank()) queryParts.add("fromDate=${encodeParam(fromDate)}")
    if (!toDate.isNullOrBlank()) queryParts.add("toDate=${encodeParam(toDate)}")
    if (!search.isNullOrBlank()) queryParts.add("search=${encodeParam(search)}")
    val qs = if (queryParts.isEmpty()) "" else "?${queryParts.joinToString("&")}"

    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/patient/medical-records$qs",
      requiresAuth = true
    ) { data ->
      val itemsArr = data.optJSONArray("items") ?: JSONArray()
      val items = buildList {
        for (i in 0 until itemsArr.length()) {
          itemsArr.optJSONObject(i)?.let { add(parseDocument(it)) }
        }
      }
      val sampleTrackingsArr = data.optJSONArray("sampleTrackings") ?: JSONArray()
      val sampleTrackings = buildList {
        for (i in 0 until sampleTrackingsArr.length()) {
          sampleTrackingsArr.optJSONObject(i)?.let { add(parseSampleTracking(it)) }
        }
      }
      RemotePatientMedicalRecordsOverview(
        patientId = data.optString("patientId"),
        storageReady = data.optBoolean("storageReady", false),
        storageStatus = data.optString("storageStatus", "DISCONNECTED"),
        totalCount = data.optInt("totalCount", items.size),
        patientUploadedCount = data.optInt("patientUploadedCount", 0),
        labReportCount = data.optInt("labReportCount", 0),
        items = items,
        sampleTrackings = sampleTrackings
      )
    }
  }

  suspend fun uploadPatientMedicalRecord(
    title: String,
    category: String,
    hospitalOrLabName: String?,
    doctorName: String?,
    reportDate: String,
    notes: String?,
    fileName: String,
    mimeType: String,
    fileContentBase64: String,
    grantCareRecordConsent: Boolean = true
  ): BackendApiResult<RemoteMedicalDocument> {
    val payload = JSONObject().apply {
      put("title", title.trim())
      put("category", category.trim())
      if (!hospitalOrLabName.isNullOrBlank()) put("hospitalOrLabName", hospitalOrLabName.trim())
      if (!doctorName.isNullOrBlank()) put("doctorName", doctorName.trim())
      put("reportDate", reportDate.trim())
      if (!notes.isNullOrBlank()) put("notes", notes.trim())
      put("fileName", fileName.trim())
      put("mimeType", mimeType.trim())
      put("fileContentBase64", fileContentBase64.trim())
      put("grantCareRecordConsent", grantCareRecordConsent)
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/patient/medical-records",
      requiresAuth = true,
      requestBodyJson = payload
    ) { data ->
      parseDocument(data)
    }
  }

  suspend fun getPatientMedicalRecordDetail(
    documentId: String
  ): BackendApiResult<RemoteMedicalDocument> {
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/patient/medical-records/${encodeParam(documentId)}",
      requiresAuth = true
    ) { data ->
      parseDocument(data)
    }
  }

  suspend fun downloadPatientMedicalRecord(
    documentId: String
  ): BackendApiResult<RemoteDownloadedMedicalFile> {
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/patient/medical-records/${encodeParam(documentId)}/download",
      requiresAuth = true
    ) { data ->
      val docJson = data.optJSONObject("document") ?: JSONObject()
      RemoteDownloadedMedicalFile(
        document = parseDocument(docJson),
        fileName = data.optString("fileName", "medical_report.pdf"),
        mimeType = data.optString("mimeType", "application/pdf"),
        fileSizeBytes = data.optInt("fileSizeBytes", 0),
        checksumSha256 = data.optString("checksumSha256"),
        fileContentBase64 = data.optString("fileContentBase64")
      )
    }
  }

  suspend fun deletePatientMedicalRecord(
    documentId: String
  ): BackendApiResult<String> {
    return backendClient.executeJsonRequest(
      method = "DELETE",
      path = "/api/v1/patient/medical-records/${encodeParam(documentId)}",
      requiresAuth = true
    ) { data ->
      data.optString("status", "DELETED")
    }
  }

  suspend fun listVerifiedProvidersForSharing(): BackendApiResult<List<RemoteVerifiedHealthcareProvider>> {
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/patient/medical-records/providers/verified",
      requiresAuth = true
    ) { data ->
      val itemsArr = data.optJSONArray("items") ?: JSONArray()
      buildList {
        for (i in 0 until itemsArr.length()) {
          itemsArr.optJSONObject(i)?.let { p ->
            add(
              RemoteVerifiedHealthcareProvider(
                partnerProfileId = p.optString("partnerProfileId"),
                userId = p.optString("userId"),
                displayName = p.optString("displayName"),
                partnerCategory = p.optString("partnerCategory"),
                qualificationSummary = p.optString("qualificationSummary"),
                serviceCity = p.optString("serviceCity"),
                licenseAuthority = p.optString("licenseAuthority"),
                licenseNumberMasked = p.optString("licenseNumberMasked")
              )
            )
          }
        }
      }
    }
  }

  suspend fun shareMedicalDocument(
    documentId: String,
    recipientPartnerProfileId: String,
    purpose: String,
    expiresInHours: Int = 72,
    explicitConsentConfirmed: Boolean = true
  ): BackendApiResult<RemoteMedicalDocumentShare> {
    val payload = JSONObject().apply {
      put("recipientPartnerProfileId", recipientPartnerProfileId.trim())
      put("purpose", purpose.trim())
      put("expiresInHours", expiresInHours)
      put("explicitConsentConfirmed", explicitConsentConfirmed)
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/patient/medical-records/${encodeParam(documentId)}/shares",
      requiresAuth = true,
      requestBodyJson = payload
    ) { data ->
      parseShare(data)
    }
  }

  suspend fun listMySharesAndAccessHistory(): BackendApiResult<RemotePatientSharesAndLogsOverview> {
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/patient/medical-records/shares",
      requiresAuth = true
    ) { data ->
      val sharesArr = data.optJSONArray("shares") ?: JSONArray()
      val logsArr = data.optJSONArray("accessLogs") ?: JSONArray()
      RemotePatientSharesAndLogsOverview(
        shares = buildList {
          for (i in 0 until sharesArr.length()) {
            sharesArr.optJSONObject(i)?.let { add(parseShare(it)) }
          }
        },
        accessLogs = buildList {
          for (i in 0 until logsArr.length()) {
            logsArr.optJSONObject(i)?.let { add(parseAccessLog(it)) }
          }
        }
      )
    }
  }

  suspend fun revokeMedicalDocumentShare(
    shareId: String
  ): BackendApiResult<String> {
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/patient/medical-records/shares/${encodeParam(shareId)}/revoke",
      requiresAuth = true,
      requestBodyJson = JSONObject()
    ) { data ->
      data.optString("status", "REVOKED")
    }
  }

  private fun parseLabEligibleBooking(b: JSONObject): RemoteLabEligibleBooking {
    val trackingJson = b.optJSONObject("sampleTracking")
    val parsedTracking = trackingJson?.let { parseSampleTracking(it) }
    return RemoteLabEligibleBooking(
      bookingId = b.optString("bookingId"),
      bookingReference = b.optString("bookingReference", b.optString("bookingId").take(8).uppercase()),
      bookingStatus = b.optString("bookingStatus"),
      deliveryMode = b.optString("deliveryMode"),
      startDateTime = b.optString("startDateTime"),
      patientInternalId = b.optString("patientInternalId"),
      patientId = b.optString("patientId", b.optString("patientInternalId")),
      patientCode = b.optString("patientCode"),
      patientFullName = b.optString("patientFullName"),
      serviceTitle = b.optString("serviceTitle"),
      serviceCode = b.optString("serviceCode"),
      totalPayablePaise = b.optLong("totalPayablePaise", 0L),
      partnerNetPayoutPaise = b.optLong("partnerNetPayoutPaise", 0L),
      uploadedReportCount = b.optInt("uploadedReportCount", 0),
      sampleTracking = parsedTracking,
      latestSampleStatus = b.optString("latestSampleStatus").takeIf { it.isNotBlank() && it != "null" } ?: parsedTracking?.status,
      latestSampleBarcode = b.optString("latestSampleBarcode").takeIf { it.isNotBlank() && it != "null" } ?: parsedTracking?.sampleBarcode,
      latestSampleType = b.optString("latestSampleType").takeIf { it.isNotBlank() && it != "null" } ?: parsedTracking?.sampleType,
      latestReportStatus = b.optString("latestReportStatus", if (b.optInt("uploadedReportCount", 0) > 0) "REPORT_READY" else "PENDING_UPLOAD")
    )
  }

  suspend fun getLabDashboardOverview(
    bookingStatus: String? = null,
    sampleStatus: String? = null,
    search: String? = null
  ): BackendApiResult<RemoteLabDashboardOverview> {
    val queryParts = mutableListOf<String>()
    if (!bookingStatus.isNullOrBlank()) queryParts.add("bookingStatus=${encodeParam(bookingStatus)}")
    if (!sampleStatus.isNullOrBlank()) queryParts.add("sampleStatus=${encodeParam(sampleStatus)}")
    if (!search.isNullOrBlank()) queryParts.add("search=${encodeParam(search)}")
    val qs = if (queryParts.isEmpty()) "" else "?${queryParts.joinToString("&")}"

    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/partner/lab-dashboard/overview$qs",
      requiresAuth = true
    ) { data ->
      val summaryJson = data.optJSONObject("summary") ?: JSONObject()
      val payoutJson = data.optJSONObject("payoutSummary") ?: JSONObject()
      val itemsArr = data.optJSONArray("items") ?: JSONArray()
      val items = buildList {
        for (i in 0 until itemsArr.length()) {
          itemsArr.optJSONObject(i)?.let { add(parseLabEligibleBooking(it)) }
        }
      }
      RemoteLabDashboardOverview(
        summary = RemoteLabDashboardSummary(
          totalBookings = summaryJson.optInt("totalBookings", items.size),
          newBookingsCount = summaryJson.optInt("newBookingsCount", 0),
          acceptedBookingsCount = summaryJson.optInt("acceptedBookingsCount", 0),
          inProgressBookingsCount = summaryJson.optInt("inProgressBookingsCount", 0),
          completedBookingsCount = summaryJson.optInt("completedBookingsCount", 0),
          samplesInProcessingCount = summaryJson.optInt("samplesInProcessingCount", 0),
          reportsReadyCount = summaryJson.optInt("reportsReadyCount", 0),
          recollectionOrRejectedCount = summaryJson.optInt("recollectionOrRejectedCount", 0)
        ),
        payoutSummary = RemoteLabPayoutSummary(
          payoutMode = payoutJson.optString("payoutMode", "UPI_VPA_ONLY"),
          verifiedUpiVpaMasked = payoutJson.optString("verifiedUpiVpaMasked").takeIf { it.isNotBlank() && it != "null" },
          hasVerifiedUpiAccount = payoutJson.optBoolean("hasVerifiedUpiAccount", false),
          totalCompletedBookingsCount = payoutJson.optInt("totalCompletedBookingsCount", 0),
          totalEarnedNetPaise = payoutJson.optLong("totalEarnedNetPaise", 0L),
          totalPaidOutNetPaise = payoutJson.optLong("totalPaidOutNetPaise", 0L),
          pendingPayoutNetPaise = payoutJson.optLong("pendingPayoutNetPaise", 0L)
        ),
        items = items
      )
    }
  }

  suspend fun listLabEligibleBookings(): BackendApiResult<List<RemoteLabEligibleBooking>> {
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/partner/medical-records/eligible-bookings",
      requiresAuth = true
    ) { data ->
      val itemsArr = data.optJSONArray("items") ?: JSONArray()
      buildList {
        for (i in 0 until itemsArr.length()) {
          itemsArr.optJSONObject(i)?.let { b ->
            add(parseLabEligibleBooking(b))
          }
        }
      }
    }
  }

  suspend fun updateLabSampleStatus(
    bookingId: String,
    sampleType: String,
    sampleBarcode: String,
    status: String,
    reason: String? = null,
    collectorName: String? = null,
    notes: String? = null,
    collectorPhone: String? = null
  ): BackendApiResult<RemoteLabSampleTracking> {
    val payload = JSONObject().apply {
      put("sampleType", sampleType.trim().uppercase())
      put("sampleBarcode", sampleBarcode.trim().uppercase())
      put("status", status.trim().uppercase())
      if (!reason.isNullOrBlank()) put("reason", reason.trim())
      if (!collectorName.isNullOrBlank()) put("collectorName", collectorName.trim())
      if (!collectorPhone.isNullOrBlank()) put("collectorPhone", collectorPhone.trim())
      if (!notes.isNullOrBlank()) put("notes", notes.trim())
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/partner/lab-bookings/${encodeParam(bookingId)}/sample-status",
      requiresAuth = true,
      requestBodyJson = payload
    ) { data ->
      val trackingJson = data.optJSONObject("sampleTracking") ?: data
      parseSampleTracking(trackingJson)
    }
  }

  suspend fun listLabUploadedReports(): BackendApiResult<List<RemoteMedicalDocument>> {
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/partner/medical-records/lab-reports",
      requiresAuth = true
    ) { data ->
      val itemsArr = data.optJSONArray("items") ?: JSONArray()
      buildList {
        for (i in 0 until itemsArr.length()) {
          itemsArr.optJSONObject(i)?.let { add(parseDocument(it)) }
        }
      }
    }
  }

  suspend fun uploadLabReport(
    bookingId: String,
    title: String,
    doctorName: String?,
    reportDate: String,
    notes: String?,
    fileName: String,
    mimeType: String,
    fileContentBase64: String,
    sampleBarcode: String? = null,
    sampleType: String? = null,
    replaceExisting: Boolean = false
  ): BackendApiResult<RemoteMedicalDocument> {
    val payload = JSONObject().apply {
      put("bookingId", bookingId.trim())
      put("title", title.trim())
      if (!doctorName.isNullOrBlank()) put("doctorName", doctorName.trim())
      put("reportDate", reportDate.trim())
      if (!notes.isNullOrBlank()) put("notes", notes.trim())
      put("fileName", fileName.trim())
      put("mimeType", mimeType.trim())
      put("fileContentBase64", fileContentBase64.trim())
      if (!sampleBarcode.isNullOrBlank()) put("sampleBarcode", sampleBarcode.trim().uppercase())
      if (!sampleType.isNullOrBlank()) put("sampleType", sampleType.trim().uppercase())
      put("replaceExisting", replaceExisting)
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/partner/medical-records/lab-reports",
      requiresAuth = true,
      requestBodyJson = payload
    ) { data ->
      parseDocument(data)
    }
  }

  suspend fun listSharedWithMeAsProvider(): BackendApiResult<List<RemoteSharedWithProviderRecord>> {
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/partner/medical-records/shared-with-me",
      requiresAuth = true
    ) { data ->
      val itemsArr = data.optJSONArray("items") ?: JSONArray()
      buildList {
        for (i in 0 until itemsArr.length()) {
          itemsArr.optJSONObject(i)?.let { item ->
            add(
              RemoteSharedWithProviderRecord(
                shareId = item.optString("shareId"),
                documentId = item.optString("documentId"),
                patientCode = item.optString("patientCode"),
                patientFullName = item.optString("patientFullName"),
                title = item.optString("title"),
                category = item.optString("category"),
                sourceType = item.optString("sourceType"),
                hospitalOrLabName = item.optString("hospitalOrLabName").takeIf { it.isNotBlank() && it != "null" },
                doctorName = item.optString("doctorName").takeIf { it.isNotBlank() && it != "null" },
                reportDate = item.optString("reportDate"),
                safeFileName = item.optString("safeFileName"),
                mimeType = item.optString("mimeType"),
                fileSizeBytes = item.optInt("fileSizeBytes", 0),
                purpose = item.optString("purpose"),
                expiresAt = item.optString("expiresAt"),
                accessCount = item.optInt("accessCount", 0),
                sharedAt = item.optString("sharedAt")
              )
            )
          }
        }
      }
    }
  }

  suspend fun downloadSharedWithMeAsProvider(
    shareId: String
  ): BackendApiResult<RemoteDownloadedMedicalFile> {
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/partner/medical-records/shared-with-me/${encodeParam(shareId)}/download",
      requiresAuth = true
    ) { data ->
      val docJson = data.optJSONObject("document") ?: JSONObject()
      RemoteDownloadedMedicalFile(
        document = parseDocument(docJson),
        fileName = data.optString("fileName", "shared_medical_report.pdf"),
        mimeType = data.optString("mimeType", "application/pdf"),
        fileSizeBytes = data.optInt("fileSizeBytes", 0),
        checksumSha256 = data.optString("checksumSha256"),
        fileContentBase64 = data.optString("fileContentBase64")
      )
    }
  }

  suspend fun listMyCollectorAssignments(): BackendApiResult<List<RemoteLabCollectorAssignment>> {
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/collector/lab-assignments",
      requiresAuth = true
    ) { json ->
      val items = json.optJSONArray("items") ?: json.optJSONArray("assignments") ?: JSONArray()
      buildList {
        for (i in 0 until items.length()) {
          val item = items.optJSONObject(i) ?: continue
          add(RemoteLabCollectorAssignment(
            id = item.optString("id"),
            bookingId = item.optString("bookingId"),
            status = item.optString("status"),
            createdAt = item.optString("createdAt"),
            trackingStoppedAt = item.optString("trackingStoppedAt").takeIf { it.isNotBlank() && it != "null" },
            collectorLocationConsent = item.optBoolean("collectorLocationConsent", false)
          ))
        }
      }
    }
  }

  suspend fun respondToCollectorAssignment(assignmentId: String, accept: Boolean): BackendApiResult<Boolean> {
    val body = JSONObject().put("accept", accept)
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/collector/lab-assignments/${encodeParam(assignmentId)}/respond",
      requiresAuth = true,
      requestBodyJson = body
    ) { json -> json.optString("status").isNotBlank() }
  }

  suspend fun updateCollectorAssignmentStatus(assignmentId: String, status: String): BackendApiResult<Boolean> {
    require(status in setOf("EN_ROUTE", "ARRIVED", "SAMPLE_COLLECTED"))
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/collector/lab-assignments/${encodeParam(assignmentId)}/status",
      requiresAuth = true,
      requestBodyJson = JSONObject().put("status", status)
    ) { json -> json.optString("status").isNotBlank() }
  }

  suspend fun setCollectorLocationConsent(assignmentId: String, granted: Boolean): BackendApiResult<Boolean> {
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/collector/lab-assignments/${encodeParam(assignmentId)}/location-consent",
      requiresAuth = true,
      requestBodyJson = JSONObject().put("granted", granted)
    ) { json -> json.optString("locationSharing").isNotBlank() }
  }

  suspend fun updateCollectorLocation(assignmentId: String, latitude: Double, longitude: Double, accuracyM: Double?): BackendApiResult<Boolean> {
    val body = JSONObject().apply {
      put("latitude", latitude); put("longitude", longitude); put("consentConfirmed", true)
      if (accuracyM != null && accuracyM.isFinite()) put("accuracyM", accuracyM.coerceIn(0.0, 10000.0))
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/collector/lab-assignments/${encodeParam(assignmentId)}/location",
      requiresAuth = true,
      requestBodyJson = body
    ) { json -> json.optString("recordedAt").isNotBlank() }
  }

  suspend fun getCollectorPatientPickupLocation(assignmentId: String): BackendApiResult<RemoteLabCollectorTracking> {
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/collector/lab-assignments/${encodeParam(assignmentId)}/patient-pickup-location",
      requiresAuth = true
    ) { json -> parseCollectorTracking(json) }
  }

  suspend fun setPatientCollectorLocationConsent(bookingId: String, granted: Boolean): BackendApiResult<Boolean> {
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/patient/lab-bookings/${encodeParam(bookingId)}/collector-location-consent",
      requiresAuth = true,
      requestBodyJson = JSONObject().put("granted", granted)
    ) { json -> json.optString("locationSharing").isNotBlank() }
  }

  suspend fun updatePatientPickupLocation(bookingId: String, latitude: Double, longitude: Double, accuracyM: Double?): BackendApiResult<Boolean> {
    val body = JSONObject().apply {
      put("latitude", latitude); put("longitude", longitude); put("consentConfirmed", true)
      if (accuracyM != null && accuracyM.isFinite()) put("accuracyM", accuracyM.coerceIn(0.0, 10000.0))
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/patient/lab-bookings/${encodeParam(bookingId)}/collector-pickup-location",
      requiresAuth = true,
      requestBodyJson = body
    ) { json -> json.optString("recordedAt").isNotBlank() }
  }

  suspend fun getPatientCollectorTracking(bookingId: String): BackendApiResult<RemoteLabCollectorTracking> {
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/patient/lab-bookings/${encodeParam(bookingId)}/collector-tracking",
      requiresAuth = true
    ) { json -> parseCollectorTracking(json) }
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
      assignmentId = json.optString("assignmentId"),
      status = json.optString("status"),
      locationSharing = json.optString("locationSharing", "NOT_AVAILABLE"),
      collectorName = json.optString("collectorName").takeIf { it.isNotBlank() && it != "null" },
      location = location,
      etaMinutes = if (json.isNull("etaMinutes")) null else json.optInt("etaMinutes"),
      patientLocationConsent = json.optBoolean("patientLocationConsent", false)
    )
  }

}
