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
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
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
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.data.remote.BackendApiResult
import com.example.data.remote.BackendDoctorConsultationsRepository
import com.example.data.remote.NityaAyuBackendClient
import com.example.data.remote.RemoteDoctorDirectoryItem
import kotlinx.coroutines.launch
import java.util.Locale

/**
 * Public, read-only doctor discovery. Booking stays disabled until verified payment,
 * cancellation/refund and patient call flows are implemented end-to-end.
 */
@Composable
fun PatientDoctorDirectorySection(
  isHindi: Boolean,
  backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance
) {
  val repository = remember(backendClient) { BackendDoctorConsultationsRepository(backendClient) }
  val scope = rememberCoroutineScope()
  var doctors by remember { mutableStateOf<List<RemoteDoctorDirectoryItem>>(emptyList()) }
  var loading by remember { mutableStateOf(true) }
  var error by remember { mutableStateOf<String?>(null) }
  var searchQuery by remember { mutableStateOf("") }
  val visibleDoctors = doctors
    .filter { doctor ->
      val query = searchQuery.trim().lowercase(Locale.ROOT)
      query.isEmpty() || listOfNotNull(doctor.displayName, doctor.qualification, doctor.city, doctor.registrationAuthority)
        .any { it.lowercase(Locale.ROOT).contains(query) }
    }
    .sortedWith(compareBy<RemoteDoctorDirectoryItem> { when (it.availability) { "ONLINE" -> 0; "BUSY" -> 1; else -> 2 } }.thenBy { it.displayName.lowercase(Locale.ROOT) })

  fun loadDoctors() {
    scope.launch {
      loading = true
      error = null
      when (val result = repository.listPublicDoctors()) {
        is BackendApiResult.Success -> doctors = result.data
        is BackendApiResult.Unauthorized -> error = if (isHindi) result.messageHi else result.messageEn
        is BackendApiResult.OfflineMode -> error = if (isHindi) result.messageHi else result.messageEn
        is BackendApiResult.ApiError -> error = if (isHindi) result.messageHi else result.messageEn
        is BackendApiResult.NetworkError -> error = if (isHindi) result.messageHi else result.messageEn
        is BackendApiResult.ValidationError -> error = if (isHindi) result.messageHi else result.messageEn
      }
      loading = false
    }
  }

  LaunchedEffect(repository) { loadDoctors() }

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
      Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
      ) {
        Column(modifier = Modifier.weight(1f)) {
          Text(
            text = if (isHindi) "सत्यापित डॉक्टर" else "Verified Doctors",
            fontSize = 17.sp,
            fontWeight = FontWeight.Bold,
            color = Color(0xFF075B49)
          )
          Text(
            text = if (isHindi) "उपलब्ध डॉक्टरों की जानकारी देखें" else "Browse approved doctors and consultation fees",
            fontSize = 12.sp,
            color = Color(0xFF52635D)
          )
        }
        OutlinedButton(onClick = { loadDoctors() }, enabled = !loading) {
          Text(if (isHindi) "रीफ्रेश" else "Refresh")
        }
      }

      if (error != null) {
        Text(error!!, color = Color(0xFFB42318), fontSize = 12.sp)
        Button(onClick = { loadDoctors() }, enabled = !loading) {
          Text(if (isHindi) "फिर प्रयास करें" else "Try again")
        }
      } else if (loading && doctors.isEmpty()) {
        CircularProgressIndicator()
      } else if (doctors.isEmpty()) {
        Text(
          text = if (isHindi) "अभी कोई सत्यापित डॉक्टर सूचीबद्ध नहीं है।" else "No verified doctors are listed right now.",
          fontSize = 13.sp,
          color = Color(0xFF52635D)
        )
      } else {
        OutlinedTextField(
          value = searchQuery,
          onValueChange = { searchQuery = it },
          modifier = Modifier.fillMaxWidth(),
          singleLine = true,
          label = { Text(if (isHindi) "डॉक्टर, योग्यता या शहर खोजें" else "Search doctor, qualification or city") }
        )
        if (visibleDoctors.isEmpty()) {
          Text(if (isHindi) "आपकी खोज से मेल खाते डॉक्टर नहीं मिले।" else "No doctors match your search.", fontSize = 13.sp, color = Color(0xFF66736E))
        }
        visibleDoctors.forEach { doctor ->
          Card(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(12.dp),
            colors = CardDefaults.cardColors(containerColor = Color(0xFFF5F8F6))
          ) {
            Column(
              modifier = Modifier.fillMaxWidth().padding(12.dp),
              verticalArrangement = Arrangement.spacedBy(5.dp)
            ) {
              Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                  text = doctor.displayName,
                  modifier = Modifier.weight(1f),
                  fontWeight = FontWeight.SemiBold,
                  fontSize = 14.sp,
                  color = Color(0xFF173B32),
                  maxLines = 2,
                  overflow = TextOverflow.Ellipsis
                )
                Text(
                  text = when (doctor.availability) {
                    "ONLINE" -> if (isHindi) "ऑनलाइन" else "Online"
                    "BUSY" -> if (isHindi) "व्यस्त" else "Busy"
                    else -> if (isHindi) "ऑफलाइन" else "Offline"
                  },
                  fontSize = 11.sp,
                  fontWeight = FontWeight.Medium,
                  color = when (doctor.availability) {
                    "ONLINE" -> Color(0xFF087443)
                    "BUSY" -> Color(0xFF9A6700)
                    else -> Color(0xFF66736E)
                  }
                )
              }
              doctor.qualification?.let {
                Text(it, fontSize = 12.sp, color = Color(0xFF52635D))
              }
              val details = listOfNotNull(
                doctor.yearsOfExperience?.let { if (isHindi) "$it वर्ष अनुभव" else "$it years experience" },
                doctor.city,
                doctor.registrationNumberMasked?.let { (if (isHindi) "पंजीकरण " else "Reg. ") + it },
                doctor.registrationAuthority?.let { (if (isHindi) "प्राधिकरण " else "Authority: ") + it }
              )
              if (details.isNotEmpty()) {
                Text(details.joinToString(" • "), fontSize = 11.sp, color = Color(0xFF66736E))
              }
              Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                Text(
                  text = (if (isHindi) "वीडियो " else "Video ") + formatFee(doctor.videoFeePaise),
                  fontSize = 12.sp,
                  color = Color(0xFF173B32)
                )
                Text(
                  text = (if (isHindi) "ऑडियो " else "Audio ") + formatFee(doctor.audioFeePaise),
                  fontSize = 12.sp,
                  color = Color(0xFF173B32)
                )
              }
              Spacer(Modifier.height(2.dp))
              Text(
                text = if (isHindi) "परामर्श बुकिंग और भुगतान सुविधा अभी शुरू नहीं हुई है।" else "Consultation booking and payment are not available yet.",
                fontSize = 11.sp,
                color = Color(0xFF7A5B14)
              )
            }
          }
        }
      }
    }
  }
}

private fun formatFee(paise: Int): String =
  if (paise <= 0) "—" else "₹" + String.format(Locale.US, "%.2f", paise / 100.0)
