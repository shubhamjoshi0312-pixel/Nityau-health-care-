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
class Day3PrivacyDataRightsTest {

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
      lastReceivedMethod = exchange.requestMethod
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
    requestId: String = "srv-req-day3-priv"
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
  fun testBilingualPrivacyPolicyAndTerms_containsOwnerPlaceholdersAndNonEmergencyDisclaimer() {
    val docs = BackendPrivacyRepository.getDefaultBilingualLegalDocuments()

    assertEquals(11, docs.privacyPolicySections.size)
    assertEquals(12, docs.termsSections.size)

    // Verify bilingual Hindi + English content in every section
    docs.privacyPolicySections.forEach { sec ->
      assertTrue(sec.titleEn.isNotBlank())
      assertTrue(sec.titleHi.isNotBlank())
      assertTrue(sec.bodyEn.isNotBlank())
      assertTrue(sec.bodyHi.isNotBlank())
    }
    docs.termsSections.forEach { sec ->
      assertTrue(sec.titleEn.isNotBlank())
      assertTrue(sec.titleHi.isNotBlank())
      assertTrue(sec.bodyEn.isNotBlank())
      assertTrue(sec.bodyHi.isNotBlank())
    }

    // Must mark unknown business details as placeholders requiring owner confirmation
    assertTrue(docs.placeholdersRequiringOwnerConfirmation.size >= 4)
    assertTrue(docs.placeholdersRequiringOwnerConfirmation.any { it.contains("OWNER_CONFIRMATION_REQUIRED") })

    // Must not falsely represent NityaAyu as a hospital or emergency medical provider
    assertTrue(docs.nonEmergencyDisclaimerEn.contains("NOT a hospital"))
    assertTrue(docs.nonEmergencyDisclaimerEn.contains("108"))
    assertTrue(docs.nonEmergencyDisclaimerHi.contains("108"))

    val lawfulDisclosure = docs.privacyPolicySections.first { it.sectionId == "8_lawful_disclosure_and_public_authorities" }
    assertTrue(lawfulDisclosure.bodyEn.contains("court order"))
    assertTrue(lawfulDisclosure.bodyHi.contains("न्यायालय"))

    val legalCooperation = docs.termsSections.first { it.sectionId == "terms_7_lawful_orders_and_cooperation" }
    assertTrue(legalCooperation.bodyEn.contains("lawful authorities"))
    assertTrue(legalCooperation.bodyHi.contains("कानूनी"))

    val liability = docs.termsSections.first { it.sectionId == "terms_11_liability_and_dispute_process" }
    assertTrue(liability.bodyEn.contains("cannot legally be limited"))
  }

  @Test
  fun testGranularConsentManagement_neverBundledAndSupportsIndividualGrantAndWithdrawal() = runBlocking {
    val defaultConsents = BackendPrivacyRepository.getDefaultGranularConsentCatalog()
    assertEquals(4, defaultConsents.size)
    assertEquals(
      setOf(
        "HOME_CARE_CLINICAL_DELIVERY",
        "MARKETPLACE_SERVICE_DELIVERY",
        "CARE_RECORD_PROCESSING",
        "EMERGENCY_CONTACT_DISCLOSURE"
      ),
      defaultConsents.map { it.purpose }.toSet()
    )
    assertTrue(defaultConsents.all { it.isOptional && !it.isGranted })

    val client = NityaAyuBackendClient(configuredBaseUrl = baseUrl)
    client.setSessionAccessToken("jwt-patient-day3-token")
    val repo = BackendPrivacyRepository(client)

    // Withdraw single consent purpose (HOME_CARE_CLINICAL_DELIVERY)
    customHandler = { exchange ->
      val consentObj = JSONObject()
        .put("purpose", "HOME_CARE_CLINICAL_DELIVERY")
        .put("isGranted", false)
        .put("consentVersion", "1.0")
        .put("revokedAt", "2026-11-25T12:00:00.000Z")
      val dataObj = JSONObject()
        .put("consent", consentObj)
        .put("activeBookingWarning", "Consent withdrawn. Active Home-Care booking noted.")
      sendJson(exchange, 200, JSONObject().put("success", true).put("data", dataObj))
    }

    val withdrawRes = repo.updateSingleConsent(
      purpose = "HOME_CARE_CLINICAL_DELIVERY",
      isGranted = false,
      consentVersion = "1.0",
      withdrawalReason = "Withdrawing home-care consent"
    )
    assertTrue(withdrawRes is BackendApiResult.Success)
    assertEquals("POST", lastReceivedMethod)
    assertEquals("/api/v1/patient/privacy/consents", lastReceivedPath)

    val sentJson = JSONObject(lastReceivedBody!!)
    assertEquals("HOME_CARE_CLINICAL_DELIVERY", sentJson.getString("purpose"))
    assertFalse(sentJson.getBoolean("isGranted"))

    val data = (withdrawRes as BackendApiResult.Success).data
    assertFalse(data.isGranted)
    assertNotNull(data.activeBookingWarning)
  }

  @Test
  fun testAccountDeactivationAndDeletion_requiresConfirmationAndParsesRetentionHold() = runBlocking {
    val client = NityaAyuBackendClient(configuredBaseUrl = baseUrl)
    client.setSessionAccessToken("jwt-patient-day3-token")
    val repo = BackendPrivacyRepository(client)

    // 1. Submitting without confirmation checkbox must be blocked locally before network call
    val unconfirmedRes = repo.submitAccountLifecycleRequest(
      requestType = "PERMANENT_DELETION",
      reason = "Delete my account",
      confirmUnderstandConsequences = false
    )
    assertTrue(unconfirmedRes is BackendApiResult.ValidationError)

    // 2. Submitting confirmed PERMANENT_DELETION request returns referenceId & retention summary
    customHandler = { exchange ->
      val retentionObj = JSONObject()
        .put("activeHomeCareBookingsCount", 1)
        .put("activeMarketplaceBookingsCount", 0)
        .put("openDisputesCount", 0)
        .put("pendingRefundsCount", 0)
        .put("completedClinicalVisitsRetainedCount", 2)
        .put("financialLedgerEntriesRetainedCount", 3)
        .put("hasActiveBlockers", true)
        .put("activeBlockerReasons", JSONArray().put("1 active Home-Care nursing booking(s) must be completed or cancelled first."))
        .put("legalRetentionExceptions", JSONArray().put("2 completed clinical service visit log(s) are retained in anonymized form."))

      val reqObj = JSONObject()
        .put("requestId", "req-uuid-1")
        .put("referenceId", "ACR-DEL-1234ABCD")
        .put("patientUserId", "usr-pat-1")
        .put("patientId", "PAT-D3-1001")
        .put("requestType", "PERMANENT_DELETION")
        .put("status", "HOLD_ACTIVE_BOOKINGS_OR_DISPUTES")
        .put("reason", "Requesting permanent account deletion")
        .put("confirmedConsequences", true)
        .put("retentionSummary", retentionObj)
        .put("createdAt", "2026-11-25T12:00:00.000Z")
        .put("updatedAt", "2026-11-25T12:00:00.000Z")

      sendJson(exchange, 201, JSONObject().put("success", true).put("data", reqObj))
    }

    val submitRes = repo.submitAccountLifecycleRequest(
      requestType = "PERMANENT_DELETION",
      reason = "Requesting permanent account deletion",
      confirmUnderstandConsequences = true
    )
    assertTrue(submitRes is BackendApiResult.Success)
    val record = (submitRes as BackendApiResult.Success).data
    assertEquals("ACR-DEL-1234ABCD", record.referenceId)
    assertEquals("HOLD_ACTIVE_BOOKINGS_OR_DISPUTES", record.status)
    assertTrue(record.retentionSummary.hasActiveBlockers)
    assertEquals(2, record.retentionSummary.completedClinicalVisitsRetainedCount)
  }

  @Test
  fun testPersonalDataExport_grievanceSubmission_andSessionExpiryHandling() = runBlocking {
    val client = NityaAyuBackendClient(configuredBaseUrl = baseUrl)
    client.setSessionAccessToken("jwt-patient-day3-token")
    val repo = BackendPrivacyRepository(client)

    // 1. Personal Data Export
    customHandler = { exchange ->
      val dp = JSONObject()
        .put("patientId", "PAT-D3-1001")
        .put("fullName", "Sita Devi")
        .put("mobile", "9500000001")
        .put("bloodGroupDisplay", "O+")
        .put("address", JSONObject().put("city", "Todabhim").put("pincode", "321611"))
      val exp = JSONObject()
        .put("exportReferenceId", "EXP-PAT-D3-1001-ABC")
        .put("generatedAt", "2026-11-25T12:30:00.000Z")
        .put("dataPrincipal", dp)
        .put("consents", JSONArray().put(JSONObject()))
        .put("homeCareBookings", JSONArray())
        .put("marketplaceBookings", JSONArray())
      sendJson(exchange, 200, JSONObject().put("success", true).put("data", exp))
    }

    val exportRes = repo.exportPersonalData()
    assertTrue(exportRes is BackendApiResult.Success)
    assertEquals("EXP-PAT-D3-1001-ABC", (exportRes as BackendApiResult.Success).data.exportReferenceId)

    // 2. Submit Grievance Ticket
    customHandler = { exchange ->
      val grv = JSONObject()
        .put("grievanceId", "grv-uuid-1")
        .put("referenceId", "GRV-8765DCBA")
        .put("patientUserId", "usr-pat-1")
        .put("category", "CONSENT_AND_DATA_SHARING")
        .put("subject", "Partner data access question")
        .put("description", "Requesting details on partner visit data retention window.")
        .put("status", "OPEN")
        .put("createdAt", "2026-11-25T12:35:00.000Z")
      sendJson(exchange, 201, JSONObject().put("success", true).put("data", grv))
    }

    val grvRes = repo.submitPrivacyGrievance(
      category = "CONSENT_AND_DATA_SHARING",
      subject = "Partner data access question",
      description = "Requesting details on partner visit data retention window."
    )
    assertTrue(grvRes is BackendApiResult.Success)
    assertEquals("GRV-8765DCBA", (grvRes as BackendApiResult.Success).data.referenceId)

    // 3. Session Expiry during account request returns 401 Unauthorized
    customHandler = { exchange ->
      val errObj = JSONObject()
        .put("code", "TOKEN_EXPIRED")
        .put("message", "Session token has expired")
      sendJson(exchange, 401, JSONObject().put("success", false).put("error", errObj))
    }

    val expiredRes = repo.submitAccountLifecycleRequest(
      requestType = "TEMPORARY_DEACTIVATION",
      reason = "Testing session expiry handling",
      confirmUnderstandConsequences = true
    )
    assertTrue(expiredRes is BackendApiResult.Unauthorized)
  }
}
