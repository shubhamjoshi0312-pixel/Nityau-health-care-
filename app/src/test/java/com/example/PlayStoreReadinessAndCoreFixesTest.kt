package com.example

import android.content.Context
import android.content.pm.PackageManager
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.test.core.app.ApplicationProvider
import com.example.data.remote.BackendApiResult
import com.example.data.remote.BackendMarketplaceRepository
import com.example.data.remote.NityaAyuBackendClient
import com.example.notification.MedicineAlarmScheduler
import com.example.ui.theme.AyuvdwarDevanagariFontFamily
import com.example.ui.theme.HindiTypography
import com.example.ui.theme.NityaAyuFontFamily
import com.example.ui.theme.Typography
import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.net.InetSocketAddress

/**
 * Verifies AYUVDWAR Play Store policy compliance, real-device typography crash prevention,
 * FileProvider registration, custom reminder schedule parsing, and Central Lab Master Test Library sync.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [33])
class PlayStoreReadinessAndCoreFixesTest {

  @Test
  fun customFontFamiliesConstructWithoutDuplicateWeightCrash() {
    // Directly instantiate the exact FontListFontFamily definitions used on real Android devices
    val latinFamily = FontFamily(
      Font(R.font.plus_jakarta_sans, FontWeight.Normal),
      Font(R.font.plus_jakarta_sans, FontWeight.Medium),
      Font(R.font.plus_jakarta_sans, FontWeight.SemiBold),
      Font(R.font.plus_jakarta_sans, FontWeight.Bold),
      Font(R.font.plus_jakarta_sans, FontWeight.ExtraBold)
    )
    val devanagariFamily = FontFamily(
      Font(R.font.noto_sans_devanagari, FontWeight.Normal),
      Font(R.font.noto_sans_devanagari, FontWeight.Medium),
      Font(R.font.noto_sans_devanagari, FontWeight.SemiBold),
      Font(R.font.noto_sans_devanagari, FontWeight.Bold),
      Font(R.font.noto_sans_devanagari, FontWeight.ExtraBold)
    )

    assertNotNull(latinFamily)
    assertNotNull(devanagariFamily)
    assertNotNull(NityaAyuFontFamily)
    assertNotNull(AyuvdwarDevanagariFontFamily)
    assertNotNull(Typography.titleLarge)
    assertNotNull(HindiTypography.titleLarge)
  }

  @Test
  fun manifestCompliesWithGooglePlayPermissionsBackupAndFileProviderPolicies() {
    val context = ApplicationProvider.getApplicationContext<Context>()
    val pm = context.packageManager
    val pkgInfo = pm.getPackageInfo(
      context.packageName,
      PackageManager.GET_PERMISSIONS or PackageManager.GET_PROVIDERS
    )

    // 1. App title complies with Play Store metadata guidelines (<= 30 chars, no buzzwords or ®)
    val appName = context.getString(R.string.app_name)
    assertEquals("AYUVDWAR", appName)
    assertTrue("App name must be <= 30 characters", appName.length <= 30)
    assertFalse("Brand name must not assert unregistered ® symbol", appName.contains("®"))

    // 2. Zero prohibited broad storage or package-query permissions
    val requestedPerms = pkgInfo.requestedPermissions?.toSet().orEmpty()
    val prohibitedPermissions = setOf(
      "android.permission.READ_EXTERNAL_STORAGE",
      "android.permission.WRITE_EXTERNAL_STORAGE",
      "android.permission.READ_MEDIA_IMAGES",
      "android.permission.READ_MEDIA_VIDEO",
      "android.permission.MANAGE_EXTERNAL_STORAGE",
      "android.permission.QUERY_ALL_PACKAGES",
      "android.permission.CALL_PHONE",
      "android.permission.SEND_SMS"
    )
    prohibitedPermissions.forEach { perm ->
      assertFalse("Play Policy violation: prohibited permission declared: $perm", perm in requestedPerms)
    }

    // 3. allowBackup must be false for healthcare privacy protection
    val appFlags = pkgInfo.applicationInfo?.flags ?: 0
    assertEquals(
      "android:allowBackup must be false for healthcare data protection",
      0,
      appFlags and android.content.pm.ApplicationInfo.FLAG_ALLOW_BACKUP
    )

    // 4. Secure non-exported FileProvider registered for opening downloaded private medical reports
    val expectedAuthority = "${context.packageName}.fileprovider"
    val fileProvider = pkgInfo.providers?.find { it.authority == expectedAuthority }
    assertNotNull("FileProvider must be registered with authority $expectedAuthority", fileProvider)
    assertFalse("FileProvider must never be exported", fileProvider!!.exported)
    assertTrue("FileProvider must grant URI permissions", fileProvider.grantUriPermissions)
  }

  @Test
  fun customMedicineReminderTimesParseReliablyInScheduler() {
    val baseTime = 1_735_689_600_000L // Fixed epoch for deterministic scheduling test
    val morningTrigger = MedicineAlarmScheduler.calculateNextTriggerTime("07:30 AM", nowMillis = baseTime)
    val evening24hTrigger = MedicineAlarmScheduler.calculateNextTriggerTime("21:15", nowMillis = baseTime)

    assertTrue("Morning custom time must compute future trigger", morningTrigger > baseTime)
    assertTrue("24-hour custom time must compute future trigger", evening24hTrigger > baseTime)
  }

  @Test
  fun centralLabMasterTestLibraryParsesAndFetchesFromPatientMarketplaceEndpoint() = runBlocking {
    val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
    try {
      server.createContext("/api/v1/patient/marketplace/lab-master-tests") { exchange ->
        val payload = JSONObject().apply {
          put("success", true)
          put("data", JSONObject().apply {
            put("totalCount", 1)
            put("categories", JSONArray().apply {
              put(JSONObject().apply {
                put("code", "HEMATOLOGY")
                put("nameEn", "Hematology")
                put("nameHi", "रुधिर विज्ञान (हेमेटोलॉजी)")
              })
            })
            put("items", JSONArray().apply {
              put(JSONObject().apply {
                put("testCode", "LAB-HEM-CBC")
                put("standardName", "Complete Blood Count (CBC)")
                put("englishName", "Complete Blood Count (CBC)")
                put("hindiName", "संपूर्ण रक्त जांच (CBC)")
                put("category", "HEMATOLOGY")
                put("itemType", "SINGLE_TEST")
                put("sampleType", "EDTA Whole Blood")
                put("preparationInstructions", "No fasting required")
                put("preparationInstructionsHindi", "उपवास की आवश्यकता नहीं")
                put("defaultTurnaroundHours", 12)
                put("suggestedBasePricePaise", 35000)
                put("homeCollectionSupported", true)
                put("availableLabCount", 3)
              })
            })
          })
        }.toString().toByteArray(Charsets.UTF_8)

        exchange.responseHeaders.add("Content-Type", "application/json")
        exchange.sendResponseHeaders(200, payload.size.toLong())
        exchange.responseBody.use { it.write(payload) }
      }
      server.start()

      val client = NityaAyuBackendClient(
        configuredBaseUrl = "http://127.0.0.1:${server.address.port}"
      )
      client.setSessionAccessToken("test-valid-jwt-token-play-readiness")

      val repo = BackendMarketplaceRepository(backendClient = client, authRepository = null)
      val result = repo.listLabMasterTests(category = "HEMATOLOGY", searchQuery = "CBC")

      assertTrue("Expected Success result from lab-master-tests, got $result", result is BackendApiResult.Success)
      val library = (result as BackendApiResult.Success).data
      assertEquals(1, library.totalCount)
      assertEquals(1, library.categories.size)
      assertEquals("HEMATOLOGY", library.categories.first().code)
      assertEquals(1, library.items.size)
      assertEquals("LAB-HEM-CBC", library.items.first().testCode)
      assertEquals("संपूर्ण रक्त जांच (CBC)", library.items.first().hindiName)
      assertEquals(3, library.items.first().availableLabCount)
    } finally {
      server.stop(0)
    }
  }

  @Test
  fun onlineProductionEndpointValidationAndHealthProbeWorkCleanly() = runBlocking {
    assertTrue(
      "Default production URL must pass HTTPS validation",
      NityaAyuBackendClient.isVerifiedBackendBaseUrl(NityaAyuBackendClient.DEFAULT_PRODUCTION_API_BASE_URL)
    )
    assertFalse(
      "Cleartext remote HTTP must always be rejected",
      NityaAyuBackendClient.isVerifiedBackendBaseUrl("http://api.nityaayu.co.in")
    )

    val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
    try {
      server.createContext("/api/v1/health") { exchange ->
        val payload = JSONObject().apply {
          put("success", true)
          put("data", JSONObject().apply {
            put("status", "ok")
            put("service", "AYUVDWAR Clinical API")
          })
        }.toString().toByteArray(Charsets.UTF_8)
        exchange.responseHeaders.add("Content-Type", "application/json")
        exchange.sendResponseHeaders(200, payload.size.toLong())
        exchange.responseBody.use { it.write(payload) }
      }
      server.start()

      val client = NityaAyuBackendClient(configuredBaseUrl = "http://127.0.0.1:${server.address.port}")
      val healthRes = client.checkBackendHealth()
      assertTrue("Expected Success from /api/v1/health, got $healthRes", healthRes is BackendApiResult.Success)
      assertEquals("AYUVDWAR Clinical API (ok)", (healthRes as BackendApiResult.Success).data)
    } finally {
      server.stop(0)
    }
  }
}
