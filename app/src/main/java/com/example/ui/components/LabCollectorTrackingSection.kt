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
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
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
  val repo = remember(backendClient) { BackendMedicalRecordsRepository(backendClient) }
  val scope = rememberCoroutineScope()
  var assignments by remember { mutableStateOf<List<RemoteLabCollectorAssignment>>(emptyList()) }
  var patientLocations by remember { mutableStateOf<Map<String, RemoteLabCollectorLocation>>(emptyMap()) }
  var sharingId by remember { mutableStateOf<String?>(null) }
  var permissionTarget by remember { mutableStateOf<String?>(null) }
  var busy by remember { mutableStateOf(false) }
  var error by remember { mutableStateOf<String?>(null) }
  var message by remember { mutableStateOf<String?>(null) }

  suspend fun refresh() {
    when (val result = repo.listMyCollectorAssignments()) {
      is BackendApiResult.Success -> {
        assignments = result.data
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
            "ACCEPTED", "EN_ROUTE", "ARRIVED" -> {
              val pickup = patientLocations[row.id]
              if (pickup != null) OutlinedButton(onClick = { showMap(context, pickup.latitude, pickup.longitude) }) { Text(if (isHindi) "मरीज की लोकेशन मैप पर" else "Open patient pickup map") }
              else Text(if (isHindi) "मरीज ने अभी GPS साझा नहीं की।" else "Patient has not shared pickup GPS.", color = TextMuted)
              if (row.status == "ACCEPTED") Button(enabled = !busy, onClick = { scope.launch { busy = true; when (val r = repo.updateCollectorAssignmentStatus(row.id, "EN_ROUTE")) { is BackendApiResult.Success -> { message = if (isHindi) "रास्ते में हैं।" else "Marked en route."; refresh() }; is BackendApiResult.Unauthorized -> onSessionExpired(); else -> error = if (isHindi) "स्थिति अपडेट नहीं हुई।" else "Status update failed." }; busy = false } }) { Text(if (isHindi) "रास्ते में हूँ" else "En route") }
              if (row.status == "EN_ROUTE") Button(enabled = !busy, onClick = { scope.launch { busy = true; when (val r = repo.updateCollectorAssignmentStatus(row.id, "ARRIVED")) { is BackendApiResult.Success -> { message = if (isHindi) "पहुँचने की स्थिति अपडेट हुई।" else "Arrival updated."; refresh() }; is BackendApiResult.Unauthorized -> onSessionExpired(); else -> error = if (isHindi) "स्थिति अपडेट नहीं हुई।" else "Status update failed." }; busy = false } }) { Text(if (isHindi) "पहुँच गया" else "Arrived") }
              if (row.status == "ARRIVED") Button(enabled = !busy, onClick = { scope.launch { busy = true; when (val r = repo.updateCollectorAssignmentStatus(row.id, "SAMPLE_COLLECTED")) { is BackendApiResult.Success -> { sharingId = null; message = if (isHindi) "सैंपल कलेक्शन पूरा। GPS बंद।" else "Sample collected. GPS stopped."; refresh() }; is BackendApiResult.Unauthorized -> onSessionExpired(); else -> error = if (isHindi) "स्थिति अपडेट नहीं हुई।" else "Status update failed." }; busy = false } }) { Text(if (isHindi) "सैंपल ले लिया" else "Sample collected") }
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
  val repo = remember(backendClient) { BackendMedicalRecordsRepository(backendClient) }
  val scope = rememberCoroutineScope()
  var tracking by remember(bookingId) { mutableStateOf<RemoteLabCollectorTracking?>(null) }
  var gpsConsent by remember(bookingId) { mutableStateOf(false) }
  var busy by remember(bookingId) { mutableStateOf(false) }
  var error by remember(bookingId) { mutableStateOf<String?>(null) }

  suspend fun refresh() {
    when (val result = repo.getPatientCollectorTracking(bookingId)) {
      is BackendApiResult.Success -> {
        tracking = result.data
        gpsConsent = result.data.patientLocationConsent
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
        if (t.locationSharing == "LIVE" && t.location != null) {
          Text(if (isHindi) "कलेक्टर की GPS अपडेट है।" else "Collector GPS is live.")
          OutlinedButton(onClick = { showMap(context, t.location.latitude, t.location.longitude) }) { Text(if (isHindi) "मैप पर देखें" else "View on map") }
        } else Text(if (isHindi) "कलेक्टर की GPS अभी उपलब्ध नहीं है।" else "Collector GPS is not available yet.", color = TextMuted)
        if (t.etaMinutes == null) Text(if (isHindi) "ETA अभी उपलब्ध नहीं है।" else "ETA is not available yet.", color = TextMuted)
      } ?: Text(if (isHindi) "कलेक्टर नियुक्त होने पर स्थिति यहाँ दिखेगी।" else "Tracking appears after a collector is assigned.")
      error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
      if (gpsConsent) OutlinedButton(enabled = !busy, onClick = { scope.launch { busy = true; when (val r = repo.setPatientCollectorLocationConsent(bookingId, false)) { is BackendApiResult.Success -> { gpsConsent = false; error = null }; is BackendApiResult.Unauthorized -> onSessionExpired(); else -> error = if (isHindi) "GPS sharing बंद नहीं हुई।" else "Could not revoke GPS sharing." }; busy = false } }) { Text(if (isHindi) "अपनी GPS बंद करें" else "Stop sharing my GPS") }
      else Button(enabled = !busy && tracking?.status in setOf("ACCEPTED", "EN_ROUTE", "ARRIVED"), onClick = { permissionLauncher.launch(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)) }) { Text(if (isHindi) "कलेक्टर को GPS साझा करें" else "Share pickup GPS") }
      Text(if (isHindi) "आपकी GPS केवल नियुक्त कलेक्टर को दिखेगी। अनुमति कभी भी वापस ले सकते हैं।" else "Your GPS is visible only to the assigned collector. You can revoke consent anytime.", color = TextMuted)
    }
  }
}

