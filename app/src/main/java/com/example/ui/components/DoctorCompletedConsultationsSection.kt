package com.example.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.data.remote.BackendApiResult
import com.example.data.remote.BackendDoctorConsultationsRepository
import com.example.data.remote.NityaAyuBackendClient
import com.example.data.remote.RemoteDoctorCompletedConsultation
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

@Composable
fun DoctorCompletedConsultationsSection(
  isHindi: Boolean,
  backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance,
  onSessionExpired: () -> Unit = {}
) {
  val repository = remember(backendClient) { BackendDoctorConsultationsRepository(backendClient) }
  val scope = rememberCoroutineScope()
  var consultations by remember { mutableStateOf<List<RemoteDoctorCompletedConsultation>>(emptyList()) }
  var selected by remember { mutableStateOf<RemoteDoctorCompletedConsultation?>(null) }
  var loading by remember { mutableStateOf(true) }
  var saving by remember { mutableStateOf(false) }
  var showFinalizeConfirmation by remember { mutableStateOf(false) }
  var error by remember { mutableStateOf<String?>(null) }
  var notice by remember { mutableStateOf<String?>(null) }
  var diagnosis by remember { mutableStateOf("") }
  var advice by remember { mutableStateOf("") }
  var itemType by remember { mutableStateOf("MEDICINE") }
  var itemName by remember { mutableStateOf("") }
  var dosage by remember { mutableStateOf("") }
  var frequency by remember { mutableStateOf("") }
  var durationDays by remember { mutableStateOf("") }

  fun load() {
    scope.launch {
      loading = true
      when (val result = repository.listCompletedDoctorConsultations()) {
        is BackendApiResult.Success -> { consultations = result.data; error = null }
        is BackendApiResult.Unauthorized -> { error = if (isHindi) result.messageHi else result.messageEn; onSessionExpired() }
        is BackendApiResult.OfflineMode -> error = if (isHindi) result.messageHi else result.messageEn
        is BackendApiResult.ApiError -> error = if (isHindi) result.messageHi else result.messageEn
        is BackendApiResult.NetworkError -> error = if (isHindi) result.messageHi else result.messageEn
        is BackendApiResult.ValidationError -> error = if (isHindi) result.messageHi else result.messageEn
      }
      loading = false
    }
  }

  LaunchedEffect(repository) { load() }

  fun save(finalize: Boolean) {
    val consultation = selected ?: return
    val parsedDuration = durationDays.trim().takeIf { it.isNotEmpty() }?.toIntOrNull()
    if (itemName.isBlank() || (durationDays.isNotBlank() && (parsedDuration == null || parsedDuration !in 1..3650))) {
      error = if (isHindi) "दवा/टेस्ट का नाम और सही अवधि भरें।" else "Enter an item name and a valid duration."
      return
    }
    scope.launch {
      saving = true
      error = null
      notice = null
      val item = JSONObject()
        .put("itemType", itemType)
        .put("displayName", itemName.trim())
        .put("dosage", dosage.trim().ifBlank { JSONObject.NULL })
        .put("frequency", frequency.trim().ifBlank { JSONObject.NULL })
        .put("durationDays", parsedDuration ?: JSONObject.NULL)
        .put("sortOrder", 0)
      val body = JSONObject()
        .put("diagnosis", diagnosis.trim().ifBlank { JSONObject.NULL })
        .put("advice", advice.trim().ifBlank { JSONObject.NULL })
        .put("finalize", finalize)
        .put("items", JSONArray().put(item))
      when (val result = repository.saveDoctorPrescription(consultation.id, body)) {
        is BackendApiResult.Success -> {
          notice = if (result.data.second == "FINALIZED") {
            if (isHindi) "प्रिस्क्रिप्शन अंतिम रूप से जारी हुआ। अब इसमें बदलाव नहीं किया जा सकता।" else "Prescription finalized. It can no longer be edited."
          } else {
            if (isHindi) "ड्राफ्ट सुरक्षित किया गया।" else "Draft saved."
          }
          if (finalize) selected = null
          load()
        }
        is BackendApiResult.Unauthorized -> { error = if (isHindi) result.messageHi else result.messageEn; onSessionExpired() }
        is BackendApiResult.OfflineMode -> error = if (isHindi) result.messageHi else result.messageEn
        is BackendApiResult.ApiError -> error = if (isHindi) result.messageHi else result.messageEn
        is BackendApiResult.NetworkError -> error = if (isHindi) result.messageHi else result.messageEn
        is BackendApiResult.ValidationError -> error = if (isHindi) result.messageHi else result.messageEn
      }
      saving = false
    }
  }

  if (showFinalizeConfirmation) {
    AlertDialog(
      onDismissRequest = { showFinalizeConfirmation = false },
      title = { Text(if (isHindi) "प्रिस्क्रिप्शन जारी करें?" else "Finalize prescription?") },
      text = { Text(if (isHindi) "जारी होने के बाद यह रिकॉर्ड लॉक हो जाएगा और मरीज को दिखाई देगा। दवा/टेस्ट की जानकारी स्वयं सत्यापित करें।" else "Once finalized, this record is locked and becomes visible to the patient. Verify all medicine/test details before issuing.") },
      confirmButton = {
        TextButton(onClick = { showFinalizeConfirmation = false; save(true) }, enabled = !saving) {
          Text(if (isHindi) "अंतिम रूप से जारी करें" else "Finalize")
        }
      },
      dismissButton = { TextButton(onClick = { showFinalizeConfirmation = false }) { Text(if (isHindi) "वापस" else "Back") } }
    )
  }

  Card(
    modifier = Modifier.fillMaxWidth(),
    shape = RoundedCornerShape(16.dp),
    colors = CardDefaults.cardColors(containerColor = Color.White),
    elevation = CardDefaults.cardElevation(defaultElevation = 2.dp)
  ) {
    Column(modifier = Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
      Text(if (isHindi) "पूर्ण परामर्श और प्रिस्क्रिप्शन" else "Completed Consultations & Prescriptions", fontWeight = FontWeight.Bold, fontSize = 17.sp, color = Color(0xFF075B49))
      Text(if (isHindi) "केवल आपकी सत्यापित प्रोफ़ाइल से जुड़े पूर्ण परामर्श दिखते हैं।" else "Only completed consultations assigned to your verified doctor profile are listed.", fontSize = 12.sp, color = Color(0xFF52635D))
      if (error != null) Text(error!!, color = Color(0xFFB42318), fontSize = 12.sp)
      if (notice != null) Text(notice!!, color = Color(0xFF087443), fontSize = 12.sp)
      if (loading && consultations.isEmpty()) CircularProgressIndicator()
      else if (consultations.isEmpty()) Text(if (isHindi) "अभी कोई पूर्ण परामर्श उपलब्ध नहीं है।" else "No completed consultations are available.", fontSize = 13.sp)
      else consultations.forEach { consultation ->
        Card(colors = CardDefaults.cardColors(containerColor = Color(0xFFF4F8F6)), shape = RoundedCornerShape(10.dp)) {
          Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("${consultation.mode} • ${consultation.id.take(8)}", fontWeight = FontWeight.SemiBold, color = Color(0xFF173B32))
            Text(
              when (consultation.prescriptionStatus) {
                "FINALIZED" -> if (isHindi) "प्रिस्क्रिप्शन जारी हो चुका है" else "Prescription finalized"
                "DRAFT" -> if (isHindi) "ड्राफ्ट मौजूद है" else "Draft exists"
                else -> if (isHindi) "प्रिस्क्रिप्शन नहीं बना" else "No prescription yet"
              },
              fontSize = 12.sp,
              color = Color(0xFF52635D)
            )
            if (consultation.prescriptionStatus != "FINALIZED") {
              OutlinedButton(onClick = {
                selected = consultation
                diagnosis = ""; advice = ""; itemName = ""; dosage = ""; frequency = ""; durationDays = ""
                itemType = "MEDICINE"; error = null; notice = null
              }) { Text(if (isHindi) "प्रिस्क्रिप्शन लिखें" else "Write prescription") }
            }
          }
        }
      }
      selected?.let { consultation ->
        Spacer(Modifier.height(4.dp))
        Text(if (isHindi) "परामर्श ${consultation.id.take(8)} के लिए" else "Prescription for consultation ${consultation.id.take(8)}", fontWeight = FontWeight.Bold)
        OutlinedTextField(value = diagnosis, onValueChange = { diagnosis = it }, label = { Text(if (isHindi) "निदान (वैकल्पिक)" else "Diagnosis (optional)") }, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(value = advice, onValueChange = { advice = it }, label = { Text(if (isHindi) "सलाह (वैकल्पिक)" else "Advice (optional)") }, modifier = Modifier.fillMaxWidth())
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
          FilterChip(selected = itemType == "MEDICINE", onClick = { itemType = "MEDICINE" }, label = { Text(if (isHindi) "दवा" else "Medicine") })
          FilterChip(selected = itemType == "LAB_TEST", onClick = { itemType = "LAB_TEST" }, label = { Text(if (isHindi) "जांच" else "Lab test") })
          FilterChip(selected = itemType == "INSTRUCTION", onClick = { itemType = "INSTRUCTION" }, label = { Text(if (isHindi) "निर्देश" else "Instruction") })
        }
        OutlinedTextField(value = itemName, onValueChange = { itemName = it }, label = { Text(if (isHindi) "दवा / जांच / निर्देश का नाम" else "Medicine / test / instruction name") }, modifier = Modifier.fillMaxWidth())
        if (itemType == "MEDICINE") {
          OutlinedTextField(value = dosage, onValueChange = { dosage = it }, label = { Text(if (isHindi) "खुराक" else "Dosage") }, modifier = Modifier.fillMaxWidth())
          OutlinedTextField(value = frequency, onValueChange = { frequency = it }, label = { Text(if (isHindi) "कितनी बार" else "Frequency") }, modifier = Modifier.fillMaxWidth())
          OutlinedTextField(value = durationDays, onValueChange = { durationDays = it.filter(Char::isDigit).take(4) }, label = { Text(if (isHindi) "अवधि (दिन)" else "Duration (days)") }, modifier = Modifier.fillMaxWidth())
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
          OutlinedButton(onClick = { selected = null }, enabled = !saving) { Text(if (isHindi) "रद्द" else "Cancel") }
          Button(onClick = { save(false) }, enabled = !saving && itemName.isNotBlank()) { Text(if (isHindi) "ड्राफ्ट सेव" else "Save draft") }
        }
        Button(onClick = { showFinalizeConfirmation = true }, enabled = !saving && itemName.isNotBlank(), modifier = Modifier.fillMaxWidth()) {
          if (saving) CircularProgressIndicator() else Text(if (isHindi) "जांचकर जारी करें" else "Review & finalize")
        }
      }
    }
  }
}
