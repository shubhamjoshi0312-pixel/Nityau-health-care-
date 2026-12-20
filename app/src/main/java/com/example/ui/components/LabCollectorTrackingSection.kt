package com.example.ui.components

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.net.Uri
import android.os.Bundle
import android.os.Looper
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.data.remote.*
import com.example.ui.theme.CardWhite
import com.example.ui.theme.TealDark
import com.example.ui.theme.TextMuted
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private fun locationPermissionGranted(context: Context): Boolean =
  context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
    context.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED

private fun showMap(context: Context, lat: Double, lon: Double) {
  runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("geo:" + lat + "," + lon + "?q=" + lat + "," + lon))) }
}

@Composable
fun LabCollectorDashboardSection(isHindi: Boolean, backendClient: NityaAyuBackendClient, onSessionExpired: () -> Unit) {
  val context = LocalContext.current
  val repo = remember(backendClient) { BackendLabWorkflowRepository(backendClient) }
  val scope = rememberCoroutineScope()
  var assignments by remember { mutableStateOf<List<RemoteLabCollectorAssignment>>(emptyList()) }
  var patientLocations by remember { mutableStateOf<Map<String, RemoteLabCollectorLocation>>(emptyMap()) }
  var sharingId by remember { mutableStateOf<String?>(null) }
  var permissionTarget by remember { mutableStateOf<String?>(null) }
  var busy by remember { mutableStateOf(false) }
  var error by remember { mutableStateOf<String?>(null) }
  var message by remember { mutableStateOf<String?>(null) }
  var pickupOtpInputs by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
  var specimenBarcodeInputs by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
  var specimenTypeInputs by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
  var availability by remember { mutableStateOf(RemoteLabCollectorAvailability("OFFLINE", emptyList(), 10, null, null, null)) }
  var servicePinCodesText by remember { mutableStateOf("") }
  var etaMinutesText by remember { mutableStateOf("25") }

  suspend fun refresh() {
    when (val result = repo.listMyCollectorAssignments()) {
      is BackendApiResult.Success -> {
        assignments = result.data
        when (val live = repo.getMyCollectorAvailability()) {
          is BackendApiResult.Success -> {
            availability = live.data
            if (servicePinCodesText.isBlank()) servicePinCodesText = live.data.servicePinCodes.joinToString(", ")
            live.data.etaMinutes?.let { if (etaMinutesText == "25") etaMinutesText = it.toString() }
          }
          is BackendApiResult.Unauthorized -> onSessionExpired()
          else -> Unit
        }
        // Restore the server-recorded consent after process recreation so an existing share can be stopped.
        sharingId = result.data.firstOrNull {
          it.collectorLocationConsent && it.status in setOf("ACCEPTED", "EN_ROUTE", "ARRIVED")
        }?.id
        val fresh = mutableMapOf<String, RemoteLabCollectorLocation>()
        result.data.filter { it.status in setOf("ACCEPTED", "EN_ROUTE", "ARRIVED") }.forEach { row ->
          when (val loc = repo.getCollectorPatientPickupLocation(row.id)) {
            is BackendApiResult.Success -> loc.data.location?.let { fresh[row.id] = it }
            is BackendApiResult.Unauthorized -> onSessionExpired()
            else -> Unit
          }
        }
        patientLocations = fresh
        error = null
      }
      is BackendApiResult.Unauthorized -> { onSessionExpired(); error = if (isHindi) "सत्र समाप्त हुआ। फिर लॉगिन करें।" else "Session expired. Sign in again." }
      else -> error = if (isHindi) "नियुक्तियाँ लोड नहीं हुईं।" else "Could not load assignments."
    }
  }

  LaunchedEffect(Unit) {
    while (true) { refresh(); delay(15_000L) }
  }

  LaunchedEffect(Unit) {
    when (val live = repo.getMyCollectorAvailability()) {
      is BackendApiResult.Success -> {
        availability = live.data
        servicePinCodesText = live.data.servicePinCodes.joinToString(", ")
        live.data.etaMinutes?.let { etaMinutesText = it.toString() }
      }
      is BackendApiResult.Unauthorized -> onSessionExpired()
      else -> Unit
    }
  }

  LaunchedEffect(availability.status) {
    if (availability.status in setOf("ONLINE", "BUSY")) {
      while (true) {
        delay(30_000L)
        when (val heartbeat = repo.heartbeatMyCollectorAvailability()) {
          is BackendApiResult.Success -> if (!heartbeat.data) {
            availability = availability.copy(status = "OFFLINE")
            error = if (isHindi) "लाइव उपलब्धता बंद हो गई। दोबारा ऑनलाइन करें।" else "Live availability stopped. Set your status again."
          }
          is BackendApiResult.Unauthorized -> onSessionExpired()
          else -> error = if (isHindi) "लाइव कनेक्शन नहीं मिल रहा। इंटरनेट जाँचें।" else "Live connection lost. Check internet."
        }
      }
    }
  }

  fun saveAvailability(status: String) {
    val pins = servicePinCodesText.split(",").map { it.trim() }.filter { it.isNotBlank() }.distinct()
    if (pins.isEmpty() || pins.any { it.length != 6 || it.first() == '0' || !it.all { digit -> digit.isDigit() } }) {
      error = if (isHindi) "सेवा क्षेत्र के सही 6-अंकीय PIN Code लिखें।" else "Enter valid 6-digit service PIN codes."
      return
    }
    val eta = etaMinutesText.toIntOrNull()
    if (status != "OFFLINE" && (eta == null || eta !in 1..240)) {
      error = if (isHindi) "ETA मिनट सही लिखें।" else "Enter a valid ETA in minutes."
      return
    }
    scope.launch {
      busy = true
      when (val saved = repo.updateMyCollectorAvailability(status, pins, 10, if (status == "OFFLINE") null else eta)) {
        is BackendApiResult.Success -> {
          availability = saved.data
          message = when (status) {
            "ONLINE" -> if (isHindi) "आप ऑनलाइन हैं।" else "You are online."
            "BUSY" -> if (isHindi) "आप व्यस्त हैं।" else "You are busy."
            else -> if (isHindi) "आप ऑफलाइन हैं।" else "You are offline."
          }
          error = null
        }
        is BackendApiResult.Unauthorized -> onSessionExpired()
        else -> error = if (isHindi) "लाइव स्थिति सेव नहीं हुई।" else "Could not save live availability."
      }
      busy = false
    }
  }

  val permissionLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { grants ->
    val granted = grants[Manifest.permission.ACCESS_FINE_LOCATION] == true || grants[Manifest.permission.ACCESS_COARSE_LOCATION] == true
    val id = permissionTarget
    permissionTarget = null
    if (granted && id != null) scope.launch {
      busy = true
      when (val result = repo.setCollectorLocationConsent(id, true)) {
        is BackendApiResult.Success -> { sharingId = id; message = if (isHindi) "GPS sharing चालू है।" else "GPS sharing enabled." }
        is BackendApiResult.Unauthorized -> onSessionExpired()
        else -> error = if (isHindi) "GPS अनुमति सेव नहीं हुई।" else "Could not save GPS consent."
      }
      busy = false
    } else error = if (isHindi) "GPS अनुमति नहीं मिली।" else "Location permission denied."
  }

  DisposableEffect(sharingId) {
    val id = sharingId
    if (id == null || !locationPermissionGranted(context)) return@DisposableEffect onDispose { }
    val manager = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
    val listener = object : LocationListener {
      override fun onLocationChanged(location: Location) {
        scope.launch {
          when (val result = repo.updateCollectorLocation(id, location.latitude, location.longitude, location.accuracy.toDouble())) {
            is BackendApiResult.Unauthorized -> onSessionExpired()
            is BackendApiResult.Success -> Unit
            else -> error = if (isHindi) "GPS अपडेट नहीं हुआ।" else "GPS update failed."
          }
        }
      }
      @Deprecated("Deprecated by Android") override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) = Unit
      override fun onProviderEnabled(provider: String) = Unit
      override fun onProviderDisabled(provider: String) { error = if (isHindi) "डिवाइस GPS बंद है।" else "Device GPS is off." }
    }
    try {
      val provider = if (context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED) LocationManager.GPS_PROVIDER else LocationManager.NETWORK_PROVIDER
      manager.requestLocationUpdates(provider, 12_000L, 0f, listener, Looper.getMainLooper())
    } catch (_: SecurityException) { error = if (isHindi) "GPS अनुमति हट गई।" else "GPS permission was revoked." }
    onDispose { runCatching { manager.removeUpdates(listener) } }
  }

  Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
    Text(if (isHindi) "लैब कलेक्टर कार्य" else "Lab Collector Work", fontWeight = FontWeight.Bold, color = TealDark)
    Text(if (isHindi) "नियुक्ति स्वीकार करें और सैंपल कलेक्शन की स्थिति अपडेट करें।" else "Accept assignments and update sample collection progress.", color = TextMuted)
    error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
    message?.let { Text(it, color = TealDark) }
    Card(modifier = Modifier.fillMaxWidth(), colors = CardDefaults.cardColors(containerColor = CardWhite)) {
      Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(if (isHindi) "मेरी लाइव उपलब्धता" else "My Live Availability", fontWeight = FontWeight.Bold, color = TealDark)
        Text(if (isHindi) "स्थिति: ${availability.status}" else "Status: ${availability.status}", fontWeight = FontWeight.SemiBold)
        OutlinedTextField(
          value = servicePinCodesText,
          onValueChange = { raw -> servicePinCodesText = raw.filter { it.isDigit() || it == ',' }.take(240) },
          label = { Text(if (isHindi) "सेवा क्षेत्र PIN Code (कॉमा से अलग)" else "Service PIN codes (comma separated)") },
          singleLine = true,
          modifier = Modifier.fillMaxWidth()
        )
        OutlinedTextField(
          value = etaMinutesText,
          onValueChange = { raw -> etaMinutesText = raw.filter { it.isDigit() }.take(3) },
          label = { Text(if (isHindi) "ETA मिनट" else "ETA minutes") },
          singleLine = true,
          modifier = Modifier.fillMaxWidth()
        )
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
          Button(enabled = !busy, onClick = { saveAvailability("ONLINE") }) { Text(if (isHindi) "🟢 ऑनलाइन" else "🟢 Online") }
          OutlinedButton(enabled = !busy, onClick = { saveAvailability("BUSY") }) { Text(if (isHindi) "🟡 व्यस्त" else "🟡 Busy") }
          OutlinedButton(enabled = !busy, onClick = { saveAvailability("OFFLINE") }) { Text(if (isHindi) "ऑफलाइन" else "Offline") }
        }
        Text(if (isHindi) "90 सेकंड तक heartbeat न मिलने पर मरीजों को यह स्टाफ ऑफलाइन दिखेगा।" else "If no heartbeat is received for 90 seconds, patients see this staff member as offline.", color = TextMuted)
      }
    }
    if (assignments.isEmpty()) Text(if (isHindi) "अभी कोई नियुक्ति नहीं है।" else "No assignments yet.")
    assignments.forEach { row ->
      Card(modifier = Modifier.fillMaxWidth(), colors = CardDefaults.cardColors(containerColor = CardWhite)) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
          Text((if (isHindi) "बुकिंग " else "Booking ") + row.bookingId.take(8) + " • " + row.status, fontWeight = FontWeight.SemiBold)
          when (row.status) {
            "ASSIGNED" -> Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
              Button(enabled = !busy, onClick = { scope.launch { busy = true; when (val r = repo.respondToCollectorAssignment(row.id, true)) { is BackendApiResult.Success -> { message = if (isHindi) "काम स्वीकार हुआ।" else "Assignment accepted."; refresh() }; is BackendApiResult.Unauthorized -> onSessionExpired(); else -> error = if (isHindi) "स्वीकार नहीं हुआ।" else "Could not accept." }; busy = false } }) { Text(if (isHindi) "स्वीकार करें" else "Accept") }
              OutlinedButton(enabled = !busy, onClick = { scope.launch { busy = true; when (val r = repo.respondToCollectorAssignment(row.id, false)) { is BackendApiResult.Success -> { message = if (isHindi) "नियुक्ति अस्वीकार हुई।" else "Assignment declined."; refresh() }; is BackendApiResult.Unauthorized -> onSessionExpired(); else -> error = if (isHindi) "अस्वीकार नहीं हुआ।" else "Could not decline." }; busy = false } }) { Text(if (isHindi) "अस्वीकार" else "Decline") }
            }
            "SAMPLE_COLLECTED" -> {
              val barcode = specimenBarcodeInputs[row.id] ?: ""
              val specimenType = specimenTypeInputs[row.id] ?: "EDTA"
              Text(if (isHindi) "सैंपल लिया गया। हर वायल का बारकोड अलग से जोड़ें।" else "Sample collected. Link each vial barcode separately.")
              OutlinedTextField(
                value = barcode,
                onValueChange = { raw -> specimenBarcodeInputs = specimenBarcodeInputs + (row.id to raw.filter { ch -> ch in 'A'..'Z' || ch in 'a'..'z' || ch in '0'..'9' || ch == '-' || ch == '_' }.take(64)) },
                label = { Text(if (isHindi) "वायल बारकोड स्कैन करें" else "Scan vial barcode") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
              )
              Row(modifier = Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                listOf("EDTA", "SERUM", "FLUORIDE", "URINE", "OTHER").forEach { type ->
                  FilterChip(
                    selected = specimenType == type,
                    onClick = { specimenTypeInputs = specimenTypeInputs + (row.id to type) },
                    label = { Text(type) }
                  )
                }
              }
              Button(
                enabled = !busy && barcode.length >= 6,
                onClick = {
                  scope.launch {
                    busy = true
                    when (val result = repo.scanCollectorSpecimenBarcode(row.id, barcode, specimenType)) {
                      is BackendApiResult.Success -> {
                        specimenBarcodeInputs = specimenBarcodeInputs + (row.id to "")
                        message = if (isHindi) "बारकोड बुकिंग से सुरक्षित रूप से जुड़ गया। अगला वायल स्कैन करें।" else "Barcode securely linked to booking. Scan the next vial."
                      }
                      is BackendApiResult.Unauthorized -> onSessionExpired()
                      else -> error = if (isHindi) "बारकोड लिंक नहीं हुआ। दोबारा जाँचें।" else "Barcode could not be linked. Check and retry."
                    }
                    busy = false
                  }
                }
              ) { Text(if (isHindi) "बारकोड लिंक करें" else "Link barcode") }
            }
            "ACCEPTED", "EN_ROUTE", "ARRIVED" -> {
              val pickup = patientLocations[row.id]
              if (pickup != null) OutlinedButton(onClick = { showMap(context, pickup.latitude, pickup.longitude) }) { Text(if (isHindi) "मरीज की लोकेशन मैप पर" else "Open patient pickup map") }
              else Text(if (isHindi) "मरीज ने अभी GPS साझा नहीं की।" else "Patient has not shared pickup GPS.", color = TextMuted)
              if (row.status == "ACCEPTED") Button(enabled = !busy, onClick = { scope.launch { busy = true; when (val r = repo.updateCollectorAssignmentStatus(row.id, "EN_ROUTE")) { is BackendApiResult.Success -> { message = if (isHindi) "रास्ते में हैं।" else "Marked en route."; refresh() }; is BackendApiResult.Unauthorized -> onSessionExpired(); else -> error = if (isHindi) "स्थिति अपडेट नहीं हुई।" else "Status update failed." }; busy = false } }) { Text(if (isHindi) "रास्ते में हूँ" else "En route") }
              if (row.status == "EN_ROUTE") Button(enabled = !busy, onClick = { scope.launch { busy = true; when (val r = repo.updateCollectorAssignmentStatus(row.id, "ARRIVED")) { is BackendApiResult.Success -> { message = if (isHindi) "पहुँचने की स्थिति अपडेट हुई।" else "Arrival updated."; refresh() }; is BackendApiResult.Unauthorized -> onSessionExpired(); else -> error = if (isHindi) "स्थिति अपडेट नहीं हुई।" else "Status update failed." }; busy = false } }) { Text(if (isHindi) "पहुँच गया" else "Arrived") }
              if (row.status == "ARRIVED") {
                val pickupCode = pickupOtpInputs[row.id] ?: ""
                OutlinedTextField(
                  value = pickupCode,
                  onValueChange = { raw -> pickupOtpInputs = pickupOtpInputs + (row.id to raw.filter { it.isDigit() }.take(4)) },
                  label = { Text(if (isHindi) "मरीज का 4-अंकीय कोड" else "Patient 4-digit code") },
                  singleLine = true,
                  modifier = Modifier.fillMaxWidth()
                )
                Button(
                  enabled = !busy && pickupCode.length == 4,
                  onClick = {
                    scope.launch {
                      busy = true
                      when (val r = repo.verifyCollectorPickupOtp(row.id, pickupCode)) {
                        is BackendApiResult.Success -> {
                          sharingId = null
                          pickupOtpInputs = pickupOtpInputs + (row.id to "")
                          message = if (isHindi) "कोड सत्यापित। सैंपल कलेक्शन पूरा और GPS बंद।" else "Code verified. Sample collected and GPS stopped."
                          refresh()
                        }
                        is BackendApiResult.Unauthorized -> onSessionExpired()
                        else -> error = if (isHindi) "कोड गलत या समाप्त हो गया। मरीज के ऐप से नया कोड लें।" else "Code is incorrect or expired. Ask the patient to refresh it."
                      }
                      busy = false
                    }
                  }
                ) { Text(if (isHindi) "कोड सत्यापित करें" else "Verify code") }
              }
              if (sharingId == row.id) OutlinedButton(enabled = !busy, onClick = { scope.launch { busy = true; when (val r = repo.setCollectorLocationConsent(row.id, false)) { is BackendApiResult.Success -> { sharingId = null; message = if (isHindi) "GPS sharing बंद हुई।" else "GPS sharing stopped." }; is BackendApiResult.Unauthorized -> onSessionExpired(); else -> error = if (isHindi) "GPS बंद नहीं हुई।" else "Could not stop GPS." }; busy = false } }) { Text(if (isHindi) "GPS बंद करें" else "Stop GPS") }
              else OutlinedButton(enabled = !busy, onClick = { permissionTarget = row.id; permissionLauncher.launch(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)) }) { Text(if (isHindi) "अपनी GPS साझा करें" else "Share my GPS") }
              Text(if (isHindi) "GPS वैकल्पिक है और केवल इस बुकिंग के मरीज को दिखेगी।" else "GPS is optional and visible only to this booking's patient.", color = TextMuted)
            }
            else -> Text(if (isHindi) "यह नियुक्ति बंद है।" else "Assignment closed.")
          }
        }
      }
    }
  }
}

@Composable
fun PatientLabCollectorTrackingCard(bookingId: String, isHindi: Boolean, backendClient: NityaAyuBackendClient, onSessionExpired: () -> Unit) {
  val context = LocalContext.current
  val repo = remember(backendClient) { BackendLabWorkflowRepository(backendClient) }
  val scope = rememberCoroutineScope()
  var tracking by remember(bookingId) { mutableStateOf<RemoteLabCollectorTracking?>(null) }
  var gpsConsent by remember(bookingId) { mutableStateOf(false) }
  var busy by remember(bookingId) { mutableStateOf(false) }
  var error by remember(bookingId) { mutableStateOf<String?>(null) }
  var pickupOtp by remember(bookingId) { mutableStateOf<String?>(null) }
  var pickupOtpIssueAttempted by remember(bookingId) { mutableStateOf(false) }

  suspend fun refresh() {
    when (val result = repo.getPatientCollectorTracking(bookingId)) {
      is BackendApiResult.Success -> {
        tracking = result.data
        gpsConsent = result.data.patientLocationConsent
        if (result.data.status == "ARRIVED" && pickupOtp == null && !pickupOtpIssueAttempted) {
          pickupOtpIssueAttempted = true
          when (val code = repo.issuePatientPickupOtp(bookingId)) {
            is BackendApiResult.Success -> pickupOtp = code.data
            is BackendApiResult.Unauthorized -> onSessionExpired()
            else -> error = if (isHindi) "पिकअप कोड नहीं बन सका। नया कोड बनाने का प्रयास करें।" else "Could not create pickup code. Try generating a new one."
          }
        } else if (result.data.status != "ARRIVED") {
          pickupOtp = null
          pickupOtpIssueAttempted = false
        }
      }
      is BackendApiResult.Unauthorized -> onSessionExpired()
      else -> tracking = null
    }
  }
  LaunchedEffect(bookingId) { while (true) { refresh(); delay(15_000L) } }

  DisposableEffect(gpsConsent) {
    if (!gpsConsent || !locationPermissionGranted(context)) return@DisposableEffect onDispose { }
    val manager = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
    val listener = object : LocationListener {
      override fun onLocationChanged(location: Location) {
        scope.launch {
          when (val result = repo.updatePatientPickupLocation(bookingId, location.latitude, location.longitude, location.accuracy.toDouble())) {
            is BackendApiResult.Unauthorized -> onSessionExpired()
            is BackendApiResult.Success -> error = null
            else -> error = if (isHindi) "आपकी GPS अपडेट नहीं हुई।" else "Your GPS location update failed."
          }
        }
      }
      @Deprecated("Deprecated by Android") override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) = Unit
      override fun onProviderEnabled(provider: String) = Unit
      override fun onProviderDisabled(provider: String) { error = if (isHindi) "डिवाइस GPS बंद है।" else "Device GPS is off." }
    }
    try {
      val provider = if (context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED) LocationManager.GPS_PROVIDER else LocationManager.NETWORK_PROVIDER
      manager.requestLocationUpdates(provider, 12_000L, 0f, listener, Looper.getMainLooper())
    } catch (_: SecurityException) { error = if (isHindi) "GPS अनुमति हट गई।" else "GPS permission was revoked." }
    onDispose { runCatching { manager.removeUpdates(listener) } }
  }

  val permissionLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { grants ->
    val granted = grants[Manifest.permission.ACCESS_FINE_LOCATION] == true || grants[Manifest.permission.ACCESS_COARSE_LOCATION] == true
    if (granted) scope.launch {
      busy = true
      when (val consent = repo.setPatientCollectorLocationConsent(bookingId, true)) {
        is BackendApiResult.Success -> {
          gpsConsent = true
          error = null
        }
        is BackendApiResult.Unauthorized -> onSessionExpired()
        else -> error = if (isHindi) "GPS अनुमति सेव नहीं हुई।" else "Could not save GPS consent."
      }
      busy = false
    } else error = if (isHindi) "GPS अनुमति नहीं मिली।" else "Location permission denied."
  }

  Card(modifier = Modifier.fillMaxWidth(), colors = CardDefaults.cardColors(containerColor = CardWhite)) {
    Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
      Text(if (isHindi) "कलेक्टर की लोकेशन" else "Collector location", fontWeight = FontWeight.SemiBold)
      tracking?.let { t ->
        Text((if (isHindi) "कलेक्टर: " else "Collector: ") + (t.collectorName ?: if (isHindi) "नियुक्त" else "Assigned") + " • " + t.status)
        if (t.status == "ARRIVED") {
          Text(if (isHindi) "कलेक्टर को दिखाने के लिए आपका सुरक्षित पिकअप कोड:" else "Your secure pickup code to show the collector:")
          Text(pickupOtp ?: "••••", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold, color = TealDark)
          OutlinedButton(enabled = !busy, onClick = {
            scope.launch {
              busy = true
              when (val code = repo.issuePatientPickupOtp(bookingId)) {
                is BackendApiResult.Success -> { pickupOtp = code.data; pickupOtpIssueAttempted = true; error = null }
                is BackendApiResult.Unauthorized -> onSessionExpired()
                else -> error = if (isHindi) "नया कोड नहीं बन सका।" else "Could not generate a new code."
              }
              busy = false
            }
          }) { Text(if (isHindi) "नया कोड बनाएँ" else "Generate new code") }
          Text(if (isHindi) "कोड केवल AYUVDWAR ऐप/वेबसाइट में दिखता है; SMS नहीं भेजा जाता।" else "The code is shown only inside AYUVDWAR; no SMS is sent.", color = TextMuted)
        }
        if (t.locationSharing == "LIVE" && t.location != null) {
          Text(if (isHindi) "कलेक्टर की GPS अपडेट है।" else "Collector GPS is live.")
          OutlinedButton(onClick = { showMap(context, t.location.latitude, t.location.longitude) }) { Text(if (isHindi) "मैप पर देखें" else "View on map") }
        } else Text(if (isHindi) "कलेक्टर की GPS अभी उपलब्ध नहीं है।" else "Collector GPS is not available yet.", color = TextMuted)
        if (t.etaMinutes == null) Text(if (isHindi) "ETA अभी उपलब्ध नहीं है।" else "ETA is not available yet.", color = TextMuted)
        if (t.specimens.isNotEmpty()) {
          Text(if (isHindi) "लिंक किए गए सैंपल (${t.specimens.size})" else "Linked specimens (${t.specimens.size})", fontWeight = FontWeight.SemiBold)
          t.specimens.forEach { specimen ->
            Text("${specimen.specimenType} • ${specimen.barcode} • ${specimen.status.replace('_', ' ')}", color = TextMuted, fontSize = 12.sp)
          }
        }
      } ?: Text(if (isHindi) "कलेक्टर नियुक्त होने पर स्थिति यहाँ दिखेगी।" else "Tracking appears after a collector is assigned.")
      error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
      if (gpsConsent) OutlinedButton(enabled = !busy, onClick = { scope.launch { busy = true; when (val r = repo.setPatientCollectorLocationConsent(bookingId, false)) { is BackendApiResult.Success -> { gpsConsent = false; error = null }; is BackendApiResult.Unauthorized -> onSessionExpired(); else -> error = if (isHindi) "GPS sharing बंद नहीं हुई।" else "Could not revoke GPS sharing." }; busy = false } }) { Text(if (isHindi) "अपनी GPS बंद करें" else "Stop sharing my GPS") }
      else Button(enabled = !busy && tracking?.status in setOf("ACCEPTED", "EN_ROUTE", "ARRIVED"), onClick = { permissionLauncher.launch(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)) }) { Text(if (isHindi) "कलेक्टर को GPS साझा करें" else "Share pickup GPS") }
      Text(if (isHindi) "आपकी GPS केवल नियुक्त कलेक्टर को दिखेगी। अनुमति कभी भी वापस ले सकते हैं।" else "Your GPS is visible only to the assigned collector. You can revoke consent anytime.", color = TextMuted)
    }
  }
}

