package com.example

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.ui.test.assertDoesNotExist
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import com.example.ui.components.PartnerMedicalRecordsSection
import com.example.ui.components.PatientMedicalRecordsSection
import org.junit.Assert.assertFalse
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class MedicalRecordsFeatureFlagTest {

  @get:Rule
  val composeRule = createAndroidComposeRule<ComponentActivity>()

  @Test
  fun centralMedicalRecordsVaultAndPartnerUploadAreHiddenByDefault() {
    assertFalse("Central medical records must remain disabled until private storage is ready", BuildConfig.ENABLE_MEDICAL_RECORDS)

    composeRule.setContent {
      Column {
        PatientMedicalRecordsSection(
          patientId = "test-patient",
          isGuest = false,
          isHindi = true
        )
        PartnerMedicalRecordsSection(
          partnerCategory = "LABORATORY",
          isVerifiedApproved = true,
          isHindi = true
        )
      }
    }

    composeRule.onNodeWithTag("patient_medical_records_section_card").assertDoesNotExist()
    composeRule.onNodeWithTag("partner_medical_records_section").assertDoesNotExist()
  }
}
