package com.example.domain

import java.time.LocalDate
import java.time.temporal.ChronoUnit

/**
 * Pure, deterministic pregnancy date calculations.
 *
 * LMP must be the first day of the last menstrual period. The result is an
 * estimate only; clinical/ultrasound dating takes precedence when confirmed
 * by the treating clinician.
 */
data class PregnancyDateEstimate(
  val gestationalWeeks: Long,
  val gestationalDays: Long,
  val estimatedDueDate: LocalDate,
  val daysUntilEstimatedDueDate: Long
) {
  val gestationalAgeLabel: String
    get() = "${gestationalWeeks}w ${gestationalDays}d"
}

object PregnancyDateCalculator {
  private const val TYPICAL_PREGNANCY_DAYS = 280L
  private const val MAX_ESTIMATED_GESTATION_DAYS = 300L

  /**
   * Returns null for invalid/future LMP dates or dates outside the supported
   * pregnancy window. A null result must be presented as "doctor confirmation
   * needed", not as a diagnosis that pregnancy is absent.
   */
  fun estimate(lmp: LocalDate, asOf: LocalDate): PregnancyDateEstimate? {
    if (lmp.isAfter(asOf)) return null
    val elapsedDays = ChronoUnit.DAYS.between(lmp, asOf)
    if (elapsedDays > MAX_ESTIMATED_GESTATION_DAYS) return null

    val dueDate = lmp.plusDays(TYPICAL_PREGNANCY_DAYS)
    return PregnancyDateEstimate(
      gestationalWeeks = elapsedDays / 7,
      gestationalDays = elapsedDays % 7,
      estimatedDueDate = dueDate,
      daysUntilEstimatedDueDate = ChronoUnit.DAYS.between(asOf, dueDate)
    )
  }

  /** Strict ISO date parsing (yyyy-MM-dd); invalid input returns null. */
  fun parseLmp(value: String): LocalDate? = try {
    LocalDate.parse(value.trim())
  } catch (_: Exception) {
    null
  }
}
