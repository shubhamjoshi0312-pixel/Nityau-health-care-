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
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.data.remote.BackendApiResult
import com.example.data.remote.BackendDoctorConsultationsRepository
import com.example.data.remote.NityaAyuBackendClient
import com.example.data.remote.RemoteDoctorIncomingConsultation
import com.example.data.remote.RemoteDoctorActiveConsultation
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.Duration
import java.util.Locale

@Composable
fun DoctorIncomingConsultationsSection(
  isHindi: Boolean,
  backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance,
  onSessionExpired: () -> Unit = {}
) {
  val repository = remember(backendClient) { BackendDoctorConsultationsRepository(backendClient) }
  val scope = rememberCoroutineScope()
  var requests by remember { mutableStateOf<List<RemoteDoctorIncomingConsultation>>(emptyList()) }
  var activeConsultations by remember { mutableStateOf<List<RemoteDoctorActiveConsultation>>(emptyList()) }
  var loading by remember { mutableStateOf(true) }
  var actingId by remember { mutableStateOf<String?>(null) }
  var error by remember { mutableStateOf<String?>(null) }
  var notice by remember { mutableStateOf<String?>(null) }
  var nowMillis by remember { mutableStateOf(System.currentTimeMillis()) }

  LaunchedEffect(Unit) {
    while (true) {
      nowMillis = System.currentTimeMillis()
      delay(1_000)
    }
  }

  val load: suspend () -> Unit = {
    when (val activeResult = repository.listDoctorActiveConsultations()) {
      is BackendApiResult.Success -> activeConsultations = activeResult.data
      is BackendApiResult.Unauthorized -> { error = if (isHindi) activeResult.messageHi else activeResult.messageEn; onSessionExpired() }
      is BackendApiResult.OfflineMode -> error = if (isHindi) activeResult.messageHi else activeResult.messageEn
      is BackendApiResult.ApiError -> error = if (isHindi) activeResult.messageHi else activeResult.messageEn
      is BackendApiResult.NetworkError -> error = if (isHindi) activeResult.messageHi else activeResult.messageEn
      is BackendApiResult.ValidationError -> error = if (isHindi) activeResult.messageHi else activeResult.messageEn
    }
    when (val result = repository.listIncoming()) {
      is BackendApiResult.Success -> { requests = result.data; error = null }
      is BackendApiResult.Unauthorized -> { error = if (isHindi) result.messageHi else result.messageEn; onSessionExpired() }
      is BackendApiResult.OfflineMode -> error = if (isHindi) result.messageHi else result.messageEn
      is BackendApiResult.ApiError -> error = if (isHindi) result.messageHi else result.messageEn
      is BackendApiResult.NetworkError -> error = if (isHindi) result.messageHi else result.messageEn
      is BackendApiResult.ValidationError -> error = if (isHindi) result.messageHi else result.messageEn
    }
    loading = false
  }

  LaunchedEffect(repository) {
    while (true) {
      load()
      delay(10_000)
    }
  }

  fun respond(id: String, accept: Boolean) {
    scope.launch {
      actingId = id
      error = null
      notice = null
      val result = if (accept) repository.accept(id) else repository.decline(id)
      when (result) {
        is BackendApiResult.Success -> {
          if (result.data) {
            notice = if (accept) {
              if (isHindi) "अनुरोध स्वीकार हुआ। सुरक्षित कॉल स्क्रीन अभी उपलब्ध नहीं है।" else "Request accepted. The secure call screen is not available yet."
            } else {
              if (isHindi) "अनुरोध अस्वीकार किया गया।" else "Request declined."
            }
            load()
          } else {
            error = if (isHindi) "सर्वर ने अनुरोध की पुष्टि नहीं की। सूची रीफ्रेश करें।" else "The server did not confirm the requested change. Refresh the list."
          }
        }
        is BackendApiResult.Unauthorized -> { error = if (isHindi) result.messageHi else result.messageEn; onSessionExpired() }
        is BackendApiResult.OfflineMode -> error = if (isHindi) result.messageHi else result.messageEn
        is BackendApiResult.ApiError -> error = if (isHindi) result.messageHi else result.messageEn
        is BackendApiResult.NetworkError -> error = if (isHindi) result.messageHi else result.messageEn
        is BackendApiResult.ValidationError -> error = if (isHindi) result.messageHi else result.messageEn
      }
      actingId = null
    }
  }

  Card(
    modifier = Modifier.fillMaxWidth(),
    shape = RoundedCornerShape(16.dp),
    colors = CardDefaults.cardColors(containerColor = Color.White),
    elevation = CardDefaults.cardElevation(defaultElevation = 2.dp)
  ) {
    Column(modifier = Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
      Text(
        text = if (isHindi) "लाइव परामर्श अनुरोध" else "Live Consultation Requests",
        fontWeight = FontWeight.Bold,
        fontSize = 17.sp,
        color = Color(0xFF075B49)
      )
      Text(
        text = if (isHindi) "केवल भुगतान सत्यापन के बाद भेजे गए अनुरोध यहाँ दिखाई देंगे। मरीज की पहचान स्वीकार करने से पहले छिपी रहती है।" else "Only requests released after trusted payment verification appear here. Patient identity stays hidden before acceptance.",
        fontSize = 12.sp,
        color = Color(0xFF52635D)
      )
      if (error != null) Text(error!!, color = Color(0xFFB42318), fontSize = 12.sp)
      if (notice != null) Text(notice!!, color = Color(0xFF087443), fontSize = 12.sp)
      if (activeConsultations.isNotEmpty()) {
        Text(if (isHindi) "सक्रिय परामर्श" else "Active consultations", fontWeight = FontWeight.SemiBold, color = Color(0xFF075B49))
        activeConsultations.forEach { active ->
          Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("${active.mode} • ${active.status.replace('_', ' ')}", fontWeight = FontWeight.SemiBold, color = Color(0xFF173B32))
            DoctorConsultationCallPanel(backendClient = backendClient, consultationId = active.id, mode = active.mode, isHindi = isHindi, onDisconnected = { scope.launch { load() } })
          }
        }
      }
      if (loading && requests.isEmpty() && activeConsultations.isEmpty()) {
        CircularProgressIndicator()
      } else if (requests.isEmpty()) {
        Text(if (isHindi) "अभी कोई भुगतान-सत्यापित अनुरोध नहीं है।" else "No payment-verified requests right now.", fontSize = 13.sp)
      } else {
        requests.forEach { request ->
          val secondsLeft = remember(request.expiresAt, nowMillis) {
            runCatching {
              Duration.between(Instant.ofEpochMilli(nowMillis), Instant.parse(request.expiresAt)).seconds.coerceAtLeast(0)
            }.getOrDefault(0)
          }
          Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(
              text = "${request.mode} • ₹${String.format(Locale.US, "%.2f", request.feePaise / 100.0)}",
              fontWeight = FontWeight.SemiBold,
              color = Color(0xFF173B32)
            )
            Text(
              text = if (isHindi) "उत्तर देने का शेष समय: ${secondsLeft} सेकंड" else "Response time remaining: ${secondsLeft}s",
              fontSize = 12.sp,
              color = Color(0xFF52635D)
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
              Button(
                onClick = {},
                enabled = false,
                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF075B49))
              ) { Text(if (isHindi) "कॉल स्क्रीन तैयार होने पर उपलब्ध होगा" else "Available when call screen is ready") }
              OutlinedButton(
                onClick = { respond(request.id, false) },
                enabled = actingId == null && secondsLeft > 0
              ) { Text(if (isHindi) "अस्वीकार" else "Decline") }
              if (actingId == request.id) {
                Spacer(Modifier.width(4.dp))
                CircularProgressIndicator()
              }
            }
          }
        }
      }
      Text(
        text = if (isHindi) "सुरक्षित LiveKit कॉल स्क्रीन, माइक्रोफोन/कैमरा अनुमति और मरीज की जानकारी के अनुमति-नियम तैयार होने तक अनुरोध स्वीकार करना बंद है। आप अनुरोध अस्वीकार कर सकते हैं।" else "Accept is disabled until the secure LiveKit call screen, microphone/camera permissions and patient-data access controls are ready. You can still decline a request.",
        fontSize = 11.sp,
        color = Color(0xFF7A5B14)
      )
    }
  }
}
