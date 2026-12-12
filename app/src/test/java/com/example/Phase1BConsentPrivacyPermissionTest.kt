package com.example

import android.content.Context
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToKey
import androidx.compose.ui.test.performTextInput
import androidx.test.core.app.ApplicationProvider
import com.example.data.local.NityaAyuDatabase
import com.example.data.local.entity.PatientLocalProfileEntity
import com.example.data.preferences.AppPreferencesRepository
import com.example.data.remote.AppSessionState
import com.example.data.remote.BackendAuthRepository
import com.example.data.remote.BackendHomeCareRepository
import com.example.data.remote.BackendMarketplaceRepository
import com.example.data.remote.BackendPatientRepository
import com.example.data.remote.BackendPrivacyRepository
import com.example.data.remote.NityaAyuBackendClient
import com.example.data.remote.RemoteAuthenticatedUser
import com.example.data.remote.SecureSessionTokenStore
import com.example.ui.components.HomeCareAndServerSyncSection
import com.example.ui.components.NityaAyuConsentGovernanceManager
import com.example.ui.components.PatientMarketplaceSection
import com.example.ui.components.PatientPrivacyRightsSection
import com.example.ui.screens.AuthScreen
import com.example.ui.screens.EmergencySosScreen
import com.example.ui.screens.MedicineRemindersScreen
import com.example.ui.screens.NavigationTab
import com.example.ui.screens.PatientPortalScreen
import com.example.ui.theme.NityaAyuTheme
import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import java.net.InetSocketAddress
import java.time.LocalDate
import java.time.ZoneId
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * NityaAyu Healthcare — Phase 1B Verification Suite:
 * Centralized Terms, DPDP Privacy Policy, Contextual Purpose-Specific Consent & Runtime Permission Governance.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class Phase1BConsentPrivacyPermissionTest {

  @get:Rule
  val composeRule = createComposeRule()

  private lateinit var context: Context
  private lateinit var preferencesRepo: AppPreferencesRepository
  private var mockServer: HttpServer? = null

  @Before
  fun setUp() {
    context = ApplicationProvider.getApplicationContext()
    preferencesRepo = AppPreferencesRepository.getInstance(context)
    NityaAyuConsentGovernanceManager.resetForTesting(context)
  }

  @After
  fun tearDown() {
    mockServer?.stop(0)
    mockServer = null
    NityaAyuConsentGovernanceManager.resetForTesting(context)
  }

  // ============================================================================================
  // 1. FIX-01 & FIX-03: NO PRE-LOGIN STANDALONE LEGAL CARD + POST-LOGIN LEGAL CONSENT GATE
  // ============================================================================================
  @Test
  fun testFirstLaunchLegalConsent_acceptPersistsVersionAndTimestamp_andDoesNotRePromptWhenUnchanged() {
    val legalDocs = BackendPrivacyRepository.getDefaultBilingualLegalDocuments()
    val loginEndpointCalls = AtomicInteger(0)
    val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
    server.executor = Executors.newCachedThreadPool()
    server.createContext("/api/v1/auth/login") { exchange ->
      loginEndpointCalls.incrementAndGet()
      respondJson(
        exchange,
        200,
        """
        {
          "success": true,
          "data": {
            "accessToken": "jwt_phase1da_login_token",
            "expiresInSeconds": 3600,
            "user": {
              "id": "usr_phase1da_login_01",
              "mobile": "9876543210",
              "fullName": "Ramesh Meena",
              "role": "PATIENT",
              "isActive": true
            }
          }
        }
        """.trimIndent()
      )
    }
    server.start()
    mockServer = server
    val client = NityaAyuBackendClient(configuredBaseUrl = "http://127.0.0.1:${server.address.port}")
    val authRepository = BackendAuthRepository(client, tokenStore = null)
    var portalEnteredUserId: String? = null

    composeRule.setContent {
      NityaAyuTheme {
        AuthScreen(
          isHindi = false,
          onLanguageToggle = {},
          onPatientLoginSuccess = {},
          onStaffLoginSuccess = { _, _ -> },
          onExploreGuest = {},
          backendClient = client,
          authRepository = authRepository,
          onPatientBackendSessionVerified = { session -> portalEnteredUserId = session.user.id }
        )
      }
    }
    composeRule.waitForIdle()

    // FIX-01: Login screen does NOT display the standalone legal consent card above Login
    assertEquals(
      "Standalone FirstLaunchLegalConsentCard must not appear above Login",
      0,
      composeRule.onAllNodesWithTag("first_launch_legal_consent_card").fetchSemanticsNodes().size
    )
    assertEquals(
      0,
      composeRule.onAllNodesWithTag("first_launch_accept_legal_btn").fetchSemanticsNodes().size
    )

    // Non-blocking Terms & Privacy links remain accessible on AuthScreen and open LegalDocumentViewerDialog
    composeRule.onNodeWithTag("auth_read_terms_link").performScrollTo().performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("legal_document_viewer_dialog").assertIsDisplayed()
    composeRule.onNodeWithTag("legal_viewer_tab_privacy").performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("legal_viewer_close_btn").performClick()
    composeRule.waitForIdle()

    // Existing user logs in while required Terms & Privacy acceptance is missing
    composeRule.onNodeWithTag("auth_mobile_input").performScrollTo().performTextInput("9876543210")
    composeRule.onNodeWithTag("auth_password_input").performScrollTo().performTextInput("ValidPass123")
    composeRule.onNodeWithTag("auth_submit_button").performScrollTo().performClick()

    composeRule.waitUntil(timeoutMillis = 5_000) {
      composeRule.onAllNodesWithTag("post_login_legal_consent_gate_dialog").fetchSemanticsNodes().isNotEmpty()
    }
    assertEquals(1, loginEndpointCalls.get())
    // Portal entry must remain blocked until post-login gate is completed
    assertEquals(null, portalEnteredUserId)

    // Attempt to continue with neither checkbox checked -> blocked
    composeRule.onNodeWithTag("post_login_legal_accept_continue_btn").performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("post_login_legal_error_text").assertIsDisplayed()
    assertEquals(null, portalEnteredUserId)

    // Check only Terms checkbox -> still blocked when Privacy is unchecked
    composeRule.onNodeWithTag("post_login_terms_checkbox").performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("post_login_legal_accept_continue_btn").performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("post_login_legal_error_text").assertIsDisplayed()
    assertEquals(null, portalEnteredUserId)

    // Uncheck Terms and check only Privacy checkbox -> still blocked when Terms is unchecked
    composeRule.onNodeWithTag("post_login_terms_checkbox").performClick()
    composeRule.onNodeWithTag("post_login_privacy_checkbox").performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("post_login_legal_accept_continue_btn").performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("post_login_legal_error_text").assertIsDisplayed()
    assertEquals(null, portalEnteredUserId)

    // Now check both Terms & Privacy checkboxes and confirm
    composeRule.onNodeWithTag("post_login_terms_checkbox").performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("post_login_legal_accept_continue_btn").performClick()
    composeRule.waitForIdle()

    // Portal entry succeeds without repeating the login request
    assertEquals("usr_phase1da_login_01", portalEnteredUserId)
    assertEquals(1, loginEndpointCalls.get())
    assertEquals(
      0,
      composeRule.onAllNodesWithTag("post_login_legal_consent_gate_dialog").fetchSemanticsNodes().size
    )

    // Verify versioned acceptance and timestamp persisted in AppPreferencesRepository
    val storedRecord = preferencesRepo.getLegalAcceptanceRecord(AppPreferencesRepository.SCOPE_FIRST_LAUNCH_DEVICE)
    assertNotNull(storedRecord)
    assertEquals(legalDocs.termsVersion, storedRecord!!.acceptedTermsVersion)
    assertEquals(legalDocs.privacyPolicyVersion, storedRecord.acceptedPrivacyVersion)
    assertTrue("Accepted timestamp must be recorded", storedRecord.acceptedAtIso.isNotBlank())
    assertTrue(
      NityaAyuConsentGovernanceManager.isFirstLaunchLegalAccepted(
        preferencesRepo = preferencesRepo,
        requiredTermsVersion = legalDocs.termsVersion,
        requiredPrivacyVersion = legalDocs.privacyPolicyVersion
      )
    )

    // Verify general legal acceptance NEVER grants any of the 4 optional service-specific consents
    listOf(
      "MARKETPLACE_SERVICE_DELIVERY",
      "HOME_CARE_CLINICAL_DELIVERY",
      "CARE_RECORD_PROCESSING",
      "EMERGENCY_CONTACT_DISCLOSURE"
    ).forEach { purpose ->
      assertFalse(
        "General legal acceptance must never grant $purpose",
        NityaAyuConsentGovernanceManager.isPurposeConsentGranted(
          preferencesRepo = preferencesRepo,
          patientId = "usr_phase1da_login_01",
          isGuest = false,
          purpose = purpose,
          requireServerVerified = false
        )
      )
    }
  }

  // ============================================================================================
  // 2. FIX-03: CURRENT VERSION SKIPS POST-LOGIN GATE; OUTDATED VERSION RE-PROMPTS POST-LOGIN GATE
  // ============================================================================================
  @Test
  fun testFirstLaunchLegalConsent_policyVersionChange_rePromptsUntilNewVersionAccepted() {
    val loginEndpointCalls = AtomicInteger(0)
    val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
    server.executor = Executors.newCachedThreadPool()
    server.createContext("/api/v1/auth/login") { exchange ->
      val callNum = loginEndpointCalls.incrementAndGet()
      respondJson(
        exchange,
        200,
        """
        {
          "success": true,
          "data": {
            "accessToken": "jwt_phase1da_v_token_$callNum",
            "expiresInSeconds": 3600,
            "user": {
              "id": "usr_phase1da_ver_$callNum",
              "mobile": "9876543210",
              "fullName": "Sunita Devi",
              "role": "PATIENT",
              "isActive": true
            }
          }
        }
        """.trimIndent()
      )
    }
    server.start()
    mockServer = server
    val client = NityaAyuBackendClient(configuredBaseUrl = "http://127.0.0.1:${server.address.port}")
    val authRepository = BackendAuthRepository(client, tokenStore = null)

    // Pre-record v1 acceptance for an existing user
    runBlocking {
      NityaAyuConsentGovernanceManager.recordFirstLaunchLegalAcceptance(
        preferencesRepo = preferencesRepo,
        termsVersion = "2026.11-TERMS-v1",
        privacyVersion = "2026.11-DPDP-v1"
      )
    }

    var activeTermsVersion by mutableStateOf("2026.11-TERMS-v1")
    var activePrivacyVersion by mutableStateOf("2026.11-DPDP-v1")
    val enteredSessions = CopyOnWriteArrayList<String>()

    composeRule.setContent {
      NityaAyuTheme {
        AuthScreen(
          isHindi = false,
          onLanguageToggle = {},
          onPatientLoginSuccess = {},
          onStaffLoginSuccess = { _, _ -> },
          onExploreGuest = {},
          backendClient = client,
          authRepository = authRepository,
          onPatientBackendSessionVerified = { session -> enteredSessions.add(session.user.id) },
          requiredTermsVersion = activeTermsVersion,
          requiredPrivacyVersion = activePrivacyVersion
        )
      }
    }
    composeRule.waitForIdle()

    // 1. Login when accepted versions match current v1 -> NO post-login gate, immediate portal entry
    composeRule.onNodeWithTag("auth_mobile_input").performScrollTo().performTextInput("9876543210")
    composeRule.onNodeWithTag("auth_password_input").performScrollTo().performTextInput("ValidPass123")
    composeRule.onNodeWithTag("auth_submit_button").performScrollTo().performClick()

    composeRule.waitUntil(timeoutMillis = 5_000) {
      enteredSessions.contains("usr_phase1da_ver_1")
    }
    assertEquals(
      "Existing user with current legal versions must bypass post-login gate",
      0,
      composeRule.onAllNodesWithTag("post_login_legal_consent_gate_dialog").fetchSemanticsNodes().size
    )

    // 2. Upgrade required policy versions to v2 and log in again -> Post-login gate MUST appear
    composeRule.runOnIdle {
      activeTermsVersion = "2026.12-TERMS-v2"
      activePrivacyVersion = "2026.12-DPDP-v2"
    }
    composeRule.waitForIdle()

    composeRule.onNodeWithTag("auth_submit_button").performScrollTo().performClick()
    composeRule.waitUntil(timeoutMillis = 5_000) {
      composeRule.onAllNodesWithTag("post_login_legal_consent_gate_dialog").fetchSemanticsNodes().isNotEmpty()
    }
    assertFalse("Portal entry must wait until v2 documents are accepted", enteredSessions.contains("usr_phase1da_ver_2"))

    // Accept both v2 checkboxes in post-login gate
    composeRule.onNodeWithTag("post_login_terms_checkbox").performClick()
    composeRule.onNodeWithTag("post_login_privacy_checkbox").performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("post_login_legal_accept_continue_btn").performClick()
    composeRule.waitForIdle()

    assertTrue(enteredSessions.contains("usr_phase1da_ver_2"))
    val updatedRecord = preferencesRepo.getLegalAcceptanceRecord(AppPreferencesRepository.SCOPE_FIRST_LAUNCH_DEVICE)
    assertNotNull(updatedRecord)
    assertEquals("2026.12-TERMS-v2", updatedRecord!!.acceptedTermsVersion)
    assertEquals("2026.12-DPDP-v2", updatedRecord.acceptedPrivacyVersion)
  }

  // ============================================================================================
  // 3. FIX-02: TWO SEPARATE REGISTRATION CHECKBOXES & GUEST PREVIEW ISOLATION
  // ============================================================================================
  @Test
  fun testRegistrationBlockedWithoutLegalAcceptance_andAllowedAfterAcceptance_whileGuestPreviewNeverPersistsPersonalConsent() {
    val legalDocs = BackendPrivacyRepository.getDefaultBilingualLegalDocuments()
    val registerEndpointCalls = AtomicInteger(0)
    val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
    server.executor = Executors.newCachedThreadPool()
    server.createContext("/api/v1/auth/register") { exchange ->
      registerEndpointCalls.incrementAndGet()
      respondJson(
        exchange,
        201,
        """
        {
          "success": true,
          "data": {
            "accessToken": "jwt_phase1b_reg_token",
            "expiresInSeconds": 3600,
            "user": {
              "id": "usr_phase1b_reg_01",
              "mobile": "9876509988",
              "fullName": "Kavita Meena",
              "role": "PATIENT",
              "isActive": true
            }
          }
        }
        """.trimIndent()
      )
    }
    server.start()
    mockServer = server
    val baseUrl = "http://127.0.0.1:${server.address.port}"
    val client = NityaAyuBackendClient(configuredBaseUrl = baseUrl)
    val authRepository = BackendAuthRepository(client, tokenStore = null)

    var guestExplored = false
    var registeredUserId: String? = null

    composeRule.setContent {
      NityaAyuTheme {
        AuthScreen(
          isHindi = false,
          onLanguageToggle = {},
          onPatientLoginSuccess = {},
          onStaffLoginSuccess = { _, _ -> },
          onExploreGuest = { guestExplored = true },
          backendClient = client,
          authRepository = authRepository,
          onPatientBackendSessionVerified = { session -> registeredUserId = session.user.id }
        )
      }
    }
    composeRule.waitForIdle()

    // 1. Switch to Registration Mode: verify two separate mandatory checkboxes exist and neither is preselected
    composeRule.onNodeWithTag("auth_register_mode_toggle").performScrollTo().performClick()
    composeRule.waitForIdle()

    composeRule.onNodeWithTag("auth_register_terms_checkbox").performScrollTo().assertIsDisplayed()
    composeRule.onNodeWithTag("auth_register_privacy_checkbox").performScrollTo().assertIsDisplayed()

    composeRule.onNodeWithTag("auth_name_input").performScrollTo().performTextInput("Kavita Meena")
    composeRule.onNodeWithTag("auth_mobile_input").performScrollTo().performTextInput("9876509988")
    composeRule.onNodeWithTag("auth_password_input").performScrollTo().performTextInput("KavitaPass123")

    // Case A: Neither checkbox checked -> Registration blocked (0 API calls)
    composeRule.onNodeWithTag("auth_submit_button").performScrollTo().performClick()
    composeRule.waitForIdle()
    assertEquals(0, registerEndpointCalls.get())
    composeRule.onNodeWithTag("auth_error_card").performScrollTo().assertIsDisplayed()

    // Case B: Only Terms checked, Privacy unchecked -> Registration blocked (0 API calls)
    composeRule.onNodeWithTag("auth_register_terms_checkbox").performScrollTo().performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("auth_submit_button").performScrollTo().performClick()
    composeRule.waitForIdle()
    assertEquals(0, registerEndpointCalls.get())
    composeRule.onNodeWithTag("auth_error_card").performScrollTo().assertIsDisplayed()

    // Case C: Uncheck Terms, check only Privacy -> Registration blocked (0 API calls)
    composeRule.onNodeWithTag("auth_register_terms_checkbox").performScrollTo().performClick()
    composeRule.onNodeWithTag("auth_register_privacy_checkbox").performScrollTo().performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("auth_submit_button").performScrollTo().performClick()
    composeRule.waitForIdle()
    assertEquals(0, registerEndpointCalls.get())
    composeRule.onNodeWithTag("auth_error_card").performScrollTo().assertIsDisplayed()

    // 2. Verify Guest Preview works without storing any personal consent record
    composeRule.onNodeWithTag("auth_guest_button").performScrollTo().performClick()
    composeRule.waitForIdle()
    assertTrue(guestExplored)
    assertTrue(
      NityaAyuConsentGovernanceManager.getLocalConsentHistory(
        patientId = "guest_readonly_preview",
        isGuest = true
      ).isEmpty()
    )

    // 3. Case D: Check Terms as well so BOTH checkboxes are checked, then submit registration
    composeRule.onNodeWithTag("auth_register_terms_checkbox").performScrollTo().performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("auth_submit_button").performScrollTo().performClick()

    composeRule.waitUntil(timeoutMillis = 5_000) {
      registeredUserId == "usr_phase1b_reg_01"
    }
    assertEquals(1, registerEndpointCalls.get())
    assertEquals("usr_phase1b_reg_01", registeredUserId)

    // Verify accepted Terms & Privacy versions persisted upon registration with both checkboxes
    val storedRecord = preferencesRepo.getLegalAcceptanceRecord(AppPreferencesRepository.SCOPE_FIRST_LAUNCH_DEVICE)
    assertNotNull(storedRecord)
    assertEquals(legalDocs.termsVersion, storedRecord!!.acceptedTermsVersion)
    assertEquals(legalDocs.privacyPolicyVersion, storedRecord.acceptedPrivacyVersion)

    // Verify registration legal acceptance does NOT grant any optional service-specific consent
    listOf(
      "MARKETPLACE_SERVICE_DELIVERY",
      "HOME_CARE_CLINICAL_DELIVERY",
      "CARE_RECORD_PROCESSING",
      "EMERGENCY_CONTACT_DISCLOSURE"
    ).forEach { purpose ->
      assertFalse(
        NityaAyuConsentGovernanceManager.isPurposeConsentGranted(
          preferencesRepo = preferencesRepo,
          patientId = "usr_phase1b_reg_01",
          isGuest = false,
          purpose = purpose,
          requireServerVerified = false
        )
      )
    }
  }

  // ============================================================================================
  // 4. MARKETPLACE BOOKING CONSENT GATE (NO SILENT AUTO-GRANT, DECLINE BLOCKS, WITHDRAWAL BLOCKS)
  // ============================================================================================
  @Test
  fun testMarketplaceBooking_noSilentConsentAutoGrant_declineBlocksBooking_grantAllowsBooking_withdrawalBlocksSubsequentBooking() {
    val consentRequests = CopyOnWriteArrayList<Boolean>()
    val createBookingCalls = AtomicInteger(0)

    val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
    server.executor = Executors.newCachedThreadPool()
    server.createContext("/api/v1/patient/marketplace/catalog") { exchange ->
      respondJson(
        exchange,
        200,
        """
        {
          "success": true,
          "data": {
            "total": 1,
            "items": [
              {
                "service": {
                  "id": "svc_doc_1b",
                  "partnerProfileId": "ptr_doc_1b",
                  "serviceCode": "DOC-OPD-1B",
                  "serviceNameEn": "Rural Family Physician Consult",
                  "serviceNameHi": "ग्रामीण पारिवारिक डॉक्टर परामर्श",
                  "descriptionEn": "Verified consultation",
                  "descriptionHi": "सत्यापित परामर्श",
                  "basePricePaise": 30000,
                  "homeVisitFeePaise": 0,
                  "totalIndicativePricePaise": 30000,
                  "durationMinutes": 20,
                  "deliveryMode": "HOME_VISIT",
                  "approvalStatus": "APPROVED",
                  "isActive": true
                },
                "partner": {
                  "id": "ptr_doc_1b",
                  "partnerCategory": "DOCTOR",
                  "displayName": "Dr. Rajesh Sharma",
                  "qualificationSummary": "MBBS",
                  "registrationNumber": "RMC-2026-101",
                  "yearsOfExperience": 11,
                  "serviceCity": "Todabhim",
                  "serviceDistrict": "Karauli",
                  "serviceState": "Rajasthan",
                  "servicePincode": "321611",
                  "verificationStatus": "VERIFIED_APPROVED",
                  "isPubliclyListed": true,
                  "isAcceptingBookings": true
                },
                "availableSlots": [
                  {
                    "id": "slot_doc_1b",
                    "slotStartTime": "2026-12-01T10:00:00.000Z",
                    "slotEndTime": "2026-12-01T10:30:00.000Z",
                    "maxConcurrentCapacity": 2,
                    "bookedCount": 0,
                    "isBlocked": false
                  }
                ]
              }
            ]
          }
        }
        """.trimIndent()
      )
    }
    server.createContext("/api/v1/patient/marketplace/bookings") { exchange ->
      if (exchange.requestMethod == "POST") {
        createBookingCalls.incrementAndGet()
        respondJson(
          exchange,
          201,
          """
          {
            "success": true,
            "data": {
              "id": "mbk_phase1b_001",
              "patientUserId": "usr_1b_mkt",
              "partnerProfileId": "ptr_doc_1b",
              "serviceCatalogId": "svc_doc_1b",
              "availabilitySlotId": "slot_doc_1b",
              "partnerCategorySnapshot": "DOCTOR",
              "serviceNameEn": "Rural Family Physician Consult",
              "bookingStatus": "REQUESTED",
              "paymentStatus": "UNPAID",
              "refundStatus": "NOT_APPLICABLE",
              "quotedBasePricePaise": 30000,
              "quotedHomeVisitFeePaise": 0,
              "grossTotalAmountPaise": 30000,
              "platformCommissionBps": 1000,
              "platformCommissionPaise": 3000,
              "partnerNetPayoutPaise": 27000
            }
          }
          """.trimIndent()
        )
      } else {
        respondJson(exchange, 200, """{"success":true,"data":{"total":0,"items":[]}}""")
      }
    }
    server.createContext("/api/v1/patient/marketplace/consent") { exchange ->
      val body = exchange.requestBody.bufferedReader().readText()
      val granted = body.contains("\"isGranted\":true")
      consentRequests.add(granted)
      respondJson(
        exchange,
        200,
        """
        {
          "success": true,
          "data": {
            "purpose": "MARKETPLACE_SERVICE_DELIVERY",
            "isGranted": $granted,
            "consentVersion": "1.0"
          }
        }
        """.trimIndent()
      )
    }
    server.start()
    mockServer = server

    val client = NityaAyuBackendClient(configuredBaseUrl = "http://127.0.0.1:${server.address.port}")
    client.setSessionAccessToken("jwt_phase1b_mkt_token")

    composeRule.setContent {
      NityaAyuTheme {
        Column(modifier = Modifier.verticalScroll(rememberScrollState())) {
          PatientMarketplaceSection(
            patientId = "server_u_usr_1b_mkt",
            isGuest = false,
            isHindi = false,
            defaultPincode = "321611",
            backendClient = client,
            appSessionState = AppSessionState.SERVER_AUTHENTICATED
          )
        }
      }
    }

    composeRule.waitUntil(timeoutMillis = 5_000) {
      composeRule.onAllNodesWithTag("marketplace_select_service_btn_svc_doc_1b").fetchSemanticsNodes().isNotEmpty()
    }

    // Select slot & open booking checkout
    composeRule.onNodeWithTag("marketplace_select_service_btn_svc_doc_1b").performScrollTo().performClick()
    composeRule.waitForIdle()

    // Click Review Consent & Book — must NOT silently grant consent or create booking
    composeRule.onNodeWithTag("marketplace_confirm_booking_btn").performScrollTo().performClick()
    composeRule.waitForIdle()

    composeRule.onNodeWithTag("contextual_consent_dialog_MARKETPLACE_SERVICE_DELIVERY").assertIsDisplayed()
    assertEquals(0, consentRequests.size)
    assertEquals(0, createBookingCalls.get())

    // 1. Decline consent -> must block booking creation
    composeRule.onNodeWithTag("contextual_consent_decline_btn").performClick()
    composeRule.waitForIdle()
    assertEquals(0, createBookingCalls.get())
    composeRule.onNodeWithTag("marketplace_feedback_banner").performScrollTo().assertIsDisplayed()

    // 2. Click Review Consent & Book again and GRANT consent -> creates booking
    composeRule.onNodeWithTag("marketplace_confirm_booking_btn").performScrollTo().performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("contextual_consent_dialog_MARKETPLACE_SERVICE_DELIVERY").assertIsDisplayed()
    composeRule.onNodeWithTag("contextual_consent_grant_btn").performClick()

    composeRule.waitUntil(timeoutMillis = 5_000) {
      createBookingCalls.get() == 1
    }
    assertTrue(consentRequests.contains(true))

    // Wait for the booking request to finish and re-enable actions before withdrawal.
    // The mock server increments createBookingCalls before the HTTP response is parsed.
    composeRule.waitUntil(timeoutMillis = 5_000) {
      runCatching {
        composeRule.onNodeWithTag("marketplace_withdraw_consent_btn").assertIsEnabled()
        true
      }.getOrDefault(false)
    }
    composeRule.waitForIdle()

    // 3. Withdraw MARKETPLACE_SERVICE_DELIVERY consent via inline Withdraw button
    composeRule.onNodeWithTag("marketplace_withdraw_consent_btn").performScrollTo().performClick()
    composeRule.waitUntil(timeoutMillis = 5_000) {
      consentRequests.contains(false)
    }
    // The mock server records the request before the response is processed by Compose.
    // Wait for the consent state to update and the withdrawal control to disappear.
    composeRule.waitUntil(timeoutMillis = 5_000) {
      composeRule.onAllNodesWithTag("marketplace_withdraw_consent_btn")
        .fetchSemanticsNodes().isEmpty()
    }

    // The successful booking refreshes the catalog asynchronously. Wait for the
    // service card to return before starting the next booking attempt.
    composeRule.waitUntil(timeoutMillis = 5_000) {
      composeRule.onAllNodesWithTag("marketplace_select_service_btn_svc_doc_1b")
        .fetchSemanticsNodes().isNotEmpty()
    }

    // Subsequent booking attempt must re-prompt for consent and NOT auto-create booking
    composeRule.onNodeWithTag("marketplace_select_service_btn_svc_doc_1b").performScrollTo().performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("marketplace_confirm_booking_btn").performScrollTo().performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("contextual_consent_dialog_MARKETPLACE_SERVICE_DELIVERY").assertIsDisplayed()
    assertEquals(1, createBookingCalls.get())
  }

  // ============================================================================================
  // 5. HOME-CARE BOOKING GATED ON HOME_CARE_CLINICAL_DELIVERY CONSENT
  // ============================================================================================
  @Test
  fun testHomeCareBooking_gatedOnHomeCareClinicalDeliveryConsent_declineBlocks_grantAllows_withdrawalBlocks() {
    val homeCareCreateCalls = AtomicInteger(0)
    val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
    server.executor = Executors.newCachedThreadPool()
    server.createContext("/api/v1/patient/profile") { exchange ->
      respondJson(
        exchange,
        200,
        """
        {
          "success": true,
          "data": {
            "patientId": "PAT-1B-HC",
            "userId": "usr_1b_hc",
            "fullName": "Ramesh Gurjar",
            "mobile": "9876543210",
            "role": "PATIENT",
            "bloodGroup": "B_POS",
            "bloodGroupDisplay": "B+",
            "preferredLanguage": "en",
            "profileCompletionPercentage": 80,
            "address": {"line": "Ward 4", "city": "Todabhim", "state": "Rajasthan", "pincode": "321611"},
            "allergies": [],
            "emergencyContacts": [],
            "importantMedicalInfo": {"hasAllergies": false, "hasChronicConditions": false, "classification": "PATIENT_REPORTED"},
            "updatedAt": "2026-11-27T00:00:00.000Z"
          }
        }
        """.trimIndent()
      )
    }
    server.createContext("/api/v1/patient/home-care/bookings") { exchange ->
      if (exchange.requestMethod == "POST") {
        homeCareCreateCalls.incrementAndGet()
        respondJson(
          exchange,
          201,
          """
          {
            "success": true,
            "data": {
              "id": "hcb_1b_01",
              "bookingReference": "HC-2026-1B01",
              "patientId": "PAT-1B-HC",
              "userId": "usr_1b_hc",
              "serviceType": "STAFF_NURSE",
              "serviceTypeLabel": "Staff Nurse Visit",
              "shiftType": "MORNING",
              "shiftTypeLabel": "Morning Shift",
              "shiftDisplay": {"code": "MORNING", "labelEn": "Morning", "labelHi": "सुबह", "startTime": "08:00", "endTime": "14:00", "durationHours": 6},
              "serviceDate": "2026-11-01",
              "address": {"line": "Ward 4", "city": "Todabhim", "state": "Rajasthan", "pincode": "321611"},
              "status": "REQUESTED",
              "statusLabel": "Requested",
              "isCancellable": true,
              "allowedNextStatuses": ["CANCELLED"],
              "createdAt": "2026-11-27T00:00:00.000Z",
              "updatedAt": "2026-11-27T00:00:00.000Z"
            }
          }
          """.trimIndent()
        )
      } else {
        respondJson(
          exchange,
          200,
          """
          {
            "success": true,
            "data": {
              "items": [],
              "pagination": {"page": 1, "limit": 20, "total": 0, "totalPages": 1}
            }
          }
          """.trimIndent()
        )
      }
    }
    server.createContext("/api/v1/patient/privacy/consents/single") { exchange ->
      respondJson(
        exchange,
        200,
        """
        {
          "success": true,
          "data": {
            "purpose": "HOME_CARE_CLINICAL_DELIVERY",
            "titleEn": "Home-Care Nursing",
            "titleHi": "होम-केयर नर्सिंग",
            "descriptionEn": "Home care",
            "descriptionHi": "होम केयर",
            "isMandatoryForBaseAccount": false,
            "isGranted": true,
            "consentVersion": "1.0"
          }
        }
        """.trimIndent()
      )
    }
    server.start()
    mockServer = server

    val client = NityaAyuBackendClient(configuredBaseUrl = "http://127.0.0.1:${server.address.port}")
    client.setSessionAccessToken("jwt_phase1b_hc_token")

    composeRule.setContent {
      NityaAyuTheme {
        Column(modifier = Modifier.verticalScroll(rememberScrollState())) {
          HomeCareAndServerSyncSection(
            patientId = "server_u_usr_1b_hc",
            isGuest = false,
            isHindi = false,
            localProfile = PatientLocalProfileEntity(
              patientId = "server_u_usr_1b_hc",
              bloodGroup = "B+",
              allergies = "Dust",
              city = "Todabhim",
              pincode = "321611"
            ),
            backendClient = client,
            appSessionState = AppSessionState.SERVER_AUTHENTICATED
          )
        }
      }
    }

    composeRule.waitUntil(timeoutMillis = 5_000) {
      composeRule.onAllNodesWithTag("open_create_booking_dialog_btn").fetchSemanticsNodes().isNotEmpty()
    }

    composeRule.onNodeWithTag("open_create_booking_dialog_btn").performScrollTo().performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("booking_input_date").assertTextContains(
      LocalDate.now(ZoneId.of("Asia/Kolkata")).plusDays(1).toString()
    )
    composeRule.onNodeWithTag("booking_input_address").performTextInput("Ward 4, Todabhim")
    composeRule.onNodeWithTag("submit_booking_btn").performClick()
    composeRule.waitForIdle()

    // Must prompt for HOME_CARE_CLINICAL_DELIVERY consent first
    composeRule.onNodeWithTag("contextual_consent_dialog_HOME_CARE_CLINICAL_DELIVERY").assertIsDisplayed()
    assertEquals(0, homeCareCreateCalls.get())

    // Decline consent -> booking must NOT be sent
    composeRule.onNodeWithTag("contextual_consent_decline_btn").performClick()
    composeRule.waitForIdle()
    assertEquals(0, homeCareCreateCalls.get())
    composeRule.onNodeWithTag("home_care_action_error_banner").performScrollTo().assertIsDisplayed()

    // Submit again and Grant consent -> booking succeeds
    composeRule.onNodeWithTag("submit_booking_btn").performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("contextual_consent_grant_btn").performClick()

    composeRule.waitUntil(timeoutMillis = 5_000) {
      homeCareCreateCalls.get() == 1
    }
    assertEquals(1, homeCareCreateCalls.get())

    // Withdraw consent -> subsequent booking requires consent again
    composeRule.onNodeWithTag("home_care_withdraw_consent_btn").performScrollTo().performClick()
    composeRule.waitForIdle()
    assertFalse(
      NityaAyuConsentGovernanceManager.isPurposeConsentGranted(
        preferencesRepo = preferencesRepo,
        patientId = "server_u_usr_1b_hc",
        isGuest = false,
        purpose = "HOME_CARE_CLINICAL_DELIVERY",
        requireServerVerified = true
      )
    )
  }

  // ============================================================================================
  // 6. HEALTH PROFILE SYNC GATED ON CARE_RECORD_PROCESSING & LOCAL CONSENT NEVER AUTHORIZES SERVER SHARING
  // ============================================================================================
  @Test
  fun testHealthProfileSync_gatedOnCareRecordProcessingConsent_andOfflineLocalConsentNeverAuthorizesServerSharing() {
    val profilePatchCalls = AtomicInteger(0)
    val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
    server.executor = Executors.newCachedThreadPool()
    server.createContext("/api/v1/patient/profile") { exchange ->
      val overrideHeader = exchange.requestHeaders.getFirst("X-HTTP-Method-Override")
      if (exchange.requestMethod == "PATCH" || exchange.requestMethod == "PUT" || overrideHeader == "PATCH") {
        profilePatchCalls.incrementAndGet()
      }
      respondJson(
        exchange,
        200,
        """
        {
          "success": true,
          "data": {
            "patientId": "PAT-1B-SYNC",
            "userId": "usr_1b_sync",
            "fullName": "Sunita Devi",
            "mobile": "9876543219",
            "role": "PATIENT",
            "bloodGroup": "O_POS",
            "bloodGroupDisplay": "O+",
            "preferredLanguage": "en",
            "profileCompletionPercentage": 90,
            "address": {"line": "Main Road", "city": "Todabhim", "state": "Rajasthan", "pincode": "321611"},
            "allergies": [{"allergen": "Penicillin", "severity": "MILD"}],
            "emergencyContacts": [],
            "importantMedicalInfo": {"hasAllergies": true, "hasChronicConditions": false, "classification": "PATIENT_REPORTED"},
            "updatedAt": "2026-11-27T00:00:00.000Z"
          }
        }
        """.trimIndent()
      )
    }
    server.createContext("/api/v1/patient/home-care/bookings") { exchange ->
      respondJson(
        exchange,
        200,
        """{"success":true,"data":{"items":[],"pagination":{"page":1,"limit":20,"total":0,"totalPages":1}}}"""
      )
    }
    server.createContext("/api/v1/patient/privacy/consents/single") { exchange ->
      respondJson(
        exchange,
        200,
        """
        {
          "success": true,
          "data": {
            "purpose": "CARE_RECORD_PROCESSING",
            "titleEn": "Care Record Processing",
            "titleHi": "स्वास्थ्य रिकॉर्ड प्रसंस्करण",
            "descriptionEn": "Health profile sync",
            "descriptionHi": "स्वास्थ्य प्रोफ़ाइल सिंक",
            "isMandatoryForBaseAccount": false,
            "isGranted": true,
            "consentVersion": "1.0"
          }
        }
        """.trimIndent()
      )
    }
    server.start()
    mockServer = server

    // Record an OFFLINE / LOCAL-ONLY consent decision first (`isServerVerified = false`)
    runBlocking {
      NityaAyuConsentGovernanceManager.recordContextualConsentDecision(
        preferencesRepo = preferencesRepo,
        patientId = "server_u_usr_1b_sync",
        isGuest = false,
        purpose = "CARE_RECORD_PROCESSING",
        isGranted = true,
        consentVersion = "1.0",
        isServerVerified = false
      )
    }

    // Security invariant: local-only consent (`isServerVerified = false`) must NOT satisfy `requireServerVerified = true`
    assertTrue(
      NityaAyuConsentGovernanceManager.isPurposeConsentGranted(
        preferencesRepo = preferencesRepo,
        patientId = "server_u_usr_1b_sync",
        isGuest = false,
        purpose = "CARE_RECORD_PROCESSING",
        requireServerVerified = false
      )
    )
    assertFalse(
      "Offline/local-only consent must NEVER authorize server data sharing without server verification",
      NityaAyuConsentGovernanceManager.isPurposeConsentGranted(
        preferencesRepo = preferencesRepo,
        patientId = "server_u_usr_1b_sync",
        isGuest = false,
        purpose = "CARE_RECORD_PROCESSING",
        requireServerVerified = true
      )
    )

    val client = NityaAyuBackendClient(configuredBaseUrl = "http://127.0.0.1:${server.address.port}")
    client.setSessionAccessToken("jwt_phase1b_sync_token")

    composeRule.setContent {
      NityaAyuTheme {
        HomeCareAndServerSyncSection(
          patientId = "server_u_usr_1b_sync",
          isGuest = false,
          isHindi = false,
          localProfile = PatientLocalProfileEntity(
            patientId = "server_u_usr_1b_sync",
            bloodGroup = "O+",
            allergies = "Penicillin",
            city = "Todabhim",
            pincode = "321611"
          ),
          backendClient = client,
          appSessionState = AppSessionState.SERVER_AUTHENTICATED
        )
      }
    }

    composeRule.waitUntil(timeoutMillis = 5_000) {
      composeRule.onAllNodesWithTag("sync_profile_to_server_btn").fetchSemanticsNodes().isNotEmpty()
    }

    // Clicking Sync must still open the contextual consent dialog because prior consent was local-only
    composeRule.onNodeWithTag("sync_profile_to_server_btn").performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("contextual_consent_dialog_CARE_RECORD_PROCESSING").assertIsDisplayed()
    assertEquals(0, profilePatchCalls.get())

    // Decline consent -> server sync is blocked
    composeRule.onNodeWithTag("contextual_consent_decline_btn").performClick()
    composeRule.waitForIdle()
    assertEquals(0, profilePatchCalls.get())
    composeRule.onNodeWithTag("profile_sync_consent_declined_banner").assertIsDisplayed()

    // Click Sync again and Grant consent -> server sync proceeds
    composeRule.onNodeWithTag("sync_profile_to_server_btn").performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("contextual_consent_grant_btn").performClick()

    composeRule.waitUntil(timeoutMillis = 5_000) {
      profilePatchCalls.get() == 1
    }
    assertEquals(1, profilePatchCalls.get())
  }

  // ============================================================================================
  // 7. EMERGENCY_CONTACT_DISCLOSURE AUDITED WITHOUT EVER BLOCKING 108/112 EMERGENCY CALLING
  // ============================================================================================
  @Test
  fun testEmergencyContactDisclosureConsent_auditedWhileEmergency108CallingNeverBlocked() {
    val client = NityaAyuBackendClient(configuredBaseUrl = "")

    composeRule.setContent {
      NityaAyuTheme {
        PatientPortalScreen(
          patientId = "pat_emergency_1b",
          isGuest = false,
          isHindi = false,
          initialTab = NavigationTab.FAMILY,
          onLanguageToggle = {},
          onLogout = {},
          appSessionState = AppSessionState.LOCAL_DEBUG_DEMO,
          backendClient = client
        )
      }
    }
    composeRule.waitForIdle()

    // Verify EMERGENCY_CONTACT_DISCLOSURE consent card is displayed on Family tab
    composeRule.onNodeWithTag("emergency_contact_consent_card").assertIsDisplayed()

    // Grant EMERGENCY_CONTACT_DISCLOSURE consent
    composeRule.onNodeWithTag("emergency_consent_toggle_btn").performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("emergency_consent_audit_notice").assertIsDisplayed()
    assertTrue(
      NityaAyuConsentGovernanceManager.isPurposeConsentGranted(
        preferencesRepo = preferencesRepo,
        patientId = "pat_emergency_1b",
        isGuest = false,
        purpose = "EMERGENCY_CONTACT_DISCLOSURE",
        requireServerVerified = false
      )
    )

    // Withdraw EMERGENCY_CONTACT_DISCLOSURE consent
    composeRule.onNodeWithTag("emergency_consent_toggle_btn").performClick()
    composeRule.waitForIdle()
    assertFalse(
      NityaAyuConsentGovernanceManager.isPurposeConsentGranted(
        preferencesRepo = preferencesRepo,
        patientId = "pat_emergency_1b",
        isGuest = false,
        purpose = "EMERGENCY_CONTACT_DISCLOSURE",
        requireServerVerified = false
      )
    )

    val history = NityaAyuConsentGovernanceManager.getLocalConsentHistory("pat_emergency_1b", isGuest = false)
    assertEquals(2, history.count { it.purpose == "EMERGENCY_CONTACT_DISCLOSURE" })

    // Switch to SOS Emergency tab — 108 Ambulance card & dial button must remain 100% displayed and clickable
    composeRule.onNodeWithTag("tab_sos").performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("sos_108_card").assertIsDisplayed()
    composeRule.onNodeWithTag("dial_108_btn").assertIsDisplayed().performClick()
  }

  // ============================================================================================
  // 8. MEDICINE REMINDERS: NO AUTO PERMISSION PROMPT ON ENTRY & GRACEFUL DENIAL FALLBACK
  // ============================================================================================
  @Test
  fun testMedicineRemindersScreen_doesNotAutoPromptNotificationPermissionOnEntry_requestsContextuallyAndPersistsReminderOnDenial() {
    val permissionRequests = CopyOnWriteArrayList<String>()
    val db = NityaAyuDatabase.getInstance(context)

    composeRule.setContent {
      NityaAyuTheme {
        MedicineRemindersScreen(
          patientId = "pat_med_1b",
          isHindi = false,
          onBack = {},
          initialHasNotificationPermissionOverride = false,
          onNotificationPermissionRequested = { perm -> permissionRequests.add(perm) }
        )
      }
    }
    composeRule.waitForIdle()

    // 1. Opening MedicineRemindersScreen must NOT automatically launch POST_NOTIFICATIONS permission dialog
    assertEquals(
      "MedicineRemindersScreen must never auto-prompt POST_NOTIFICATIONS on screen entry",
      0,
      permissionRequests.size
    )
    composeRule.onNodeWithTag("med_notification_perm_banner").assertIsDisplayed()

    // 2. Saving a reminder when permission is denied requests permission contextually AND still saves in Room
    composeRule.onNodeWithTag("med_add_button").performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("add_med_name").performTextInput("Amlodipine 5mg")
    composeRule.onNodeWithTag("add_med_dosage").performTextInput("1 tablet morning")
    composeRule.onNodeWithTag("add_med_confirm").performClick()
    composeRule.waitForIdle()

    assertEquals(1, permissionRequests.size)
    composeRule.onNodeWithTag("med_permission_denied_graceful_notice").assertIsDisplayed()

    composeRule.waitUntil(timeoutMillis = 5_000) {
      runBlocking {
        db.medicineReminderDao().getRemindersForPatient("pat_med_1b").first().any {
          it.medicineName == "Amlodipine 5mg"
        }
      }
    }

    val savedReminders = runBlocking {
      db.medicineReminderDao().getRemindersForPatient("pat_med_1b").first()
    }
    assertTrue(
      "Reminder must be persisted in local Room database even when POST_NOTIFICATIONS is denied",
      savedReminders.any { it.medicineName == "Amlodipine 5mg" }
    )
  }

  // ============================================================================================
  // 9. CENTRALIZED PRIVACY & CONSENT CENTER + TRUTHFUL GUEST/OFFLINE/SERVER ACCOUNT DELETION
  // ============================================================================================
  @Test
  fun testCentralizedPrivacyAndConsentCenter_noDuplicateFullTabsOnHome_andTruthfulGuestOfflineAndServerAccountDeletion() {
    val client = NityaAyuBackendClient(configuredBaseUrl = "")
    var activeSessionState by mutableStateOf(AppSessionState.GUEST_PREVIEW)
    var isGuestFlag by mutableStateOf(true)

    composeRule.setContent {
      NityaAyuTheme {
        PatientPortalScreen(
          patientId = "pat_central_1b",
          isGuest = isGuestFlag,
          isHindi = false,
          onLanguageToggle = {},
          onLogout = {},
          appSessionState = activeSessionState,
          backendClient = client
        )
      }
    }
    composeRule.waitForIdle()

    // On Home tab, the duplicate 5-tab PatientPrivacyRightsSection is replaced by the compact summary card
    composeRule.onNodeWithTag("patient_home_lazy_column").performScrollToKey("section_privacy_rights")
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("home_privacy_center_summary_card").assertIsDisplayed()
    assertEquals(
      "Full 5-tab Privacy & Consent Center must not be duplicated on the Home dashboard",
      0,
      composeRule.onAllNodesWithTag("privacy_rights_section_card").fetchSemanticsNodes().size
    )

    // Clicking Open Full Privacy & Consent Center navigates to Records tab where the single centralized center lives
    composeRule.onNodeWithTag("open_central_privacy_center_btn").performScrollTo().performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("abha_records_lazy_column").performScrollToKey("section_central_privacy_rights")
    composeRule.waitForIdle()
    assertEquals(1, composeRule.onAllNodesWithTag("privacy_rights_section_card").fetchSemanticsNodes().size)

    // 1. In Guest Preview mode, switching to Account Control tab shows truthful Guest deletion notice
    composeRule.onNodeWithTag("privacy_subtab_account").performScrollTo().performClick()
    composeRule.waitForIdle()
    assertEquals(1, composeRule.onAllNodesWithTag("account_deletion_guest_notice").fetchSemanticsNodes().size)

    // 2. Switch to Local Offline / Sandbox mode -> shows truthful Offline deletion notice (never claims server deletion)
    composeRule.runOnIdle {
      isGuestFlag = false
      activeSessionState = AppSessionState.LOCAL_DEBUG_DEMO
    }
    composeRule.waitForIdle()
    assertEquals(1, composeRule.onAllNodesWithTag("account_deletion_offline_notice").fetchSemanticsNodes().size)
  }

  private fun respondJson(exchange: HttpExchange, statusCode: Int, jsonBody: String) {
    val bytes = jsonBody.toByteArray(Charsets.UTF_8)
    exchange.responseHeaders.add("Content-Type", "application/json; charset=utf-8")
    exchange.sendResponseHeaders(statusCode, bytes.size.toLong())
    exchange.responseBody.use { it.write(bytes) }
  }
}
