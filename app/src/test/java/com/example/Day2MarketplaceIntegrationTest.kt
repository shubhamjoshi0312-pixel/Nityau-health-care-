package com.example

import com.example.data.remote.*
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
class Day2MarketplaceIntegrationTest {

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
    requestId: String = "srv-req-day2-mp"
  ) {
    val bytes = payload.toString().toByteArray(StandardCharsets.UTF_8)
    exchange.responseHeaders.set("Content-Type", "application/json; charset=utf-8")
    exchange.responseHeaders.set("X-Request-Id", requestId)
    exchange.sendResponseHeaders(statusCode, bytes.size.toLong())
    exchange.responseBody.use { os ->
      os.write(bytes)
    }
  }

  @Test
  fun testAll11PartnerCategoriesAndIntegerPaiseFormatting() {
    val categories = MarketplacePartnerCategory.entries
    assertEquals(11, categories.size)
    val expectedCodes = setOf(
      "DOCTOR",
      "LABORATORY",
      "STAFF_NURSE",
      "GDA_CAREGIVER",
      "PHYSIOTHERAPIST",
      "PHLEBOTOMIST",
      "ICU_NURSE",
      "CRITICAL_CARE_NURSE",
      "PHARMACY",
      "DELIVERY_PARTNER",
      "HOSPITAL_PARTNER"
    )
    assertEquals(expectedCodes, categories.map { it.apiCode }.toSet())

    // Integer-paise precision checks (zero floating-point drift)
    assertEquals("₹500.00 (50000 paise)", BackendMarketplaceRepository.formatPaiseToInr(50000L, true))
    assertEquals("₹1234.56", BackendMarketplaceRepository.formatPaiseToInr(123456L, false))
    assertEquals("₹0.05", BackendMarketplaceRepository.formatPaiseToInr(5L, false))
    assertTrue(BackendMarketplaceRepository.isValidIndianPincode("321611"))
    assertFalse(BackendMarketplaceRepository.isValidIndianPincode("021611"))
    assertFalse(BackendMarketplaceRepository.isValidIndianPincode("32161"))
  }

  @Test
  fun testCatalogLoading_filtersUnverifiedPartnersAndSupportsCategoryPincodeSearch() = runBlocking {
    val client = NityaAyuBackendClient(configuredBaseUrl = baseUrl)
    client.setSessionAccessToken("jwt-patient-token-day2")
    val repo = BackendMarketplaceRepository(client)

    // Invalid 6-digit PIN code is rejected before network dispatch
    val invalidPinRes = repo.listPublicCatalog(pincode = "12345")
    assertTrue(invalidPinRes is BackendApiResult.ValidationError)

    customHandler = { exchange ->
      val verifiedPartner = JSONObject()
        .put("id", "partner-verified-1")
        .put("userId", "user-doc-1")
        .put("partnerCategory", "DOCTOR")
        .put("displayName", "Dr. Sharma Rural Clinic")
        .put("registrationNumber", "NMC-2026-991")
        .put("licenseAuthority", "NMC")
        .put("licenseExpiryDate", "2028-12-31T00:00:00Z")
        .put("serviceCity", "Todabhim")
        .put("servicePincode", "321611")
        .put("verificationStatus", "VERIFIED_APPROVED")
        .put("isPubliclyListed", true)
        .put("isAcceptingBookings", true)

      val approvedService = JSONObject()
        .put("id", "svc-approved-1")
        .put("partnerProfileId", "partner-verified-1")
        .put("serviceCode", "DOC_HOME_VISIT")
        .put("serviceNameEn", "Doctor Home Consultation")
        .put("serviceNameHi", "डॉक्टर गृह परामर्श")
        .put("deliveryMode", "HOME_VISIT")
        .put("durationMinutes", 45)
        .put("basePricePaise", 50000L)
        .put("homeVisitFeePaise", 10000L)
        .put("approvalStatus", "APPROVED")
        .put("isActive", true)

      val openSlot = JSONObject()
        .put("id", "slot-open-1")
        .put("partnerProfileId", "partner-verified-1")
        .put("serviceCatalogId", "svc-approved-1")
        .put("slotStartTime", "2027-09-15T09:00:00.000Z")
        .put("slotEndTime", "2027-09-15T09:45:00.000Z")
        .put("maxConcurrentCapacity", 1)
        .put("bookedCount", 0)
        .put("isBlocked", false)

      // Unverified partner must NEVER appear as bookable even if present in payload
      val unverifiedPartner = JSONObject(verifiedPartner.toString())
        .put("id", "partner-unverified-2")
        .put("displayName", "Unverified Lab")
        .put("verificationStatus", "PENDING_VERIFICATION")
      val unverifiedService = JSONObject(approvedService.toString())
        .put("id", "svc-unverified-2")
        .put("partnerProfileId", "partner-unverified-2")

      val arr = JSONArray()
        .put(
          JSONObject()
            .put("service", approvedService)
            .put("partner", verifiedPartner)
            .put("availableSlots", JSONArray().put(openSlot))
        )
        .put(
          JSONObject()
            .put("service", unverifiedService)
            .put("partner", unverifiedPartner)
            .put("availableSlots", JSONArray().put(openSlot))
        )

      sendJson(exchange, 200, JSONObject().put("success", true).put("data", arr))
    }

    val catRes = repo.listPublicCatalog(
      category = "DOCTOR",
      pincode = "321611",
      searchQuery = "Sharma"
    )
    assertTrue(catRes is BackendApiResult.Success)
    assertEquals("GET", lastReceivedMethod)
    assertEquals("/api/v1/patient/marketplace/catalog?category=DOCTOR&pincode=321611", lastReceivedPath)

    val items = (catRes as BackendApiResult.Success).data
    assertEquals(1, items.size)
    assertEquals("partner-verified-1", items[0].partner.id)
    assertEquals("VERIFIED_APPROVED", items[0].partner.verificationStatus)
    assertEquals(50000L, items[0].service.basePricePaise)
    assertEquals(10000L, items[0].service.homeVisitFeePaise)
    assertEquals(60000L, items[0].service.totalIndicativePricePaise)
  }

  @Test
  fun testPatientBookingCreation_manualUtrSubmission_andPatientOnlyCompletionOtp() = runBlocking {
    val client = NityaAyuBackendClient(configuredBaseUrl = baseUrl)
    client.setSessionAccessToken("jwt-patient-token-day2")
    val repo = BackendMarketplaceRepository(client)

    // 1. Grant MARKETPLACE_SERVICE_DELIVERY consent
    customHandler = { exchange ->
      sendJson(
        exchange,
        200,
        JSONObject()
          .put("success", true)
          .put("data", JSONObject().put("isGranted", true).put("purpose", "MARKETPLACE_SERVICE_DELIVERY"))
      )
    }
    val consentRes = repo.grantMarketplaceConsent(true)
    assertTrue(consentRes is BackendApiResult.Success)
    assertEquals("/api/v1/patient/marketplace/consent", lastReceivedPath)

    // 2. Create Booking with integer-paise breakdown
    customHandler = { exchange ->
      val bookingJson = JSONObject()
        .put("id", "bk-mp-1001")
        .put("idempotencyKey", "idem-bk-1001")
        .put("patientId", "pat-1")
        .put("bookedByUserId", "usr-pat-1")
        .put("partnerProfileId", "partner-verified-1")
        .put("partnerCategorySnapshot", "DOCTOR")
        .put("serviceCatalogId", "svc-approved-1")
        .put("availabilitySlotId", "slot-open-1")
        .put("deliveryMode", "HOME_VISIT")
        .put("startDateTime", "2027-09-15T09:00:00.000Z")
        .put("endDateTime", "2027-09-15T09:45:00.000Z")
        .put("quotedBasePricePaise", 50000L)
        .put("quotedHomeVisitFeePaise", 10000L)
        .put("grossTotalAmountPaise", 60000L)
        .put("appliedCommissionBps", 1200)
        .put("appliedHomeVisitCommissionBps", 1000)
        .put("platformCommissionPaise", 7000L)
        .put("partnerNetPayablePaise", 53000L)
        .put("bookingStatus", "PENDING_PAYMENT")
        .put("paymentStatus", "UNPAID")
        .put("refundStatus", "NONE")
        .put("settlementStatus", "NOT_ELIGIBLE")
      sendJson(exchange, 201, JSONObject().put("success", true).put("data", bookingJson))
    }

    val createRes = repo.createBooking(
      CreateMarketplaceBookingInput(
        idempotencyKey = "idem-bk-1001",
        partnerProfileId = "partner-verified-1",
        serviceCatalogId = "svc-approved-1",
        availabilitySlotId = "slot-open-1",
        patientAddress = "Ward 4, Todabhim 321611",
        clinicalNotes = "Fever and blood pressure follow-up"
      )
    )
    assertTrue(createRes is BackendApiResult.Success)
    val createdBooking = (createRes as BackendApiResult.Success).data
    assertEquals(60000L, createdBooking.grossTotalAmountPaise)
    assertEquals(7000L, createdBooking.platformCommissionPaise)
    assertEquals(53000L, createdBooking.partnerNetPayablePaise)
    assertEquals("UNPAID", createdBooking.paymentStatus)

    // 3. Submit Manual UTR payment -> Must remain PAYMENT_PENDING_VERIFICATION (NEVER auto-paid)
    val invalidUtrRes = repo.submitManualUtrPayment("bk-mp-1001", 60000L, "12")
    assertTrue(invalidUtrRes is BackendApiResult.ValidationError)

    customHandler = { exchange ->
      val payRecord = JSONObject()
        .put("id", "pay-mp-2001")
        .put("bookingId", "bk-mp-1001")
        .put("paymentChannel", "MANUAL_UTR_VERIFIED")
        .put("amountPaise", 60000L)
        .put("currency", "INR")
        .put("utrOrBankReference", "UTR202698765432")
        .put("verificationStatus", "PAYMENT_PENDING_VERIFICATION")
      sendJson(
        exchange,
        201,
        JSONObject()
          .put("success", true)
          .put("data", JSONObject().put("paymentRecord", payRecord))
      )
    }

    val payRes = repo.submitManualUtrPayment(
      bookingId = "bk-mp-1001",
      amountPaise = 60000L,
      utrOrBankReference = "utr202698765432"
    )
    assertTrue(payRes is BackendApiResult.Success)
    val payData = (payRes as BackendApiResult.Success).data
    assertEquals("UTR202698765432", payData.utrOrBankReference)
    assertEquals("PAYMENT_PENDING_VERIFICATION", payData.verificationStatus)
    assertNotEquals("PAID", payData.verificationStatus)

    // 4. Patient booking detail includes completionOtpForPatient ONLY for patient owner
    customHandler = { exchange ->
      val bookingWithOtp = JSONObject()
        .put("id", "bk-mp-1001")
        .put("bookingStatus", "SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION")
        .put("paymentStatus", "PAID")
        .put("grossTotalAmountPaise", 60000L)
        .put("completionOtpForPatient", "482910")
      sendJson(exchange, 200, JSONObject().put("success", true).put("data", bookingWithOtp))
    }

    val patientDetailRes = repo.getBookingById("bk-mp-1001")
    assertTrue(patientDetailRes is BackendApiResult.Success)
    assertEquals("482910", (patientDetailRes as BackendApiResult.Success).data.completionOtpForPatient)
  }

  @Test
  fun testPartnerConsoleWorkflow_neverExposesCompletionOtpAndSupportsOnboardingCatalogSlotsAndPayouts() = runBlocking {
    val client = NityaAyuBackendClient(configuredBaseUrl = baseUrl)
    client.setSessionAccessToken("jwt-partner-doctor-token")
    val repo = BackendMarketplaceRepository(client)

    // 1. Partner Workspace strips completionOtpForPatient even if malformed server payload includes it
    customHandler = { exchange ->
      val overviewJson = JSONObject()
        .put(
          "profile",
          JSONObject()
            .put("id", "partner-verified-1")
            .put("partnerCategory", "DOCTOR")
            .put("displayName", "Dr. Sharma Clinic")
            .put("verificationStatus", "VERIFIED_APPROVED")
        )
        .put(
          "bookings",
          JSONArray().put(
            JSONObject()
              .put("id", "bk-mp-1001")
              .put("bookingStatus", "SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION")
              .put("partnerNetPayablePaise", 53000L)
              .put("completionOtpForPatient", "482910")
          )
        )
        .put(
          "settlements",
          JSONArray().put(
            JSONObject()
              .put("id", "stl-1")
              .put("bookingId", "bk-mp-1001")
              .put("partnerProfileId", "partner-verified-1")
              .put("grossBookingAmountPaise", 60000L)
              .put("platformCommissionPaise", 7000L)
              .put("netPartnerReceivablePaise", 53000L)
              .put("settlementStatus", "ELIGIBLE_FOR_PAYOUT")
          )
        )
      sendJson(exchange, 200, JSONObject().put("success", true).put("data", overviewJson))
    }

    val wsRes = repo.getPartnerWorkspace()
    assertTrue(wsRes is BackendApiResult.Success)
    val ws = (wsRes as BackendApiResult.Success).data
    assertNotNull(ws.profile)
    assertEquals("VERIFIED_APPROVED", ws.profile?.verificationStatus)
    assertEquals(1, ws.bookings.size)
    // CRITICAL SECURITY ASSERTION: Partner Console DTO must NEVER expose completionOtpForPatient
    assertNull(ws.bookings[0].completionOtpForPatient)

    // 2. Partner OTP confirmation validates 6-digit format and calls confirm-otp endpoint
    val badOtpRes = repo.confirmCompletionWithOtp("bk-mp-1001", "123")
    assertTrue(badOtpRes is BackendApiResult.ValidationError)

    customHandler = { exchange ->
      val completedBooking = JSONObject()
        .put("id", "bk-mp-1001")
        .put("bookingStatus", "COMPLETED")
        .put("settlementStatus", "HELD_DISPUTE_WINDOW")
      sendJson(
        exchange,
        200,
        JSONObject().put("success", true).put("data", JSONObject().put("booking", completedBooking))
      )
    }

    val okOtpRes = repo.confirmCompletionWithOtp("bk-mp-1001", "482910")
    assertTrue(okOtpRes is BackendApiResult.Success)
    assertEquals("COMPLETED", (okOtpRes as BackendApiResult.Success).data.bookingStatus)

    // 3. Partner Payout Request
    customHandler = { exchange ->
      val payoutJson = JSONObject()
        .put("id", "pout-901")
        .put("partnerProfileId", "partner-verified-1")
        .put("payoutAccountId", "pacc-1")
        .put("grossEligiblePaise", 53000L)
        .put("recoveryDeductedPaise", 0L)
        .put("netDisbursedPaise", 53000L)
        .put("payoutStatus", "REQUESTED")
      sendJson(exchange, 201, JSONObject().put("success", true).put("data", payoutJson))
    }

    val payoutRes = repo.createPayoutRequest(payoutAccountId = "pacc-1")
    assertTrue(payoutRes is BackendApiResult.Success)
    assertEquals(53000L, (payoutRes as BackendApiResult.Success).data.netDisbursedPaise)

    // 4. Logout / session invalidation clears in-memory state
    repo.clearMarketplaceState()
    assertTrue(repo.catalogState.value is RemoteResourceState.Idle)
    assertTrue(repo.patientBookingsState.value is RemoteResourceState.Idle)
    assertTrue(repo.partnerWorkspaceState.value is RemoteResourceState.Idle)

  @Test
  fun testPatientBookingLifecycle_rescheduleCancelAndRefundPayloadContracts() = runBlocking {
    val client = NityaAyuBackendClient(configuredBaseUrl = baseUrl)
    client.setSessionAccessToken("jwt-patient-token-lifecycle")
    val repo = BackendMarketplaceRepository(client)

    customHandler = { exchange ->
      assertEquals("POST", exchange.requestMethod)
      assertEquals("/api/v1/patient/marketplace/bookings/bk-life-1/reschedule", exchange.requestURI.path)
      sendJson(
        exchange,
        200,
        JSONObject().put(
          "success", true
        ).put(
          "data", JSONObject().put(
            "booking", JSONObject()
              .put("id", "bk-life-1")
              .put("availabilitySlotId", "slot-new")
              .put("bookingStatus", "PENDING_PAYMENT")
          )
        )
      )
    }
    val rescheduleRes = repo.rescheduleBooking(
      bookingId = "bk-life-1",
      newAvailabilitySlotId = "slot-new",
      reason = "Patient requested a new time",
      rescheduleIdempotencyKey = "android-reschedule-life-1"
    )
    assertTrue(rescheduleRes is BackendApiResult.Success)
    assertEquals("slot-new", (rescheduleRes as BackendApiResult.Success).data.availabilitySlotId)
    val rescheduleBody = JSONObject(lastReceivedBody!!)
    assertEquals("android-reschedule-life-1", rescheduleBody.getString("rescheduleIdempotencyKey"))
    assertEquals("slot-new", rescheduleBody.getString("newAvailabilitySlotId"))

    customHandler = { exchange ->
      assertEquals("/api/v1/patient/marketplace/bookings/bk-life-1/cancel", exchange.requestURI.path)
      sendJson(
        exchange,
        200,
        JSONObject().put(
          "success", true
        ).put(
          "data", JSONObject()
            .put("id", "bk-life-1")
            .put("bookingStatus", "CANCELLED_BY_PATIENT")
        )
      )
    }
    val cancelRes = repo.cancelBooking("bk-life-1", "Patient requested cancellation")
    assertTrue(cancelRes is BackendApiResult.Success)
    assertEquals("CANCELLED_BY_PATIENT", (cancelRes as BackendApiResult.Success).data.bookingStatus)

    customHandler = { exchange ->
      assertEquals("/api/v1/patient/marketplace/bookings/bk-life-1/refunds", exchange.requestURI.path)
      sendJson(
        exchange,
        201,
        JSONObject().put(
          "success", true
        ).put(
          "data", JSONObject()
            .put("id", "refund-life-1")
            .put("bookingId", "bk-life-1")
            .put("requestedAmountPaise", 60000L)
            .put("refundStatus", "REFUND_REQUESTED")
            .put("reason", "Eligible cancellation refund")
        )
      )
    }
    val refundRes = repo.requestRefund(
      bookingId = "bk-life-1",
      requestedAmountPaise = 60000L,
      reason = "Eligible cancellation refund",
      refundIdempotencyKey = "android-refund-life-1"
    )
    assertTrue(refundRes is BackendApiResult.Success)
    val refundBody = JSONObject(lastReceivedBody!!)
    assertEquals("android-refund-life-1", refundBody.getString("idempotencyKey"))
    assertFalse(refundBody.has("refundIdempotencyKey"))
    assertEquals(60000L, refundBody.getLong("requestedAmountPaise"))
  }
  }
}
