package com.example.ui.components

import android.content.Context
import java.io.ByteArrayOutputStream
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenu
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.example.data.remote.BackendApiResult
import com.example.data.remote.BackendLabWorkflowRepository
import com.example.data.remote.NityaAyuBackendClient
import com.example.data.remote.RemoteLabEligibleBookingDto
import kotlinx.coroutines.launch
import java.time.LocalDate

private const val MAX_LAB_REPORT_BYTES = 10 * 1024 * 1024

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LabSampleTrackingSection(
  isHindi: Boolean,
  backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance,
  onSessionExpired: () -> Unit = {}
) {
  val context = LocalContext.current
  val scope = rememberCoroutineScope()
  val repository = remember(backendClient) { BackendLabWorkflowRepository(backendClient) }
  var bookings by remember { mutableStateOf<List<RemoteLabEligibleBookingDto>>(emptyList()) }
  var isLoading by remember { mutableStateOf(false) }
  var busyBookingId by remember { mutableStateOf<String?>(null) }
  var errorMessage by remember { mutableStateOf<String?>(null) }
  var successMessage by remember { mutableStateOf<String?>(null) }
  var sampleTypes by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
  var collectorNames by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
  var collectorMobiles by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
  var collectorAddresses by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
  var reportTitles by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
  var selectedReportUris by remember { mutableStateOf<Map<String, Uri>>(emptyMap()) }
  var selectedReportNames by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
  var selectedReportMimes by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
  var expandedBookingId by remember { mutableStateOf<String?>(null) }

  fun refresh() {
    scope.launch {
      isLoading = true
      errorMessage = null
      when (val result = repository.getEligibleBookings()) {
        is BackendApiResult.Success -> bookings = result.data
        is BackendApiResult.Unauthorized -> {
          errorMessage = if (isHindi) result.messageHi else result.messageEn
          onSessionExpired()
        }
        is BackendApiResult.ValidationError -> errorMessage = if (isHindi) result.messageHi else result.messageEn
        is BackendApiResult.ApiError -> errorMessage = if (isHindi) result.messageHi else result.messageEn
        is BackendApiResult.NetworkError -> errorMessage = if (isHindi) result.messageHi else result.messageEn
        is BackendApiResult.OfflineMode -> errorMessage = if (isHindi) result.messageHi else result.messageEn
        else -> errorMessage = if (isHindi) "बुकिंग लोड नहीं हो सकी।" else "Could not load lab bookings."
      }
      isLoading = false
    }
  }

  LaunchedEffect(backendClient) { refresh() }

  val reportPicker = rememberLauncherForActivityResult(
    contract = ActivityResultContracts.OpenDocument()
  ) { uri ->
    val bookingId = expandedBookingId
    if (uri != null && bookingId != null) {
      runCatching { context.contentResolver.takePersistableUriPermission(uri, android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION) }
      selectedReportUris = selectedReportUris + (bookingId to uri)
      selectedReportNames = selectedReportNames + (bookingId to (queryDisplayName(context, uri) ?: "lab-report"))
      selectedReportMimes = selectedReportMimes + (bookingId to (context.contentResolver.getType(uri) ?: ""))
    }
  }

  Card(
    modifier = Modifier.fillMaxWidth().padding(top = 12.dp),
    shape = RoundedCornerShape(12.dp),
    colors = CardDefaults.cardColors()
  ) {
    Column(
      modifier = Modifier.fillMaxWidth().padding(14.dp),
      verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
      Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Column(modifier = Modifier.weight(1f)) {
          Text(if (isHindi) "लैब सैंपल और रिपोर्ट" else "Lab Samples & Reports", fontWeight = FontWeight.Bold)
          Text(
            if (isHindi) "मरीज की बुकिंग से सैंपल और रिपोर्ट तक" else "Follow each assigned booking through sample collection and report upload",
          )
        }
        TextButton(onClick = { refresh() }, enabled = !isLoading) {
          Text(if (isHindi) "रिफ्रेश" else "Refresh")
        }
      }

      errorMessage?.let { Text(it) }
      successMessage?.let { Text(it) }
      if (isLoading) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
          CircularProgressIndicator()
          Text(if (isHindi) "बुकिंग लोड हो रही हैं..." else "Loading bookings...")
        }
      } else if (bookings.isEmpty()) {
        Text(if (isHindi) "अभी कोई योग्य लैब बुकिंग नहीं है।" else "No eligible lab bookings.")
      } else {
        bookings.forEach { booking ->
          val nextStatus = when (booking.sampleStatus) {
            "PENDING_COLLECTION" -> "SAMPLE_COLLECTED"
            "SAMPLE_COLLECTED" -> "RECEIVED_AT_LAB"
            "RECEIVED_AT_LAB" -> "PROCESSING"
            "RECOLLECTION_REQUIRED" -> "SAMPLE_COLLECTED"
            else -> null
          }
          val collectionMode = if (booking.deliveryMode == "CLINIC_OR_FACILITY") "LAB_WALK_IN" else "HOME_COLLECTION"
          val selectedType = sampleTypes[booking.bookingId] ?: booking.sampleType.orEmpty()
          val isExpanded = expandedBookingId == booking.bookingId

          Card(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(10.dp),
            colors = CardDefaults.cardColors(containerColor = androidx.compose.material3.MaterialTheme.colorScheme.surfaceVariant)
          ) {
            Column(
              modifier = Modifier.fillMaxWidth().padding(12.dp),
              verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
              Text(booking.patientFullName + " • " + booking.patientCode, fontWeight = FontWeight.Bold)
              Text((if (isHindi) "सेवा: " else "Service: ") + booking.serviceTitle)
              Text((if (isHindi) "बुकिंग: " else "Booking: ") + booking.bookingStatus + " • " + booking.sampleStatus)
              booking.sampleBarcode?.let { Text((if (isHindi) "बारकोड: " else "Barcode: ") + it) }
              Text(
                (if (isHindi) "माध्यम: " else "Collection: ") +
                  if (collectionMode == "LAB_WALK_IN") (if (isHindi) "लैब विज़िट" else "Lab visit") else (if (isHindi) "होम कलेक्शन" else "Home collection")
              )
              if (collectionMode == "HOME_COLLECTION") {
                Text(
                  listOfNotNull(booking.patientMobile, booking.patientCity, booking.patientPincode, booking.serviceAddressLine)
                    .filter { it.isNotBlank() }.joinToString(" • ")
                )
              }

              if (nextStatus == "SAMPLE_COLLECTED") {
                var typeExpanded by remember(booking.bookingId) { mutableStateOf(false) }
                ExposedDropdownMenuBox(
                  expanded = typeExpanded,
                  onExpandedChange = { typeExpanded = !typeExpanded }
                ) {
                  OutlinedTextField(
                    value = selectedType,
                    onValueChange = {},
                    readOnly = true,
                    label = { Text(if (isHindi) "सैंपल का प्रकार" else "Sample type") },
                    trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = typeExpanded) },
                    modifier = Modifier.fillMaxWidth().menuAnchor()
                  )
                  ExposedDropdownMenu(expanded = typeExpanded, onDismissRequest = { typeExpanded = false }) {
                    listOf("BLOOD", "URINE", "SWAB", "STOOL", "SPUTUM", "BIOPSY", "OTHER").forEach { type ->
                      DropdownMenuItem(
                        text = { Text(type) },
                        onClick = {
                          sampleTypes = sampleTypes + (booking.bookingId to type)
                          typeExpanded = false
                        }
                      )
                    }
                  }
                }
                if (collectionMode == "HOME_COLLECTION") {
                  OutlinedTextField(
                    value = collectorNames[booking.bookingId].orEmpty(),
                    onValueChange = { collectorNames = collectorNames + (booking.bookingId to it) },
                    label = { Text(if (isHindi) "कलेक्टर का नाम" else "Collector name") },
                    modifier = Modifier.fillMaxWidth()
                  )
                  OutlinedTextField(
                    value = collectorMobiles[booking.bookingId].orEmpty(),
                    onValueChange = { collectorMobiles = collectorMobiles + (booking.bookingId to it.filter(Char::isDigit).take(10)) },
                    label = { Text(if (isHindi) "कलेक्टर मोबाइल" else "Collector mobile") },
                    modifier = Modifier.fillMaxWidth()
                  )
                  OutlinedTextField(
                    value = collectorAddresses[booking.bookingId] ?: booking.serviceAddressLine.orEmpty(),
                    onValueChange = { collectorAddresses = collectorAddresses + (booking.bookingId to it) },
                    label = { Text(if (isHindi) "पूरा कलेक्शन पता" else "Full collection address") },
                    modifier = Modifier.fillMaxWidth()
                  )
                }
              }

              if (nextStatus != null && booking.bookingStatus == "IN_PROGRESS") {
                Button(
                  onClick = {
                    if (nextStatus == "SAMPLE_COLLECTED" && selectedType.isBlank()) {
                      errorMessage = if (isHindi) "पहले सैंपल का प्रकार चुनें।" else "Choose the sample type first."
                      return@Button
                    }
                    if (nextStatus == "SAMPLE_COLLECTED" && collectionMode == "HOME_COLLECTION") {
                      val mobile = collectorMobiles[booking.bookingId].orEmpty()
                      if (collectorNames[booking.bookingId].orEmpty().trim().length < 2 ||
                        !Regex("^[6-9][0-9]{9}$").matches(mobile) ||
                        (collectorAddresses[booking.bookingId] ?: booking.serviceAddressLine.orEmpty()).trim().length < 5
                      ) {
                        errorMessage = if (isHindi) "कलेक्टर का नाम, सही मोबाइल और पूरा पता भरें।" else "Enter collector name, valid mobile, and full address."
                        return@Button
                      }
                    }
                    scope.launch {
                      busyBookingId = booking.bookingId
                      errorMessage = null
                      successMessage = null
                      when (val result = repository.updateSampleStatus(
                        bookingId = booking.bookingId,
                        status = nextStatus,
                        sampleType = selectedType.takeIf { it.isNotBlank() },
                        collectionMode = collectionMode,
                        collectorName = collectorNames[booking.bookingId],
                        collectorMobile = collectorMobiles[booking.bookingId],
                        collectionAddress = collectorAddresses[booking.bookingId] ?: booking.serviceAddressLine
                      )) {
                        is BackendApiResult.Success -> {
                          successMessage = if (isHindi) "सैंपल की स्थिति सेव हो गई।" else "Sample status saved."
                          refresh()
                        }
                        is BackendApiResult.Unauthorized -> { errorMessage = if (isHindi) result.messageHi else result.messageEn; onSessionExpired() }
                        is BackendApiResult.ValidationError -> errorMessage = if (isHindi) result.messageHi else result.messageEn
                        is BackendApiResult.ApiError -> errorMessage = if (isHindi) result.messageHi else result.messageEn
                        is BackendApiResult.NetworkError -> errorMessage = if (isHindi) result.messageHi else result.messageEn
                        is BackendApiResult.OfflineMode -> errorMessage = if (isHindi) result.messageHi else result.messageEn
                        else -> errorMessage = if (isHindi) "सैंपल अपडेट नहीं हुआ।" else "Sample update failed."
                      }
                      busyBookingId = null
                    }
                  },
                  enabled = busyBookingId != booking.bookingId
                ) {
                  Text(
                    if (busyBookingId == booking.bookingId) (if (isHindi) "सेव हो रहा है..." else "Saving...")
                    else when (nextStatus) {
                      "SAMPLE_COLLECTED" -> if (isHindi) "सैंपल एकत्र दर्ज करें" else "Record collected"
                      "RECEIVED_AT_LAB" -> if (isHindi) "लैब में प्राप्त दर्ज करें" else "Received at lab"
                      else -> if (isHindi) "जाँच शुरू करें" else "Start processing"
                    }
                  )
                }
              }

              if (booking.sampleStatus == "PROCESSING") {
                OutlinedTextField(
                  value = reportTitles[booking.bookingId] ?: (if (isHindi) "लैब रिपोर्ट" else "Lab report"),
                  onValueChange = { reportTitles = reportTitles + (booking.bookingId to it) },
                  label = { Text(if (isHindi) "रिपोर्ट का नाम" else "Report title") },
                  modifier = Modifier.fillMaxWidth()
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                  OutlinedButton(onClick = {
                    expandedBookingId = booking.bookingId
                    reportPicker.launch(arrayOf("application/pdf", "image/png", "image/jpeg"))
                  }) {
                    Text(if (isHindi) "रिपोर्ट फ़ाइल चुनें" else "Choose report file")
                  }
                  selectedReportNames[booking.bookingId]?.let { Text(it) }
                }
                Button(
                  onClick = {
                    val uri = selectedReportUris[booking.bookingId]
                    val mime = selectedReportMimes[booking.bookingId].orEmpty()
                    val title = reportTitles[booking.bookingId]?.trim().orEmpty().ifBlank { "Lab report" }
                    if (uri == null || mime !in setOf("application/pdf", "image/png", "image/jpeg")) {
                      errorMessage = if (isHindi) "PDF, PNG या JPEG रिपोर्ट फ़ाइल चुनें।" else "Choose a PDF, PNG, or JPEG report."
                      return@Button
                    }
                    scope.launch {
                      busyBookingId = booking.bookingId
                      errorMessage = null
                      try {
                        val bytes = readReportBytesBounded(context, uri)
                        val encoded = Base64.encodeToString(bytes, Base64.NO_WRAP)
                        when (val result = repository.uploadLabReport(
                          bookingId = booking.bookingId,
                          title = title,
                          reportDate = LocalDate.now().toString(),
                          fileName = selectedReportNames[booking.bookingId] ?: "lab-report",
                          mimeType = mime,
                          fileContentBase64 = encoded
                        )) {
                          is BackendApiResult.Success -> {
                            successMessage = if (isHindi) "रिपोर्ट सुरक्षित अपलोड हुई और सैंपल रिपोर्ट-तैयार हो गया।" else "Report uploaded securely and sample marked report-ready."
                            selectedReportUris = selectedReportUris - booking.bookingId
                            selectedReportNames = selectedReportNames - booking.bookingId
                            selectedReportMimes = selectedReportMimes - booking.bookingId
                            refresh()
                          }
                          is BackendApiResult.Unauthorized -> { errorMessage = if (isHindi) result.messageHi else result.messageEn; onSessionExpired() }
                          is BackendApiResult.ValidationError -> errorMessage = if (isHindi) result.messageHi else result.messageEn
                          is BackendApiResult.ApiError -> errorMessage = if (isHindi) result.messageHi else result.messageEn
                          is BackendApiResult.NetworkError -> errorMessage = if (isHindi) result.messageHi else result.messageEn
                          is BackendApiResult.OfflineMode -> errorMessage = if (isHindi) result.messageHi else result.messageEn
                          else -> errorMessage = if (isHindi) "रिपोर्ट अपलोड नहीं हुई।" else "Report upload failed."
                        }
                      } catch (error: Exception) {
                        errorMessage = error.message ?: if (isHindi) "फ़ाइल पढ़ी नहीं जा सकी।" else "Could not read the file."
                      }
                      busyBookingId = null
                    }
                  },
                  enabled = busyBookingId != booking.bookingId && selectedReportUris.containsKey(booking.bookingId)
                ) {
                  Text(if (isHindi) "रिपोर्ट अपलोड करें" else "Upload report")
                }
              } else if (booking.sampleStatus == "REPORT_READY") {
                Text(if (isHindi) "रिपोर्ट तैयार • अपलोड: " + booking.uploadedReportCount else "Report ready • uploads: " + booking.uploadedReportCount, fontWeight = FontWeight.SemiBold)
              }

              if (booking.sampleStatus == "RECOLLECTION_REQUIRED") {
                Text(if (isHindi) "दोबारा सैंपल लेना आवश्यक है।" else "A new sample collection is required.")
              }
              if (booking.sampleStatus == "REJECTED") {
                Text(if (isHindi) "सैंपल अस्वीकार किया गया।" else "Sample rejected.")
              }
            }
          }
        }
      }
    }
  }
}

private fun queryDisplayName(context: Context, uri: Uri): String? {
  return context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
    if (!cursor.moveToFirst()) return@use null
    val index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
    if (index < 0) null else cursor.getString(index)
  }
}

private fun readReportBytesBounded(context: Context, uri: Uri): ByteArray {
  val input = context.contentResolver.openInputStream(uri)
    ?: throw IllegalStateException("Could not read the selected report.")
  input.use { stream ->
    val output = ByteArrayOutputStream()
    val buffer = ByteArray(8 * 1024)
    var total = 0
    while (true) {
      val count = stream.read(buffer)
      if (count < 0) break
      total += count
      if (total > MAX_LAB_REPORT_BYTES) {
        throw IllegalArgumentException("Report must not exceed 10 MB.")
      }
      output.write(buffer, 0, count)
    }
    if (total == 0) throw IllegalArgumentException("The selected report file is empty.")
    return output.toByteArray()
  }
}
