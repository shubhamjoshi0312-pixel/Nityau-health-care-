package com.example

import com.example.data.remote.BackendMedicalRecordsRepository
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class Phase14MedicalRecordsAndLabReportsTest {

  @Test
  fun parseSampleTracking_parsesSixStageLifecycleAndEventHistory() {
    val event1 = JSONObject()
      .put("status", "SAMPLE_COLLECTED")
      .put("timestamp", "2026-11-21T09:00:00.000Z")
      .put("actorUserId", "lab-user-1")
      .put("barcode", "NA-BC-1001")
      .put("sampleType", "BLOOD")

    val event2 = JSONObject()
      .put("status", "REPORT_READY")
      .put("timestamp", "2026-11-21T14:30:00.000Z")
      .put("actorUserId", "lab-user-1")
      .put("barcode", "NA-BC-1001")
      .put("sampleType", "BLOOD")

    val trackingJson = JSONObject()
      .put("id", "track-1")
      .put("marketplaceBookingId", "booking-123")
      .put("patientId", "patient-1")
      .put("partnerProfileId", "lab-partner-1")
      .put("sampleType", "BLOOD")
      .put("sampleBarcode", "NA-BC-1001")
      .put("status", "REPORT_READY")
      .put("collectedAt", "2026-11-21T09:00:00.000Z")
      .put("reportReadyAt", "2026-11-21T14:30:00.000Z")
      .put("collectorName", "Rajesh Phlebotomist")
      .put("eventHistory", JSONArray().put(event1).put(event2))
      .put("updatedAt", "2026-11-21T14:30:00.000Z")

    val parsed = BackendMedicalRecordsRepository.parseSampleTracking(trackingJson)
    assertEquals("track-1", parsed.id)
    assertEquals("booking-123", parsed.marketplaceBookingId)
    assertEquals("NA-BC-1001", parsed.sampleBarcode)
    assertEquals("BLOOD", parsed.sampleType)
    assertEquals("REPORT_READY", parsed.status)
    assertEquals("Rajesh Phlebotomist", parsed.collectorName)
    assertEquals(2, parsed.eventHistory.size)
    assertEquals("SAMPLE_COLLECTED", parsed.eventHistory[0].status)
    assertEquals("REPORT_READY", parsed.eventHistory[1].status)
  }

  @Test
  fun parseDocument_includesLabSampleMetadataAndEventHistory() {
    val sampleEvent = JSONObject()
      .put("status", "REPORT_READY")
      .put("timestamp", "2026-11-21T15:00:00.000Z")
      .put("actorUserId", "lab-user-1")
      .put("barcode", "NA-CBC-9001")
      .put("sampleType", "BLOOD")

    val docJson = JSONObject()
      .put("id", "doc-lab-1")
      .put("patientId", "pat-1")
      .put("patientUserId", "user-1")
      .put("sourceType", "LAB_PARTNER_UPLOADED")
      .put("marketplaceBookingId", "booking-123")
      .put("partnerProfileId", "lab-partner-1")
      .put("partnerDisplayName", "Todabhim Central PathLab")
      .put("title", "Complete Blood Count (CBC) Final Report")
      .put("category", "LAB_REPORT")
      .put("hospitalOrLabName", "Todabhim Central PathLab")
      .put("doctorName", "Dr. Anil Verma")
      .put("reportDate", "2026-11-21")
      .put("originalFileName", "cbc.pdf")
      .put("safeFileName", "cbc_verified.pdf")
      .put("mimeType", "application/pdf")
      .put("fileSizeBytes", 184320)
      .put("checksumSha256", "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2")
      .put("storageProvider", "GOOGLE_DRIVE")
      .put("status", "ACTIVE")
      .put("isLabVerifiedReport", true)
      .put("canPatientDelete", false)
      .put("activeShareCount", 0)
      .put("sampleStatus", "REPORT_READY")
      .put("sampleBarcode", "NA-CBC-9001")
      .put("sampleType", "BLOOD")
      .put("sampleEventHistory", JSONArray().put(sampleEvent))
      .put("createdAt", "2026-11-21T15:00:00.000Z")

    val parsedDoc = BackendMedicalRecordsRepository.parseDocument(docJson)
    assertTrue(parsedDoc.isLabVerifiedReport)
    assertEquals("REPORT_READY", parsedDoc.sampleStatus)
    assertEquals("NA-CBC-9001", parsedDoc.sampleBarcode)
    assertEquals("BLOOD", parsedDoc.sampleType)
    assertNotNull(parsedDoc.sampleEventHistory)
    assertEquals(1, parsedDoc.sampleEventHistory.size)
    assertEquals("NA-CBC-9001", parsedDoc.sampleEventHistory[0].barcode)
  }
}
