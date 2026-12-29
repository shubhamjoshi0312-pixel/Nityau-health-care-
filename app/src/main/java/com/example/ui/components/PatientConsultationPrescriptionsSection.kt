package com.example.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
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
import com.example.data.remote.RemotePatientConsultationPrescription
import kotlinx.coroutines.launch

@Composable
fun PatientConsultationPrescriptionsSection(
  isHindi: Boolean,
  backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance,
  onSessionExpired: () -> Unit = {}
) {
  val repository = remember(backendClient) { BackendDoctorConsultationsRepository(backendClient) }
  val scope = rememberCoroutineScope()
  var prescriptions by remember { mutableStateOf<List<RemotePatientConsultationPrescription>>(emptyList()) }
  var loading by remember { mutableStateOf(true) }
  var error by remember { mutableStateOf<String?>(null) }

  suspend fun refresh() {
    loading = true
    when (val result = repository.listPatientPrescriptions()) {
      is BackendApiResult.Success -> {
        prescriptions = result.data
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
    loading = false
  }

  LaunchedEffect(repository) { refresh() }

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
      Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(
          text = if (isHindi) "डॉक्टर की पर्चियाँ" else "Doctor Prescriptions",
          fontWeight = FontWeight.Bold,
          fontSize = 17.sp,
          color = Color(0xFF075B49)
        )
        OutlinedButton(
          onClick = { scope.launch { refresh() } },
          enabled = !loading
        ) { Text(if (isHindi) "रीफ्रेश" else "Refresh") }
      }
      Text(
        text = if (isHindi) "यहाँ केवल पूरी हुई परामर्श की डॉक्टर द्वारा अंतिम रूप से जारी पर्चियाँ दिखाई देंगी।" else "Only prescriptions finalized by your doctor after a completed consultation appear here.",
        fontSize = 12.sp,
        color = Color(0xFF52635D)
      )
      if (loading && prescriptions.isEmpty()) {
        CircularProgressIndicator()
      } else if (error != null) {
        Text(error!!, color = Color(0xFFB42318), fontSize = 12.sp)
        Button(onClick = { scope.launch { refresh() } }) {
          Text(if (isHindi) "दोबारा कोशिश करें" else "Try again")
        }
      } else if (prescriptions.isEmpty()) {
        Text(
          text = if (isHindi) "अभी कोई अंतिम पर्ची उपलब्ध नहीं है।" else "No finalized prescriptions are available yet.",
          fontSize = 13.sp,
          color = Color(0xFF52635D)
        )
      } else {
        prescriptions.forEach { prescription ->
          Column(
            modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp),
            verticalArrangement = Arrangement.spacedBy(5.dp)
          ) {
            Text(
              text = prescription.diagnosis?.takeIf { it.isNotBlank() }
                ?: if (isHindi) "परामर्श पर्ची" else "Consultation prescription",
              fontWeight = FontWeight.SemiBold,
              color = Color(0xFF173B32)
            )
            Text(
              text = if (isHindi) "परामर्श: ${prescription.mode}" else "Consultation: ${prescription.mode}",
              fontSize = 11.sp,
              color = Color(0xFF52635D)
            )
            prescription.items.forEach { item ->
              Column(modifier = Modifier.padding(start = 8.dp, top = 3.dp)) {
                Text(
                  text = "${item.itemType.replace('_', ' ')} • ${item.displayName}",
                  fontSize = 13.sp,
                  fontWeight = FontWeight.Medium,
                  color = Color(0xFF173B32)
                )
                val details = listOfNotNull(
                  item.dosage,
                  item.route,
                  item.frequency,
                  item.durationDays?.let { if (isHindi) "${it} दिन" else "${it} days" },
                  item.instructions
                ).filter { it.isNotBlank() }
                if (details.isNotEmpty()) {
                  Text(details.joinToString(" • "), fontSize = 12.sp, color = Color(0xFF52635D))
                }
              }
            }
            prescription.advice?.takeIf { it.isNotBlank() }?.let {
              Text(
                text = (if (isHindi) "सलाह: " else "Advice: ") + it,
                fontSize = 12.sp,
                color = Color(0xFF52635D)
              )
            }
            prescription.followUpInstructions?.takeIf { it.isNotBlank() }?.let {
              Text(
                text = (if (isHindi) "फॉलो-अप: " else "Follow-up: ") + it,
                fontSize = 12.sp,
                color = Color(0xFF52635D)
              )
            }
          }
        }
      }
    }
  }
}
