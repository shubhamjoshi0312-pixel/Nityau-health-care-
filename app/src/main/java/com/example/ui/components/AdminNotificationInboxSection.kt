package com.example.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.DoneAll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.data.remote.*
import com.example.ui.theme.*
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private val ADMIN_NOTIFICATION_ROLES = setOf(
  "SUPER_ADMIN", "OPERATIONS_ADMIN", "FINANCE_ADMIN", "CLINICAL_ADMIN", "SUPPORT_ADMIN"
)

/** Role-filtered Admin inbox backed exclusively by the authenticated Admin API. */
@Composable
fun AdminNotificationInboxSection(
  staffRole: String,
  isHindi: Boolean,
  backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance,
  onSessionExpired: (SessionInvalidationEvent) -> Unit = {}
) {
  if (staffRole.uppercase() !in ADMIN_NOTIFICATION_ROLES) return

  val scope = rememberCoroutineScope()
  val lifecycleOwner = LocalLifecycleOwner.current
  var isScreenResumed by remember { mutableStateOf(lifecycleOwner.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) }

  DisposableEffect(lifecycleOwner) {
    val observer = LifecycleEventObserver { _, event ->
      isScreenResumed = event == Lifecycle.Event.ON_RESUME
    }
    lifecycleOwner.lifecycle.addObserver(observer)
    onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
  }
  val repository = remember(backendClient) { BackendAdminNotificationsRepository(backendClient) }
  var inbox by remember { mutableStateOf<RemoteAdminNotificationInboxDto?>(null) }
  var loading by remember { mutableStateOf(false) }
  var error by remember { mutableStateOf<String?>(null) }
  var actionBusy by remember { mutableStateOf(false) }

  fun loadInbox() {
    if (loading) return
    if (!backendClient.isBackendConfigured || !backendClient.hasActiveSessionToken()) {
      error = if (isHindi) "सत्यापित एडमिन सर्वर सत्र उपलब्ध नहीं है।" else "Verified Admin server session is unavailable."
      inbox = null
      return
    }
    scope.launch {
      loading = true
      when (val result = repository.listNotifications()) {
        is BackendApiResult.Success -> { inbox = result.data; error = null }
        is BackendApiResult.Unauthorized -> {
          error = if (isHindi) result.messageHi else result.messageEn
          backendClient.lastSessionInvalidation?.let(onSessionExpired)
        }
        is BackendApiResult.OfflineMode -> error = if (isHindi) result.messageHi else result.messageEn
        is BackendApiResult.ValidationError -> error = if (isHindi) result.messageHi else result.messageEn
        is BackendApiResult.ApiError -> error = if (isHindi) result.messageHi else result.messageEn
        is BackendApiResult.NetworkError -> error = if (isHindi) result.messageHi else result.messageEn
      }
      loading = false
    }
  }

  LaunchedEffect(staffRole, backendClient, isScreenResumed) {
    if (isScreenResumed) {
      loadInbox()
      while (isScreenResumed) {
        delay(30_000)
        if (isScreenResumed) loadInbox()
      }
    }
  }

  Card(
    shape = RoundedCornerShape(16.dp),
    colors = CardDefaults.cardColors(containerColor = CardWhite),
    border = BorderStroke(1.dp, BorderMuted),
    modifier = Modifier.fillMaxWidth().testTag("admin_notification_inbox")
  ) {
    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
      Row(verticalAlignment = Alignment.CenterVertically) {
        Icon(Icons.Filled.Notifications, contentDescription = null, tint = NityaDeepEmerald)
        Spacer(Modifier.width(8.dp))
        Column(Modifier.weight(1f)) {
          Text(if (isHindi) "एडमिन नोटिफिकेशन" else "Admin Notifications",
            fontWeight = FontWeight.Bold, fontSize = 15.sp, color = TextDark)
          Text(
            if (isHindi) "अपठित: ${inbox?.unreadCount ?: 0}" else "Unread: ${inbox?.unreadCount ?: 0}",
            fontSize = 12.sp, color = TextMuted
          )
        }
        IconButton(onClick = { loadInbox() }, enabled = !loading) {
          Icon(Icons.Filled.Refresh, contentDescription = if (isHindi) "रीफ्रेश" else "Refresh")
        }
        IconButton(
          onClick = {
            scope.launch {
              actionBusy = true
              when (val result = repository.markAllRead()) {
                is BackendApiResult.Success -> loadInbox()
                is BackendApiResult.Unauthorized -> {
                  error = if (isHindi) result.messageHi else result.messageEn
                  backendClient.lastSessionInvalidation?.let(onSessionExpired)
                }
                is BackendApiResult.OfflineMode -> error = if (isHindi) result.messageHi else result.messageEn
                is BackendApiResult.ValidationError -> error = if (isHindi) result.messageHi else result.messageEn
                is BackendApiResult.ApiError -> error = if (isHindi) result.messageHi else result.messageEn
                is BackendApiResult.NetworkError -> error = if (isHindi) result.messageHi else result.messageEn
              }
              actionBusy = false
            }
          },
          enabled = (inbox?.unreadCount ?: 0) > 0 && !actionBusy
        ) {
          Icon(Icons.Filled.DoneAll, contentDescription = if (isHindi) "सभी पढ़ें" else "Mark all read")
        }
      }

      if (!backendClient.isBackendConfigured) {
        Text(
          if (isHindi) "बैकएंड URL कॉन्फ़िगर नहीं है; लाइव नोटिफिकेशन उपलब्ध नहीं।"
          else "Backend URL is not configured; live notifications are unavailable.",
          color = TextMuted, fontSize = 12.sp
        )
      }
      error?.let { Text(it, color = EmergencyRed, fontSize = 12.sp) }
      if (loading && inbox == null) {
        LinearProgressIndicator(Modifier.fillMaxWidth())
      }
      val notifications = inbox?.items.orEmpty()
      if (!loading && inbox != null && notifications.isEmpty()) {
        Text(
          if (isHindi) "अभी कोई लंबित एडमिन सूचना नहीं है।"
          else "There are no pending Admin notifications.",
          color = TextMuted, fontSize = 12.sp
        )
      }
      LazyColumn(modifier = Modifier.heightIn(max = 420.dp)) {
        items(notifications, key = { it.id }) { notification ->
        Card(
          shape = RoundedCornerShape(10.dp),
          colors = CardDefaults.cardColors(containerColor = if (notification.isRead) SurfaceBackground else AyuvdwarSoftMint),
          border = BorderStroke(1.dp, BorderMuted),
          modifier = Modifier.fillMaxWidth()
        ) {
          Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
              Text(notification.title, modifier = Modifier.weight(1f),
                fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = TextDark)
              if (!notification.isRead) {
                Text(if (isHindi) "नई" else "NEW", color = NityaDeepEmerald,
                  fontSize = 10.sp, fontWeight = FontWeight.Bold)
              }
            }
            Text(notification.message, color = TextMuted, fontSize = 12.sp)
            if (notification.category == "PAYMENT_VERIFICATION") {
              Text(
                if (isHindi) "भुगतान की बैंक एंट्री जाँचकर ही पुष्टि करें।"
                else "Verify the bank credit before confirming this payment.",
                color = WarningAmber, fontSize = 11.sp, fontWeight = FontWeight.Medium
              )
            }
            if (!notification.isRead) {
              TextButton(
                onClick = {
                  scope.launch {
                    actionBusy = true
                    when (val result = repository.markRead(notification.id)) {
                      is BackendApiResult.Success -> loadInbox()
                      is BackendApiResult.Unauthorized -> {
                        error = if (isHindi) result.messageHi else result.messageEn
                        backendClient.lastSessionInvalidation?.let(onSessionExpired)
                      }
                      is BackendApiResult.OfflineMode -> error = if (isHindi) result.messageHi else result.messageEn
                      is BackendApiResult.ValidationError -> error = if (isHindi) result.messageHi else result.messageEn
                      is BackendApiResult.ApiError -> error = if (isHindi) result.messageHi else result.messageEn
                      is BackendApiResult.NetworkError -> error = if (isHindi) result.messageHi else result.messageEn
                    }
                    actionBusy = false
                  }
                },
                enabled = !actionBusy
              ) { Text(if (isHindi) "पढ़ लिया" else "Mark read") }
            }
          }
        }
        }
      }
      Text(
        if (isHindi) "सूचनाएँ सुरक्षित एडमिन API से आती हैं; भूमिका के अनुसार सर्वर इन्हें सीमित करता है।"
        else "Notifications are loaded from the protected Admin API and filtered by server-side role permissions.",
        color = TextMuted, fontSize = 10.sp
      )
    }
  }
}
