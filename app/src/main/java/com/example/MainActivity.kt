package com.example

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.lifecycleScope
import com.example.data.local.GuestSessionCleanupManager
import com.example.data.local.NityaAyuDatabase
import com.example.data.preferences.AppPreferencesRepository
import com.example.data.preferences.AppUserPreferences
import com.example.data.remote.BackendAuthRepository
import com.example.data.remote.NityaAyuBackendClient
import com.example.ui.screens.AuthScreen
import com.example.ui.screens.NavigationTab
import com.example.ui.screens.PatientPortalScreen
import com.example.ui.screens.StaffConsoleScreen
import com.example.ui.theme.NityaAyuTheme
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import java.util.UUID

enum class ActivePortal {
  AUTH,
  PATIENT_PORTAL,
  STAFF_PORTAL
}

class MainActivity : ComponentActivity() {

  private val openMedicineRemindersTrigger = mutableIntStateOf(0)
  private val notificationPatientIdState = mutableStateOf<String?>(null)

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    enableEdgeToEdge()

    if (intent?.getBooleanExtra("EXTRA_OPEN_MEDICINE_REMINDERS", false) == true) {
      notificationPatientIdState.value = intent.getStringExtra("EXTRA_PATIENT_ID")
      openMedicineRemindersTrigger.intValue++
    }

    setContent {
      val preferencesRepo = remember { AppPreferencesRepository.getInstance(applicationContext) }
      val userPreferences by preferencesRepo.preferencesFlow.collectAsStateWithLifecycle(
        initialValue = AppUserPreferences()
      )

      NityaAyuTheme {
        Surface(
          modifier = Modifier.fillMaxSize(),
          color = MaterialTheme.colorScheme.background
        ) {
          NityaAyuAppRoot(
            initialOpenReminders = openMedicineRemindersTrigger.intValue > 0,
            openRemindersTrigger = openMedicineRemindersTrigger.intValue,
            notificationPatientId = notificationPatientIdState.value,
            userPreferences = userPreferences,
            onToggleLanguage = {
              lifecycleScope.launch(Dispatchers.IO) {
                preferencesRepo.setLanguage(!userPreferences.isHindi)
              }
            },
            onCleanGuestSessions = {
              lifecycleScope.launch(Dispatchers.IO) {
                try {
                  val db = NityaAyuDatabase.getInstance(applicationContext)
                  val cleanupManager = GuestSessionCleanupManager(
                    contactDao = db.emergencyContactDao(),
                    reminderDao = db.medicineReminderDao(),
                    profileDao = db.patientLocalProfileDao(),
                    vitalDao = db.selfReportedVitalDao()
                  )
                  cleanupManager.pruneExpiredGuestData()
                } catch (_: Exception) {}
              }
            }
          )
        }
      }
    }
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    if (intent.getBooleanExtra("EXTRA_OPEN_MEDICINE_REMINDERS", false)) {
      notificationPatientIdState.value = intent.getStringExtra("EXTRA_PATIENT_ID")
      openMedicineRemindersTrigger.intValue++
    }
  }
}

@Composable
fun NityaAyuAppRoot(
  initialOpenReminders: Boolean,
  openRemindersTrigger: Int = 0,
  notificationPatientId: String? = null,
  userPreferences: AppUserPreferences,
  onToggleLanguage: () -> Unit,
  onCleanGuestSessions: () -> Unit
) {
  val coroutineScope = rememberCoroutineScope()
  val backendClient = NityaAyuBackendClient.sharedInstance
  val authRepository = remember(backendClient) { BackendAuthRepository(backendClient) }

  var activePortal by remember { mutableStateOf(ActivePortal.AUTH) }
  var loggedPatientMobile by remember { mutableStateOf<String?>(null) }
  var guestSessionId by remember { mutableStateOf<String?>(null) }
  var sessionInvalidationNotice by remember { mutableStateOf<String?>(null) }

  var staffMobile by remember { mutableStateOf("9811122233") }
  var staffRole by remember { mutableStateOf("Staff Nurse (स्टाफ नर्स)") }

  DisposableEffect(backendClient, userPreferences.isHindi) {
    backendClient.setOnSessionInvalidatedListener { event ->
      loggedPatientMobile = null
      guestSessionId = null
      sessionInvalidationNotice = if (userPreferences.isHindi) event.messageHi else event.messageEn
      activePortal = ActivePortal.AUTH
    }
    onDispose {
      backendClient.setOnSessionInvalidatedListener(null)
    }
  }

  fun terminateSessionAndReturnToAuth() {
    if (backendClient.hasActiveSessionToken()) {
      coroutineScope.launch {
        runCatching { authRepository.logout() }
      }
    } else {
      backendClient.clearSessionAccessToken()
    }
    loggedPatientMobile = null
    guestSessionId = null
    activePortal = ActivePortal.AUTH
    onCleanGuestSessions()
  }

  // Scoped patient ID: strictly isolated per user session
  val activePatientId = remember(loggedPatientMobile, guestSessionId) {
    loggedPatientMobile?.let { "patient_$it" }
      ?: guestSessionId
      ?: "unauthenticated_session"
  }

  val isGuest = guestSessionId != null && loggedPatientMobile == null

  val initialTab = remember(initialOpenReminders, openRemindersTrigger) {
    if (initialOpenReminders || openRemindersTrigger > 0) NavigationTab.MEDICINE else NavigationTab.HOME
  }

  LaunchedEffect(initialOpenReminders, openRemindersTrigger, notificationPatientId) {
    if ((initialOpenReminders || openRemindersTrigger > 0) && activePortal == ActivePortal.AUTH) {
      if (notificationPatientId != null && notificationPatientId.startsWith("guest_session_")) {
        guestSessionId = notificationPatientId
        activePortal = ActivePortal.PATIENT_PORTAL
      } else if (notificationPatientId.isNullOrBlank()) {
        guestSessionId = "guest_session_${System.currentTimeMillis()}_notification"
        activePortal = ActivePortal.PATIENT_PORTAL
      }
      // For registered "patient_..." IDs while at AUTH, require authentication first;
      // once logged in, initialTab == NavigationTab.MEDICINE routes directly to Medicine Reminders.
    }
  }

  when (activePortal) {
    ActivePortal.AUTH -> {
      AuthScreen(
        isHindi = userPreferences.isHindi,
        onLanguageToggle = onToggleLanguage,
        onPatientLoginSuccess = { mobile ->
          sessionInvalidationNotice = null
          loggedPatientMobile = mobile
          guestSessionId = null
          activePortal = ActivePortal.PATIENT_PORTAL
        },
        onStaffLoginSuccess = { mobile, role ->
          sessionInvalidationNotice = null
          staffMobile = mobile
          staffRole = role
          activePortal = ActivePortal.STAFF_PORTAL
        },
        onExploreGuest = {
          sessionInvalidationNotice = null
          backendClient.clearSessionAccessToken()
          loggedPatientMobile = null
          // Ephemeral unique guest session ID (Phase 6B/6C invariant)
          guestSessionId = "guest_session_${System.currentTimeMillis()}_${UUID.randomUUID().toString().substring(0, 4)}"
          activePortal = ActivePortal.PATIENT_PORTAL
        },
        backendClient = backendClient,
        initialSessionNotice = sessionInvalidationNotice
      )
    }

    ActivePortal.PATIENT_PORTAL -> {
      BackHandler {
        terminateSessionAndReturnToAuth()
      }

      key(activePatientId) {
        PatientPortalScreen(
          patientId = activePatientId,
          isGuest = isGuest,
          isHindi = userPreferences.isHindi,
          initialTab = initialTab,
          openRemindersTrigger = openRemindersTrigger,
          onLanguageToggle = onToggleLanguage,
          onLogout = {
            terminateSessionAndReturnToAuth()
          }
        )
      }
    }

    ActivePortal.STAFF_PORTAL -> {
      BackHandler {
        terminateSessionAndReturnToAuth()
      }

      StaffConsoleScreen(
        staffMobile = staffMobile,
        staffRole = staffRole,
        isHindi = userPreferences.isHindi,
        onLogout = {
          terminateSessionAndReturnToAuth()
        }
      )
    }
  }
}
