package com.example.ui.components

import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AttachFile
import androidx.compose.material.icons.filled.Biotech
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.data.remote.*
import com.example.ui.theme.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private fun labSampleStatusLabel(value: String, isHindi: Boolean): String = when (value) {
  "PENDING_COLLECTION" -> if (isHindi) "सैंपल लेना बाकी" else "Awaiting sample collection"
  "SAMPLE_COLLECTED" -> if (isHindi) "सैंपल एकत्र" else "Sample collected"
  "RECEIVED_AT_LAB" -> if (isHindi) "लैब में प्राप्त" else "Received at laboratory"
  "PROCESSING" -> if (isHindi) "जाँच जारी" else "Testing in progress"
  "REPORT_READY" -> if (isHindi) "रिपोर्ट तैयार" else "Report ready"
  "RECOLLECTION_REQUIRED" -> if (isHindi) "दोबारा सैंपल आवश्यक" else "New sample required"
  "REJECTED" -> if (isHindi) "सैंपल अस्वीकृत" else "Sample rejected"
  else -> if (isHindi) "स्थिति अपडेट आवश्यक" else "Status update required"
}

private fun labSampleTypeLabel(value: String, isHindi: Boolean): String = when (value) {
  "BLOOD" -> if (isHindi) "रक्त" else "Blood"
  "URINE" -> if (isHindi) "मूत्र" else "Urine"
  "SWAB" -> if (isHindi) "स्वाब" else "Swab"
  "STOOL" -> if (isHindi) "मल" else "Stool"
  "SPUTUM" -> if (isHindi) "बलगम" else "Sputum"
  "BIOPSY" -> if (isHindi) "बायोप्सी / ऊतक" else "Biopsy / tissue"
  "OTHER" -> if (isHindi) "अन्य नमूना" else "Other specimen"
  else -> if (isHindi) "अन्य नमूना" else "Other specimen"
}

private fun allowedNextLabSampleStatuses(currentStatus: String?): List<String> {
  return when (currentStatus ?: "PENDING_COLLECTION") {
    "PENDING_COLLECTION" -> listOf("SAMPLE_COLLECTED", "RECOLLECTION_REQUIRED", "REJECTED")
    "SAMPLE_COLLECTED" -> listOf("RECEIVED_AT_LAB", "RECOLLECTION_REQUIRED", "REJECTED")
    "RECEIVED_AT_LAB" -> listOf("PROCESSING", "RECOLLECTION_REQUIRED", "REJECTED")
    "PROCESSING" -> listOf("RECOLLECTION_REQUIRED", "REJECTED")
    "RECOLLECTION_REQUIRED" -> listOf("SAMPLE_COLLECTED", "REJECTED")
    else -> emptyList()
  }
}

@Composable
fun PartnerMedicalRecordsSection(
  partnerCategory: String,
  isVerifiedApproved: Boolean,
  isHindi: Boolean,
  backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance
) {
  if (!isVerifiedApproved) return

  val context = LocalContext.current
  val coroutineScope = rememberCoroutineScope()
  val repository = remember(backendClient) { BackendMedicalRecordsRepository(backendClient) }
  val isLabPartner = partnerCategory.equals("LABORATORY", ignoreCase = true)

  var dashboardSummary by remember { mutableStateOf(RemoteLabDashboardSummary()) }
  var payoutSummary by remember { mutableStateOf(RemoteLabPayoutSummary()) }
  var eligibleBookings by remember { mutableStateOf<List<RemoteLabEligibleBooking>>(emptyList()) }
  var uploadedLabReports by remember { mutableStateOf<List<RemoteMedicalDocument>>(emptyList()) }
  var sharedRecords by remember { mutableStateOf<List<RemoteSharedWithProviderRecord>>(emptyList()) }

  // Filters & Search
  var bookingStatusFilter by remember { mutableStateOf("") }
  var sampleStatusFilter by remember { mutableStateOf("") }
  var searchQuery by remember { mutableStateOf("") }

  // Selected Booking & Sample Tracking State
  var selectedBookingId by remember { mutableStateOf("") }
  var sampleType by remember { mutableStateOf("BLOOD") }
  var sampleBarcode by remember { mutableStateOf("") }
  var sampleStatus by remember { mutableStateOf("SAMPLE_COLLECTED") }
  var sampleReason by remember { mutableStateOf("") }
  var collectorName by remember { mutableStateOf("") }
  var collectorPhone by remember { mutableStateOf("") }
  var sampleNotes by remember { mutableStateOf("") }

  // Lab Report Upload State
  var reportTitle by remember { mutableStateOf("") }
  var doctorName by remember { mutableStateOf("") }
  var reportDate by remember {
    mutableStateOf(SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date()))
  }
  var reportNotes by remember { mutableStateOf("") }
  var replaceExistingReport by remember { mutableStateOf(false) }
  var pickedFileName by remember { mutableStateOf("") }
  var pickedMimeType by remember { mutableStateOf("application/pdf") }
  var pickedFileBase64 by remember { mutableStateOf("") }

  var isSubmitting by remember { mutableStateOf(false) }
  var statusBanner by remember { mutableStateOf<Pair<Boolean, String>?>(null) }

  val selectedBooking = remember(eligibleBookings, selectedBookingId) {
    eligibleBookings.firstOrNull { it.bookingId == selectedBookingId }
  }

  val allowedSampleStatuses = remember(selectedBooking) {
    allowedNextLabSampleStatuses(
      selectedBooking?.sampleTracking?.status ?: selectedBooking?.sampleStatus
    )
  }
  val canUpdateSample = allowedSampleStatuses.isNotEmpty()

  LaunchedEffect(selectedBooking?.bookingId, selectedBooking?.sampleTracking?.updatedAt, allowedSampleStatuses) {
    selectedBooking?.sampleTracking?.let { tr ->
      sampleType = tr.sampleType.ifBlank { "BLOOD" }
      sampleBarcode = if (tr.status == "RECOLLECTION_REQUIRED") {
        "AYU-LAB-${selectedBooking.bookingId.take(6).uppercase()}-${System.currentTimeMillis().toString(36).uppercase()}"
      } else {
        tr.sampleBarcode
      }
      sampleStatus = allowedSampleStatuses.firstOrNull() ?: "SAMPLE_COLLECTED"
      collectorName = tr.collectorName.orEmpty()
      collectorPhone = tr.collectorPhone.orEmpty()
      sampleReason = ""
      sampleNotes = tr.notes.orEmpty()
    } ?: run {
      if (selectedBooking != null) {
        sampleBarcode = "AYU-LAB-${selectedBooking.bookingId.take(6).uppercase()}"
        sampleStatus = allowedSampleStatuses.firstOrNull() ?: "SAMPLE_COLLECTED"
        sampleReason = ""
      }
    }
  }

  val labFilePicker = rememberLauncherForActivityResult(
    contract = ActivityResultContracts.OpenDocument()
  ) { uri: Uri? ->
    if (uri != null) {
      coroutineScope.launch {
        try {
          val resolver = context.contentResolver
          val resolvedMime = resolver.getType(uri) ?: "application/pdf"
          if (resolvedMime !in setOf("application/pdf", "image/png", "image/jpeg")) {
            statusBanner = false to (
              if (isHindi)
                "केवल PDF, PNG या JPEG लैब रिपोर्ट चुनी जा सकती हैं।"
              else
                "Only PDF, PNG, or JPEG lab reports are allowed."
              )
            return@launch
          }
          var displayName = "lab_report.pdf"
          resolver.query(uri, null, null, null, null)?.use { cursor ->
            val nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
            if (nameIdx >= 0 && cursor.moveToFirst()) {
              displayName = cursor.getString(nameIdx) ?: displayName
            }
          }
          val bytes = withContext(Dispatchers.IO) {
            resolver.openInputStream(uri)?.use { it.readBytes() }
          }
          if (bytes == null || bytes.isEmpty() || bytes.size > 10 * 1024 * 1024) {
            statusBanner = false to (
              if (isHindi) "अमान्य फ़ाइल आकार (अधिकतम 10 MB)।" else "Invalid file size (Max 10 MB)."
              )
            return@launch
          }
          pickedFileName = displayName
          pickedMimeType = resolvedMime
          pickedFileBase64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
        } catch (_: Exception) {
          statusBanner = false to (
            if (isHindi) "फ़ाइल पढ़ने में त्रुटि।" else "Failed to read selected file."
            )
        }
      }
    }
  }

  fun refreshPartnerClinicalRecords() {
    if (!backendClient.isBackendConfigured || !backendClient.hasActiveSessionToken()) return
    coroutineScope.launch {
      val sharedRes = repository.listSharedWithMeAsProvider()
      if (sharedRes is BackendApiResult.Success) {
        sharedRecords = sharedRes.data
      }
      if (isLabPartner) {
        val overviewRes = repository.getLabDashboardOverview(
          bookingStatus = bookingStatusFilter.takeIf { it.isNotBlank() },
          sampleStatus = sampleStatusFilter.takeIf { it.isNotBlank() },
          search = searchQuery.takeIf { it.isNotBlank() }
        )
        val rRes = repository.listLabUploadedReports()
        if (overviewRes is BackendApiResult.Success) {
          dashboardSummary = overviewRes.data.summary
          payoutSummary = overviewRes.data.payoutSummary
          eligibleBookings = overviewRes.data.items
          if (selectedBookingId.isBlank() || overviewRes.data.items.none { it.bookingId == selectedBookingId }) {
            selectedBookingId = overviewRes.data.items.firstOrNull()?.bookingId.orEmpty()
          }
        } else {
          val bRes = repository.listLabEligibleBookings()
          if (bRes is BackendApiResult.Success) {
            eligibleBookings = bRes.data
            if (selectedBookingId.isBlank() && bRes.data.isNotEmpty()) {
              selectedBookingId = bRes.data.first().bookingId
            }
          }
        }
        if (rRes is BackendApiResult.Success) {
          uploadedLabReports = rRes.data
        }
      }
    }
  }

  LaunchedEffect(
    partnerCategory,
    isVerifiedApproved,
    backendClient.isBackendConfigured,
    bookingStatusFilter,
    sampleStatusFilter,
    searchQuery
  ) {
    refreshPartnerClinicalRecords()
  }

  Column(
    modifier = Modifier
      .fillMaxWidth()
      .testTag("partner_medical_records_section"),
    verticalArrangement = Arrangement.spacedBy(10.dp)
  ) {
    HorizontalDivider(modifier = Modifier.padding(vertical = 4.dp))

    statusBanner?.let { (ok, msg) ->
      Surface(
        shape = RoundedCornerShape(10.dp),
        color = if (ok) SuccessLight else EmergencyBg,
        modifier = Modifier.fillMaxWidth()
      ) {
        Text(
          text = msg,
          fontSize = 12.sp,
          color = if (ok) SuccessGreen else EmergencyRed,
          fontWeight = FontWeight.SemiBold,
          modifier = Modifier.padding(10.dp)
        )
      }
    }

    if (isLabPartner) {
      Row(verticalAlignment = Alignment.CenterVertically) {
        Icon(Icons.Filled.Biotech, contentDescription = null, tint = TealPrimary, modifier = Modifier.size(18.dp))
        Spacer(modifier = Modifier.width(6.dp))
        Text(
          text = if (isHindi)
            "7. पैथोलॉजी लैब पार्टनर ऑपरेशन डैशबोर्ड (सैंपल ट्रैकिंग एवं रिपोर्ट अपलोड)"
          else
            "7. Pathology Lab Partner Operations Dashboard (Sample Tracking & Report Upload)",
          fontWeight = FontWeight.Bold,
          fontSize = 13.sp,
          color = TextDark
        )
      }

      // 7.1 Lab Operational Statistics Grid
      Surface(
        shape = RoundedCornerShape(12.dp),
        color = SurfaceBackground,
        border = BorderStroke(1.dp, BorderMuted),
        modifier = Modifier.fillMaxWidth().testTag("partner_lab_dashboard_stats_card")
      ) {
        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
          Text(
            text = if (isHindi) "लैब बुकिंग एवं सैंपल सारांश" else "Lab Bookings & Sample Lifecycle Summary",
            fontWeight = FontWeight.Bold,
            fontSize = 12.sp,
            color = TealDark
          )
          Text(
            text = if (isHindi)
              "कुल: ${dashboardSummary.totalBookings} • नई (CONFIRMED): ${dashboardSummary.newBookingsCount} • स्वीकृत: ${dashboardSummary.acceptedBookingsCount} • प्रगति में: ${dashboardSummary.inProgressBookingsCount} • पूर्ण: ${dashboardSummary.completedBookingsCount}"
            else
              "Total: ${dashboardSummary.totalBookings} • New (CONFIRMED): ${dashboardSummary.newBookingsCount} • Accepted: ${dashboardSummary.acceptedBookingsCount} • In Progress: ${dashboardSummary.inProgressBookingsCount} • Completed: ${dashboardSummary.completedBookingsCount}",
            fontSize = 11.sp,
            color = TextDark
          )
          Text(
            text = if (isHindi)
              "लैब प्रोसेसिंग में सैंपल: ${dashboardSummary.samplesInProcessingCount} • रिपोर्ट तैयार (REPORT_READY): ${dashboardSummary.reportsReadyCount} • पुनः सैंपल/अस्वीकृत: ${dashboardSummary.recollectionOrRejectedCount}"
            else
              "Samples in Processing: ${dashboardSummary.samplesInProcessingCount} • Reports Ready: ${dashboardSummary.reportsReadyCount} • Recollection/Rejected: ${dashboardSummary.recollectionOrRejectedCount}",
            fontSize = 11.sp,
            color = TealDark,
            fontWeight = FontWeight.SemiBold
          )
          Text(
            text = if (isHindi)
              "UPI VPA पेआउट सारांश: सत्यापित UPI: ${payoutSummary.verifiedUpiVpaMasked ?: "लंबित"} • केवल UPI ID ली जाती है (बैंक खाता, IFSC, UPI PIN या OTP कभी न दें)।"
            else
              "UPI VPA Payout Summary: Verified UPI: ${payoutSummary.verifiedUpiVpaMasked ?: "Pending"} • Strictly UPI VPA only (never enter Bank Account, IFSC, UPI PIN, or OTP).",
            fontSize = 11.sp,
            color = TextMuted
          )
        }
      }

      // 7.2 Search & Status Filters
      OutlinedTextField(
        value = searchQuery,
        onValueChange = { searchQuery = it },
        label = {
          Text(
            if (isHindi) "बुकिंग ID, मरीज का नाम/कोड या सैंपल बारकोड खोजें" else "Search Booking ID, Patient Name/Code, or Sample Barcode",
            fontSize = 11.sp
          )
        },
        leadingIcon = { Icon(Icons.Filled.Search, contentDescription = null) },
        singleLine = true,
        modifier = Modifier.fillMaxWidth().testTag("partner_lab_search_input")
      )

      Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(4.dp)
      ) {
        val statusFilters = listOf(
          "" to (if (isHindi) "सभी" else "All"),
          "CONFIRMED" to "Confirmed",
          "PARTNER_ACCEPTED" to "Accepted",
          "IN_PROGRESS" to "In Progress",
          "COMPLETED" to "Completed"
        )
        statusFilters.forEach { (code, label) ->
          FilterChip(
            selected = bookingStatusFilter == code,
            onClick = { bookingStatusFilter = code },
            label = { Text(label, fontSize = 10.sp) },
            modifier = Modifier.testTag("partner_lab_status_filter_${code.ifEmpty { "ALL" }}")
          )
        }
      }

      if (eligibleBookings.isEmpty()) {
        Text(
          text = if (isHindi)
            "सैंपल ट्रैकिंग या रिपोर्ट अपलोड के लिए कोई पात्र बुकिंग (CONFIRMED / PARTNER_ACCEPTED / IN_PROGRESS / COMPLETED) उपलब्ध नहीं है।"
          else
            "No eligible bookings (CONFIRMED, PARTNER_ACCEPTED, IN_PROGRESS, COMPLETED) available for sample tracking or lab report upload.",
          fontSize = 12.sp,
          color = TextMuted
        )
      } else {
        eligibleBookings.take(6).forEach { b ->
          FilterChip(
            selected = selectedBookingId == b.bookingId,
            onClick = { selectedBookingId = b.bookingId },
            label = {
              val sampleBadge = b.latestSampleStatus ?: "UNREGISTERED"
              Text(
                "${b.patientFullName} (${b.patientCode}) • ${b.serviceTitle} • [$sampleBadge]",
                fontSize = 11.sp
              )
            },
            modifier = Modifier
              .fillMaxWidth()
              .testTag("partner_lab_booking_chip_${b.bookingId}")
          )
        }

        // 7.3 Sample Barcode & 6-Stage Sample Lifecycle Tracking Form
        Surface(
          shape = RoundedCornerShape(12.dp),
          color = SurfaceBackground,
          border = BorderStroke(1.dp, BorderMuted),
          modifier = Modifier.fillMaxWidth().testTag("partner_lab_sample_tracking_card")
        ) {
          Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
              Icon(Icons.Filled.QrCodeScanner, contentDescription = null, tint = TealPrimary, modifier = Modifier.size(16.dp))
              Spacer(modifier = Modifier.width(6.dp))
              Text(
                text = if (isHindi)
                  "सैंपल बारकोड एवं 6-चरणीय सैंपल स्थिति (Sample Lifecycle)"
                else
                  "Sample Barcode & 6-Stage Sample Lifecycle Tracking",
                fontWeight = FontWeight.Bold,
                fontSize = 12.sp,
                color = TealDark
              )
            }

            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
              OutlinedTextField(
                value = sampleBarcode,
                onValueChange = { sampleBarcode = it.uppercase() },
                label = { Text(if (isHindi) "यूनिक सैंपल बारकोड *" else "Unique Sample Barcode *", fontSize = 11.sp) },
                singleLine = true,
                modifier = Modifier.weight(1f).testTag("partner_lab_sample_barcode_input")
              )
              OutlinedTextField(
                value = collectorName,
                onValueChange = { collectorName = it },
                label = { Text(if (isHindi) "सैंपल कलेक्टर" else "Phlebotomist", fontSize = 11.sp) },
                singleLine = true,
                modifier = Modifier.weight(1f).testTag("partner_lab_collector_name_input")
              )
            }

            OutlinedTextField(
              value = collectorPhone,
              onValueChange = { collectorPhone = it.filter(Char::isDigit).take(10) },
              label = { Text(if (isHindi) "कलेक्टर मोबाइल नंबर (10 अंक)" else "Collector Mobile (10 digits)", fontSize = 11.sp) },
              singleLine = true,
              modifier = Modifier.fillMaxWidth().testTag("partner_lab_collector_phone_input")
            )

            // Sample Type Selection
            Text(
              text = if (isHindi) "सैंपल का प्रकार:" else "Sample Type:",
              fontSize = 11.sp,
              fontWeight = FontWeight.SemiBold,
              color = TextDark
            )
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp), modifier = Modifier.fillMaxWidth()) {
              listOf("BLOOD", "URINE", "SWAB", "STOOL", "SPUTUM", "OTHER").forEach { typeCode ->
                FilterChip(
                  selected = sampleType == typeCode,
                  onClick = { sampleType = typeCode },
                  label = { Text(typeCode, fontSize = 10.sp) },
                  modifier = Modifier.testTag("partner_lab_sample_type_$typeCode")
                )
              }
            }

            // 6-Stage Sample Status Selection
            Text(
              text = if (isHindi) "सैंपल स्थिति चुनें (6 चरण):" else "Select Sample Lifecycle Stage:",
              fontSize = 11.sp,
              fontWeight = FontWeight.SemiBold,
              color = TextDark
            )
            val lifecycleStages = listOf(
              "SAMPLE_COLLECTED" to (if (isHindi) "1. सैंपल लिया गया" else "1. Collected"),
              "RECEIVED_AT_LAB" to (if (isHindi) "2. लैब में प्राप्त" else "2. Received at Lab"),
              "PROCESSING" to (if (isHindi) "3. जांच प्रक्रिया में" else "3. Processing"),
              "REPORT_READY" to (if (isHindi) "4. रिपोर्ट तैयार" else "4. Report Ready"),
              "RECOLLECTION_REQUIRED" to (if (isHindi) "5. पुनः सैंपल आवश्यक" else "5. Recollection"),
              "REJECTED" to (if (isHindi) "6. सैंपल अस्वीकृत" else "6. Rejected")
            )
            if (!canUpdateSample) {
              Text(
                text = if (isHindi) "यह सैंपल स्थिति अंतिम है। रिपोर्ट सुधारने के लिए रिपोर्ट रिप्लेसमेंट विकल्प इस्तेमाल करें।" else "This sample is in a final state. Use the report replacement option to correct an uploaded report.",
                fontSize = 11.sp,
                color = TextMuted
              )
            }
            lifecycleStages.filter { it.first in allowedSampleStatuses }.chunked(2).forEach { pairRow ->
              Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
                pairRow.forEach { (stageCode, stageLabel) ->
                  FilterChip(
                    selected = sampleStatus == stageCode,
                    onClick = { sampleStatus = stageCode },
                    label = { Text(stageLabel, fontSize = 10.sp) },
                    modifier = Modifier.weight(1f).testTag("partner_lab_sample_stage_$stageCode")
                  )
                }
              }
            }

            val requiresReason = sampleStatus == "RECOLLECTION_REQUIRED" || sampleStatus == "REJECTED"
            if (requiresReason) {
              OutlinedTextField(
                value = sampleReason,
                onValueChange = { sampleReason = it },
                label = {
                  Text(
                    if (isHindi)
                      "पुनः सैंपल / अस्वीकृति का अनिवार्य कारण (न्यूनतम 5 अक्षर) *"
                    else
                      "Mandatory Reason for Recollection / Rejection (min 5 chars) *",
                    fontSize = 11.sp
                  )
                },
                singleLine = true,
                modifier = Modifier.fillMaxWidth().testTag("partner_lab_sample_reason_input")
              )
            }

            Button(
              onClick = {
                if (selectedBookingId.isBlank() || sampleBarcode.trim().length < 4) {
                  statusBanner = false to (
                    if (isHindi)
                      "कृपया बुकिंग चुनें और वैध यूनिक सैंपल बारकोड दर्ज करें।"
                    else
                      "Please select a booking and enter a valid unique sample barcode."
                    )
                  return@Button
                }
                if (requiresReason && sampleReason.trim().length < 5) {
                  statusBanner = false to (
                    if (isHindi)
                      "पुनः सैंपल या अस्वीकृत स्थिति के लिए कारण दर्ज करना अनिवार्य है (न्यूनतम 5 अक्षर)।"
                    else
                      "A reason (min 5 chars) is mandatory when setting status to RECOLLECTION_REQUIRED or REJECTED."
                    )
                  return@Button
                }
                isSubmitting = true
                coroutineScope.launch {
                  val res = repository.updateLabSampleStatus(
                    bookingId = selectedBookingId,
                    sampleType = sampleType,
                    sampleBarcode = sampleBarcode,
                    status = sampleStatus,
                    reason = sampleReason.takeIf { it.isNotBlank() },
                    collectionMode = if (selectedBooking?.deliveryMode == "CLINIC_OR_FACILITY") "LAB_WALK_IN" else "HOME_COLLECTION",
                    collectorName = collectorName.takeIf { it.isNotBlank() },
                    collectorPhone = collectorPhone.takeIf { it.length == 10 },
                    notes = sampleNotes.takeIf { it.isNotBlank() }
                  )
                  isSubmitting = false
                  when (res) {
                    is BackendApiResult.Success -> {
                      statusBanner = true to (
                        if (isHindi)
                          "सैंपल की स्थिति ${labSampleStatusLabel(res.data.status, true)} अपडेट की गई (${res.data.sampleBarcode})"
                        else
                          "Sample status updated to ${labSampleStatusLabel(res.data.status, false)} (${res.data.sampleBarcode})"
                        )
                      refreshPartnerClinicalRecords()
                    }
                    is BackendApiResult.ApiError -> {
                      statusBanner = false to (if (isHindi) res.messageHi else res.messageEn)
                    }
                    is BackendApiResult.ValidationError -> {
                      statusBanner = false to (if (isHindi) res.messageHi else res.messageEn)
                    }
                    else -> Unit
                  }
                }
              },
              enabled = !isSubmitting && canUpdateSample,
              colors = ButtonDefaults.buttonColors(containerColor = StaffNavy),
              modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
                .testTag("partner_update_sample_status_btn")
            ) {
              Text(
                text = if (isHindi) "सैंपल स्थिति एवं बारकोड अपडेट करें" else "Update Sample Status & Barcode",
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = Color.White
              )
            }

            // Timestamped Event History Timeline
            val history = selectedBooking?.sampleTracking?.eventHistory.orEmpty()
            if (history.isNotEmpty()) {
              Text(
                text = if (isHindi) "सैंपल टाइमस्टैम्प इतिहास:" else "Sample Lifecycle Event History:",
                fontSize = 11.sp,
                fontWeight = FontWeight.Bold,
                color = TealDark
              )
              history.takeLast(5).forEach { ev ->
                Text(
                  text = "• ${labSampleStatusLabel(ev.status, isHindi)} (${ev.barcode} • ${labSampleTypeLabel(ev.sampleType, isHindi)}) — ${ev.timestamp.take(19).replace('T', ' ')}" +
                    (ev.reason?.let { " | Reason: $it" } ?: ""),
                  fontSize = 10.sp,
                  color = TextDark
                )
              }
            }
          }
        }

        // 7.4 Verified Lab Report Upload Form
        OutlinedTextField(
          value = reportTitle,
          onValueChange = { reportTitle = it },
          label = { Text(if (isHindi) "लैब रिपोर्ट का शीर्षक *" else "Lab Report Title *", fontSize = 12.sp) },
          singleLine = true,
          modifier = Modifier.fillMaxWidth().testTag("partner_lab_report_title_input")
        )

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
          OutlinedTextField(
            value = doctorName,
            onValueChange = { doctorName = it },
            label = { Text(if (isHindi) "पैथोलॉजिस्ट का नाम" else "Pathologist Name", fontSize = 12.sp) },
            singleLine = true,
            modifier = Modifier.weight(1f)
          )
          OutlinedTextField(
            value = reportDate,
            onValueChange = { reportDate = it },
            label = { Text(if (isHindi) "रिपोर्ट तिथि *" else "Report Date *", fontSize = 12.sp) },
            singleLine = true,
            modifier = Modifier.weight(1f)
          )
        }

        Row(verticalAlignment = Alignment.CenterVertically) {
          Checkbox(
            checked = replaceExistingReport,
            onCheckedChange = { replaceExistingReport = it },
            modifier = Modifier.testTag("partner_replace_existing_report_checkbox")
          )
          Text(
            text = if (isHindi)
              "यदि इसी बुकिंग/शीर्षक की रिपोर्ट पहले से मौजूद है, तो उसे संशोधित रिपोर्ट से बदलें (Replace Existing)"
            else
              "Replace existing report for this booking if already uploaded (Duplicate Protection Override)",
            fontSize = 11.sp,
            color = TextDark
          )
        }

        OutlinedButton(
          onClick = {
            labFilePicker.launch(arrayOf("application/pdf", "image/png", "image/jpeg"))
          },
          shape = RoundedCornerShape(10.dp),
          border = BorderStroke(1.dp, TealPrimary),
          modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp)
            .testTag("partner_pick_lab_report_file_btn")
        ) {
          Icon(Icons.Filled.AttachFile, contentDescription = null, tint = TealPrimary)
          Spacer(modifier = Modifier.width(6.dp))
          Text(
            text = if (pickedFileName.isNotBlank())
              pickedFileName
            else if (isHindi)
              "लैब रिपोर्ट PDF / छवि चुनें (अधिकतम 10 MB)"
            else
              "Choose Lab Report PDF / Image (Max 10 MB)",
            fontSize = 12.sp
          )
        }

        Button(
          onClick = {
            if (selectedBookingId.isBlank() || reportTitle.isBlank() || pickedFileBase64.isBlank()) {
              statusBanner = false to (
                if (isHindi)
                  "कृपया बुकिंग, शीर्षक और वैध रिपोर्ट फ़ाइल चुनें।"
                else
                  "Please select a booking, enter report title, and choose a report file."
                )
              return@Button
            }
            isSubmitting = true
            coroutineScope.launch {
              val res = repository.uploadLabReport(
                bookingId = selectedBookingId,
                title = reportTitle,
                doctorName = doctorName,
                reportDate = reportDate,
                notes = reportNotes,
                fileName = pickedFileName,
                mimeType = pickedMimeType,
                fileContentBase64 = pickedFileBase64,
                sampleBarcode = sampleBarcode.takeIf { it.isNotBlank() },
                sampleType = sampleType.takeIf { it.isNotBlank() },
                replaceExisting = replaceExistingReport
              )
              isSubmitting = false
              when (res) {
                is BackendApiResult.Success -> {
                  reportTitle = ""
                  pickedFileName = ""
                  pickedFileBase64 = ""
                  replaceExistingReport = false
                  statusBanner = true to (
                    if (isHindi)
                      "लैब रिपोर्ट मरीज के निजी Google Drive वॉल्ट में अपलोड हो गई है और सैंपल स्थिति REPORT_READY हो गई है।"
                    else
                      "Lab report uploaded to patient's private Google Drive vault and sample status transitioned to REPORT_READY."
                    )
                  refreshPartnerClinicalRecords()
                }
                is BackendApiResult.ApiError -> {
                  statusBanner = false to (if (isHindi) res.messageHi else res.messageEn)
                }
                is BackendApiResult.ValidationError -> {
                  statusBanner = false to (if (isHindi) res.messageHi else res.messageEn)
                }
                else -> {
                  statusBanner = false to (
                    if (isHindi)
                      "रिपोर्ट अपलोड नहीं हो सकी। कृपया इंटरनेट कनेक्शन जाँचकर दोबारा प्रयास करें।"
                    else
                      "The report could not be uploaded. Check your connection and try again."
                  )
                }
              }
            }
          },
          enabled = !isSubmitting,
          colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
          modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp)
            .testTag("partner_submit_lab_report_btn")
        ) {
          Text(
            if (isHindi) "मरीज के खाते में लैब रिपोर्ट अपलोड करें (REPORT_READY)" else "Upload Lab Report to Patient Account (REPORT_READY)",
            fontSize = 12.sp,
            fontWeight = FontWeight.Bold
          )
        }
      }
    }

    // Shared Records with this Provider / Doctor
    Text(
      text = if (isHindi)
        "मरीजों द्वारा आपके साथ साझा किए गए मेडिकल रिकॉर्ड (${sharedRecords.size})"
      else
        "Patient Medical Records Shared with You (${sharedRecords.size})",
      fontWeight = FontWeight.Bold,
      fontSize = 13.sp,
      color = TextDark
    )
    if (sharedRecords.isEmpty()) {
      Text(
        text = if (isHindi)
          "वर्तमान में किसी मरीज द्वारा आपके साथ कोई सक्रिय रिपोर्ट साझा नहीं की गई है।"
        else
          "No active patient medical records are currently shared with your provider account.",
        fontSize = 12.sp,
        color = TextMuted
      )
    } else {
      sharedRecords.forEach { item ->
        Surface(
          shape = RoundedCornerShape(10.dp),
          color = SurfaceBackground,
          border = BorderStroke(1.dp, BorderMuted),
          modifier = Modifier
            .fillMaxWidth()
            .testTag("partner_shared_record_row_${item.shareId}")
        ) {
          Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(
              text = "${item.title} (${item.category})",
              fontWeight = FontWeight.Bold,
              fontSize = 13.sp,
              color = TextDark
            )
            Text(
              text = if (isHindi)
                "मरीज: ${item.patientFullName} (${item.patientCode}) • उद्देश्य: ${item.purpose}\nसमाप्ति: ${item.expiresAt.take(16)}"
              else
                "Patient: ${item.patientFullName} (${item.patientCode}) • Purpose: ${item.purpose}\nExpires: ${item.expiresAt.take(16)}",
              fontSize = 11.sp,
              color = TextDark
            )
            Button(
              onClick = {
                isSubmitting = true
                coroutineScope.launch {
                  val res = repository.downloadSharedWithMeAsProvider(item.shareId)
                  isSubmitting = false
                  if (res is BackendApiResult.Success) {
                    statusBanner = true to (
                      if (isHindi)
                        "साझा रिपोर्ट डाउनलोड की गई (ऑडिट लॉग दर्ज): ${res.data.fileName}"
                      else
                        "Shared report downloaded (audit log recorded): ${res.data.fileName}"
                      )
                    refreshPartnerClinicalRecords()
                  } else if (res is BackendApiResult.ApiError) {
                    statusBanner = false to (if (isHindi) res.messageHi else res.messageEn)
                  }
                }
              },
              enabled = !isSubmitting,
              colors = ButtonDefaults.buttonColors(containerColor = StaffNavy),
              modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
                .testTag("partner_download_shared_record_btn_${item.shareId}")
            ) {
              Text(
                if (isHindi) "साझा रिपोर्ट डाउनलोड करें (Audited)" else "Download Shared Report (Audited)",
                fontSize = 12.sp,
                color = Color.White
              )
            }
          }
        }
      }
    }
  }
}
