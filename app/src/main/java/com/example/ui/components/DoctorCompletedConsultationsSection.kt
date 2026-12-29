package com.example.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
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
import androidx.compose.runtime.mutableStateListOf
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

private data class PrescriptionDraftItem(
  val itemType: String = "MEDICINE",
  val displayName: String = "",
  val dosage: String = "",
  val route: String = "",
  val frequency: String = "",
  val durationDays: String = "",
  val instructions: String = ""
)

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
  var clinicalNotes by remember { mutableStateOf("") }
  var advice by remember { mutableStateOf("") }
  var followUpInstructions by remember { mutableStateOf("") }
  var followUpDays by remember { mutableStateOf("") }
  val draftItems = remember { mutableStateListOf(PrescriptionDraftItem()) }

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

  fun updateItem(index: Int, item: PrescriptionDraftItem) {
    if (index in draftItems.indices) draftItems[index] = item
  }

  fun save(finalize: Boolean) {
    val consultation = selected ?: return
    val parsedFollowUpDays = followUpDays.trim().takeIf { it.isNotEmpty() }?.toIntOrNull()
    if (draftItems.isEmpty() || draftItems.size > 50 || draftItems.any { it.displayName.isBlank() }) {
      error = if (isHindi) "कम से कम एक और अधिकतम 50 दवा/जांच/निर्देश के नाम भरें।" else "Enter names for 1 to 50 medicine/test/instruction items."
      return
    }
    if (draftItems.any { it.durationDays.isNotBlank() && (it.durationDays.toIntOrNull() !in 1..3650) } ||
      (followUpDays.isNotBlank() && (parsedFollowUpDays == null || parsedFollowUpDays !in 0..365))) {
      error = if (isHindi) "दवा की अवधि 1–3650 दिन और फॉलो-अप 0–365 दिन होना चाहिए।" else "Medicine duration must be 1–3650 days and follow-up 0–365 days."
      return
    }
    scope.launch {
      saving = true
      error = null
      notice = null
      val items = JSONArray()
      draftItems.forEachIndexed { index, item ->
        items.put(JSONObject()
          .put("itemType", item.itemType)
          .put("displayName", item.displayName.trim())
          .put("dosage", item.dosage.trim().ifBlank { JSONObject.NULL })
          .put("route", item.route.trim().ifBlank { JSONObject.NULL })
          .put("frequency", item.frequency.trim().ifBlank { JSONObject.NULL })
          .put("durationDays", item.durationDays.trim().toIntOrNull() ?: JSONObject.NULL)
          .put("instructions", item.instructions.trim().ifBlank { JSONObject.NULL })
          .put("sortOrder", index))
      }
      val body = JSONObject()
        .put("diagnosis", diagnosis.trim().ifBlank { JSONObject.NULL })
        .put("clinicalNotes", clinicalNotes.trim().ifBlank { JSONObject.NULL })
        .put("advice", advice.trim().ifBlank { JSONObject.NULL })
        .put("followUpInstructions", followUpInstructions.trim().ifBlank { JSONObject.NULL })
        .put("followUpDays", parsedFollowUpDays ?: JSONObject.NULL)
        .put("finalize", finalize)
        .put("items", items)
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
      text = { Text(if (isHindi) "जारी होने के बाद यह रिकॉर्ड लॉक हो जाएगा और मरीज को दिखाई देगा। सभी दवा/टेस्ट विवरण सत्यापित करें।" else "Once finalized, this record is locked and becomes visible to the patient. Verify every medicine/test detail.") },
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
              }, fontSize = 12.sp, color = Color(0xFF52635D)
            )
            if (consultation.prescriptionStatus == "DRAFT") {
              OutlinedButton(
                onClick = {
                  scope.launch {
                    saving = true
                    error = null
                    when (val result = repository.getDoctorPrescriptionDraft(consultation.id)) {
                      is BackendApiResult.Success -> {
                        val draft = result.data
                        selected = consultation
                        diagnosis = draft.diagnosis.orEmpty()
                        clinicalNotes = draft.clinicalNotes.orEmpty()
                        advice = draft.advice.orEmpty()
                        followUpInstructions = draft.followUpInstructions.orEmpty()
                        followUpDays = draft.followUpDays?.toString().orEmpty()
                        draftItems.clear()
                        draft.items.forEach { item ->
                          draftItems.add(PrescriptionDraftItem(
                            itemType = item.itemType,
                            displayName = item.displayName,
                            dosage = item.dosage.orEmpty(),
                            route = item.route.orEmpty(),
                            frequency = item.frequency.orEmpty(),
                            durationDays = item.durationDays?.toString().orEmpty(),
                            instructions = item.instructions.orEmpty()
                          ))
                        }
                        notice = if (isHindi) "मौजूदा ड्राफ्ट लोड हो गया।" else "Existing draft loaded."
                      }
                      is BackendApiResult.Unauthorized -> { error = if (isHindi) result.messageHi else result.messageEn; onSessionExpired() }
                      is BackendApiResult.OfflineMode -> error = if (isHindi) result.messageHi else result.messageEn
                      is BackendApiResult.ApiError -> error = if (isHindi) result.messageHi else result.messageEn
                      is BackendApiResult.NetworkError -> error = if (isHindi) result.messageHi else result.messageEn
                      is BackendApiResult.ValidationError -> error = if (isHindi) result.messageHi else result.messageEn
                    }
                    saving = false
                  }
                },
                enabled = !saving
              ) { Text(if (isHindi) "ड्राफ्ट खोलें" else "Open draft") }
            } else if (consultation.prescriptionStatus != "FINALIZED") {
              OutlinedButton(onClick = {
                selected = consultation
                diagnosis = ""; clinicalNotes = ""; advice = ""; followUpInstructions = ""; followUpDays = ""
                draftItems.clear(); draftItems.add(PrescriptionDraftItem())
                error = null; notice = null
              }) { Text(if (isHindi) "प्रिस्क्रिप्शन लिखें" else "Write prescription") }
            }
          }
        }
      }
      selected?.let { consultation ->
        Spacer(Modifier.height(4.dp))
        Text(if (isHindi) "परामर्श ${consultation.id.take(8)} के लिए" else "Prescription for consultation ${consultation.id.take(8)}", fontWeight = FontWeight.Bold)
        OutlinedTextField(value = diagnosis, onValueChange = { diagnosis = it }, label = { Text(if (isHindi) "निदान (वैकल्पिक)" else "Diagnosis (optional)") }, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(value = clinicalNotes, onValueChange = { clinicalNotes = it }, label = { Text(if (isHindi) "क्लिनिकल नोट्स (वैकल्पिक)" else "Clinical notes (optional)") }, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(value = advice, onValueChange = { advice = it }, label = { Text(if (isHindi) "सलाह (वैकल्पिक)" else "Advice (optional)") }, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(value = followUpInstructions, onValueChange = { followUpInstructions = it }, label = { Text(if (isHindi) "फॉलो-अप निर्देश" else "Follow-up instructions") }, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(value = followUpDays, onValueChange = { followUpDays = it.filter(Char::isDigit).take(3) }, label = { Text(if (isHindi) "फॉलो-अप (दिन, 0–365)" else "Follow-up days (0–365)") }, modifier = Modifier.fillMaxWidth())
        draftItems.forEachIndexed { index, item ->
          Card(colors = CardDefaults.cardColors(containerColor = Color(0xFFF4F8F6)), shape = RoundedCornerShape(10.dp)) {
            Column(Modifier.fillMaxWidth().padding(10.dp), verticalArrangement = Arrangement.spacedBy(7.dp)) {
              Row(horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                Text("${if (isHindi) "आइटम" else "Item"} ${index + 1}", fontWeight = FontWeight.SemiBold)
                if (draftItems.size > 1) TextButton(onClick = { draftItems.removeAt(index) }) { Text(if (isHindi) "हटाएँ" else "Remove") }
              }
              Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                FilterChip(selected = item.itemType == "MEDICINE", onClick = { updateItem(index, item.copy(itemType = "MEDICINE")) }, label = { Text(if (isHindi) "दवा" else "Medicine") })
                FilterChip(selected = item.itemType == "LAB_TEST", onClick = { updateItem(index, item.copy(itemType = "LAB_TEST")) }, label = { Text(if (isHindi) "जांच" else "Lab test") })
                FilterChip(selected = item.itemType == "INSTRUCTION", onClick = { updateItem(index, item.copy(itemType = "INSTRUCTION")) }, label = { Text(if (isHindi) "निर्देश" else "Instruction") })
              }
              OutlinedTextField(value = item.displayName, onValueChange = { updateItem(index, item.copy(displayName = it)) }, label = { Text(if (isHindi) "दवा / जांच / निर्देश का नाम" else "Medicine / test / instruction name") }, modifier = Modifier.fillMaxWidth())
              if (item.itemType == "MEDICINE") {
                OutlinedTextField(value = item.dosage, onValueChange = { updateItem(index, item.copy(dosage = it)) }, label = { Text(if (isHindi) "खुराक" else "Dosage") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = item.route, onValueChange = { updateItem(index, item.copy(route = it)) }, label = { Text(if (isHindi) "दवा लेने का तरीका" else "Route") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = item.frequency, onValueChange = { updateItem(index, item.copy(frequency = it)) }, label = { Text(if (isHindi) "कितनी बार" else "Frequency") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = item.durationDays, onValueChange = { updateItem(index, item.copy(durationDays = it.filter(Char::isDigit).take(4))) }, label = { Text(if (isHindi) "अवधि (दिन)" else "Duration (days)") }, modifier = Modifier.fillMaxWidth())
              }
              OutlinedTextField(value = item.instructions, onValueChange = { updateItem(index, item.copy(instructions = it)) }, label = { Text(if (isHindi) "विशेष निर्देश" else "Item instructions") }, modifier = Modifier.fillMaxWidth())
            }
          }
        }
        OutlinedButton(onClick = { if (draftItems.size < 50) draftItems.add(PrescriptionDraftItem()) }, enabled = draftItems.size < 50, modifier = Modifier.fillMaxWidth()) {
          Text(if (isHindi) "एक और आइटम जोड़ें" else "Add another item")
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
          OutlinedButton(onClick = { selected = null }, enabled = !saving) { Text(if (isHindi) "रद्द" else "Cancel") }
          Button(onClick = { save(false) }, enabled = !saving && draftItems.all { it.displayName.isNotBlank() }) { Text(if (isHindi) "ड्राफ्ट सेव" else "Save draft") }
        }
        Button(onClick = { showFinalizeConfirmation = true }, enabled = !saving && draftItems.all { it.displayName.isNotBlank() }, modifier = Modifier.fillMaxWidth()) {
          if (saving) CircularProgressIndicator() else Text(if (isHindi) "जांचकर जारी करें" else "Review & finalize")
        }
      }
    }
  }
}
