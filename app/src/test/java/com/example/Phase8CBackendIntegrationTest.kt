package com.example

import com.example.data.remote.*
import com.example.ui.screens.PatientAuthFlowController
import com.example.ui.screens.PatientAuthSubmissionOutcome
import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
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
  private lateinit var db: com.example.data.local.NityaAyuDatabase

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
    val context = androidx.test.core.app.ApplicationProvider.getApplicationContext<android.content.Context>()
    db = androidx.room.Room.inMemoryDatabaseBuilder(
      context,
      com.example.data.local.NityaAyuDatabase::class.java
    ).allowMainThreadQueries().build()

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
    db.close()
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

  @Test
  fun testSecureSessionTokenStore_encryptAndDecryptRoundTripAndRedaction() {
    val backingStore = InMemorySessionBackingStore()
    val testCipher = JvmTestAesGcmCipherEngine()
    val tokenStore = SecureSessionTokenStore(backingStore = backingStore, cipherEngine = testCipher)

    val sampleJwt = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTAxIiwicm9sZSI6IlBBVElFTlQifQ.signature_xyz"
    val session = RemoteAuthSession(
      user = RemoteAuthenticatedUser(
        id = "f47ac10b-58cc-4372-a567-0e02b2c3d479",
        mobile = "9876543210",
        role = "PATIENT",
        fullName = "Aarav Sharma",
        isActive = true,
        lastLoginAt = "2026-10-23T10:15:30.000Z",
        createdAt = "2026-10-20T08:00:00.000Z",
        updatedAt = "2026-10-23T10:15:30.000Z"
      ),
      accessToken = sampleJwt,
      expiresIn = "12h"
    )

    val saved = tokenStore.saveSession(session, savedAtEpochMs = 1761214530000L)
    assertTrue("Valid session must be saved", saved)
    assertTrue("Store must report active encrypted session", tokenStore.hasStoredSession())

    val rawStoredRecord = backingStore.readRaw(SecureSessionTokenStore.STORAGE_KEY_ENCRYPTED_SESSION)
    assertNotNull("Encrypted record must exist in backing store", rawStoredRecord)
    assertFalse("Raw stored ciphertext must never contain plaintext JWT", rawStoredRecord!!.contains(sampleJwt))
    assertFalse("Raw stored ciphertext must never contain plaintext mobile", rawStoredRecord.contains("9876543210"))
    assertFalse("Raw stored ciphertext must never contain plaintext name", rawStoredRecord.contains("Aarav Sharma"))

    val loaded = tokenStore.loadSession()
    assertNotNull("Encrypted session must decrypt cleanly", loaded)
    assertEquals(sampleJwt, loaded!!.accessToken)
    assertEquals("12h", loaded.expiresIn)
    assertEquals(1761214530000L, loaded.savedAtEpochMs)
    assertEquals("f47ac10b-58cc-4372-a567-0e02b2c3d479", loaded.user.id)
    assertEquals("9876543210", loaded.user.mobile)
    assertEquals("PATIENT", loaded.user.role)
    assertEquals("Aarav Sharma", loaded.user.fullName)
    assertTrue(loaded.user.isActive)

    val toStringOutput = loaded.toString()
    assertFalse("PersistedAuthSession.toString() must never leak JWT", toStringOutput.contains(sampleJwt))
    assertTrue(toStringOutput.contains("[REDACTED_JWT]"))
  }

  @Test
  fun testSecureSessionTokenStore_generatesUnique12ByteIvPerEncryption() {
    val backingStore = InMemorySessionBackingStore()
    val testCipher = JvmTestAesGcmCipherEngine()
    val tokenStore = SecureSessionTokenStore(backingStore = backingStore, cipherEngine = testCipher)

    val session = RemoteAuthSession(
      user = RemoteAuthenticatedUser(
        id = "user-repeat-iv-check",
        mobile = "9123456789",
        role = "PATIENT",
        fullName = "Meera Nair",
        isActive = true
      ),
      accessToken = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.payload.sig",
      expiresIn = "12h"
    )

    assertTrue(tokenStore.saveSession(session, savedAtEpochMs = 1000L))
    val firstRecord = backingStore.readRaw(SecureSessionTokenStore.STORAGE_KEY_ENCRYPTED_SESSION)!!
    val firstParts = firstRecord.split(":")
    assertEquals(3, firstParts.size)
    val firstIvBytes = java.util.Base64.getDecoder().decode(firstParts[1])
    assertEquals("IV must be exactly 12 bytes", 12, firstIvBytes.size)

    assertTrue(tokenStore.saveSession(session, savedAtEpochMs = 1000L))
    val secondRecord = backingStore.readRaw(SecureSessionTokenStore.STORAGE_KEY_ENCRYPTED_SESSION)!!
    val secondParts = secondRecord.split(":")
    val secondIvBytes = java.util.Base64.getDecoder().decode(secondParts[1])
    assertEquals("IV must be exactly 12 bytes", 12, secondIvBytes.size)

    assertFalse(
      "Each encryption of identical plaintext must generate a fresh random 12-byte IV",
      firstIvBytes.contentEquals(secondIvBytes)
    )
    assertNotEquals(
      "Ciphertext records must differ due to unique random IV",
      firstRecord,
      secondRecord
    )
  }

  @Test
  fun testSecureSessionTokenStore_tamperedCiphertextOrIvTriggersFailClosedRecovery() {
    val backingStore = InMemorySessionBackingStore()
    val testCipher = JvmTestAesGcmCipherEngine()
    val tokenStore = SecureSessionTokenStore(backingStore = backingStore, cipherEngine = testCipher)

    val session = RemoteAuthSession(
      user = RemoteAuthenticatedUser(
        id = "user-tamper-check",
        mobile = "9876501234",
        role = "PATIENT",
        fullName = "Kiran Verma",
        isActive = true
      ),
      accessToken = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.tamper.sig",
      expiresIn = "12h"
    )

    assertTrue(tokenStore.saveSession(session))
    val validRecord = backingStore.readRaw(SecureSessionTokenStore.STORAGE_KEY_ENCRYPTED_SESSION)!!
    val parts = validRecord.split(":")

    // 1. Tamper with ciphertext / 128-bit GCM authentication tag bytes
    val ctBytes = java.util.Base64.getDecoder().decode(parts[2])
    ctBytes[ctBytes.lastIndex] = (ctBytes[ctBytes.lastIndex].toInt() xor 0x01).toByte()
    val tamperedCtBase64 = java.util.Base64.getEncoder().withoutPadding().encodeToString(ctBytes)
    backingStore.writeRaw(
      SecureSessionTokenStore.STORAGE_KEY_ENCRYPTED_SESSION,
      "${parts[0]}:${parts[1]}:$tamperedCtBase64"
    )

    val afterCtTamper = tokenStore.loadSession()
    assertNull("Tampered GCM tag/ciphertext must fail closed and return null", afterCtTamper)
    assertFalse("Tampered record must be automatically purged from backing store", tokenStore.hasStoredSession())

    // 2. Re-save and tamper with the 12-byte IV
    assertTrue(tokenStore.saveSession(session))
    val secondValid = backingStore.readRaw(SecureSessionTokenStore.STORAGE_KEY_ENCRYPTED_SESSION)!!
    val secondParts = secondValid.split(":")
    val ivBytes = java.util.Base64.getDecoder().decode(secondParts[1])
    ivBytes[0] = (ivBytes[0].toInt() xor 0xFF).toByte()
    val tamperedIvBase64 = java.util.Base64.getEncoder().withoutPadding().encodeToString(ivBytes)
    backingStore.writeRaw(
      SecureSessionTokenStore.STORAGE_KEY_ENCRYPTED_SESSION,
      "${secondParts[0]}:$tamperedIvBase64:${secondParts[2]}"
    )

    val afterIvTamper = tokenStore.loadSession()
    assertNull("Tampered IV must fail GCM authentication and return null", afterIvTamper)
    assertFalse("Tampered IV record must be purged from backing store", tokenStore.hasStoredSession())
  }

  @Test
  fun testSecureSessionTokenStore_corruptedFramingOrKeyRotationFailsClosed() {
    val backingStore = InMemorySessionBackingStore()
    val testCipher = JvmTestAesGcmCipherEngine()
    val tokenStore = SecureSessionTokenStore(backingStore = backingStore, cipherEngine = testCipher)

    // 1. Malformed Base64 framing
    backingStore.writeRaw(SecureSessionTokenStore.STORAGE_KEY_ENCRYPTED_SESSION, "v1:not_base64!!:@@@")
    assertNull(tokenStore.loadSession())
    assertFalse(tokenStore.hasStoredSession())

    // 2. Invalid IV length (8 bytes instead of 12 bytes)
    val shortIv = java.util.Base64.getEncoder().withoutPadding().encodeToString(ByteArray(8) { 1 })
    val fakeCiphertext = java.util.Base64.getEncoder().withoutPadding().encodeToString(ByteArray(32) { 2 })
    backingStore.writeRaw(SecureSessionTokenStore.STORAGE_KEY_ENCRYPTED_SESSION, "v1:$shortIv:$fakeCiphertext")
    assertNull("Wrong IV size must be rejected fail-closed", tokenStore.loadSession())
    assertFalse(tokenStore.hasStoredSession())

    // 3. Key rotation / invalidation recovery
    val session = RemoteAuthSession(
      user = RemoteAuthenticatedUser(
        id = "user-key-rotation",
        mobile = "9988776655",
        role = "PATIENT",
        fullName = "Rohan Gupta",
        isActive = true
      ),
      accessToken = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.keyrot.sig",
      expiresIn = "12h"
    )
    assertTrue(tokenStore.saveSession(session))
    // Simulate key rotation in underlying cipher engine
    testCipher.resetKeyOnCorruption()
    assertNull("Ciphertext encrypted with old key must fail closed and return null", tokenStore.loadSession())
    assertFalse("Unreadable record after key reset must be cleared", tokenStore.hasStoredSession())

    // Subsequent save with new key must succeed cleanly
    assertTrue(tokenStore.saveSession(session))
    val reloaded = tokenStore.loadSession()
    assertNotNull(reloaded)
    assertEquals("user-key-rotation", reloaded?.user?.id)
  }

  // ===========================================================================
  // 5. CHECKPOINT 2: VALIDATION, REDACTION, ERROR MAPPING & SESSION RESTORE
  // ===========================================================================

  @Test
  fun testAuthInputValidator_indianMobileAndPasswordRulesMatchBackend() {
    // Valid 10-digit Indian mobile numbers (6..9 start) including +91, 0, and Devanagari digits
    assertTrue(AuthInputValidator.isValidIndianMobile("9876543210"))
    assertTrue(AuthInputValidator.isValidIndianMobile("8123456789"))
    assertTrue(AuthInputValidator.isValidIndianMobile("7000112233"))
    assertTrue(AuthInputValidator.isValidIndianMobile("6999887766"))
    assertTrue(AuthInputValidator.isValidIndianMobile("+91 98765 43210"))
    assertTrue(AuthInputValidator.isValidIndianMobile("09876543210"))
    assertTrue(AuthInputValidator.isValidIndianMobile("९८७६५४३२१०"))

    // Invalid Indian mobile numbers (starts with 0..5 or wrong length)
    assertFalse(AuthInputValidator.isValidIndianMobile("5876543210"))
    assertFalse(AuthInputValidator.isValidIndianMobile("1234567890"))
    assertFalse(AuthInputValidator.isValidIndianMobile("98765"))
    assertFalse(AuthInputValidator.isValidIndianMobile(""))

    // Login input validation & ensuring error messages never echo submitted password/mobile
    val badMobileLogin = AuthInputValidator.validateBackendLoginInput("5123456789", "MySecretPass99")
    assertFalse(badMobileLogin.isValid)
    assertFalse(badMobileLogin.errorEn.contains("5123456789"))
    assertFalse(badMobileLogin.errorEn.contains("MySecretPass99"))
    assertTrue(badMobileLogin.errorHi.isNotBlank())

    val emptyPassLogin = AuthInputValidator.validateBackendLoginInput("9876543210", "")
    assertFalse(emptyPassLogin.isValid)
    assertTrue(emptyPassLogin.errorHi.isNotBlank())

    val validLogin = AuthInputValidator.validateBackendLoginInput("9876543210", "ValidPass1")
    assertTrue(validLogin.isValid)

    // Registration validation (name 2..120, Indian mobile, password 8..128 with letter + digit)
    assertFalse(AuthInputValidator.validateBackendRegistrationInput("A", "9876543210", "StrongPass1").isValid)
    assertFalse(AuthInputValidator.validateBackendRegistrationInput("Asha Devi", "9876543210", "short1").isValid)
    assertFalse(AuthInputValidator.validateBackendRegistrationInput("Asha Devi", "9876543210", "onlyletters").isValid)
    assertFalse(AuthInputValidator.validateBackendRegistrationInput("Asha Devi", "9876543210", "123456789").isValid)
    assertTrue(AuthInputValidator.validateBackendRegistrationInput("Asha Devi", "9876543210", "StrongPass1").isValid)
  }

  @Test
  fun testSensitiveDataRedactor_redactsJwtBearerPasswordsOtpAuthAndPostgresUrls() {
    val rawDiagnostic =
      """Error connecting to postgresql://nitya_admin:SuperSecretDbPass!@staging-db.internal:5432/nityaayu?sslmode=require """ +
        """and postgres://user2:Pass2@127.0.0.1:5432/db with header Authorization: CustomSecretToken999 """ +
        """and Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiI5OTkifQ.sig_123 """ +
        """payload {"password":"MyPassword123","otp":"482910","refreshToken":"ref_tok_secret","authorization":"SecretAuthVal"}"""

    val sanitized = SensitiveDataRedactor.sanitizeMessage(rawDiagnostic)

    assertFalse("Must redact postgresql:// URL", sanitized.contains("SuperSecretDbPass"))
    assertFalse("Must redact postgres:// URL", sanitized.contains("Pass2@127.0.0.1"))
    assertFalse("Must redact Authorization header token", sanitized.contains("CustomSecretToken999"))
    assertFalse("Must redact JWT", sanitized.contains("eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9"))
    assertFalse("Must redact password", sanitized.contains("MyPassword123"))
    assertFalse("Must redact OTP", sanitized.contains("482910"))
    assertFalse("Must redact refreshToken", sanitized.contains("ref_tok_secret"))
    assertFalse("Must redact JSON authorization", sanitized.contains("SecretAuthVal"))
    assertTrue(sanitized.contains("[REDACTED_DB_URL]"))
    assertTrue(sanitized.contains("[REDACTED"))
  }

  @Test
  fun testBackendClient_bilingualErrorMappingFor401InvalidCredentials409DuplicateMobile422And429() = runBlocking {
    val client = NityaAyuBackendClient(configuredBaseUrl = baseUrl)
    val authRepo = BackendAuthRepository(client)

    // 1. 401 INVALID_CREDENTIALS on login
    customHandler = { exchange ->
      val errPayload = JSONObject()
        .put("success", false)
        .put(
          "error",
          JSONObject()
            .put("code", "UNAUTHORIZED")
            .put("message", "Invalid mobile number or password")
        )
        .put("meta", JSONObject().put("requestId", "req-401-login"))
      sendJson(exchange, 401, errPayload, "req-401-login")
    }

    val login401 = authRepo.loginWithBackend("9876543210", "WrongPass123")
    assertTrue(login401 is BackendApiResult.Unauthorized)
    val unauth401 = login401 as BackendApiResult.Unauthorized
    assertEquals(BackendErrorCodes.INVALID_CREDENTIALS, unauth401.code)
    assertTrue(unauth401.messageEn.contains("Invalid mobile number or password", ignoreCase = true))
    assertTrue(unauth401.messageHi.contains("मोबाइल नंबर या पासवर्ड गलत है"))
    assertFalse("Failed login must never leak password in error message", unauth401.messageEn.contains("WrongPass123"))

    // 2. 409 DUPLICATE_MOBILE on registration
    customHandler = { exchange ->
      val errPayload = JSONObject()
        .put("success", false)
        .put(
          "error",
          JSONObject()
            .put("code", "CONFLICT")
            .put("message", "An account with this mobile number is already registered")
        )
        .put("meta", JSONObject().put("requestId", "req-409-dup"))
      sendJson(exchange, 409, errPayload, "req-409-dup")
    }

    val reg409 = authRepo.registerPatientWithBackend("Asha Devi", "9876543210", "ValidPass123")
    assertTrue(reg409 is BackendApiResult.ApiError)
    val err409 = reg409 as BackendApiResult.ApiError
    assertEquals(409, err409.statusCode)
    assertEquals(BackendErrorCodes.DUPLICATE_MOBILE, err409.code)
    assertTrue(err409.messageEn.contains("already registered", ignoreCase = true))
    assertTrue(err409.messageHi.contains("पहले से पंजीकृत"))

    // 3. 422 VALIDATION_ERROR from backend
    customHandler = { exchange ->
      val details = JSONArray().put(
        JSONObject().put("field", "password").put("message", "Password is too weak")
      )
      val errPayload = JSONObject()
        .put("success", false)
        .put(
          "error",
          JSONObject()
            .put("code", "VALIDATION_ERROR")
            .put("message", "Validation failed")
            .put("details", details)
        )
        .put("meta", JSONObject().put("requestId", "req-422-val"))
      sendJson(exchange, 422, errPayload, "req-422-val")
    }

    val login422 = authRepo.loginWithBackend("9876543210", "ValidPass123")
    assertTrue(login422 is BackendApiResult.ValidationError)
    val val422 = login422 as BackendApiResult.ValidationError
    assertEquals(1, val422.fieldIssues.size)
    assertEquals("Password is too weak", val422.fieldIssues.first())
    assertTrue(val422.messageHi.contains("डेटा सत्यापन त्रुटि"))

    // 4. 429 RATE_LIMITED
    customHandler = { exchange ->
      val errPayload = JSONObject()
        .put("success", false)
        .put(
          "error",
          JSONObject()
            .put("code", "RATE_LIMITED")
            .put("message", "Too many login attempts. Please retry later.")
        )
        .put("meta", JSONObject().put("requestId", "req-429-rate"))
      sendJson(exchange, 429, errPayload, "req-429-rate")
    }

    val login429 = authRepo.loginWithBackend("9876543210", "ValidPass123")
    assertTrue(login429 is BackendApiResult.ApiError)
    val err429 = login429 as BackendApiResult.ApiError
    assertEquals(429, err429.statusCode)
    assertEquals(BackendErrorCodes.RATE_LIMITED, err429.code)
    assertTrue(err429.messageHi.contains("अधिक प्रयास किए गए हैं"))
  }

  @Test
  fun testBackendAuthRepository_persistsEncryptedSessionOnLoginAndFailsClosedOnStorageFailure() = runBlocking {
    val client = NityaAyuBackendClient(configuredBaseUrl = baseUrl)
    val backingStore = InMemorySessionBackingStore()
    val testCipher = JvmTestAesGcmCipherEngine()
    val tokenStore = SecureSessionTokenStore(backingStore = backingStore, cipherEngine = testCipher)
    val authRepo = BackendAuthRepository(backendClient = client, tokenStore = tokenStore)

    customHandler = { exchange ->
      val response = JSONObject()
        .put("success", true)
        .put(
          "data",
          JSONObject()
            .put(
              "user",
              JSONObject()
                .put("id", "usr-pat-500")
                .put("mobile", "9876543210")
                .put("role", "PATIENT")
                .put("fullName", "Priya Verma")
                .put("isActive", true)
            )
            .put("accessToken", "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.pat500.sig")
            .put("expiresIn", "12h")
        )
        .put("meta", JSONObject().put("requestId", "req-login-500"))
      sendJson(exchange, 200, response, "req-login-500")
    }

    val loginRes = authRepo.loginWithBackend("9876543210", "SecurePass123")
    assertTrue(loginRes is BackendApiResult.Success)
    assertTrue("Repository must report server-authenticated state", authRepo.isServerAuthenticated())
    assertEquals(SessionVerificationStatus.SERVER_VERIFIED, authRepo.sessionState.value.verificationStatus)
    assertEquals(SessionSyncOrigin.SERVER_AUTHENTICATED, authRepo.sessionState.value.syncOrigin)
    assertTrue("Encrypted session must be saved in SecureSessionTokenStore", tokenStore.hasStoredSession())
    assertEquals("usr-pat-500", tokenStore.loadSession()?.user?.id)

    // Now test fail-closed behavior when tokenStore.saveSession() fails:
    // Login MUST fail and NEVER leave an unpersisted RAM-only authenticated session
    val failingTokenStore = object : SessionTokenStore {
      override fun saveSession(session: RemoteAuthSession, savedAtEpochMs: Long): Boolean = false
      override fun loadSession(): PersistedAuthSession? = null
      override fun clearSession() {}
      override fun hasStoredSession(): Boolean = false
    }
    val failingClient = NityaAyuBackendClient(configuredBaseUrl = baseUrl)
    val failingAuthRepo = BackendAuthRepository(backendClient = failingClient, tokenStore = failingTokenStore)

    val failedStoreLogin = failingAuthRepo.loginWithBackend("9876543210", "SecurePass123")
    assertTrue("Token storage failure must fail login closed", failedStoreLogin is BackendApiResult.ApiError)
    assertFalse("RAM token must be cleared when token storage fails", failingClient.hasActiveSessionToken())
    assertFalse("Repository must NOT claim server authentication when storage fails", failingAuthRepo.isServerAuthenticated())
  }

  @Test
  fun testBackendAuthRepository_restoreAndVerifyPersistedSession_handlesVerifiedExpiredAndOfflineStates() = runBlocking {
    val client = NityaAyuBackendClient(configuredBaseUrl = baseUrl, connectTimeoutMs = 500, readTimeoutMs = 300)
    val backingStore = InMemorySessionBackingStore()
    val testCipher = JvmTestAesGcmCipherEngine()
    val tokenStore = SecureSessionTokenStore(backingStore = backingStore, cipherEngine = testCipher)
    val authRepo = BackendAuthRepository(backendClient = client, tokenStore = tokenStore)

    val initialSession = RemoteAuthSession(
      user = RemoteAuthenticatedUser(
        id = "usr-restore-01",
        mobile = "9876543210",
        role = "PATIENT",
        fullName = "Vikram Rathore",
        isActive = true
      ),
      accessToken = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.restore01.sig",
      expiresIn = "12h"
    )
    assertTrue(tokenStore.saveSession(initialSession))

    // 1. Verified 200 OK from GET /api/v1/auth/me
    customHandler = { exchange ->
      val response = JSONObject()
        .put("success", true)
        .put(
          "data",
          JSONObject()
            .put("id", "usr-restore-01")
            .put("mobile", "9876543210")
            .put("role", "PATIENT")
            .put("fullName", "Vikram Rathore")
            .put("isActive", true)
        )
        .put("meta", JSONObject().put("requestId", "req-restore-ok"))
      sendJson(exchange, 200, response, "req-restore-ok")
    }

    val verifiedRestore = authRepo.restoreAndVerifyPersistedSession()
    assertTrue(verifiedRestore is SessionRestoreResult.Verified)
    assertTrue("Verified restore must mark isServerAuthenticated = true", authRepo.isServerAuthenticated())
    assertEquals(SessionVerificationStatus.SERVER_VERIFIED, authRepo.sessionState.value.verificationStatus)
    assertTrue(tokenStore.hasStoredSession())

    // 2. Network timeout during restore: must keep encrypted token in store, but NOT claim verified server auth
    customHandler = { exchange ->
      Thread.sleep(700)
      sendJson(exchange, 200, JSONObject().put("success", true))
    }

    val offlineRestore = authRepo.restoreAndVerifyPersistedSession()
    assertTrue("Network timeout must return OfflineUnverified", offlineRestore is SessionRestoreResult.OfflineUnverified)
    val offlineData = offlineRestore as SessionRestoreResult.OfflineUnverified
    assertTrue(offlineData.isTimeout)
    assertEquals("usr-restore-01", offlineData.cachedUser.id)
    assertTrue("Encrypted token MUST be preserved on network timeout", tokenStore.hasStoredSession())
    assertFalse("Offline cached session MUST NOT claim verified server authentication", authRepo.isServerAuthenticated())
    assertFalse("Active RAM bearer token must be cleared in unverified offline state", client.hasActiveSessionToken())
    assertEquals(
      SessionVerificationStatus.OFFLINE_CACHED_UNVERIFIED,
      authRepo.sessionState.value.verificationStatus
    )

    // 3. Expired/Revoked 401 TOKEN_EXPIRED during restore: must wipe encrypted token immediately
    customHandler = { exchange ->
      val errPayload = JSONObject()
        .put("success", false)
        .put(
          "error",
          JSONObject()
            .put("code", "TOKEN_EXPIRED")
            .put("message", "Access token has expired")
        )
        .put("meta", JSONObject().put("requestId", "req-restore-401"))
      sendJson(exchange, 401, errPayload, "req-restore-401")
    }

    val expiredRestore = authRepo.restoreAndVerifyPersistedSession()
    assertTrue("401 TOKEN_EXPIRED must return ExpiredOrRevoked", expiredRestore is SessionRestoreResult.ExpiredOrRevoked)
    assertFalse("Encrypted token MUST be wiped on 401 TOKEN_EXPIRED", tokenStore.hasStoredSession())
    assertFalse(authRepo.isServerAuthenticated())
    assertEquals(SessionVerificationStatus.EXPIRED_OR_REVOKED, authRepo.sessionState.value.verificationStatus)
    assertNull(authRepo.sessionState.value.user)
  }

  @Test
  fun testBackendAuthRepository_mutexSerializesConcurrentLoginRequests() = runBlocking {
    val client = NityaAyuBackendClient(configuredBaseUrl = baseUrl)
    val backingStore = InMemorySessionBackingStore()
    val testCipher = JvmTestAesGcmCipherEngine()
    val tokenStore = SecureSessionTokenStore(backingStore = backingStore, cipherEngine = testCipher)
    val authRepo = BackendAuthRepository(backendClient = client, tokenStore = tokenStore)

    val inFlightCount = java.util.concurrent.atomic.AtomicInteger(0)
    val maxObservedConcurrency = java.util.concurrent.atomic.AtomicInteger(0)

    customHandler = { exchange ->
      val current = inFlightCount.incrementAndGet()
      maxObservedConcurrency.updateAndGet { prev -> maxOf(prev, current) }
      Thread.sleep(120)
      inFlightCount.decrementAndGet()

      val response = JSONObject()
        .put("success", true)
        .put(
          "data",
          JSONObject()
            .put(
              "user",
              JSONObject()
                .put("id", "usr-mutex-01")
                .put("mobile", "9876543210")
                .put("role", "PATIENT")
                .put("fullName", "Mutex User")
                .put("isActive", true)
            )
            .put("accessToken", "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.mutex.sig")
            .put("expiresIn", "12h")
        )
      sendJson(exchange, 200, response)
    }

    val firstDeferred = async { authRepo.loginWithBackend("9876543210", "SecurePass123") }
    val secondDeferred = async { authRepo.loginWithBackend("9876543210", "SecurePass123") }

    val r1 = firstDeferred.await()
    val r2 = secondDeferred.await()

    assertTrue(r1 is BackendApiResult.Success)
    assertTrue(r2 is BackendApiResult.Success)
    assertEquals("Repository Mutex must prevent overlapping login requests", 1, maxObservedConcurrency.get())
  }

  // ===========================================================================
  // 6. CHECKPOINT 3: AUTHSCREEN REAL LOGIN/REGISTER & STRICT DEMO SEPARATION
  // ===========================================================================

  @Test
  fun testAuthScreenController_realLoginAndRegisterFailWhenBackendUrlEmpty_neverFallbackToDemo() = runBlocking {
    val unconfiguredClient = NityaAyuBackendClient(configuredBaseUrl = "")
    val backingStore = InMemorySessionBackingStore()
    val testCipher = JvmTestAesGcmCipherEngine()
    val tokenStore = SecureSessionTokenStore(backingStore = backingStore, cipherEngine = testCipher)
    val authRepo = BackendAuthRepository(backendClient = unconfiguredClient, tokenStore = tokenStore)

    val controller = PatientAuthFlowController(
      authRepository = authRepo,
      backendClient = unconfiguredClient,
      demoAuthProvider = DemoCredentialsProvider,
      isDebugSandboxEnabled = true
    )

    // 1. Primary Sign In MUST fail when Backend URL is empty — even when Debug Demo Sandbox is enabled!
    val loginOutcome = controller.submitRealPatientLogin("9876543210", "ValidPass123")
    assertTrue(
      "Primary Sign In must fail when Backend URL is empty and NEVER fall back to Demo",
      loginOutcome is PatientAuthSubmissionOutcome.Failed
    )
    val failedLogin = loginOutcome as PatientAuthSubmissionOutcome.Failed
    assertTrue(failedLogin.localizedMessage(isHindi = false).contains("Backend server URL is not configured", ignoreCase = true))
    assertTrue(failedLogin.localizedMessage(isHindi = true).contains("बैकएंड सर्वर URL कॉन्फ़िगर नहीं है"))
    assertFalse(authRepo.isServerAuthenticated())
    assertFalse(tokenStore.hasStoredSession())

    // 2. Primary Create Patient Account MUST also fail when Backend URL is empty — NEVER fall back to Demo!
    val regOutcome = controller.submitRealPatientRegistration("Asha Devi", "9876543210", "ValidPass123")
    assertTrue(
      "Primary Registration must fail when Backend URL is empty and NEVER fall back to Demo",
      regOutcome is PatientAuthSubmissionOutcome.Failed
    )
    val failedReg = regOutcome as PatientAuthSubmissionOutcome.Failed
    assertTrue(failedReg.localizedMessage(isHindi = false).contains("Backend server URL is not configured", ignoreCase = true))
    assertTrue(failedReg.localizedMessage(isHindi = true).contains("बैकएंड सर्वर URL कॉन्फ़िगर नहीं है"))
    assertFalse(authRepo.isServerAuthenticated())
    assertFalse(tokenStore.hasStoredSession())
  }

  @Test
  fun testAuthScreenController_surfacesBilingualErrorsFor401_409_422_429_andNetworkError_neverFallsBackToDemo() = runBlocking {
    val client = NityaAyuBackendClient(configuredBaseUrl = baseUrl, connectTimeoutMs = 400, readTimeoutMs = 300)
    val backingStore = InMemorySessionBackingStore()
    val testCipher = JvmTestAesGcmCipherEngine()
    val tokenStore = SecureSessionTokenStore(backingStore = backingStore, cipherEngine = testCipher)
    val authRepo = BackendAuthRepository(backendClient = client, tokenStore = tokenStore)

    val controller = PatientAuthFlowController(
      authRepository = authRepo,
      backendClient = client,
      demoAuthProvider = DemoCredentialsProvider,
      isDebugSandboxEnabled = true
    )

    // 1. 401 INVALID_CREDENTIALS
    customHandler = { exchange ->
      val errPayload = JSONObject()
        .put("success", false)
        .put(
          "error",
          JSONObject()
            .put("code", "UNAUTHORIZED")
            .put("message", "Invalid mobile number or password")
        )
      sendJson(exchange, 401, errPayload)
    }
    val out401 = controller.submitRealPatientLogin("9876543210", "WrongPass123")
    assertTrue(out401 is PatientAuthSubmissionOutcome.Failed)
    assertTrue((out401 as PatientAuthSubmissionOutcome.Failed).localizedMessage(false).contains("Invalid mobile number or password", ignoreCase = true))
    assertTrue(out401.localizedMessage(true).contains("मोबाइल नंबर या पासवर्ड गलत है"))

    // 2. 409 DUPLICATE_MOBILE
    customHandler = { exchange ->
      val errPayload = JSONObject()
        .put("success", false)
        .put(
          "error",
          JSONObject()
            .put("code", "CONFLICT")
            .put("message", "An account with this mobile number is already registered")
        )
      sendJson(exchange, 409, errPayload)
    }
    val out409 = controller.submitRealPatientRegistration("Asha Devi", "9876543210", "ValidPass123")
    assertTrue(out409 is PatientAuthSubmissionOutcome.Failed)
    assertTrue((out409 as PatientAuthSubmissionOutcome.Failed).localizedMessage(false).contains("already registered", ignoreCase = true))
    assertTrue(out409.localizedMessage(true).contains("पहले से पंजीकृत"))

    // 3. 422 VALIDATION_ERROR
    customHandler = { exchange ->
      val details = JSONArray().put(JSONObject().put("field", "fullName").put("message", "Name invalid"))
      val errPayload = JSONObject()
        .put("success", false)
        .put(
          "error",
          JSONObject()
            .put("code", "VALIDATION_ERROR")
            .put("message", "Validation failed")
            .put("details", details)
        )
      sendJson(exchange, 422, errPayload)
    }
    val out422 = controller.submitRealPatientRegistration("Asha Devi", "9876543210", "ValidPass123")
    assertTrue(out422 is PatientAuthSubmissionOutcome.Failed)
    assertTrue((out422 as PatientAuthSubmissionOutcome.Failed).localizedMessage(true).contains("डेटा सत्यापन त्रुटि"))

    // 4. 429 RATE_LIMITED
    customHandler = { exchange ->
      val errPayload = JSONObject()
        .put("success", false)
        .put(
          "error",
          JSONObject()
            .put("code", "RATE_LIMITED")
            .put("message", "Too many requests")
        )
      sendJson(exchange, 429, errPayload)
    }
    val out429 = controller.submitRealPatientLogin("9876543210", "ValidPass123")
    assertTrue(out429 is PatientAuthSubmissionOutcome.Failed)
    assertTrue((out429 as PatientAuthSubmissionOutcome.Failed).localizedMessage(true).contains("अधिक प्रयास किए गए हैं"))

    // 5. NetworkError (Timeout) — must fail and NEVER fall back to Demo Sandbox
    customHandler = { exchange ->
      Thread.sleep(650)
      sendJson(exchange, 200, JSONObject().put("success", true))
    }
    val outTimeout = controller.submitRealPatientLogin("9876543210", "ValidPass123")
    assertTrue("Network timeout on Real Login must fail and never fallback to Demo", outTimeout is PatientAuthSubmissionOutcome.Failed)
    assertTrue((outTimeout as PatientAuthSubmissionOutcome.Failed).localizedMessage(false).contains("timed out", ignoreCase = true))
    assertTrue(outTimeout.localizedMessage(true).contains("समय समाप्त"))
    assertFalse(authRepo.isServerAuthenticated())
  }

  @Test
  fun testAuthScreenController_duplicateTapProtectionAndSeparateDebugDemoSandboxGating() = runBlocking {
    val client = NityaAyuBackendClient(configuredBaseUrl = baseUrl)
    val backingStore = InMemorySessionBackingStore()
    val testCipher = JvmTestAesGcmCipherEngine()
    val tokenStore = SecureSessionTokenStore(backingStore = backingStore, cipherEngine = testCipher)
    val authRepo = BackendAuthRepository(backendClient = client, tokenStore = tokenStore)

    val debugController = PatientAuthFlowController(
      authRepository = authRepo,
      backendClient = client,
      demoAuthProvider = DemoCredentialsProvider,
      isDebugSandboxEnabled = true
    )

    customHandler = { exchange ->
      Thread.sleep(150)
      val response = JSONObject()
        .put("success", true)
        .put(
          "data",
          JSONObject()
            .put(
              "user",
              JSONObject()
                .put("id", "usr-cp3-01")
                .put("mobile", "9876543210")
                .put("role", "PATIENT")
                .put("fullName", "Asha Devi")
                .put("isActive", true)
            )
            .put("accessToken", "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.cp3.sig")
            .put("expiresIn", "12h")
        )
      sendJson(exchange, 200, response)
    }

    val firstTap = async { debugController.submitRealPatientLogin("9876543210", "ValidPass123") }
    delay(30)
    val duplicateTap = debugController.submitRealPatientLogin("9876543210", "ValidPass123")
    assertTrue(
      "Second tap while request is in flight must return IgnoredDuplicateTap",
      duplicateTap is PatientAuthSubmissionOutcome.IgnoredDuplicateTap
    )

    val firstResult = firstTap.await()
    assertTrue(firstResult is PatientAuthSubmissionOutcome.RealBackendAuthenticated)
    val verifiedSession = (firstResult as PatientAuthSubmissionOutcome.RealBackendAuthenticated).session
    assertEquals("usr-cp3-01", verifiedSession.user.id)
    assertTrue("Real backend login must persist encrypted session", tokenStore.hasStoredSession())
    assertTrue(authRepo.isServerAuthenticated())

    // Explicit Debug Demo Sandbox option clears active backend RAM token AND persisted encrypted session token
    val sandboxOutcome = debugController.enterOfflineDemoSandbox("9876543210", "demo")
    assertTrue(sandboxOutcome is PatientAuthSubmissionOutcome.OfflineDemoSandboxEntered)
    assertEquals("9876543210", (sandboxOutcome as PatientAuthSubmissionOutcome.OfflineDemoSandboxEntered).demoMobile)
    assertFalse("Entering Demo Sandbox must clear active backend RAM token", client.hasActiveSessionToken())
    assertFalse("Entering Demo Sandbox must clear persisted encrypted session token", tokenStore.hasStoredSession())
    assertEquals(AppSessionState.LOCAL_DEBUG_DEMO, authRepo.sessionState.value.appSessionState)

    // In Release mode (isDebugSandboxEnabled = false or ProductionDisabledAuthProvider), Demo Sandbox is blocked
    val releaseController = PatientAuthFlowController(
      authRepository = authRepo,
      backendClient = client,
      demoAuthProvider = ProductionDisabledAuthProvider,
      isDebugSandboxEnabled = false
    )
    val blockedSandbox = releaseController.enterOfflineDemoSandbox("9876543210", "demo")
    assertTrue("Demo Sandbox must be blocked when isDebugSandboxEnabled is false", blockedSandbox is PatientAuthSubmissionOutcome.Failed)
  }

  // ===========================================================================
  // 7. CHECKPOINT 4: SESSION STATE MACHINE, PROFILE API, ROOM MINIMIZATION & HOMECARE GUARD
  // ===========================================================================

  @Test
  fun testCheckpoint4_startupRestorationScenarios1To6_verifiedExpiredRevokedOfflineEmptyAndPostLogoutRestart() = runBlocking {
    val client = NityaAyuBackendClient(configuredBaseUrl = baseUrl, connectTimeoutMs = 500, readTimeoutMs = 300)
    val backingStore = InMemorySessionBackingStore()
    val testCipher = JvmTestAesGcmCipherEngine()
    val tokenStore = SecureSessionTokenStore(backingStore = backingStore, cipherEngine = testCipher)
    val profileDao = db.patientLocalProfileDao()

    fun createCoordinator(): SessionLifecycleCoordinator {
      val authRepo = BackendAuthRepository(backendClient = client, tokenStore = tokenStore)
      val patientRepo = BackendPatientRepository(backendClient = client, authRepository = authRepo, defaultDatabase = db)
      val homeCareRepo = BackendHomeCareRepository(backendClient = client, authRepository = authRepo)
      return SessionLifecycleCoordinator(
        backendClient = client,
        authRepository = authRepo,
        patientRepository = patientRepo,
        homeCareRepository = homeCareRepo,
        profileDao = profileDao,
        database = db,
        isDebugBuild = true
      )
    }

    // Scenario 5: Empty token store -> UNAUTHENTICATED + ActivePortal.AUTH
    val emptyCoordinator = createCoordinator()
    assertEquals(AppSessionState.INITIALIZING, emptyCoordinator.appSessionState.value)
    val emptyRestore = emptyCoordinator.restoreStartupSession()
    assertTrue(emptyRestore is SessionRestoreResult.NoStoredSession)
    assertEquals(AppSessionState.UNAUTHENTICATED, emptyCoordinator.appSessionState.value)
    assertEquals(ActivePortal.AUTH, emptyCoordinator.activePortal.value)

    // Save a valid encrypted session for Scenarios 1, 4, 2, 3
    val storedSession = RemoteAuthSession(
      user = RemoteAuthenticatedUser(
        id = "usr-cp4-101",
        mobile = "9876543210",
        role = "PATIENT",
        fullName = "Meera Kumari",
        isActive = true
      ),
      accessToken = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.cp4101.sig",
      expiresIn = "12h"
    )
    assertTrue(tokenStore.saveSession(storedSession))

    // Scenario 1: Valid persisted token + successful server verification (GET /api/v1/auth/me + GET /api/v1/patient/profile)
    customHandler = { exchange ->
      when (exchange.requestURI.path) {
        "/api/v1/auth/me" -> {
          val meJson = JSONObject()
            .put("success", true)
            .put(
              "data",
              JSONObject()
                .put("id", "usr-cp4-101")
                .put("mobile", "9876543210")
                .put("role", "PATIENT")
                .put("fullName", "Meera Kumari")
                .put("isActive", true)
            )
            .put("meta", JSONObject().put("requestId", "req-cp4-me-ok"))
          sendJson(exchange, 200, meJson, "req-cp4-me-ok")
        }
        "/api/v1/patient/profile" -> {
          val profJson = JSONObject()
            .put("success", true)
            .put(
              "data",
              JSONObject()
                .put("id", "prof-cp4-101")
                .put("patientId", "NA-PAT-2026-0101")
                .put("userId", "usr-cp4-101")
                .put("mobile", "9876543210")
                .put("fullName", "Meera Kumari")
                .put("bloodGroup", "O_POS")
                .put("bloodGroupDisplay", "O+")
                .put("address", JSONObject().put("city", "Jaipur").put("pincode", "302001"))
                .put(
                  "allergies",
                  JSONArray().put(JSONObject().put("allergen", "Sulfa").put("severity", "SEVERE"))
                )
                .put(
                  "importantMedicalInfo",
                  JSONObject().put("classification", "PATIENT_REPORTED")
                )
                .put("profileCompletionPercentage", 85)
            )
            .put("meta", JSONObject().put("requestId", "req-cp4-prof-ok"))
          sendJson(exchange, 200, profJson, "req-cp4-prof-ok")
        }
        else -> sendJson(exchange, 404, JSONObject().put("success", false))
      }
    }

    val verifiedCoordinator = createCoordinator()
    val verifiedRestore = verifiedCoordinator.restoreStartupSession()
    assertTrue(verifiedRestore is SessionRestoreResult.Verified)
    assertEquals(AppSessionState.SERVER_AUTHENTICATED, verifiedCoordinator.appSessionState.value)
    assertEquals(ActivePortal.PATIENT_PORTAL, verifiedCoordinator.activePortal.value)
    assertEquals("server_patient_usr-cp4-101", verifiedCoordinator.scopedPatientId.value)
    val loadedProfileState = verifiedCoordinator.patientRepository.profileState.value
    assertTrue(loadedProfileState is RemoteResourceState.Success)
    assertEquals("NA-PAT-2026-0101", (loadedProfileState as RemoteResourceState.Success).data.patientId)

    // Verify Room data minimization (FIND-CP4-002): bloodGroup and allergies in SQLite must be blank while city/pincode are cached
    val cachedRoomEntity = profileDao.getProfileForPatientOnce("server_patient_usr-cp4-101")
    assertNotNull(cachedRoomEntity)
    assertEquals("Clinical PHI bloodGroup must NOT be cached in plaintext SQLite", "", cachedRoomEntity!!.bloodGroup)
    assertEquals("O+", loadedProfileState.data.bloodGroupDisplay)
    assertEquals("Jaipur", cachedRoomEntity.city)
    assertEquals("302001", cachedRoomEntity.pincode)
    assertEquals("Sensitive allergies must NOT be cached in plaintext SQLite", "", cachedRoomEntity.allergies)
    assertFalse(cachedRoomEntity.isClinicianVerified)

    // Scenario 4: Network unavailable during startup restoration -> OFFLINE_UNVERIFIED (protected APIs blocked)
    customHandler = { exchange ->
      Thread.sleep(650)
      sendJson(exchange, 200, JSONObject().put("success", true))
    }
    val offlineCoordinator = createCoordinator()
    val offlineRestore = offlineCoordinator.restoreStartupSession()
    assertTrue(offlineRestore is SessionRestoreResult.OfflineUnverified)
    assertEquals(AppSessionState.OFFLINE_UNVERIFIED, offlineCoordinator.appSessionState.value)
    assertFalse(offlineCoordinator.authRepository.isServerAuthenticated())
    assertTrue("Encrypted token must remain stored when offline", tokenStore.hasStoredSession())
    val blockedProfileInOffline = offlineCoordinator.patientRepository.getProfile()
    assertTrue("Profile API must be blocked in OFFLINE_UNVERIFIED", blockedProfileInOffline is BackendApiResult.OfflineMode)
    val blockedHomeCareInOffline = offlineCoordinator.homeCareRepository.listBookings()
    assertTrue("HomeCare API must be blocked in OFFLINE_UNVERIFIED", blockedHomeCareInOffline is BackendApiResult.OfflineMode)

    // Scenario 2: Expired token (401 TOKEN_EXPIRED) -> SESSION_EXPIRED + token wiped
    customHandler = { exchange ->
      val errPayload = JSONObject()
        .put("success", false)
        .put("error", JSONObject().put("code", "TOKEN_EXPIRED").put("message", "Session token expired"))
      sendJson(exchange, 401, errPayload)
    }
    val expiredCoordinator = createCoordinator()
    val expiredRestore = expiredCoordinator.restoreStartupSession()
    assertTrue(expiredRestore is SessionRestoreResult.ExpiredOrRevoked)
    assertEquals(AppSessionState.SESSION_EXPIRED, expiredCoordinator.appSessionState.value)
    assertEquals(ActivePortal.AUTH, expiredCoordinator.activePortal.value)
    assertFalse("Expired token must be wiped from SecureSessionTokenStore", tokenStore.hasStoredSession())

    // Scenario 3: Revoked token (401 INVALID_TOKEN) -> SESSION_EXPIRED + token wiped
    assertTrue(tokenStore.saveSession(storedSession))
    customHandler = { exchange ->
      val errPayload = JSONObject()
        .put("success", false)
        .put("error", JSONObject().put("code", "INVALID_TOKEN").put("message", "Token has been revoked"))
      sendJson(exchange, 401, errPayload)
    }
    val revokedCoordinator = createCoordinator()
    val revokedRestore = revokedCoordinator.restoreStartupSession()
    assertTrue(revokedRestore is SessionRestoreResult.ExpiredOrRevoked)
    assertEquals(AppSessionState.SESSION_EXPIRED, revokedCoordinator.appSessionState.value)
    assertEquals(ActivePortal.AUTH, revokedCoordinator.activePortal.value)
    assertFalse("Revoked token must be wiped from SecureSessionTokenStore", tokenStore.hasStoredSession())

    // Scenario 6: App restart after logout -> UNAUTHENTICATED, no residual token or Room cache
    customHandler = { exchange ->
      val okPayload = JSONObject()
        .put("success", true)
        .put("data", JSONObject().put("loggedOut", true).put("revokedAt", "2026-11-12T10:00:00Z"))
      sendJson(exchange, 200, okPayload)
    }
    assertTrue(tokenStore.saveSession(storedSession))
    verifiedCoordinator.performLogout()
    assertFalse("Logout must wipe encrypted token", tokenStore.hasStoredSession())
    assertNull("Logout must delete server patient Room cache", profileDao.getProfileForPatientOnce("server_patient_usr-cp4-101"))

    val restartAfterLogoutCoordinator = createCoordinator()
    val restartResult = restartAfterLogoutCoordinator.restoreStartupSession()
    assertTrue(restartResult is SessionRestoreResult.NoStoredSession)
    assertEquals(AppSessionState.UNAUTHENTICATED, restartAfterLogoutCoordinator.appSessionState.value)
    assertEquals(ActivePortal.AUTH, restartAfterLogoutCoordinator.activePortal.value)
  }

  @Test
  fun testCheckpoint4_scenarios7To10_accountSwitchIsolation_guestPreviewReadOnly_demoVsServerSeparation_andReleaseBlock() = runBlocking {
    val client = NityaAyuBackendClient(configuredBaseUrl = baseUrl)
    val backingStore = InMemorySessionBackingStore()
    val testCipher = JvmTestAesGcmCipherEngine()
    val tokenStore = SecureSessionTokenStore(backingStore = backingStore, cipherEngine = testCipher)
    val profileDao = db.patientLocalProfileDao()
    val authRepo = BackendAuthRepository(backendClient = client, tokenStore = tokenStore)
    val patientRepo = BackendPatientRepository(backendClient = client, authRepository = authRepo, defaultDatabase = db)
    val homeCareRepo = BackendHomeCareRepository(backendClient = client, authRepository = authRepo)
    val coordinator = SessionLifecycleCoordinator(
      backendClient = client,
      authRepository = authRepo,
      patientRepository = patientRepo,
      homeCareRepository = homeCareRepo,
      profileDao = profileDao,
      database = db,
      isDebugBuild = true
    )

    // Scenario 7: Patient A login -> profile loaded -> Patient A logout -> Patient B login (zero data leakage)
    val sessionA = RemoteAuthSession(
      user = RemoteAuthenticatedUser(
        id = "usr-patient-A",
        mobile = "9876543210",
        role = "PATIENT",
        fullName = "Patient A",
        isActive = true
      ),
      accessToken = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.patA.sig",
      expiresIn = "12h"
    )
    val sessionB = RemoteAuthSession(
      user = RemoteAuthenticatedUser(
        id = "usr-patient-B",
        mobile = "9123456789",
        role = "PATIENT",
        fullName = "Patient B",
        isActive = true
      ),
      accessToken = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.patB.sig",
      expiresIn = "12h"
    )

    customHandler = { exchange ->
      when (exchange.requestURI.path) {
        "/api/v1/patient/profile" -> {
          val authHeader = exchange.requestHeaders.getFirst("Authorization").orEmpty()
          val isA = authHeader.contains("patA")
          val userId = if (isA) "usr-patient-A" else "usr-patient-B"
          val patCode = if (isA) "NA-PAT-AAAA" else "NA-PAT-BBBB"
          val name = if (isA) "Patient A" else "Patient B"
          val blood = if (isA) "A+" else "B+"
          val city = if (isA) "Udaipur" else "Jodhpur"
          val profJson = JSONObject()
            .put("success", true)
            .put(
              "data",
              JSONObject()
                .put("id", "prof-$userId")
                .put("patientId", patCode)
                .put("userId", userId)
                .put("mobile", if (isA) "9876543210" else "9123456789")
                .put("fullName", name)
                .put("bloodGroup", if (isA) "A_POS" else "B_POS")
                .put("bloodGroupDisplay", blood)
                .put("address", JSONObject().put("city", city).put("pincode", "313001"))
                .put("importantMedicalInfo", JSONObject().put("classification", "PATIENT_REPORTED"))
            )
          sendJson(exchange, 200, profJson)
        }
        "/api/v1/auth/logout" -> {
          sendJson(
            exchange,
            200,
            JSONObject().put("success", true).put("data", JSONObject().put("loggedOut", true))
          )
        }
        else -> sendJson(exchange, 404, JSONObject().put("success", false))
      }
    }

    assertTrue(coordinator.onVerifiedPatientSessionHandoff(sessionA))
    assertEquals("server_patient_usr-patient-A", coordinator.scopedPatientId.value)
    assertEquals("usr-patient-A", patientRepo.activeOwnerUserId)
    assertNotNull("Patient A minimal Room cache should exist while A is active", profileDao.getProfileForPatientOnce("server_patient_usr-patient-A"))

    // Logout Patient A and login Patient B
    coordinator.performLogout()
    assertNull("Patient A in-memory owner must be cleared on logout", patientRepo.activeOwnerUserId)
    assertNull("Patient A Room cache must be deleted on logout", profileDao.getProfileForPatientOnce("server_patient_usr-patient-A"))

    assertTrue(coordinator.onVerifiedPatientSessionHandoff(sessionB))
    assertEquals("server_patient_usr-patient-B", coordinator.scopedPatientId.value)
    assertEquals("usr-patient-B", patientRepo.activeOwnerUserId)
    val profileB = (patientRepo.profileState.value as RemoteResourceState.Success).data
    assertEquals("NA-PAT-BBBB", profileB.patientId)
    assertEquals("Patient B", profileB.fullName)
    assertNull("Patient A Room cache must remain absent when Patient B is logged in", profileDao.getProfileForPatientOnce("server_patient_usr-patient-A"))
    assertNotNull("Patient B Room cache must exist", profileDao.getProfileForPatientOnce("server_patient_usr-patient-B"))

    // Also verify cross-patient ownership mismatch rejection (if server ever returned Patient A's userId while Patient B is active)
    customHandler = { exchange ->
      val mismatchedProf = JSONObject()
        .put("success", true)
        .put(
          "data",
          JSONObject()
            .put("id", "prof-wrong")
            .put("patientId", "NA-PAT-AAAA")
            .put("userId", "usr-patient-A")
            .put("fullName", "Patient A")
        )
      sendJson(exchange, 200, mismatchedProf)
    }
    val mismatchRes = patientRepo.loadAuthenticatedPatientProfile(expectedUser = sessionB.user, profileDao = profileDao)
    assertTrue("Cross-user profile must be rejected with 403 ApiError", mismatchRes is BackendApiResult.ApiError)
    assertEquals(403, (mismatchRes as BackendApiResult.ApiError).statusCode)
    assertNull("Active owner must be cleared on ownership mismatch", patientRepo.activeOwnerUserId)

    // Scenario 8: Guest Preview is strictly read-only, clears tokens, and blocks server & local mutations
    assertTrue(coordinator.onEnterGuestPreview("guest_test_1"))
    assertEquals(AppSessionState.GUEST_PREVIEW, coordinator.appSessionState.value)
    assertFalse("Guest Preview must NOT allow local patient data mutations", coordinator.canMutateLocalPatientData())
    assertFalse("Guest Preview must NOT allow repository mutations", authRepo.canMutatePatientDataInCurrentMode())
    assertFalse("Guest Preview must wipe stored encrypted server token", tokenStore.hasStoredSession())
    assertFalse("Guest Preview must wipe active RAM bearer token", client.hasActiveSessionToken())
    assertTrue("Profile API blocked in Guest Preview", patientRepo.getProfile() is BackendApiResult.Unauthorized)
    assertTrue("HomeCare API blocked in Guest Preview", homeCareRepo.listBookings() is BackendApiResult.Unauthorized)

    // Scenario 9: Strict separation between Debug Demo (LOCAL_DEBUG_DEMO) and Server Session (SERVER_AUTHENTICATED)
    assertTrue(tokenStore.saveSession(sessionB))
    client.setAuthenticatedSession(sessionB.user, sessionB.accessToken)
    assertTrue(coordinator.onEnterDebugDemoSandbox("9876543210"))
    assertEquals(AppSessionState.LOCAL_DEBUG_DEMO, coordinator.appSessionState.value)
    assertFalse("LOCAL_DEBUG_DEMO must never report isServerAuthenticated = true", authRepo.isServerAuthenticated())
    assertFalse("Entering Demo Sandbox must wipe persisted encrypted token", tokenStore.hasStoredSession())
    assertFalse("Entering Demo Sandbox must wipe RAM token", client.hasActiveSessionToken())

    // Scenario 10: Demo Sandbox unavailable in Release build
    val releaseCoordinator = SessionLifecycleCoordinator(
      backendClient = client,
      authRepository = authRepo,
      patientRepository = patientRepo,
      homeCareRepository = homeCareRepo,
      profileDao = profileDao,
      database = db,
      isDebugBuild = false
    )
    assertFalse("Release build must block onEnterDebugDemoSandbox", releaseCoordinator.onEnterDebugDemoSandbox("9876543210"))
    assertFalse("Release build must block enterDebugDemoSandboxSession", authRepo.enterDebugDemoSandboxSession("9876543210", isDebugBuild = false))
  }

  @Test
  fun testCheckpoint4_scenarios11To14_homeCareGating_profileStates_concurrentDeduplication_andUniform401Propagation() = runBlocking {
    val client = NityaAyuBackendClient(configuredBaseUrl = baseUrl)
    val backingStore = InMemorySessionBackingStore()
    val testCipher = JvmTestAesGcmCipherEngine()
    val tokenStore = SecureSessionTokenStore(backingStore = backingStore, cipherEngine = testCipher)
    val profileDao = db.patientLocalProfileDao()
    val authRepo = BackendAuthRepository(backendClient = client, tokenStore = tokenStore)
    val patientRepo = BackendPatientRepository(backendClient = client, authRepository = authRepo, defaultDatabase = db)
    val homeCareRepo = BackendHomeCareRepository(backendClient = client, authRepository = authRepo)
    val coordinator = SessionLifecycleCoordinator(
      backendClient = client,
      authRepository = authRepo,
      patientRepository = patientRepo,
      homeCareRepository = homeCareRepo,
      profileDao = profileDao,
      database = db,
      isDebugBuild = true
    )

    // Scenario 11: HomeCare API blocked without verified SERVER_AUTHENTICATED session
    val sampleBookingReq = CreateHomeCareBookingRequest(
      serviceType = "STAFF_NURSE",
      shiftType = "MORNING",
      serviceDate = "2026-11-15",
      address = "Ward 4",
      city = "Jaipur",
      state = "Rajasthan",
      pincode = "302001"
    )
    assertTrue("Unauthenticated listBookings must be blocked", homeCareRepo.listBookings() is BackendApiResult.Unauthorized)
    assertTrue("Unauthenticated createBooking must be blocked", homeCareRepo.createBooking(sampleBookingReq) is BackendApiResult.Unauthorized)
    assertTrue("Unauthenticated cancelBooking must be blocked", homeCareRepo.cancelBooking("bk-1", "test") is BackendApiResult.Unauthorized)

    coordinator.onEnterDebugDemoSandbox("9876543210")
    assertTrue("Demo mode listBookings must be blocked", homeCareRepo.listBookings() is BackendApiResult.Unauthorized)
    assertTrue("Demo mode createBooking must be blocked", homeCareRepo.createBooking(sampleBookingReq) is BackendApiResult.Unauthorized)

    // Scenario 13: Duplicate concurrent startup restoration & duplicate concurrent profile requests
    val validSession = RemoteAuthSession(
      user = RemoteAuthenticatedUser(
        id = "usr-dedup-01",
        mobile = "9876543210",
        role = "PATIENT",
        fullName = "Kiran Sharma",
        isActive = true
      ),
      accessToken = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.dedup01.sig",
      expiresIn = "12h"
    )
    assertTrue(tokenStore.saveSession(validSession))

    val meCallCount = java.util.concurrent.atomic.AtomicInteger(0)
    val profileCallCount = java.util.concurrent.atomic.AtomicInteger(0)

    customHandler = { exchange ->
      when (exchange.requestURI.path) {
        "/api/v1/auth/me" -> {
          meCallCount.incrementAndGet()
          Thread.sleep(120)
          val meJson = JSONObject()
            .put("success", true)
            .put(
              "data",
              JSONObject()
                .put("id", "usr-dedup-01")
                .put("mobile", "9876543210")
                .put("role", "PATIENT")
                .put("fullName", "Kiran Sharma")
                .put("isActive", true)
            )
          sendJson(exchange, 200, meJson)
        }
        "/api/v1/patient/profile" -> {
          profileCallCount.incrementAndGet()
          Thread.sleep(120)
          val profJson = JSONObject()
            .put("success", true)
            .put(
              "data",
              JSONObject()
                .put("id", "prof-dedup-01")
                .put("patientId", "NA-PAT-DEDUP")
                .put("userId", "usr-dedup-01")
                .put("mobile", "9876543210")
                .put("fullName", "Kiran Sharma")
                .put("bloodGroup", "AB_POS")
                .put("bloodGroupDisplay", "AB+")
                .put("importantMedicalInfo", JSONObject().put("classification", "PATIENT_REPORTED"))
            )
          sendJson(exchange, 200, profJson)
        }
        else -> sendJson(exchange, 404, JSONObject().put("success", false))
      }
    }

    val restoreJob1 = async { authRepo.restoreAndVerifyPersistedSession() }
    val restoreJob2 = async { authRepo.restoreAndVerifyPersistedSession() }
    val r1 = restoreJob1.await()
    val r2 = restoreJob2.await()
    assertTrue(r1 is SessionRestoreResult.Verified)
    assertTrue(r2 is SessionRestoreResult.Verified)
    assertEquals("Concurrent restoreAndVerifyPersistedSession calls must be deduplicated into 1 HTTP request", 1, meCallCount.get())

    val profJob1 = async { patientRepo.loadAuthenticatedPatientProfile(validSession.user, profileDao) }
    val profJob2 = async { patientRepo.loadAuthenticatedPatientProfile(validSession.user, profileDao) }
    val p1 = profJob1.await()
    val p2 = profJob2.await()
    assertTrue(p1 is BackendApiResult.Success)
    assertTrue(p2 is BackendApiResult.Success)
    assertEquals("Concurrent loadAuthenticatedPatientProfile calls must be deduplicated into 1 HTTP request", 1, profileCallCount.get())

    // Scenario 12: Profile API Validation (422) and Server Error (500) states
    customHandler = { exchange ->
      val details = JSONArray().put(JSONObject().put("field", "pincode").put("message", "Invalid pincode"))
      val errPayload = JSONObject()
        .put("success", false)
        .put("error", JSONObject().put("code", "VALIDATION_ERROR").put("message", "Invalid profile input").put("details", details))
      sendJson(exchange, 422, errPayload)
    }
    val update422 = patientRepo.updateProfile(UpdatePatientProfileRequest(pincode = "999999"))
    assertTrue(update422 is BackendApiResult.ValidationError)
    assertTrue(patientRepo.profileState.value is RemoteResourceState.ValidationError)

    customHandler = { exchange ->
      val errPayload = JSONObject()
        .put("success", false)
        .put("error", JSONObject().put("code", "INTERNAL_ERROR").put("message", "Database error"))
      sendJson(exchange, 500, errPayload)
    }
    val prof500 = patientRepo.getProfile()
    assertTrue(prof500 is BackendApiResult.ApiError)
    assertTrue(patientRepo.profileState.value is RemoteResourceState.ServerError)
    assertNull("Error on profile fetch must clear activeOwnerUserId so stale profile is never shown", patientRepo.activeOwnerUserId)

    // Scenario 14: Uniform propagation of 401 session invalidation across the entire app
    assertTrue(coordinator.onVerifiedPatientSessionHandoff(validSession))
    assertEquals(AppSessionState.SERVER_AUTHENTICATED, coordinator.appSessionState.value)
    assertEquals(ActivePortal.PATIENT_PORTAL, coordinator.activePortal.value)

    customHandler = { exchange ->
      val err401 = JSONObject()
        .put("success", false)
        .put("error", JSONObject().put("code", "TOKEN_EXPIRED").put("message", "Access token expired mid-session"))
      sendJson(exchange, 401, err401)
    }

    val bookings401 = homeCareRepo.listBookings()
    assertTrue(bookings401 is BackendApiResult.Unauthorized)
    assertEquals("401 on any protected API must transition AuthRepository to SESSION_EXPIRED", AppSessionState.SESSION_EXPIRED, authRepo.sessionState.value.appSessionState)
    assertEquals("401 on any protected API must transition Coordinator to SESSION_EXPIRED", AppSessionState.SESSION_EXPIRED, coordinator.appSessionState.value)
    assertEquals("401 on any protected API must route Coordinator back to AUTH portal", ActivePortal.AUTH, coordinator.activePortal.value)
    assertFalse("401 must wipe encrypted token store", tokenStore.hasStoredSession())
    assertFalse("401 must wipe RAM bearer token", client.hasActiveSessionToken())
    assertTrue("401 must transition PatientRepository profileState to Unauthorized", patientRepo.profileState.value is RemoteResourceState.Unauthorized)
  }

  private class InMemoryPatientLocalProfileDao : com.example.data.local.dao.PatientLocalProfileDao {
    private val map = java.util.concurrent.ConcurrentHashMap<String, com.example.data.local.entity.PatientLocalProfileEntity>()
    private val flows = java.util.concurrent.ConcurrentHashMap<String, kotlinx.coroutines.flow.MutableStateFlow<com.example.data.local.entity.PatientLocalProfileEntity?>>()

    private fun flowFor(patientId: String): kotlinx.coroutines.flow.MutableStateFlow<com.example.data.local.entity.PatientLocalProfileEntity?> {
      return flows.getOrPut(patientId) { kotlinx.coroutines.flow.MutableStateFlow(map[patientId]) }
    }

    override fun getProfileForPatient(patientId: String): kotlinx.coroutines.flow.Flow<com.example.data.local.entity.PatientLocalProfileEntity?> {
      return flowFor(patientId)
    }

    override suspend fun getProfileForPatientOnce(patientId: String): com.example.data.local.entity.PatientLocalProfileEntity? {
      return map[patientId]
    }

    override suspend fun upsert(profile: com.example.data.local.entity.PatientLocalProfileEntity) {
      map[profile.patientId] = profile
      flowFor(profile.patientId).value = profile
    }

    override suspend fun deleteForPatient(patientId: String) {
      map.remove(patientId)
      flows[patientId]?.value = null
    }

    override suspend fun deleteExpiredGuestProfiles(
      cutoffTimestamp: Long,
      activeGuestSessionId: String?
    ): Int {
      val toRemove = map.keys.filter {
        it.startsWith("guest_") &&
          it != activeGuestSessionId &&
          (map[it]?.updatedAt ?: 0L) < cutoffTimestamp
      }
      toRemove.forEach { deleteForPatient(it) }
      return toRemove.size
    }

    override suspend fun deleteGuestProfileForSession(guestSessionId: String): Int {
      val existed = map.containsKey(guestSessionId)
      deleteForPatient(guestSessionId)
      return if (existed) 1 else 0
    }
  }

  @Test
  fun testCheckpoint4Remediation_findCp4005_inFlightProfileCancellationOnLogoutAndAccountSwitch_andNoCancellationNetworkError() = runBlocking {
    val client = NityaAyuBackendClient(configuredBaseUrl = baseUrl)
    val backingStore = InMemorySessionBackingStore()
    val testCipher = JvmTestAesGcmCipherEngine()
    val tokenStore = SecureSessionTokenStore(backingStore = backingStore, cipherEngine = testCipher)
    val profileDao = db.patientLocalProfileDao()
    val authRepo = BackendAuthRepository(backendClient = client, tokenStore = tokenStore)
    val patientRepo = BackendPatientRepository(backendClient = client, authRepository = authRepo, defaultDatabase = db)
    val homeCareRepo = BackendHomeCareRepository(backendClient = client, authRepository = authRepo)
    val coordinator = SessionLifecycleCoordinator(
      backendClient = client,
      authRepository = authRepo,
      patientRepository = patientRepo,
      homeCareRepository = homeCareRepo,
      profileDao = profileDao,
      database = db,
      isDebugBuild = true
    )

    val sessionA = RemoteAuthSession(
      user = RemoteAuthenticatedUser(
        id = "usr-race-A",
        mobile = "9876543210",
        role = "PATIENT",
        fullName = "Patient Race A",
        isActive = true
      ),
      accessToken = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.raceA.sig",
      expiresIn = "12h"
    )
    val sessionB = RemoteAuthSession(
      user = RemoteAuthenticatedUser(
        id = "usr-race-B",
        mobile = "9123456789",
        role = "PATIENT",
        fullName = "Patient Race B",
        isActive = true
      ),
      accessToken = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.raceB.sig",
      expiresIn = "12h"
    )

    fun jsonProfileForA(city: String = "Kota") = JSONObject()
      .put("success", true)
      .put(
        "data",
        JSONObject()
          .put("id", "prof-race-A")
          .put("patientId", "NA-PAT-RACE-A")
          .put("userId", "usr-race-A")
          .put("mobile", "9876543210")
          .put("fullName", "Patient Race A")
          .put("bloodGroup", "O_POS")
          .put("bloodGroupDisplay", "O+")
          .put("address", JSONObject().put("city", city).put("pincode", "324001"))
          .put("importantMedicalInfo", JSONObject().put("classification", "PATIENT_REPORTED"))
      )

    fun jsonProfileForB(city: String = "Ajmer") = JSONObject()
      .put("success", true)
      .put(
        "data",
        JSONObject()
          .put("id", "prof-race-B")
          .put("patientId", "NA-PAT-RACE-B")
          .put("userId", "usr-race-B")
          .put("mobile", "9123456789")
          .put("fullName", "Patient Race B")
          .put("bloodGroup", "B_POS")
          .put("bloodGroupDisplay", "B+")
          .put("address", JSONObject().put("city", city).put("pincode", "305001"))
          .put("importantMedicalInfo", JSONObject().put("classification", "PATIENT_REPORTED"))
      )

    // 1 & 8. Patient A GET in flight -> Logout: cancelled/rejected and stale response after logout never re-activates session or writes to Room
    assertTrue(authRepo.acceptVerifiedAuthSession(sessionA))
    val slowProfileStarted = java.util.concurrent.CountDownLatch(1)

    customHandler = { exchange ->
      when (exchange.requestURI.path) {
        "/api/v1/patient/profile" -> {
          val authHeader = exchange.requestHeaders.getFirst("Authorization").orEmpty()
          if (authHeader.contains("raceA")) {
            slowProfileStarted.countDown()
            Thread.sleep(280)
            sendJson(exchange, 200, jsonProfileForA())
          } else {
            sendJson(exchange, 200, jsonProfileForB())
          }
        }
        "/api/v1/auth/logout" -> {
          sendJson(exchange, 200, JSONObject().put("success", true).put("data", JSONObject().put("loggedOut", true)))
        }
        else -> sendJson(exchange, 404, JSONObject().put("success", false))
      }
    }

    val inFlightLogoutJob = async(kotlinx.coroutines.Dispatchers.IO) {
      patientRepo.loadAuthenticatedPatientProfile(expectedUser = sessionA.user, profileDao = profileDao)
    }
    assertTrue("In-flight GET profile request for Patient A should start", slowProfileStarted.await(2, java.util.concurrent.TimeUnit.SECONDS))

    coordinator.performLogout()
    val inFlightLogoutOutcome = inFlightLogoutJob.await()

    assertFalse(
      "Stale in-flight GET profile response after logout must NEVER succeed or be reported as NetworkError",
      inFlightLogoutOutcome is BackendApiResult.Success || inFlightLogoutOutcome is BackendApiResult.NetworkError
    )
    assertNull("Active owner must remain null after logout", patientRepo.activeOwnerUserId)
    assertTrue(
      "Profile state must remain Idle after logout (never overwritten by stale in-flight response)",
      patientRepo.profileState.value is RemoteResourceState.Idle
    )
    assertNull(
      "Stale in-flight GET response for Patient A must NEVER write to Room after logout",
      profileDao.getProfileForPatientOnce("server_patient_usr-race-A")
    )

    // 2. Patient A GET in flight -> Patient B login (Account Switch)
    assertTrue(authRepo.acceptVerifiedAuthSession(sessionA))
    val switchLatch = java.util.concurrent.CountDownLatch(1)
    customHandler = { exchange ->
      when (exchange.requestURI.path) {
        "/api/v1/patient/profile" -> {
          val authHeader = exchange.requestHeaders.getFirst("Authorization").orEmpty()
          if (authHeader.contains("raceA")) {
            switchLatch.countDown()
            Thread.sleep(280)
            sendJson(exchange, 200, jsonProfileForA())
          } else {
            sendJson(exchange, 200, jsonProfileForB())
          }
        }
        else -> sendJson(exchange, 404, JSONObject().put("success", false))
      }
    }

    val stalePatientAJob = async(kotlinx.coroutines.Dispatchers.IO) {
      patientRepo.loadAuthenticatedPatientProfile(expectedUser = sessionA.user, profileDao = profileDao)
    }
    assertTrue(switchLatch.await(2, java.util.concurrent.TimeUnit.SECONDS))

    assertTrue(coordinator.onVerifiedPatientSessionHandoff(sessionB))
    val staleAResult = stalePatientAJob.await()

    assertFalse("Stale Patient A GET profile must be rejected after switching to Patient B", staleAResult is BackendApiResult.Success)
    assertEquals("Active owner must be Patient B", "usr-race-B", patientRepo.activeOwnerUserId)
    val finalProfileState = patientRepo.profileState.value
    assertTrue(finalProfileState is RemoteResourceState.Success)
    assertEquals("NA-PAT-RACE-B", (finalProfileState as RemoteResourceState.Success).data.patientId)
    assertNull(
      "Patient A Room cache must NOT be written by late GET response after account switch",
      profileDao.getProfileForPatientOnce("server_patient_usr-race-A")
    )
    assertNotNull(
      "Patient B Room cache must exist",
      profileDao.getProfileForPatientOnce("server_patient_usr-race-B")
    )

    fun isPatchRequest(exchange: com.sun.net.httpserver.HttpExchange): Boolean {
      return exchange.requestMethod.equals("PATCH", ignoreCase = true) ||
        exchange.requestHeaders.getFirst("X-HTTP-Method-Override").equals("PATCH", ignoreCase = true)
    }

    // 3. Patient A PATCH (updateProfile) in flight -> Logout
    val patchLogoutLatch = java.util.concurrent.CountDownLatch(1)
    customHandler = { exchange ->
      when (exchange.requestURI.path) {
        "/api/v1/patient/profile" -> {
          if (isPatchRequest(exchange)) {
            patchLogoutLatch.countDown()
            Thread.sleep(280)
            sendJson(exchange, 200, jsonProfileForA(city = "Udaipur"))
          } else {
            sendJson(exchange, 200, jsonProfileForA())
          }
        }
        "/api/v1/auth/logout" -> {
          sendJson(exchange, 200, JSONObject().put("success", true).put("data", JSONObject().put("loggedOut", true)))
        }
        else -> sendJson(exchange, 404, JSONObject().put("success", false))
      }
    }
    assertTrue(coordinator.onVerifiedPatientSessionHandoff(sessionA))

    val inFlightPatchLogoutJob = async(kotlinx.coroutines.Dispatchers.IO) {
      patientRepo.updateProfile(
        request = UpdatePatientProfileRequest(city = "Udaipur"),
        profileDao = profileDao
      )
    }
    assertTrue("In-flight PATCH for Patient A should start", patchLogoutLatch.await(2, java.util.concurrent.TimeUnit.SECONDS))
    coordinator.performLogout()
    val patchLogoutResult = inFlightPatchLogoutJob.await()
    assertTrue(
      "In-flight PATCH cancelled by logout must return Unauthorized (never Success or NetworkError)",
      patchLogoutResult is BackendApiResult.Unauthorized
    )
    assertNull("Active owner must be null after logout during PATCH", patientRepo.activeOwnerUserId)
    assertTrue("Profile state must be Idle after logout during PATCH", patientRepo.profileState.value is RemoteResourceState.Idle)
    assertNull("Patient A Room cache must be empty after logout during PATCH", profileDao.getProfileForPatientOnce("server_patient_usr-race-A"))

    // 4. Patient A PATCH in flight (200 OK) -> Patient B login (Account Switch)
    customHandler = { exchange ->
      when (exchange.requestURI.path) {
        "/api/v1/patient/profile" -> {
          val authHeader = exchange.requestHeaders.getFirst("Authorization").orEmpty()
          if (authHeader.contains("raceA")) {
            sendJson(exchange, 200, jsonProfileForA())
          } else {
            sendJson(exchange, 200, jsonProfileForB())
          }
        }
        else -> sendJson(exchange, 404, JSONObject().put("success", false))
      }
    }
    assertTrue(coordinator.onVerifiedPatientSessionHandoff(sessionA))

    val patchSwitch200Latch = java.util.concurrent.CountDownLatch(1)
    customHandler = { exchange ->
      when (exchange.requestURI.path) {
        "/api/v1/patient/profile" -> {
          val authHeader = exchange.requestHeaders.getFirst("Authorization").orEmpty()
          if (isPatchRequest(exchange) && authHeader.contains("raceA")) {
            patchSwitch200Latch.countDown()
            Thread.sleep(280)
            sendJson(exchange, 200, jsonProfileForA(city = "Bikaner"))
          } else if (authHeader.contains("raceB")) {
            sendJson(exchange, 200, jsonProfileForB())
          } else {
            sendJson(exchange, 200, jsonProfileForA())
          }
        }
        else -> sendJson(exchange, 404, JSONObject().put("success", false))
      }
    }
    val patchSwitch200Job = async(kotlinx.coroutines.Dispatchers.IO) {
      patientRepo.updateProfile(
        request = UpdatePatientProfileRequest(city = "Bikaner"),
        profileDao = profileDao
      )
    }
    assertTrue(patchSwitch200Latch.await(2, java.util.concurrent.TimeUnit.SECONDS))
    assertTrue(coordinator.onVerifiedPatientSessionHandoff(sessionB))
    val patchSwitch200Result = patchSwitch200Job.await()
    assertFalse("Stale Patient A PATCH 200 OK must NOT succeed after Patient B login", patchSwitch200Result is BackendApiResult.Success)
    assertEquals("Active owner must remain Patient B", "usr-race-B", patientRepo.activeOwnerUserId)
    assertEquals("NA-PAT-RACE-B", (patientRepo.profileState.value as RemoteResourceState.Success).data.patientId)
    assertNull("Patient A Room cache must NOT be re-created by stale PATCH 200 OK", profileDao.getProfileForPatientOnce("server_patient_usr-race-A"))

    // 5. Patient A PATCH returns 422 ValidationError after Patient B login -> Patient B state remains untouched
    assertTrue(coordinator.onVerifiedPatientSessionHandoff(sessionA))
    val patchSwitch422Latch = java.util.concurrent.CountDownLatch(1)
    customHandler = { exchange ->
      when (exchange.requestURI.path) {
        "/api/v1/patient/profile" -> {
          val authHeader = exchange.requestHeaders.getFirst("Authorization").orEmpty()
          if (isPatchRequest(exchange) && authHeader.contains("raceA")) {
            patchSwitch422Latch.countDown()
            Thread.sleep(250)
            sendJson(
              exchange,
              422,
              JSONObject()
                .put("success", false)
                .put("error", JSONObject().put("code", "VALIDATION_ERROR").put("message", "Invalid pincode"))
            )
          } else if (authHeader.contains("raceB")) {
            sendJson(exchange, 200, jsonProfileForB())
          } else {
            sendJson(exchange, 200, jsonProfileForA())
          }
        }
        else -> sendJson(exchange, 404, JSONObject().put("success", false))
      }
    }
    val patchSwitch422Job = async(kotlinx.coroutines.Dispatchers.IO) {
      patientRepo.updateProfile(
        request = UpdatePatientProfileRequest(pincode = "000"),
        profileDao = profileDao
      )
    }
    assertTrue(patchSwitch422Latch.await(2, java.util.concurrent.TimeUnit.SECONDS))
    assertTrue(coordinator.onVerifiedPatientSessionHandoff(sessionB))
    patchSwitch422Job.await()
    assertEquals("Active owner must still be Patient B after Patient A 422", "usr-race-B", patientRepo.activeOwnerUserId)
    assertTrue("Patient B profileState must remain Success (not overwritten by Patient A 422)", patientRepo.profileState.value is RemoteResourceState.Success)
    assertEquals("NA-PAT-RACE-B", (patientRepo.profileState.value as RemoteResourceState.Success).data.patientId)

    // 6. Patient A PATCH returns 500 ApiError after Patient B login -> Patient B state remains untouched
    assertTrue(coordinator.onVerifiedPatientSessionHandoff(sessionA))
    val patchSwitch500Latch = java.util.concurrent.CountDownLatch(1)
    customHandler = { exchange ->
      when (exchange.requestURI.path) {
        "/api/v1/patient/profile" -> {
          val authHeader = exchange.requestHeaders.getFirst("Authorization").orEmpty()
          if (isPatchRequest(exchange) && authHeader.contains("raceA")) {
            patchSwitch500Latch.countDown()
            Thread.sleep(250)
            sendJson(
              exchange,
              500,
              JSONObject()
                .put("success", false)
                .put("error", JSONObject().put("code", "INTERNAL_ERROR").put("message", "Database error"))
            )
          } else if (authHeader.contains("raceB")) {
            sendJson(exchange, 200, jsonProfileForB())
          } else {
            sendJson(exchange, 200, jsonProfileForA())
          }
        }
        else -> sendJson(exchange, 404, JSONObject().put("success", false))
      }
    }
    val patchSwitch500Job = async(kotlinx.coroutines.Dispatchers.IO) {
      patientRepo.updateProfile(
        request = UpdatePatientProfileRequest(city = "Jodhpur"),
        profileDao = profileDao
      )
    }
    assertTrue(patchSwitch500Latch.await(2, java.util.concurrent.TimeUnit.SECONDS))
    assertTrue(coordinator.onVerifiedPatientSessionHandoff(sessionB))
    patchSwitch500Job.await()
    assertEquals("Active owner must still be Patient B after Patient A 500", "usr-race-B", patientRepo.activeOwnerUserId)
    assertTrue("Patient B profileState must remain Success (not overwritten by Patient A 500)", patientRepo.profileState.value is RemoteResourceState.Success)
    assertEquals("NA-PAT-RACE-B", (patientRepo.profileState.value as RemoteResourceState.Success).data.patientId)

    // 7. Patient A PATCH returns NetworkError after Patient B login -> Patient B state remains untouched
    assertTrue(coordinator.onVerifiedPatientSessionHandoff(sessionA))
    val patchSwitchNetErrLatch = java.util.concurrent.CountDownLatch(1)
    customHandler = { exchange ->
      when (exchange.requestURI.path) {
        "/api/v1/patient/profile" -> {
          val authHeader = exchange.requestHeaders.getFirst("Authorization").orEmpty()
          if (isPatchRequest(exchange) && authHeader.contains("raceA")) {
            patchSwitchNetErrLatch.countDown()
            Thread.sleep(250)
            exchange.close() // force socket drop / IOException
          } else if (authHeader.contains("raceB")) {
            sendJson(exchange, 200, jsonProfileForB())
          } else {
            sendJson(exchange, 200, jsonProfileForA())
          }
        }
        else -> sendJson(exchange, 404, JSONObject().put("success", false))
      }
    }
    val patchSwitchNetErrJob = async(kotlinx.coroutines.Dispatchers.IO) {
      patientRepo.updateProfile(
        request = UpdatePatientProfileRequest(city = "Alwar"),
        profileDao = profileDao
      )
    }
    assertTrue(patchSwitchNetErrLatch.await(2, java.util.concurrent.TimeUnit.SECONDS))
    assertTrue(coordinator.onVerifiedPatientSessionHandoff(sessionB))
    patchSwitchNetErrJob.await()
    assertEquals("Active owner must still be Patient B after Patient A NetworkError", "usr-race-B", patientRepo.activeOwnerUserId)
    assertTrue("Patient B profileState must remain Success (not overwritten by Patient A NetworkError)", patientRepo.profileState.value is RemoteResourceState.Success)
    assertEquals("NA-PAT-RACE-B", (patientRepo.profileState.value as RemoteResourceState.Success).data.patientId)

    // 9. Direct coroutine cancellation inside NityaAyuBackendClient must rethrow CancellationException (never NetworkError)
    val cancelLatch = java.util.concurrent.CountDownLatch(1)
    customHandler = { exchange ->
      cancelLatch.countDown()
      Thread.sleep(500)
      sendJson(exchange, 200, JSONObject().put("success", true))
    }
    var returnedNetworkError = false
    val directJob = launch(kotlinx.coroutines.Dispatchers.IO) {
      try {
        val res = client.executeJsonRequest(
          method = "GET",
          path = "/api/v1/patient/profile",
          requiresAuth = false
        ) { "ok" }
        if (res is BackendApiResult.NetworkError) {
          returnedNetworkError = true
        }
      } catch (_: kotlinx.coroutines.CancellationException) {
        // expected
      }
    }
    assertTrue(cancelLatch.await(2, java.util.concurrent.TimeUnit.SECONDS))
    directJob.cancelAndJoin()
    assertFalse("Cancelled HTTP coroutine must NEVER return BackendApiResult.NetworkError", returnedNetworkError)

    // 10. Server logout timeout/hang does NOT block local logout, UI transition to UNAUTHENTICATED, or Room cleanup
    customHandler = { exchange ->
      when (exchange.requestURI.path) {
        "/api/v1/patient/profile" -> sendJson(exchange, 200, jsonProfileForB())
        "/api/v1/auth/logout" -> {
          // Simulate slow/hanging server logout endpoint (800ms)
          Thread.sleep(800)
          sendJson(exchange, 200, JSONObject().put("success", true).put("data", JSONObject().put("loggedOut", true)))
        }
        else -> sendJson(exchange, 404, JSONObject().put("success", false))
      }
    }
    assertTrue(coordinator.onVerifiedPatientSessionHandoff(sessionB))
    assertNotNull("Patient B Room cache must exist before logout", profileDao.getProfileForPatientOnce("server_patient_usr-race-B"))

    val startLogoutMs = System.currentTimeMillis()
    coordinator.performLogout()
    val elapsedLocalLogoutMs = System.currentTimeMillis() - startLogoutMs

    assertTrue(
      "Local logout, UI transition, and Room cleanup must complete immediately without waiting 800ms for /api/v1/auth/logout (took ${elapsedLocalLogoutMs}ms)",
      elapsedLocalLogoutMs < 500
    )
    assertEquals("UI state must immediately be UNAUTHENTICATED", AppSessionState.UNAUTHENTICATED, coordinator.appSessionState.value)
    assertNull("In-memory auth session user must immediately be null", authRepo.sessionState.value.user)
    assertFalse("Client Bearer token must immediately be cleared", client.hasActiveSessionToken())
    assertNull("Active profile owner must immediately be null", patientRepo.activeOwnerUserId)
    assertNull(
      "Patient B Room cache must be wiped immediately without waiting for network logout",
      profileDao.getProfileForPatientOnce("server_patient_usr-race-B")
    )
  }

  @Test
  fun testCheckpoint4Remediation_findCp4003_backupRulesAndDataExtractionRulesExcludeSensitiveStorage() {
    val backupXmlFile = java.io.File("src/main/res/xml/backup_rules.xml").let {
      if (it.exists()) it else java.io.File("app/src/main/res/xml/backup_rules.xml")
    }
    val extractionXmlFile = java.io.File("src/main/res/xml/data_extraction_rules.xml").let {
      if (it.exists()) it else java.io.File("app/src/main/res/xml/data_extraction_rules.xml")
    }
    assertTrue("backup_rules.xml must exist", backupXmlFile.exists())
    assertTrue("data_extraction_rules.xml must exist", extractionXmlFile.exists())

    val dbf = javax.xml.parsers.DocumentBuilderFactory.newInstance()
    val backupDoc = dbf.newDocumentBuilder().parse(backupXmlFile)
    val excludeNodes = backupDoc.getElementsByTagName("exclude")
    val backupExcludes = (0 until excludeNodes.length).map { idx ->
      val el = excludeNodes.item(idx) as org.w3c.dom.Element
      "${el.getAttribute("domain")}:${el.getAttribute("path")}"
    }.toSet()

    assertTrue("backup_rules.xml must exclude Room DB", backupExcludes.contains("database:nitya_ayu_local.db"))
    assertTrue("backup_rules.xml must exclude SecureSessionTokenStore", backupExcludes.contains("sharedpref:nitya_ayu_secure_session_store.xml"))
    assertTrue("backup_rules.xml must exclude DataStore directory", backupExcludes.contains("file:datastore"))

    val extractionDoc = dbf.newDocumentBuilder().parse(extractionXmlFile)
    for (sectionTag in listOf("cloud-backup", "device-transfer")) {
      val sectionList = extractionDoc.getElementsByTagName(sectionTag)
      assertEquals("data_extraction_rules.xml must contain <$sectionTag>", 1, sectionList.length)
      val sectionEl = sectionList.item(0) as org.w3c.dom.Element
      val sectionExcludeNodes = sectionEl.getElementsByTagName("exclude")
      val sectionExcludes = (0 until sectionExcludeNodes.length).map { idx ->
        val el = sectionExcludeNodes.item(idx) as org.w3c.dom.Element
        "${el.getAttribute("domain")}:${el.getAttribute("path")}"
      }.toSet()

      assertTrue("<$sectionTag> must exclude Room DB", sectionExcludes.contains("database:nitya_ayu_local.db"))
      assertTrue("<$sectionTag> must exclude SecureSessionTokenStore", sectionExcludes.contains("sharedpref:nitya_ayu_secure_session_store.xml"))
      assertTrue("<$sectionTag> must exclude DataStore directory", sectionExcludes.contains("file:datastore"))
    }
  }

  // ============================================================================================
  // CHECKPOINT 4.4-B — PHASE 1: BLOCKER 1 (RESTORE TOKEN ISOLATION) DETERMINISTIC TESTS
  // ============================================================================================

  @Test
  fun testPhase1Blocker1_restoreTokenRemainsInactiveBeforeVerificationAndCommitsOnlyAfterActive200() = runBlocking {
    val meRequestEnteredLatch = java.util.concurrent.CountDownLatch(1)
    val releaseMeResponseLatch = java.util.concurrent.CountDownLatch(1)
    val observedMeAuthHeader = java.util.concurrent.atomic.AtomicReference<String?>(null)
    val activeServerResponse = java.util.concurrent.atomic.AtomicBoolean(true)

    val server = com.sun.net.httpserver.HttpServer.create(java.net.InetSocketAddress("127.0.0.1", 0), 0)
    server.executor = java.util.concurrent.Executors.newCachedThreadPool()
    server.createContext("/api/v1/auth/me") { exchange ->
      observedMeAuthHeader.set(exchange.requestHeaders.getFirst("Authorization"))
      meRequestEnteredLatch.countDown()
      releaseMeResponseLatch.await(5, java.util.concurrent.TimeUnit.SECONDS)

      val isActive = activeServerResponse.get()
      val responseJson = """
        {
          "success": true,
          "requestId": "req-phase1-test1",
          "data": {
            "id": "usr-restore-p1-1",
            "mobile": "9811122233",
            "fullName": "Meera Nair",
            "role": "PATIENT",
            "isActive": $isActive
          }
        }
      """.trimIndent()
      val bytes = responseJson.toByteArray(Charsets.UTF_8)
      exchange.responseHeaders.add("Content-Type", "application/json; charset=utf-8")
      exchange.sendResponseHeaders(200, bytes.size.toLong())
      exchange.responseBody.use { it.write(bytes) }
    }
    server.start()

    try {
      val port = server.address.port
      val tokenStore = SecureSessionTokenStore(
        backingStore = InMemorySessionBackingStore(),
        cipherEngine = JvmTestAesGcmCipherEngine()
      )
      val persistedUser = RemoteAuthenticatedUser(
        id = "usr-restore-p1-1",
        mobile = "9811122233",
        fullName = "Meera Nair",
        role = "PATIENT",
        isActive = true
      )
      assertTrue(
        tokenStore.saveSession(
          RemoteAuthSession(
            user = persistedUser,
            accessToken = "jwt-restore-isolated-token-1",
            expiresIn = "15m"
          )
        )
      )

      val client = NityaAyuBackendClient(configuredBaseUrl = "http://127.0.0.1:$port")
      val authRepo = BackendAuthRepository(backendClient = client, tokenStore = tokenStore)

      val restoreDeferred = async(kotlinx.coroutines.Dispatchers.IO) {
        authRepo.restoreAndVerifyPersistedSession()
      }

      assertTrue(
        "GET /api/v1/auth/me must arrive at server",
        meRequestEnteredLatch.await(5, java.util.concurrent.TimeUnit.SECONDS)
      )

      // 1. While /api/v1/auth/me is in flight, verify the restore token is passed ONLY via bearerTokenOverride
      // and is NEVER globally active in NityaAyuBackendClient.
      assertEquals("Bearer jwt-restore-isolated-token-1", observedMeAuthHeader.get())
      assertFalse(
        "Global ephemeralAccessToken must remain inactive while restore verification is in flight",
        client.hasActiveSessionToken()
      )
      assertNull(
        "activeSessionUser must remain null while restore verification is in flight",
        client.getAuthenticatedSessionUser()
      )
      assertEquals(AppSessionState.RESTORING_SESSION, authRepo.sessionState.value.appSessionState)
      assertFalse("isServerAuthenticated() must be false before verification completes", authRepo.isServerAuthenticated())

      // Release HTTP 200 OK with isActive == true
      releaseMeResponseLatch.countDown()
      val restoreResult = restoreDeferred.await()

      assertTrue("Restore must succeed with Verified", restoreResult is SessionRestoreResult.Verified)
      assertTrue("Global token must be committed after HTTP 200 and isActive == true", client.hasActiveSessionToken())
      assertEquals("usr-restore-p1-1", client.getAuthenticatedSessionUser()?.id)
      assertEquals(AppSessionState.SERVER_AUTHENTICATED, authRepo.sessionState.value.appSessionState)
      assertTrue(authRepo.isServerAuthenticated())

      // 2. Verify that HTTP 200 with isActive == false NEVER commits the session token globally
      activeServerResponse.set(false)
      val clientInactive = NityaAyuBackendClient(configuredBaseUrl = "http://127.0.0.1:$port")
      val authRepoInactive = BackendAuthRepository(backendClient = clientInactive, tokenStore = tokenStore)
      val inactiveOutcome = authRepoInactive.restoreAndVerifyPersistedSession()
      assertTrue(
        "Deactivated user must fail restore with ExpiredOrRevoked",
        inactiveOutcome is SessionRestoreResult.ExpiredOrRevoked
      )
      assertFalse(
        "Deactivated account restore must never leave an active bearer token",
        clientInactive.hasActiveSessionToken()
      )
      assertNull(clientInactive.getAuthenticatedSessionUser())
      assertEquals(AppSessionState.SESSION_EXPIRED, authRepoInactive.sessionState.value.appSessionState)
      assertNull("Deactivated account session must be wiped from store", tokenStore.loadSession())
    } finally {
      server.stop(0)
    }
  }

  @Test
  fun testPhase1Blocker1_concurrentPatientAndHomeCareRepositoryCallsFailClosedDuringUnverifiedRestore() = runBlocking {
    val meRequestEnteredLatch = java.util.concurrent.CountDownLatch(1)
    val releaseMeResponseLatch = java.util.concurrent.CountDownLatch(1)
    val patientProfileHitCount = java.util.concurrent.atomic.AtomicInteger(0)
    val homeCareHitCount = java.util.concurrent.atomic.AtomicInteger(0)

    val server = com.sun.net.httpserver.HttpServer.create(java.net.InetSocketAddress("127.0.0.1", 0), 0)
    server.executor = java.util.concurrent.Executors.newCachedThreadPool()
    server.createContext("/api/v1/auth/me") { exchange ->
      meRequestEnteredLatch.countDown()
      releaseMeResponseLatch.await(5, java.util.concurrent.TimeUnit.SECONDS)
      val responseJson = """
        {
          "success": true,
          "requestId": "req-phase1-test2",
          "data": {
            "id": "usr-restore-p1-2",
            "mobile": "9822233344",
            "fullName": "Rohan Kulkarni",
            "role": "PATIENT",
            "isActive": true
          }
        }
      """.trimIndent()
      val bytes = responseJson.toByteArray(Charsets.UTF_8)
      exchange.responseHeaders.add("Content-Type", "application/json; charset=utf-8")
      exchange.sendResponseHeaders(200, bytes.size.toLong())
      exchange.responseBody.use { it.write(bytes) }
    }
    server.createContext("/api/v1/patient/profile") { exchange ->
      patientProfileHitCount.incrementAndGet()
      val bytes = """{"success":true,"data":{}}""".toByteArray(Charsets.UTF_8)
      exchange.sendResponseHeaders(200, bytes.size.toLong())
      exchange.responseBody.use { it.write(bytes) }
    }
    server.createContext("/api/v1/patient/home-care/bookings") { exchange ->
      homeCareHitCount.incrementAndGet()
      val bytes = """{"success":true,"data":{"items":[]}}""".toByteArray(Charsets.UTF_8)
      exchange.sendResponseHeaders(200, bytes.size.toLong())
      exchange.responseBody.use { it.write(bytes) }
    }
    server.start()

    try {
      val port = server.address.port
      val tokenStore = SecureSessionTokenStore(
        backingStore = InMemorySessionBackingStore(),
        cipherEngine = JvmTestAesGcmCipherEngine()
      )
      tokenStore.saveSession(
        RemoteAuthSession(
          user = RemoteAuthenticatedUser(
            id = "usr-restore-p1-2",
            mobile = "9822233344",
            fullName = "Rohan Kulkarni",
            role = "PATIENT",
            isActive = true
          ),
          accessToken = "jwt-restore-unverified-2",
          expiresIn = "15m"
        )
      )

      val client = NityaAyuBackendClient(configuredBaseUrl = "http://127.0.0.1:$port")
      val authRepo = BackendAuthRepository(backendClient = client, tokenStore = tokenStore)
      val patientRepo = BackendPatientRepository(backendClient = client)
      val homeCareRepo = com.example.data.remote.BackendHomeCareRepository(backendClient = client)

      val restoreDeferred = async(kotlinx.coroutines.Dispatchers.IO) {
        authRepo.restoreAndVerifyPersistedSession()
      }

      assertTrue(
        "GET /api/v1/auth/me must be in flight",
        meRequestEnteredLatch.await(5, java.util.concurrent.TimeUnit.SECONDS)
      )

      // While /api/v1/auth/me is suspended, execute concurrent repository calls that require authentication
      val profileFetchDuringRestore = patientRepo.getProfile()
      val homeCareFetchDuringRestore = homeCareRepo.listBookings()

      assertTrue(
        "Concurrent BackendPatientRepository call must fail closed as Unauthorized before restore completes",
        profileFetchDuringRestore is BackendApiResult.Unauthorized
      )
      assertTrue(
        "Concurrent BackendHomeCareRepository call must fail closed as Unauthorized before restore completes",
        homeCareFetchDuringRestore is BackendApiResult.Unauthorized
      )
      assertEquals(
        "Zero /api/v1/patient/profile network calls may be sent with an unverified restore token",
        0,
        patientProfileHitCount.get()
      )
      assertEquals(
        "Zero /api/v1/patient/home-care/bookings network calls may be sent with an unverified restore token",
        0,
        homeCareHitCount.get()
      )

      // Release /api/v1/auth/me and confirm restore still completes cleanly (the local MISSING_ACCESS_TOKEN
      // failure from concurrent repo calls did not corrupt the in-flight restore)
      releaseMeResponseLatch.countDown()
      val restoreOutcome = restoreDeferred.await()
      assertTrue("In-flight restore must complete as Verified", restoreOutcome is SessionRestoreResult.Verified)
      assertTrue(authRepo.isServerAuthenticated())
    } finally {
      server.stop(0)
    }
  }

  @Test
  fun testPhase1Blocker1_logoutCancelsInFlightRestoreImmediately() = runBlocking {
    val connectionRegisteredLatch = java.util.concurrent.CountDownLatch(1)
    val releaseMeResponseLatch = java.util.concurrent.CountDownLatch(1)

    val server = com.sun.net.httpserver.HttpServer.create(java.net.InetSocketAddress("127.0.0.1", 0), 0)
    server.executor = java.util.concurrent.Executors.newCachedThreadPool()
    server.createContext("/api/v1/auth/me") { exchange ->
      releaseMeResponseLatch.await(5, java.util.concurrent.TimeUnit.SECONDS)
      val responseJson = """
        {
          "success": true,
          "requestId": "req-phase1-test3",
          "data": {
            "id": "usr-restore-p1-3",
            "mobile": "9833344455",
            "fullName": "Kavita Joshi",
            "role": "PATIENT",
            "isActive": true
          }
        }
      """.trimIndent()
      val bytes = responseJson.toByteArray(Charsets.UTF_8)
      runCatching {
        exchange.responseHeaders.add("Content-Type", "application/json; charset=utf-8")
        exchange.sendResponseHeaders(200, bytes.size.toLong())
        exchange.responseBody.use { it.write(bytes) }
      }
    }
    server.start()

    val port = server.address.port
    val client = NityaAyuBackendClient(configuredBaseUrl = "http://127.0.0.1:$port")
    try {
      val tokenStore = SecureSessionTokenStore(
        backingStore = InMemorySessionBackingStore(),
        cipherEngine = JvmTestAesGcmCipherEngine()
      )
      tokenStore.saveSession(
        RemoteAuthSession(
          user = RemoteAuthenticatedUser(
            id = "usr-restore-p1-3",
            mobile = "9833344455",
            fullName = "Kavita Joshi",
            role = "PATIENT",
            isActive = true
          ),
          accessToken = "jwt-restore-cancel-on-logout-3",
          expiresIn = "15m"
        )
      )

      client.setOnConnectionRegisteredListener { _ ->
        connectionRegisteredLatch.countDown()
      }
      val authRepo = BackendAuthRepository(backendClient = client, tokenStore = tokenStore)

      val restoreDeferred = async(kotlinx.coroutines.Dispatchers.IO) {
        authRepo.restoreAndVerifyPersistedSession()
      }

      assertTrue(
        "Restore connection must be deterministically registered via onConnectionRegistered",
        connectionRegisteredLatch.await(5, java.util.concurrent.TimeUnit.SECONDS)
      )

      // Trigger immediate logout while restore is in flight
      val (loggedOutUserId, revokedToken) = authRepo.clearLocalSessionImmediatelyForLogout()
      assertEquals("usr-restore-p1-3", loggedOutUserId)
      assertEquals("jwt-restore-cancel-on-logout-3", revokedToken)
      assertEquals(AppSessionState.UNAUTHENTICATED, authRepo.sessionState.value.appSessionState)
      assertEquals(authRepo.currentAuthoritativeGeneration, client.currentSessionGeneration)

      // Unblock server handler as fallback in case socket disconnect happens after headers
      releaseMeResponseLatch.countDown()

      val restoreOutcome = restoreDeferred.await()
      assertEquals(
        "Cancelled restore after logout must return NoStoredSession",
        SessionRestoreResult.NoStoredSession,
        restoreOutcome
      )
      assertEquals(
        "Session state must remain UNAUTHENTICATED after cancelled restore finishes",
        AppSessionState.UNAUTHENTICATED,
        authRepo.sessionState.value.appSessionState
      )
      assertFalse("No bearer token may be active after logout", client.hasActiveSessionToken())
      assertNull("Token store must remain empty after logout", tokenStore.loadSession())
      assertEquals(authRepo.currentAuthoritativeGeneration, client.currentSessionGeneration)
    } finally {
      client.setOnConnectionRegisteredListener(null)
      connectionRegisteredLatch.countDown()
      releaseMeResponseLatch.countDown()
      server.stop(0)
    }
  }

  @Test
  fun testPhase1Blocker1_loginBPreventsStaleRestoreAFromCommitting() = runBlocking {
    val meRequestEnteredLatch = java.util.concurrent.CountDownLatch(1)
    val releaseMeResponseLatch = java.util.concurrent.CountDownLatch(1)

    val server = com.sun.net.httpserver.HttpServer.create(java.net.InetSocketAddress("127.0.0.1", 0), 0)
    server.executor = java.util.concurrent.Executors.newCachedThreadPool()
    server.createContext("/api/v1/auth/me") { exchange ->
      meRequestEnteredLatch.countDown()
      releaseMeResponseLatch.await(5, java.util.concurrent.TimeUnit.SECONDS)
      val responseJson = """
        {
          "success": true,
          "requestId": "req-phase1-test4-restoreA",
          "data": {
            "id": "usr-patient-restore-A",
            "mobile": "9844455566",
            "fullName": "Patient Restore A",
            "role": "PATIENT",
            "isActive": true
          }
        }
      """.trimIndent()
      val bytes = responseJson.toByteArray(Charsets.UTF_8)
      exchange.responseHeaders.add("Content-Type", "application/json; charset=utf-8")
      exchange.sendResponseHeaders(200, bytes.size.toLong())
      exchange.responseBody.use { it.write(bytes) }
    }
    server.createContext("/api/v1/auth/login") { exchange ->
      val responseJson = """
        {
          "success": true,
          "requestId": "req-phase1-test4-loginB",
          "data": {
            "accessToken": "jwt-fresh-login-B-token",
            "expiresIn": "15m",
            "user": {
              "id": "usr-patient-login-B",
              "mobile": "9899988877",
              "fullName": "Patient Login B",
              "role": "PATIENT",
              "isActive": true
            }
          }
        }
      """.trimIndent()
      val bytes = responseJson.toByteArray(Charsets.UTF_8)
      exchange.responseHeaders.add("Content-Type", "application/json; charset=utf-8")
      exchange.sendResponseHeaders(200, bytes.size.toLong())
      exchange.responseBody.use { it.write(bytes) }
    }
    server.start()

    try {
      val port = server.address.port
      val tokenStore = SecureSessionTokenStore(
        backingStore = InMemorySessionBackingStore(),
        cipherEngine = JvmTestAesGcmCipherEngine()
      )
      tokenStore.saveSession(
        RemoteAuthSession(
          user = RemoteAuthenticatedUser(
            id = "usr-patient-restore-A",
            mobile = "9844455566",
            fullName = "Patient Restore A",
            role = "PATIENT",
            isActive = true
          ),
          accessToken = "jwt-stale-restore-A-token",
          expiresIn = "15m"
        )
      )

      val client = NityaAyuBackendClient(configuredBaseUrl = "http://127.0.0.1:$port")
      val authRepo = BackendAuthRepository(backendClient = client, tokenStore = tokenStore)

      val restoreADeferred = async(kotlinx.coroutines.Dispatchers.IO) {
        authRepo.restoreAndVerifyPersistedSession()
      }

      assertTrue(
        "Restore A /api/v1/auth/me must be in flight",
        meRequestEnteredLatch.await(5, java.util.concurrent.TimeUnit.SECONDS)
      )

      // Perform Login B while Restore A is still suspended in /api/v1/auth/me
      val loginBResult = authRepo.loginPatient("9899988877", "StrongPass@123")
      assertTrue("Login B must succeed", loginBResult is BackendApiResult.Success)
      assertEquals("usr-patient-login-B", authRepo.sessionState.value.user?.id)
      assertEquals("Bearer jwt-fresh-login-B-token", client.buildAuthenticatedHeaders()["Authorization"])

      // Release Restore A's response and await completion
      releaseMeResponseLatch.countDown()
      val restoreAOutcome = restoreADeferred.await()

      assertEquals(
        "Superseded Restore A must return NoStoredSession and never commit",
        SessionRestoreResult.NoStoredSession,
        restoreAOutcome
      )
      assertEquals("Active user must remain Login B", "usr-patient-login-B", authRepo.sessionState.value.user?.id)
      assertEquals("Active client user must remain Login B", "usr-patient-login-B", client.getAuthenticatedSessionUser()?.id)
      assertEquals("Bearer jwt-fresh-login-B-token", client.buildAuthenticatedHeaders()["Authorization"])
      assertEquals("Persisted session must remain Login B", "usr-patient-login-B", tokenStore.loadSession()?.user?.id)
      assertEquals("jwt-fresh-login-B-token", tokenStore.loadSession()?.accessToken)
    } finally {
      releaseMeResponseLatch.countDown()
      server.stop(0)
    }
  }

  @Test
  fun testPhase1Blocker1_staleRestoreHttp401CannotInvalidateLoginB() = runBlocking {
    val meRequestEnteredLatch = java.util.concurrent.CountDownLatch(1)
    val releaseMe401Latch = java.util.concurrent.CountDownLatch(1)
    val sessionInvalidatedEvents = java.util.concurrent.CopyOnWriteArrayList<SessionInvalidationEvent>()

    val server = com.sun.net.httpserver.HttpServer.create(java.net.InetSocketAddress("127.0.0.1", 0), 0)
    server.executor = java.util.concurrent.Executors.newCachedThreadPool()
    server.createContext("/api/v1/auth/me") { exchange ->
      meRequestEnteredLatch.countDown()
      releaseMe401Latch.await(5, java.util.concurrent.TimeUnit.SECONDS)
      val responseJson = """
        {
          "success": false,
          "requestId": "req-phase1-test5-401",
          "error": {
            "code": "TOKEN_EXPIRED",
            "message": {
              "en": "Session token has expired.",
              "hi": "सत्र टोकन समाप्त हो गया है।"
            }
          }
        }
      """.trimIndent()
      val bytes = responseJson.toByteArray(Charsets.UTF_8)
      exchange.responseHeaders.add("Content-Type", "application/json; charset=utf-8")
      exchange.sendResponseHeaders(401, bytes.size.toLong())
      exchange.responseBody.use { it.write(bytes) }
    }
    server.start()

    try {
      val port = server.address.port
      val tokenStore = SecureSessionTokenStore(
        backingStore = InMemorySessionBackingStore(),
        cipherEngine = JvmTestAesGcmCipherEngine()
      )
      tokenStore.saveSession(
        RemoteAuthSession(
          user = RemoteAuthenticatedUser(
            id = "usr-stale-restore-401-A",
            mobile = "9855566677",
            fullName = "Stale Restore A",
            role = "PATIENT",
            isActive = true
          ),
          accessToken = "jwt-expired-restore-A",
          expiresIn = "15m"
        )
      )

      val client = NityaAyuBackendClient(configuredBaseUrl = "http://127.0.0.1:$port")
      client.setOnSessionInvalidatedListener { event ->
        sessionInvalidatedEvents.add(event)
      }
      val authRepo = BackendAuthRepository(backendClient = client, tokenStore = tokenStore)

      val restoreADeferred = async(kotlinx.coroutines.Dispatchers.IO) {
        authRepo.restoreAndVerifyPersistedSession()
      }

      assertTrue(
        "Restore A /api/v1/auth/me must reach server",
        meRequestEnteredLatch.await(5, java.util.concurrent.TimeUnit.SECONDS)
      )

      // Commit Login B via acceptVerifiedAuthSession while Restore A is waiting on the server
      val loginBSession = RemoteAuthSession(
        user = RemoteAuthenticatedUser(
          id = "usr-active-login-B",
          mobile = "9877788899",
          fullName = "Active Login B",
          role = "PATIENT",
          isActive = true
        ),
        accessToken = "jwt-valid-login-B",
        expiresIn = "15m"
      )
      assertTrue(authRepo.acceptVerifiedAuthSession(loginBSession))
      assertEquals(AppSessionState.SERVER_AUTHENTICATED, authRepo.sessionState.value.appSessionState)
      assertEquals("usr-active-login-B", authRepo.sessionState.value.user?.id)

      // Now release Restore A's HTTP 401 TOKEN_EXPIRED response
      releaseMe401Latch.countDown()
      val restoreAOutcome = restoreADeferred.await()

      assertEquals(
        "Stale Restore A returning 401 after Login B must return NoStoredSession without wiping Login B",
        SessionRestoreResult.NoStoredSession,
        restoreAOutcome
      )
      assertEquals(
        "Login B must remain SERVER_AUTHENTICATED after stale Restore A 401",
        AppSessionState.SERVER_AUTHENTICATED,
        authRepo.sessionState.value.appSessionState
      )
      assertEquals("usr-active-login-B", authRepo.sessionState.value.user?.id)
      assertTrue("Login B bearer token must remain active in client", client.hasActiveSessionToken())
      assertEquals("Bearer jwt-valid-login-B", client.buildAuthenticatedHeaders()["Authorization"])
      assertEquals("Login B token must remain intact in SecureSessionTokenStore", "jwt-valid-login-B", tokenStore.loadSession()?.accessToken)
      assertTrue(
        "Stale restore 401 must not fire global SessionInvalidatedListener",
        sessionInvalidatedEvents.isEmpty()
      )
    } finally {
      releaseMe401Latch.countDown()
      server.stop(0)
    }
  }

  @Test
  fun testPhase1Blocker1_staleRestoreHttp200CannotOverwriteLoginB() = runBlocking {
    val meRequestEnteredLatch = java.util.concurrent.CountDownLatch(1)
    val releaseMe200Latch = java.util.concurrent.CountDownLatch(1)

    val server = com.sun.net.httpserver.HttpServer.create(java.net.InetSocketAddress("127.0.0.1", 0), 0)
    server.executor = java.util.concurrent.Executors.newCachedThreadPool()
    server.createContext("/api/v1/auth/me") { exchange ->
      meRequestEnteredLatch.countDown()
      releaseMe200Latch.await(5, java.util.concurrent.TimeUnit.SECONDS)
      val responseJson = """
        {
          "success": true,
          "requestId": "req-phase1-test6-200",
          "data": {
            "id": "usr-stale-restore-200-A",
            "mobile": "9866677788",
            "fullName": "Stale Restore 200 A",
            "role": "PATIENT",
            "isActive": true
          }
        }
      """.trimIndent()
      val bytes = responseJson.toByteArray(Charsets.UTF_8)
      exchange.responseHeaders.add("Content-Type", "application/json; charset=utf-8")
      exchange.sendResponseHeaders(200, bytes.size.toLong())
      exchange.responseBody.use { it.write(bytes) }
    }
    server.start()

    try {
      val port = server.address.port
      val tokenStore = SecureSessionTokenStore(
        backingStore = InMemorySessionBackingStore(),
        cipherEngine = JvmTestAesGcmCipherEngine()
      )
      tokenStore.saveSession(
        RemoteAuthSession(
          user = RemoteAuthenticatedUser(
            id = "usr-stale-restore-200-A",
            mobile = "9866677788",
            fullName = "Stale Restore 200 A",
            role = "PATIENT",
            isActive = true
          ),
          accessToken = "jwt-stale-restore-200-A",
          expiresIn = "15m"
        )
      )

      val client = NityaAyuBackendClient(configuredBaseUrl = "http://127.0.0.1:$port")
      val authRepo = BackendAuthRepository(backendClient = client, tokenStore = tokenStore)

      val restoreADeferred = async(kotlinx.coroutines.Dispatchers.IO) {
        authRepo.restoreAndVerifyPersistedSession()
      }

      assertTrue(
        "Restore A /api/v1/auth/me must reach server",
        meRequestEnteredLatch.await(5, java.util.concurrent.TimeUnit.SECONDS)
      )

      // Commit Login B (e.g., Doctor staff session) while Restore A is waiting on the server
      val loginBSession = RemoteAuthSession(
        user = RemoteAuthenticatedUser(
          id = "usr-doctor-login-B",
          mobile = "9812398123",
          fullName = "Dr. Vikram Sethi",
          role = "DOCTOR",
          isActive = true
        ),
        accessToken = "jwt-doctor-login-B",
        expiresIn = "15m"
      )
      assertTrue(authRepo.acceptVerifiedAuthSession(loginBSession))
      assertEquals("usr-doctor-login-B", authRepo.sessionState.value.user?.id)

      // Release Restore A's HTTP 200 OK response
      releaseMe200Latch.countDown()
      val restoreAOutcome = restoreADeferred.await()

      assertEquals(
        "Stale Restore A HTTP 200 after Login B must be rejected and return NoStoredSession",
        SessionRestoreResult.NoStoredSession,
        restoreAOutcome
      )
      assertEquals(
        "Session state must remain SERVER_AUTHENTICATED for Login B",
        AppSessionState.SERVER_AUTHENTICATED,
        authRepo.sessionState.value.appSessionState
      )
      assertEquals("usr-doctor-login-B", authRepo.sessionState.value.user?.id)
      assertEquals("DOCTOR", authRepo.sessionState.value.user?.role)
      assertEquals("usr-doctor-login-B", client.getAuthenticatedSessionUser()?.id)
      assertEquals("Bearer jwt-doctor-login-B", client.buildAuthenticatedHeaders()["Authorization"])
      assertEquals("usr-doctor-login-B", tokenStore.loadSession()?.user?.id)
      assertEquals("jwt-doctor-login-B", tokenStore.loadSession()?.accessToken)
    } finally {
      releaseMe200Latch.countDown()
      server.stop(0)
    }
  }

  // ============================================================================================
  // CHECKPOINT 4.4-C.2 — ATOMIC SESSION GENERATION & HTTP 401 OBSERVER ORDERING TESTS (1–16)
  // ============================================================================================

  @Test
  fun testC2_01_atomicGenerationAllocation_strictlyIncreasesOnEveryTransition() {
    val client = NityaAyuBackendClient(configuredBaseUrl = baseUrl)
    assertEquals(0L, client.currentSessionGeneration)

    val userA = RemoteAuthenticatedUser(
      id = "usr-c2-01-a",
      mobile = "9810010001",
      role = "PATIENT",
      fullName = "Patient A",
      isActive = true
    )
    val (gen1, detached1) = client.commitAuthenticatedSessionAtomically(
      user = userA,
      accessToken = "jwt-c2-01-a",
      minGenerationFloor = 0L
    )
    assertEquals(1L, gen1)
    assertEquals(1L, client.currentSessionGeneration)
    assertTrue(detached1.isEmpty())
    assertEquals("usr-c2-01-a", client.getAuthenticatedSessionUser()?.id)
    assertEquals("Bearer jwt-c2-01-a", client.buildAuthenticatedHeaders()["Authorization"])

    val (gen2, _) = client.commitAuthenticatedSessionAtomically(
      user = userA,
      accessToken = "jwt-c2-01-b",
      minGenerationFloor = 5L
    )
    assertEquals(6L, gen2)
    assertEquals(6L, client.currentSessionGeneration)

    val (gen3, _) = client.clearSessionAccessTokenAtomically(minGenerationFloor = 6L)
    assertEquals(7L, gen3)
    assertEquals(7L, client.currentSessionGeneration)
    assertFalse(client.hasActiveSessionToken())
    assertNull(client.getAuthenticatedSessionUser())
  }

  @Test
  fun testC2_02_singleInterveningPublicClientMutation_neverCollidesOrDiverges() {
    val client = NityaAyuBackendClient(configuredBaseUrl = baseUrl)
    val tokenStore = SecureSessionTokenStore(
      backingStore = InMemorySessionBackingStore(),
      cipherEngine = JvmTestAesGcmCipherEngine()
    )
    val authRepo = BackendAuthRepository(backendClient = client, tokenStore = tokenStore)

    val userA = RemoteAuthenticatedUser(
      id = "usr-c2-02-a",
      mobile = "9810020001",
      role = "PATIENT",
      fullName = "Patient A",
      isActive = true
    )
    val userB = RemoteAuthenticatedUser(
      id = "usr-c2-02-b",
      mobile = "9810020002",
      role = "PATIENT",
      fullName = "Patient B",
      isActive = true
    )

    assertTrue(authRepo.acceptVerifiedAuthSession(RemoteAuthSession(userA, "jwt-c2-02-a", "15m")))
    val genAfterA = authRepo.currentAuthoritativeGeneration
    assertEquals(1L, genAfterA)
    assertEquals(genAfterA, client.currentSessionGeneration)

    // Intervening public client mutation
    client.clearSessionAccessToken()
    val genAfterDirectClear = client.currentSessionGeneration
    assertEquals(2L, genAfterDirectClear)
    assertEquals(genAfterDirectClear, authRepo.currentAuthoritativeGeneration)

    // Next repository commit must allocate strictly greater generation (3L), never colliding at 2L
    assertTrue(authRepo.acceptVerifiedAuthSession(RemoteAuthSession(userB, "jwt-c2-02-b", "15m")))
    assertEquals(3L, authRepo.currentAuthoritativeGeneration)
    assertEquals(3L, client.currentSessionGeneration)
    assertEquals("usr-c2-02-b", client.getAuthenticatedSessionUser()?.id)
    assertEquals("Bearer jwt-c2-02-b", client.buildAuthenticatedHeaders()["Authorization"])
  }

  @Test
  fun testC2_03_multipleInterveningPublicClientMutations_neverThrowsIllegalArgumentExceptionOrDiverges() {
    val client = NityaAyuBackendClient(configuredBaseUrl = baseUrl)
    val tokenStore = SecureSessionTokenStore(
      backingStore = InMemorySessionBackingStore(),
      cipherEngine = JvmTestAesGcmCipherEngine()
    )
    val authRepo = BackendAuthRepository(backendClient = client, tokenStore = tokenStore)

    val userA = RemoteAuthenticatedUser(
      id = "usr-c2-03-a",
      mobile = "9810030001",
      role = "PATIENT",
      fullName = "Patient A",
      isActive = true
    )
    val userB = RemoteAuthenticatedUser(
      id = "usr-c2-03-b",
      mobile = "9810030002",
      role = "PATIENT",
      fullName = "Patient B",
      isActive = true
    )

    assertTrue(authRepo.acceptVerifiedAuthSession(RemoteAuthSession(userA, "jwt-c2-03-a", "15m")))
    assertEquals(1L, authRepo.currentAuthoritativeGeneration)
    assertEquals(1L, client.currentSessionGeneration)

    // Multiple intervening public client mutations
    client.setSessionAccessToken("jwt-temp-1")
    assertEquals(2L, client.currentSessionGeneration)
    assertEquals(2L, authRepo.currentAuthoritativeGeneration)

    client.clearSessionAccessToken()
    assertEquals(3L, client.currentSessionGeneration)
    assertEquals(3L, authRepo.currentAuthoritativeGeneration)

    client.setAuthenticatedSession(userA, "jwt-temp-2")
    assertEquals(4L, client.currentSessionGeneration)
    assertEquals(4L, authRepo.currentAuthoritativeGeneration)

    // Repository commit after multiple public mutations must succeed cleanly at generation 5L
    assertTrue(authRepo.acceptVerifiedAuthSession(RemoteAuthSession(userB, "jwt-c2-03-b", "15m")))
    assertEquals(5L, authRepo.currentAuthoritativeGeneration)
    assertEquals(5L, client.currentSessionGeneration)
    assertEquals("usr-c2-03-b", authRepo.sessionState.value.user?.id)
  }

  @Test
  fun testC2_04_concurrentDirectPublicMutationsAndRepositoryTransitions_remainStrictlyMonotonicAndEqual() = runBlocking {
    val client = NityaAyuBackendClient(configuredBaseUrl = baseUrl)
    val tokenStore = SecureSessionTokenStore(
      backingStore = InMemorySessionBackingStore(),
      cipherEngine = JvmTestAesGcmCipherEngine()
    )
    val authRepo = BackendAuthRepository(backendClient = client, tokenStore = tokenStore)
    val startBarrier = java.util.concurrent.CyclicBarrier(6)
    val workerPool = java.util.concurrent.Executors.newFixedThreadPool(6)
    val errors = java.util.concurrent.CopyOnWriteArrayList<Throwable>()

    try {
      val futures = (0 until 6).map { workerIdx ->
        workerPool.submit {
          try {
            startBarrier.await(5, java.util.concurrent.TimeUnit.SECONDS)
            for (step in 1..25) {
              val user = RemoteAuthenticatedUser(
                id = "usr-c2-04-$workerIdx-$step",
                mobile = "981004000$workerIdx",
                role = "PATIENT",
                fullName = "Concurrent User $workerIdx",
                isActive = true
              )
              when ((workerIdx + step) % 5) {
                0 -> client.setAuthenticatedSession(user, "jwt-direct-$workerIdx-$step")
                1 -> client.setSessionAccessToken("jwt-token-only-$workerIdx-$step")
                2 -> client.clearSessionAccessToken()
                3 -> authRepo.acceptVerifiedAuthSession(RemoteAuthSession(user, "jwt-repo-$workerIdx-$step", "15m"))
                else -> authRepo.clearLocalSessionImmediatelyForLogout()
              }
            }
          } catch (t: Throwable) {
            errors.add(t)
          }
        }
      }
      futures.forEach { it.get(10, java.util.concurrent.TimeUnit.SECONDS) }
      assertTrue("Concurrent direct and repository mutations must not throw: $errors", errors.isEmpty())
      assertEquals(
        "Repository and client generations must be identical after concurrent mutations",
        authRepo.currentAuthoritativeGeneration,
        client.currentSessionGeneration
      )
      assertEquals(6L * 25L, authRepo.currentAuthoritativeGeneration)
    } finally {
      workerPool.shutdownNow()
    }
  }

  @Test
  fun testC2_05_repositoryAndClientGenerationEquality_acrossAllLifecycleTransitions() = runBlocking {
    val client = NityaAyuBackendClient(configuredBaseUrl = baseUrl)
    val tokenStore = SecureSessionTokenStore(
      backingStore = InMemorySessionBackingStore(),
      cipherEngine = JvmTestAesGcmCipherEngine()
    )
    val authRepo = BackendAuthRepository(backendClient = client, tokenStore = tokenStore)

    fun assertGenerationsAligned(expectedMin: Long) {
      val repoGen = authRepo.currentAuthoritativeGeneration
      val clientGen = client.currentSessionGeneration
      assertEquals("repoGen and clientGen must match", repoGen, clientGen)
      assertTrue("Generation ($repoGen) must be >= $expectedMin", repoGen >= expectedMin)
    }

    // 1. Cold start
    assertEquals(0L, authRepo.currentAuthoritativeGeneration)
    assertEquals(0L, client.currentSessionGeneration)

    // 2. Login success
    customHandler = { exchange ->
      val response = JSONObject()
        .put("success", true)
        .put(
          "data",
          JSONObject()
            .put(
              "user",
              JSONObject()
                .put("id", "usr-c2-05-1")
                .put("mobile", "9876543210")
                .put("role", "PATIENT")
                .put("fullName", "Gen Equality User")
                .put("isActive", true)
            )
            .put("accessToken", "jwt-c2-05-login")
            .put("expiresIn", "15m")
        )
      sendJson(exchange, 200, response)
    }
    assertTrue(authRepo.loginPatient("9876543210", "SecurePass123") is BackendApiResult.Success)
    assertGenerationsAligned(1L)

    // 3. Restore verified
    customHandler = { exchange ->
      val response = JSONObject()
        .put("success", true)
        .put(
          "data",
          JSONObject()
            .put("id", "usr-c2-05-1")
            .put("mobile", "9876543210")
            .put("role", "PATIENT")
            .put("fullName", "Gen Equality User")
            .put("isActive", true)
        )
      sendJson(exchange, 200, response)
    }
    assertTrue(authRepo.restoreAndVerifyPersistedSession() is SessionRestoreResult.Verified)
    assertGenerationsAligned(3L)

    // 4. Debug Demo Mode
    assertTrue(authRepo.enterDebugDemoSandboxSession("9876543210", isDebugBuild = true))
    assertGenerationsAligned(4L)

    // 5. Guest Preview Mode
    authRepo.enterGuestPreviewSession("guest_c2_05")
    assertGenerationsAligned(5L)

    // 6. Explicit Logout
    authRepo.clearLocalSessionImmediatelyForLogout()
    assertGenerationsAligned(6L)
  }

  @Test
  fun testC2_06_generationOverflowRejection_throwsExplicitExceptionAndPreventsWraparoundOrNegativeGeneration() {
    val client = NityaAyuBackendClient(configuredBaseUrl = baseUrl)
    val tokenStore = SecureSessionTokenStore(
      backingStore = InMemorySessionBackingStore(),
      cipherEngine = JvmTestAesGcmCipherEngine()
    )
    val authRepo = BackendAuthRepository(backendClient = client, tokenStore = tokenStore)

    // 1. Negative generation rejection
    try {
      NityaAyuBackendClient.computeNextGenerationOrThrow(-1L, 0L)
      fail("Negative generation must throw IllegalStateException")
    } catch (expected: IllegalStateException) {
      assertTrue(expected.message.orEmpty().contains("negative", ignoreCase = true))
    }

    try {
      authRepo.seedAuthoritativeGenerationForTesting(-5L)
      fail("Seeding negative generation must throw IllegalStateException")
    } catch (expected: IllegalStateException) {
      assertTrue(expected.message.orEmpty().contains("negative", ignoreCase = true))
    }

    // 2. Long.MAX_VALUE exhaustion rejection without wraparound
    authRepo.seedAuthoritativeGenerationForTesting(Long.MAX_VALUE)
    assertEquals(Long.MAX_VALUE, authRepo.currentAuthoritativeGeneration)
    assertEquals(Long.MAX_VALUE, client.currentSessionGeneration)

    try {
      client.clearSessionAccessToken()
      fail("Incrementing from Long.MAX_VALUE must throw IllegalStateException")
    } catch (expected: IllegalStateException) {
      assertTrue(expected.message.orEmpty().contains("Long.MAX_VALUE", ignoreCase = true))
    }

    // Verify generation did not wrap around to Long.MIN_VALUE or negative
    assertEquals(Long.MAX_VALUE, authRepo.currentAuthoritativeGeneration)
    assertEquals(Long.MAX_VALUE, client.currentSessionGeneration)
  }

  @Test
  fun testC2_07_staleSessionAHttp401_cannotInvalidateActiveSessionB() = runBlocking {
    val requestAEnteredServerLatch = java.util.concurrent.CountDownLatch(1)
    val releaseRequestA401Latch = java.util.concurrent.CountDownLatch(1)
    val invalidationEvents = java.util.concurrent.CopyOnWriteArrayList<SessionInvalidationEvent>()

    val server = com.sun.net.httpserver.HttpServer.create(java.net.InetSocketAddress("127.0.0.1", 0), 0)
    server.executor = java.util.concurrent.Executors.newCachedThreadPool()
    server.createContext("/api/v1/patient/profile") { exchange ->
      requestAEnteredServerLatch.countDown()
      releaseRequestA401Latch.await(5, java.util.concurrent.TimeUnit.SECONDS)
      val errJson = """
        {
          "success": false,
          "error": {
            "code": "TOKEN_EXPIRED",
            "message": "Session A token expired"
          }
        }
      """.trimIndent()
      val bytes = errJson.toByteArray(Charsets.UTF_8)
      exchange.responseHeaders.add("Content-Type", "application/json; charset=utf-8")
      exchange.sendResponseHeaders(401, bytes.size.toLong())
      exchange.responseBody.use { it.write(bytes) }
    }
    server.start()

    try {
      val port = server.address.port
      val client = NityaAyuBackendClient(configuredBaseUrl = "http://127.0.0.1:$port")
      client.setOnSessionInvalidatedListener { invalidationEvents.add(it) }
      val tokenStore = SecureSessionTokenStore(
        backingStore = InMemorySessionBackingStore(),
        cipherEngine = JvmTestAesGcmCipherEngine()
      )
      val authRepo = BackendAuthRepository(backendClient = client, tokenStore = tokenStore)

      val sessionA = RemoteAuthSession(
        user = RemoteAuthenticatedUser("usr-session-A", "9811100001", "PATIENT", "User A", true),
        accessToken = "jwt-session-A",
        expiresIn = "15m"
      )
      val sessionB = RemoteAuthSession(
        user = RemoteAuthenticatedUser("usr-session-B", "9811100002", "PATIENT", "User B", true),
        accessToken = "jwt-session-B",
        expiresIn = "15m"
      )

      assertTrue(authRepo.acceptVerifiedAuthSession(sessionA))
      val genA = authRepo.currentAuthoritativeGeneration

      val staleRequestDeferred = async(kotlinx.coroutines.Dispatchers.IO) {
        client.executeJsonRequest(
          method = "GET",
          path = "/api/v1/patient/profile",
          requiresAuth = true,
          responseParser = { it }
        )
      }

      assertTrue(requestAEnteredServerLatch.await(5, java.util.concurrent.TimeUnit.SECONDS))

      // Commit Session B while Session A's request is in flight
      assertTrue(authRepo.acceptVerifiedAuthSession(sessionB))
      val genB = authRepo.currentAuthoritativeGeneration
      assertTrue(genB > genA)

      // Release HTTP 401 for Session A's request
      releaseRequestA401Latch.countDown()
      val staleResult = staleRequestDeferred.await()
      assertTrue(staleResult is BackendApiResult.Unauthorized)

      // Also verify that even if a late 401 parser reaches handleAuthoritative401Invalidation(genA)
      // after Session B (genB) has committed, it is rejected under sessionStateLock
      authRepo.handleAuthoritative401Invalidation(
        expectedGeneration = genA,
        event = SessionInvalidationEvent(
          reason = SessionInvalidationReason.EXPIRED,
          errorCode = BackendErrorCodes.TOKEN_EXPIRED,
          messageEn = "Late Session A 401",
          messageHi = "पुराना सत्र A 401",
          requestId = "req-late-session-a-401"
        )
      )

      // Session B must remain 100% active and untouched
      assertEquals(AppSessionState.SERVER_AUTHENTICATED, authRepo.sessionState.value.appSessionState)
      assertEquals("usr-session-B", authRepo.sessionState.value.user?.id)
      assertEquals(genB, authRepo.currentAuthoritativeGeneration)
      assertEquals(genB, client.currentSessionGeneration)
      assertEquals("Bearer jwt-session-B", client.buildAuthenticatedHeaders()["Authorization"])
      assertEquals("jwt-session-B", tokenStore.loadSession()?.accessToken)
      assertTrue("Stale Session A 401 must not fire invalidation listener for Session B", invalidationEvents.isEmpty())
    } finally {
      releaseRequestA401Latch.countDown()
      server.stop(0)
    }
  }

  @Test
  fun testC2_08_fourConcurrentHttp401Responses_invalidateSessionExactlyOnce() = runBlocking {
    val allFourArrivedBarrier = java.util.concurrent.CyclicBarrier(4)
    val externalInvalidationCount = java.util.concurrent.atomic.AtomicInteger(0)
    val cleanupListenerCount = java.util.concurrent.atomic.AtomicInteger(0)

    val server = com.sun.net.httpserver.HttpServer.create(java.net.InetSocketAddress("127.0.0.1", 0), 0)
    server.executor = java.util.concurrent.Executors.newFixedThreadPool(4)
    server.createContext("/api/v1/patient/profile") { exchange ->
      runCatching { allFourArrivedBarrier.await(5, java.util.concurrent.TimeUnit.SECONDS) }
      val errJson = """
        {
          "success": false,
          "error": {
            "code": "TOKEN_EXPIRED",
            "message": "Concurrent 401 expiration"
          }
        }
      """.trimIndent()
      val bytes = errJson.toByteArray(Charsets.UTF_8)
      exchange.responseHeaders.add("Content-Type", "application/json; charset=utf-8")
      exchange.sendResponseHeaders(401, bytes.size.toLong())
      exchange.responseBody.use { it.write(bytes) }
    }
    server.start()

    try {
      val port = server.address.port
      val client = NityaAyuBackendClient(configuredBaseUrl = "http://127.0.0.1:$port")
      client.setOnSessionInvalidatedListener { externalInvalidationCount.incrementAndGet() }
      val tokenStore = SecureSessionTokenStore(
        backingStore = InMemorySessionBackingStore(),
        cipherEngine = JvmTestAesGcmCipherEngine()
      )
      val authRepo = BackendAuthRepository(backendClient = client, tokenStore = tokenStore)
      authRepo.addSessionCleanupListener { cleanupListenerCount.incrementAndGet() }

      val sessionB = RemoteAuthSession(
        user = RemoteAuthenticatedUser("usr-c2-08", "9811100008", "PATIENT", "User 401x4", true),
        accessToken = "jwt-c2-08",
        expiresIn = "15m"
      )
      assertTrue(authRepo.acceptVerifiedAuthSession(sessionB))
      val genBefore401 = authRepo.currentAuthoritativeGeneration

      val jobs = (1..4).map {
        async(kotlinx.coroutines.Dispatchers.IO) {
          client.executeJsonRequest(
            method = "GET",
            path = "/api/v1/patient/profile",
            requiresAuth = true,
            responseParser = { it }
          )
        }
      }
      val results = jobs.map { it.await() }
      assertTrue(
        "Expected all four concurrent expired-session responses to be Unauthorized; actual results: ${results.map { it::class.qualifiedName }}",
        results.all { it is BackendApiResult.Unauthorized }
      )

      assertEquals(
        "4 concurrent 401s for the same session must increment generation exactly once",
        genBefore401 + 1L,
        authRepo.currentAuthoritativeGeneration
      )
      assertEquals(authRepo.currentAuthoritativeGeneration, client.currentSessionGeneration)
      assertEquals(1, cleanupListenerCount.get())
      assertEquals(1, externalInvalidationCount.get())
      assertEquals(AppSessionState.SESSION_EXPIRED, authRepo.sessionState.value.appSessionState)
      assertNull(tokenStore.loadSession())
    } finally {
      server.stop(0)
    }
  }

  @Test
  fun testC2_09_http401ObserverNotificationOrdering_preservesPatientRepositoryUnauthorizedState() = runBlocking {
    val notificationOrder = java.util.concurrent.CopyOnWriteArrayList<String>()

    val server = com.sun.net.httpserver.HttpServer.create(java.net.InetSocketAddress("127.0.0.1", 0), 0)
    server.executor = java.util.concurrent.Executors.newCachedThreadPool()
    server.createContext("/api/v1/patient/profile") { exchange ->
      val errJson = """
        {
          "success": false,
          "error": {
            "code": "TOKEN_EXPIRED",
            "message": "Session expired during profile fetch"
          }
        }
      """.trimIndent()
      val bytes = errJson.toByteArray(Charsets.UTF_8)
      exchange.responseHeaders.add("Content-Type", "application/json; charset=utf-8")
      exchange.sendResponseHeaders(401, bytes.size.toLong())
      exchange.responseBody.use { it.write(bytes) }
    }
    server.start()

    try {
      val port = server.address.port
      val client = NityaAyuBackendClient(configuredBaseUrl = "http://127.0.0.1:$port")
      val tokenStore = SecureSessionTokenStore(
        backingStore = InMemorySessionBackingStore(),
        cipherEngine = JvmTestAesGcmCipherEngine()
      )
      val authRepo = BackendAuthRepository(backendClient = client, tokenStore = tokenStore)
      val patientRepo = BackendPatientRepository(backendClient = client, authRepository = authRepo)

      authRepo.addSessionCleanupListener {
        assertEquals(
          "Session state must already be SESSION_EXPIRED when cleanup listener runs",
          AppSessionState.SESSION_EXPIRED,
          authRepo.sessionState.value.appSessionState
        )
        assertNull("Persisted token must already be cleared before cleanup listener runs", tokenStore.loadSession())
        notificationOrder.add("1_sessionCleanupListener")
      }
      client.addInternalSessionInvalidationObserver {
        notificationOrder.add("2_internalInvalidationObserver")
      }
      client.setOnSessionInvalidatedListener {
        notificationOrder.add("3_externalInvalidationListener")
      }

      val session = RemoteAuthSession(
        user = RemoteAuthenticatedUser("usr-c2-09", "9811100009", "PATIENT", "Order User", true),
        accessToken = "jwt-c2-09",
        expiresIn = "15m"
      )
      assertTrue(authRepo.acceptVerifiedAuthSession(session))

      val profileRes = patientRepo.getProfile()
      assertTrue(profileRes is BackendApiResult.Unauthorized)

      assertEquals(
        listOf(
          "1_sessionCleanupListener",
          "2_internalInvalidationObserver",
          "3_externalInvalidationListener"
        ),
        notificationOrder.toList()
      )
      assertTrue(
        "PatientRepository profileState must remain RemoteResourceState.Unauthorized (not overwritten with Idle)",
        patientRepo.profileState.value is RemoteResourceState.Unauthorized
      )
    } finally {
      server.stop(0)
    }
  }

  @Test
  fun testC2_10_restoreVersusLogout_logoutPreventsRestoreCommitAndClearsToken() = runBlocking {
    val connectionRegisteredLatch = java.util.concurrent.CountDownLatch(1)
    val releaseMeResponseLatch = java.util.concurrent.CountDownLatch(1)

    val server = com.sun.net.httpserver.HttpServer.create(java.net.InetSocketAddress("127.0.0.1", 0), 0)
    server.executor = java.util.concurrent.Executors.newCachedThreadPool()
    server.createContext("/api/v1/auth/me") { exchange ->
      releaseMeResponseLatch.await(5, java.util.concurrent.TimeUnit.SECONDS)
      val responseJson = """
        {
          "success": true,
          "data": {
            "id": "usr-c2-10",
            "mobile": "9811100010",
            "fullName": "Restore Logout User",
            "role": "PATIENT",
            "isActive": true
          }
        }
      """.trimIndent()
      val bytes = responseJson.toByteArray(Charsets.UTF_8)
      runCatching {
        exchange.responseHeaders.add("Content-Type", "application/json; charset=utf-8")
        exchange.sendResponseHeaders(200, bytes.size.toLong())
        exchange.responseBody.use { it.write(bytes) }
      }
    }
    server.start()

    val port = server.address.port
    val client = NityaAyuBackendClient(configuredBaseUrl = "http://127.0.0.1:$port")
    try {
      val tokenStore = SecureSessionTokenStore(
        backingStore = InMemorySessionBackingStore(),
        cipherEngine = JvmTestAesGcmCipherEngine()
      )
      tokenStore.saveSession(
        RemoteAuthSession(
          user = RemoteAuthenticatedUser("usr-c2-10", "9811100010", "PATIENT", "Restore Logout User", true),
          accessToken = "jwt-c2-10",
          expiresIn = "15m"
        )
      )
      client.setOnConnectionRegisteredListener { connectionRegisteredLatch.countDown() }
      val authRepo = BackendAuthRepository(backendClient = client, tokenStore = tokenStore)

      val restoreDeferred = async(kotlinx.coroutines.Dispatchers.IO) {
        authRepo.restoreAndVerifyPersistedSession()
      }
      assertTrue(connectionRegisteredLatch.await(5, java.util.concurrent.TimeUnit.SECONDS))

      authRepo.clearLocalSessionImmediatelyForLogout()
      releaseMeResponseLatch.countDown()

      assertEquals(SessionRestoreResult.NoStoredSession, restoreDeferred.await())
      assertEquals(AppSessionState.UNAUTHENTICATED, authRepo.sessionState.value.appSessionState)
      assertFalse(client.hasActiveSessionToken())
      assertNull(tokenStore.loadSession())
      assertEquals(authRepo.currentAuthoritativeGeneration, client.currentSessionGeneration)
    } finally {
      client.setOnConnectionRegisteredListener(null)
      connectionRegisteredLatch.countDown()
      releaseMeResponseLatch.countDown()
      server.stop(0)
    }
  }

  @Test
  fun testC2_11_restoreVersusLoginB_loginBSupersedesRestoreAndPreservesTokenB() = runBlocking {
    val connectionRegisteredLatch = java.util.concurrent.CountDownLatch(1)
    val releaseMeResponseLatch = java.util.concurrent.CountDownLatch(1)

    val server = com.sun.net.httpserver.HttpServer.create(java.net.InetSocketAddress("127.0.0.1", 0), 0)
    server.executor = java.util.concurrent.Executors.newCachedThreadPool()
    server.createContext("/api/v1/auth/me") { exchange ->
      releaseMeResponseLatch.await(5, java.util.concurrent.TimeUnit.SECONDS)
      val responseJson = """
        {
          "success": true,
          "data": {
            "id": "usr-c2-11-restoreA",
            "mobile": "9811100011",
            "fullName": "Restore A",
            "role": "PATIENT",
            "isActive": true
          }
        }
      """.trimIndent()
      val bytes = responseJson.toByteArray(Charsets.UTF_8)
      runCatching {
        exchange.responseHeaders.add("Content-Type", "application/json; charset=utf-8")
        exchange.sendResponseHeaders(200, bytes.size.toLong())
        exchange.responseBody.use { it.write(bytes) }
      }
    }
    server.start()

    val port = server.address.port
    val client = NityaAyuBackendClient(configuredBaseUrl = "http://127.0.0.1:$port")
    try {
      val tokenStore = SecureSessionTokenStore(
        backingStore = InMemorySessionBackingStore(),
        cipherEngine = JvmTestAesGcmCipherEngine()
      )
      tokenStore.saveSession(
        RemoteAuthSession(
          user = RemoteAuthenticatedUser("usr-c2-11-restoreA", "9811100011", "PATIENT", "Restore A", true),
          accessToken = "jwt-c2-11-restoreA",
          expiresIn = "15m"
        )
      )
      client.setOnConnectionRegisteredListener { connectionRegisteredLatch.countDown() }
      val authRepo = BackendAuthRepository(backendClient = client, tokenStore = tokenStore)

      val restoreDeferred = async(kotlinx.coroutines.Dispatchers.IO) {
        authRepo.restoreAndVerifyPersistedSession()
      }
      assertTrue(connectionRegisteredLatch.await(5, java.util.concurrent.TimeUnit.SECONDS))

      val sessionB = RemoteAuthSession(
        user = RemoteAuthenticatedUser("usr-c2-11-loginB", "9822200011", "PATIENT", "Login B", true),
        accessToken = "jwt-c2-11-loginB",
        expiresIn = "15m"
      )
      assertTrue(authRepo.acceptVerifiedAuthSession(sessionB))
      releaseMeResponseLatch.countDown()

      assertEquals(SessionRestoreResult.NoStoredSession, restoreDeferred.await())
      assertEquals(AppSessionState.SERVER_AUTHENTICATED, authRepo.sessionState.value.appSessionState)
      assertEquals("usr-c2-11-loginB", authRepo.sessionState.value.user?.id)
      assertEquals("jwt-c2-11-loginB", tokenStore.loadSession()?.accessToken)
      assertEquals(authRepo.currentAuthoritativeGeneration, client.currentSessionGeneration)
    } finally {
      client.setOnConnectionRegisteredListener(null)
      connectionRegisteredLatch.countDown()
      releaseMeResponseLatch.countDown()
      server.stop(0)
    }
  }

  @Test
  fun testC2_12_restoreVersusDemoMode_demoModeCancelsInFlightRestoreAndPreventsRestoreCommit() = runBlocking {
    val connectionRegisteredLatch = java.util.concurrent.CountDownLatch(1)
    val releaseMeResponseLatch = java.util.concurrent.CountDownLatch(1)

    val server = com.sun.net.httpserver.HttpServer.create(java.net.InetSocketAddress("127.0.0.1", 0), 0)
    server.executor = java.util.concurrent.Executors.newCachedThreadPool()
    server.createContext("/api/v1/auth/me") { exchange ->
      releaseMeResponseLatch.await(5, java.util.concurrent.TimeUnit.SECONDS)
      val responseJson = """
        {
          "success": true,
          "data": {
            "id": "usr-c2-12-restore",
            "mobile": "9811100012",
            "fullName": "Restore User",
            "role": "PATIENT",
            "isActive": true
          }
        }
      """.trimIndent()
      val bytes = responseJson.toByteArray(Charsets.UTF_8)
      runCatching {
        exchange.responseHeaders.add("Content-Type", "application/json; charset=utf-8")
        exchange.sendResponseHeaders(200, bytes.size.toLong())
        exchange.responseBody.use { it.write(bytes) }
      }
    }
    server.start()

    val port = server.address.port
    val client = NityaAyuBackendClient(configuredBaseUrl = "http://127.0.0.1:$port")
    try {
      val tokenStore = SecureSessionTokenStore(
        backingStore = InMemorySessionBackingStore(),
        cipherEngine = JvmTestAesGcmCipherEngine()
      )
      tokenStore.saveSession(
        RemoteAuthSession(
          user = RemoteAuthenticatedUser("usr-c2-12-restore", "9811100012", "PATIENT", "Restore User", true),
          accessToken = "jwt-c2-12-restore",
          expiresIn = "15m"
        )
      )
      client.setOnConnectionRegisteredListener { connectionRegisteredLatch.countDown() }
      val authRepo = BackendAuthRepository(backendClient = client, tokenStore = tokenStore)

      val restoreDeferred = async(kotlinx.coroutines.Dispatchers.IO) {
        authRepo.restoreAndVerifyPersistedSession()
      }
      assertTrue(connectionRegisteredLatch.await(5, java.util.concurrent.TimeUnit.SECONDS))

      assertTrue(authRepo.enterDebugDemoSandboxSession("9876543210", isDebugBuild = true))
      releaseMeResponseLatch.countDown()

      assertEquals(SessionRestoreResult.NoStoredSession, restoreDeferred.await())
      assertEquals(AppSessionState.LOCAL_DEBUG_DEMO, authRepo.sessionState.value.appSessionState)
      assertFalse(client.hasActiveSessionToken())
      assertNull(tokenStore.loadSession())
      assertEquals(authRepo.currentAuthoritativeGeneration, client.currentSessionGeneration)
    } finally {
      client.setOnConnectionRegisteredListener(null)
      connectionRegisteredLatch.countDown()
      releaseMeResponseLatch.countDown()
      server.stop(0)
    }
  }

  @Test
  fun testC2_13_restoreVersusGuestPreview_guestPreviewCancelsInFlightRestoreAndPreventsRestoreCommit() = runBlocking {
    val connectionRegisteredLatch = java.util.concurrent.CountDownLatch(1)
    val releaseMeResponseLatch = java.util.concurrent.CountDownLatch(1)

    val server = com.sun.net.httpserver.HttpServer.create(java.net.InetSocketAddress("127.0.0.1", 0), 0)
    server.executor = java.util.concurrent.Executors.newCachedThreadPool()
    server.createContext("/api/v1/auth/me") { exchange ->
      releaseMeResponseLatch.await(5, java.util.concurrent.TimeUnit.SECONDS)
      val responseJson = """
        {
          "success": true,
          "data": {
            "id": "usr-c2-13-restore",
            "mobile": "9811100013",
            "fullName": "Restore User",
            "role": "PATIENT",
            "isActive": true
          }
        }
      """.trimIndent()
      val bytes = responseJson.toByteArray(Charsets.UTF_8)
      runCatching {
        exchange.responseHeaders.add("Content-Type", "application/json; charset=utf-8")
        exchange.sendResponseHeaders(200, bytes.size.toLong())
        exchange.responseBody.use { it.write(bytes) }
      }
    }
    server.start()

    val port = server.address.port
    val client = NityaAyuBackendClient(configuredBaseUrl = "http://127.0.0.1:$port")
    try {
      val tokenStore = SecureSessionTokenStore(
        backingStore = InMemorySessionBackingStore(),
        cipherEngine = JvmTestAesGcmCipherEngine()
      )
      tokenStore.saveSession(
        RemoteAuthSession(
          user = RemoteAuthenticatedUser("usr-c2-13-restore", "9811100013", "PATIENT", "Restore User", true),
          accessToken = "jwt-c2-13-restore",
          expiresIn = "15m"
        )
      )
      client.setOnConnectionRegisteredListener { connectionRegisteredLatch.countDown() }
      val authRepo = BackendAuthRepository(backendClient = client, tokenStore = tokenStore)

      val restoreDeferred = async(kotlinx.coroutines.Dispatchers.IO) {
        authRepo.restoreAndVerifyPersistedSession()
      }
      assertTrue(connectionRegisteredLatch.await(5, java.util.concurrent.TimeUnit.SECONDS))

      authRepo.enterGuestPreviewSession("guest_c2_13")
      releaseMeResponseLatch.countDown()

      assertEquals(SessionRestoreResult.NoStoredSession, restoreDeferred.await())
      assertEquals(AppSessionState.GUEST_PREVIEW, authRepo.sessionState.value.appSessionState)
      assertFalse(client.hasActiveSessionToken())
      assertNull(tokenStore.loadSession())
      assertEquals(authRepo.currentAuthoritativeGeneration, client.currentSessionGeneration)
    } finally {
      client.setOnConnectionRegisteredListener(null)
      connectionRegisteredLatch.countDown()
      releaseMeResponseLatch.countDown()
      server.stop(0)
    }
  }

  @Test
  fun testC2_14_oldSessionAConnectionRegistrationRejectedAfterSessionBCommits() = runBlocking {
    val pausedBeforeRegisterLatch = java.util.concurrent.CountDownLatch(1)
    val allowRegisterAttemptLatch = java.util.concurrent.CountDownLatch(1)
    val serverHitCount = java.util.concurrent.atomic.AtomicInteger(0)

    val server = com.sun.net.httpserver.HttpServer.create(java.net.InetSocketAddress("127.0.0.1", 0), 0)
    server.executor = java.util.concurrent.Executors.newCachedThreadPool()
    server.createContext("/api/v1/patient/profile") { exchange ->
      serverHitCount.incrementAndGet()
      val bytes = """{"success":true,"data":{}}""".toByteArray(Charsets.UTF_8)
      exchange.sendResponseHeaders(200, bytes.size.toLong())
      exchange.responseBody.use { it.write(bytes) }
    }
    server.start()

    val port = server.address.port
    val client = NityaAyuBackendClient(configuredBaseUrl = "http://127.0.0.1:$port")
    try {
      val tokenStore = SecureSessionTokenStore(
        backingStore = InMemorySessionBackingStore(),
        cipherEngine = JvmTestAesGcmCipherEngine()
      )
      val authRepo = BackendAuthRepository(backendClient = client, tokenStore = tokenStore)

      val sessionA = RemoteAuthSession(
        user = RemoteAuthenticatedUser("usr-c2-14-A", "9811100014", "PATIENT", "User A", true),
        accessToken = "jwt-c2-14-A",
        expiresIn = "15m"
      )
      val sessionB = RemoteAuthSession(
        user = RemoteAuthenticatedUser("usr-c2-14-B", "9822200014", "PATIENT", "User B", true),
        accessToken = "jwt-c2-14-B",
        expiresIn = "15m"
      )
      assertTrue(authRepo.acceptVerifiedAuthSession(sessionA))

      client.setOnBeforeConnectionRegisterHook { _, _ ->
        pausedBeforeRegisterLatch.countDown()
        allowRegisterAttemptLatch.await(5, java.util.concurrent.TimeUnit.SECONDS)
      }

      val requestADeferred = async(kotlinx.coroutines.Dispatchers.IO) {
        client.executeJsonRequest(
          method = "GET",
          path = "/api/v1/patient/profile",
          requiresAuth = true,
          responseParser = { it }
        )
      }

      assertTrue(pausedBeforeRegisterLatch.await(5, java.util.concurrent.TimeUnit.SECONDS))

      // Commit Session B before Request A registers its connection
      assertTrue(authRepo.acceptVerifiedAuthSession(sessionB))
      client.setOnBeforeConnectionRegisterHook(null)
      allowRegisterAttemptLatch.countDown()

      val requestAResult = requestADeferred.await()
      assertTrue(
        "Late Session A connection registration must be rejected as Unauthorized after Session B commits",
        requestAResult is BackendApiResult.Unauthorized
      )
      assertEquals("Stale Session A request must never hit the server after registration rejection", 0, serverHitCount.get())
      assertEquals("usr-c2-14-B", authRepo.sessionState.value.user?.id)
      assertEquals(authRepo.currentAuthoritativeGeneration, client.currentSessionGeneration)
    } finally {
      client.setOnBeforeConnectionRegisterHook(null)
      pausedBeforeRegisterLatch.countDown()
      allowRegisterAttemptLatch.countDown()
      server.stop(0)
    }
  }

  @Test
  fun testC2_15_connectionCleanupAndRegistrationHook_executeOutsideClientLockWithoutLockInversion() = runBlocking {
    val server = com.sun.net.httpserver.HttpServer.create(java.net.InetSocketAddress("127.0.0.1", 0), 0)
    server.executor = java.util.concurrent.Executors.newCachedThreadPool()
    server.createContext("/api/v1/patient/profile") { exchange ->
      val bytes = """{"success":true,"data":{}}""".toByteArray(Charsets.UTF_8)
      runCatching {
        exchange.sendResponseHeaders(200, bytes.size.toLong())
        exchange.responseBody.use { it.write(bytes) }
      }
    }
    server.start()

    val port = server.address.port
    val client = NityaAyuBackendClient(configuredBaseUrl = "http://127.0.0.1:$port")
    try {
      val tokenStore = SecureSessionTokenStore(
        backingStore = InMemorySessionBackingStore(),
        cipherEngine = JvmTestAesGcmCipherEngine()
      )
      val authRepo = BackendAuthRepository(backendClient = client, tokenStore = tokenStore)
      val sessionA = RemoteAuthSession(
        user = RemoteAuthenticatedUser("usr-c2-15-A", "9811100015", "PATIENT", "User A", true),
        accessToken = "jwt-c2-15-A",
        expiresIn = "15m"
      )
      assertTrue(authRepo.acceptVerifiedAuthSession(sessionA))

      // Inside onConnectionRegisteredListener, invoke a repository mutation that acquires
      // tokenStoreIoLock -> sessionStateLock -> clientSessionLock. Because onConnectionRegisteredListener
      // runs strictly outside clientSessionLock, this must never deadlock or invert lock ordering.
      client.setOnConnectionRegisteredListener {
        authRepo.clearLocalSessionImmediatelyForLogout()
      }

      val result = client.executeJsonRequest(
        method = "GET",
        path = "/api/v1/patient/profile",
        requiresAuth = true,
        responseParser = { it }
      )
      assertTrue(
        "Request whose session was logged out during onConnectionRegisteredListener must abort as Unauthorized",
        result is BackendApiResult.Unauthorized
      )
      assertEquals(AppSessionState.UNAUTHENTICATED, authRepo.sessionState.value.appSessionState)
      assertEquals(authRepo.currentAuthoritativeGeneration, client.currentSessionGeneration)
    } finally {
      client.setOnConnectionRegisteredListener(null)
      server.stop(0)
    }
  }

  private class InMemorySessionBackingStore : SessionKeyValueBackingStore {
    private val map = mutableMapOf<String, String>()

    override fun readRaw(key: String): String? = map[key]

    override fun writeRaw(key: String, value: String) {
      map[key] = value
    }

    override fun removeRaw(key: String) {
      map.remove(key)
    }
  }

  /**
   * Test-only JVM `AES/GCM/NoPadding` cipher engine separated from [AndroidKeystoreSessionCipherEngine].
   * Uses standard JCE 256-bit AES key, fresh 12-byte random IV per encryption, and 128-bit GCM auth tag.
   */
  private class JvmTestAesGcmCipherEngine : SessionCipherEngine {
    private val secureRandom = java.security.SecureRandom()
    private var secretKey: javax.crypto.SecretKey = generateKey()

    override fun encrypt(plaintext: ByteArray, aad: ByteArray): CiphertextEnvelope {
      val iv = ByteArray(SecureSessionTokenStore.GCM_IV_LENGTH_BYTES)
      secureRandom.nextBytes(iv)
      val cipher = javax.crypto.Cipher.getInstance(SecureSessionTokenStore.AES_GCM_TRANSFORMATION)
      val spec = javax.crypto.spec.GCMParameterSpec(SecureSessionTokenStore.GCM_TAG_LENGTH_BITS, iv)
      cipher.init(javax.crypto.Cipher.ENCRYPT_MODE, secretKey, spec)
      cipher.updateAAD(aad)
      val ciphertextWithTag = cipher.doFinal(plaintext)
      return CiphertextEnvelope(iv = iv, ciphertextWithTag = ciphertextWithTag)
    }

    override fun decrypt(envelope: CiphertextEnvelope, aad: ByteArray): ByteArray {
      val cipher = javax.crypto.Cipher.getInstance(SecureSessionTokenStore.AES_GCM_TRANSFORMATION)
      val spec = javax.crypto.spec.GCMParameterSpec(SecureSessionTokenStore.GCM_TAG_LENGTH_BITS, envelope.iv)
      cipher.init(javax.crypto.Cipher.DECRYPT_MODE, secretKey, spec)
      cipher.updateAAD(aad)
      return cipher.doFinal(envelope.ciphertextWithTag)
    }

    override fun resetKeyOnCorruption() {
      secretKey = generateKey()
    }

    private fun generateKey(): javax.crypto.SecretKey {
      val keyGen = javax.crypto.KeyGenerator.getInstance("AES")
      keyGen.init(SecureSessionTokenStore.AES_KEY_SIZE_BITS, secureRandom)
      return keyGen.generateKey()
    }
  }
}
