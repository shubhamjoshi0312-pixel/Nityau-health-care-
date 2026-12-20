package com.example.ui.components

import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class HridUPatientLabGuideComposeTest {
  @get:Rule
  val composeRule = createComposeRule()

  @Test
  fun hindiGuideRequiresConfirmationAndSupportsBackAndRestart() {
    val step = mutableStateOf(HridUPatientLabGuide.firstStep())
    composeRule.setContent {
      HridUPatientLabGuideDialog(
        isHindi = true,
        stepIndex = step.value,
        onStepChange = { step.value = it },
        onOpenLabDirectory = {},
        onQuickNavigate = {},
        onDismiss = {}
      )
    }

    composeRule.onNodeWithText("लैब जाँच खोलें").assertIsDisplayed()
    composeRule.onNodeWithText("देख लिया • आगे बढ़ें").performClick()
    composeRule.onNodeWithText("जाँच चुनें").assertIsDisplayed()
    composeRule.onNodeWithText("पीछे").performClick()
    composeRule.onNodeWithText("लैब जाँच खोलें").assertIsDisplayed()
    composeRule.onNodeWithText("देख लिया • आगे बढ़ें").performClick()
    composeRule.onNodeWithText("रीस्टार्ट").assertIsDisplayed()
  }

  @Test
  fun englishGuideDisplaysEnglishContentAndExistingLabDestinationAction() {
    val step = mutableStateOf(HridUPatientLabGuide.firstStep())
    var openedLabDirectory = false
    composeRule.setContent {
      HridUPatientLabGuideDialog(
        isHindi = false,
        stepIndex = step.value,
        onStepChange = { step.value = it },
        onOpenLabDirectory = { openedLabDirectory = true },
        onQuickNavigate = {},
        onDismiss = {}
      )
    }

    composeRule.onNodeWithText("Open lab tests").assertIsDisplayed()
    composeRule.onNodeWithText("Open lab list").performClick()
    composeRule.runOnIdle { assertTrue(openedLabDirectory) }
  }
}
