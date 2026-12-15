package com.example.ui.screens

import androidx.core.content.ContextCompat

import androidx.compose.ui.platform.LocalContext

import androidx.activity.result.contract.ActivityResultContracts

import androidx.activity.compose.rememberLauncherForActivityResult

import android.content.pm.PackageManager

import android.Manifest

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.example.data.remote.BackendApiResult
import com.example.data.remote.NityaAyuBackendClient
import com.example.ui.components.LiveKitVideoCallPanel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

/**
 * Server-backed doctor consultation and prescription workflow.
 * The backend remains authoritative for doctor approval, patient consent and prescription issuance.
 */
@Composable
fun DoctorConsultationScreen(
  backendClient: NityaAyuBackendClient,
  isHindi: Boolean,
  onLogout: () -> Unit
) {
  val scope = rememberCoroutineScope()
  val context = LocalContext.current
  val scroll = rememberScrollState()
  val serverUser = remember { backendClient.getAuthenticatedSessionUser() }
  val authorized = remember {
    backendClient.isBackendConfigured &&
      backendClient.hasActiveSessionToken() &&
      serverUser?.role == "DOCTOR"
  }

  var patientCode by remember { mutableStateOf("") }
  var patientId by remember { mutableStateOf<String?>(null) }
  var patientName by remember { mutableStateOf("") }
  var encounterId by remember { mutableStateOf<String?>(null) }
  var prescriptionId by remember { mutableStateOf<String?>(null) }
  var encounterCompleted by remember { mutableStateOf(false) }
  var investigations by remember { mutableStateOf("") }
  var medicines by remember { mutableStateOf("") }
  var injectables by remember { mutableStateOf("") }
  var followUpReason by remember { mutableStateOf("") }
  var advice by remember { mutableStateOf("") }
  var status by remember { mutableStateOf("") }
  var busy by remember { mutableStateOf(false) }
  var issued by remember { mutableStateOf(false) }
  var savedDraftContent by remember { mutableStateOf<String?>(null) }
  var recoverableEncounters by remember { mutableStateOf<JSONArray?>(null) }
  var incomingVideoConsultations by remember { mutableStateOf<JSONArray?>(null) }
  var acceptedVideoEncounterId by remember { mutableStateOf<String?>(null) }
  var pendingVideoAcceptEncounterId by remember { mutableStateOf<String?>(null) }

  fun showResult(result: BackendApiResult<JSONObject>, onSuccess: (JSONObject) -> Unit) {
    when (result) {
      is BackendApiResult.Success -> onSuccess(result.data)
      is BackendApiResult.OfflineMode -> status = if (isHindi) result.messageHi else result.messageEn
      is BackendApiResult.Unauthorized -> status = if (isHindi) result.messageHi else result.messageEn
      is BackendApiResult.ValidationError -> status = if (isHindi) result.messageHi else result.messageEn
      is BackendApiResult.ApiError -> status = if (isHindi) result.messageHi else result.messageEn
      is BackendApiResult.NetworkError -> status = if (isHindi) result.messageHi else result.messageEn
    }
  }


  fun refreshIncomingVideoConsultations() {
    if (busy) return
    busy = true
    scope.launch {
      val result = backendClient.executeJsonRequest(
        method = "GET", path = "/api/v1/doctor/video-consultations/invitations",
        responseParser = { it }
      )
      showResult(result) { data ->
        incomingVideoConsultations = data.optJSONArray("items") ?: JSONArray()
        // If the patient or server ended the call elsewhere, the active invitation
        // disappears from this authoritative list. Clear the local call panel too.
        acceptedVideoEncounterId?.let { acceptedId ->
          val stillActive = (0 until (incomingVideoConsultations?.length() ?: 0)).any { index ->
            incomingVideoConsultations?.optJSONObject(index)?.optString("encounterId") == acceptedId &&
              incomingVideoConsultations?.optJSONObject(index)?.optString("callStatus") == "IN_CALL"
          }
          if (!stillActive) acceptedVideoEncounterId = null
        }
        status = if (isHindi) "आने वाली वीडियो कॉल की सूची अपडेट हो गई।" else "Incoming video consultation list refreshed."
      }
      busy = false
    }
  }

  fun acceptVideoCall(itemId: String) {
    busy = true
    scope.launch {
      val result = backendClient.executeJsonRequest(
        method = "POST",
        path = "/api/v1/doctor/consultations/${itemId}/video-call/accept",
        responseParser = { it }
      )
      showResult(result) {
        acceptedVideoEncounterId = itemId
        status = if (isHindi) "कॉल स्वीकार हो गई। सुरक्षित वीडियो कनेक्शन शुरू हो रहा है।"
          else "Call accepted. Starting the secure video connection."
      }
      busy = false
    }
  }

  fun rejectVideoCall(itemId: String) {
    if (busy || itemId.isBlank()) return
    busy = true
    scope.launch {
      val result = backendClient.executeJsonRequest(
        method = "POST",
        path = "/api/v1/doctor/consultations/$itemId/video-call/end",
        responseParser = { it }
      )
      showResult(result) {
        status = if (isHindi) "वीडियो कॉल अनुरोध अस्वीकार कर दिया गया।" else "Video call request rejected."
        incomingVideoConsultations = incomingVideoConsultations?.let { current ->
          JSONArray().apply {
            for (index in 0 until current.length()) {
              val item = current.optJSONObject(index)
              if (item?.optString("encounterId") != itemId && item != null) put(item)
            }
          }
        }
      }
      busy = false
    }
  }

  val videoPermissionLauncher = rememberLauncherForActivityResult(
    contract = ActivityResultContracts.RequestMultiplePermissions()
  ) { grants ->
    val encounterToAccept = pendingVideoAcceptEncounterId
    pendingVideoAcceptEncounterId = null
    val cameraGranted = grants[Manifest.permission.CAMERA] == true
    val microphoneGranted = grants[Manifest.permission.RECORD_AUDIO] == true
    if (cameraGranted && microphoneGranted && encounterToAccept != null) {
      acceptVideoCall(encounterToAccept)
    } else {
      status = if (isHindi) {
        "वीडियो कॉल स्वीकार करने के लिए कैमरा और माइक्रोफोन दोनों की अनुमति जरूरी है। अनुमति दें और फिर दोबारा कोशिश करें।"
      } else {
        "Camera and microphone permissions are both required to accept a video call. Grant them, then try again."
      }
    }
  }

  LaunchedEffect(authorized) {
    if (authorized) {
      refreshIncomingVideoConsultations()
      // Poll only while the verified doctor portal is visible. Push call alerts
      // remain a separate server/provider integration.
      while (true) {
        delay(8_000)
        refreshIncomingVideoConsultations()
      }
    }
  }

  fun contentJson(): JSONObject {
    fun records(raw: String, required: Int): JSONArray {
      val array = JSONArray()
      raw.lineSequence().map { it.trim() }.filter { it.isNotEmpty() }.forEach { line ->
        val parts = line.split("|").map { it.trim() }
        require(parts.size >= required && parts.take(required).all { it.isNotBlank() }) {
          if (isHindi) "हर दवा/जाँच की पंक्ति में सभी जरूरी भाग | से अलग लिखें।"
          else "Each medicine/test line must contain all required | separated fields."
        }
        val row = JSONArray()
        parts.forEach { row.put(it) }
        array.put(row)
      }
      return array
    }

    val investigationRows = records(investigations, 1)
    val investigationJson = JSONArray()
    for (i in 0 until investigationRows.length()) {
      val row = investigationRows.getJSONArray(i)
      investigationJson.put(JSONObject().put("name", row.getString(0)))
    }

    // Medicine line: name|strength|dosage form|dose|route|frequency|duration|instructions(optional)
    val medicineRows = records(medicines, 7)
    val medicineJson = JSONArray()
    for (i in 0 until medicineRows.length()) {
      val row = medicineRows.getJSONArray(i)
      medicineJson.put(JSONObject()
        .put("name", row.getString(0)).put("strength", row.getString(1))
        .put("dosageForm", row.getString(2)).put("dose", row.getString(3))
        .put("route", row.getString(4)).put("frequency", row.getString(5))
        .put("duration", row.getString(6))
        .put("instructions", if (row.length() > 7) row.getString(7) else ""))
    }

    // Injectable line: name|strength|dose|route|frequency|duration|setting(optional)|instructions(optional)
    val injectableRows = records(injectables, 6)
    val injectableJson = JSONArray()
    for (i in 0 until injectableRows.length()) {
      val row = injectableRows.getJSONArray(i)
      injectableJson.put(JSONObject()
        .put("name", row.getString(0)).put("strength", row.getString(1))
        .put("dose", row.getString(2)).put("route", row.getString(3))
        .put("frequency", row.getString(4)).put("duration", row.getString(5))
        .put("administrationBy", "QUALIFIED_HEALTHCARE_PROFESSIONAL")
        .put("setting", if (row.length() > 6) row.getString(6) else "")
        .put("instructions", if (row.length() > 7) row.getString(7) else ""))
    }

    return JSONObject()
      .put("investigations", investigationJson)
      .put("medicines", medicineJson)
      .put("injectables", injectableJson)
      .put("followUp", JSONObject()
        .put("required", followUpReason.isNotBlank())
        .put("reason", followUpReason.trim()))
      .put("advice", advice.trim())
  }

  Column(
    modifier = Modifier.fillMaxSize().verticalScroll(scroll).padding(16.dp),
    verticalArrangement = Arrangement.spacedBy(12.dp)
  ) {
    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
      Text(if (isHindi) "डॉक्टर परामर्श" else "Doctor consultation", style = MaterialTheme.typography.headlineSmall)
      Button(onClick = onLogout) { Text(if (isHindi) "लॉगआउट" else "Logout") }
    }

    if (!authorized) {
      Card(modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
          Text(if (isHindi) "डॉक्टर का सत्यापित सर्वर लॉगिन आवश्यक है।" else "A verified server doctor session is required.")
          Text(if (isHindi) "ऑफ़लाइन या डेमो मोड में मरीज का रिकॉर्ड नहीं खोला जा सकता।" else "Patient records cannot be opened in offline or demo mode.")
        }
      }
      return@Column
    }

    Text(if (isHindi) "आने वाली वीडियो कॉल" else "Incoming video consultations", style = MaterialTheme.typography.titleMedium)
    Button(enabled = !busy, onClick = { refreshIncomingVideoConsultations() }) {
      Text(if (isHindi) "आने वाली कॉल देखें" else "Refresh incoming calls")
    }

    incomingVideoConsultations?.let { items ->
      if (items.length() == 0) {
        Text(if (isHindi) "अभी कोई वीडियो कॉल अनुरोध नहीं है।" else "There are no incoming video consultation requests.")
      }
      for (index in 0 until items.length()) {
        val item = items.optJSONObject(index)
        if (item != null) {
          val itemId = item.optString("encounterId")
          Card(modifier = Modifier.fillMaxWidth()) {
            Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
              Text(item.optString("patientDisplayName", "Patient"), style = MaterialTheme.typography.titleMedium)
              Text(if (isHindi) "वीडियो परामर्श का अनुरोध" else "Video consultation request")
              Text(item.optString("requestedAt"))
              if (item.optString("callStatus") == "IN_CALL") {
                Text(if (isHindi) "यह कॉल स्वीकार हो चुकी है।" else "This call has been accepted.")
              } else {
                Button(enabled = !busy, onClick = {
                  val cameraGranted = ContextCompat.checkSelfPermission(
                    context, Manifest.permission.CAMERA
                  ) == PackageManager.PERMISSION_GRANTED
                  val microphoneGranted = ContextCompat.checkSelfPermission(
                    context, Manifest.permission.RECORD_AUDIO
                  ) == PackageManager.PERMISSION_GRANTED
                  if (cameraGranted && microphoneGranted) {
                    acceptVideoCall(itemId)
                  } else {
                    pendingVideoAcceptEncounterId = itemId
                    videoPermissionLauncher.launch(
                      arrayOf(Manifest.permission.CAMERA, Manifest.permission.RECORD_AUDIO)
                    )
                  }
                }) { Text(if (isHindi) "कॉल स्वीकार करें" else "Accept call") }
                Button(enabled = !busy, onClick = { rejectVideoCall(itemId) }) {
                  Text(if (isHindi) "अनुरोध अस्वीकार करें" else "Reject request")
                }
              }
              if (acceptedVideoEncounterId == itemId || item.optString("callStatus") == "IN_CALL") {
                LiveKitVideoCallPanel(
                  backendClient = backendClient,
                  encounterId = itemId,
                  role = "DOCTOR",
                  isHindi = isHindi,
                  onCallEnded = { acceptedVideoEncounterId = null }
                )
              }
            }
          }
        }
      }
    }

    Text(if (isHindi) "पहले से शुरू परामर्श जारी रखें" else "Continue an unfinished consultation", style = MaterialTheme.typography.titleMedium)
    Button(enabled = !busy, onClick = {
      busy = true
      scope.launch {
        val result = backendClient.executeJsonRequest(
          method = "GET", path = "/api/v1/doctor/consultations/active",
          responseParser = { it }
        )
        showResult(result) { data ->
          recoverableEncounters = data.optJSONArray("items") ?: JSONArray()
          status = if (isHindi) "अधूरे परामर्श की सूची अपडेट हो गई।" else "Recoverable consultation list refreshed."
        }
        busy = false
      }
    }) { Text(if (isHindi) "अधूरे परामर्श देखें" else "Find unfinished consultations") }

    recoverableEncounters?.let { items ->
      if (items.length() == 0) {
        Text(if (isHindi) "कोई अधूरा परामर्श नहीं मिला।" else "No unfinished consultations found.")
      }
      for (index in 0 until items.length()) {
        val item = items.optJSONObject(index)
        if (item != null) {
          val itemId = item.optString("id")
          val itemStatus = item.optString("status")
          Card(modifier = Modifier.fillMaxWidth()) {
            Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
              Text(item.optString("patientDisplayName", "Patient"), style = MaterialTheme.typography.titleMedium)
              Text(item.optString("patientCode"))
              Text(if (itemStatus == "COMPLETED") {
                if (isHindi) "परामर्श पूरा — पर्ची बनाना बाकी" else "Consultation completed — prescription pending"
              } else {
                if (isHindi) "परामर्श अधूरा — पूरा करना बाकी" else "Consultation in progress — completion pending"
              })
              Button(enabled = !busy && itemId.isNotBlank() && encounterId == null, onClick = {
                patientId = item.optString("patientId").takeIf { it.isNotBlank() }
                patientCode = item.optString("patientCode")
                patientName = item.optString("patientDisplayName", "Patient")
                encounterId = itemId
                encounterCompleted = itemStatus == "COMPLETED"
                prescriptionId = null
                issued = false
                savedDraftContent = null
                status = if (isHindi) "पुराना परामर्श खोल दिया गया। मरीज की पहचान और विवरण फिर जाँचें।"
                  else "Previous consultation reopened. Re-check patient identity and details."
              }) { Text(if (isHindi) "यह परामर्श खोलें" else "Resume this consultation") }
            }
          }
        }
      }
    }

    Text(if (isHindi) "1. मरीज की AYUVDWAR ID" else "1. Patient AYUVDWAR ID", style = MaterialTheme.typography.titleMedium)
    OutlinedTextField(
      value = patientCode, onValueChange = { patientCode = it.uppercase() },
      modifier = Modifier.fillMaxWidth(), singleLine = true,
      label = { Text(if (isHindi) "NA-P-XXXXXXXX" else "NA-P-XXXXXXXX") }
    )
    Button(
      enabled = !busy && encounterId == null && patientCode.isNotBlank(),
      onClick = {
        busy = true; status = ""
        scope.launch {
          val result = backendClient.executeJsonRequest(
            method = "GET",
            path = "/api/v1/doctor/patients/${java.net.URLEncoder.encode(patientCode.trim(), "UTF-8")}/consultation-access",
            responseParser = { it }
          )
          showResult(result) { data ->
            patientId = data.optString("patientId").takeIf { it.isNotBlank() }
            patientName = data.optString("displayName")
            status = if (patientId != null) {
              if (isHindi) "मरीज की सहमति सक्रिय है। परामर्श शुरू करने से पहले पहचान मिलाएँ।"
              else "Patient consent is active. Verify identity before starting."
            } else "Patient lookup response was incomplete."
          }
          busy = false
        }
      }
    ) { Text(if (isHindi) "मरीज खोजें और सहमति जाँचें" else "Find patient & check consent") }

    if (patientId != null) {
      Card(modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
          Text(patientName, style = MaterialTheme.typography.titleMedium)
          Text(patientCode)
          Text(if (isHindi) "सहमति: सक्रिय" else "Consent: Active")
        }
      }
      Button(
        enabled = !busy && encounterId == null,
        onClick = {
          busy = true; status = ""
          scope.launch {
            val body = JSONObject().put("patientId", patientId).put("mode", "IN_CLINIC")
            val result = backendClient.executeJsonRequest(
              method = "POST", path = "/api/v1/doctor/consultations",
              requestBodyJson = body, responseParser = { it }
            )
            showResult(result) { data ->
              encounterId = data.optString("id").takeIf { it.isNotBlank() }
              if (encounterId == null) status = "Consultation could not be started: missing encounter ID."
            }
            busy = false
          }
        }
      ) { Text(if (isHindi) "सामने बैठकर परामर्श शुरू करें" else "Start in-clinic consultation") }
    }

    if (encounterId != null && !issued) {
      Text(if (isHindi) "2. परामर्श समाप्त करें" else "2. Complete consultation", style = MaterialTheme.typography.titleMedium)
      Text(if (isHindi) "ऑडियो/वीडियो कॉल अभी इस ऐप में कनेक्ट नहीं हैं। यहाँ केवल आमने-सामने परामर्श दर्ज होगा।" else "Audio/video calling is not connected in this app yet. This records an in-clinic consultation only.")
      if (!encounterCompleted) {
        Button(enabled = !busy, onClick = {
          busy = true
          scope.launch {
            val result = backendClient.executeJsonRequest(
              method = "POST", path = "/api/v1/doctor/consultations/$encounterId/complete",
              responseParser = { it }
            )
            showResult(result) {
              encounterCompleted = true
              status = if (isHindi) "परामर्श पूरा हुआ। अब पर्ची भरें।" else "Consultation completed. Enter the prescription."
            }
            busy = false
          }
        }) { Text(if (isHindi) "परामर्श पूरा करें" else "Complete consultation") }
      }

      if (encounterCompleted) {
      Text(if (isHindi) "3. जाँचें, दवाइयाँ और सलाह" else "3. Tests, medicines and advice", style = MaterialTheme.typography.titleMedium)
      OutlinedTextField(
        investigations, { investigations = it }, modifier = Modifier.fillMaxWidth(),
        minLines = 2, label = { Text(if (isHindi) "जाँचें — हर लाइन में जाँच का नाम" else "Investigations — one test per line") }
      )
      OutlinedTextField(
        medicines, { medicines = it }, modifier = Modifier.fillMaxWidth(),
        minLines = 3, label = { Text(if (isHindi) "दवा: नाम|ताकत|रूप|खुराक|रास्ता|कितनी बार|अवधि|निर्देश" else "Medicine: name|strength|form|dose|route|frequency|duration|instructions") }
      )
      OutlinedTextField(
        injectables, { injectables = it }, modifier = Modifier.fillMaxWidth(),
        minLines = 2, label = { Text(if (isHindi) "इंजेक्शन: नाम|ताकत|खुराक|रास्ता|कितनी बार|अवधि|स्थान|निर्देश" else "Injection: name|strength|dose|route|frequency|duration|setting|instructions") }
      )
      OutlinedTextField(
        followUpReason, { followUpReason = it }, modifier = Modifier.fillMaxWidth(),
        label = { Text(if (isHindi) "फॉलोअप जरूरी हो तो कारण" else "Follow-up reason (if required)") }
      )
      OutlinedTextField(
        advice, { advice = it }, modifier = Modifier.fillMaxWidth(), minLines = 3,
        label = { Text(if (isHindi) "मरीज के लिए सलाह" else "Advice for patient") }
      )
      Button(enabled = !busy, onClick = {
        busy = true; status = ""
        scope.launch {
          val result = runCatching { contentJson() }
          if (result.isFailure) {
            status = result.exceptionOrNull()?.message ?: "Invalid prescription"
          } else {
            val content = result.getOrThrow()
            val response = if (prescriptionId == null) {
              backendClient.executeJsonRequest(
                method = "POST", path = "/api/v1/doctor/prescriptions/drafts",
                requestBodyJson = JSONObject().put("encounterId", encounterId).put("content", content),
                responseParser = { it }
              )
            } else {
              backendClient.executeJsonRequest(
                method = "PATCH", path = "/api/v1/doctor/prescriptions/$prescriptionId",
                requestBodyJson = JSONObject().put("content", content),
                responseParser = { it }
              )
            }
            showResult(response) { data ->
              if (prescriptionId == null) prescriptionId = data.optString("id").takeIf { it.isNotBlank() }
              if (prescriptionId != null) savedDraftContent = content.toString()
              status = if (prescriptionId != null) {
                if (isHindi) "ड्राफ्ट सुरक्षित है। नीचे देखकर पुष्टि करें।" else "Draft saved. Review it below before confirmation."
              } else "Draft save response was incomplete."
            }
          }
          busy = false
        }
      }) { Text(if (prescriptionId == null) {
        if (isHindi) "ड्राफ्ट सुरक्षित करें" else "Save prescription draft"
      } else {
        if (isHindi) "बदलाव सुरक्षित करें" else "Save changes"
      }) }
      }
    }

    if (prescriptionId != null && !issued) {
      Card(modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
          Text(if (isHindi) "अंतिम समीक्षा" else "Final review", style = MaterialTheme.typography.titleMedium)
          Text((if (isHindi) "जाँचें: " else "Tests: ") + investigations.ifBlank { "—" })
          Text((if (isHindi) "दवाइयाँ: " else "Medicines: ") + medicines.ifBlank { "—" })
          Text((if (isHindi) "इंजेक्शन: " else "Injectables: ") + injectables.ifBlank { "—" })
          Text((if (isHindi) "फॉलोअप: " else "Follow-up: ") + followUpReason.ifBlank { if (isHindi) "जरूरी नहीं" else "Not required" })
          Text((if (isHindi) "सलाह: " else "Advice: ") + advice.ifBlank { "—" })
        }
      }
      Text(if (isHindi) "पुष्टि करने पर पर्ची मरीज को दिखाई देगी। दवा और खुराक स्वयं जाँचें।" else "Confirming makes this prescription visible to the patient. Check every medicine and dose first.")
      val draftMatchesEditor = savedDraftContent != null &&
        runCatching { contentJson().toString() == savedDraftContent }.getOrDefault(false)
      if (!draftMatchesEditor) {
        Text(
          if (isHindi) "आपने ड्राफ्ट में बदलाव किया है। पर्ची जारी करने से पहले बदलाव सुरक्षित करें।"
          else "The draft has changed. Save the latest edits before issuing the prescription."
        )
      }
      Button(enabled = !busy && draftMatchesEditor, onClick = {
        busy = true
        scope.launch {
          val response = backendClient.executeJsonRequest(
            method = "POST", path = "/api/v1/doctor/prescriptions/$prescriptionId/confirm",
            responseParser = { it }
          )
          showResult(response) {
            issued = true
            status = if (isHindi) "डॉक्टर की पुष्टि पूरी। पर्ची जारी हो गई।" else "Doctor confirmation complete. Prescription issued."
          }
          busy = false
        }
      }) { Text(if (isHindi) "मैंने जाँच लिया — पर्ची जारी करें" else "I reviewed it — issue prescription") }
    }

    if (issued) {
      Text(if (isHindi) "यह पर्ची जारी हो चुकी है। बदलाव के लिए कारण सहित नया संशोधन आवश्यक होगा।" else "Prescription issued. Any change must be a reasoned amendment.")
    }
    if (busy) CircularProgressIndicator()
    if (status.isNotBlank()) Text(status, color = MaterialTheme.colorScheme.primary)
    Spacer(Modifier.height(12.dp))
  }
}
