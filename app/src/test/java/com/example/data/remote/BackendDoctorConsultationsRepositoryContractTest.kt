package com.example.data.remote

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class BackendDoctorConsultationsRepositoryContractTest {
  @Test
  fun `accept is confirmed only by the accepted server state`() {
    assertTrue(isConfirmedDoctorConsultationAction("accept", "ACCEPTED"))
    assertFalse(isConfirmedDoctorConsultationAction("accept", "RINGING"))
    assertFalse(isConfirmedDoctorConsultationAction("accept", "DOCTOR_DECLINED"))
    assertFalse(isConfirmedDoctorConsultationAction("accept", ""))
  }

  @Test
  fun `decline is confirmed only by the declined server state`() {
    assertTrue(isConfirmedDoctorConsultationAction("decline", "DOCTOR_DECLINED"))
    assertFalse(isConfirmedDoctorConsultationAction("decline", "RINGING"))
    assertFalse(isConfirmedDoctorConsultationAction("decline", "ACCEPTED"))
    assertFalse(isConfirmedDoctorConsultationAction("decline", ""))
  }

  @Test
  fun `unknown actions never produce a successful confirmation`() {
    assertFalse(isConfirmedDoctorConsultationAction("cancel", "ACCEPTED"))
    assertFalse(isConfirmedDoctorConsultationAction("", "DOCTOR_DECLINED"))
  }
}
