package com.example.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import java.time.Instant
import java.time.LocalDateTime
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import com.example.data.remote.BackendApiResult
import com.example.data.remote.AppSessionState
import com.example.data.remote.NityaAyuBackendClient
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

private data class PatientIssuedPrescription(
  val id: String,
  val status: String,
  val isLatestIssuedVersion: Boolean,
  val version: Int,
  val createdAt: String,
  val confirmedAt: String?,
  val amendmentReason: String?,
  val investigations: List<String>,
  val medicines: List<String>,
  val injectables: List<String>,
  val followUp: String?,
  val advice: String
)


private fun formatPrescriptionDate(raw: String?, isHindi: Boolean): String {
  if (raw.isNullOrBlank() || raw == "null") return raw.orEmpty()
  val instant = runCatching { OffsetDateTime.parse(raw).toInstant() }.getOrNull()
    ?: runCatching { Instant.parse(raw) }.getOrNull()
    ?: runCatching { LocalDateTime.parse(raw).atZone(ZoneId.systemDefault()).toInstant() }.getOrNull()
    ?: return raw
  val locale = if (isHindi) Locale.forLanguageTag("hi-IN") else Locale.US
  val formatter = DateTimeFormatter.ofPattern("dd MMM yyyy, hh:mm a", locale)
  return runCatching { formatter.format(instant.atZone(ZoneId.systemDefault())) }.getOrDefault(raw)
}

private fun parsePatientPrescription(json: JSONObject, isHindi: Boolean): PatientIssuedPrescription {
  val version = json.optJSONObject("version") ?: JSONObject()
  val content = version.optJSONObject("content") ?: JSONObject()
  fun JSONObject.value(key: String): String =
    optString(key).takeIf { it.isNotBlank() && it != "null" }.orEmpty()
  fun strings(key: String, format: (JSONObject) -> String): List<String> {
    val array = content.optJSONArray(key) ?: JSONArray()
    return (0 until array.length()).mapNotNull { index ->
      array.optJSONObject(index)?.let(format)?.takeIf { it.isNotBlank() }
    }
  }
  val follow = content.optJSONObject("followUp") ?: JSONObject()
  val followText = if (follow.optBoolean("required")) {
    listOfNotNull(
      follow.optString("reason").takeIf { it.isNotBlank() && it != "null" },
      follow.optString("facilityName").takeIf { it.isNotBlank() && it != "null" },
      follow.optString("facilityAddress").takeIf { it.isNotBlank() && it != "null" },
      follow.optString("appointmentAt").takeIf { it.isNotBlank() && it != "null" }
    ).joinToString(" • ").ifBlank { "Doctor advised follow-up" }
  } else null
  return PatientIssuedPrescription(
    id = json.optString("id"),
    status = json.optString("status"),
    isLatestIssuedVersion = json.optBoolean("isLatestIssuedVersion", false),
    version = version.optInt("version", 1),
    createdAt = formatPrescriptionDate(version.optString("createdAt"), isHindi),
    confirmedAt = version.optString("confirmedAt").takeIf { it.isNotBlank() && it != "null" }?.let { formatPrescriptionDate(it, isHindi) },
    amendmentReason = version.optString("amendmentReason").takeIf { it.isNotBlank() && it != "null" },
    investigations = strings("investigations") {
      listOf(it.value("name"), it.value("instructions")).filter(String::isNotBlank).joinToString(" — ")
    },
    medicines = strings("medicines") {
      listOf("name", "strength", "dosageForm", "dose", "route", "frequency", "duration", "instructions")
        .map(it::value).filter(String::isNotBlank).joinToString(" • ")
    },
    injectables = strings("injectables") {
      listOf("name", "strength", "dose", "route", "frequency", "duration", "setting", "instructions")
        .map(it::value).filter(String::isNotBlank).joinToString(" • ") +
        if (isHindi) " • केवल योग्य स्वास्थ्यकर्मी द्वारा" else " • Qualified healthcare professional only"
    },
    followUp = followText,
    advice = content.optString("advice")
  )
}

@Composable
fun PatientIssuedPrescriptionsSection(
  isHindi: Boolean,
  appSessionState: AppSessionState,
  backendClient: NityaAyuBackendClient,
  onSessionExpiredOrRevoked: () -> Unit = {}
) {
  val scope = rememberCoroutineScope()
  var items by remember { mutableStateOf<List<PatientIssuedPrescription>>(emptyList()) }
  var loading by remember { mutableStateOf(false) }
  var loaded by remember { mutableStateOf(false) }
  var error by remember { mutableStateOf<String?>(null) }

  suspend fun refresh() {
    if (appSessionState != AppSessionState.SERVER_AUTHENTICATED) {
      error = if (isHindi) "पर्चियाँ देखने के लिए ऑनलाइन मरीज खाते में लॉगिन करें।" else "Sign in to your online patient account to view prescriptions."
      loaded = true
      return
    }
    loading = true
    error = null
    when (val result = backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/patient/prescriptions",
      requiresAuth = true,
      responseParser = { response ->
        val data = response.optJSONObject("data") ?: response
        val array = data.optJSONArray("items") ?: JSONArray()
        (0 until array.length()).mapNotNull { index ->
          array.optJSONObject(index)?.let { parsePatientPrescription(it, isHindi) }
        }
      }
    )) {
      is BackendApiResult.Success -> { items = result.data; loaded = true }
      is BackendApiResult.Unauthorized -> { error = if (isHindi) result.messageHi else result.messageEn; onSessionExpiredOrRevoked() }
      is BackendApiResult.OfflineMode -> error = if (isHindi) result.messageHi else result.messageEn
      is BackendApiResult.ValidationError -> error = if (isHindi) result.messageHi else result.messageEn
      is BackendApiResult.ApiError -> error = if (isHindi) result.messageHi else result.messageEn
      is BackendApiResult.NetworkError -> error = if (isHindi) result.messageHi else result.messageEn
    }
    loading = false
  }

  LaunchedEffect(appSessionState) { refresh() }

  Column(
    modifier = Modifier.fillMaxWidth().testTag("patient_issued_prescriptions"),
    verticalArrangement = Arrangement.spacedBy(10.dp)
  ) {
    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
      Text(if (isHindi) "डॉक्टर की डिजिटल पर्चियाँ" else "Doctor-issued digital prescriptions", style = MaterialTheme.typography.titleMedium)
      OutlinedButton(onClick = { scope.launch { refresh() } }, enabled = !loading) {
        Text(if (isHindi) "रिफ्रेश" else "Refresh")
      }
    }
    if (loading) CircularProgressIndicator()
    error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
    if (loaded && !loading && error == null && items.isEmpty()) {
      Text(if (isHindi) "अभी कोई डॉक्टर-पुष्टि की हुई पर्ची उपलब्ध नहीं है।" else "No doctor-confirmed prescriptions are available yet.")
    }
    items.forEach { prescription ->
      Card(
        modifier = Modifier.fillMaxWidth().testTag("issued_prescription_${prescription.id}"),
        shape = RoundedCornerShape(14.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
      ) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
          Text(
            text = if (isHindi) "पर्ची • संस्करण ${prescription.version}" else "Prescription • Version ${prescription.version}",
            style = MaterialTheme.typography.titleSmall
          )
          Text(
            text = when {
              prescription.isLatestIssuedVersion -> if (isHindi) "स्थिति: वर्तमान जारी पर्ची" else "Status: Current issued prescription"
              prescription.status == "SUPERSEDED" -> if (isHindi) "स्थिति: पुराना संस्करण (नई पर्ची से बदला गया)" else "Status: Previous version (superseded)"
              prescription.status == "VOIDED" -> if (isHindi) "स्थिति: निरस्त" else "Status: Voided"
              else -> if (isHindi) "स्थिति: " + prescription.status else "Status: " + prescription.status
            },
            style = MaterialTheme.typography.bodySmall
          )
          if (prescription.investigations.isNotEmpty()) {
            Text(if (isHindi) "जाँचें" else "Investigations", style = MaterialTheme.typography.labelLarge)
            prescription.investigations.forEach { Text("• $it") }
          }
          if (prescription.medicines.isNotEmpty()) {
            Text(if (isHindi) "दवाइयाँ" else "Medicines", style = MaterialTheme.typography.labelLarge)
            prescription.medicines.forEach { Text("• $it") }
          }
          if (prescription.injectables.isNotEmpty()) {
            Text(if (isHindi) "इंजेक्शन / इंजेक्टेबल" else "Injectables", style = MaterialTheme.typography.labelLarge)
            prescription.injectables.forEach { Text("• $it") }
            Text(if (isHindi) "इंजेक्शन स्वयं न लगाएँ; डॉक्टर के निर्देशानुसार योग्य स्वास्थ्यकर्मी से ही लगवाएँ।" else "Do not self-administer injections; use a qualified healthcare professional.")
          }
          prescription.followUp?.let {
            Text(if (isHindi) "फॉलो-अप" else "Follow-up", style = MaterialTheme.typography.labelLarge)
            Text(it)
          }
          if (prescription.advice.isNotBlank()) {
            Text(if (isHindi) "डॉक्टर की सलाह" else "Doctor's advice", style = MaterialTheme.typography.labelLarge)
            Text(prescription.advice)
          }
          prescription.amendmentReason?.let {
            Text((if (isHindi) "संशोधन का कारण: " else "Amendment reason: ") + it)
          }
          Text(
            text = (if (isHindi) "डॉक्टर द्वारा पुष्टि: " else "Doctor confirmed: ") + (prescription.confirmedAt ?: prescription.createdAt),
            style = MaterialTheme.typography.bodySmall
          )
        }
      }
    }
    Spacer(modifier = Modifier.height(4.dp))
  }
}
