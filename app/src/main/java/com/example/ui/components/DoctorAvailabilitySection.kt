package com.example.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.data.remote.BackendApiResult
import com.example.data.remote.BackendDoctorConsultationsRepository
import com.example.data.remote.NityaAyuBackendClient
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@Composable
fun DoctorAvailabilitySection(
  isHindi: Boolean,
  backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance,
  onSessionExpired: () -> Unit = {}
) {
  val repository = remember(backendClient) { BackendDoctorConsultationsRepository(backendClient) }
  val scope = rememberCoroutineScope()
  var status by remember { mutableStateOf("OFFLINE") }
  var loading by remember { mutableStateOf(true) }
  var saving by remember { mutableStateOf(false) }
  var error by remember { mutableStateOf<String?>(null) }
  var notice by remember { mutableStateOf<String?>(null) }

  fun applyResult(result: BackendApiResult<com.example.data.remote.RemoteDoctorAvailability>) {
    when (result) {
      is BackendApiResult.Success -> {
        status = result.data.status
        error = null
      }
      is BackendApiResult.Unauthorized -> {
        error = if (isHindi) result.messageHi else result.messageEn
        onSessionExpired()
      }
      is BackendApiResult.OfflineMode -> error = if (isHindi) result.messageHi else result.messageEn
      is BackendApiResult.ApiError -> error = if (isHindi) result.messageHi else result.messageEn
      is BackendApiResult.NetworkError -> error = if (isHindi) result.messageHi else result.messageEn
      is BackendApiResult.ValidationError -> error = if (isHindi) result.messageHi else result.messageEn
    }
  }

  fun refresh() {
    scope.launch {
      loading = true
      applyResult(repository.getAvailability())
      loading = false
    }
  }

  fun change(next: String) {
    scope.launch {
      saving = true
      error = null
      notice = null
      val result = repository.setAvailability(next)
      when (result) {
        is BackendApiResult.Success -> {
          status = result.data.status
          notice = when (status) {
            "ONLINE" -> if (isHindi) "आपकी ऑनलाइन उपस्थिति सहेजी गई है। मरीजों की लाइव बुकिंग और कॉल अभी भुगतान सत्यापन तथा सुरक्षित कॉल सुविधा तैयार होने तक बंद हैं।" else "Your online presence is saved. Patient live bookings and calls remain disabled until payment verification and secure calling are ready."
            "BUSY" -> if (isHindi) "आप व्यस्त हैं; नए अनुरोध नहीं आएँगे।" else "You are busy; new requests will not be offered."
            else -> if (isHindi) "आप ऑफलाइन हैं।" else "You are offline."
          }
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

  LaunchedEffect(repository) {
    applyResult(repository.getAvailability())
    loading = false
  }

  LaunchedEffect(repository, status) {
    if (status == "OFFLINE" || status == "DISCONNECTED") return@LaunchedEffect
    while (true) {
      delay(25_000)
      when (val result = repository.sendAvailabilityHeartbeat()) {
        is BackendApiResult.Success -> if (!result.data) {
          error = if (isHindi) "सर्वर ने उपस्थिति अपडेट नहीं की। स्थिति रीफ्रेश करें।" else "Server did not confirm presence. Refresh status."
        }
        is BackendApiResult.Unauthorized -> { error = if (isHindi) result.messageHi else result.messageEn; onSessionExpired(); break }
        is BackendApiResult.OfflineMode -> { error = if (isHindi) result.messageHi else result.messageEn; break }
        is BackendApiResult.ApiError -> { error = if (isHindi) result.messageHi else result.messageEn; break }
        is BackendApiResult.NetworkError -> { error = if (isHindi) result.messageHi else result.messageEn; break }
        is BackendApiResult.ValidationError -> { error = if (isHindi) result.messageHi else result.messageEn; break }
      }
    }
  }

  Card(
    modifier = Modifier.fillMaxWidth(),
    shape = RoundedCornerShape(16.dp),
    colors = CardDefaults.cardColors(containerColor = Color.White),
    elevation = CardDefaults.cardElevation(defaultElevation = 2.dp)
  ) {
    Column(
      modifier = Modifier.fillMaxWidth().padding(16.dp),
      verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
      Text(
        text = if (isHindi) "डॉक्टर उपलब्धता" else "Doctor availability",
        fontWeight = FontWeight.Bold,
        fontSize = 17.sp,
        color = Color(0xFF075B49)
      )
      Text(
        text = when (status) {
          "ONLINE" -> if (isHindi) "ऑनलाइन — नए अनुरोध आ सकते हैं" else "ONLINE — new requests may arrive"
          "BUSY" -> if (isHindi) "व्यस्त — नए अनुरोध बंद" else "BUSY — new requests paused"
          else -> if (isHindi) "ऑफलाइन — नए अनुरोध बंद" else "OFFLINE — new requests paused"
        },
        color = when (status) {
          "ONLINE" -> Color(0xFF087443)
          "BUSY" -> Color(0xFF9A6700)
          else -> Color(0xFF66736E)
        },
        fontWeight = FontWeight.SemiBold
      )
      if (error != null) Text(error!!, color = Color(0xFFB42318), fontSize = 12.sp)
      if (notice != null) Text(notice!!, color = Color(0xFF087443), fontSize = 12.sp)
      Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Button(
          onClick = { change("ONLINE") },
          enabled = !loading && !saving && status != "ONLINE",
          colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF075B49))
        ) { Text(if (isHindi) "ऑनलाइन" else "Online") }
        OutlinedButton(onClick = { change("BUSY") }, enabled = !loading && !saving && status != "BUSY") {
          Text(if (isHindi) "व्यस्त" else "Busy")
        }
        OutlinedButton(onClick = { change("OFFLINE") }, enabled = !loading && !saving && status != "OFFLINE") {
          Text(if (isHindi) "ऑफलाइन" else "Offline")
        }
      }
      OutlinedButton(onClick = { refresh() }, enabled = !loading && !saving) {
        Text(if (isHindi) "स्थिति रीफ्रेश करें" else "Refresh status")
      }
      if (loading || saving) CircularProgressIndicator()
      Text(
        text = if (isHindi) "सक्रिय परामर्श के दौरान सर्वर आपको BUSY रखेगा। इंटरनेट/ऐप बंद होने पर heartbeat रुकने से मरीजों को आपकी स्थिति OFFLINE दिखेगी।" else "During an active consultation the server keeps you BUSY. If the app or network stops, the heartbeat expires and patients see you as OFFLINE.",
        color = Color(0xFF52635D),
        fontSize = 11.sp
      )
    }
  }
}
