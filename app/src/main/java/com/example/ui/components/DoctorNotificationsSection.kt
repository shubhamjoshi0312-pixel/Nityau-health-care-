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
import com.example.data.remote.RemoteDoctorNotification
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@Composable
fun DoctorNotificationsSection(
  isHindi: Boolean,
  backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance,
  onSessionExpired: () -> Unit = {}
) {
  val repository = remember(backendClient) { BackendDoctorConsultationsRepository(backendClient) }
  val scope = rememberCoroutineScope()
  var items by remember { mutableStateOf<List<RemoteDoctorNotification>>(emptyList()) }
  var unreadCount by remember { mutableStateOf(0) }
  var loading by remember { mutableStateOf(true) }
  var acting by remember { mutableStateOf(false) }
  var error by remember { mutableStateOf<String?>(null) }
  var notice by remember { mutableStateOf<String?>(null) }

  suspend fun refresh() {
    when (val result = repository.listDoctorNotifications()) {
      is BackendApiResult.Success -> {
        items = result.data.items
        unreadCount = result.data.unreadCount
        error = null
      }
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
      refresh()
      delay(30_000)
    }
  }

  fun markRead(notificationId: String) {
    scope.launch {
      acting = true
      when (val result = repository.markDoctorNotificationRead(notificationId)) {
        is BackendApiResult.Success -> if (result.data) refresh()
        is BackendApiResult.Unauthorized -> { error = if (isHindi) result.messageHi else result.messageEn; onSessionExpired() }
        is BackendApiResult.OfflineMode -> error = if (isHindi) result.messageHi else result.messageEn
        is BackendApiResult.ApiError -> error = if (isHindi) result.messageHi else result.messageEn
        is BackendApiResult.NetworkError -> error = if (isHindi) result.messageHi else result.messageEn
        is BackendApiResult.ValidationError -> error = if (isHindi) result.messageHi else result.messageEn
      }
      acting = false
    }
  }

  Card(
    modifier = Modifier.fillMaxWidth(),
    shape = RoundedCornerShape(16.dp),
    colors = CardDefaults.cardColors(containerColor = Color.White),
    elevation = CardDefaults.cardElevation(defaultElevation = 2.dp)
  ) {
    Column(modifier = Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
      Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Column(modifier = Modifier.weight(1f)) {
          Text(if (isHindi) "डॉक्टर सूचनाएँ" else "Doctor notifications", fontWeight = FontWeight.Bold, fontSize = 17.sp, color = Color(0xFF075B49))
          Text(if (isHindi) "अपठित: $unreadCount" else "Unread: $unreadCount", fontSize = 12.sp, color = Color(0xFF52635D))
        }
        OutlinedButton(onClick = { scope.launch { refresh() } }, enabled = !acting) {
          Text(if (isHindi) "रीफ्रेश" else "Refresh")
        }
      }
      if (error != null) Text(error!!, color = Color(0xFFB42318), fontSize = 12.sp)
      if (notice != null) Text(notice!!, color = Color(0xFF087443), fontSize = 12.sp)
      if (unreadCount > 0) {
        Button(onClick = {
          scope.launch {
            acting = true
            when (val result = repository.markAllDoctorNotificationsRead()) {
              is BackendApiResult.Success -> { notice = if (isHindi) "${result.data} सूचनाएँ पढ़ी गईं।" else "${result.data} notifications marked read."; refresh() }
              is BackendApiResult.Unauthorized -> { error = if (isHindi) result.messageHi else result.messageEn; onSessionExpired() }
              is BackendApiResult.OfflineMode -> error = if (isHindi) result.messageHi else result.messageEn
              is BackendApiResult.ApiError -> error = if (isHindi) result.messageHi else result.messageEn
              is BackendApiResult.NetworkError -> error = if (isHindi) result.messageHi else result.messageEn
              is BackendApiResult.ValidationError -> error = if (isHindi) result.messageHi else result.messageEn
            }
            acting = false
          }
        }, enabled = !acting) { Text(if (isHindi) "सभी पढ़ें" else "Mark all read") }
      }
      if (loading && items.isEmpty()) CircularProgressIndicator()
      else if (items.isEmpty()) Text(if (isHindi) "अभी कोई सूचना नहीं है।" else "No notifications yet.", fontSize = 13.sp)
      else items.forEach { item ->
        Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
          Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text(if (isHindi) item.titleHi else item.titleEn, fontWeight = FontWeight.SemiBold, color = Color(0xFF173B32), modifier = Modifier.weight(1f))
            if (item.readAt == null) Text(if (isHindi) "नई" else "New", color = Color(0xFF087443), fontSize = 11.sp)
          }
          Text(if (isHindi) item.bodyHi else item.bodyEn, fontSize = 12.sp, color = Color(0xFF52635D))
          if (item.readAt == null) {
            OutlinedButton(onClick = { markRead(item.id) }, enabled = !acting) {
              Text(if (isHindi) "पढ़ लिया" else "Mark read")
            }
          }
        }
      }
      Text(if (isHindi) "सूचनाएँ सर्वर से सुरक्षित रूप से लोड होती हैं; हर 30 सेकंड में अपडेट जाँचा जाता है।" else "Notifications are loaded securely from the server and refreshed every 30 seconds.", fontSize = 10.sp, color = Color(0xFF7A5B14))
    }
  }
}
