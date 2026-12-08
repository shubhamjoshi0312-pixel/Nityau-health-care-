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
import com.example.BuildConfig
import com.example.data.remote.*
import com.example.ui.theme.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@Composable
fun PartnerMedicalRecordsSection(
  partnerCategory: String,
  isVerifiedApproved: Boolean,
  isHindi: Boolean,
  backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance
) {
  if (!BuildConfig.ENABLE_MEDICAL_RECORDS || !isVerifiedApproved) return

  val context = LocalContext.current
  val coroutineScope = rememberCoroutineScope()
  val repository = remember(backendClient) { BackendMedicalRecordsRepository(backendClient) }
  val isLabPartner = partnerCategory.equals("LABORATORY", ignoreCase = true)

  var eligibleBookings by remember { mutableStateOf<List<RemoteLabEligibleBooking>>(emptyList()) }
  var uploadedLabReports by remember { mutableStateOf<List<RemoteMedicalDocument>>(emptyList()) }
  var sharedRecords by remember { mutableStateOf<List<RemoteSharedWithProviderRecord>>(emptyList()) }

  var selectedBookingId by remember { mutableStateOf("") }
  var reportTitle by remember { mutableStateOf("") }
  var doctorName by remember { mutableStateOf("") }
  var reportDate by remember {
    mutableStateOf(SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date()))
  }
  var reportNotes by remember { mutableStateOf("") }
  var pickedFileName by remember { mutableStateOf("") }
  var pickedMimeType by remember { mutableStateOf("application/pdf") }
  var pickedFileBase64 by remember { mutableStateOf("") }

  var isSubmitting by remember { mutableStateOf(false) }
  var statusBanner by remember { mutableStateOf<Pair<Boolean, String>?>(null) }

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
        val bRes = repository.listLabEligibleBookings()
        val rRes = repository.listLabUploadedReports()
        if (bRes is BackendApiResult.Success) {
          eligibleBookings = bRes.data
          if (selectedBookingId.isBlank() && bRes.data.isNotEmpty()) {
            selectedBookingId = bRes.data.first().bookingId
          }
        }
        if (rRes is BackendApiResult.Success) {
          uploadedLabReports = rRes.data
        }
      }
    }
  }

  LaunchedEffect(partnerCategory, isVerifiedApproved, backendClient.isBackendConfigured) {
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
            "7. सत्यापित पैथोलॉजी लैब रिपोर्ट अपलोड (बुकिंग-लिंक्ड)"
          else
            "7. Verified Pathology Lab Report Upload (Booking-Linked)",
          fontWeight = FontWeight.Bold,
          fontSize = 13.sp,
          color = TextDark
        )
      }

      if (eligibleBookings.isEmpty()) {
        Text(
          text = if (isHindi)
            "रिपोर्ट अपलोड के लिए कोई पात्र बुकिंग (CONFIRMED / IN_PROGRESS / COMPLETED) उपलब्ध नहीं है।"
          else
            "No eligible bookings (CONFIRMED, IN_PROGRESS, COMPLETED) available for lab report upload.",
          fontSize = 12.sp,
          color = TextMuted
        )
      } else {
        eligibleBookings.take(4).forEach { b ->
          FilterChip(
            selected = selectedBookingId == b.bookingId,
            onClick = { selectedBookingId = b.bookingId },
            label = {
              Text(
                "${b.patientFullName} (${b.patientCode}) • ${b.serviceTitle}",
                fontSize = 11.sp
              )
            },
            modifier = Modifier
              .fillMaxWidth()
              .testTag("partner_lab_booking_chip_${b.bookingId}")
          )
        }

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
                fileContentBase64 = pickedFileBase64
              )
              isSubmitting = false
              when (res) {
                is BackendApiResult.Success -> {
                  reportTitle = ""
                  pickedFileName = ""
                  pickedFileBase64 = ""
                  statusBanner = true to (
                    if (isHindi)
                      "लैब रिपोर्ट मरीज के निजी खाते में अपलोड कर दी गई है।"
                    else
                      "Lab report uploaded to patient's private medical vault."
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
          enabled = !isSubmitting,
          colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
          modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp)
            .testTag("partner_submit_lab_report_btn")
        ) {
          Text(
            if (isHindi) "मरीज के खाते में लैब रिपोर्ट अपलोड करें" else "Upload Lab Report to Patient Account",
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
