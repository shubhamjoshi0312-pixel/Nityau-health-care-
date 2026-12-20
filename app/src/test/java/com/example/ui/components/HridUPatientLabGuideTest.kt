package com.example.ui.components

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class HridUPatientLabGuideTest {
  @Test
  fun guideContainsExpectedPatientLabStepsInOrder() {
    assertEquals(
      listOf("open-labs", "choose-test", "collection-mode", "slot-and-review", "submit-and-track"),
      HridUPatientLabGuide.steps.map { it.id }
    )
    assertEquals(5, HridUPatientLabGuide.steps.size)
  }

  @Test
  fun confirmationAdvancesOnlyOneStepAndStopsAtCompletion() {
    var index = HridUPatientLabGuide.firstStep()
    repeat(HridUPatientLabGuide.steps.size) {
      index = HridUPatientLabGuide.next(index)
    }
    assertTrue(HridUPatientLabGuide.isComplete(index))
    assertEquals(HridUPatientLabGuide.steps.size, HridUPatientLabGuide.next(index))
    assertNull(HridUPatientLabGuide.current(index))
  }

  @Test
  fun backAndRestartStayWithinValidBounds() {
    assertEquals(0, HridUPatientLabGuide.back(0))
    assertEquals(2, HridUPatientLabGuide.back(3))
    assertEquals(0, HridUPatientLabGuide.restart())
    assertFalse(HridUPatientLabGuide.isComplete(HridUPatientLabGuide.restart()))
    assertNotNull(HridUPatientLabGuide.current(0))
  }

  @Test
  fun eachStepHasHindiAndEnglishContent() {
    HridUPatientLabGuide.steps.forEach { step ->
      assertTrue(step.titleHi.isNotBlank())
      assertTrue(step.titleEn.isNotBlank())
      assertTrue(step.bodyHi.isNotBlank())
      assertTrue(step.bodyEn.isNotBlank())
    }
  }
}
