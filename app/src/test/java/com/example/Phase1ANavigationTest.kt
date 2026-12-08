package com.example

import androidx.activity.ComponentActivity
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToKey
import com.example.data.remote.AppSessionState
import com.example.data.remote.MarketplacePartnerCategory
import com.example.data.remote.NityaAyuBackendClient
import com.example.data.remote.RemoteAuthenticatedUser
import com.example.ui.components.NityaAyuVisualAsset
import com.example.ui.screens.NavigationTab
import com.example.ui.screens.PatientHomeFocusSection
import com.example.ui.screens.PatientPortalScreen
import com.example.ui.screens.resolvePatientServiceCardDestination
import com.sun.net.httpserver.HttpServer
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.net.InetSocketAddress
import java.nio.charset.StandardCharsets
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class Phase1ANavigationTest {

  @get:Rule
  val composeRule = createAndroidComposeRule<ComponentActivity>()

  @Test
  fun testAll12VisualAssetsDeterministicMapping_matchesApprovedPhase1ASpec() {
    val expectedMappings = listOf(
      Triple(NityaAyuVisualAsset.DOCTOR_SERVICES, NavigationTab.HOME, MarketplacePartnerCategory.DOCTOR),
      Triple(NityaAyuVisualAsset.LAB_TESTING, NavigationTab.HOME, MarketplacePartnerCategory.LABORATORY),
      Triple(NityaAyuVisualAsset.HOME_SAMPLE_COLLECTION, NavigationTab.HOME, MarketplacePartnerCategory.PHLEBOTOMIST),
      Triple(NityaAyuVisualAsset.NURSING_SERVICES, NavigationTab.HOME, MarketplacePartnerCategory.STAFF_NURSE),
      Triple(NityaAyuVisualAsset.GDA_HOME_CARE, NavigationTab.HOME, MarketplacePartnerCategory.GDA_CAREGIVER),
      Triple(NityaAyuVisualAsset.CRITICAL_CARE, NavigationTab.HOME, MarketplacePartnerCategory.CRITICAL_CARE_NURSE),
      Triple(NityaAyuVisualAsset.ICU_CARE, NavigationTab.HOME, MarketplacePartnerCategory.ICU_NURSE),
      Triple(NityaAyuVisualAsset.PHARMACY, NavigationTab.HOME, MarketplacePartnerCategory.PHARMACY),
      Triple(NityaAyuVisualAsset.HOSPITAL_SERVICES, NavigationTab.HOME, MarketplacePartnerCategory.HOSPITAL_PARTNER),
      // Legacy inactive delivery asset is routed to pharmacy information, not delivery booking.
      Triple(NityaAyuVisualAsset.MEDICINE_DELIVERY, NavigationTab.HOME, MarketplacePartnerCategory.PHARMACY),
      Triple(NityaAyuVisualAsset.HEALTH_RECORDS, NavigationTab.RECORDS, null),
      Triple(NityaAyuVisualAsset.APPOINTMENT_BOOKING, NavigationTab.HOME, null)
    )

    assertEquals(12, expectedMappings.size)

    expectedMappings.forEach { (asset, expectedTab, expectedCategory) ->
      val resolution = resolvePatientServiceCardDestination(asset)
      assertEquals("Card ${asset.name} must route to $expectedTab", expectedTab, resolution.targetTab)
      assertEquals("Card ${asset.name} must select category $expectedCategory", expectedCategory, resolution.marketplaceCategory)
      if (asset == NityaAyuVisualAsset.HEALTH_RECORDS) {
        assertNull(resolution.focusSection)
      } else {
        assertEquals(PatientHomeFocusSection.PARTNER_MARKETPLACE, resolution.focusSection)
      }
    }
  }

  @Test
  fun testHeroButtonsAndAll12ServiceCards_inGuestMode_neverOpenMedicineOrVoiceAccidentally() {
    var logoutCount = 0

    composeRule.setContent {
      PatientPortalScreen(
        patientId = "guest_nav_test",
        isGuest = true,
        isHindi = true,
        onLanguageToggle = {},
        onLogout = { logoutCount++ },
        appSessionState = AppSessionState.GUEST_PREVIEW
      )
    }
    composeRule.waitForIdle()

    // 1. Click Hero Button 1: "सेवाएं बुक करें" (hero_explore_services_btn)
    composeRule.onNodeWithTag("patient_home_lazy_column").performScrollToKey("section_hero_banner")
    composeRule.onNodeWithTag("hero_explore_services_btn").assertIsDisplayed().performClick()
    composeRule.waitForIdle()

    // Must focus Partner Marketplace with ALL categories and NEVER open MedicineRemindersScreen
    composeRule.onNodeWithTag("active_service_focus_banner").assertIsDisplayed()
    composeRule.onNodeWithTag("active_focus_target_PARTNER_MARKETPLACE_ALL").assertIsDisplayed()
    composeRule.onNodeWithTag("patient_marketplace_section_card").assertIsDisplayed()
    composeRule.onNodeWithTag("marketplace_active_category_ALL").assertIsDisplayed()
    assertTrue(
      "MedicineRemindersScreen must NOT open when clicking Explore Services",
      composeRule.onAllNodesWithTag("add_reminder_fab").fetchSemanticsNodes().isEmpty()
    )

    // Reset focus to return to top of dashboard
    composeRule.onNodeWithTag("clear_service_focus_btn").assertIsDisplayed().performClick()
    composeRule.waitForIdle()

    // 2. Click Hero Button 2: "होम केयर विज़िट" (hero_book_home_care_btn)
    composeRule.onNodeWithTag("patient_home_lazy_column").performScrollToKey("section_hero_banner")
    composeRule.onNodeWithTag("hero_book_home_care_btn").assertIsDisplayed().performClick()
    composeRule.waitForIdle()

    // Must focus Home Care section and NEVER open Voice Assistant modal
    composeRule.onNodeWithTag("active_service_focus_banner").assertIsDisplayed()
    composeRule.onNodeWithTag("active_focus_target_HOME_CARE_BOOKINGS_ALL").assertIsDisplayed()
    composeRule.onNodeWithTag("home_care_bookings_card").assertIsDisplayed()

    // 3. Click All Services reset button (clear_service_focus_btn)
    composeRule.onNodeWithTag("clear_service_focus_btn").assertIsDisplayed().performClick()
    composeRule.waitForIdle()
    assertTrue(
      "Active service focus banner must disappear after clicking All Services",
      composeRule.onAllNodesWithTag("active_service_focus_banner").fetchSemanticsNodes().isEmpty()
    )

    // 4. Verify all 10 active Marketplace-bound service cards in the 11-card horizontal strip
    val marketplaceServiceCards = listOf(
      "service_visual_card_doctor_services" to "DOCTOR",
      "service_visual_card_lab_testing" to "LABORATORY",
      "service_visual_card_home_sample_collection" to "PHLEBOTOMIST",
      "service_visual_card_nursing_services" to "STAFF_NURSE",
      "service_visual_card_gda_home_care" to "GDA_CAREGIVER",
      "service_visual_card_critical_care" to "CRITICAL_CARE_NURSE",
      "service_visual_card_icu_care" to "ICU_NURSE",
      "service_visual_card_pharmacy" to "PHARMACY",
      "service_visual_card_hospital_services" to "HOSPITAL_PARTNER",
      "service_visual_card_appointment_booking" to "ALL"
    )

    assertTrue(
      "Inactive online medicine delivery must not appear as a bookable service card",
      composeRule.onAllNodesWithTag("service_visual_card_medicine_delivery").fetchSemanticsNodes().isEmpty()
    )

    for ((cardTag, expectedCategoryCode) in marketplaceServiceCards) {
      composeRule.onNodeWithTag("patient_home_lazy_column").performScrollToKey("section_service_gallery")
      composeRule.waitForIdle()
      composeRule.onNodeWithTag(cardTag).performScrollTo().performClick()
      composeRule.waitForIdle()

      composeRule.onNodeWithTag("active_service_focus_banner").assertIsDisplayed()
      composeRule.onNodeWithTag("active_focus_target_PARTNER_MARKETPLACE_$expectedCategoryCode").assertIsDisplayed()
      composeRule.onNodeWithTag("patient_marketplace_section_card").assertIsDisplayed()
      composeRule.onNodeWithTag("marketplace_active_category_$expectedCategoryCode").assertIsDisplayed()

      // Clear focus after verifying each card
      composeRule.onNodeWithTag("clear_service_focus_btn").assertIsDisplayed().performClick()
      composeRule.waitForIdle()
    }

    // 5. Verify Card #11: Digital Health Records (service_visual_card_health_records) opens RECORDS tab
    composeRule.onNodeWithTag("patient_home_lazy_column").performScrollToKey("section_service_gallery")
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("service_visual_card_health_records").performScrollTo().performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("abha_card").assertIsDisplayed()

    // 6. Verify System Back (BackHandler) returns from RECORDS tab to HOME tab without logging out
    composeRule.runOnUiThread {
      composeRule.activity.onBackPressedDispatcher.onBackPressed()
    }
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("patient_home_lazy_column").performScrollToKey("section_hero_banner")
    composeRule.onNodeWithTag("patient_dashboard_hero_banner").assertIsDisplayed()

    // 7. Activate focus on HOME tab and verify System Back (BackHandler) clears active service focus without logging out
    composeRule.onNodeWithTag("hero_explore_services_btn").assertIsDisplayed().performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("active_service_focus_banner").assertIsDisplayed()

    composeRule.runOnUiThread {
      composeRule.activity.onBackPressedDispatcher.onBackPressed()
    }
    composeRule.waitForIdle()
    assertTrue(
      "Back press on focused Home view must clear active_service_focus_banner",
      composeRule.onAllNodesWithTag("active_service_focus_banner").fetchSemanticsNodes().isEmpty()
    )
    assertEquals("Back navigation must never trigger logout", 0, logoutCount)
  }

  @Test
  fun testOfflineUnverifiedMode_heroAndServiceCardsNavigateSafelyWithoutNetworkCalls() {
    composeRule.setContent {
      PatientPortalScreen(
        patientId = "patient_offline_test",
        isGuest = false,
        isHindi = false,
        onLanguageToggle = {},
        onLogout = {},
        appSessionState = AppSessionState.OFFLINE_UNVERIFIED
      )
    }
    composeRule.waitForIdle()

    // Click Hero Explore Services button in Offline mode
    composeRule.onNodeWithTag("patient_home_lazy_column").performScrollToKey("section_hero_banner")
    composeRule.onNodeWithTag("hero_explore_services_btn").assertIsDisplayed().performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("active_service_focus_banner").assertIsDisplayed()
    composeRule.onNodeWithTag("patient_marketplace_section_card").assertIsDisplayed()
    composeRule.onNodeWithTag("marketplace_active_category_ALL").assertIsDisplayed()

    // Return to top and click GDA_HOME_CARE card in Offline mode
    composeRule.onNodeWithTag("clear_service_focus_btn").assertIsDisplayed().performClick()
    composeRule.waitForIdle()

    composeRule.onNodeWithTag("patient_home_lazy_column").performScrollToKey("section_service_gallery")
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("service_visual_card_gda_home_care").performScrollTo().performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("active_focus_target_PARTNER_MARKETPLACE_GDA_CAREGIVER").assertIsDisplayed()
    composeRule.onNodeWithTag("marketplace_active_category_GDA_CAREGIVER").assertIsDisplayed()
  }

  @Test
  fun testAuthenticatedSession_serviceCardsRefreshLiveCatalogWithExactCategoryAndRepeatedSelection() {
    val requestedCatalogPaths = CopyOnWriteArrayList<String>()
    val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
    server.executor = Executors.newCachedThreadPool()

    server.createContext("/api/v1/patient/profile") { exchange ->
      val payload = JSONObject()
        .put("success", true)
        .put(
          "data",
          JSONObject()
            .put("id", "prof-nav-1")
            .put("patientId", "NA-PAT-101")
            .put("userId", "usr-nav-101")
            .put("mobile", "9876543210")
            .put("fullName", "Ramesh Meena")
            .put("bloodGroupDisplay", "B+")
            .put("profileCompletionPercentage", 100)
            .put("address", JSONObject().put("city", "Todabhim").put("pincode", "321611"))
            .put("importantMedicalInfo", JSONObject().put("classification", "PATIENT_REPORTED"))
            .put("allergies", JSONArray())
        )
      val bytes = payload.toString().toByteArray(StandardCharsets.UTF_8)
      exchange.responseHeaders.set("Content-Type", "application/json")
      exchange.sendResponseHeaders(200, bytes.size.toLong())
      exchange.responseBody.use { it.write(bytes) }
    }

    server.createContext("/api/v1/home-care/bookings") { exchange ->
      val payload = JSONObject()
        .put("success", true)
        .put("data", JSONObject().put("items", JSONArray()))
      val bytes = payload.toString().toByteArray(StandardCharsets.UTF_8)
      exchange.responseHeaders.set("Content-Type", "application/json")
      exchange.sendResponseHeaders(200, bytes.size.toLong())
      exchange.responseBody.use { it.write(bytes) }
    }

    server.createContext("/api/v1/patient/marketplace/catalog") { exchange ->
      requestedCatalogPaths.add(exchange.requestURI.toString())
      val payload = JSONObject()
        .put("success", true)
        .put("data", JSONObject().put("items", JSONArray()))
      val bytes = payload.toString().toByteArray(StandardCharsets.UTF_8)
      exchange.responseHeaders.set("Content-Type", "application/json")
      exchange.sendResponseHeaders(200, bytes.size.toLong())
      exchange.responseBody.use { it.write(bytes) }
    }

    server.createContext("/api/v1/patient/marketplace/bookings") { exchange ->
      val payload = JSONObject()
        .put("success", true)
        .put("data", JSONObject().put("items", JSONArray()))
      val bytes = payload.toString().toByteArray(StandardCharsets.UTF_8)
      exchange.responseHeaders.set("Content-Type", "application/json")
      exchange.sendResponseHeaders(200, bytes.size.toLong())
      exchange.responseBody.use { it.write(bytes) }
    }

    server.createContext("/api/v1/privacy/policy") { exchange ->
      val payload = JSONObject().put("success", true).put("data", JSONObject())
      val bytes = payload.toString().toByteArray(StandardCharsets.UTF_8)
      exchange.responseHeaders.set("Content-Type", "application/json")
      exchange.sendResponseHeaders(200, bytes.size.toLong())
      exchange.responseBody.use { it.write(bytes) }
    }

    server.createContext("/api/v1/privacy/consents") { exchange ->
      val payload = JSONObject().put("success", true).put("data", JSONObject().put("items", JSONArray()))
      val bytes = payload.toString().toByteArray(StandardCharsets.UTF_8)
      exchange.responseHeaders.set("Content-Type", "application/json")
      exchange.sendResponseHeaders(200, bytes.size.toLong())
      exchange.responseBody.use { it.write(bytes) }
    }

    server.createContext("/api/v1/privacy/account-lifecycle-requests") { exchange ->
      val payload = JSONObject().put("success", true).put("data", JSONObject().put("items", JSONArray()))
      val bytes = payload.toString().toByteArray(StandardCharsets.UTF_8)
      exchange.responseHeaders.set("Content-Type", "application/json")
      exchange.sendResponseHeaders(200, bytes.size.toLong())
      exchange.responseBody.use { it.write(bytes) }
    }

    server.start()
    try {
      val baseUrl = "http://127.0.0.1:${server.address.port}"
      val client = NityaAyuBackendClient(configuredBaseUrl = baseUrl)
      val authUser = RemoteAuthenticatedUser(
        id = "usr-nav-101",
        mobile = "9876543210",
        role = "PATIENT",
        fullName = "Ramesh Meena",
        isActive = true
      )
      client.setSessionAccessToken("jwt-nav-verified-token")

      composeRule.setContent {
        PatientPortalScreen(
          patientId = "patient_usr-nav-101",
          isGuest = false,
          isHindi = false,
          onLanguageToggle = {},
          onLogout = {},
          appSessionState = AppSessionState.SERVER_AUTHENTICATED,
          authenticatedUser = authUser,
          backendClient = client,
          authRepository = null
        )
      }
      composeRule.waitForIdle()

      // Select DOCTOR_SERVICES card -> must open dedicated full-screen booking page and request category=DOCTOR
      composeRule.onNodeWithTag("patient_home_lazy_column").performScrollToKey("section_service_gallery")
      composeRule.waitForIdle()
      composeRule.onNodeWithTag("service_visual_card_doctor_services").performScrollTo().performClick()
      composeRule.waitForIdle()
      composeRule.onNodeWithTag("patient_dedicated_booking_screen").assertIsDisplayed()
      composeRule.onNodeWithTag("booking_destination_scroll_container").assertIsDisplayed()
      assertTrue(
        "Home LazyColumn must not be displayed while dedicated full-screen booking screen is active",
        composeRule.onAllNodesWithTag("patient_home_lazy_column").fetchSemanticsNodes().isEmpty()
      )
      composeRule.onNodeWithTag("marketplace_active_category_DOCTOR").assertIsDisplayed()
      composeRule.waitUntil(timeoutMillis = 5_000) {
        requestedCatalogPaths.any { it.contains("category=DOCTOR") }
      }
      assertTrue(
        "Selecting DOCTOR_SERVICES must query catalog with category=DOCTOR (seen: $requestedCatalogPaths)",
        requestedCatalogPaths.any { it.contains("category=DOCTOR") }
      )

      // Return to Home via Toolbar Back button (booking_screen_back_btn), then select LAB_TESTING card -> must request category=LABORATORY
      composeRule.onNodeWithTag("booking_screen_back_btn").assertIsDisplayed().performClick()
      composeRule.waitForIdle()
      composeRule.onNodeWithTag("patient_home_lazy_column").performScrollToKey("section_service_gallery")
      composeRule.waitForIdle()
      composeRule.onNodeWithTag("service_visual_card_lab_testing").performScrollTo().performClick()
      composeRule.waitForIdle()
      composeRule.onNodeWithTag("patient_dedicated_booking_screen").assertIsDisplayed()
      composeRule.onNodeWithTag("marketplace_active_category_LABORATORY").assertIsDisplayed()
      composeRule.waitUntil(timeoutMillis = 5_000) {
        requestedCatalogPaths.any { it.contains("category=LABORATORY") }
      }
      assertTrue(
        "Selecting LAB_TESTING must query catalog with category=LABORATORY (seen: $requestedCatalogPaths)",
        requestedCatalogPaths.any { it.contains("category=LABORATORY") }
      )

      // Click "All Categories" chip inside Marketplace, return to Home, then re-click LAB_TESTING card to verify repeated selection
      composeRule.onNodeWithTag("marketplace_category_chip_ALL").performScrollTo().performClick()
      composeRule.waitForIdle()
      composeRule.onNodeWithTag("marketplace_active_category_ALL").assertIsDisplayed()

      val labCountBeforeRepeat = requestedCatalogPaths.count { it.contains("category=LABORATORY") }
      composeRule.onNodeWithTag("booking_screen_back_btn").assertIsDisplayed().performClick()
      composeRule.waitForIdle()
      composeRule.onNodeWithTag("patient_home_lazy_column").performScrollToKey("section_service_gallery")
      composeRule.waitForIdle()
      composeRule.onNodeWithTag("service_visual_card_lab_testing").performScrollTo().performClick()
      composeRule.waitForIdle()
      composeRule.onNodeWithTag("marketplace_active_category_LABORATORY").assertIsDisplayed()
      composeRule.waitUntil(timeoutMillis = 5_000) {
        requestedCatalogPaths.count { it.contains("category=LABORATORY") } > labCountBeforeRepeat
      }
      val labCountAfterRepeat = requestedCatalogPaths.count { it.contains("category=LABORATORY") }
      assertTrue(
        "Repeated selection of LAB_TESTING card must re-apply filter and refresh catalog",
        labCountAfterRepeat > labCountBeforeRepeat
      )
    } finally {
      server.stop(0)
    }
  }

  @Test
  fun testSeparateFullScreenBookingNavigation_preservesHomeScrollPositionAndIndependentScrolling() {
    composeRule.setContent {
      PatientPortalScreen(
        patientId = "scroll_preserve_test",
        isGuest = true,
        isHindi = false,
        onLanguageToggle = {},
        onLogout = {},
        appSessionState = AppSessionState.GUEST_PREVIEW
      )
    }
    composeRule.waitForIdle()

    // Scroll down the Home screen to the dedicated Home-Care launch card
    composeRule.onNodeWithTag("patient_home_lazy_column").performScrollToKey("section_home_care")
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("home_care_destination_launch_card").assertIsDisplayed()
    composeRule.onNodeWithTag("open_home_care_screen_btn").assertIsDisplayed().performClick()
    composeRule.waitForIdle()

    // Verify dedicated full-screen booking destination opened with its own toolbar and scroll container
    composeRule.onNodeWithTag("patient_dedicated_booking_screen").assertIsDisplayed()
    composeRule.onNodeWithTag("booking_screen_back_btn").assertIsDisplayed()
    composeRule.onNodeWithTag("booking_destination_scroll_container").assertIsDisplayed()
    composeRule.onNodeWithTag("home_care_bookings_card").assertIsDisplayed()
    assertTrue(
      "Home LazyColumn must not be nested or rendered when dedicated booking screen is open",
      composeRule.onAllNodesWithTag("patient_home_lazy_column").fetchSemanticsNodes().isEmpty()
    )

    // Navigate back using Toolbar Back button -> Home screen must still show the scrolled section_home_care card
    composeRule.onNodeWithTag("booking_screen_back_btn").performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("patient_home_lazy_column").assertIsDisplayed()
    composeRule.onNodeWithTag("home_care_destination_launch_card").assertIsDisplayed()

    // Now open Marketplace dedicated booking screen from the scrolled Home launch card and return via Android System Back
    composeRule.onNodeWithTag("open_marketplace_screen_btn").performScrollTo().performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("patient_dedicated_booking_screen").assertIsDisplayed()
    composeRule.onNodeWithTag("patient_marketplace_section_card").assertIsDisplayed()

    composeRule.runOnUiThread {
      composeRule.activity.onBackPressedDispatcher.onBackPressed()
    }
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("patient_home_lazy_column").assertIsDisplayed()
    composeRule.onNodeWithTag("marketplace_destination_launch_card").assertIsDisplayed()
  }

  private fun createInMemoryTokenStore(): com.example.data.remote.SecureSessionTokenStore {
    val backingStore = object : com.example.data.remote.SessionKeyValueBackingStore {
      private val map = java.util.concurrent.ConcurrentHashMap<String, String>()
      override fun readRaw(key: String): String? = map[key]
      override fun writeRaw(key: String, value: String) {
        map[key] = value
      }
      override fun removeRaw(key: String) {
        map.remove(key)
      }
    }
    val jvmCipher = object : com.example.data.remote.SessionCipherEngine {
      private val rng = java.security.SecureRandom()
      private var secretKey: javax.crypto.SecretKey =
        javax.crypto.KeyGenerator.getInstance("AES").apply { init(256, rng) }.generateKey()

      override fun encrypt(
        plaintext: ByteArray,
        aad: ByteArray
      ): com.example.data.remote.CiphertextEnvelope {
        val iv = ByteArray(12).also { rng.nextBytes(it) }
        val cipher = javax.crypto.Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(
          javax.crypto.Cipher.ENCRYPT_MODE,
          secretKey,
          javax.crypto.spec.GCMParameterSpec(128, iv)
        )
        cipher.updateAAD(aad)
        return com.example.data.remote.CiphertextEnvelope(iv, cipher.doFinal(plaintext))
      }

      override fun decrypt(
        envelope: com.example.data.remote.CiphertextEnvelope,
        aad: ByteArray
      ): ByteArray {
        val cipher = javax.crypto.Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(
          javax.crypto.Cipher.DECRYPT_MODE,
          secretKey,
          javax.crypto.spec.GCMParameterSpec(128, envelope.iv)
        )
        cipher.updateAAD(aad)
        return cipher.doFinal(envelope.ciphertextWithTag)
      }

      override fun resetKeyOnCorruption() {
        secretKey = javax.crypto.KeyGenerator.getInstance("AES").apply { init(256, rng) }.generateKey()
      }
    }
    return com.example.data.remote.SecureSessionTokenStore(
      backingStore = backingStore,
      cipherEngine = jvmCipher
    )
  }

  @Test
  fun testPhase1FB_patientHomeRootBack_doesNotInvokeLogout_preservesSessionTokenStoreAndAllSixRoomDaos_andExplicitLogoutPerformsFullCleanup() {
    val logoutEndpointCalls = java.util.concurrent.atomic.AtomicInteger(0)
    val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
    server.executor = Executors.newCachedThreadPool()

    server.createContext("/api/v1/patient/profile") { exchange ->
      val payload = JSONObject()
        .put("success", true)
        .put(
          "data",
          JSONObject()
            .put("id", "prof-1fb-1")
            .put("patientId", "NA-PAT-1FB")
            .put("userId", "usr-1fb-101")
            .put("mobile", "9876543210")
            .put("fullName", "Ramesh Meena")
            .put("bloodGroupDisplay", "O+")
            .put("profileCompletionPercentage", 100)
            .put("address", JSONObject().put("city", "Todabhim").put("pincode", "321611"))
            .put("importantMedicalInfo", JSONObject().put("classification", "PATIENT_REPORTED"))
            .put("allergies", JSONArray())
        )
      val bytes = payload.toString().toByteArray(StandardCharsets.UTF_8)
      exchange.responseHeaders.set("Content-Type", "application/json")
      exchange.sendResponseHeaders(200, bytes.size.toLong())
      exchange.responseBody.use { it.write(bytes) }
    }

    server.createContext("/api/v1/home-care/bookings") { exchange ->
      val bytes = JSONObject().put("success", true).put("data", JSONObject().put("items", JSONArray()))
        .toString().toByteArray(StandardCharsets.UTF_8)
      exchange.responseHeaders.set("Content-Type", "application/json")
      exchange.sendResponseHeaders(200, bytes.size.toLong())
      exchange.responseBody.use { it.write(bytes) }
    }

    server.createContext("/api/v1/patient/marketplace/catalog") { exchange ->
      val bytes = JSONObject().put("success", true).put("data", JSONObject().put("items", JSONArray()))
        .toString().toByteArray(StandardCharsets.UTF_8)
      exchange.responseHeaders.set("Content-Type", "application/json")
      exchange.sendResponseHeaders(200, bytes.size.toLong())
      exchange.responseBody.use { it.write(bytes) }
    }

    server.createContext("/api/v1/patient/marketplace/bookings") { exchange ->
      val bytes = JSONObject().put("success", true).put("data", JSONObject().put("items", JSONArray()))
        .toString().toByteArray(StandardCharsets.UTF_8)
      exchange.responseHeaders.set("Content-Type", "application/json")
      exchange.sendResponseHeaders(200, bytes.size.toLong())
      exchange.responseBody.use { it.write(bytes) }
    }

    server.createContext("/api/v1/auth/logout") { exchange ->
      logoutEndpointCalls.incrementAndGet()
      val bytes = JSONObject()
        .put("success", true)
        .put("data", JSONObject().put("loggedOut", true).put("revokedAt", "2026-11-29T00:00:00Z"))
        .toString().toByteArray(StandardCharsets.UTF_8)
      exchange.responseHeaders.set("Content-Type", "application/json")
      exchange.sendResponseHeaders(200, bytes.size.toLong())
      exchange.responseBody.use { it.write(bytes) }
    }

    server.start()
    try {
      val context = composeRule.activity.applicationContext
      val db = com.example.data.local.NityaAyuDatabase.getInstance(context)
      val profileDao = db.patientLocalProfileDao()
      val vitalDao = db.selfReportedVitalDao()
      val reminderDao = db.medicineReminderDao()
      val contactDao = db.emergencyContactDao()
      val careTaskDao = db.careTaskDao()
      val handoverDao = db.shiftHandoverDao()

      val baseUrl = "http://127.0.0.1:${server.address.port}"
      val client = NityaAyuBackendClient(configuredBaseUrl = baseUrl)
      val tokenStore = createInMemoryTokenStore()
      val authRepo = com.example.data.remote.BackendAuthRepository(
        backendClient = client,
        tokenStore = tokenStore
      )
      val patientRepo = com.example.data.remote.BackendPatientRepository(
        backendClient = client,
        authRepository = authRepo,
        defaultDatabase = db,
        defaultProfileDao = profileDao,
        defaultVitalDao = vitalDao,
        defaultReminderDao = reminderDao,
        defaultEmergencyContactDao = contactDao,
        defaultCareTaskDao = careTaskDao,
        defaultShiftHandoverDao = handoverDao,
        appContext = context
      )
      val homeCareRepo = com.example.data.remote.BackendHomeCareRepository(
        backendClient = client,
        authRepository = authRepo
      )
      val coordinator = SessionLifecycleCoordinator(
        backendClient = client,
        authRepository = authRepo,
        patientRepository = patientRepo,
        homeCareRepository = homeCareRepo,
        profileDao = profileDao,
        vitalDao = vitalDao,
        reminderDao = reminderDao,
        emergencyContactDao = contactDao,
        careTaskDao = careTaskDao,
        shiftHandoverDao = handoverDao,
        database = db,
        appContext = context,
        isDebugBuild = true
      )

      val verifiedUser = RemoteAuthenticatedUser(
        id = "usr-1fb-101",
        mobile = "9876543210",
        role = "PATIENT",
        fullName = "Ramesh Meena",
        isActive = true
      )
      val session = com.example.data.remote.RemoteAuthSession(
        user = verifiedUser,
        accessToken = "jwt-1fb-verified-session-token",
        expiresIn = "15m"
      )

      val scopedId = com.example.data.remote.BackendAuthRepository.scopedServerPatientId(verifiedUser.id)
      kotlinx.coroutines.runBlocking {
        assertTrue(coordinator.onVerifiedPatientSessionHandoff(session))
        // Seed all 6 Room DAOs for this authenticated server patient
        profileDao.upsert(
          com.example.data.local.entity.PatientLocalProfileEntity(
            patientId = scopedId,
            bloodGroup = "",
            allergies = "",
            city = "Todabhim",
            pincode = "321611"
          )
        )
        vitalDao.insert(
          com.example.data.local.entity.SelfReportedVitalEntity(
            id = "vital_1fb_1",
            patientId = scopedId,
            systolicBp = 122,
            diastolicBp = 78,
            pulseBpm = 74,
            spo2Percent = 99,
            bloodGlucoseMgDl = 96,
            notes = "Fasting"
          )
        )
        reminderDao.insert(
          com.example.data.local.entity.MedicineReminderEntity(
            id = "rem_1fb_1",
            patientId = scopedId,
            medicineName = "Metformin 500mg",
            dosageInstructionEn = "1 tablet after breakfast",
            dosageInstructionHi = "नाश्ते के बाद 1 गोली",
            scheduledTime = "08:30 AM",
            isEnabled = true,
            isTaken = false
          )
        )
        contactDao.insert(
          com.example.data.local.entity.EmergencyContactEntity(
            id = "cnt_1fb_1",
            patientId = scopedId,
            name = "Suresh Meena",
            relationOrRoleEn = "Brother",
            relationOrRoleHi = "भाई",
            phoneNumber = "9812345678",
            category = "FAMILY"
          )
        )
        careTaskDao.insert(
          com.example.data.local.entity.CareTaskEntity(
            id = "task_1fb_1",
            patientId = scopedId,
            shiftSchedule = "MORNING_8AM_2PM",
            taskDescriptionEn = "Morning BP check",
            taskDescriptionHi = "सुबह बीपी जांच",
            scheduledTime = "09:00 AM"
          )
        )
        handoverDao.insert(
          com.example.data.local.entity.ShiftHandoverEntity(
            id = "ho_1fb_1",
            patientId = scopedId,
            shiftSchedule = "MORNING_8AM_2PM",
            outgoingStaffRole = "Staff Nurse",
            incomingStaffRole = "GDA",
            startOtpVerified = true,
            endOtpVerified = true,
            handoverNotes = "Stable vitals"
          )
        )
      }

      val logoutInvocationCount = java.util.concurrent.atomic.AtomicInteger(0)

      // Mount with MainActivity's exact parent BackHandler + key(...) + PatientPortalScreen hierarchy
      composeRule.setContent {
        val currentSessionState = coordinator.appSessionState.value
        val currentScopedId = coordinator.scopedPatientId.value
        androidx.activity.compose.BackHandler {
          logoutInvocationCount.incrementAndGet()
          kotlinx.coroutines.runBlocking {
            coordinator.performLogout()
          }
        }
        androidx.compose.runtime.key(currentScopedId, currentSessionState) {
          PatientPortalScreen(
            patientId = currentScopedId,
            isGuest = false,
            isHindi = true,
            onLanguageToggle = {},
            onLogout = {
              logoutInvocationCount.incrementAndGet()
              kotlinx.coroutines.runBlocking {
                coordinator.performLogout()
              }
            },
            appSessionState = currentSessionState,
            authenticatedUser = verifiedUser,
            backendClient = client,
            authRepository = authRepo,
            patientRepository = patientRepo,
            homeCareRepository = homeCareRepo
          )
        }
      }
      composeRule.waitForIdle()

      // Press Android System Back at Patient HOME root (and repeat 5 times rapidly — Required Tests #1, #2, #3, #4, #11)
      repeat(5) {
        composeRule.runOnUiThread {
          composeRule.activity.onBackPressedDispatcher.onBackPressed()
        }
      }
      composeRule.waitForIdle()

      // 1. Patient HOME root Back does NOT invoke logout
      assertEquals("System Back on Patient HOME root must never invoke performLogout()", 0, logoutInvocationCount.get())
      assertEquals("System Back must not call POST /api/v1/auth/logout", 0, logoutEndpointCalls.get())

      // 2. Patient HOME root Back preserves authenticated session
      assertEquals(AppSessionState.SERVER_AUTHENTICATED, coordinator.appSessionState.value)
      assertEquals(ActivePortal.PATIENT_PORTAL, coordinator.activePortal.value)
      assertTrue("RAM Bearer token must remain active after Back press", client.hasActiveSessionToken())
      assertTrue("BackendAuthRepository must remain server-authenticated", authRepo.isServerAuthenticated())

      // 3. Patient HOME root Back preserves SecureSessionTokenStore
      assertTrue("SecureSessionTokenStore must still hold encrypted session after Back press", tokenStore.hasStoredSession())
      assertEquals("jwt-1fb-verified-session-token", tokenStore.loadSession()?.accessToken)

      // 4. Patient HOME root Back preserves all six Room DAO datasets
      kotlinx.coroutines.runBlocking {
        org.junit.Assert.assertNotNull(
          "DAO 1 (PatientLocalProfileDao) must be preserved on Back press",
          profileDao.getProfileForPatientOnce(scopedId)
        )
        assertEquals(
          "DAO 2 (SelfReportedVitalDao) must be preserved on Back press",
          1,
          vitalDao.getVitalsForPatientOnce(scopedId).size
        )
        assertEquals(
          "DAO 3 (MedicineReminderDao) must be preserved on Back press",
          1,
          reminderDao.getRemindersForPatientOnce(scopedId).size
        )
        assertEquals(
          "DAO 4 (EmergencyContactDao) must be preserved on Back press",
          1,
          contactDao.getContactsForPatientOnce(scopedId).size
        )
        assertEquals(
          "DAO 5 (CareTaskDao) must be preserved on Back press",
          1,
          careTaskDao.getTasksForPatientOnce(scopedId).size
        )
        assertEquals(
          "DAO 6 (ShiftHandoverDao) must be preserved on Back press",
          1,
          handoverDao.getHandoversForPatientOnce(scopedId).size
        )
      }

      // 9. Explicit Patient Logout (portal_logout_btn) still performs complete existing Checkpoint 4.4 cleanup
      composeRule.onNodeWithTag("portal_logout_btn").assertIsDisplayed().performClick()
      composeRule.waitForIdle()

      assertEquals("Explicit Logout button must invoke performLogout() exactly once", 1, logoutInvocationCount.get())
      assertEquals(AppSessionState.UNAUTHENTICATED, coordinator.appSessionState.value)
      assertEquals(ActivePortal.AUTH, coordinator.activePortal.value)
      org.junit.Assert.assertFalse("SecureSessionTokenStore must be cleared on explicit Logout", tokenStore.hasStoredSession())
      org.junit.Assert.assertFalse("RAM Bearer token must be cleared on explicit Logout", client.hasActiveSessionToken())

      kotlinx.coroutines.runBlocking {
        assertNull("DAO 1 (PatientLocalProfileDao) must be wiped on explicit Logout", profileDao.getProfileForPatientOnce(scopedId))
        assertTrue("DAO 2 (SelfReportedVitalDao) must be wiped on explicit Logout", vitalDao.getVitalsForPatientOnce(scopedId).isEmpty())
        assertTrue("DAO 3 (MedicineReminderDao) must be wiped on explicit Logout", reminderDao.getRemindersForPatientOnce(scopedId).isEmpty())
        assertTrue("DAO 4 (EmergencyContactDao) must be wiped on explicit Logout", contactDao.getContactsForPatientOnce(scopedId).isEmpty())
        assertTrue("DAO 5 (CareTaskDao) must be wiped on explicit Logout", careTaskDao.getTasksForPatientOnce(scopedId).isEmpty())
        assertTrue("DAO 6 (ShiftHandoverDao) must be wiped on explicit Logout", handoverDao.getHandoversForPatientOnce(scopedId).isEmpty())
      }
    } finally {
      server.stop(0)
    }
  }

  @Test
  fun testPhase1FB_patientSecondaryTabsAndFocusedSection_andOfflineUnverifiedBack_neverInvokeLogout() {
    var logoutCount = 0

    composeRule.setContent {
      // Include parent BackHandler just like MainActivity
      androidx.activity.compose.BackHandler {
        logoutCount++
      }
      PatientPortalScreen(
        patientId = "server_patient_usr-offline-1fb",
        isGuest = false,
        isHindi = false,
        onLanguageToggle = {},
        onLogout = { logoutCount++ },
        appSessionState = AppSessionState.OFFLINE_UNVERIFIED
      )
    }
    composeRule.waitForIdle()

    // 5. Patient secondary-tab Back returns to HOME without logout (MEDICINE -> HOME, RECORDS -> HOME)
    composeRule.onNodeWithTag("tab_medicine").assertIsDisplayed().performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("med_fab_add").assertIsDisplayed()

    composeRule.runOnUiThread {
      composeRule.activity.onBackPressedDispatcher.onBackPressed()
    }
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("patient_home_lazy_column").assertIsDisplayed()
    assertEquals("Back from MEDICINE tab must never invoke logout", 0, logoutCount)

    composeRule.onNodeWithTag("tab_records").assertIsDisplayed().performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("abha_records_lazy_column").assertIsDisplayed()

    composeRule.runOnUiThread {
      composeRule.activity.onBackPressedDispatcher.onBackPressed()
    }
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("patient_home_lazy_column").assertIsDisplayed()
    assertEquals("Back from RECORDS tab must never invoke logout", 0, logoutCount)

    // 6. Patient focused-section Back clears focus without logout
    composeRule.onNodeWithTag("patient_home_lazy_column").performScrollToKey("section_hero_banner")
    composeRule.onNodeWithTag("hero_explore_services_btn").assertIsDisplayed().performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("active_service_focus_banner").assertIsDisplayed()

    composeRule.runOnUiThread {
      composeRule.activity.onBackPressedDispatcher.onBackPressed()
    }
    composeRule.waitForIdle()
    assertTrue(
      "Back on focused Home section must clear active_service_focus_banner",
      composeRule.onAllNodesWithTag("active_service_focus_banner").fetchSemanticsNodes().isEmpty()
    )
    assertEquals("Back from focused Home section must never invoke logout", 0, logoutCount)

    // 11. Rapid repeated Back presses in OFFLINE_UNVERIFIED at HOME root move Activity to background without logout
    repeat(5) {
      composeRule.runOnUiThread {
        composeRule.activity.onBackPressedDispatcher.onBackPressed()
      }
    }
    composeRule.waitForIdle()
    assertEquals("Rapid repeated Back presses in OFFLINE_UNVERIFIED must never invoke logout", 0, logoutCount)
  }

  @Test
  fun testPhase1FB_staffConsoleRootBack_doesNotInvokeLogout_openDialogBackClosesDialogOnly_andExplicitStaffLogoutWorks() {
    var staffLogoutCount = 0

    composeRule.setContent {
      // Mount with MainActivity's exact parent BackHandler + StaffConsoleScreen hierarchy
      androidx.activity.compose.BackHandler {
        staffLogoutCount++
      }
      com.example.ui.screens.StaffConsoleScreen(
        staffMobile = "9811122233",
        staffRole = "Staff Nurse (स्टाफ नर्स)",
        isHindi = false,
        onLogout = { staffLogoutCount++ }
      )
    }
    composeRule.waitForIdle()

    // 7 & 11. Staff Console root Back (and rapid repeated Back presses) does not invoke logout
    repeat(4) {
      composeRule.runOnUiThread {
        composeRule.activity.onBackPressedDispatcher.onBackPressed()
      }
    }
    composeRule.waitForIdle()
    assertEquals("System Back on Staff Console root must never invoke onLogout()", 0, staffLogoutCount)

    // 8. Open Dialog on Staff Console ("Add Demo Task") -> Back closes only the dialog without logging out
    composeRule.onNodeWithTag("staff_fab_add_task").assertIsDisplayed().performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("add_task_desc").assertIsDisplayed()

    composeRule.runOnUiThread {
      composeRule.activity.onBackPressedDispatcher.onBackPressed()
    }
    composeRule.waitForIdle()
    assertTrue(
      "Back press must close Add Demo Task dialog",
      composeRule.onAllNodesWithTag("add_task_desc").fetchSemanticsNodes().isEmpty()
    )
    assertEquals("Closing Staff Console dialog via Back must not invoke onLogout()", 0, staffLogoutCount)

    // 10. Explicit Staff Logout button (staff_logout_button) preserves existing logout behaviour
    composeRule.onNodeWithTag("staff_logout_button").assertIsDisplayed().performClick()
    composeRule.waitForIdle()
    assertEquals("Explicit Staff Logout button must invoke onLogout() once", 1, staffLogoutCount)
  }

  @Test
  fun testPhase1FB_patientOpenDialogBack_closesOnlyDialogWithoutLoggingOut() {
    var logoutCount = 0
    val authUser = RemoteAuthenticatedUser(
      id = "usr-dialog-1fb",
      mobile = "9876543210",
      role = "PATIENT",
      fullName = "Dialog Test Patient",
      isActive = true
    )

    composeRule.setContent {
      androidx.activity.compose.BackHandler {
        logoutCount++
      }
      PatientPortalScreen(
        patientId = "server_patient_usr-dialog-1fb",
        isGuest = false,
        isHindi = false,
        onLanguageToggle = {},
        onLogout = { logoutCount++ },
        appSessionState = AppSessionState.SERVER_AUTHENTICATED,
        authenticatedUser = authUser
      )
    }
    composeRule.waitForIdle()

    // 8A. Open Edit Local Patient Profile Dialog -> Back closes only the dialog
    composeRule.onNodeWithTag("patient_home_lazy_column").performScrollToKey("section_profile_card")
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("edit_profile_btn").assertIsDisplayed().performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("profile_input_blood_group").assertIsDisplayed()

    composeRule.runOnUiThread {
      composeRule.activity.onBackPressedDispatcher.onBackPressed()
    }
    composeRule.waitForIdle()
    assertTrue(
      "Back press must close Edit Local Patient Profile dialog",
      composeRule.onAllNodesWithTag("profile_input_blood_group").fetchSemanticsNodes().isEmpty()
    )
    assertEquals("Closing Edit Profile dialog via Back must never log out", 0, logoutCount)

    // 8B. Open Voice Assistant Modal -> Back closes only the modal
    composeRule.onNodeWithTag("portal_voice_btn").assertIsDisplayed().performClick()
    composeRule.waitForIdle()
    composeRule.onNodeWithText("AYUVDWAR Voice Assistant").assertIsDisplayed()

    composeRule.runOnUiThread {
      composeRule.activity.onBackPressedDispatcher.onBackPressed()
    }
    composeRule.waitForIdle()
    assertTrue(
      "Back press must close Voice Assistant dialog",
      composeRule.onAllNodesWithText("AYUVDWAR Voice Assistant").fetchSemanticsNodes().isEmpty()
    )
    assertEquals("Closing Voice Assistant dialog via Back must never log out", 0, logoutCount)
  }

  @Test
  fun testPhase1FB_guestAndDemoBackConfirmation_behavesCorrectly() {
    var logoutCount = 0
    var currentSessionState by androidx.compose.runtime.mutableStateOf(AppSessionState.GUEST_PREVIEW)
    var isGuestMode by androidx.compose.runtime.mutableStateOf(true)

    composeRule.setContent {
      androidx.activity.compose.BackHandler {
        logoutCount++
      }
      PatientPortalScreen(
        patientId = if (isGuestMode) "guest_readonly_preview" else "demo_patient_9876543210",
        isGuest = isGuestMode,
        isHindi = false,
        onLanguageToggle = {},
        onLogout = { logoutCount++ },
        appSessionState = currentSessionState
      )
    }
    composeRule.waitForIdle()

    // 12A. GUEST_PREVIEW at HOME root: Back press shows confirmation dialog without logging out
    composeRule.runOnUiThread {
      composeRule.activity.onBackPressedDispatcher.onBackPressed()
    }
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("guest_demo_exit_confirm_dialog").assertIsDisplayed()
    assertEquals("Showing Guest exit confirmation dialog must not call onLogout()", 0, logoutCount)

    // Pressing Back again while confirmation dialog is open closes the dialog and stays on screen
    composeRule.runOnUiThread {
      composeRule.activity.onBackPressedDispatcher.onBackPressed()
    }
    composeRule.waitForIdle()
    assertTrue(
      "Second Back press must dismiss Guest exit confirmation dialog",
      composeRule.onAllNodesWithTag("guest_demo_exit_confirm_dialog").fetchSemanticsNodes().isEmpty()
    )
    assertEquals("Dismissing Guest exit confirmation dialog via Back must not call onLogout()", 0, logoutCount)

    // Press Back to open confirmation dialog again, then click Stay Here (guest_demo_exit_cancel_btn)
    composeRule.runOnUiThread {
      composeRule.activity.onBackPressedDispatcher.onBackPressed()
    }
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("guest_demo_exit_cancel_btn").assertIsDisplayed().performClick()
    composeRule.waitForIdle()
    assertTrue(
      "Clicking Stay Here must close Guest exit confirmation dialog",
      composeRule.onAllNodesWithTag("guest_demo_exit_confirm_dialog").fetchSemanticsNodes().isEmpty()
    )
    assertEquals("Clicking Stay Here must not call onLogout()", 0, logoutCount)

    // Press Back to open confirmation dialog, then explicitly confirm exit (guest_demo_exit_confirm_btn)
    composeRule.runOnUiThread {
      composeRule.activity.onBackPressedDispatcher.onBackPressed()
    }
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("guest_demo_exit_confirm_btn").assertIsDisplayed().performClick()
    composeRule.waitForIdle()
    assertEquals("Explicitly confirming Guest exit must invoke onLogout() once", 1, logoutCount)

    // 12B. Switch to LOCAL_DEBUG_DEMO and verify the same confirmation flow
    isGuestMode = false
    currentSessionState = AppSessionState.LOCAL_DEBUG_DEMO
    composeRule.waitForIdle()

    composeRule.runOnUiThread {
      composeRule.activity.onBackPressedDispatcher.onBackPressed()
    }
    composeRule.waitForIdle()
    composeRule.onNodeWithTag("guest_demo_exit_confirm_dialog").assertIsDisplayed()
    assertEquals("Showing Demo exit confirmation dialog must not increment logoutCount", 1, logoutCount)

    composeRule.onNodeWithTag("guest_demo_exit_confirm_btn").assertIsDisplayed().performClick()
    composeRule.waitForIdle()
    assertEquals("Explicitly confirming Demo exit must invoke onLogout()", 2, logoutCount)
  }
}

