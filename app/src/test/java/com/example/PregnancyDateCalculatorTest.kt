package com.example

import com.example.domain.PregnancyDateCalculator
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertNotNull
import org.junit.Test
import java.time.LocalDate

class PregnancyDateCalculatorTest {

  @Test
  fun calculatesWeeksDaysAndEstimatedDueDateFromLmp() {
    val estimate = PregnancyDateCalculator.estimate(
      lmp = LocalDate.parse("2026-01-01"),
      asOf = LocalDate.parse("2026-04-10")
    )

    assertNotNull(estimate)
    assertEquals(14L, estimate!!.gestationalWeeks)
    assertEquals(1L, estimate.gestationalDays)
    assertEquals(LocalDate.parse("2026-10-08"), estimate.estimatedDueDate)
    assertEquals(181L, estimate.daysUntilEstimatedDueDate)
  }

  @Test
  fun handlesLeapYearAndYearBoundary() {
    val estimate = PregnancyDateCalculator.estimate(
      lmp = LocalDate.parse("2024-12-15"),
      asOf = LocalDate.parse("2025-01-12")
    )

    assertNotNull(estimate)
    assertEquals(4L, estimate!!.gestationalWeeks)
    assertEquals(0L, estimate.gestationalDays)
    assertEquals(LocalDate.parse("2025-09-21"), estimate.estimatedDueDate)
  }

  @Test
  fun rejectsFutureLmp() {
    assertNull(
      PregnancyDateCalculator.estimate(
        lmp = LocalDate.parse("2026-12-14"),
        asOf = LocalDate.parse("2026-12-13")
      )
    )
  }

  @Test
  fun rejectsDatesOutsideSupportedPregnancyWindow() {
    assertNull(
      PregnancyDateCalculator.estimate(
        lmp = LocalDate.parse("2025-12-31"),
        asOf = LocalDate.parse("2026-12-13")
      )
    )
  }

  @Test
  fun strictParserRejectsInvalidOrAmbiguousDate() {
    assertEquals(LocalDate.parse("2026-03-09"), PregnancyDateCalculator.parseLmp("2026-03-09"))
    assertNull(PregnancyDateCalculator.parseLmp("31/02/2026"))
    assertNull(PregnancyDateCalculator.parseLmp("not-a-date"))
    assertNull(PregnancyDateCalculator.parseLmp(""))
  }

  @Test
  fun dueDateIsExactly280DaysAfterLmpAndMayCrossLeapDay() {
    val estimate = PregnancyDateCalculator.estimate(
      lmp = LocalDate.parse("2023-06-01"),
      asOf = LocalDate.parse("2023-06-01")
    )

    assertNotNull(estimate)
    assertEquals(LocalDate.parse("2024-03-07"), estimate!!.estimatedDueDate)
    assertEquals("0w 0d", estimate.gestationalAgeLabel)
  }
}
