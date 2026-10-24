package com.example

import com.example.data.remote.*
import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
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
class Phase8CBackendIntegrationTest {

  private lateinit var httpServer: HttpServer
  private var serverPort: Int = 0
  private lateinit var baseUrl: String

  @Volatile
  private var lastReceivedMethod: String? = null

  @Volatile
  private var lastReceivedPath: String? = null

  @Volatile
  private var lastReceivedRequestId: String? = null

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
      lastReceivedRequestId = exchange.requestHeaders.getFirst("X-Request-Id")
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
    requestId: String = "srv-req-101"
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
  // 1. OFFLINE MODE DEFAULT & PLACEHOLDER / UNVERIFIED HOST BLOCKING
  // ===========================================================================

  @Test
  fun testOfflineDefaultAndPlaceholderHostBlocking_neverSendsPatientData() = runBlocking {
    val invalidUrls = listOf(
      "",
      "   ",
      "UNCONFIGURED_API_BASE_URL",
      "https://your-hosted-backend.example.com",
      "https://example.com",
      "http://www.example.com",
      "https://placeholder.local",
      "https://fake-server.local",
      "https://api.test.invalid",
      "ftp://127.0.0.1:3000",
      "not-a-valid-url"
    )

    for (candidate in invalidUrls) {
      val client = NityaAyuBackendClient(configuredBaseUrl = candidate)
      assertFalse("Candidate '$candidate' must not be treated as configured", client.isBackendConfigured)
      assertEquals(BackendConnectionMode.LOCAL_OFFLINE_DEV, client.connectionMode)

      val authRepo = BackendAuthRepository(client)
      val patientRepo = BackendPatientRepository(client)
      val homeCareRepo = BackendHomeCareRepository(client)

      val loginRes = authRepo.loginPatient("9876543210", "SecurePass123")
      assertTrue("Login must stay in OfflineMode for '$candidate'", loginRes is BackendApiResult.OfflineMode)

      val profileRes = patientRepo.getProfile()
      assertTrue("Profile fetch must stay in OfflineMode for '$candidate'", profileRes is BackendApiResult.OfflineMode)

      val bookingRes = homeCareRepo.listBookings()
      assertTrue("Booking list must stay in OfflineMode for '$candidate'", bookingRes is BackendApiResult.OfflineMode)
    }

    // Verify our local test server received ZERO requests during all offline/placeholder checks
    assertNull("No network request may be transmitted when backend is unconfigured", lastReceivedPath)
  }

  // ===========================================================================
  // 2. REAL AUTHENTICATION FLOW (/register, /login, /me, /logout & Role Guard)
  // ===========================================================================

  @Test
  fun testBackendAuthRepository_registerLoginMeAndLogoutFlow() = runBlocking {
    val client = NityaAyuBackendClient(configuredBaseUrl = baseUrl)
    val authRepo = BackendAuthRepository(client)

    // 1. Register Patient (201)
    customHandler = { exchange ->
      val body = JSONObject(lastReceivedBody ?: "{}")
      assertEquals("9876543210", body.getString("mobile"))
      assertEquals("Asha Devi", body.getString("fullName"))
      assertEquals("PATIENT", body.getString("role"))

      val response = JSONObject()
        .put("success", true)
        .put(
          "data",
          JSONObject()
            .put(
              "user",
              JSONObject()
                .put("id", "usr-pat-001")
                .put("mobile", "9876543210")
                .put("role", "PATIENT")
                .put("fullName", "Asha Devi")
                .put("isActive", true)
                .put("createdAt", "2026-10-22T00:00:00.000Z")
                .put("updatedAt", "2026-10-22T00:00:00.000Z")
            )
            .put("accessToken", "jwt-token-pat-001")
            .put("expiresIn", "15m")
        )
        .put("meta", JSONObject().put("requestId", "req-reg-001").put("timestamp", "2026-10-22T00:00:00.000Z"))
      sendJson(exchange, 201, response, "req-reg-001")
    }

    val regResult = authRepo.registerPatient("Asha Devi", "9876543210", "HealthPass123")
    assertTrue(regResult is BackendApiResult.Success)
    val regSession = (regResult as BackendApiResult.Success).data
    assertEquals("usr-pat-001", regSession.user.id)
    assertEquals("PATIENT", regSession.user.role)
    assertTrue("Ephemeral session token must be active after registration", client.hasActiveSessionToken())
    assertNotNull("X-Request-Id header must be sent on registration", lastReceivedRequestId)

    // 2. Get Current Session User (/api/v1/auth/me)
    customHandler = { exchange ->
      val response = JSONObject()
        .put("success", true)
        .put(
          "data",
          JSONObject()
            .put("id", "usr-pat-001")
            .put("mobile", "9876543210")
            .put("role", "PATIENT")
            .put("fullName", "Asha Devi")
            .put("isActive", true)
        )
        .put("meta", JSONObject().put("requestId", "req-me-001"))
      sendJson(exchange, 200, response, "req-me-001")
    }

    val meResult = authRepo.getMe()
    assertTrue(meResult is BackendApiResult.Success)
    assertEquals("Bearer jwt-token-pat-001", lastReceivedAuthHeader)
    assertEquals("Asha Devi", (meResult as BackendApiResult.Success).data.fullName)

    // 3. Logout (/api/v1/auth/logout) revokes token and clears local ephemeral state
    customHandler = { exchange ->
      val response = JSONObject()
        .put("success", true)
        .put(
          "data",
          JSONObject()
            .put("loggedOut", true)
            .put("revokedAt", "2026-10-22T00:10:00.000Z")
        )
        .put("meta", JSONObject().put("requestId", "req-logout-001"))
      sendJson(exchange, 200, response, "req-logout-001")
    }

    val logoutResult = authRepo.logout()
    assertTrue(logoutResult is BackendApiResult.Success)
    assertTrue((logoutResult as BackendApiResult.Success).data.loggedOut)
    assertFalse("Ephemeral session token must be cleared on logout", client.hasActiveSessionToken())
    assertNull(client.getAuthenticatedSessionUser())
  }

  @Test
  fun testBackendAuthRepository_enforcesPortalRoleSeparation() = runBlocking {
    val client = NityaAyuBackendClient(configuredBaseUrl = baseUrl)
    val authRepo = BackendAuthRepository(client)

    // Server returns a PATIENT account when attempting clinical staff portal login
    customHandler = { exchange ->
      val response = JSONObject()
        .put("success", true)
        .put(
          "data",
          JSONObject()
            .put(
              "user",
              JSONObject()
                .put("id", "usr-pat-002")
                .put("mobile", "9876543210")
                .put("role", "PATIENT")
                .put("fullName", "Patient User")
                .put("isActive", true)
            )
            .put("accessToken", "jwt-patient-attempting-staff")
            .put("expiresIn", "15m")
        )
      sendJson(exchange, 200, response)
    }

    val staffLoginRes = authRepo.loginStaff("9876543210", "Pass1234")
    assertTrue("PATIENT account must be rejected from Clinical Staff Portal", staffLoginRes is BackendApiResult.ApiError)
    assertEquals(403, (staffLoginRes as BackendApiResult.ApiError).statusCode)
    assertEquals(BackendErrorCodes.INSUFFICIENT_PERMISSIONS, staffLoginRes.code)
    assertFalse("Token must be cleared when role check fails", client.hasActiveSessionToken())
  }

  // ===========================================================================
  // 3. PATIENT PROFILE & HOME-CARE BOOKING API CONTRACTS
  // ===========================================================================

  @Test
  fun testPatientProfileAndHomeCareBookingContracts_endToEndSuccessAndValidationErrors() = runBlocking {
    val client = NityaAyuBackendClient(configuredBaseUrl = baseUrl)
    client.setSessionAccessToken("jwt-verified-patient-token")

    val patientRepo = BackendPatientRepository(client)
    val homeCareRepo = BackendHomeCareRepository(client)

    // 1. Update Patient Profile via PATCH /api/v1/patient/profile
    customHandler = { exchange ->
      val body = JSONObject(lastReceivedBody ?: "{}")
      assertEquals("PATCH", lastReceivedMethod)
      assertEquals("/api/v1/patient/profile", lastReceivedPath)
      assertEquals("O+", body.getString("bloodGroup"))
      assertEquals("Jaipur", body.getString("city"))
      assertEquals("302001", body.getString("pincode"))

      val response = JSONObject()
        .put("success", true)
        .put(
          "data",
          JSONObject()
            .put("id", "prof-001")
            .put("patientId", "NA-2026-100001")
            .put("userId", "usr-pat-001")
            .put("mobile", "9876543210")
            .put("fullName", "Asha Devi")
            .put("gender", "FEMALE")
            .put("bloodGroup", "O_POSITIVE")
            .put("bloodGroupDisplay", "O+")
            .put(
              "address",
              JSONObject()
                .put("city", "Jaipur")
                .put("state", "Rajasthan")
                .put("pincode", "302001")
            )
            .put(
              "allergies",
              JSONArray().put(
                JSONObject().put("allergen", "Penicillin").put("severity", "MODERATE")
              )
            )
            .put(
              "importantMedicalInfo",
              JSONObject()
                .put("conditions", JSONArray())
                .put("surgeries", JSONArray())
                .put("implants", JSONArray())
                .put("alerts", JSONArray())
                .put("classification", "PATIENT_REPORTED")
            )
            .put("preferredLanguage", "hi")
            .put("profileCompletionPercentage", 75)
            .put("abhaLinked", false)
            .put("createdAt", "2026-10-22T00:00:00.000Z")
            .put("updatedAt", "2026-10-22T00:05:00.000Z")
        )
        .put("meta", JSONObject().put("requestId", "req-prof-patch-1"))
      sendJson(exchange, 200, response, "req-prof-patch-1")
    }

    val updateRes = patientRepo.updateProfile(
      UpdatePatientProfileRequest(
        bloodGroup = "O+",
        city = "Jaipur",
        pincode = "302001",
        allergies = listOf(RemoteAllergyDto(allergen = "Penicillin", severity = "MODERATE"))
      )
    )
    assertTrue(updateRes is BackendApiResult.Success)
    val updatedProfile = (updateRes as BackendApiResult.Success).data
    assertEquals("NA-2026-100001", updatedProfile.patientId)
    assertEquals("O+", updatedProfile.bloodGroupDisplay)
    assertEquals("PATIENT_REPORTED", updatedProfile.importantMedicalInfo.classification)
    assertEquals(75, updatedProfile.profileCompletionPercentage)

    // 2. Create Home-Care Booking via POST /api/v1/patient/home-care/bookings
    customHandler = { exchange ->
      assertEquals("POST", lastReceivedMethod)
      assertEquals("/api/v1/patient/home-care/bookings", lastReceivedPath)
      val response = JSONObject()
        .put("success", true)
        .put(
          "data",
          JSONObject()
            .put("id", "booking-uuid-001")
            .put("bookingReference", "NA-HC-BOOK0001")
            .put("patientId", "usr-pat-001")
            .put("serviceType", "STAFF_NURSE")
            .put("serviceTypeLabel", "STAFF_NURSE")
            .put("shiftType", "MORNING")
            .put("shiftTypeLabel", "MORNING")
            .put("serviceDate", "2026-11-01")
            .put("startDateTime", "2026-11-01T08:00:00.000Z")
            .put("endDateTime", "2026-11-01T14:00:00.000Z")
            .put(
              "shiftDisplay",
              JSONObject()
                .put("startTime", "08:00 AM")
                .put("endTime", "02:00 PM")
                .put("durationHours", 6)
            )
            .put(
              "address",
              JSONObject()
                .put("line", "Ward 4, Gram Panchayat Road")
                .put("city", "Jaipur")
                .put("state", "Rajasthan")
                .put("pincode", "302001")
            )
            .put("status", "PENDING_ASSIGNMENT")
            .put("statusLabel", "Pending Assignment")
            .put("isCancellable", true)
            .put("createdAt", "2026-10-22T00:10:00.000Z")
            .put("updatedAt", "2026-10-22T00:10:00.000Z")
        )
        .put("meta", JSONObject().put("requestId", "req-book-create-1"))
      sendJson(exchange, 201, response, "req-book-create-1")
    }

    val createBookingRes = homeCareRepo.createBooking(
      CreateHomeCareBookingRequest(
        serviceType = "STAFF_NURSE",
        shiftType = "MORNING",
        serviceDate = "2026-11-01",
        address = "Ward 4, Gram Panchayat Road",
        city = "Jaipur",
        state = "Rajasthan",
        pincode = "302001"
      )
    )
    assertTrue(createBookingRes is BackendApiResult.Success)
    val createdBooking = (createBookingRes as BackendApiResult.Success).data
    assertEquals("NA-HC-BOOK0001", createdBooking.bookingReference)
    assertEquals("PENDING_ASSIGNMENT", createdBooking.status)
    assertTrue(createdBooking.isCancellable)

    // 3. Validation Error (422) on invalid pincode never claims success
    customHandler = { exchange ->
      val errPayload = JSONObject()
        .put("success", false)
        .put(
          "error",
          JSONObject()
            .put("code", "VALIDATION_ERROR")
            .put("message", "Invalid Indian pincode format (must be 6 digits)")
            .put(
              "details",
              JSONArray().put(JSONObject().put("message", "Invalid Indian pincode format (must be 6 digits)"))
            )
        )
        .put("meta", JSONObject().put("requestId", "req-val-422"))
      sendJson(exchange, 422, errPayload, "req-val-422")
    }

    val invalidRes = homeCareRepo.createBooking(
      CreateHomeCareBookingRequest(
        serviceType = "STAFF_NURSE",
        shiftType = "MORNING",
        serviceDate = "2026-11-01",
        address = "Ward 4",
        city = "Jaipur",
        state = "Rajasthan",
        pincode = "000"
      )
    )
    assertTrue("422 response must map to BackendApiResult.ValidationError", invalidRes is BackendApiResult.ValidationError)
    val valErr = invalidRes as BackendApiResult.ValidationError
    assertTrue(valErr.messageEn.contains("Invalid Indian pincode"))
    assertEquals(1, valErr.fieldIssues.size)
  }

  // ===========================================================================
  // 4. EXPIRED / REVOKED SESSION HANDLING, SERVER ERRORS, TIMEOUTS & REDACTION
  // ===========================================================================

  @Test
  fun testExpiredOrRevokedSession_clearsTokenAndNotifiesListener() = runBlocking {
    val client = NityaAyuBackendClient(configuredBaseUrl = baseUrl)
    client.setSessionAccessToken("jwt-about-to-expire")

    var capturedEvent: SessionInvalidationEvent? = null
    client.setOnSessionInvalidatedListener { event ->
      capturedEvent = event
    }

    customHandler = { exchange ->
      val errPayload = JSONObject()
        .put("success", false)
        .put(
          "error",
          JSONObject()
            .put("code", "TOKEN_EXPIRED")
            .put("message", "Access token has expired")
        )
        .put("meta", JSONObject().put("requestId", "req-exp-401"))
      sendJson(exchange, 401, errPayload, "req-exp-401")
    }

    val patientRepo = BackendPatientRepository(client)
    val res = patientRepo.getProfile()

    assertTrue("401 TOKEN_EXPIRED must return BackendApiResult.Unauthorized", res is BackendApiResult.Unauthorized)
    val unauth = res as BackendApiResult.Unauthorized
    assertEquals(BackendErrorCodes.TOKEN_EXPIRED, unauth.code)
    assertEquals(SessionInvalidationReason.EXPIRED, unauth.reason)
    assertFalse("Ephemeral session token must be automatically cleared on 401", client.hasActiveSessionToken())
    assertNotNull("Session invalidation listener must be invoked", capturedEvent)
    assertEquals(SessionInvalidationReason.EXPIRED, capturedEvent?.reason)
  }

  @Test
  fun testServerErrorAndBoundedTimeoutAndCoroutineCancellation() = runBlocking {
    val fastTimeoutClient = NityaAyuBackendClient(
      configuredBaseUrl = baseUrl,
      connectTimeoutMs = 500,
      readTimeoutMs = 300
    )
    fastTimeoutClient.setSessionAccessToken("jwt-valid-token")
    val patientRepo = BackendPatientRepository(fastTimeoutClient)

    // 1. Server 503 SERVICE_UNAVAILABLE
    customHandler = { exchange ->
      val errPayload = JSONObject()
        .put("success", false)
        .put(
          "error",
          JSONObject()
            .put("code", "SERVICE_UNAVAILABLE")
            .put("message", "Database pool temporarily unavailable")
        )
        .put("meta", JSONObject().put("requestId", "req-503"))
      sendJson(exchange, 503, errPayload, "req-503")
    }

    val err503 = patientRepo.getProfile()
    assertTrue(err503 is BackendApiResult.ApiError)
    assertEquals(503, (err503 as BackendApiResult.ApiError).statusCode)
    assertEquals(BackendErrorCodes.SERVICE_UNAVAILABLE, err503.code)

    // 2. Bounded socket read timeout
    customHandler = { exchange ->
      Thread.sleep(700)
      sendJson(exchange, 200, JSONObject().put("success", true))
    }

    val timeoutRes = patientRepo.getProfile()
    assertTrue("Slow server response must trigger NetworkError(isTimeout=true)", timeoutRes is BackendApiResult.NetworkError)
    assertTrue((timeoutRes as BackendApiResult.NetworkError).isTimeout)

    // 3. Coroutine cancellation
    val deferred = async {
      delay(50)
      patientRepo.getProfile()
    }
    deferred.cancel()
    try {
      deferred.await()
      fail("Awaiting cancelled coroutine must throw CancellationException")
    } catch (_: CancellationException) {
      // Expected
    }
  }

  @Test
  fun testSensitiveDataRedactor_neverExposesTokensPasswordsOrOtps() {
    val rawDiagnostic =
      """Failed header Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjMifQ.sig_abc with body {"password":"MySecretPassword123","otp":"654321"}"""
    val sanitized = SensitiveDataRedactor.sanitizeMessage(rawDiagnostic)

    assertFalse("Must redact JWT token", sanitized.contains("eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9"))
    assertFalse("Must redact plaintext password", sanitized.contains("MySecretPassword123"))
    assertFalse("Must redact OTP value", sanitized.contains("654321"))
    assertTrue(sanitized.contains("[REDACTED"))
  }
}
