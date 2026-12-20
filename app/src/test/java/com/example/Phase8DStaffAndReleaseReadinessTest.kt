package com.example

import com.example.data.remote.*
import com.example.security.ReleaseSigningAudit
import com.example.security.StaffAccessPolicy
import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.net.InetSocketAddress
import java.nio.charset.StandardCharsets
import java.util.concurrent.Executors

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class Phase8DStaffAndReleaseReadinessTest {

  private lateinit var httpServer: HttpServer
  private var serverPort: Int = 0
  private lateinit var baseUrl: String

  @Volatile
  private var lastReceivedMethod: String? = null

  @Volatile
  private var lastReceivedPath: String? = null

  @Volatile
  private var lastReceivedAuthHeader: String? = null

  @Volatile
  private var lastReceivedBody: String? = null

  @Volatile
  private var customHandler: ((HttpExchange) -> Unit)? = null

  @Before
  fun setUp() {
    httpServer = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
    httpServer.executor = Executors.newCachedThreadPool()
    httpServer.createContext("/") { exchange ->
      val overrideMethod = exchange.requestHeaders.getFirst("X-HTTP-Method-Override")
      lastReceivedMethod = if (!overrideMethod.isNullOrBlank() && exchange.requestMethod == "POST") {
        overrideMethod.uppercase()
      } else {
        exchange.requestMethod
      }
      lastReceivedPath = exchange.requestURI.toString()
      lastReceivedAuthHeader = exchange.requestHeaders.getFirst("Authorization")
      lastReceivedBody = exchange.requestBody.bufferedReader(StandardCharsets.UTF_8).use { it.readText() }

      val handler = customHandler
      if (handler != null) {
        handler(exchange)
      } else {
        sendJson(exchange, 404, JSONObject().put("success", false))
      }
    }
    httpServer.start()
    serverPort = httpServer.address.port
    baseUrl = "http://127.0.0.1:$serverPort"
  }

  @After
  fun tearDown() {
    httpServer.stop(0)
  }

  private fun sendJson(
    exchange: HttpExchange,
    statusCode: Int,
    payload: JSONObject,
    requestId: String = "srv-req-phase8d"
  ) {
    val bytes = payload.toString().toByteArray(StandardCharsets.UTF_8)
    exchange.responseHeaders.set("Content-Type", "application/json; charset=utf-8")
    exchange.responseHeaders.set("X-Request-Id", requestId)
    exchange.sendResponseHeaders(statusCode, bytes.size.toLong())
    exchange.responseBody.use { os ->
      os.write(bytes)
    }
  }

  // ===========================================================================
  // 1. END-TO-END STAFF WORKFLOW CONTRACTS (AVAILABILITY -> ASSIGNMENT -> OTP -> TASKS -> HANDOVER)
  // ===========================================================================

  @Test
  fun testStaffEndToEndWorkflow_availabilityAssignmentOtpTasksAndHandover() = runBlocking {
    val client = NityaAyuBackendClient(configuredBaseUrl = baseUrl)
    client.setSessionAccessToken("jwt-staff-nurse-token-1")
    val staffRepo = BackendStaffRepository(client)

    // 1. Publish Staff Availability
    customHandler = { exchange ->
      val availJson = JSONObject()
        .put("id", "avail-101")
        .put("userId", "nurse-uuid-1")
        .put("professionalId", "NA-S-NURSE1")
        .put("serviceType", "STAFF_NURSE")
        .put("serviceTypeLabel", "STAFF_NURSE")
        .put("shiftType", "MORNING")
        .put("shiftTypeLabel", "MORNING")
        .put("serviceDate", "2027-08-20")
        .put("startDateTime", "2027-08-20T08:00:00.000Z")
        .put("endDateTime", "2027-08-20T14:00:00.000Z")
        .put(
          "shiftDisplay",
          JSONObject().put("startTime", "08:00 AM").put("endTime", "02:00 PM").put("durationHours", 6)
        )
        .put("status", "AVAILABLE")
        .put("statusLabel", "Available")
        .put("isCancellable", true)
        .put("createdAt", "2027-08-01T10:00:00Z")
        .put("updatedAt", "2027-08-01T10:00:00Z")

      sendJson(exchange, 201, JSONObject().put("success", true).put("data", availJson))
    }

    val pubRes = staffRepo.publishAvailability(
      CreateStaffAvailabilityRequest(
        serviceDate = "2027-08-20",
        shiftType = "MORNING",
        serviceType = "STAFF_NURSE"
      )
    )
    assertTrue(pubRes is BackendApiResult.Success)
    assertEquals("POST", lastReceivedMethod)
    assertEquals("/api/v1/staff/home-care/availability", lastReceivedPath)
    val availData = (pubRes as BackendApiResult.Success).data
    assertEquals("avail-101", availData.id)
    assertEquals("AVAILABLE", availData.status)

    // 2. Accept Offered Assignment
    customHandler = { exchange ->
      val assignJson = JSONObject()
        .put("id", "assign-202")
        .put("bookingId", "booking-303")
        .put("staffUserId", "nurse-uuid-1")
        .put("availabilityId", "avail-101")
        .put("status", "ACCEPTED")
        .put("acceptedAt", "2027-08-01T10:05:00Z")
        .put("createdAt", "2027-08-01T10:02:00Z")
        .put("updatedAt", "2027-08-01T10:05:00Z")

      sendJson(exchange, 200, JSONObject().put("success", true).put("data", assignJson))
    }

    val acceptRes = staffRepo.acceptAssignment("assign-202")
    assertTrue(acceptRes is BackendApiResult.Success)
    assertEquals("/api/v1/staff/home-care/assignments/assign-202/accept", lastReceivedPath)
    assertEquals("ACCEPTED", (acceptRes as BackendApiResult.Success).data.status)

    // 3. Request & Verify Shift Start OTP
    customHandler = { exchange ->
      val otpDispatch = JSONObject()
        .put("assignmentId", "assign-202")
        .put("otpSent", true)
        .put("otpProviderStatus", "DLT_GATEWAY")
      sendJson(exchange, 200, JSONObject().put("success", true).put("data", otpDispatch))
    }

    val reqStartOtp = staffRepo.requestStartOtp("assign-202")
    assertTrue(reqStartOtp is BackendApiResult.Success)
    assertEquals("/api/v1/staff/home-care/assignments/assign-202/start-otp/request", lastReceivedPath)

    customHandler = { exchange ->
      val attJson = JSONObject()
        .put("id", "att-404")
        .put("assignmentId", "assign-202")
        .put("status", "IN_PROGRESS")
        .put("startedAt", "2027-08-20T08:02:00Z")
      sendJson(exchange, 200, JSONObject().put("success", true).put("data", attJson))
    }

    val verifyStart = staffRepo.verifyStartOtp("assign-202", "482910")
    assertTrue(verifyStart is BackendApiResult.Success)
    assertEquals("IN_PROGRESS", (verifyStart as BackendApiResult.Success).data.status)

    // 4. Initialize Default Care Tasks & Complete Task
    customHandler = { exchange ->
      val tasksArr = JSONArray().put(
        JSONObject()
          .put("id", "task-501")
          .put("assignmentId", "assign-202")
          .put("title", "Baseline Vital Signs Assessment")
          .put("category", "VITAL_SIGNS")
          .put("status", "PENDING")
          .put("createdAt", "2027-08-20T08:03:00Z")
          .put("updatedAt", "2027-08-20T08:03:00Z")
      )
      sendJson(exchange, 201, JSONObject().put("success", true).put("data", tasksArr))
    }

    val initTasks = staffRepo.initializeDefaultCareTasks("assign-202")
    assertTrue(initTasks is BackendApiResult.Success)
    assertEquals(1, (initTasks as BackendApiResult.Success).data.size)

    customHandler = { exchange ->
      val completedTask = JSONObject()
        .put("id", "task-501")
        .put("assignmentId", "assign-202")
        .put("title", "Baseline Vital Signs Assessment")
        .put("category", "VITAL_SIGNS")
        .put("status", "COMPLETED")
        .put("completionNotes", "BP 120/80 mmHg, SpO2 98%")
        .put("completedByUserId", "nurse-uuid-1")
        .put("completedAt", "2027-08-20T08:15:00Z")
        .put("createdAt", "2027-08-20T08:03:00Z")
        .put("updatedAt", "2027-08-20T08:15:00Z")
      sendJson(exchange, 200, JSONObject().put("success", true).put("data", completedTask))
    }

    val compTask = staffRepo.completeCareTask("assign-202", "task-501", "BP 120/80 mmHg, SpO2 98%")
    assertTrue(compTask is BackendApiResult.Success)
    assertEquals("COMPLETED", (compTask as BackendApiResult.Success).data.status)

    // 5. Record Server-Audited Shift Handover Note
    customHandler = { exchange ->
      val handoverJson = JSONObject()
        .put("id", "ho-601")
        .put("assignmentId", "assign-202")
        .put("outgoingShift", "MORNING (8 AM - 2 PM)")
        .put("incomingShift", "AFTERNOON (2 PM - 8 PM)")
        .put("handoverNotes", "Patient stable, afternoon insulin check scheduled.")
        .put("recordedByUserId", "nurse-uuid-1")
        .put("attendanceStatus", "IN_PROGRESS")
        .put("recordedAt", "2027-08-20T13:50:00Z")
      sendJson(exchange, 201, JSONObject().put("success", true).put("data", handoverJson))
    }

    val handoverRes = staffRepo.recordShiftHandover(
      "assign-202",
      CreateShiftHandoverRequest(
        outgoingShift = "MORNING (8 AM - 2 PM)",
        incomingShift = "AFTERNOON (2 PM - 8 PM)",
        handoverNotes = "Patient stable, afternoon insulin check scheduled."
      )
    )
    assertTrue(handoverRes is BackendApiResult.Success)
    assertEquals("/api/v1/staff/home-care/assignments/assign-202/handover", lastReceivedPath)
    assertEquals("ho-601", (handoverRes as BackendApiResult.Success).data.id)

    // 6. Verify End OTP to Complete Shift
    customHandler = { exchange ->
      val endAttJson = JSONObject()
        .put("id", "att-404")
        .put("assignmentId", "assign-202")
        .put("status", "COMPLETED")
        .put("startedAt", "2027-08-20T08:02:00Z")
        .put("completedAt", "2027-08-20T14:00:00Z")
      sendJson(exchange, 200, JSONObject().put("success", true).put("data", endAttJson))
    }

    val verifyEnd = staffRepo.verifyEndOtp("assign-202", "918273")
    assertTrue(verifyEnd is BackendApiResult.Success)
    assertEquals("COMPLETED", (verifyEnd as BackendApiResult.Success).data.status)
  }

  @Test
  fun testStaffRequestsPatientControlledShiftStartApproval_withoutSmsOtp() = runBlocking {
    val client = NityaAyuBackendClient(configuredBaseUrl = baseUrl)
    client.setSessionAccessToken("jwt-staff-nurse-approval-token")
    val staffRepo = BackendStaffRepository(client)

    customHandler = { exchange ->
      sendJson(
        exchange,
        201,
        JSONObject().put("success", true).put(
          "data",
          JSONObject()
            .put("id", "approval-req-101")
            .put("assignmentId", "assign-202")
            .put("action", "START")
            .put("status", "PENDING")
            .put("expiresAt", "2026-12-18T10:05:00.000Z")
        )
      )
    }

    val result = staffRepo.requestPatientShiftApproval("assign-202", "START")
    assertTrue(result is BackendApiResult.Success)
    assertEquals("POST", lastReceivedMethod)
    assertEquals("/api/v1/staff/home-care/assignments/assign-202/approval-request", lastReceivedPath)
    assertEquals("START", JSONObject(lastReceivedBody ?: "{}").optString("action"))
    val approval = (result as BackendApiResult.Success).data
    assertEquals("approval-req-101", approval.id)
    assertEquals("PENDING", approval.status)
  }

  // ===========================================================================
  // 2. NEGATIVE CONTRACTS: 503 UNCONFIGURED OTP PROVIDER, 409 CONFLICT, 403 CROSS-STAFF
  // ===========================================================================

  @Test
  fun testStaffNegativeContracts_unconfiguredOtpProvider503AndInvalidTransition409AndCrossStaff403() = runBlocking {
    val client = NityaAyuBackendClient(configuredBaseUrl = baseUrl)
    client.setSessionAccessToken("jwt-staff-nurse-token-2")
    val staffRepo = BackendStaffRepository(client)

    // 1. 503 SERVICE_UNAVAILABLE when SMS_OTP_PROVIDER is disabled on backend
    customHandler = { exchange ->
      sendJson(
        exchange,
        503,
        JSONObject()
          .put("success", false)
          .put(
            "error",
            JSONObject()
              .put("code", "SERVICE_UNAVAILABLE")
              .put("message", "SMS OTP provider is not configured. Shift OTP delivery is disabled.")
          )
      )
    }

    val otp503 = staffRepo.requestStartOtp("assign-202")
    assertTrue(otp503 is BackendApiResult.ApiError)
    val err503 = otp503 as BackendApiResult.ApiError
    assertEquals(503, err503.statusCode)
    assertEquals(BackendErrorCodes.SERVICE_UNAVAILABLE, err503.code)

    // 2. 409 CONFLICT on invalid SKIPPED -> COMPLETED transition
    customHandler = { exchange ->
      sendJson(
        exchange,
        409,
        JSONObject()
          .put("success", false)
          .put(
            "error",
            JSONObject()
              .put("code", "CONFLICT")
              .put("message", "Invalid state transition from SKIPPED to COMPLETED")
          )
      )
    }

    val conflict409 = staffRepo.completeCareTask("assign-202", "task-skipped-1", "Trying to complete skipped task")
    assertTrue(conflict409 is BackendApiResult.ApiError)
    assertEquals(409, (conflict409 as BackendApiResult.ApiError).statusCode)
    assertEquals(BackendErrorCodes.CONFLICT, conflict409.code)

    // 3. 403 INSUFFICIENT_PERMISSIONS on cross-staff assignment access
    customHandler = { exchange ->
      sendJson(
        exchange,
        403,
        JSONObject()
          .put("success", false)
          .put(
            "error",
            JSONObject()
              .put("code", "INSUFFICIENT_PERMISSIONS")
              .put("message", "Access forbidden: staff member does not own this assignment")
          )
      )
    }

    val cross403 = staffRepo.getAssignmentById("other-nurse-assignment-999")
    assertTrue(cross403 is BackendApiResult.ApiError)
    assertEquals(403, (cross403 as BackendApiResult.ApiError).statusCode)
    assertEquals(BackendErrorCodes.INSUFFICIENT_PERMISSIONS, cross403.code)
  }

  // ===========================================================================
  // 3. RELEASE READINESS AUDIT VERIFICATION (HTTPS ENFORCEMENT, SIGNING, DEMO ISOLATION)
  // ===========================================================================

  @Test
  fun testReleaseReadinessAudit_httpsEnforcedForRemoteHostsAndSigningBlockerDetected() {
    // 1. Remote cleartext HTTP URLs must be rejected (HTTPS required for all non-loopback hosts)
    assertFalse(
      "Remote cleartext HTTP must be rejected",
      NityaAyuBackendClient.isVerifiedBackendBaseUrl("http://api.nityaayu.in")
    )
    assertFalse(
      "Remote LAN cleartext HTTP must be rejected",
      NityaAyuBackendClient.isVerifiedBackendBaseUrl("http://192.168.1.50:3000")
    )
    assertTrue(
      "Remote HTTPS URL must be accepted",
      NityaAyuBackendClient.isVerifiedBackendBaseUrl("https://api.nityaayu.in")
    )
    assertTrue(
      "Local loopback HTTP is permitted for local test harness",
      NityaAyuBackendClient.isVerifiedBackendBaseUrl("http://127.0.0.1:4500")
    )

    // 2. ReleaseSigningAudit must flag any release build signed with CN=Android Debug
    val releaseWithDebugCert = ReleaseSigningAudit.evaluateSigningState(
      isDebugBuild = false,
      certificateSubjectDn = "CN=Android Debug,O=Android,C=US"
    )
    assertTrue(releaseWithDebugCert.isUnsafeReleaseSignedWithDebugKey)
    assertTrue(releaseWithDebugCert.statusBannerEn.contains("RELEASE SIGNING BLOCKER"))

    // 3. StaffAccessPolicy must block local demo sandbox in release mode (isDemoModeActive = false)
    val sandboxScope = StaffAccessPolicy.localDemoSandboxScopeForStaff("9811122233")
    val releaseSandboxCheck = StaffAccessPolicy.evaluateAccess(
      staffMobile = "9811122233",
      targetScopeId = sandboxScope,
      isDemoModeActive = false,
      hasServerVerifiedAuthorization = false
    )
    assertTrue(
      "Local demo staff sandbox must be denied when isDemoModeActive == false",
      releaseSandboxCheck is StaffAccessPolicy.AccessDecision.Denied
    )
  }

  // ===========================================================================
  // 4. AUTH INPUT VALIDATION, PASTE/DEVANAGARI NORMALIZATION & FAIL-CLOSED OTP
  // ===========================================================================

  @Test
  fun testAuthInputValidation_mobileNormalizationBilingualErrorsAndFailClosedOtp() {
    // 1. Mobile input normalization handles +91, leading 0, spaces/hyphens, and Devanagari digits
    assertEquals("9876543210", AuthInputValidator.normalizeMobileInput("9876543210"))
    assertEquals("9876543210", AuthInputValidator.normalizeMobileInput("+91 98765 43210"))
    assertEquals("9876543210", AuthInputValidator.normalizeMobileInput("+91-98765-43210"))
    assertEquals("9876543210", AuthInputValidator.normalizeMobileInput("09876543210"))
    assertEquals("9876543210", AuthInputValidator.normalizeMobileInput("९८७६५४३२१०"))
    assertEquals("98765", AuthInputValidator.normalizeMobileInput("98765"))

    assertTrue(AuthInputValidator.isValidTenDigitMobile("9876543210"))
    assertFalse(AuthInputValidator.isValidTenDigitMobile(""))
    assertFalse(AuthInputValidator.isValidTenDigitMobile("98765"))

    // 2. Empty or <10 digit mobile triggers exact bilingual validation message
    val emptyMobileRes = DemoCredentialsProvider.authenticatePatientPassword("", "secret123")
    assertTrue(emptyMobileRes is DemoAuthResult.Failure)
    val emptyMobileFailure = emptyMobileRes as DemoAuthResult.Failure
    assertEquals("Please enter a valid 10-digit mobile number.", emptyMobileFailure.messageEn)
    assertEquals("कृपया मान्य 10 अंकों का मोबाइल नंबर दर्ज करें।", emptyMobileFailure.messageHi)

    // 3. Pasted +91 mobile number normalizes and succeeds in debug demo password login
    val pastedMobileRes = DemoCredentialsProvider.authenticatePatientPassword("+91 98765 43210", "secret123")
    assertTrue(pastedMobileRes is DemoAuthResult.Success)
    assertEquals("9876543210", (pastedMobileRes as DemoAuthResult.Success).identifier)

    // 4. Staff login validates 10-digit mobile and non-blank password before checking staff credentials
    val staffInvalidMobile = DemoCredentialsProvider.authenticateStaff("98111", "staff@123", "Staff Nurse")
    assertTrue(staffInvalidMobile is DemoAuthResult.Failure)
    assertEquals(
      "Please enter a valid 10-digit mobile number.",
      (staffInvalidMobile as DemoAuthResult.Failure).messageEn
    )

    val staffEmptyPass = DemoCredentialsProvider.authenticateStaff("9811122233", "", "Staff Nurse")
    assertTrue(staffEmptyPass is DemoAuthResult.Failure)
    assertEquals(
      "Please enter your clinical password.",
      (staffEmptyPass as DemoAuthResult.Failure).messageEn
    )

    // 5. SMS OTP remains strictly fail-closed in both debug and release providers
    assertTrue(DemoCredentialsProvider.dispatchPatientOtp("9876543210") is DemoAuthResult.Failure)
    assertTrue(DemoCredentialsProvider.verifyPatientOtp("9876543210", "123456") is DemoAuthResult.Failure)
    assertTrue(ProductionDisabledAuthProvider.dispatchPatientOtp("9876543210") is DemoAuthResult.Failure)
    assertTrue(ProductionDisabledAuthProvider.verifyPatientOtp("9876543210", "123456") is DemoAuthResult.Failure)
  }
}
