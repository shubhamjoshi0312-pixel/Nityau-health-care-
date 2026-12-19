package com.example.ui.screens

import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import java.io.ByteArrayOutputStream
import android.content.Intent
import android.provider.OpenableColumns
import android.util.Base64
import org.json.JSONObject
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.R
import com.example.data.local.NityaAyuDatabase
import com.example.data.local.entity.PatientLocalProfileEntity
import com.example.data.local.entity.SelfReportedVitalEntity
import com.example.data.preferences.AppPreferencesRepository
import com.example.data.remote.BackendPatientNotificationsRepository
import com.example.data.remote.RemotePatientNotificationDto
import com.example.data.remote.BackendPrivacyRepository
import com.example.data.remote.BackendApiResult
import com.example.data.remote.MarketplacePartnerCategory
import com.example.data.remote.NityaAyuBackendClient
import com.example.ui.components.GeminiAssistantDialog
import com.example.ui.components.HomeCareAndServerSyncSection
import com.example.ui.components.NityaAyuConsentGovernanceManager
import com.example.ui.components.NityaAyuIllustratedStateCard
import com.example.ui.components.NityaAyuPatientDashboardHeroBanner
import com.example.ui.components.NityaAyuPortalLogoEmblem
import com.example.ui.components.NityaAyuServiceVisualGalleryStrip
import com.example.ui.components.NityaAyuUiStateIllustration
import com.example.ui.components.NityaAyuVisualAsset
import com.example.ui.components.PatientMarketplaceSection
import com.example.ui.components.PatientPrivacyRightsSection
import com.example.ui.components.SectionHeader
import com.example.ui.components.ServicePurposeConsentDialog
import com.example.ui.components.StatusPill
import com.example.ui.components.VitalMetricCard
import com.example.ui.components.VoiceAssistantActionType
import com.example.ui.components.VoiceAssistantContextSummary
import com.example.ui.components.VoiceAssistantDialog
import com.example.ui.theme.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID

enum class NavigationTab {
  HOME,
  MEDICINE,
  EMERGENCY,
  FAMILY,
  RECORDS
}

enum class PatientHomeFocusSection {
  HOME_CARE_BOOKINGS,
  PARTNER_MARKETPLACE
}

data class PatientServiceCardDestination(
  val asset: NityaAyuVisualAsset,
  val targetTab: NavigationTab,
  val focusSection: PatientHomeFocusSection?,
  val marketplaceCategory: MarketplacePartnerCategory?
)

/**
 * Deterministic Phase 1A resolver mapping all 12 service cards in [NityaAyuServiceVisualGalleryStrip]
 * to their exact existing NityaAyu destinations and [MarketplacePartnerCategory] filters.
 */
fun resolvePatientServiceCardDestination(asset: NityaAyuVisualAsset): PatientServiceCardDestination {
  return when (asset) {
    NityaAyuVisualAsset.DOCTOR_SERVICES -> PatientServiceCardDestination(
      asset = asset,
      targetTab = NavigationTab.HOME,
      focusSection = PatientHomeFocusSection.PARTNER_MARKETPLACE,
      marketplaceCategory = MarketplacePartnerCategory.DOCTOR
    )
    NityaAyuVisualAsset.LAB_TESTING -> PatientServiceCardDestination(
      asset = asset,
      targetTab = NavigationTab.HOME,
      focusSection = PatientHomeFocusSection.PARTNER_MARKETPLACE,
      marketplaceCategory = MarketplacePartnerCategory.LABORATORY
    )
    NityaAyuVisualAsset.HOME_SAMPLE_COLLECTION -> PatientServiceCardDestination(
      asset = asset,
      targetTab = NavigationTab.HOME,
      focusSection = PatientHomeFocusSection.PARTNER_MARKETPLACE,
      marketplaceCategory = MarketplacePartnerCategory.PHLEBOTOMIST
    )
    NityaAyuVisualAsset.NURSING_SERVICES -> PatientServiceCardDestination(
      asset = asset,
      targetTab = NavigationTab.HOME,
      focusSection = PatientHomeFocusSection.PARTNER_MARKETPLACE,
      marketplaceCategory = MarketplacePartnerCategory.STAFF_NURSE
    )
    NityaAyuVisualAsset.GDA_HOME_CARE -> PatientServiceCardDestination(
      asset = asset,
      targetTab = NavigationTab.HOME,
      focusSection = PatientHomeFocusSection.PARTNER_MARKETPLACE,
      marketplaceCategory = MarketplacePartnerCategory.GDA_CAREGIVER
    )
    NityaAyuVisualAsset.CRITICAL_CARE -> PatientServiceCardDestination(
      asset = asset,
      targetTab = NavigationTab.HOME,
      focusSection = PatientHomeFocusSection.PARTNER_MARKETPLACE,
      marketplaceCategory = MarketplacePartnerCategory.CRITICAL_CARE_NURSE
    )
    NityaAyuVisualAsset.ICU_CARE -> PatientServiceCardDestination(
      asset = asset,
      targetTab = NavigationTab.HOME,
      focusSection = PatientHomeFocusSection.PARTNER_MARKETPLACE,
      marketplaceCategory = MarketplacePartnerCategory.ICU_NURSE
    )
    NityaAyuVisualAsset.PHARMACY -> PatientServiceCardDestination(
      asset = asset,
      targetTab = NavigationTab.HOME,
      focusSection = PatientHomeFocusSection.PARTNER_MARKETPLACE,
      marketplaceCategory = MarketplacePartnerCategory.PHARMACY
    )
    NityaAyuVisualAsset.HOSPITAL_SERVICES -> PatientServiceCardDestination(
      asset = asset,
      targetTab = NavigationTab.HOME,
      focusSection = PatientHomeFocusSection.PARTNER_MARKETPLACE,
      marketplaceCategory = MarketplacePartnerCategory.HOSPITAL_PARTNER
    )
    NityaAyuVisualAsset.MEDICINE_DELIVERY -> PatientServiceCardDestination(
      asset = asset,
      targetTab = NavigationTab.HOME,
      focusSection = PatientHomeFocusSection.PARTNER_MARKETPLACE,
      marketplaceCategory = MarketplacePartnerCategory.DELIVERY_PARTNER
    )
    NityaAyuVisualAsset.HEALTH_RECORDS -> PatientServiceCardDestination(
      asset = asset,
      targetTab = NavigationTab.RECORDS,
      focusSection = null,
      marketplaceCategory = null
    )
    NityaAyuVisualAsset.APPOINTMENT_BOOKING -> PatientServiceCardDestination(
      asset = asset,
      targetTab = NavigationTab.HOME,
      focusSection = PatientHomeFocusSection.PARTNER_MARKETPLACE,
      marketplaceCategory = null
    )
    NityaAyuVisualAsset.PATIENT_HERO_BANNER -> PatientServiceCardDestination(
      asset = asset,
      targetTab = NavigationTab.HOME,
      focusSection = PatientHomeFocusSection.PARTNER_MARKETPLACE,
      marketplaceCategory = null
    )
  }
}

private tailrec fun android.content.Context.findActivitySafely(): android.app.Activity? = when (this) {
  is android.app.Activity -> this
  is android.content.ContextWrapper -> baseContext?.findActivitySafely()
  else -> null
}

private fun moveActivityToBackgroundSafely(context: android.content.Context): Boolean {
  return try {
    val activity = context.findActivitySafely()
    activity?.moveTaskToBack(true) ?: false
  } catch (_: Exception) {
    false
  }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PatientPortalScreen(
  patientId: String,
  isGuest: Boolean,
  isHindi: Boolean,
  initialTab: NavigationTab = NavigationTab.HOME,
  openRemindersTrigger: Int = 0,
  onLanguageToggle: () -> Unit,
  onLogout: () -> Unit,
  appSessionState: com.example.data.remote.AppSessionState =
    if (isGuest) com.example.data.remote.AppSessionState.GUEST_PREVIEW
    else com.example.data.remote.AppSessionState.LOCAL_DEBUG_DEMO,
  authenticatedUser: com.example.data.remote.RemoteAuthenticatedUser? = null,
  backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance,
  authRepository: com.example.data.remote.BackendAuthRepository? = null,
  patientRepository: com.example.data.remote.BackendPatientRepository? = null,
  homeCareRepository: com.example.data.remote.BackendHomeCareRepository? = null,
  onRetryOfflineVerification: (() -> Unit)? = null,
  isDebugDemoModeEnabled: Boolean = com.example.BuildConfig.DEBUG && com.example.DemoCredentialsProvider.isDemoModeActive
) {
  val context = LocalContext.current
  val coroutineScope = rememberCoroutineScope()
  val preferencesRepo = remember(context) {
    AppPreferencesRepository.getInstance(context.applicationContext)
  }
  val db = remember { NityaAyuDatabase.getInstance(context) }
  val profileDao = remember { db.patientLocalProfileDao() }
  val vitalDao = remember { db.selfReportedVitalDao() }
  val reminderDao = remember { db.medicineReminderDao() }
  val contactDao = remember { db.emergencyContactDao() }

  val resolvedPatientRepository = remember(patientRepository, backendClient, authRepository, db) {
    patientRepository ?: com.example.data.remote.BackendPatientRepository(
      backendClient = backendClient,
      authRepository = authRepository,
      defaultDatabase = db
    )
  }
  val resolvedHomeCareRepository = remember(homeCareRepository, backendClient, authRepository) {
    homeCareRepository ?: com.example.data.remote.BackendHomeCareRepository(backendClient, authRepository)
  }
  val resolvedPrivacyRepository = remember(backendClient, authRepository) {
    BackendPrivacyRepository(backendClient, authRepository)
  }

  val isReadOnlyGuest = isGuest || appSessionState == com.example.data.remote.AppSessionState.GUEST_PREVIEW
  val isReleaseGuestBlocked = isReadOnlyGuest && !isDebugDemoModeEnabled
  val isServerAuthenticated =
    appSessionState == com.example.data.remote.AppSessionState.SERVER_AUTHENTICATED &&
      authenticatedUser != null &&
      !isReadOnlyGuest &&
      backendClient.hasActiveSessionToken()

  // Strict server-identity scoping: never allow arbitrary client patientId to override server userId
  val effectivePatientId = remember(patientId, appSessionState, authenticatedUser?.id, isReadOnlyGuest) {
    when {
      isReadOnlyGuest -> "guest_readonly_preview"
      authenticatedUser != null && (
        appSessionState == com.example.data.remote.AppSessionState.SERVER_AUTHENTICATED ||
          appSessionState == com.example.data.remote.AppSessionState.OFFLINE_UNVERIFIED
        ) -> com.example.data.remote.BackendAuthRepository.scopedServerPatientId(authenticatedUser.id)
      else -> patientId
    }
  }

  val remoteProfileState by resolvedPatientRepository.profileState.collectAsState()
  val patientProfile by profileDao.getProfileForPatient(effectivePatientId).collectAsState(initial = null)
  val selfReportedVitals by vitalDao.getVitalsForPatient(effectivePatientId).collectAsState(initial = emptyList())
  val reminders by reminderDao.getRemindersForPatient(effectivePatientId).collectAsState(initial = emptyList())
  val contacts by contactDao.getContactsForPatient(effectivePatientId).collectAsState(initial = emptyList())

  var activeTab by remember { mutableStateOf(initialTab) }
  var patientUnreadNotificationCount by remember(patientId, isServerAuthenticated) { mutableStateOf(0) }
  val patientNotificationRepository = remember(backendClient, authRepository) {
    BackendPatientNotificationsRepository(backendClient, authRepository)
  }
  LaunchedEffect(patientId, isServerAuthenticated) {
    if (isServerAuthenticated) {
      while (true) {
        try {
          when (val result = patientNotificationRepository.listNotifications(limit = 1)) {
            is BackendApiResult.Success -> patientUnreadNotificationCount = result.data.unreadCount
            else -> Unit
          }
        } catch (_: Exception) {
          // Notification outages must not interrupt the patient portal.
        }
        delay(60_000L)
      }
    } else {
      patientUnreadNotificationCount = 0
    }
  }
  var showVoiceModal by remember { mutableStateOf(false) }
  var showGeminiModal by remember { mutableStateOf(false) }
  var showGuestDemoExitConfirmDialog by remember { mutableStateOf(false) }

  // Phase 1B Contextual CARE_RECORD_PROCESSING gate for server medical profile sync
  var pendingProfileSaveData by remember { mutableStateOf< quadrupletProfileInput? >(null) }
  var showPortalCareRecordConsentDialog by remember { mutableStateOf(false) }
  var portalCareRecordDeclinedNotice by remember { mutableStateOf<String?>(null) }

  // Phase 1A Home Navigation & Service Category Focus State
  var activeHomeFocusSection by remember { mutableStateOf<PatientHomeFocusSection?>(null) }
  var focusedMarketplaceBookingId by remember { mutableStateOf<String?>(null) }
  var activeFocusedAsset by remember { mutableStateOf<NityaAyuVisualAsset?>(null) }
  var externalMarketplaceCategoryCode by remember { mutableStateOf<String?>(null) }
  var externalMarketplaceFilterTrigger by remember { mutableStateOf(0) }
  var homeScrollTrigger by remember { mutableStateOf(0) }

  fun clearHomeServiceFocus() {
    val hadCategoryFilter = externalMarketplaceCategoryCode != null
    activeHomeFocusSection = null
    activeFocusedAsset = null
    externalMarketplaceCategoryCode = null
    if (hadCategoryFilter) {
      externalMarketplaceFilterTrigger += 1
    }
    homeScrollTrigger += 1
  }

  // Phase 1F-B Always-Enabled Safe BackHandler:
  // 1. Closes open portal-level dialogs first.
  // 2. Returns to HOME from secondary tabs without touching session/logout.
  // 3. Clears active Home service focus without touching session/logout.
  // 4. At HOME root:
  //    - SERVER_AUTHENTICATED / OFFLINE_UNVERIFIED: moves Activity to background without logout or data deletion.
  //    - GUEST_PREVIEW / LOCAL_DEBUG_DEMO: shows an exit confirmation dialog before returning to AuthScreen.
  BackHandler(enabled = !isReleaseGuestBlocked) {
    when {
      showGuestDemoExitConfirmDialog -> {
        showGuestDemoExitConfirmDialog = false
      }
      showGeminiModal -> {
        showGeminiModal = false
      }
      showVoiceModal -> {
        showVoiceModal = false
      }
      showPortalCareRecordConsentDialog -> {
        showPortalCareRecordConsentDialog = false
        pendingProfileSaveData = null
      }
      activeTab != NavigationTab.HOME -> {
        activeTab = NavigationTab.HOME
      }
      activeHomeFocusSection != null -> {
        clearHomeServiceFocus()
      }
      appSessionState == com.example.data.remote.AppSessionState.SERVER_AUTHENTICATED ||
        appSessionState == com.example.data.remote.AppSessionState.OFFLINE_UNVERIFIED -> {
        moveActivityToBackgroundSafely(context)
      }
      else -> {
        showGuestDemoExitConfirmDialog = true
      }
    }
  }

  // Trigger GET /api/v1/patient/profile strictly when session state is SERVER_AUTHENTICATED
  LaunchedEffect(appSessionState, authenticatedUser?.id, isServerAuthenticated) {
    if (isServerAuthenticated && authenticatedUser != null) {
      val res = resolvedPatientRepository.loadAuthenticatedPatientProfile(
        expectedUser = authenticatedUser,
        profileDao = profileDao
      )
      if (res is com.example.data.remote.BackendApiResult.Unauthorized) {
        onLogout()
      }
    } else if (appSessionState != com.example.data.remote.AppSessionState.SERVER_AUTHENTICATED) {
      resolvedPatientRepository.clearProfileState()
    }
  }

  LaunchedEffect(initialTab, openRemindersTrigger) {
    if (initialTab == NavigationTab.MEDICINE || openRemindersTrigger > 0) {
      activeTab = NavigationTab.MEDICINE
    }
  }

  val voiceContextSummary = remember(reminders, contacts, selfReportedVitals, patientProfile, isServerAuthenticated) {
    val activeReminders = reminders.filter { it.isEnabled && !it.isTaken }
    val nextRem = activeReminders.firstOrNull()?.let { "${it.medicineName} @ ${it.snoozedUntil ?: it.scheduledTime}" }
    val hasProfile = patientProfile != null && (
      patientProfile!!.bloodGroup.isNotBlank() ||
        patientProfile!!.allergies.isNotBlank() ||
        patientProfile!!.city.isNotBlank() ||
        patientProfile!!.pincode.isNotBlank()
      )
    VoiceAssistantContextSummary(
      activeRemindersCount = activeReminders.size,
      nextReminderSummary = nextRem,
      emergencyContactsCount = contacts.size,
      selfReportedVitalsCount = selfReportedVitals.size,
      hasProfileSaved = hasProfile,
      isBackendConnected = isServerAuthenticated
    )
  }

  // Defense-in-depth UI boundary: If an external Intent (such as a notification intent in protected MainActivity)
  // triggers GUEST_PREVIEW while in a Release build (!isDebugDemoModeEnabled), block usable portal rendering.
  if (isReleaseGuestBlocked) {
    var releaseBlockedLogoutDispatched by remember { mutableStateOf(false) }
    val dispatchSingleReleaseBlockLogout = {
      if (!releaseBlockedLogoutDispatched) {
        releaseBlockedLogoutDispatched = true
        onLogout()
      }
    }
    BackHandler(enabled = !releaseBlockedLogoutDispatched) {
      dispatchSingleReleaseBlockLogout()
    }
    Box(
      modifier = Modifier
        .fillMaxSize()
        .padding(24.dp)
        .testTag("release_guest_preview_blocked_screen"),
      contentAlignment = Alignment.Center
    ) {
      Card(
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = CardWhite),
        elevation = CardDefaults.cardElevation(defaultElevation = 4.dp),
        modifier = Modifier.fillMaxWidth()
      ) {
        Column(
          modifier = Modifier.padding(24.dp),
          horizontalAlignment = Alignment.CenterHorizontally
        ) {
          Icon(
            imageVector = Icons.Filled.Lock,
            contentDescription = null,
            tint = EmergencyRed,
            modifier = Modifier.size(40.dp)
          )
          Spacer(modifier = Modifier.height(12.dp))
          Text(
            text = if (isHindi)
              "रिलीज़ बिल्ड में अतिथि पूर्वावलोकन बंद है"
            else
              "Guest Preview Disabled in Release Build",
            fontWeight = FontWeight.Bold,
            fontSize = 17.sp,
            color = TextDark,
            textAlign = TextAlign.Center
          )
          Spacer(modifier = Modifier.height(8.dp))
          Text(
            text = if (isHindi)
              "उत्पादन रिलीज़ बिल्ड में अतिथि पूर्वावलोकन (Guest Preview) अनुमत नहीं है। कृपया अपने पंजीकृत आयुव्द्वार खाते से साइन इन करें।"
            else
              "Guest preview is not permitted in production release builds. Please sign in with your registered AYUVDWAR account.",
            fontSize = 13.sp,
            color = TextMuted,
            textAlign = TextAlign.Center,
            lineHeight = 18.sp
          )
          Spacer(modifier = Modifier.height(20.dp))
          Button(
            onClick = dispatchSingleReleaseBlockLogout,
            colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
            shape = RoundedCornerShape(10.dp),
            modifier = Modifier
              .fillMaxWidth()
              .height(48.dp)
              .testTag("release_guest_blocked_return_btn")
          ) {
            Text(
              text = if (isHindi) "साइन इन स्क्रीन पर लौटें" else "Return to Sign In",
              fontWeight = FontWeight.Bold
            )
          }
        }
      }
    }
    return
  }

  val isFullScreenBookingActive =
    activeTab == NavigationTab.HOME && activeHomeFocusSection != null

  Scaffold(
    topBar = {
      if (!isFullScreenBookingActive) {
        TopAppBar(
          title = {
            Row(verticalAlignment = Alignment.CenterVertically) {
              NityaAyuPortalLogoEmblem(size = 36.dp)
              Spacer(modifier = Modifier.width(10.dp))
              Column {
                Text(
                  text = if (isHindi) "आयुव्द्वार स्वास्थ्य पोर्टल" else "AYUVDWAR Patient Care",
                  style = MaterialTheme.typography.titleMedium.copy(
                    fontWeight = FontWeight.Bold,
                    color = NityaDeepEmerald
                  )
                )
                val subtitleText = when {
                  isReadOnlyGuest ->
                    if (isHindi) "अतिथि पूर्वावलोकन (केवल पढ़ने के लिए • Read-Only)" else "Guest Preview (Read-Only Mode)"
                  appSessionState == com.example.data.remote.AppSessionState.SERVER_AUTHENTICATED -> {
                    val verifiedProfile = (remoteProfileState as? com.example.data.remote.RemoteResourceState.Success)?.data
                      ?.takeIf { it.userId == authenticatedUser?.id }
                    val label = verifiedProfile?.patientId ?: authenticatedUser?.mobile ?: effectivePatientId
                    if (isHindi) "सर्वर प्रमाणित मरीज: $label" else "Server Verified Patient: $label"
                  }
                  appSessionState == com.example.data.remote.AppSessionState.OFFLINE_UNVERIFIED ->
                    if (isHindi) "ऑफ़लाइन असत्यापित सत्र (${authenticatedUser?.mobile ?: ""})" else "Offline Unverified Session (${authenticatedUser?.mobile ?: ""})"
                  appSessionState == com.example.data.remote.AppSessionState.LOCAL_DEBUG_DEMO ->
                    if (isHindi) "लोकल डेमो सैंडबॉक्स (नमूना डेटा): $effectivePatientId" else "Local Demo Sandbox (Sample Data): $effectivePatientId"
                  else ->
                    if (isHindi) "सक्रिय मरीज: $effectivePatientId" else "Patient ID: $effectivePatientId"
                }
                Text(
                  text = subtitleText,
                  style = MaterialTheme.typography.bodySmall.copy(color = TextMuted, fontSize = 12.sp)
                )
              }
            }
          },
          actions = {
            IconButton(
              onClick = { showVoiceModal = true },
              modifier = Modifier.testTag("portal_voice_btn")
            ) {
              Icon(Icons.Filled.Mic, contentDescription = "Voice Assistant", tint = TealPrimary)
            }
            TextButton(onClick = onLanguageToggle, modifier = Modifier.testTag("portal_lang_toggle")) {
              Text(if (isHindi) "EN" else "हिंदी", color = TealPrimary, fontWeight = FontWeight.Bold)
            }
            IconButton(
              onClick = { activeTab = NavigationTab.HOME },
              modifier = Modifier.testTag("portal_notifications_btn")
            ) {
              BadgedBox(
                badge = {
                  if (patientUnreadNotificationCount > 0) {
                    Badge { Text(patientUnreadNotificationCount.coerceAtMost(99).toString()) }
                  }
                }
              ) {
                Icon(
                  Icons.Filled.Notifications,
                  contentDescription = if (isHindi) "सूचनाएँ खोलें" else "Open notifications",
                  tint = NityaDeepEmerald
                )
              }
            }
            IconButton(onClick = onLogout, modifier = Modifier.testTag("portal_logout_btn")) {
              Icon(Icons.AutoMirrored.Filled.Logout, contentDescription = "Logout", tint = EmergencyRed)
            }
          },
          colors = TopAppBarDefaults.topAppBarColors(containerColor = CardWhite)
        )
      }
    },
    bottomBar = {
      NavigationBar(containerColor = CardWhite) {
        NavigationBarItem(
          selected = activeTab == NavigationTab.HOME,
          onClick = { activeTab = NavigationTab.HOME },
          icon = { Icon(Icons.Filled.Home, contentDescription = null) },
          label = { Text(if (isHindi) "होम" else "Home", fontSize = 12.sp) },
          modifier = Modifier.testTag("tab_home")
        )
        NavigationBarItem(
          selected = activeTab == NavigationTab.MEDICINE,
          onClick = { activeTab = NavigationTab.MEDICINE },
          icon = { Icon(Icons.Filled.Medication, contentDescription = null) },
          label = { Text(if (isHindi) "दवाएं" else "Medicines", fontSize = 12.sp) },
          modifier = Modifier.testTag("tab_medicine")
        )
        NavigationBarItem(
          selected = activeTab == NavigationTab.EMERGENCY,
          onClick = { activeTab = NavigationTab.EMERGENCY },
          icon = { Icon(Icons.Filled.Emergency, contentDescription = null, tint = EmergencyRed) },
          label = { Text(if (isHindi) "SOS" else "SOS", fontSize = 12.sp, color = EmergencyRed) },
          modifier = Modifier.testTag("tab_sos")
        )
        NavigationBarItem(
          selected = activeTab == NavigationTab.FAMILY,
          onClick = { activeTab = NavigationTab.FAMILY },
          icon = { Icon(Icons.Filled.Groups, contentDescription = null) },
          label = { Text(if (isHindi) "परिवार" else "Family", fontSize = 12.sp) },
          modifier = Modifier.testTag("tab_family")
        )
        NavigationBarItem(
          selected = activeTab == NavigationTab.RECORDS,
          onClick = { activeTab = NavigationTab.RECORDS },
          icon = { Icon(Icons.Filled.Badge, contentDescription = null) },
          label = { Text(if (isHindi) "ABHA" else "Records", fontSize = 12.sp) },
          modifier = Modifier.testTag("tab_records")
        )
      }
    },
    containerColor = SurfaceBackground
  ) { padding ->
    Box(modifier = Modifier.fillMaxSize().padding(padding)) {
      when (activeTab) {
        NavigationTab.HOME -> {
          HomeDashboardContent(
            patientId = effectivePatientId,
            isHindi = isHindi,
            patientProfile = patientProfile,
            selfReportedVitals = selfReportedVitals,
            onSaveProfile = { bloodGroup, allergies, city, pincode ->
              // Guest Preview and Offline Unverified modes cannot write profile mutations
              if (isReadOnlyGuest || appSessionState == com.example.data.remote.AppSessionState.OFFLINE_UNVERIFIED) {
                return@HomeDashboardContent
              }
              val isServerSession = appSessionState == com.example.data.remote.AppSessionState.SERVER_AUTHENTICATED
              val hasOptionalMedicalFields = bloodGroup.trim().isNotBlank() || allergies.trim().isNotBlank()
              val hasVerifiedCareConsent =
                NityaAyuConsentGovernanceManager.isPurposeConsentGranted(
                  preferencesRepo = preferencesRepo,
                  patientId = effectivePatientId,
                  isGuest = isReadOnlyGuest,
                  purpose = "CARE_RECORD_PROCESSING",
                  requireServerVerified = true
                )
              if (isServerSession && hasOptionalMedicalFields && !hasVerifiedCareConsent) {
                pendingProfileSaveData = quadrupletProfileInput(
                  bloodGroup = bloodGroup,
                  allergies = allergies,
                  city = city,
                  pincode = pincode
                )
                showPortalCareRecordConsentDialog = true
                return@HomeDashboardContent
              }
              coroutineScope.launch {
                val now = System.currentTimeMillis()
                // In SERVER_AUTHENTICATED mode, keep Room cache strictly data-minimized (bloodGroup = "", allergies = "")
                val minimizedBloodGroup = if (isServerSession) "" else bloodGroup.trim()
                val minimizedAllergies = if (isServerSession) "" else allergies.trim()
                profileDao.upsert(
                  PatientLocalProfileEntity(
                    patientId = effectivePatientId,
                    bloodGroup = minimizedBloodGroup,
                    allergies = minimizedAllergies,
                    city = city.trim(),
                    pincode = pincode.trim(),
                    isClinicianVerified = false,
                    updatedAt = now,
                    createdAt = patientProfile?.createdAt ?: now
                  )
                )
                if (isServerSession) {
                  val allergyList = allergies
                    .split(",")
                    .map { it.trim() }
                    .filter { it.isNotBlank() }
                    .map { com.example.data.remote.RemoteAllergyDto(allergen = it, severity = "MILD") }
                  resolvedPatientRepository.updateProfile(
                    com.example.data.remote.UpdatePatientProfileRequest(
                      bloodGroup = bloodGroup.trim().takeIf { it.isNotBlank() },
                      city = city.trim().takeIf { it.isNotBlank() },
                      pincode = pincode.trim().takeIf { it.isNotBlank() },
                      allergies = if (allergyList.isNotEmpty()) allergyList else null,
                      preferredLanguage = if (isHindi) "hi" else "en"
                    )
                  )
                }
              }
            },
            portalCareRecordDeclinedNotice = portalCareRecordDeclinedNotice,
            onOpenPrivacyCenter = { activeTab = NavigationTab.RECORDS },
            onLogSelfVital = { sys, dia, pulse, spo2, glucose, notes ->
              if (isReadOnlyGuest) {
                return@HomeDashboardContent
              }
              coroutineScope.launch {
                val now = System.currentTimeMillis()
                vitalDao.insert(
                  SelfReportedVitalEntity(
                    id = "vital_${UUID.randomUUID().toString().substring(0, 8)}",
                    patientId = effectivePatientId,
                    systolicBp = sys,
                    diastolicBp = dia,
                    pulseBpm = pulse,
                    spo2Percent = spo2,
                    bloodGlucoseMgDl = glucose,
                    notes = notes.trim(),
                    isClinicianVerified = false,
                    recordedAt = now,
                    createdAt = now
                  )
                )
              }
            },
            onDeleteSelfVital = { id ->
              if (isReadOnlyGuest) {
                return@HomeDashboardContent
              }
              coroutineScope.launch {
                vitalDao.delete(effectivePatientId, id)
              }
            },
            onOpenMedicines = { activeTab = NavigationTab.MEDICINE },
            onOpenEmergency = { activeTab = NavigationTab.EMERGENCY },
            onOpenVoice = { showVoiceModal = true },
            onOpenGemini = { showGeminiModal = true },
            canUseGemini = isServerAuthenticated,
            onExploreMarketplaceServices = {
              activeHomeFocusSection = PatientHomeFocusSection.PARTNER_MARKETPLACE
              activeFocusedAsset = null
              externalMarketplaceCategoryCode = null
              externalMarketplaceFilterTrigger += 1
              homeScrollTrigger += 1
            },
            onOpenHomeCareBookings = {
              activeHomeFocusSection = PatientHomeFocusSection.HOME_CARE_BOOKINGS
              activeFocusedAsset = null
              homeScrollTrigger += 1
            },
            onServiceCardSelected = { asset ->
              val destination = resolvePatientServiceCardDestination(asset)
              if (destination.targetTab != NavigationTab.HOME) {
                activeTab = destination.targetTab
              } else {
                activeHomeFocusSection = destination.focusSection
                activeFocusedAsset = asset
                externalMarketplaceCategoryCode = destination.marketplaceCategory?.apiCode
                externalMarketplaceFilterTrigger += 1
                homeScrollTrigger += 1
              }
            },
            activeHomeFocusSection = activeHomeFocusSection,
            activeFocusedAsset = activeFocusedAsset,
            externalMarketplaceCategoryCode = externalMarketplaceCategoryCode,
            externalMarketplaceFilterTrigger = externalMarketplaceFilterTrigger,
            homeScrollTrigger = homeScrollTrigger,
            onClearServiceFocus = { clearHomeServiceFocus() },
            isGuest = isReadOnlyGuest,
            appSessionState = appSessionState,
            authenticatedUser = authenticatedUser,
            remoteProfileState = remoteProfileState,
            onRetryServerProfile = {
              if (isServerAuthenticated && authenticatedUser != null) {
                coroutineScope.launch {
                  val res = resolvedPatientRepository.loadAuthenticatedPatientProfile(
                    expectedUser = authenticatedUser,
                    profileDao = profileDao
                  )
                  if (res is com.example.data.remote.BackendApiResult.Unauthorized) {
                    onLogout()
                  }
                }
              }
            },
            onRetryOfflineVerification = onRetryOfflineVerification,
            backendClient = backendClient,
            authRepository = authRepository,
            patientRepository = resolvedPatientRepository,
            homeCareRepository = resolvedHomeCareRepository,
            onSessionExpiredOrRevoked = onLogout,
            isDebugDemoModeEnabled = isDebugDemoModeEnabled
          )
        }
        NavigationTab.MEDICINE -> {
          MedicineRemindersScreen(
            patientId = effectivePatientId,
            isHindi = isHindi,
            onBack = { activeTab = NavigationTab.HOME },
            isReadOnlyGuest = isReadOnlyGuest
          )
        }
        NavigationTab.EMERGENCY -> {
          EmergencySosScreen(
            patientId = effectivePatientId,
            isHindi = isHindi,
            onBack = { activeTab = NavigationTab.HOME },
            isReadOnlyGuest = isReadOnlyGuest
          )
        }
        NavigationTab.FAMILY -> {
          FamilyCareCircleContent(
            patientId = effectivePatientId,
            isGuest = isReadOnlyGuest,
            isHindi = isHindi,
            appSessionState = appSessionState,
            preferencesRepo = preferencesRepo,
            privacyRepository = resolvedPrivacyRepository,
            onOpenEmergency = { activeTab = NavigationTab.EMERGENCY }
          )
        }
        NavigationTab.RECORDS -> {
          AbhaRecordsContent(
            patientId = effectivePatientId,
            isGuest = isReadOnlyGuest,
            isHindi = isHindi,
            backendClient = backendClient,
            appSessionState = appSessionState,
            authRepository = authRepository,
            onSessionExpiredOrRevoked = onLogout
          )
        }
      }
    }
  }

  if (showPortalCareRecordConsentDialog) {
    val pending = pendingProfileSaveData
    ServicePurposeConsentDialog(
      isHindi = isHindi,
      purpose = "CARE_RECORD_PROCESSING",
      titleEn = "Health Profile & Clinical Record Processing Consent",
      titleHi = "स्वास्थ्य प्रोफ़ाइल और क्लिनिकल रिकॉर्ड प्रसंस्करण सहमति",
      explanationEn = "To store and synchronize your optional medical profile (blood group and allergies) on the AYUVDWAR backend server, your explicit CARE_RECORD_PROCESSING consent is required.",
      explanationHi = "आयुव्द्वार बैकएंड सर्वर पर अपनी ऐच्छिक चिकित्सा प्रोफ़ाइल (रक्त समूह और एलर्जी) को सहेजने और सिंक करने के लिए आपकी स्पष्ट CARE_RECORD_PROCESSING सहमति आवश्यक है।",
      dataSharedSummaryEn = "Medical data synchronized: Blood Group (${pending?.bloodGroup.orEmpty().ifBlank { "--" }}) and Allergies (${pending?.allergies.orEmpty().ifBlank { "--" }}).",
      dataSharedSummaryHi = "सिंक किया जाने वाला डेटा: रक्त समूह (${pending?.bloodGroup.orEmpty().ifBlank { "--" }}) और एलर्जी (${pending?.allergies.orEmpty().ifBlank { "--" }})।",
      onGrantConsent = {
        showPortalCareRecordConsentDialog = false
        val data = pendingProfileSaveData ?: return@ServicePurposeConsentDialog
        pendingProfileSaveData = null
        portalCareRecordDeclinedNotice = null
        coroutineScope.launch {
          resolvedPrivacyRepository.updateSingleConsent(
            purpose = "CARE_RECORD_PROCESSING",
            isGranted = true,
            consentVersion = "1.0"
          )
          NityaAyuConsentGovernanceManager.recordContextualConsentDecision(
            preferencesRepo = preferencesRepo,
            patientId = effectivePatientId,
            isGuest = isReadOnlyGuest,
            purpose = "CARE_RECORD_PROCESSING",
            isGranted = true,
            consentVersion = "1.0",
            isServerVerified = true
          )
          val now = System.currentTimeMillis()
          profileDao.upsert(
            PatientLocalProfileEntity(
              patientId = effectivePatientId,
              bloodGroup = "",
              allergies = "",
              city = data.city.trim(),
              pincode = data.pincode.trim(),
              isClinicianVerified = false,
              updatedAt = now,
              createdAt = patientProfile?.createdAt ?: now
            )
          )
          val allergyList = data.allergies
            .split(",")
            .map { it.trim() }
            .filter { it.isNotBlank() }
            .map { com.example.data.remote.RemoteAllergyDto(allergen = it, severity = "MILD") }
          resolvedPatientRepository.updateProfile(
            com.example.data.remote.UpdatePatientProfileRequest(
              bloodGroup = data.bloodGroup.trim().takeIf { it.isNotBlank() },
              city = data.city.trim().takeIf { it.isNotBlank() },
              pincode = data.pincode.trim().takeIf { it.isNotBlank() },
              allergies = if (allergyList.isNotEmpty()) allergyList else null,
              preferredLanguage = if (isHindi) "hi" else "en"
            )
          )
        }
      },
      onDeclineConsent = {
        showPortalCareRecordConsentDialog = false
        pendingProfileSaveData = null
        coroutineScope.launch {
          NityaAyuConsentGovernanceManager.recordContextualConsentDecision(
            preferencesRepo = preferencesRepo,
            patientId = effectivePatientId,
            isGuest = isReadOnlyGuest,
            purpose = "CARE_RECORD_PROCESSING",
            isGranted = false,
            consentVersion = "1.0",
            isServerVerified = false
          )
        }
        portalCareRecordDeclinedNotice = if (isHindi) {
          "चिकित्सा प्रोफ़ाइल सर्वर सिंक रोका गया: CARE_RECORD_PROCESSING सहमति अस्वीकार की गई। रक्त समूह और एलर्जी सर्वर पर नहीं भेजे गए।"
        } else {
          "Medical profile server sync paused: CARE_RECORD_PROCESSING consent was declined. Blood group and allergies were not transmitted to the server."
        }
      }
    )
  }

  // Voice Assistant Modal wired to real local state and real navigation actions
  if (showVoiceModal) {
    VoiceAssistantDialog(
      isHindi = isHindi,
      contextSummary = voiceContextSummary,
      onDismiss = { showVoiceModal = false },
      onAction = { _ -> },
      onNavigateAction = { actionType ->
        when (actionType) {
          VoiceAssistantActionType.OPEN_MEDICINES -> activeTab = NavigationTab.MEDICINE
          VoiceAssistantActionType.OPEN_EMERGENCY -> activeTab = NavigationTab.EMERGENCY
          VoiceAssistantActionType.OPEN_RECORDS -> activeTab = NavigationTab.RECORDS
          VoiceAssistantActionType.EXPLAIN_UNAVAILABLE_STAFF_TELECONSULT -> {
            // Truthfully explains offline status in-dialog; no fake screen exists
          }
        }
      }
    )
  }

  if (showGeminiModal) {
    GeminiAssistantDialog(
      backendClient = backendClient,
      isHindi = isHindi,
      onDismiss = { showGeminiModal = false }
    )
  }

  // Phase 1F-B Guest Preview / Local Debug Demo Exit Confirmation Dialog
  if (showGuestDemoExitConfirmDialog) {
    AlertDialog(
      onDismissRequest = { showGuestDemoExitConfirmDialog = false },
      title = {
        Text(
          text = if (isReadOnlyGuest) {
            if (isHindi) "अतिथि पूर्वावलोकन से बाहर निकलें?" else "Exit Guest Preview?"
          } else {
            if (isHindi) "डेमो सैंडबॉक्स से बाहर निकलें?" else "Exit Demo Sandbox?"
          },
          fontWeight = FontWeight.Bold,
          fontSize = 17.sp,
          color = TextDark
        )
      },
      text = {
        Text(
          text = if (isReadOnlyGuest) {
            if (isHindi)
              "क्या आप अतिथि पूर्वावलोकन बंद करके लॉगिन स्क्रीन पर वापस जाना चाहते हैं?"
            else
              "Do you want to exit Guest Preview and return to the Sign-In screen?"
          } else {
            if (isHindi)
              "क्या आप लोकल डेमो सैंडबॉक्स बंद करके लॉगिन स्क्रीन पर वापस जाना चाहते हैं?"
            else
              "Do you want to exit the Local Demo Sandbox and return to the Sign-In screen?"
          },
          fontSize = 13.sp,
          color = TextDark
        )
      },
      confirmButton = {
        Button(
          onClick = {
            showGuestDemoExitConfirmDialog = false
            onLogout()
          },
          colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
          modifier = Modifier.testTag("guest_demo_exit_confirm_btn")
        ) {
          Text(if (isHindi) "हाँ, लॉगिन स्क्रीन पर जाएँ" else "Exit to Sign In")
        }
      },
      dismissButton = {
        TextButton(
          onClick = { showGuestDemoExitConfirmDialog = false },
          modifier = Modifier.testTag("guest_demo_exit_cancel_btn")
        ) {
          Text(if (isHindi) "यहीं रहें (Stay)" else "Stay Here")
        }
      },
      modifier = Modifier.testTag("guest_demo_exit_confirm_dialog")
    )
  }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
private fun HomeDashboardContent(
  patientId: String,
  isHindi: Boolean,
  patientProfile: PatientLocalProfileEntity?,
  selfReportedVitals: List<SelfReportedVitalEntity>,
  onSaveProfile: (bloodGroup: String, allergies: String, city: String, pincode: String) -> Unit,
  onLogSelfVital: (sys: Int?, dia: Int?, pulse: Int?, spo2: Int?, glucose: Int?, notes: String) -> Unit,
  onDeleteSelfVital: (id: String) -> Unit,
  onOpenMedicines: () -> Unit,
  onOpenEmergency: () -> Unit,
  onOpenVoice: () -> Unit,
  onOpenGemini: () -> Unit = {},
  canUseGemini: Boolean = false,
  portalCareRecordDeclinedNotice: String? = null,
  onOpenPrivacyCenter: () -> Unit = {},
  onExploreMarketplaceServices: () -> Unit = {},
  onOpenHomeCareBookings: () -> Unit = {},
  onServiceCardSelected: (NityaAyuVisualAsset) -> Unit = {},
  activeHomeFocusSection: PatientHomeFocusSection? = null,
  activeFocusedAsset: NityaAyuVisualAsset? = null,
  externalMarketplaceCategoryCode: String? = null,
  externalMarketplaceFilterTrigger: Int = 0,
  homeScrollTrigger: Int = 0,
  onClearServiceFocus: () -> Unit = {},
  isGuest: Boolean = false,
  appSessionState: com.example.data.remote.AppSessionState = com.example.data.remote.AppSessionState.LOCAL_DEBUG_DEMO,
  authenticatedUser: com.example.data.remote.RemoteAuthenticatedUser? = null,
  remoteProfileState: com.example.data.remote.RemoteResourceState<com.example.data.remote.RemotePatientProfileDto> =
    com.example.data.remote.RemoteResourceState.Idle,
  onRetryServerProfile: () -> Unit = {},
  onRetryOfflineVerification: (() -> Unit)? = null,
  backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance,
  authRepository: com.example.data.remote.BackendAuthRepository? = null,
  patientRepository: com.example.data.remote.BackendPatientRepository? = null,
  homeCareRepository: com.example.data.remote.BackendHomeCareRepository? = null,
  onSessionExpiredOrRevoked: () -> Unit = {},
  isDebugDemoModeEnabled: Boolean = com.example.BuildConfig.DEBUG && com.example.DemoCredentialsProvider.isDemoModeActive
) {
  // Normal patient dashboard never displays fabricated clinical readings by default
  var showSampleVitalsPreview by remember { mutableStateOf(false) }
  val canShowSampleVitalsDemo =
    isDebugDemoModeEnabled &&
      appSessionState != com.example.data.remote.AppSessionState.SERVER_AUTHENTICATED
  var showEditProfileDialog by remember { mutableStateOf(false) }
  var showLogVitalDialog by remember { mutableStateOf(false) }

  // Close open Home dashboard dialogs on Back press without falling through to Home root Back
  BackHandler(enabled = showEditProfileDialog || showLogVitalDialog) {
    when {
      showEditProfileDialog -> showEditProfileDialog = false
      showLogVitalDialog -> showLogVitalDialog = false
    }
  }

  val isReadOnlyGuest = isGuest || appSessionState == com.example.data.remote.AppSessionState.GUEST_PREVIEW
  val verifiedServerProfile =
    (remoteProfileState as? com.example.data.remote.RemoteResourceState.Success)?.data
      ?.takeIf { authenticatedUser == null || it.userId == authenticatedUser.id }

  val latestSelfVital = selfReportedVitals.firstOrNull()
  val hasProfileDetails = patientProfile != null && (
    patientProfile.bloodGroup.isNotBlank() ||
      patientProfile.allergies.isNotBlank() ||
      patientProfile.city.isNotBlank() ||
      patientProfile.pincode.isNotBlank()
    )

  // Hoist Home Screen LazyListState above the Home vs. Full-Screen Booking AnimatedContent
  // so returning from any full-screen booking destination restores the exact Home scroll position.
  val lazyListState = rememberLazyListState()

  AnimatedContent(
    targetState = activeHomeFocusSection,
    transitionSpec = { fadeIn() togetherWith fadeOut() },
    label = "patient_home_vs_booking_destination",
    modifier = Modifier.fillMaxSize()
  ) { focusSection ->
    if (focusSection != null) {
      PatientDedicatedBookingScreen(
        focusSection = focusSection,
        focusedAsset = activeFocusedAsset,
        externalMarketplaceCategoryCode = externalMarketplaceCategoryCode,
        externalMarketplaceFilterTrigger = externalMarketplaceFilterTrigger,
        focusBookingId = focusedMarketplaceBookingId,
        patientId = patientId,
        isGuest = isReadOnlyGuest,
        isHindi = isHindi,
        localProfile = patientProfile,
        defaultPincode = verifiedServerProfile?.address?.pincode ?: patientProfile?.pincode ?: "",
        backendClient = backendClient,
        appSessionState = appSessionState,
        authRepository = authRepository,
        patientRepository = patientRepository,
        homeCareRepository = homeCareRepository,
        onSessionExpiredOrRevoked = onSessionExpiredOrRevoked,
        onNavigateBack = onClearServiceFocus
      )
    } else {
      LazyColumn(
        state = lazyListState,
        modifier = Modifier
          .fillMaxSize()
          .padding(horizontal = 16.dp, vertical = 12.dp)
          .testTag("patient_home_lazy_column"),
        verticalArrangement = Arrangement.spacedBy(14.dp)
      ) {
      // Session Mode Banner for Guest Preview / Offline Unverified / Local Debug Demo
      if (isReadOnlyGuest) {
        item(key = "section_session_mode_banner") {
          Card(
            shape = RoundedCornerShape(12.dp),
            colors = CardDefaults.cardColors(containerColor = WarningLight),
            modifier = Modifier.fillMaxWidth().testTag("guest_preview_readonly_banner")
          ) {
            Column(modifier = Modifier.padding(12.dp)) {
              Text(
                text = if (isHindi) "अतिथि पूर्वावलोकन मोड (केवल पढ़ने के लिए • Read-Only)" else "Guest Preview Mode (Read-Only)",
                fontWeight = FontWeight.Bold,
                fontSize = 13.sp,
                color = WarningAmber
              )
              Spacer(modifier = Modifier.height(4.dp))
              Text(
                text = if (isHindi)
                  "अतिथि मोड में कोई भी सर्वर डेटा लोड नहीं किया जाता और स्थानीय प्रोफ़ाइल या स्वास्थ्य संकेतों में बदलाव (Write/Edit) बंद हैं।"
                else
                  "No server data is fetched in Guest Preview, and creating or modifying profile or vitals records is disabled.",
                fontSize = 11.sp,
                color = TextDark
              )
            }
          }
        }
      } else if (appSessionState == com.example.data.remote.AppSessionState.OFFLINE_UNVERIFIED) {
        item(key = "section_session_mode_banner") {
          Card(
            shape = RoundedCornerShape(12.dp),
            colors = CardDefaults.cardColors(containerColor = WarningLight),
            modifier = Modifier.fillMaxWidth().testTag("offline_unverified_session_banner")
          ) {
            Column(modifier = Modifier.padding(12.dp)) {
              Text(
                text = if (isHindi)
                  "ऑफ़लाइन असत्यापित सत्र (Offline Unverified Session)"
                else
                  "Offline Unverified Session — Server Verification Pending",
                fontWeight = FontWeight.Bold,
                fontSize = 13.sp,
                color = WarningAmber
              )
              Spacer(modifier = Modifier.height(4.dp))
              Text(
                text = if (isHindi)
                  "नेटवर्क अनुपलब्ध होने के कारण आपके सहेजे गए सत्र को सर्वर (/api/v1/auth/me) से सत्यापित नहीं किया जा सका। सत्यापन होने तक सर्वर प्रोफ़ाइल और बुकिंग कार्य रुके हुए हैं।"
                else
                  "Your saved session could not be verified with the server (/api/v1/auth/me) because the network is unreachable. Protected server actions are blocked until verified.",
                fontSize = 11.sp,
                color = TextDark
              )
              if (onRetryOfflineVerification != null) {
                Spacer(modifier = Modifier.height(8.dp))
                OutlinedButton(
                  onClick = onRetryOfflineVerification,
                  modifier = Modifier.testTag("retry_offline_session_verify_btn")
                ) {
                  Text(
                    text = if (isHindi) "सर्वर सत्यापन पुनः प्रयास करें" else "Retry Server Verification",
                    fontSize = 11.sp
                  )
                }
              }
            }
          }
        }
      } else if (appSessionState == com.example.data.remote.AppSessionState.LOCAL_DEBUG_DEMO) {
        item(key = "section_session_mode_banner") {
          Card(
            shape = RoundedCornerShape(12.dp),
            colors = CardDefaults.cardColors(containerColor = WarningLight),
            modifier = Modifier.fillMaxWidth().testTag("local_debug_demo_banner")
          ) {
            Column(modifier = Modifier.padding(12.dp)) {
              Text(
                text = if (isHindi)
                  "लोकल डिबग डेमो सैंडबॉक्स (Sample Data • Not Server Authenticated)"
                else
                  "Local Debug Demo Sandbox (Sample Data • Not Server Authenticated)",
                fontWeight = FontWeight.Bold,
                fontSize = 12.sp,
                color = WarningAmber
              )
              Spacer(modifier = Modifier.height(2.dp))
              Text(
                text = if (isHindi)
                  "यह सत्र केवल स्थानीय परीक्षण के लिए है और आयुव्द्वार बैकएंड सर्वर से जुड़ा नहीं है।"
                else
                  "This session is strictly local for debug testing and is disconnected from the AYUVDWAR backend server.",
                fontSize = 11.sp,
                color = TextDark
              )
            }
          }
        }
      }

      // Official Patient Dashboard Hero Banner & 12-Specialty Healthcare Visual Gallery
      item(key = "section_hero_banner") {
        NityaAyuPatientDashboardHeroBanner(
          isHindi = isHindi,
          patientName = verifiedServerProfile?.fullName ?: authenticatedUser?.fullName,
          onExploreServicesClick = onExploreMarketplaceServices,
          onBookHomeCareClick = onOpenHomeCareBookings
        )
      }

      item(key = "section_patient_notifications") {
        PatientNotificationsInboxCard(
          patientId = patientId,
          isHindi = isHindi,
          isServerAuthenticated = appSessionState == com.example.data.remote.AppSessionState.SERVER_AUTHENTICATED && !isReadOnlyGuest,
          backendClient = backendClient,
          authRepository = authRepository,
          onOpenBookings = { bookingId ->
            focusedMarketplaceBookingId = bookingId
            onExploreMarketplaceServices()
          },
          onSessionExpiredOrRevoked = onSessionExpiredOrRevoked
        )
      }

      item(key = "section_service_gallery") {
        NityaAyuServiceVisualGalleryStrip(
          isHindi = isHindi,
          onServiceSelected = onServiceCardSelected
        )
      }

      // Hero Rural Vani Banner
      item(key = "section_voice_banner") {
        Card(
          shape = RoundedCornerShape(16.dp),
          colors = CardDefaults.cardColors(containerColor = TealLight),
          modifier = Modifier.fillMaxWidth().clickable { onOpenVoice() }
        ) {
          Row(
            modifier = Modifier.padding(16.dp),
            verticalAlignment = Alignment.CenterVertically
          ) {
            Box(
              modifier = Modifier
                .size(48.dp)
                .clip(CircleShape)
                .background(TealPrimary),
              contentAlignment = Alignment.Center
            ) {
              Icon(Icons.Filled.Mic, contentDescription = null, tint = Color.White, modifier = Modifier.size(24.dp))
            }
            Spacer(modifier = Modifier.width(14.dp))
            Column(modifier = Modifier.weight(1f)) {
              Text(
                text = if (isHindi) "आयुव्द्वार वाणी सहायक (बोलकर पूछें)" else "AYUVDWAR Voice Assistant (Speak)",
                fontWeight = FontWeight.Bold,
                fontSize = 15.sp,
                color = TealDark
              )
              Spacer(modifier = Modifier.height(2.dp))
              Text(
                text = if (isHindi)
                  "दवाओं का समय, आपातकालीन सहायता व स्वास्थ्य मार्गदर्शन जानें।"
                else
                  "Tap to ask dose timings, emergency helpline & health guidance.",
                fontSize = 12.sp,
                color = TextDark,
                lineHeight = 16.sp
              )
            }
            Icon(Icons.Filled.ChevronRight, contentDescription = null, tint = TealPrimary)
          }
        }
      }

      item(key = "section_gemini_assistant") {
        Card(
          shape = RoundedCornerShape(16.dp),
          colors = CardDefaults.cardColors(containerColor = Color(0xFFEAF3EE)),
          border = BorderStroke(1.dp, TealPrimary.copy(alpha = 0.2f)),
          modifier = Modifier.fillMaxWidth().clickable(enabled = canUseGemini) { onOpenGemini() }
            .testTag("gemini_assistant_card")
        ) {
          Row(modifier = Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(modifier = Modifier.size(48.dp).clip(CircleShape).background(TealPrimary), contentAlignment = Alignment.Center) {
              Icon(Icons.Filled.Mic, contentDescription = null, tint = Color.White, modifier = Modifier.size(24.dp))
            }
            Spacer(modifier = Modifier.width(14.dp))
            Column(modifier = Modifier.weight(1f)) {
              Text(text = if (isHindi) "AYUVDWAR AI सहायक" else "AYUVDWAR AI Assistant", fontWeight = FontWeight.Bold, fontSize = 15.sp, color = TealDark)
              Spacer(modifier = Modifier.height(2.dp))
              Text(
                text = if (canUseGemini) {
                  if (isHindi) "सवाल लिखें और AI से सामान्य जानकारी पाएँ।" else "Type a question and get general information from AI."
                } else {
                  if (isHindi) "AI सहायक के लिए ऑनलाइन सर्वर में लॉगिन करें।" else "Sign in online to use the AI assistant."
                },
                fontSize = 12.sp, color = TextDark, lineHeight = 16.sp
              )
            }
            Icon(Icons.Filled.ChevronRight, contentDescription = null, tint = TealPrimary)
          }
        }
      }

      // Emergency Quick Strip
      item(key = "section_emergency_strip") {
        Card(
          shape = RoundedCornerShape(14.dp),
          colors = CardDefaults.cardColors(containerColor = EmergencyBg),
          border = BorderStroke(1.dp, EmergencyRed.copy(alpha = 0.25f)),
          modifier = Modifier.fillMaxWidth().clickable { onOpenEmergency() }.testTag("home_sos_strip")
        ) {
          Row(
            modifier = Modifier.padding(14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
          ) {
            Row(
              verticalAlignment = Alignment.CenterVertically,
              modifier = Modifier.weight(1f).padding(end = 8.dp)
            ) {
              Icon(Icons.Filled.Warning, contentDescription = null, tint = EmergencyRed)
              Spacer(modifier = Modifier.width(10.dp))
              Column {
                Text(
                  text = if (isHindi) "108 आपातकालीन एम्बुलेंस सहायता" else "108 Emergency Ambulance Call",
                  fontWeight = FontWeight.Bold,
                  fontSize = 14.sp,
                  color = EmergencyRed
                )
                Text(
                  text = if (isHindi) "तत्काल सहायता हेतु एक टैप में कॉल करें" else "One-tap emergency dialing & care network",
                  fontSize = 12.sp,
                  color = TextDark
                )
              }
            }
            Icon(Icons.Filled.Call, contentDescription = null, tint = EmergencyRed)
          }
        }
      }

      // Patient Profile Section (Server-Authenticated API Profile when SERVER_AUTHENTICATED, or Local Profile otherwise)
      item(key = "section_profile_header") {
        SectionHeader(
          title = if (appSessionState == com.example.data.remote.AppSessionState.SERVER_AUTHENTICATED) {
            if (isHindi) "सर्वर स्वास्थ्य प्रोफ़ाइल (Server Patient Profile)" else "Server Patient Profile"
          } else {
            if (isHindi) "स्थानीय स्वास्थ्य प्रोफ़ाइल (Local Profile)" else "Local Patient Profile"
          },
          subtitle = when {
            isReadOnlyGuest -> if (isHindi) "अतिथि पूर्वावलोकन (Read-Only)" else "Guest Preview (Read-Only)"
            verifiedServerProfile != null ->
              if (verifiedServerProfile.importantMedicalInfo.classification == "CLINICIAN_VERIFIED") {
                if (isHindi) "चिकित्सक द्वारा सत्यापित" else "Clinician Verified"
              } else {
                if (isHindi) "रोगी द्वारा दर्ज (PATIENT_REPORTED)" else "Patient Reported (PATIENT_REPORTED)"
              }
            else -> if (isHindi) "रोगी द्वारा स्वयं दर्ज" else "Patient Self-Reported"
          }
        )
      }

      item(key = "section_profile_card") {
        Card(
          shape = RoundedCornerShape(14.dp),
          colors = CardDefaults.cardColors(containerColor = CardWhite),
          border = BorderStroke(1.dp, BorderMuted),
          elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
          modifier = Modifier.fillMaxWidth().testTag("patient_profile_card")
        ) {
          Column(modifier = Modifier.padding(16.dp)) {
            val isClinicianVerifiedClassification =
              verifiedServerProfile?.importantMedicalInfo?.classification == "CLINICIAN_VERIFIED"
            Row(
              modifier = Modifier.fillMaxWidth(),
              horizontalArrangement = Arrangement.SpaceBetween,
              verticalAlignment = Alignment.CenterVertically
            ) {
              Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.weight(1f).padding(end = 8.dp)
              ) {
                Icon(Icons.Filled.Person, contentDescription = null, tint = TealPrimary, modifier = Modifier.size(20.dp))
                Spacer(modifier = Modifier.width(8.dp))
                val headerId = verifiedServerProfile?.patientId ?: patientId
                Text(
                  text = if (isHindi) "रोगी विवरण ($headerId)" else "Profile Details ($headerId)",
                  fontWeight = FontWeight.Bold,
                  fontSize = 14.sp,
                  color = TextDark
                )
              }
              StatusPill(
                text = when {
                  isReadOnlyGuest -> if (isHindi) "केवल पठन (Read-Only)" else "Read-Only Guest"
                  isClinicianVerifiedClassification -> if (isHindi) "चिकित्सक सत्यापित" else "Clinician Verified"
                  else -> if (isHindi) "स्वयं दर्ज (असत्यापित)" else "Self-Reported • Unverified"
                },
                bg = if (isClinicianVerifiedClassification) SuccessLight else WarningLight,
                textColor = if (isClinicianVerifiedClassification) SuccessGreen else WarningAmber
              )
            }

            Spacer(modifier = Modifier.height(10.dp))

            if (appSessionState == com.example.data.remote.AppSessionState.SERVER_AUTHENTICATED) {
              when (val rState = remoteProfileState) {
                is com.example.data.remote.RemoteResourceState.Loading -> {
                  Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.testTag("server_profile_loading_state")
                  ) {
                    CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp, color = TealPrimary)
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(
                      text = if (isHindi) "सर्वर से मरीज प्रोफ़ाइल लोड हो रही है..." else "Loading patient profile from server...",
                      fontSize = 12.sp,
                      color = TextMuted
                    )
                  }
                }
                is com.example.data.remote.RemoteResourceState.Success -> {
                  if (verifiedServerProfile == null) {
                    Text(
                      text = if (isHindi) "सुरक्षा त्रुटि: प्रोफ़ाइल स्वामित्व सत्यापित नहीं हो सका।" else "Security error: Profile ownership could not be verified.",
                      fontSize = 12.sp,
                      color = EmergencyRed,
                      modifier = Modifier.testTag("server_profile_error_state")
                    )
                  } else {
                    Text(
                      text = if (isHindi)
                        "नाम: ${verifiedServerProfile.fullName.ifBlank { "--" }} • मोबाइल: ${verifiedServerProfile.mobile}"
                      else
                        "Name: ${verifiedServerProfile.fullName.ifBlank { "--" }} • Mobile: ${verifiedServerProfile.mobile}",
                      fontWeight = FontWeight.SemiBold,
                      fontSize = 13.sp,
                      color = TextDark
                    )
                    Spacer(modifier = Modifier.height(6.dp))
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                      Column(modifier = Modifier.weight(1f)) {
                        Text(
                          text = if (isHindi) "रक्त समूह (Blood Group)" else "Blood Group",
                          fontSize = 11.sp,
                          color = TextMuted
                        )
                        Text(
                          text = verifiedServerProfile.bloodGroupDisplay.ifBlank { "--" },
                          fontWeight = FontWeight.Bold,
                          fontSize = 14.sp,
                          color = TextDark
                        )
                      }
                      Column(modifier = Modifier.weight(1f)) {
                        Text(
                          text = if (isHindi) "शहर / पिनकोड" else "City / Pincode",
                          fontSize = 11.sp,
                          color = TextMuted
                        )
                        val locStr = listOfNotNull(
                          verifiedServerProfile.address.city,
                          verifiedServerProfile.address.pincode
                        ).filter { it.isNotBlank() }.joinToString(" - ")
                        Text(
                          text = locStr.ifBlank { "--" },
                          fontWeight = FontWeight.Bold,
                          fontSize = 13.sp,
                          color = TextDark
                        )
                      }
                    }
                    Spacer(modifier = Modifier.height(8.dp))
                    val allergySummary = verifiedServerProfile.allergies.joinToString(", ") {
                      "${it.allergen} (${it.severity})"
                    }
                    Text(
                      text = if (isHindi) "एलर्जी (Allergies)" else "Known Allergies (${verifiedServerProfile.importantMedicalInfo.classification})",
                      fontSize = 11.sp,
                      color = TextMuted
                    )
                    Text(
                      text = allergySummary.ifBlank { if (isHindi) "कोई उल्लेख नहीं" else "None reported" },
                      fontWeight = FontWeight.Medium,
                      fontSize = 13.sp,
                      color = TextDark
                    )
                  }
                }
                is com.example.data.remote.RemoteResourceState.Unauthorized -> {
                  Column(modifier = Modifier.testTag("server_profile_unauthorized_state")) {
                    Text(
                      text = if (isHindi) rState.messageHi else rState.messageEn,
                      fontSize = 12.sp,
                      color = EmergencyRed
                    )
                    Spacer(modifier = Modifier.height(6.dp))
                    OutlinedButton(onClick = onSessionExpiredOrRevoked) {
                      Text(if (isHindi) "पुनः लॉगिन करें" else "Sign In Again", fontSize = 11.sp)
                    }
                  }
                }
                is com.example.data.remote.RemoteResourceState.ValidationError -> {
                  Column(modifier = Modifier.testTag("server_profile_error_state")) {
                    Text(
                      text = if (isHindi) rState.messageHi else rState.messageEn,
                      fontSize = 12.sp,
                      color = EmergencyRed
                    )
                    Spacer(modifier = Modifier.height(6.dp))
                    OutlinedButton(onClick = onRetryServerProfile) {
                      Text(if (isHindi) "पुनः प्रयास करें" else "Retry Profile Load", fontSize = 11.sp)
                    }
                  }
                }
                is com.example.data.remote.RemoteResourceState.ServerError -> {
                  Column(modifier = Modifier.testTag("server_profile_error_state")) {
                    Text(
                      text = if (isHindi) rState.messageHi else rState.messageEn,
                      fontSize = 12.sp,
                      color = EmergencyRed
                    )
                    Spacer(modifier = Modifier.height(6.dp))
                    OutlinedButton(onClick = onRetryServerProfile) {
                      Text(if (isHindi) "पुनः प्रयास करें" else "Retry Profile Load", fontSize = 11.sp)
                    }
                  }
                }
                is com.example.data.remote.RemoteResourceState.OfflineLocalOnly -> {
                  Text(
                    text = if (isHindi) rState.noticeHi else rState.noticeEn,
                    fontSize = 12.sp,
                    color = TextMuted
                  )
                }
                is com.example.data.remote.RemoteResourceState.Empty,
                is com.example.data.remote.RemoteResourceState.Idle -> {
                  Text(
                    text = if (isHindi) "प्रोफ़ाइल डेटा उपलब्ध नहीं है।" else "No server profile data loaded yet.",
                    fontSize = 12.sp,
                    color = TextMuted
                  )
                }
              }
            } else if (!hasProfileDetails) {
              Text(
                text = if (isHindi)
                  "रक्त समूह (Blood Group), एलर्जी, शहर और पिनकोड अभी दर्ज नहीं हैं।"
                else
                  "No blood group, allergies, city, or pincode saved for this patient yet.",
                fontSize = 12.sp,
                color = TextMuted
              )
            } else {
              val profile = patientProfile!!
              Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Column(modifier = Modifier.weight(1f)) {
                  Text(
                    text = if (isHindi) "रक्त समूह (Blood Group)" else "Blood Group",
                    fontSize = 11.sp,
                    color = TextMuted
                  )
                  Text(
                    text = profile.bloodGroup.ifBlank { "--" },
                    fontWeight = FontWeight.Bold,
                    fontSize = 14.sp,
                    color = TextDark
                  )
                }
                Column(modifier = Modifier.weight(1f)) {
                  Text(
                    text = if (isHindi) "शहर / पिनकोड" else "City / Pincode",
                    fontSize = 11.sp,
                    color = TextMuted
                  )
                  val locStr = listOf(profile.city, profile.pincode).filter { it.isNotBlank() }.joinToString(" - ")
                  Text(
                    text = locStr.ifBlank { "--" },
                    fontWeight = FontWeight.Bold,
                    fontSize = 13.sp,
                    color = TextDark
                  )
                }
              }
              Spacer(modifier = Modifier.height(8.dp))
              Text(
                text = if (isHindi) "एलर्जी (Allergies)" else "Known Allergies (Self-Reported)",
                fontSize = 11.sp,
                color = TextMuted
              )
              Text(
                text = profile.allergies.ifBlank { if (isHindi) "कोई उल्लेख नहीं" else "None reported" },
                fontWeight = FontWeight.Medium,
                fontSize = 13.sp,
                color = TextDark
              )
            }

            if (portalCareRecordDeclinedNotice != null) {
              Spacer(modifier = Modifier.height(8.dp))
              Card(
                shape = RoundedCornerShape(8.dp),
                colors = CardDefaults.cardColors(containerColor = EmergencyBg),
                modifier = Modifier.fillMaxWidth().testTag("portal_care_consent_declined_notice")
              ) {
                Text(
                  text = portalCareRecordDeclinedNotice,
                  fontSize = 11.sp,
                  color = EmergencyRed,
                  fontWeight = FontWeight.Medium,
                  modifier = Modifier.padding(10.dp)
                )
              }
            }

            Spacer(modifier = Modifier.height(12.dp))
            if (!isReadOnlyGuest && appSessionState != com.example.data.remote.AppSessionState.OFFLINE_UNVERIFIED) {
              OutlinedButton(
                onClick = { showEditProfileDialog = true },
                shape = RoundedCornerShape(8.dp),
                modifier = Modifier.fillMaxWidth().testTag("edit_profile_btn")
              ) {
                Icon(Icons.Filled.Edit, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(modifier = Modifier.width(6.dp))
                Text(
                  text = if (isHindi) "प्रोफ़ाइल संपादित करें (Edit Profile)" else "Edit Local Profile (Blood Group, Allergies, City)",
                  fontSize = 12.sp
                )
              }
            }
          }
        }
      }

      // Dedicated Full-Screen Booking Launchers (Replaces nested inline booking forms on Home Screen)
      item(key = "section_home_care") {
        Card(
          shape = RoundedCornerShape(16.dp),
          colors = CardDefaults.cardColors(containerColor = CardWhite),
          border = BorderStroke(1.dp, NityaGold.copy(alpha = 0.7f)),
          elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
          modifier = Modifier
            .fillMaxWidth()
            .clickable { onOpenHomeCareBookings() }
            .testTag("home_care_destination_launch_card")
        ) {
          Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(
              modifier = Modifier.fillMaxWidth(),
              horizontalArrangement = Arrangement.SpaceBetween,
              verticalAlignment = Alignment.CenterVertically
            ) {
              Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.weight(1f)
              ) {
                Surface(
                  shape = CircleShape,
                  color = NityaIvory,
                  border = BorderStroke(1.dp, NityaGold),
                  modifier = Modifier.size(44.dp)
                ) {
                  Image(
                    painter = painterResource(id = R.drawable.ill_service_nursing),
                    contentDescription = null,
                    modifier = Modifier.padding(6.dp)
                  )
                }
                Column {
                  Text(
                    text = if (isHindi)
                      "होम-केयर नर्सिंग एवं केयरगिवर बुकिंग"
                    else
                      "Home-Care Nursing & Caregiver Bookings",
                    fontWeight = FontWeight.Bold,
                    fontSize = 15.sp,
                    color = NityaDeepEmerald
                  )
                  Text(
                    text = if (isHindi)
                      "प्रशिक्षित स्टाफ नर्स, जीडीए केयरगिवर, ओटीपी शिफ्ट और सर्वर प्रोफ़ाइल सिंक"
                    else
                      "Dedicated booking page for nursing visits, GDA elder care, shift OTP & server sync",
                    fontSize = 12.sp,
                    color = TextMuted,
                    lineHeight = 17.sp
                  )
                }
              }
              Icon(
                Icons.Filled.ChevronRight,
                contentDescription = null,
                tint = NityaDeepEmerald
              )
            }
            Button(
              onClick = onOpenHomeCareBookings,
              colors = ButtonDefaults.buttonColors(containerColor = NityaDeepEmerald),
              shape = RoundedCornerShape(10.dp),
              modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
                .testTag("open_home_care_screen_btn")
            ) {
              Text(
                text = if (isHindi) "होम-केयर बुकिंग पेज खोलें →" else "Open Home-Care Booking Screen →",
                fontWeight = FontWeight.Bold,
                fontSize = 13.sp
              )
            }
          }
        }
      }

      item(key = "section_marketplace") {
        Card(
          shape = RoundedCornerShape(16.dp),
          colors = CardDefaults.cardColors(containerColor = CardWhite),
          border = BorderStroke(1.dp, NityaEmerald.copy(alpha = 0.55f)),
          elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
          modifier = Modifier
            .fillMaxWidth()
            .clickable { onExploreMarketplaceServices() }
            .testTag("marketplace_destination_launch_card")
        ) {
          Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(
              modifier = Modifier.fillMaxWidth(),
              horizontalArrangement = Arrangement.SpaceBetween,
              verticalAlignment = Alignment.CenterVertically
            ) {
              Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.weight(1f)
              ) {
                Surface(
                  shape = CircleShape,
                  color = NityaIvory,
                  border = BorderStroke(1.dp, NityaGold),
                  modifier = Modifier.size(44.dp)
                ) {
                  Image(
                    painter = painterResource(id = R.drawable.ill_appointment_booking),
                    contentDescription = null,
                    modifier = Modifier.padding(6.dp)
                  )
                }
                Column {
                  Text(
                    text = if (isHindi)
                      "सत्यापित पार्टनर स्वास्थ्य मार्केटप्लेस (9 श्रेणियां)"
                    else
                      "Verified Partner Healthcare Marketplace (9 Categories)",
                    fontWeight = FontWeight.Bold,
                    fontSize = 15.sp,
                    color = NityaDeepEmerald
                  )
                  Text(
                    text = if (isHindi)
                      "डॉक्टर परामर्श, पैथोलॉजी लैब, घर से सैंपल, फार्मेसी और अस्पताल बुकिंग"
                    else
                      "Dedicated booking page for Doctors, Labs, Home Sample Pickup, Pharmacy & Hospitals",
                    fontSize = 12.sp,
                    color = TextMuted,
                    lineHeight = 17.sp
                  )
                }
              }
              Icon(
                Icons.Filled.ChevronRight,
                contentDescription = null,
                tint = NityaDeepEmerald
              )
            }
            Button(
              onClick = onExploreMarketplaceServices,
              colors = ButtonDefaults.buttonColors(
                containerColor = NityaGold,
                contentColor = NityaDeepEmerald
              ),
              shape = RoundedCornerShape(10.dp),
              modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
                .testTag("open_marketplace_screen_btn")
            ) {
              Text(
                text = if (isHindi) "पार्टनर सेवाएं व बुकिंग पेज खोलें →" else "Open Partner Marketplace Screen →",
                fontWeight = FontWeight.ExtraBold,
                fontSize = 13.sp
              )
            }
          }
        }
      }

      // Centralized Privacy, DPDP Consent Management & Data Rights Entry Card (Phase 1B — No Duplicate Full 5-Tab Rendering on Home)
      item(key = "section_privacy_rights") {
        Card(
          shape = RoundedCornerShape(14.dp),
          colors = CardDefaults.cardColors(containerColor = CardWhite),
          elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
          modifier = Modifier.fillMaxWidth().testTag("home_privacy_center_summary_card")
        ) {
          Column(modifier = Modifier.padding(16.dp)) {
            Row(
              modifier = Modifier.fillMaxWidth(),
              horizontalArrangement = Arrangement.SpaceBetween,
              verticalAlignment = Alignment.CenterVertically
            ) {
              Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                Icon(
                  Icons.Filled.PrivacyTip,
                  contentDescription = null,
                  tint = TealPrimary,
                  modifier = Modifier.size(22.dp)
                )
                Spacer(modifier = Modifier.width(8.dp))
                Column {
                  Text(
                    text = if (isHindi)
                      "गोपनीयता, DPDP सहमति एवं डेटा अधिकार केंद्र"
                    else
                      "Centralized Privacy, DPDP Consent & Data Rights Center",
                    fontWeight = FontWeight.Bold,
                    fontSize = 14.sp,
                    color = TextDark
                  )
                  Text(
                    text = if (isHindi)
                      "सेवा की शर्तें, गोपनीयता नीति, सहमति इतिहास और खाता नियंत्रण एक ही स्थान पर"
                    else
                      "Terms, Privacy Policy, Granular Consents, Audit History & Account Controls in one place",
                    fontSize = 11.sp,
                    color = TextMuted
                  )
                }
              }
              StatusPill(
                text = if (isHindi) "केंद्रीकृत (DPDP)" else "CENTRALIZED",
                bg = TealLight,
                textColor = TealDark
              )
            }
            Spacer(modifier = Modifier.height(10.dp))
            OutlinedButton(
              onClick = onOpenPrivacyCenter,
              shape = RoundedCornerShape(8.dp),
              modifier = Modifier.fillMaxWidth().testTag("open_central_privacy_center_btn")
            ) {
              Icon(Icons.Filled.Security, contentDescription = null, modifier = Modifier.size(16.dp), tint = TealPrimary)
              Spacer(modifier = Modifier.width(6.dp))
              Text(
                text = if (isHindi)
                  "गोपनीयता एवं सहमति केंद्र खोलें (Records टैब)"
                else
                  "Open Full Privacy & Consent Center (Records Tab)",
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = TealPrimary
              )
            }
          }
        }
      }

      // Vitals Section (Truthful Empty State by Default; Self-Reported Vitals Explicitly Labeled)
      item(key = "section_vitals_header") {
        SectionHeader(
          title = if (isHindi) "दैनिक स्वास्थ्य संकेत (Patient Vitals)" else "Patient Clinical Vitals",
          subtitle = when {
            canShowSampleVitalsDemo && showSampleVitalsPreview -> if (isHindi) "केवल नमूना/डेमो डेटा" else "SAMPLE / DEMO ONLY"
            selfReportedVitals.isNotEmpty() -> if (isHindi) "रोगी द्वारा स्वयं दर्ज" else "PATIENT SELF-REPORTED"
            else -> if (isHindi) "कोई रीडिंग दर्ज नहीं" else "No Recorded Data"
          }
        )
      }

      if (selfReportedVitals.isNotEmpty() && !(canShowSampleVitalsDemo && showSampleVitalsPreview)) {
        item(key = "section_vitals_content") {
          val latest = latestSelfVital!!
          val timeFmt = remember { SimpleDateFormat("dd MMM yyyy, hh:mm a", Locale.US) }
          val formattedTime = timeFmt.format(Date(latest.recordedAt))

          Card(
            shape = RoundedCornerShape(14.dp),
            colors = CardDefaults.cardColors(containerColor = CardWhite),
            elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
            modifier = Modifier.fillMaxWidth().testTag("self_reported_vitals_card")
          ) {
            Column(modifier = Modifier.padding(14.dp)) {
              Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
              ) {
                StatusPill(
                  text = if (isHindi)
                    "रोगी द्वारा स्वयं दर्ज • चिकित्सक द्वारा सत्यापित नहीं"
                  else
                    "PATIENT SELF-REPORTED • NOT CLINICIAN-VERIFIED",
                  bg = WarningLight,
                  textColor = WarningAmber
                )
                if (!isReadOnlyGuest) {
                  IconButton(
                    onClick = { onDeleteSelfVital(latest.id) },
                    modifier = Modifier
                      .sizeIn(minWidth = 48.dp, minHeight = 48.dp)
                      .minimumInteractiveComponentSize()
                      .testTag("delete_latest_vital_btn")
                  ) {
                    Icon(Icons.Filled.DeleteOutline, contentDescription = "Delete Vital Entry", tint = TextMuted, modifier = Modifier.size(18.dp))
                  }
                }
              }

              Spacer(modifier = Modifier.height(6.dp))
              Text(
                text = if (isHindi) "दर्ज समय: $formattedTime" else "Recorded at: $formattedTime",
                fontSize = 12.sp,
                color = TextMuted
              )

              Spacer(modifier = Modifier.height(10.dp))
              Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
              ) {
                val bpValue = if (latest.systolicBp != null && latest.diastolicBp != null) {
                  "${latest.systolicBp}/${latest.diastolicBp}"
                } else {
                  "--/--"
                }
                VitalMetricCard(
                  title = if (isHindi) "रक्तचाप (स्वयं दर्ज)" else "BP (Self-Reported)",
                  value = bpValue,
                  unit = "mmHg",
                  status = if (isHindi) "चिकित्सक असत्यापित" else "Unverified Self-Entry",
                  icon = Icons.Filled.Favorite,
                  statusColor = WarningAmber,
                  modifier = Modifier.weight(1f)
                )
                VitalMetricCard(
                  title = if (isHindi) "पल्स (स्वयं दर्ज)" else "Pulse (Self-Reported)",
                  value = latest.pulseBpm?.toString() ?: "--",
                  unit = "bpm",
                  status = if (isHindi) "चिकित्सक असत्यापित" else "Unverified Self-Entry",
                  icon = Icons.Filled.MonitorHeart,
                  statusColor = WarningAmber,
                  modifier = Modifier.weight(1f)
                )
              }

              Spacer(modifier = Modifier.height(10.dp))
              Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
              ) {
                VitalMetricCard(
                  title = if (isHindi) "SpO2 (स्वयं दर्ज)" else "SpO2 (Self-Reported)",
                  value = latest.spo2Percent?.let { "$it%" } ?: "--%",
                  unit = "%",
                  status = if (isHindi) "चिकित्सक असत्यापित" else "Unverified Self-Entry",
                  icon = Icons.Filled.Air,
                  statusColor = WarningAmber,
                  modifier = Modifier.weight(1f)
                )
                VitalMetricCard(
                  title = if (isHindi) "शर्करा (स्वयं दर्ज)" else "Glucose (Self-Reported)",
                  value = latest.bloodGlucoseMgDl?.toString() ?: "--",
                  unit = "mg/dL",
                  status = if (isHindi) "चिकित्सक असत्यापित" else "Unverified Self-Entry",
                  icon = Icons.Filled.Bloodtype,
                  statusColor = WarningAmber,
                  modifier = Modifier.weight(1f)
                )
              }

              if (latest.notes.isNotBlank()) {
                Spacer(modifier = Modifier.height(8.dp))
                Text(
                  text = if (isHindi) "टिप्पणी: ${latest.notes}" else "Note: ${latest.notes}",
                  fontSize = 11.sp,
                  color = TextDark
                )
              }

              if (!isReadOnlyGuest) {
                Spacer(modifier = Modifier.height(12.dp))
                Button(
                  onClick = { showLogVitalDialog = true },
                  colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
                  shape = RoundedCornerShape(8.dp),
                  modifier = Modifier.fillMaxWidth().testTag("log_self_vitals_btn")
                ) {
                  Icon(Icons.Filled.AddChart, contentDescription = null, modifier = Modifier.size(16.dp))
                  Spacer(modifier = Modifier.width(6.dp))
                  Text(
                    text = if (isHindi) "नया स्वयं दर्ज संकेत जोड़ें" else "Log New Self-Reported Vitals",
                    fontSize = 12.sp
                  )
                }
              }
            }
          }
        }
      } else if (!(canShowSampleVitalsDemo && showSampleVitalsPreview)) {
        item(key = "section_vitals_content") {
          Card(
            shape = RoundedCornerShape(14.dp),
            colors = CardDefaults.cardColors(containerColor = CardWhite),
            elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
            modifier = Modifier.fillMaxWidth().testTag("vitals_empty_state")
          ) {
            Column(
              modifier = Modifier.padding(20.dp).fillMaxWidth(),
              horizontalAlignment = Alignment.CenterHorizontally
            ) {
              Icon(
                Icons.Filled.MonitorHeart,
                contentDescription = null,
                tint = TextMuted,
                modifier = Modifier.size(36.dp)
              )
              Spacer(modifier = Modifier.height(8.dp))
              Text(
                text = if (isHindi)
                  "कोई सत्यापित स्वास्थ्य संकेत उपलब्ध नहीं है"
                else
                  "No Verified Clinical Vitals Available",
                fontWeight = FontWeight.Bold,
                fontSize = 14.sp,
                color = TextDark,
                textAlign = TextAlign.Center
              )
              Spacer(modifier = Modifier.height(4.dp))
              Text(
                text = if (isHindi)
                  "इस खाते के लिए रक्तचाप (BP), हृदय गति (Pulse), ऑक्सीजन (SpO2) या रक्त शर्करा की कोई वास्तविक रीडिंग दर्ज नहीं है। भ्रामक स्वास्थ्य जानकारी से बचने के लिए काल्पनिक आंकड़े नहीं दिखाए जाते।"
                else
                  "No real blood pressure, pulse, SpO2, or blood glucose readings are recorded for this patient. Fabricated clinical values are hidden to prevent misleading medical interpretation.",
                fontSize = 12.sp,
                color = TextMuted,
                textAlign = TextAlign.Center,
                lineHeight = 16.sp
              )
              if (!isReadOnlyGuest) {
                Spacer(modifier = Modifier.height(12.dp))
                Button(
                  onClick = { showLogVitalDialog = true },
                  colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
                  shape = RoundedCornerShape(8.dp),
                  modifier = Modifier.fillMaxWidth().testTag("log_self_vitals_btn")
                ) {
                  Icon(Icons.Filled.AddChart, contentDescription = null, modifier = Modifier.size(16.dp))
                  Spacer(modifier = Modifier.width(6.dp))
                  Text(
                    text = if (isHindi) "स्वयं मापे गए संकेत दर्ज करें (Self-Report Vitals)" else "Log Self-Reported Vitals (BP, Pulse, SpO2, Glucose)",
                    fontSize = 12.sp
                  )
                }
              }
              if (canShowSampleVitalsDemo) {
                Spacer(modifier = Modifier.height(8.dp))
                OutlinedButton(
                  onClick = { showSampleVitalsPreview = true },
                  shape = RoundedCornerShape(8.dp),
                  modifier = Modifier.testTag("toggle_sample_vitals_btn")
                ) {
                  Text(
                    text = if (isHindi) "नमूना लेआउट देखें (Sample Demo Data)" else "Preview Sample UI Layout (Demo Only)",
                    fontSize = 12.sp
                  )
                }
              }
            }
          }
        }
      } else {
        item(key = "section_vitals_sample_banner") {
          Card(
            shape = RoundedCornerShape(10.dp),
            colors = CardDefaults.cardColors(containerColor = WarningLight),
            modifier = Modifier.fillMaxWidth().testTag("vitals_sample_warning_banner")
          ) {
            Row(
              modifier = Modifier.padding(12.dp),
              verticalAlignment = Alignment.CenterVertically,
              horizontalArrangement = Arrangement.SpaceBetween
            ) {
              Column(modifier = Modifier.weight(1f)) {
                Text(
                  text = if (isHindi)
                    "नमूना/डेमो डेटा — वास्तविक मरीज के संकेत नहीं"
                  else
                    "SAMPLE / DEMO DATA — NOT REAL PATIENT VITALS",
                  fontWeight = FontWeight.Bold,
                  fontSize = 11.sp,
                  color = WarningAmber
                )
                Text(
                  text = if (isHindi)
                    "नीचे दिए गए मान केवल यूआई पूर्वावलोकन के लिए हैं, इनका क्लिनिकल उपयोग न करें।"
                  else
                    "Values below are static UI layout placeholders only and must never be used for clinical decisions.",
                  fontSize = 10.sp,
                  color = TextDark
                )
              }
              TextButton(
                onClick = { showSampleVitalsPreview = false },
                modifier = Modifier.testTag("hide_sample_vitals_btn")
              ) {
                Text(if (isHindi) "छुपाएं" else "Hide Sample", fontSize = 11.sp, fontWeight = FontWeight.Bold)
              }
            }
          }
        }

        item(key = "section_vitals_sample_row_1") {
          Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp)
          ) {
            VitalMetricCard(
              title = if (isHindi) "रक्तचाप (नमूना)" else "BP [SAMPLE]",
              value = "--/--",
              unit = "Sample UI",
              status = if (isHindi) "डेमो प्लेसहोल्डर" else "Demo Placeholder",
              icon = Icons.Filled.Favorite,
              modifier = Modifier.weight(1f)
            )
            VitalMetricCard(
              title = if (isHindi) "पल्स (नमूना)" else "Pulse [SAMPLE]",
              value = "--",
              unit = "Sample UI",
              status = if (isHindi) "डेमो प्लेसहोल्डर" else "Demo Placeholder",
              icon = Icons.Filled.MonitorHeart,
              modifier = Modifier.weight(1f)
            )
          }
        }

        item(key = "section_vitals_sample_row_2") {
          Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp)
          ) {
            VitalMetricCard(
              title = if (isHindi) "SpO2 (नमूना)" else "SpO2 [SAMPLE]",
              value = "--%",
              unit = "Sample UI",
              status = if (isHindi) "डेमो प्लेसहोल्डर" else "Demo Placeholder",
              icon = Icons.Filled.Air,
              modifier = Modifier.weight(1f)
            )
            VitalMetricCard(
              title = if (isHindi) "शर्करा (नमूना)" else "Glucose [SAMPLE]",
              value = "--",
              unit = "Sample UI",
              status = if (isHindi) "डेमो प्लेसहोल्डर" else "Demo Placeholder",
              icon = Icons.Filled.Bloodtype,
              modifier = Modifier.weight(1f)
            )
          }
        }
      }

      // Medication & Teleconsultation Quick Actions
      item(key = "section_medication_header") {
        SectionHeader(
          title = if (isHindi) "दवा अनुस्मारक एवं परामर्श स्थिति" else "Medication Reminders & Consultations",
          subtitle = if (isHindi) "स्थानीय अनुस्मारक सक्रिय" else "Local Alarms Active"
        )
      }

      item(key = "section_medication_card") {
        Card(
          shape = RoundedCornerShape(16.dp),
          colors = CardDefaults.cardColors(containerColor = CardWhite),
          elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
          modifier = Modifier.fillMaxWidth()
        ) {
          Column(modifier = Modifier.padding(16.dp)) {
            Row(
              modifier = Modifier.fillMaxWidth(),
              horizontalArrangement = Arrangement.SpaceBetween,
              verticalAlignment = Alignment.CenterVertically
            ) {
              Column(modifier = Modifier.weight(1f)) {
                Text(
                  text = if (isHindi) "कोई निर्धारित टेली-परामर्श नहीं" else "No Scheduled Teleconsultations",
                  fontWeight = FontWeight.Bold,
                  fontSize = 15.sp,
                  color = TextDark
                )
                Text(
                  text = if (isHindi)
                    "टेली-परामर्श हेतु अस्पताल सर्वर एकीकरण आवश्यक है। स्थानीय दवा अलार्म नीचे उपलब्ध हैं।"
                  else
                    "Live doctor teleconsultation requires backend hospital integration. Manage local dose reminders below.",
                  fontSize = 11.sp,
                  color = TextMuted,
                  lineHeight = 15.sp
                )
              }
              Spacer(modifier = Modifier.width(8.dp))
              StatusPill(
                text = if (isHindi) "ऑफ़लाइन" else "Not Linked",
                bg = WarningLight,
                textColor = WarningAmber
              )
            }

            Spacer(modifier = Modifier.height(12.dp))

            Button(
              onClick = onOpenMedicines,
              colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
              shape = RoundedCornerShape(8.dp),
              modifier = Modifier.fillMaxWidth().testTag("home_open_medicines_btn")
            ) {
              Icon(Icons.Filled.Alarm, contentDescription = null, modifier = Modifier.size(16.dp))
              Spacer(modifier = Modifier.width(6.dp))
              Text(if (isHindi) "दवा समय और अनुस्मारक देखें" else "Manage Medicine Reminders", fontSize = 12.sp)
            }
          }
        }
      }

      item(key = "section_bottom_spacer") {
        Spacer(modifier = Modifier.height(24.dp))
      }
    }
  }
}

  // Edit Local Patient Profile Dialog
  if (showEditProfileDialog) {
    val defaultBloodGroup = verifiedServerProfile?.bloodGroupDisplay ?: patientProfile?.bloodGroup ?: ""
    val defaultAllergies = verifiedServerProfile?.allergies?.joinToString(", ") { it.allergen }
      ?: patientProfile?.allergies
      ?: ""
    val defaultCity = verifiedServerProfile?.address?.city?.ifBlank { patientProfile?.city.orEmpty() }
      ?: patientProfile?.city
      ?: ""
    val defaultPincode = verifiedServerProfile?.address?.pincode?.ifBlank { patientProfile?.pincode.orEmpty() }
      ?: patientProfile?.pincode
      ?: ""
    var bloodGroup by remember { mutableStateOf(defaultBloodGroup) }
    var allergies by remember { mutableStateOf(defaultAllergies) }
    var city by remember { mutableStateOf(defaultCity) }
    var pincode by remember { mutableStateOf(defaultPincode) }
    val bloodGroups = listOf("A+", "B+", "O+", "AB+", "A-", "B-", "O-", "AB-")

    AlertDialog(
      onDismissRequest = { showEditProfileDialog = false },
      title = {
        Column {
          Text(
            text = if (isHindi) "स्थानीय प्रोफ़ाइल संपादित करें" else "Edit Local Patient Profile",
            fontWeight = FontWeight.Bold,
            fontSize = 17.sp
          )
          Text(
            text = if (isHindi)
              "रोगी द्वारा स्वयं दर्ज • चिकित्सक द्वारा सत्यापित नहीं"
            else
              "Patient Self-Reported • Not Clinician-Verified",
            fontSize = 12.sp,
            color = WarningAmber
          )
        }
      },
      text = {
        Column(
          modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .imePadding(),
          verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
          Text(
            text = if (isHindi) "रक्त समूह चुनें (Blood Group):" else "Select Blood Group:",
            fontSize = 12.sp,
            fontWeight = FontWeight.SemiBold
          )
          FlowRow(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp)
          ) {
            bloodGroups.forEach { bg ->
              FilterChip(
                selected = bloodGroup == bg,
                onClick = { bloodGroup = bg },
                label = { Text(bg, fontSize = 12.sp) }
              )
            }
          }
          OutlinedTextField(
            value = bloodGroup,
            onValueChange = { bloodGroup = it },
            label = { Text(if (isHindi) "रक्त समूह (Blood Group)" else "Blood Group") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().testTag("profile_input_blood_group")
          )
          OutlinedTextField(
            value = allergies,
            onValueChange = { allergies = it },
            label = { Text(if (isHindi) "एलर्जी (उदा. Penicillin, Dust)" else "Allergies (Self-Reported)") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().testTag("profile_input_allergies")
          )
          OutlinedTextField(
            value = city,
            onValueChange = { city = it },
            label = { Text(if (isHindi) "शहर / गाँव (City/Village)" else "City / Village") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().testTag("profile_input_city")
          )
          OutlinedTextField(
            value = pincode,
            onValueChange = { pincode = it.filter { ch -> ch.isDigit() }.take(6) },
            label = { Text(if (isHindi) "पिनकोड (Pincode)" else "Pincode") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().testTag("profile_input_pincode")
          )
        }
      },
      confirmButton = {
        Button(
          onClick = {
            onSaveProfile(bloodGroup, allergies, city, pincode)
            showEditProfileDialog = false
          },
          colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
          modifier = Modifier.testTag("save_profile_btn")
        ) {
          Text(if (isHindi) "सुरक्षित करें" else "Save Profile")
        }
      },
      dismissButton = {
        TextButton(onClick = { showEditProfileDialog = false }) {
          Text(if (isHindi) "रद्द करें" else "Cancel")
        }
      }
    )
  }

  // Log Self-Reported Vitals Dialog
  if (showLogVitalDialog) {
    var sysText by remember { mutableStateOf("") }
    var diaText by remember { mutableStateOf("") }
    var pulseText by remember { mutableStateOf("") }
    var spo2Text by remember { mutableStateOf("") }
    var glucoseText by remember { mutableStateOf("") }
    var notesText by remember { mutableStateOf("") }

    AlertDialog(
      onDismissRequest = { showLogVitalDialog = false },
      title = {
        Column {
          Text(
            text = if (isHindi) "स्वयं मापे गए स्वास्थ्य संकेत दर्ज करें" else "Log Self-Reported Vitals",
            fontWeight = FontWeight.Bold,
            fontSize = 16.sp
          )
          Text(
            text = if (isHindi)
              "रोगी द्वारा स्वयं दर्ज • चिकित्सक द्वारा सत्यापित नहीं"
            else
              "Patient Self-Reported • Never Labeled Clinician-Verified",
            fontSize = 12.sp,
            color = WarningAmber
          )
        }
      },
      text = {
        Column(
          modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .imePadding(),
          verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
          Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(
              value = sysText,
              onValueChange = { sysText = it.filter { ch -> ch.isDigit() }.take(3) },
              label = { Text(if (isHindi) "सिस्टोलिक BP" else "Systolic BP") },
              singleLine = true,
              modifier = Modifier.weight(1f).testTag("vital_input_sys")
            )
            OutlinedTextField(
              value = diaText,
              onValueChange = { diaText = it.filter { ch -> ch.isDigit() }.take(3) },
              label = { Text(if (isHindi) "डायस्टोलिक BP" else "Diastolic BP") },
              singleLine = true,
              modifier = Modifier.weight(1f).testTag("vital_input_dia")
            )
          }
          Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(
              value = pulseText,
              onValueChange = { pulseText = it.filter { ch -> ch.isDigit() }.take(3) },
              label = { Text(if (isHindi) "पल्स (bpm)" else "Pulse (bpm)") },
              singleLine = true,
              modifier = Modifier.weight(1f).testTag("vital_input_pulse")
            )
            OutlinedTextField(
              value = spo2Text,
              onValueChange = { spo2Text = it.filter { ch -> ch.isDigit() }.take(3) },
              label = { Text(if (isHindi) "SpO2 (%)" else "SpO2 (%)") },
              singleLine = true,
              modifier = Modifier.weight(1f).testTag("vital_input_spo2")
            )
          }
          OutlinedTextField(
            value = glucoseText,
            onValueChange = { glucoseText = it.filter { ch -> ch.isDigit() }.take(3) },
            label = { Text(if (isHindi) "रक्त शर्करा (Glucose mg/dL)" else "Blood Glucose (mg/dL)") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().testTag("vital_input_glucose")
          )
          OutlinedTextField(
            value = notesText,
            onValueChange = { notesText = it },
            label = { Text(if (isHindi) "टिप्पणी (उदा. सुबह नाश्ते से पहले)" else "Optional Note (e.g. Fasting)") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().testTag("vital_input_notes")
          )
        }
      },
      confirmButton = {
        Button(
          onClick = {
            val sys = sysText.toIntOrNull()
            val dia = diaText.toIntOrNull()
            val pulse = pulseText.toIntOrNull()
            val spo2 = spo2Text.toIntOrNull()
            val glucose = glucoseText.toIntOrNull()
            if (sys != null || dia != null || pulse != null || spo2 != null || glucose != null) {
              onLogSelfVital(sys, dia, pulse, spo2, glucose, notesText)
              showLogVitalDialog = false
            }
          },
          colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
          modifier = Modifier.testTag("save_vital_btn")
        ) {
          Text(if (isHindi) "सुरक्षित करें" else "Save Reading")
        }
      },
      dismissButton = {
        TextButton(onClick = { showLogVitalDialog = false }) {
          Text(if (isHindi) "रद्द करें" else "Cancel")
        }
      }
    )
  }
}


@Composable
fun PatientNotificationsInboxCard(
  patientId: String,
  isHindi: Boolean,
  isServerAuthenticated: Boolean,
  backendClient: NityaAyuBackendClient,
  authRepository: com.example.data.remote.BackendAuthRepository?,
  onOpenBookings: (String?) -> Unit,
  onSessionExpiredOrRevoked: () -> Unit
) {
  val repository = remember(backendClient, authRepository) {
    BackendPatientNotificationsRepository(backendClient, authRepository)
  }
  val scope = rememberCoroutineScope()
  var notifications by remember(patientId, isServerAuthenticated) {
    mutableStateOf<List<RemotePatientNotificationDto>>(emptyList())
  }
  var unreadCount by remember(patientId, isServerAuthenticated) { mutableStateOf(0) }
  var isLoading by remember(patientId, isServerAuthenticated) { mutableStateOf(false) }
  var loadError by remember(patientId, isServerAuthenticated) { mutableStateOf(false) }

  suspend fun refreshNotifications() {
    if (!isServerAuthenticated || isLoading) return
    isLoading = true
    loadError = false
    try {
      when (val result = repository.listNotifications(limit = 20)) {
        is BackendApiResult.Success -> {
          notifications = result.data.items
          unreadCount = result.data.unreadCount
        }
        is BackendApiResult.Unauthorized -> {
          loadError = true
          onSessionExpiredOrRevoked()
        }
        else -> loadError = true
      }
    } catch (cancelled: kotlinx.coroutines.CancellationException) {
      throw cancelled
    } catch (_: Exception) {
      // A temporary network failure must not stop future inbox refreshes.
      loadError = true
    } finally {
      isLoading = false
    }
  }

  LaunchedEffect(patientId, isServerAuthenticated) {
    while (isServerAuthenticated) {
      refreshNotifications()
      delay(60_000L)
    }
  }

  if (!isServerAuthenticated) return
  Card(
    modifier = Modifier.fillMaxWidth().testTag("patient_home_notifications_inbox"),
    shape = RoundedCornerShape(14.dp),
    colors = CardDefaults.cardColors(containerColor = CardWhite)
  ) {
    Column(
      modifier = Modifier.padding(14.dp),
      verticalArrangement = Arrangement.spacedBy(9.dp)
    ) {
      Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
      ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
          Icon(Icons.Filled.Notifications, contentDescription = null, tint = TealDark)
          Text(if (isHindi) "सूचनाएँ" else "Notifications", fontWeight = FontWeight.Bold, color = TealDark)
          if (unreadCount > 0) {
            Surface(shape = CircleShape, color = TealLight) {
              Text(
                unreadCount.toString(),
                modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                fontSize = 11.sp,
                fontWeight = FontWeight.Bold,
                color = TealDark
              )
            }
          }
        }
        Row {
          TextButton(
            onClick = { scope.launch { refreshNotifications() } },
            enabled = !isLoading,
            modifier = Modifier.testTag("patient_notifications_refresh")
          ) { Text(if (isHindi) "रिफ्रेश" else "Refresh") }
          if (unreadCount > 0) {
            TextButton(
              onClick = {
                scope.launch {
                  when (val result = repository.markAllRead()) {
                    is BackendApiResult.Success -> {
                      notifications = notifications.map { it.copy(readAt = it.readAt ?: "read") }
                      unreadCount = 0
                    }
                    is BackendApiResult.Unauthorized -> onSessionExpiredOrRevoked()
                    else -> loadError = true
                  }
                }
              },
              modifier = Modifier.testTag("patient_notifications_mark_all_read")
            ) { Text(if (isHindi) "सब पढ़ें" else "Mark all read") }
          }
        }
      }
      when {
        isLoading && notifications.isEmpty() -> LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
        loadError && notifications.isEmpty() -> Text(
          if (isHindi) "सूचनाएँ लोड नहीं हो सकीं। पुनः प्रयास करें।" else "Could not load notifications. Please retry.",
          fontSize = 12.sp,
          color = WarningAmber
        )
        notifications.isEmpty() -> Text(
          if (isHindi) "अभी कोई नई सूचना नहीं है।" else "No notifications yet.",
          fontSize = 12.sp,
          color = TextMuted
        )
        else -> notifications.take(5).forEach { item ->
          Column(
            modifier = Modifier
              .fillMaxWidth()
              .clip(RoundedCornerShape(9.dp))
              .background(if (item.isRead) Color.Transparent else TealLight.copy(alpha = 0.45f))
              .clickable {
                scope.launch {
                  if (!item.isRead) {
                    when (val result = repository.markRead(item.id)) {
                      is BackendApiResult.Success -> {
                        if (result.data) {
                          notifications = notifications.map {
                            if (it.id == item.id) it.copy(readAt = "read") else it
                          }
                          unreadCount = (unreadCount - 1).coerceAtLeast(0)
                        }
                      }
                      is BackendApiResult.Unauthorized -> onSessionExpiredOrRevoked()
                      else -> loadError = true
                    }
                  }
                  if (item.targetType == "MARKETPLACE_BOOKING") onOpenBookings(item.targetId)
                }
              }
              .padding(9.dp)
              .testTag("patient_notification_${item.id}"),
            verticalArrangement = Arrangement.spacedBy(3.dp)
          ) {
            Text(
              if (isHindi) item.titleHi else item.titleEn,
              fontWeight = if (item.isRead) FontWeight.Medium else FontWeight.Bold,
              fontSize = 12.sp,
              color = TealDark
            )
            Text(
              if (isHindi) item.bodyHi else item.bodyEn,
              fontSize = 11.sp,
              color = TextMuted
            )
          }
          if (item != notifications.take(5).lastOrNull()) HorizontalDivider()
        }
      }
    }
  }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PatientDedicatedBookingScreen(
  focusSection: PatientHomeFocusSection,
  focusedAsset: NityaAyuVisualAsset?,
  externalMarketplaceCategoryCode: String?,
  externalMarketplaceFilterTrigger: Int,
  focusBookingId: String?,
  patientId: String,
  isGuest: Boolean,
  isHindi: Boolean,
  localProfile: PatientLocalProfileEntity?,
  defaultPincode: String,
  backendClient: NityaAyuBackendClient,
  appSessionState: com.example.data.remote.AppSessionState,
  authRepository: com.example.data.remote.BackendAuthRepository?,
  patientRepository: com.example.data.remote.BackendPatientRepository?,
  homeCareRepository: com.example.data.remote.BackendHomeCareRepository?,
  onSessionExpiredOrRevoked: () -> Unit,
  onNavigateBack: () -> Unit
) {
  val categoryObj = MarketplacePartnerCategory.fromApiCode(externalMarketplaceCategoryCode)
  val screenTitle = when (focusSection) {
    PatientHomeFocusSection.HOME_CARE_BOOKINGS ->
      if (isHindi) "होम-केयर नर्सिंग विज़िट" else "Home-Care Nursing Visits"
    PatientHomeFocusSection.PARTNER_MARKETPLACE -> {
      focusedAsset?.let { if (isHindi) it.titleHi else it.titleEn }
        ?: categoryObj?.let { if (isHindi) it.labelHi else it.labelEn }
        ?: if (isHindi) "पार्टनर स्वास्थ्य मार्केटप्लेस" else "Partner Healthcare Marketplace"
    }
  }
  val screenSubtitle = when (focusSection) {
    PatientHomeFocusSection.HOME_CARE_BOOKINGS ->
      if (isHindi) "समर्पित बुकिंग एवं सर्वर सिंक पेज" else "Dedicated Booking & Server Sync Page"
    PatientHomeFocusSection.PARTNER_MARKETPLACE -> {
      val catLabel = categoryObj?.let { if (isHindi) it.labelHi else it.labelEn }
        ?: if (isHindi) "सभी 9 श्रेणियां" else "All 9 Specialties"
      if (isHindi) "समर्पित बुकिंग पेज • $catLabel" else "Dedicated Booking Page • $catLabel"
    }
  }
  val focusBannerTitle = when (focusSection) {
    PatientHomeFocusSection.HOME_CARE_BOOKINGS ->
      if (isHindi) "सक्रिय अनुभाग: होम-केयर नर्सिंग एवं केयरगिवर विज़िट"
      else "Active Section: Home-Care Nursing & Caregiver Visits"
    PatientHomeFocusSection.PARTNER_MARKETPLACE -> {
      val assetLabel = focusedAsset?.let { if (isHindi) it.titleHi else it.titleEn }
      val categoryLabel = categoryObj?.let { if (isHindi) it.labelHi else it.labelEn }
        ?: if (isHindi) "सभी श्रेणियां (All)" else "All Categories"
      if (assetLabel != null) {
        if (isHindi) "सक्रिय सेवा: $assetLabel • $categoryLabel"
        else "Active Service: $assetLabel • $categoryLabel"
      } else {
        if (isHindi) "सक्रिय सेवा: सत्यापित पार्टनर मार्केटप्लेस • $categoryLabel"
        else "Active Service: Partner Marketplace • $categoryLabel"
      }
    }
  }
  val focusTargetTag = "active_focus_target_${focusSection.name}_${externalMarketplaceCategoryCode ?: "ALL"}"
  val bookingScrollState = rememberScrollState()

  Column(
    modifier = Modifier
      .fillMaxSize()
      .background(SurfaceBackground)
      .testTag("patient_dedicated_booking_screen")
  ) {
    TopAppBar(
      navigationIcon = {
        IconButton(
          onClick = onNavigateBack,
          modifier = Modifier.testTag("booking_screen_back_btn")
        ) {
          Icon(
            imageVector = Icons.AutoMirrored.Filled.ArrowBack,
            contentDescription = if (isHindi) "वापस जाएं" else "Back",
            tint = NityaDeepEmerald
          )
        }
      },
      title = {
        Row(
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
          NityaAyuPortalLogoEmblem(size = 36.dp)
          Column(modifier = Modifier.weight(1f, fill = false)) {
            Text(
              text = screenTitle,
              style = MaterialTheme.typography.titleMedium.copy(
                fontWeight = FontWeight.Bold,
                color = NityaDeepEmerald
              ),
              maxLines = 1,
              overflow = TextOverflow.Ellipsis
            )
            Text(
              text = screenSubtitle,
              style = MaterialTheme.typography.bodySmall.copy(
                color = TextMuted,
                fontSize = 11.sp
              ),
              maxLines = 1,
              overflow = TextOverflow.Ellipsis
            )
          }
        }
      },
      actions = {
        OutlinedButton(
          onClick = onNavigateBack,
          border = BorderStroke(1.dp, NityaDeepEmerald),
          colors = ButtonDefaults.outlinedButtonColors(contentColor = NityaDeepEmerald),
          shape = RoundedCornerShape(8.dp),
          contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
          modifier = Modifier
            .padding(end = 8.dp)
            .heightIn(min = 40.dp)
            .testTag("clear_service_focus_btn")
        ) {
          Text(
            text = if (isHindi) "सभी सेवाएं देखें" else "All Services",
            fontWeight = FontWeight.Bold,
            fontSize = 11.sp
          )
        }
      },
      colors = TopAppBarDefaults.topAppBarColors(containerColor = CardWhite)
    )

    Card(
      shape = RoundedCornerShape(bottomStart = 14.dp, bottomEnd = 14.dp),
      colors = CardDefaults.cardColors(containerColor = NityaIvory),
      border = BorderStroke(1.dp, NityaGold),
      elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
      modifier = Modifier
        .fillMaxWidth()
        .testTag("active_service_focus_banner")
    ) {
      Row(
        modifier = Modifier
          .fillMaxWidth()
          .padding(horizontal = 16.dp, vertical = 10.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
      ) {
        Column(
          modifier = Modifier
            .weight(1f)
            .testTag(focusTargetTag)
        ) {
          Text(
            text = focusBannerTitle,
            fontWeight = FontWeight.Bold,
            fontSize = 12.sp,
            color = NityaDeepEmerald
          )
          Text(
            text = if (isHindi)
              "स्वतंत्र बुकिंग स्क्रीन • वापस जाने पर होम स्क्रॉल स्थिति सुरक्षित रहती है"
            else
              "Dedicated booking screen • Back restores your exact Home scroll position",
            fontSize = 11.sp,
            color = TextMuted
          )
        }
      }
    }

    Column(
      modifier = Modifier
        .fillMaxSize()
        .verticalScroll(bookingScrollState)
        .padding(horizontal = 16.dp, vertical = 12.dp)
        .testTag("booking_destination_scroll_container"),
      verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
      when (focusSection) {
        PatientHomeFocusSection.HOME_CARE_BOOKINGS -> {
          HomeCareAndServerSyncSection(
            patientId = patientId,
            isGuest = isGuest,
            isHindi = isHindi,
            localProfile = localProfile,
            backendClient = backendClient,
            appSessionState = appSessionState,
            authRepository = authRepository,
            patientRepository = patientRepository,
            homeCareRepository = homeCareRepository,
            onSessionExpiredOrRevoked = onSessionExpiredOrRevoked
          )
        }
        PatientHomeFocusSection.PARTNER_MARKETPLACE -> {
          PatientMarketplaceSection(
            patientId = patientId,
            isGuest = isGuest,
            isHindi = isHindi,
            defaultPincode = defaultPincode,
            externalSelectedCategoryCode = externalMarketplaceCategoryCode,
            externalFilterTrigger = externalMarketplaceFilterTrigger,
            focusBookingId = focusBookingId,
            backendClient = backendClient,
            appSessionState = appSessionState,
            authRepository = authRepository,
            onSessionExpiredOrRevoked = onSessionExpiredOrRevoked
          )
        }
      }
      Spacer(modifier = Modifier.height(24.dp))
    }
  }
}

private data class quadrupletProfileInput(
  val bloodGroup: String,
  val allergies: String,
  val city: String,
  val pincode: String
)

@Composable
private fun FamilyCareCircleContent(
  patientId: String,
  isGuest: Boolean = false,
  isHindi: Boolean,
  appSessionState: com.example.data.remote.AppSessionState = com.example.data.remote.AppSessionState.LOCAL_DEBUG_DEMO,
  preferencesRepo: AppPreferencesRepository,
  privacyRepository: BackendPrivacyRepository,
  onOpenEmergency: () -> Unit
) {
  val coroutineScope = rememberCoroutineScope()
  val isServerSession =
    appSessionState == com.example.data.remote.AppSessionState.SERVER_AUTHENTICATED && !isGuest

  var isEmergencyDisclosureGranted by remember(patientId, isGuest) {
    mutableStateOf(
      NityaAyuConsentGovernanceManager.isPurposeConsentGranted(
        preferencesRepo = preferencesRepo,
        patientId = patientId,
        isGuest = isGuest,
        purpose = "EMERGENCY_CONTACT_DISCLOSURE",
        requireServerVerified = false
      )
    )
  }
  var emergencyConsentAuditBanner by remember(patientId) { mutableStateOf<String?>(null) }

  LazyColumn(
    modifier = Modifier
      .fillMaxSize()
      .padding(horizontal = 16.dp, vertical = 12.dp),
    verticalArrangement = Arrangement.spacedBy(14.dp)
  ) {
    item {
      SectionHeader(
        title = if (isHindi) "परिवार एवं देखभाल नेटवर्क" else "Family & Care Circle",
        subtitle = "Caregiver Coordination"
      )
    }

    item {
      Card(
        shape = RoundedCornerShape(14.dp),
        colors = CardDefaults.cardColors(containerColor = CardWhite),
        elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
        modifier = Modifier.fillMaxWidth().testTag("emergency_contact_consent_card")
      ) {
        Column(modifier = Modifier.padding(16.dp)) {
          Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
          ) {
            Text(
              text = if (isHindi)
                "आपातकालीन संपर्क प्रकटीकरण सहमति (EMERGENCY_CONTACT_DISCLOSURE)"
              else
                "Emergency Contact Disclosure Consent (EMERGENCY_CONTACT_DISCLOSURE)",
              fontWeight = FontWeight.Bold,
              fontSize = 14.sp,
              color = TextDark,
              modifier = Modifier.weight(1f)
            )
            StatusPill(
              text = if (isEmergencyDisclosureGranted) {
                if (isHindi) "सक्रिय (GRANTED)" else "GRANTED"
              } else {
                if (isHindi) "निष्क्रिय (WITHDRAWN)" else "NOT GRANTED"
              },
              bg = if (isEmergencyDisclosureGranted) SuccessLight else WarningLight,
              textColor = if (isEmergencyDisclosureGranted) SuccessGreen else WarningAmber
            )
          }
          Spacer(modifier = Modifier.height(6.dp))
          Text(
            text = if (isHindi)
              "यह सहमति केवल आपातकालीन देखभाल समन्वय के दौरान आपके नामित परिजनों के साथ संपर्क साझाकरण को नियंत्रित और ऑडिट करती है। जीवन-रक्षक 108 एम्बुलेंस, 112 आपातकालीन हेल्पलाइन और प्रत्यक्ष SOS कॉलिंग कभी भी अवरुद्ध नहीं होती।"
            else
              "This consent audits and governs sharing emergency contact details during care coordination. Life-safety 108 Ambulance, 112 National Helpline, and direct emergency calling are NEVER blocked even if this consent is withdrawn.",
            fontSize = 11.sp,
            color = TextMuted,
            lineHeight = 16.sp
          )
          emergencyConsentAuditBanner?.let { msg ->
            Spacer(modifier = Modifier.height(6.dp))
            Text(
              text = msg,
              fontSize = 11.sp,
              fontWeight = FontWeight.SemiBold,
              color = TealPrimary,
              modifier = Modifier.testTag("emergency_consent_audit_notice")
            )
          }
          if (!isGuest) {
            Spacer(modifier = Modifier.height(10.dp))
            OutlinedButton(
              onClick = {
                val targetState = !isEmergencyDisclosureGranted
                coroutineScope.launch {
                  if (isServerSession) {
                    privacyRepository.updateSingleConsent(
                      purpose = "EMERGENCY_CONTACT_DISCLOSURE",
                      isGranted = targetState,
                      consentVersion = "1.0"
                    )
                  }
                  NityaAyuConsentGovernanceManager.recordContextualConsentDecision(
                    preferencesRepo = preferencesRepo,
                    patientId = patientId,
                    isGuest = isGuest,
                    purpose = "EMERGENCY_CONTACT_DISCLOSURE",
                    isGranted = targetState,
                    consentVersion = "1.0",
                    isServerVerified = isServerSession
                  )
                  isEmergencyDisclosureGranted = targetState
                  emergencyConsentAuditBanner = if (targetState) {
                    if (isHindi)
                      "EMERGENCY_CONTACT_DISCLOSURE सहमति प्रदान की गई और ऑडिट इतिहास में दर्ज की गई।"
                    else
                      "EMERGENCY_CONTACT_DISCLOSURE consent GRANTED and recorded in audit history."
                  } else {
                    if (isHindi)
                      "EMERGENCY_CONTACT_DISCLOSURE सहमति वापस ले ली गई। 108/112 आपातकालीन कॉलिंग पूर्णतः चालू है।"
                    else
                      "EMERGENCY_CONTACT_DISCLOSURE consent WITHDRAWN. 108/112 life-safety emergency calling remains 100% unrestricted."
                  }
                }
              },
              shape = RoundedCornerShape(8.dp),
              modifier = Modifier.fillMaxWidth().testTag("emergency_consent_toggle_btn")
            ) {
              Text(
                text = if (isEmergencyDisclosureGranted) {
                  if (isHindi) "आपातकालीन संपर्क साझाकरण सहमति वापस लें" else "Withdraw Emergency Contact Disclosure Consent"
                } else {
                  if (isHindi) "आपातकालीन संपर्क साझाकरण सहमति दें" else "Grant Emergency Contact Disclosure Consent"
                },
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold
              )
            }
          }
        }
      }
    }

    item {
      Card(
        shape = RoundedCornerShape(14.dp),
        colors = CardDefaults.cardColors(containerColor = CardWhite),
        elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
        modifier = Modifier.fillMaxWidth()
      ) {
        Column(modifier = Modifier.padding(16.dp)) {
          Text(
            text = if (isHindi) "स्थानीय प्राथमिक देखभालकर्ता (Primary Caregivers)" else "Local Care Circle",
            fontWeight = FontWeight.Bold,
            fontSize = 15.sp,
            color = TextDark
          )
          Spacer(modifier = Modifier.height(8.dp))
          Text(
            text = if (isHindi)
              "आपातकाल के समय संपर्क हेतु अपने विश्वसनीय परिजनों के नंबर Room डेटाबेस में सुरक्षित रखें।"
            else
              "Save trusted family and community emergency contacts locally in your isolated Room database profile.",
            fontSize = 12.sp,
            color = TextMuted,
            lineHeight = 17.sp
          )
          Spacer(modifier = Modifier.height(14.dp))
          Button(
            onClick = onOpenEmergency,
            colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
            shape = RoundedCornerShape(8.dp),
            modifier = Modifier.fillMaxWidth()
          ) {
            Icon(Icons.Filled.Phone, contentDescription = null, modifier = Modifier.size(16.dp))
            Spacer(modifier = Modifier.width(8.dp))
            Text(if (isHindi) "आपातकालीन संपर्क सूची देखें" else "Manage Emergency Contacts")
          }
        }
      }
    }

    item {
      NityaAyuIllustratedStateCard(
        stateType = NityaAyuUiStateIllustration.EMPTY_NOTIFICATIONS,
        isHindi = isHindi,
        titleEn = "No Pending Family Care Alerts",
        titleHi = "परिवार देखभाल की कोई लंबित सूचना नहीं",
        messageEn = "Your family care circle notifications and medicine alerts will appear here when triggered.",
        messageHi = "आपके परिवार नेटवर्क की स्वास्थ्य सूचनाएं और दवा अलर्ट यहाँ दिखाई देंगे।"
      )
    }
  }
}

@Composable
private fun AbhaRecordsContent(
  patientId: String,
  isGuest: Boolean = false,
  isHindi: Boolean,
  backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance,
  appSessionState: com.example.data.remote.AppSessionState = com.example.data.remote.AppSessionState.LOCAL_DEBUG_DEMO,
  authRepository: com.example.data.remote.BackendAuthRepository? = null,
  onSessionExpiredOrRevoked: () -> Unit = {}
) {
  LazyColumn(
    modifier = Modifier
      .fillMaxSize()
      .padding(horizontal = 16.dp, vertical = 12.dp)
      .testTag("abha_records_lazy_column"),
    verticalArrangement = Arrangement.spacedBy(14.dp)
  ) {
    item(key = "section_abha_header") {
      SectionHeader(
        title = if (isHindi) "आयुष्मान भारत स्वास्थ्य खाता (ABHA)" else "Ayushman Bharat Digital Health (ABHA)",
        subtitle = if (isHindi) "असंबद्ध (Not Connected)" else "ABDM Gateway Not Connected"
      )
    }

    item(key = "section_abha_card") {
      // Truthful ABHA Status Card — Never invents an ABHA number or implies ABDM connectivity
      Card(
        shape = RoundedCornerShape(18.dp),
        colors = CardDefaults.cardColors(containerColor = StaffNavy),
        elevation = CardDefaults.cardElevation(defaultElevation = 4.dp),
        modifier = Modifier.fillMaxWidth().testTag("abha_card")
      ) {
        Column(modifier = Modifier.padding(20.dp)) {
          Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
          ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
              Box(
                modifier = Modifier
                  .size(36.dp)
                  .clip(CircleShape)
                  .background(WarningAmber),
                contentAlignment = Alignment.Center
              ) {
                Icon(Icons.Filled.LinkOff, contentDescription = null, tint = Color.White)
              }
              Spacer(modifier = Modifier.width(10.dp))
              Column {
                Text(
                  text = if (isHindi) "ABHA / ABDM स्थिति" else "ABHA / ABDM STATUS",
                  fontWeight = FontWeight.Bold,
                  color = Color.White,
                  fontSize = 14.sp
                )
                Text(
                  text = if (isHindi) "कोई राष्ट्रीय स्वास्थ्य आईडी लिंक नहीं है" else "No National Health ID Linked",
                  color = Color.White.copy(alpha = 0.75f),
                  fontSize = 12.sp
                )
              }
            }
            StatusPill(
              text = if (isHindi) "असंबद्ध" else "NOT CONNECTED",
              bg = WarningLight,
              textColor = WarningAmber
            )
          }

          Spacer(modifier = Modifier.height(16.dp))

          Text(
            text = if (isHindi)
              "कोई ABHA संख्या जारी या सत्यापित नहीं"
            else
              "No ABHA Number Linked",
            fontWeight = FontWeight.Bold,
            fontSize = 17.sp,
            color = Color.White
          )

          Spacer(modifier = Modifier.height(8.dp))

          Text(
            text = if (isHindi)
              "इस बिल्ड में ABDM (आयुष्मान भारत डिजिटल मिशन) सर्वर गेटवे जुड़ा नहीं है। किसी भी नकली ABHA नंबर या पहचान का निर्माण नहीं किया जाता है।"
            else
              "The Ayushman Bharat Digital Mission (ABDM) gateway is not connected in this build. No ABHA number or ABHA address is fabricated or auto-generated.",
            fontSize = 12.sp,
            color = Color.White.copy(alpha = 0.85f),
            lineHeight = 17.sp
          )
        }
      }
    }

    item(key = "smart_medical_memory_timeline") {
      SmartMedicalMemoryTimeline(
        isHindi = isHindi,
        isGuest = isGuest,
        appSessionState = appSessionState,
        backendClient = backendClient,
        onSessionExpiredOrRevoked = onSessionExpiredOrRevoked
      )
    }

    item(key = "section_central_privacy_rights") {
      PatientPrivacyRightsSection(
        patientId = patientId,
        isGuest = isGuest,
        isHindi = isHindi,
        backendClient = backendClient,
        appSessionState = appSessionState,
        authRepository = authRepository,
        onSessionExpiredOrRevoked = onSessionExpiredOrRevoked
      )
    }
  }
}


/**
 * Server-backed Smart Medical Memory timeline.
 * Records are fetched only for a verified server-authenticated patient session.
 * No clinical data is cached locally and no medicine is inferred as currently active.
 */
@Composable
private fun SmartMedicalMemoryTimeline(
  isHindi: Boolean,
  isGuest: Boolean,
  appSessionState: com.example.data.remote.AppSessionState,
  backendClient: NityaAyuBackendClient,
  onSessionExpiredOrRevoked: () -> Unit
) {
  data class MedicalRecordRow(
    val id: String,
    val title: String,
    val category: String,
    val doctor: String,
    val facility: String,
    val reportDate: String,
    val notes: String,
    val source: String
  )

  var searchText by remember { mutableStateOf("") }
  var rows by remember { mutableStateOf<List<MedicalRecordRow>>(emptyList()) }
  var isLoading by remember { mutableStateOf(false) }
  var hasLoaded by remember { mutableStateOf(false) }
  var errorText by remember { mutableStateOf<String?>(null) }
  var downloadMessage by remember { mutableStateOf<String?>(null) }
  var isDownloading by remember { mutableStateOf<String?>(null) }
  var pendingDownloadBytes by remember { mutableStateOf<ByteArray?>(null) }
  var uploadTitle by remember { mutableStateOf("") }
  var uploadDoctor by remember { mutableStateOf("") }
  var uploadFacility by remember { mutableStateOf("") }
  var uploadDate by remember { mutableStateOf(SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())) }
  var uploadNotes by remember { mutableStateOf("") }
  var uploadCategory by remember { mutableStateOf("PRESCRIPTION") }
  var categoryMenuExpanded by remember { mutableStateOf(false) }
  var uploadConsentGranted by remember { mutableStateOf(false) }
  var selectedUploadBytes by remember { mutableStateOf<ByteArray?>(null) }
  var selectedUploadName by remember { mutableStateOf<String?>(null) }
  var selectedUploadMime by remember { mutableStateOf<String?>(null) }
  var uploadMessage by remember { mutableStateOf<String?>(null) }
  var isUploading by remember { mutableStateOf(false) }
  var isReadingUpload by remember { mutableStateOf(false) }
  val context = LocalContext.current
  val scope = rememberCoroutineScope()
  val medicalUploadPicker = rememberLauncherForActivityResult(
    contract = ActivityResultContracts.OpenDocument()
  ) { uri ->
    if (uri != null) {
      scope.launch {
        isReadingUpload = true
        uploadMessage = null
        val result = withContext(Dispatchers.IO) {
          runCatching {
            val mime = context.contentResolver.getType(uri).orEmpty()
            require(mime in setOf("application/pdf", "image/png", "image/jpeg")) {
              "Only PDF, JPG or PNG files are accepted."
            }
            var name = uri.lastPathSegment?.substringAfterLast('/')?.ifBlank { "medical-record" } ?: "medical-record"
            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
              if (cursor.moveToFirst()) {
                val index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                if (index >= 0) name = cursor.getString(index)?.takeIf { it.isNotBlank() } ?: name
              }
            }
            val bytes = context.contentResolver.openInputStream(uri)?.use { input ->
              val output = ByteArrayOutputStream()
              val buffer = ByteArray(8 * 1024)
              var totalBytes = 0
              while (true) {
                val count = input.read(buffer)
                if (count < 0) break
                totalBytes += count
                require(totalBytes <= 10 * 1024 * 1024) { "File must be 10 MB or smaller." }
                output.write(buffer, 0, count)
              }
              output.toByteArray()
            } ?: error("Could not read the selected file.")
            require(bytes.isNotEmpty()) { "The selected file is empty." }
            Triple(name.take(200), mime, bytes)
          }
        }
        result.onSuccess { (name, mime, bytes) ->
          selectedUploadName = name
          selectedUploadMime = mime
          selectedUploadBytes = bytes
          uploadMessage = if (isHindi) "फाइल चुनी गई: $name" else "Selected file: $name"
        }.onFailure { error ->
          selectedUploadBytes = null
          selectedUploadName = null
          selectedUploadMime = null
          uploadMessage = error.message ?: if (isHindi) "फाइल पढ़ी नहीं जा सकी।" else "Could not read the selected file."
        }
        isReadingUpload = false
      }
    }
  }
  val saveDownloadedFileLauncher = rememberLauncherForActivityResult(
    contract = ActivityResultContracts.StartActivityForResult()
  ) { result ->
    val destination = result.data?.data
    val bytes = pendingDownloadBytes
    pendingDownloadBytes = null
    if (destination != null && bytes != null) {
      val saved = runCatching {
        context.contentResolver.openOutputStream(destination)?.use { output -> output.write(bytes) }
          ?: error("Unable to open the selected file location")
      }.isSuccess
      downloadMessage = if (saved) {
        if (isHindi) "फाइल आपके चुने हुए स्थान पर सेव हो गई।" else "File saved to your selected location."
      } else {
        if (isHindi) "फाइल सेव नहीं हो सकी। दोबारा प्रयास करें।" else "Could not save the file. Please try again."
      }
    } else if (bytes != null) {
      downloadMessage = if (isHindi) "डाउनलोड रद्द किया गया।" else "Download cancelled."
    }
  }

  val canReadServerRecords = !isGuest &&
    appSessionState == com.example.data.remote.AppSessionState.SERVER_AUTHENTICATED

  val loadRecords: (String) -> Unit = { query ->
    if (canReadServerRecords) {
      scope.launch {
        isLoading = true
        errorText = null
        val encodedQuery = java.net.URLEncoder.encode(query.trim(), "UTF-8")
        val path = if (encodedQuery.isBlank()) {
          "/api/v1/patient/medical-records"
        } else {
          "/api/v1/patient/medical-records?search=$encodedQuery"
        }
        when (val result = backendClient.executeJsonRequest(
          method = "GET",
          path = path,
          requiresAuth = true,
          responseParser = { json ->
            val items = json.optJSONArray("items")
            buildList {
              if (items != null) {
                for (index in 0 until items.length()) {
                  val item = items.optJSONObject(index) ?: continue
                  add(
                    MedicalRecordRow(
                      id = item.optString("id"),
                      title = item.optString("title").ifBlank { if (isHindi) "मेडिकल रिकॉर्ड" else "Medical record" },
                      category = item.optString("category"),
                      doctor = item.optString("doctorName"),
                      facility = item.optString("hospitalOrLabName").ifBlank { item.optString("partnerDisplayName") },
                      reportDate = item.optString("reportDate"),
                      notes = item.optString("notes"),
                      source = item.optString("sourceType")
                    )
                  )
                }
              }
            }
          }
        )) {
          is BackendApiResult.Success -> {
            rows = result.data
            hasLoaded = true
          }
          is BackendApiResult.Unauthorized -> {
            errorText = if (isHindi) "लॉगिन सत्र समाप्त हुआ है। दोबारा लॉगिन करें।" else "Your login session has expired. Please sign in again."
            onSessionExpiredOrRevoked()
          }
          is BackendApiResult.OfflineMode -> {
            errorText = if (isHindi) "मेडिकल रिकॉर्ड देखने के लिए इंटरनेट और सर्वर लॉगिन जरूरी है।" else "Internet and a verified server login are required to view medical records."
          }
          is BackendApiResult.ValidationError -> {
            errorText = if (isHindi) result.messageHi else result.messageEn
          }
          is BackendApiResult.ApiError -> {
            errorText = if (isHindi) result.messageHi else result.messageEn
          }
          is BackendApiResult.NetworkError -> {
            errorText = if (isHindi) result.messageHi else result.messageEn
          }
        }
        isLoading = false
      }
    }
  }

  LaunchedEffect(canReadServerRecords) {
    if (canReadServerRecords) loadRecords("")
  }

  val uploadMedicalRecord = {
    val bytes = selectedUploadBytes
    val fileName = selectedUploadName
    val mimeType = selectedUploadMime
    if (canReadServerRecords && !isUploading && !isReadingUpload &&
      uploadTitle.trim().length >= 2 && bytes != null && fileName != null &&
      mimeType != null && uploadConsentGranted
    ) {
      scope.launch {
        isUploading = true
        uploadMessage = null
        val requestBody = JSONObject()
          .put("title", uploadTitle.trim())
          .put("category", uploadCategory)
          .put("reportDate", uploadDate.trim())
          .put("fileName", fileName)
          .put("mimeType", mimeType)
          .put("fileContentBase64", Base64.encodeToString(bytes, Base64.NO_WRAP))
          .put("grantCareRecordConsent", true)
        if (uploadDoctor.isNotBlank()) requestBody.put("doctorName", uploadDoctor.trim())
        if (uploadFacility.isNotBlank()) requestBody.put("hospitalOrLabName", uploadFacility.trim())
        if (uploadNotes.isNotBlank()) requestBody.put("notes", uploadNotes.trim())
        when (val result = backendClient.executeJsonRequest(
          method = "POST",
          path = "/api/v1/patient/medical-records",
          requiresAuth = true,
          requestBodyJson = requestBody,
          responseParser = { json -> json.optString("id") }
        )) {
          is BackendApiResult.Success -> {
            uploadMessage = if (isHindi) "मेडिकल रिकॉर्ड सुरक्षित रूप से अपलोड हो गया।" else "Medical record uploaded securely."
            uploadTitle = ""
            uploadDoctor = ""
            uploadFacility = ""
            uploadNotes = ""
            uploadConsentGranted = false
            selectedUploadBytes = null
            selectedUploadName = null
            selectedUploadMime = null
            loadRecords(searchText)
          }
          is BackendApiResult.Unauthorized -> {
            uploadMessage = if (isHindi) "लॉगिन सत्र समाप्त हुआ है। दोबारा लॉगिन करें।" else "Your login session has expired. Please sign in again."
            onSessionExpiredOrRevoked()
          }
          is BackendApiResult.OfflineMode -> uploadMessage = if (isHindi) "अपलोड के लिए इंटरनेट और मरीज लॉगिन जरूरी है।" else "Internet and patient sign-in are required to upload."
          is BackendApiResult.ValidationError -> uploadMessage = if (isHindi) result.messageHi else result.messageEn
          is BackendApiResult.ApiError -> uploadMessage = if (isHindi) result.messageHi else result.messageEn
          is BackendApiResult.NetworkError -> uploadMessage = if (isHindi) result.messageHi else result.messageEn
        }
        isUploading = false
      }
    }
  }

  val downloadRecord: (String) -> Unit = { documentId ->
    if (canReadServerRecords && isDownloading == null) {
      scope.launch {
        isDownloading = documentId
        downloadMessage = null
        when (val result = backendClient.executeJsonRequest(
          method = "GET",
          path = "/api/v1/patient/medical-records/${java.net.URLEncoder.encode(documentId, "UTF-8")}/download",
          requiresAuth = true,
          responseParser = { json ->
            Triple(
              json.optString("fileName").ifBlank { "medical-record" },
              json.optString("mimeType").ifBlank { "application/octet-stream" },
              json.optString("fileContentBase64")
            )
          }
        )) {
          is BackendApiResult.Success -> {
            val (fileName, mimeType, base64) = result.data
            val bytes = runCatching { Base64.decode(base64, Base64.DEFAULT) }.getOrNull()
            if (bytes == null || bytes.isEmpty()) {
              downloadMessage = if (isHindi) "सर्वर से फाइल सही रूप में नहीं मिली।" else "The server returned an invalid file."
            } else {
              pendingDownloadBytes = bytes
              val createIntent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = mimeType
                putExtra(Intent.EXTRA_TITLE, fileName)
              }
              saveDownloadedFileLauncher.launch(createIntent)
            }
          }
          is BackendApiResult.Unauthorized -> {
            downloadMessage = if (isHindi) "लॉगिन सत्र समाप्त हुआ है। दोबारा लॉगिन करें।" else "Your login session has expired. Please sign in again."
            onSessionExpiredOrRevoked()
          }
          is BackendApiResult.OfflineMode -> downloadMessage = if (isHindi) "डाउनलोड के लिए इंटरनेट और लॉगिन जरूरी है।" else "Internet and sign-in are required to download."
          is BackendApiResult.ValidationError -> downloadMessage = if (isHindi) result.messageHi else result.messageEn
          is BackendApiResult.ApiError -> downloadMessage = if (isHindi) result.messageHi else result.messageEn
          is BackendApiResult.NetworkError -> downloadMessage = if (isHindi) result.messageHi else result.messageEn
        }
        isDownloading = null
      }
    }
  }

  Card(
    shape = RoundedCornerShape(16.dp),
    colors = CardDefaults.cardColors(containerColor = CardWhite),
    elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
    modifier = Modifier.fillMaxWidth().testTag("smart_medical_memory_timeline")
  ) {
    Column(
      modifier = Modifier.fillMaxWidth().padding(16.dp),
      verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
      Row(verticalAlignment = Alignment.CenterVertically) {
        Icon(Icons.Filled.History, contentDescription = null, tint = StaffNavy)
        Spacer(modifier = Modifier.width(8.dp))
        Column(modifier = Modifier.weight(1f)) {
          Text(
            text = if (isHindi) "मेरी मेडिकल हिस्ट्री" else "My Medical History",
            fontWeight = FontWeight.Bold,
            fontSize = 17.sp,
            color = TextDark
          )
          Text(
            text = if (isHindi) "आपकी पर्चियाँ और जाँच रिपोर्ट तारीख के अनुसार" else "Your prescriptions and reports, ordered by date",
            fontSize = 12.sp,
            color = TextMuted
          )
        }
        IconButton(
          onClick = { loadRecords(searchText) },
          enabled = canReadServerRecords && !isLoading
        ) {
          Icon(Icons.Filled.Refresh, contentDescription = if (isHindi) "रीफ्रेश" else "Refresh")
        }
      }

      if (!canReadServerRecords) {
        Text(
          text = if (isHindi) "अपनी मेडिकल हिस्ट्री देखने के लिए मरीज के खाते से सुरक्षित सर्वर लॉगिन करें। गेस्ट मोड में निजी रिकॉर्ड नहीं दिखाए जाते।" else "Sign in to your patient account to view medical history. Private records are never shown in guest mode.",
          color = TextMuted,
          fontSize = 13.sp
        )
      } else {
        Column(
          modifier = Modifier.fillMaxWidth().testTag("medical_memory_upload_form"),
          verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
          Text(
            if (isHindi) "नई पर्ची या रिपोर्ट जोड़ें" else "Add a prescription or report",
            fontWeight = FontWeight.SemiBold,
            color = TextDark
          )
          OutlinedTextField(
            value = uploadTitle,
            onValueChange = { uploadTitle = it.take(160) },
            modifier = Modifier.fillMaxWidth().testTag("medical_memory_upload_title"),
            label = { Text(if (isHindi) "रिकॉर्ड का नाम *" else "Record title *") },
            singleLine = true
          )
          Box {
            OutlinedButton(
              onClick = { categoryMenuExpanded = true },
              modifier = Modifier.fillMaxWidth(),
              enabled = !isUploading
            ) {
              Text(
                when (uploadCategory) {
                  "PRESCRIPTION" -> if (isHindi) "पर्ची" else "Prescription"
                  "DISCHARGE_SUMMARY" -> if (isHindi) "डिस्चार्ज सारांश" else "Discharge summary"
                  "DIAGNOSTIC_REPORT" -> if (isHindi) "जाँच रिपोर्ट" else "Diagnostic report"
                  "LAB_REPORT" -> if (isHindi) "लैब रिपोर्ट" else "Lab report"
                  "IMAGING_SCAN" -> if (isHindi) "स्कैन / इमेजिंग" else "Imaging scan"
                  "VACCINATION_RECORD" -> if (isHindi) "टीकाकरण रिकॉर्ड" else "Vaccination record"
                  else -> if (isHindi) "अन्य" else "Other"
                }
              )
              Icon(Icons.Filled.ArrowDropDown, contentDescription = null)
            }
            DropdownMenu(expanded = categoryMenuExpanded, onDismissRequest = { categoryMenuExpanded = false }) {
              listOf("PRESCRIPTION", "DISCHARGE_SUMMARY", "DIAGNOSTIC_REPORT", "LAB_REPORT", "IMAGING_SCAN", "VACCINATION_RECORD", "OTHER").forEach { category ->
                DropdownMenuItem(
                  text = {
                    Text(when (category) {
                      "PRESCRIPTION" -> if (isHindi) "पर्ची" else "Prescription"
                      "DISCHARGE_SUMMARY" -> if (isHindi) "डिस्चार्ज सारांश" else "Discharge summary"
                      "DIAGNOSTIC_REPORT" -> if (isHindi) "जाँच रिपोर्ट" else "Diagnostic report"
                      "LAB_REPORT" -> if (isHindi) "लैब रिपोर्ट" else "Lab report"
                      "IMAGING_SCAN" -> if (isHindi) "स्कैन / इमेजिंग" else "Imaging scan"
                      "VACCINATION_RECORD" -> if (isHindi) "टीकाकरण रिकॉर्ड" else "Vaccination record"
                      else -> if (isHindi) "अन्य" else "Other"
                    })
                  },
                  onClick = { uploadCategory = category; categoryMenuExpanded = false }
                )
              }
            }
          }
          OutlinedTextField(
            value = uploadDate,
            onValueChange = { uploadDate = it.take(10) },
            modifier = Modifier.fillMaxWidth(),
            label = { Text(if (isHindi) "रिकॉर्ड की तारीख (YYYY-MM-DD) *" else "Record date (YYYY-MM-DD) *") },
            singleLine = true
          )
          OutlinedTextField(
            value = uploadDoctor,
            onValueChange = { uploadDoctor = it.take(120) },
            modifier = Modifier.fillMaxWidth(),
            label = { Text(if (isHindi) "डॉक्टर का नाम (वैकल्पिक)" else "Doctor name (optional)") },
            singleLine = true
          )
          OutlinedTextField(
            value = uploadFacility,
            onValueChange = { uploadFacility = it.take(160) },
            modifier = Modifier.fillMaxWidth(),
            label = { Text(if (isHindi) "अस्पताल / लैब (वैकल्पिक)" else "Hospital / lab (optional)") },
            singleLine = true
          )
          OutlinedTextField(
            value = uploadNotes,
            onValueChange = { uploadNotes = it.take(1000) },
            modifier = Modifier.fillMaxWidth(),
            label = { Text(if (isHindi) "नोट (वैकल्पिक)" else "Notes (optional)") },
            minLines = 2,
            maxLines = 4
          )
          OutlinedButton(
            onClick = { medicalUploadPicker.launch(arrayOf("application/pdf", "image/png", "image/jpeg")) },
            enabled = !isUploading && !isReadingUpload,
            modifier = Modifier.fillMaxWidth().testTag("medical_memory_choose_file")
          ) {
            Icon(Icons.Filled.AttachFile, contentDescription = null)
            Spacer(Modifier.width(6.dp))
            Text(
              selectedUploadName ?: if (isHindi) "PDF / JPG / PNG चुनें (अधिकतम 10 MB)" else "Choose PDF / JPG / PNG (max 10 MB)"
            )
          }
          Row(verticalAlignment = Alignment.CenterVertically) {
            Checkbox(
              checked = uploadConsentGranted,
              onCheckedChange = { uploadConsentGranted = it },
              enabled = !isUploading
            )
            Text(
              if (isHindi) "मैं सहमत हूँ कि यह फाइल मेरे मेडिकल रिकॉर्ड के रूप में सुरक्षित रूप से संसाधित और संग्रहीत की जाए।" else "I agree to securely process and store this file as my medical record.",
              fontSize = 12.sp,
              color = TextMuted
            )
          }
          Text(
            if (isHindi) "यह सहमति केवल रिकॉर्ड रखने के लिए है। डॉक्टर के साथ साझा करने की अनुमति अलग से ली जाएगी।" else "This consent is only for storing this record. Sharing with a doctor requires separate permission.",
            fontSize = 11.sp,
            color = TextMuted
          )
          uploadMessage?.let {
            Text(it, color = if (it.contains("अपलोड हो गया") || it.contains("uploaded securely") || it.startsWith("फाइल चुनी गई") || it.startsWith("Selected file")) StaffNavy else MaterialTheme.colorScheme.error, fontSize = 12.sp)
          }
          Button(
            onClick = { uploadMedicalRecord() },
            enabled = canReadServerRecords && !isUploading && !isReadingUpload &&
              uploadTitle.trim().length >= 2 && uploadDate.matches(Regex("\\d{4}-\\d{2}-\\d{2}")) &&
              selectedUploadBytes != null && uploadConsentGranted,
            modifier = Modifier.fillMaxWidth().testTag("medical_memory_upload_submit")
          ) {
            if (isUploading || isReadingUpload) {
              CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
              Spacer(Modifier.width(8.dp))
            }
            Text(if (isUploading) { if (isHindi) "अपलोड हो रहा है…" else "Uploading…" } else if (isHindi) "सुरक्षित अपलोड करें" else "Upload securely")
          }
        }
        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
        OutlinedTextField(
          value = searchText,
          onValueChange = { searchText = it },
          modifier = Modifier.fillMaxWidth().testTag("medical_memory_search"),
          label = { Text(if (isHindi) "डॉक्टर, अस्पताल या रिपोर्ट खोजें" else "Search doctor, facility or record") },
          singleLine = true,
          trailingIcon = {
            IconButton(onClick = { loadRecords(searchText) }, enabled = !isLoading) {
              Icon(Icons.Filled.Search, contentDescription = if (isHindi) "खोजें" else "Search")
            }
          }
        )
        if (isLoading) {
          Row(verticalAlignment = Alignment.CenterVertically) {
            CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
            Spacer(modifier = Modifier.width(10.dp))
            Text(if (isHindi) "मेडिकल रिकॉर्ड लोड हो रहे हैं…" else "Loading medical records…", fontSize = 13.sp, color = TextMuted)
          }
        }
        errorText?.let {
          Text(it, color = MaterialTheme.colorScheme.error, fontSize = 13.sp)
        }
        downloadMessage?.let {
          Text(it, color = if (it.contains("सेव हो गई") || it.contains("saved", ignoreCase = true)) StaffNavy else MaterialTheme.colorScheme.error, fontSize = 12.sp)
        }
        if (!isLoading && errorText == null && hasLoaded && rows.isEmpty()) {
          Text(
            if (isHindi) "अभी कोई मेडिकल रिकॉर्ड उपलब्ध नहीं है। आप पर्ची या रिपोर्ट जोड़ सकते हैं।" else "No medical records found yet. You can add a prescription or report.",
            color = TextMuted,
            fontSize = 13.sp
          )
        }
        rows.forEach { record ->
          HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
          Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(record.title, fontWeight = FontWeight.SemiBold, color = TextDark, fontSize = 14.sp)
            Text(
              listOf(record.reportDate, record.category, record.doctor.takeIf { it.isNotBlank() }, record.facility.takeIf { it.isNotBlank() })
                .filterNotNull().filter { it.isNotBlank() }.joinToString(" • "),
              color = TextMuted,
              fontSize = 12.sp
            )
            if (record.notes.isNotBlank()) {
              Text(record.notes, color = TextMuted, fontSize = 12.sp, maxLines = 3, overflow = TextOverflow.Ellipsis)
            }
            OutlinedButton(
              onClick = { downloadRecord(record.id) },
              enabled = isDownloading == null,
              modifier = Modifier.testTag("medical_memory_download_${record.id}")
            ) {
              if (isDownloading == record.id) {
                CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
              } else {
                Icon(Icons.Filled.Download, contentDescription = null, modifier = Modifier.size(16.dp))
              }
              Spacer(modifier = Modifier.width(6.dp))
              Text(if (isHindi) "मूल फाइल डाउनलोड करें" else "Download original file")
            }
            Text(
              if (record.source == "LAB_PARTNER_UPLOADED") {
                if (isHindi) "प्रयोगशाला द्वारा अपलोड" else "Uploaded by laboratory"
              } else {
                if (isHindi) "आपके द्वारा अपलोड" else "Uploaded by you"
              },
              color = StaffNavy,
              fontSize = 11.sp
            )
          }
        }
        Text(
          if (isHindi) "ध्यान दें: पुरानी पर्ची में लिखी दवा अपने-आप वर्तमान दवा नहीं मानी जाती।" else "Note: A medicine on an old prescription is not automatically treated as a current medicine.",
          color = TextMuted,
          fontSize = 11.sp
        )
      }
    }
  }
}
