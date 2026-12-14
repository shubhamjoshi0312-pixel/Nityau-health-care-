package com.example

import androidx.activity.ComponentActivity
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performScrollTo
import androidx.room.Room
import com.example.data.local.NityaAyuDatabase
import com.example.ui.screens.PregnancySupportScreen
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import java.time.LocalDate
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class PregnancySupportScreenTest {

  @get:Rule
  val composeRule = createAndroidComposeRule<ComponentActivity>()

  private var database: NityaAyuDatabase? = null
  private val showPregnancyContent = mutableStateOf(true)

  @After
  fun closeDatabase() {
    // Stop Compose collectors before closing the in-memory Room database.
    // Otherwise a final Flow emission can race database.close() on Robolectric.
    composeRule.runOnIdle { showPregnancyContent.value = false }
    composeRule.waitForIdle()
    database?.close()
    database = null
  }

  private fun createDatabase(): NityaAyuDatabase {
    return Room.inMemoryDatabaseBuilder(
      composeRule.activity,
      NityaAyuDatabase::class.java
    ).allowMainThreadQueries().build().also { database = it }
  }

  @Test
  fun uncertainLastPeriodNeverShowsCalculatedGestationalAge() {
    val db = createDatabase()
    composeRule.setContent {
      if (showPregnancyContent.value) PregnancySupportScreen(
        patientId = "pregnancy_ui_patient",
        dao = db.pregnancyProfileDao(),
        isHindi = true,
        canEdit = true,
        onBack = {}
      )
    }

    composeRule.onNodeWithTag("pregnancy_lmp_input").performTextInput("2026-01-01")
    assertEquals(0, composeRule.onAllNodesWithText("अनुमानित गर्भ-अवधि").fetchSemanticsNodes().size)
    composeRule.onNodeWithText("अंतिम माहवारी की तारीख निश्चित नहीं है। सही गर्भ-अवधि और प्रसव तारीख के लिए डॉक्टर/अल्ट्रासाउंड से पुष्टि करें।")
      .performScrollTo().assertIsDisplayed()
  }

  @Test
  fun savingRequiresConsentAndPersistsOnlyPatientReportedDates() {
    val db = createDatabase()
    composeRule.setContent {
      if (showPregnancyContent.value) PregnancySupportScreen(
        patientId = "pregnancy_ui_patient",
        dao = db.pregnancyProfileDao(),
        isHindi = true,
        canEdit = true,
        onBack = {}
      )
    }

    val lmpDate = LocalDate.now().minusDays(80).toString()
    val reportedEdd = LocalDate.now().plusDays(200).toString()
    composeRule.onNodeWithTag("pregnancy_lmp_input").performTextInput(lmpDate)
    composeRule.onNodeWithTag("pregnancy_reported_edd_input").performTextInput(reportedEdd)
    composeRule.onNodeWithTag("pregnancy_save_button").performScrollTo().performClick()
    composeRule.onNodeWithText("गर्भावस्था रिकॉर्ड की सहमति").assertIsDisplayed()
    composeRule.onNodeWithText("सहमत हूँ और सेव करें").performClick()
    composeRule.waitForIdle()

    val saved = runBlocking { db.pregnancyProfileDao().getPregnanciesForPatient("pregnancy_ui_patient").first() }
    assertEquals(1, saved.size)
    assertEquals(lmpDate, saved.single().lmpDate)
    assertEquals(reportedEdd, saved.single().reportedClinicianEdd)
    assertFalse(saved.single().lmpDateCertain)
    assertEquals(null, saved.single().eddConfirmationSource)
  }

  @Test
  fun dismissingConsentDoesNotPersistPregnancyDates() {
    val db = createDatabase()
    composeRule.setContent {
      if (showPregnancyContent.value) PregnancySupportScreen(
        patientId = "pregnancy_consent_cancel",
        dao = db.pregnancyProfileDao(),
        isHindi = true,
        canEdit = true,
        onBack = {}
      )
    }

    composeRule.onNodeWithTag("pregnancy_lmp_input").performTextInput(LocalDate.now().minusDays(70).toString())
    composeRule.onNodeWithTag("pregnancy_save_button").performScrollTo().performClick()
    composeRule.onNodeWithText("गर्भावस्था रिकॉर्ड की सहमति").assertIsDisplayed()
    composeRule.onNodeWithText("रद्द करें").performClick()
    composeRule.waitForIdle()

    val saved = runBlocking { db.pregnancyProfileDao().getPregnanciesForPatient("pregnancy_consent_cancel").first() }
    assertTrue(saved.isEmpty())
  }

  @Test
  fun readOnlySessionCannotSeeSaveControl() {
    val db = createDatabase()
    composeRule.setContent {
      if (showPregnancyContent.value) PregnancySupportScreen(
        patientId = "pregnancy_read_only",
        dao = db.pregnancyProfileDao(),
        isHindi = true,
        canEdit = false,
        onBack = {}
      )
    }

    assertEquals(0, composeRule.onAllNodesWithTag("pregnancy_save_button").fetchSemanticsNodes().size)
    composeRule.onNodeWithText("रिकॉर्ड बदलने के लिए सक्रिय सर्वर-प्रमाणित मरीज लॉगिन आवश्यक है।")
      .performScrollTo().assertIsDisplayed()
  }
}
