package com.example.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.example.data.remote.AdminNotificationsRepository
import com.example.data.remote.AppSessionState
import com.example.data.remote.BackendApiResult
import com.example.data.remote.NityaAyuBackendClient
import com.example.data.remote.RemoteAdminNotification
import com.example.data.remote.RemoteAuthenticatedUser
import kotlinx.coroutines.launch

private val ADMIN_PORTAL_ROLES = setOf(
  "SUPER_ADMIN",
  "OPERATIONS_ADMIN",
  "FINANCE_ADMIN",
  "CLINICAL_ADMIN",
  "SUPPORT_ADMIN"
)

@androidx.compose.runtime.Composable
fun AdminNotificationsScreen(
  backendClient: NityaAyuBackendClient,
  authenticatedUser: RemoteAuthenticatedUser?,
  appSessionState: AppSessionState,
  isHindi: Boolean,
  onSessionExpired: () -> Unit
) {
  val isAuthorized = appSessionState == AppSessionState.SERVER_AUTHENTICATED &&
    authenticatedUser != null &&
    authenticatedUser.isActive &&
    authenticatedUser.role in ADMIN_PORTAL_ROLES &&
    backendClient.hasActiveSessionToken()
  val repository = remember(backendClient) { AdminNotificationsRepository(backendClient) }
  val scope = rememberCoroutineScope()
  var notifications by remember { mutableStateOf<List<RemoteAdminNotification>>(emptyList()) }
  var unreadCount by remember { mutableStateOf(0) }
  var isLoading by remember { mutableStateOf(false) }
  var errorMessage by remember { mutableStateOf<String?>(null) }
  var actionMessage by remember { mutableStateOf<String?>(null) }

  fun handleFailure(result: BackendApiResult<*>) {
    when (result) {
      is BackendApiResult.Unauthorized -> {
        errorMessage = if (isHindi) result.messageHi else result.messageEn
        onSessionExpired()
      }
      is BackendApiResult.OfflineMode ->
        errorMessage = if (isHindi) result.messageHi else result.messageEn
      is BackendApiResult.NetworkError ->
        errorMessage = if (isHindi) result.messageHi else result.messageEn
      is BackendApiResult.ApiError ->
        errorMessage = if (isHindi) result.messageHi else result.messageEn
      is BackendApiResult.ValidationError ->
        errorMessage = if (isHindi) result.messageHi else result.messageEn
      else -> errorMessage = if (isHindi) "सूचना लोड नहीं हो सकी।" else "Unable to load notifications."
    }
  }

  fun refresh() {
    if (!isAuthorized) return
    scope.launch {
      isLoading = true
      errorMessage = null
      actionMessage = null
      when (val result = repository.loadNotifications()) {
        is BackendApiResult.Success -> {
          notifications = result.data.items
          unreadCount = result.data.unreadCount
        }
        else -> handleFailure(result)
      }
      isLoading = false
    }
  }

  LaunchedEffect(authenticatedUser?.id, appSessionState) {
    if (isAuthorized) refresh()
  }

  if (!isAuthorized) {
    Column(
      modifier = Modifier.fillMaxSize().padding(24.dp),
      verticalArrangement = Arrangement.spacedBy(10.dp),
      horizontalAlignment = Alignment.CenterHorizontally
    ) {
      Text(
        text = if (isHindi) "प्रशासनिक प्रवेश उपलब्ध नहीं है" else "Admin access unavailable",
        style = MaterialTheme.typography.titleLarge,
        fontWeight = FontWeight.Bold
      )
      Text(
        text = if (isHindi) "कृपया सक्रिय Admin खाते से ऑनलाइन लॉगिन करें।" else "Sign in online with an active administrator account.",
        style = MaterialTheme.typography.bodyMedium
      )
    }
    return
  }

  Column(
    modifier = Modifier.fillMaxSize().padding(16.dp),
    verticalArrangement = Arrangement.spacedBy(12.dp)
  ) {
    Row(
      modifier = Modifier.fillMaxWidth(),
      verticalAlignment = Alignment.CenterVertically
    ) {
      Column(modifier = Modifier.weight(1f)) {
        Text(
          text = if (isHindi) "प्रशासन नियंत्रण केंद्र" else "Admin Control Center",
          style = MaterialTheme.typography.titleLarge,
          fontWeight = FontWeight.Bold
        )
        Text(
          text = authenticatedUser?.role ?: "",
          style = MaterialTheme.typography.bodySmall
        )
      }
      OutlinedButton(onClick = { refresh() }, enabled = !isLoading) {
        Text(if (isHindi) "रीफ्रेश" else "Refresh")
      }
    }

    Card(
      modifier = Modifier.fillMaxWidth(),
      colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)
    ) {
      Row(
        modifier = Modifier.fillMaxWidth().padding(16.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
      ) {
        Column {
          Text(if (isHindi) "नई प्रशासनिक सूचनाएँ" else "Unread admin notifications")
          Text(
            text = unreadCount.toString(),
            style = MaterialTheme.typography.headlineMedium,
            fontWeight = FontWeight.Bold
          )
        }
        OutlinedButton(
          onClick = {
            scope.launch {
              isLoading = true
              errorMessage = null
              when (val result = repository.markAllRead()) {
                is BackendApiResult.Success -> {
                  actionMessage = if (isHindi) {
                    result.data.toString() + " सूचनाएँ पढ़ी हुई चिह्नित की गईं।"
                  } else {
                    result.data.toString() + " notifications marked as read."
                  }
                  refresh()
                }
                else -> handleFailure(result)
              }
              isLoading = false
            }
          },
          enabled = unreadCount > 0 && !isLoading
        ) {
          Text(if (isHindi) "सभी पढ़ें" else "Mark all read")
        }
      }
    }

    actionMessage?.let { Text(it, color = MaterialTheme.colorScheme.primary) }
    errorMessage?.let { Text(it, color = MaterialTheme.colorScheme.error) }

    if (isLoading && notifications.isEmpty()) {
      Spacer(modifier = Modifier.height(16.dp))
      CircularProgressIndicator(modifier = Modifier.align(Alignment.CenterHorizontally))
    } else if (notifications.isEmpty() && errorMessage == null) {
      Surface(modifier = Modifier.fillMaxWidth(), color = MaterialTheme.colorScheme.surfaceVariant) {
        Text(
          text = if (isHindi) "अभी कोई लंबित सूचना नहीं है।" else "No pending notifications right now.",
          modifier = Modifier.padding(20.dp)
        )
      }
    } else {
      LazyColumn(
        modifier = Modifier.weight(1f),
        verticalArrangement = Arrangement.spacedBy(10.dp)
      ) {
        items(notifications, key = { it.id }) { item ->
          AdminNotificationCard(
            item = item,
            isHindi = isHindi,
            enabled = !isLoading,
            onMarkRead = {
              scope.launch {
                isLoading = true
                errorMessage = null
                when (val result = repository.markRead(item.id)) {
                  is BackendApiResult.Success -> {
                    notifications = notifications.map {
                      if (it.id == item.id) it.copy(isRead = true) else it
                    }
                    unreadCount = (unreadCount - 1).coerceAtLeast(0)
                  }
                  else -> handleFailure(result)
                }
                isLoading = false
              }
            }
          )
        }
      }
    }
  }
}

@androidx.compose.runtime.Composable
private fun AdminNotificationCard(
  item: RemoteAdminNotification,
  isHindi: Boolean,
  enabled: Boolean,
  onMarkRead: () -> Unit
) {
  Card(modifier = Modifier.fillMaxWidth()) {
    Column(
      modifier = Modifier.padding(16.dp),
      verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
      Row(verticalAlignment = Alignment.CenterVertically) {
        Text(
          text = item.severity + " • " + item.category.replace('_', ' '),
          style = MaterialTheme.typography.labelSmall,
          color = MaterialTheme.colorScheme.primary,
          modifier = Modifier.weight(1f)
        )
        if (!item.isRead) {
          Text(
            text = if (isHindi) "नई" else "NEW",
            style = MaterialTheme.typography.labelSmall,
            fontWeight = FontWeight.Bold,
            color = MaterialTheme.colorScheme.error
          )
        }
      }
      Text(item.title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
      Text(item.message, style = MaterialTheme.typography.bodyMedium)
      Text(
        text = (if (isHindi) "समय: " else "Created: ") + item.createdAt,
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant
      )
      if (!item.isRead) {
        Button(onClick = onMarkRead, enabled = enabled) {
          Text(if (isHindi) "पढ़ लिया" else "Mark as read")
        }
      }
    }
  }
}
