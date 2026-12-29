package com.example.data.remote

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.json.JSONObject
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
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

  @Test
  fun `patient consultation inbox parser keeps valid status entries and drops malformed rows`() {
    val parsed = parsePatientConsultationStatuses(
      JSONObject().put("items", org.json.JSONArray()
        .put(JSONObject()
          .put("id", "consultation-1")
          .put("status", "ACCEPTED")
          .put("mode", "VIDEO")
          .put("feePaise", 12500)
          .put("createdAt", "2026-12-30T00:00:00.000Z"))
        .put(JSONObject()
          .put("id", "consultation-invalid")
          .put("status", "RINGING")
          .put("mode", "TEXT"))
        .put(JSONObject()
          .put("id", "")
          .put("status", "COMPLETED")
          .put("mode", "AUDIO")))
    )
    assertTrue(parsed.size == 1)
    assertTrue(parsed.single().id == "consultation-1")
    assertTrue(parsed.single().status == "ACCEPTED")
    assertTrue(parsed.single().feePaise == 12500)
    assertTrue(parsed.single().expiresAt == null)
  }

  @Test
  fun `doctor notification parser keeps safe fields and drops malformed rows`() {
    val parsed = parseDoctorNotifications(
      JSONObject().put("unreadCount", 2).put("items", org.json.JSONArray()
        .put(JSONObject()
          .put("id", "notification-1")
          .put("type", "CONSULTATION_COMPLETED")
          .put("titleHi", "परामर्श पूरा")
          .put("titleEn", "Consultation completed")
          .put("bodyHi", "आपका परामर्श पूरा हुआ।")
          .put("bodyEn", "Your consultation is complete.")
          .put("createdAt", "2026-12-30T00:00:00.000Z"))
        .put(JSONObject().put("id", "")))
    )
    assertTrue(parsed.items.size == 1)
    assertTrue(parsed.items.single().id == "notification-1")
    assertTrue(parsed.items.single().titleEn == "Consultation completed")
    assertTrue(parsed.items.single().readAt == null)
    assertTrue(parsed.unreadCount == 2)

    val readNotification = parseDoctorNotifications(
      JSONObject().put("items", org.json.JSONArray().put(
        JSONObject()
          .put("id", "notification-read")
          .put("readAt", "2026-12-30T00:05:00.000Z")
      ))
    )
    assertTrue(readNotification.items.single().readAt == "2026-12-30T00:05:00.000Z")
  }

  @Test
  fun `doctor notification parser safely defaults missing fields and clamps unread count`() {
    val parsed = parseDoctorNotifications(JSONObject().put("unreadCount", -4))
    assertTrue(parsed.items.isEmpty())
    assertTrue(parsed.unreadCount == 0)
  }

  @Test
  fun `doctor active consultation parser rejects malformed or non-active rows`() {
    val parsed = parseDoctorActiveConsultations(
      JSONObject().put("items", org.json.JSONArray()
        .put(JSONObject().put("id", "active-1").put("status", "CONNECTING").put("mode", "VIDEO"))
        .put(JSONObject().put("id", "inactive-1").put("status", "COMPLETED").put("mode", "AUDIO"))
        .put(JSONObject().put("id", "bad-mode").put("status", "IN_PROGRESS").put("mode", "TEXT")))
    )
    assertTrue(parsed.size == 1)
    assertTrue(parsed.single().id == "active-1")
    assertTrue(parsed.single().status == "CONNECTING")
  }

  @Test
  fun `doctor availability parser accepts the three selectable states`() {
    listOf("ONLINE", "BUSY", "OFFLINE").forEach { status ->
      val parsed = parseDoctorAvailability(JSONObject().put("status", status).put("acceptingCalls", status == "ONLINE"))
      assertTrue(parsed.status == status)
      assertTrue(parsed.acceptingCalls == (status == "ONLINE"))
    }
  }

  @Test
  fun `doctor availability parser defaults safely and rejects unknown states`() {
    assertTrue(parseDoctorAvailability(JSONObject()).status == "OFFLINE")
    var rejected = false
    try {
      parseDoctorAvailability(JSONObject().put("status", "AVAILABLE"))
    } catch (_: IllegalArgumentException) {
      rejected = true
    }
    assertTrue(rejected)
  }


  @Test
  fun `public doctor directory preserves registration authority without raw registration data`() {
    val parsed = BackendDoctorConsultationsRepository().parseDirectoryDoctor(
      JSONObject()
        .put("id", "doctor-profile-1")
        .put("displayName", "Verified Doctor")
        .put("registrationNumberMasked", "******1234")
        .put("registrationAuthority", "State Medical Council")
        .put("availability", "OFFLINE")
    )
    assertTrue(parsed != null)
    assertTrue(parsed!!.registrationAuthority == "State Medical Council")
    assertTrue(parsed.registrationNumberMasked == "******1234")
  }

  @Test
  fun `public doctor directory treats absent registration authority as unavailable`() {
    val parsed = BackendDoctorConsultationsRepository().parseDirectoryDoctor(
      JSONObject()
        .put("id", "doctor-profile-2")
        .put("displayName", "Verified Doctor")
    )
    assertTrue(parsed != null)
    assertTrue(parsed!!.registrationAuthority == null)
  }

  @Test
  fun `LiveKit credentials require secure endpoint and bounded expiry`() {
    val credentials = parseLiveKitJoinCredentials(
      JSONObject()
        .put("serverUrl", "wss://example.livekit.cloud")
        .put("participantToken", "short-lived-token")
        .put("roomName", "consultation-room")
        .put("expiresInSeconds", 300)
    )
    assertTrue(credentials.serverUrl.startsWith("wss://"))
    assertTrue(credentials.participantToken.isNotBlank())
    assertTrue(credentials.expiresInSeconds in 1..300)
  }

  @Test
  fun `LiveKit credentials reject insecure endpoints`() {
    val invalid = JSONObject()
      .put("serverUrl", "http://example.livekit.cloud")
      .put("participantToken", "short-lived-token")
      .put("roomName", "consultation-room")
      .put("expiresInSeconds", 300)
    var rejected = false
    try {
      parseLiveKitJoinCredentials(invalid)
    } catch (_: IllegalArgumentException) {
      rejected = true
    }
    assertTrue(rejected)
  }

  @Test
  fun `LiveKit credentials reject missing token and excessive expiry`() {
    val invalid = JSONObject()
      .put("serverUrl", "wss://example.livekit.cloud")
      .put("participantToken", "")
      .put("roomName", "consultation-room")
      .put("expiresInSeconds", 301)
    var rejected = false
    try {
      parseLiveKitJoinCredentials(invalid)
    } catch (_: IllegalArgumentException) {
      rejected = true
    }
    assertTrue(rejected)
  }
}
