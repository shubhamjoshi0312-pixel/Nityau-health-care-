package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.clickable
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.example.AuthInputValidator
import com.example.BuildConfig
import com.example.DemoAuthProvider
import com.example.DemoAuthResult
import com.example.DemoCredentialsProvider
import com.example.data.preferences.AppPreferencesRepository
import com.example.data.preferences.AppUserPreferences
import com.example.data.remote.BackendApiResult
import com.example.data.remote.BackendAuthRepository
import com.example.data.remote.BackendConnectionMode
import com.example.data.remote.BackendPrivacyRepository
import com.example.data.remote.NityaAyuBackendClient
import com.example.data.remote.RemoteAuthSession
import com.example.data.remote.SecureSessionTokenStore
import com.example.security.ReleaseSigningAudit
import com.example.ui.components.LegalDocumentViewerDialog
import com.example.ui.components.NityaAyuConsentGovernanceManager
import com.example.ui.components.NityaAyuOfficialBrandHeroCard
import com.example.ui.components.NityaAyuPortalLogoEmblem
import com.example.ui.theme.*
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.coroutines.launch

/**
 * Structured outcome of an authentication action on [AuthScreen].
 *
 * Guarantees strict separation between:
 * - [RealBackendAuthenticated]: Verified server JWT session (`/api/v1/auth/login` or `/api/v1/auth/register`).
 * - [OfflineDemoSandboxEntered]: Explicit Debug-only local sample sandbox (never triggered by real Sign In / Register).
 * - [Failed]: Validation, Offline/Unconfigured Backend, 401/409/422/429, or NetworkError with bilingual messages.
 * - [IgnoredDuplicateTap]: Duplicate tap blocked while an authentication request is already in flight.
 */
sealed class PatientAuthSubmissionOutcome {
  data class RealBackendAuthenticated(
    val session: RemoteAuthSession
  ) : PatientAuthSubmissionOutcome()

  data class OfflineDemoSandboxEntered(
    val demoMobile: String
  ) : PatientAuthSubmissionOutcome()

  data class Failed(
    val messageEn: String,
    val messageHi: String
  ) : PatientAuthSubmissionOutcome() {
    fun localizedMessage(isHindi: Boolean): String = if (isHindi) messageHi else messageEn
  }

  object IgnoredDuplicateTap : PatientAuthSubmissionOutcome()
}

/**
 * Coordinator used by [AuthScreen] for Patient Sign In, Patient Registration, and the
 * explicit Debug-only Offline Demo Sandbox.
 *
 * Security Invariants:
 * 1. Primary Sign In (`submitRealPatientLogin`) calls ONLY [BackendAuthRepository.loginWithBackend].
 * 2. Primary Registration (`submitRealPatientRegistration`) calls ONLY [BackendAuthRepository.registerPatientWithBackend].
 * 3. Neither method ever falls back to [DemoAuthProvider] when the backend URL is missing or the network fails.
 * 4. [enterOfflineDemoSandbox] is strictly gated by `isDebugSandboxEnabled` (`BuildConfig.DEBUG && demoProvider.isDemoModeActive`).
 * 5. Protects against duplicate taps using an atomic in-flight guard.
 */
class PatientAuthFlowController(
  private val authRepository: BackendAuthRepository,
  private val backendClient: NityaAyuBackendClient,
  private val demoAuthProvider: DemoAuthProvider = DemoCredentialsProvider,
  val isDebugSandboxEnabled: Boolean = BuildConfig.DEBUG && demoAuthProvider.isDemoModeActive
) {
  private val inFlightGuard = AtomicBoolean(false)

  val isSubmitting: Boolean
    get() = inFlightGuard.get()

  suspend fun submitRealPatientLogin(
    rawMobile: String,
    password: String
  ): PatientAuthSubmissionOutcome {
    if (!inFlightGuard.compareAndSet(false, true)) {
      return PatientAuthSubmissionOutcome.IgnoredDuplicateTap
    }
    try {
      val cleanMobile = AuthInputValidator.normalizeMobileInput(rawMobile)
      val validation = AuthInputValidator.validateBackendLoginInput(cleanMobile, password)
      if (!validation.isValid) {
        return PatientAuthSubmissionOutcome.Failed(
          messageEn = validation.errorEn,
          messageHi = validation.errorHi
        )
      }

      val apiResult = authRepository.loginWithBackend(cleanMobile, password)
      return mapBackendAuthResult(apiResult)
    } finally {
      inFlightGuard.set(false)
    }
  }

  suspend fun submitRealPatientRegistration(
    fullName: String,
    rawMobile: String,
    password: String
  ): PatientAuthSubmissionOutcome {
    if (!inFlightGuard.compareAndSet(false, true)) {
      return PatientAuthSubmissionOutcome.IgnoredDuplicateTap
    }
    try {
      val cleanMobile = AuthInputValidator.normalizeMobileInput(rawMobile)
      val validation = AuthInputValidator.validateBackendRegistrationInput(fullName, cleanMobile, password)
      if (!validation.isValid) {
        return PatientAuthSubmissionOutcome.Failed(
          messageEn = validation.errorEn,
          messageHi = validation.errorHi
        )
      }

      val apiResult = authRepository.registerPatientWithBackend(fullName.trim(), cleanMobile, password)
      return mapBackendAuthResult(apiResult)
    } finally {
      inFlightGuard.set(false)
    }
  }

  fun enterOfflineDemoSandbox(
    rawMobile: String = "",
    password: String = ""
  ): PatientAuthSubmissionOutcome {
    if (inFlightGuard.get()) {
      return PatientAuthSubmissionOutcome.IgnoredDuplicateTap
    }
    if (!isDebugSandboxEnabled || !demoAuthProvider.isDemoModeActive) {
      return PatientAuthSubmissionOutcome.Failed(
        messageEn = "Offline Demo Sandbox is disabled in release builds. Please sign in with your AYUVDWAR server account.",
        messageHi = "रिलीज़ बिल्ड में ऑफ़लाइन डेमो सैंडबॉक्स बंद है। कृपया अपने आयुव्द्वार सर्वर खाते से लॉगिन करें।"
      )
    }

    val normalizedCandidate = AuthInputValidator.normalizeMobileInput(rawMobile)
    val sandboxMobile =
      if (AuthInputValidator.isValidIndianMobile(normalizedCandidate)) normalizedCandidate
      else DEFAULT_DEMO_SANDBOX_MOBILE
    val sandboxPassword = password.ifBlank { DEFAULT_DEMO_SANDBOX_PASSWORD }

    return when (val demoRes = demoAuthProvider.authenticatePatientPassword(sandboxMobile, sandboxPassword)) {
      is DemoAuthResult.Success -> {
        // Clear both RAM access token and persisted encrypted session token so no old server session can restore later
        val entered = authRepository.enterDebugDemoSandboxSession(
          demoMobile = demoRes.identifier,
          isDebugBuild = isDebugSandboxEnabled && demoAuthProvider.isDemoModeActive
        )
        if (!entered) {
          PatientAuthSubmissionOutcome.Failed(
            messageEn = "Offline Demo Sandbox is disabled in release builds.",
            messageHi = "रिलीज़ बिल्ड में ऑफ़लाइन डेमो सैंडबॉक्स बंद है।"
          )
        } else {
          PatientAuthSubmissionOutcome.OfflineDemoSandboxEntered(demoMobile = demoRes.identifier)
        }
      }
      is DemoAuthResult.Failure -> {
        PatientAuthSubmissionOutcome.Failed(
          messageEn = demoRes.messageEn,
          messageHi = demoRes.messageHi
        )
      }
    }
  }

  fun enterGuestPreview(guestSessionId: String = "guest_preview"): Boolean {
    if (inFlightGuard.get()) {
      return false
    }
    if (!isDebugSandboxEnabled || !demoAuthProvider.isDemoModeActive) {
      return false
    }
    if (demoAuthProvider.exploreGuest() !is DemoAuthResult.Success) {
      return false
    }
    authRepository.enterGuestPreviewSession(guestSessionId)
    return true
  }

  private fun mapBackendAuthResult(
    result: BackendApiResult<RemoteAuthSession>
  ): PatientAuthSubmissionOutcome {
    return when (result) {
      is BackendApiResult.Success -> {
        PatientAuthSubmissionOutcome.RealBackendAuthenticated(session = result.data)
      }
      is BackendApiResult.OfflineMode -> {
        PatientAuthSubmissionOutcome.Failed(
          messageEn = "Real Server Sign-In Failed: Backend server URL is not configured. ${result.messageEn}",
          messageHi = "सर्वर लॉगिन विफल: बैकएंड सर्वर URL कॉन्फ़िगर नहीं है। ${result.messageHi}"
        )
      }
      is BackendApiResult.Unauthorized -> {
        PatientAuthSubmissionOutcome.Failed(
          messageEn = result.messageEn,
          messageHi = result.messageHi
        )
      }
      is BackendApiResult.ValidationError -> {
        PatientAuthSubmissionOutcome.Failed(
          messageEn = result.messageEn,
          messageHi = result.messageHi
        )
      }
      is BackendApiResult.ApiError -> {
        PatientAuthSubmissionOutcome.Failed(
          messageEn = result.messageEn,
          messageHi = result.messageHi
        )
      }
      is BackendApiResult.NetworkError -> {
        PatientAuthSubmissionOutcome.Failed(
          messageEn = result.messageEn,
          messageHi = result.messageHi
        )
      }
    }
  }

  companion object {
    const val DEFAULT_DEMO_SANDBOX_MOBILE = "9876543210"
    private const val DEFAULT_DEMO_SANDBOX_PASSWORD = "demo_sandbox_local"
  }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun AuthScreen(
  isHindi: Boolean,
  onLanguageToggle: () -> Unit,
  onPatientLoginSuccess: (mobile: String) -> Unit,
  onStaffLoginSuccess: (staffMobile: String, role: String) -> Unit,
  onExploreGuest: () -> Unit,
  backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance,
  authRepository: BackendAuthRepository? = null,
  onPatientBackendSessionVerified: ((RemoteAuthSession) -> Unit)? = null,
  onEnterDebugDemoSandbox: ((demoMobile: String) -> Unit)? = null,
  isDebugSandboxEnabled: Boolean = BuildConfig.DEBUG && DemoCredentialsProvider.isDemoModeActive,
  initialSessionNotice: String? = null,
  requiredTermsVersion: String = BackendPrivacyRepository.getDefaultBilingualLegalDocuments().termsVersion,
  requiredPrivacyVersion: String = BackendPrivacyRepository.getDefaultBilingualLegalDocuments().privacyPolicyVersion
) {
  val context = LocalContext.current
  val focusManager = LocalFocusManager.current
  val coroutineScope = rememberCoroutineScope()
  val preferencesRepo = remember(context) {
    AppPreferencesRepository.getInstance(context.applicationContext)
  }
  val legalDocs = remember(requiredTermsVersion, requiredPrivacyVersion) {
    BackendPrivacyRepository.getDefaultBilingualLegalDocuments().copy(
      termsVersion = requiredTermsVersion,
      privacyPolicyVersion = requiredPrivacyVersion
    )
  }
  var consentRevisionCounter by remember { mutableIntStateOf(0) }
  val acceptedLegalRecord = remember(preferencesRepo, requiredTermsVersion, requiredPrivacyVersion, consentRevisionCounter) {
    preferencesRepo.getLegalAcceptanceRecord(AppPreferencesRepository.SCOPE_FIRST_LAUNCH_DEVICE)
  }
  val isFirstLaunchAccepted = remember(preferencesRepo, requiredTermsVersion, requiredPrivacyVersion, consentRevisionCounter, acceptedLegalRecord) {
    NityaAyuConsentGovernanceManager.isFirstLaunchLegalAccepted(
      preferencesRepo = preferencesRepo,
      requiredTermsVersion = requiredTermsVersion,
      requiredPrivacyVersion = requiredPrivacyVersion
    )
  }
  var showLegalViewerDialog by remember { mutableStateOf(false) }
  var legalViewerShowTermsFirst by remember { mutableStateOf(true) }
  var registrationTermsChecked by remember { mutableStateOf(false) }
  var registrationPrivacyChecked by remember { mutableStateOf(false) }
  var pendingPostLoginSession by remember { mutableStateOf<RemoteAuthSession?>(null) }
  var pendingPostLoginDemoMobile by remember { mutableStateOf<String?>(null) }
  var postLoginTermsChecked by remember { mutableStateOf(false) }
  var postLoginPrivacyChecked by remember { mutableStateOf(false) }
  var postLoginGateError by remember { mutableStateOf<String?>(null) }
  var hasCompletedVerifiedAuthInSession by remember { mutableStateOf(false) }

  var activeBackendClient by remember(backendClient) { mutableStateOf(backendClient) }
  var showServerConfigDialog by remember { mutableStateOf(false) }
  var serverUrlInput by remember(preferencesRepo) {
    mutableStateOf(
      preferencesRepo.getSavedBackendServerUrl().ifEmpty {
        NityaAyuBackendClient.resolveDefaultBaseUrl()
      }
    )
  }
  var serverConfigFeedback by remember { mutableStateOf<Pair<Boolean, String>?>(null) }

  val resolvedAuthRepository = remember(authRepository, activeBackendClient, context) {
    if (authRepository != null && activeBackendClient === backendClient) {
      authRepository
    } else {
      BackendAuthRepository(
        backendClient = activeBackendClient,
        tokenStore = SecureSessionTokenStore(context.applicationContext)
      )
    }
  }

  val activeDemoProvider = remember(isDebugSandboxEnabled) {
    if (isDebugSandboxEnabled) DemoCredentialsProvider else com.example.ProductionDisabledAuthProvider
  }

  val patientFlowController = remember(resolvedAuthRepository, activeBackendClient, isDebugSandboxEnabled, activeDemoProvider) {
    PatientAuthFlowController(
      authRepository = resolvedAuthRepository,
      backendClient = activeBackendClient,
      demoAuthProvider = activeDemoProvider,
      isDebugSandboxEnabled = isDebugSandboxEnabled
    )
  }

  val isRemoteBackendConfigured = activeBackendClient.isBackendConfigured

  val signingAudit = remember(context) {
    ReleaseSigningAudit.inspectRuntimeSigning(context, BuildConfig.DEBUG)
  }

  var selectedTab by remember { mutableIntStateOf(0) } // 0: Patient, 1: Staff
  var isRegistering by remember { mutableStateOf(false) }
  var isSubmitting by remember { mutableStateOf(false) }

  var mobileNumber by remember { mutableStateOf("") }
  var password by remember { mutableStateOf("") }
  var fullName by remember { mutableStateOf("") }
  var isOtpMode by remember { mutableStateOf(false) }
  var isPasswordVisible by remember { mutableStateOf(false) }
  var hasAttemptedSubmit by remember { mutableStateOf(false) }

  // Staff role
  val staffRoles = listOf("Staff Nurse (स्टाफ नर्स)", "Medical Officer (चिकित्सा अधिकारी)", "ANM / ASHA Worker")
  var selectedStaffRole by remember { mutableStateOf(staffRoles[0]) }

  var errorMessage by remember(initialSessionNotice) { mutableStateOf(initialSessionNotice) }

  val isMobileInvalidAfterAttempt =
    hasAttemptedSubmit &&
      if (selectedTab == 0) {
        !AuthInputValidator.isValidIndianMobile(mobileNumber)
      } else {
        !AuthInputValidator.isValidTenDigitMobile(mobileNumber)
      }

  val isPasswordInvalidAfterAttempt =
    hasAttemptedSubmit &&
      !isOtpMode &&
      if (selectedTab == 0 && isRegistering) {
        !AuthInputValidator.isValidRegistrationPassword(password)
      } else if (selectedTab == 0) {
        !AuthInputValidator.isValidLoginPassword(password)
      } else {
        password.isBlank()
      }

  val isNameInvalidAfterAttempt =
    hasAttemptedSubmit &&
      selectedTab == 0 &&
      isRegistering &&
      fullName.trim().length !in AuthInputValidator.MIN_FULL_NAME_LENGTH..AuthInputValidator.MAX_FULL_NAME_LENGTH

  val scrollState = rememberScrollState()

  Scaffold(
    topBar = {
      TopAppBar(
        title = {
          Row(verticalAlignment = Alignment.CenterVertically) {
            NityaAyuPortalLogoEmblem(size = 36.dp)
            Spacer(modifier = Modifier.width(10.dp))
            Column {
              Text(
                text = if (isHindi) "आयुव्द्वार स्वास्थ्य सेवा" else "AYUVDWAR Healthcare",
                style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold)
              )
              Text(
                text = if (isHindi) "ग्रामीण एवं डिजिटल क्लिनिकल पोर्टल" else "Rural & Digital Clinical Portal",
                style = MaterialTheme.typography.bodySmall.copy(color = TextMuted, fontSize = 11.sp)
              )
            }
          }
        },
        actions = {
          TextButton(
            onClick = onLanguageToggle,
            modifier = Modifier.heightIn(min = 48.dp).testTag("auth_lang_toggle")
          ) {
            Icon(
              Icons.Filled.Translate,
              contentDescription = if (isHindi) "भाषा बदलें (Switch to English)" else "Switch Language to Hindi",
              modifier = Modifier.size(18.dp),
              tint = TealPrimary
            )
            Spacer(modifier = Modifier.width(4.dp))
            Text(if (isHindi) "English" else "हिंदी", color = TealPrimary, fontWeight = FontWeight.Bold)
          }
        },
        colors = TopAppBarDefaults.topAppBarColors(containerColor = CardWhite)
      )
    },
    containerColor = SurfaceBackground
  ) { padding ->
    Box(
      modifier = Modifier
        .fillMaxSize()
        .padding(padding),
      contentAlignment = Alignment.TopCenter
    ) {
      Column(
        modifier = Modifier
          .fillMaxWidth()
          .widthIn(max = 600.dp)
          .verticalScroll(scrollState)
          .padding(horizontal = 20.dp, vertical = 16.dp),
        horizontalAlignment = Alignment.CenterHorizontally
      ) {
        // Official AYUVDWAR Healthcare Brand Logo Splash & Login/Signup Hero Banner
        NityaAyuOfficialBrandHeroCard(
          isHindi = isHindi,
          modifier = Modifier.padding(bottom = 12.dp)
        )

      // Release Signing Safety Audit Banner (Blocks silent debug-keystore usage in release builds)
      if (signingAudit.isUnsafeReleaseSignedWithDebugKey) {
        Card(
          shape = RoundedCornerShape(12.dp),
          colors = CardDefaults.cardColors(containerColor = EmergencyBg),
          modifier = Modifier.fillMaxWidth().padding(bottom = 12.dp).testTag("release_signing_blocker_banner")
        ) {
          Row(
            modifier = Modifier.padding(12.dp),
            verticalAlignment = Alignment.CenterVertically
          ) {
            Icon(Icons.Filled.SecurityUpdateWarning, contentDescription = null, tint = EmergencyRed, modifier = Modifier.size(20.dp))
            Spacer(modifier = Modifier.width(10.dp))
            Text(
              text = if (isHindi) signingAudit.statusBannerHi else signingAudit.statusBannerEn,
              fontSize = 11.sp,
              fontWeight = FontWeight.Bold,
              color = EmergencyRed,
              lineHeight = 15.sp
            )
          }
        }
      }

      // Authentication & Backend Connection Mode Banner
      val modeTitle = if (isRemoteBackendConfigured) {
        if (isHindi) "रिमोट बैकएंड सर्वर कॉन्फ़िगर किया गया" else "REMOTE BACKEND SERVER CONFIGURED"
      } else {
        if (isHindi) activeDemoProvider.badgeLabelHi else activeDemoProvider.badgeLabelEn
      }
      val noticeText = when {
        isRemoteBackendConfigured -> {
          if (isHindi) {
            "${backendClient.connectionStatusLabelHi} • वास्तविक सर्वर प्रमाणीकरण (/api/v1/auth) सक्रिय है।"
          } else {
            "${backendClient.connectionStatusLabelEn} • Real server authentication (/api/v1/auth) active."
          }
        }
        selectedTab == 1 && activeDemoProvider.isDemoModeActive -> {
          if (isHindi) activeDemoProvider.staffCredentialHintHi else activeDemoProvider.staffCredentialHintEn
        }
        else -> {
          if (isHindi) activeDemoProvider.bannerNoticeHi else activeDemoProvider.bannerNoticeEn
        }
      }

      Card(
        shape = RoundedCornerShape(12.dp),
        colors = CardDefaults.cardColors(
          containerColor = when {
            isRemoteBackendConfigured -> SuccessLight
            activeDemoProvider.isDemoModeActive -> WarningLight
            else -> EmergencyBg
          }
        ),
        modifier = Modifier
          .fillMaxWidth()
          .semantics {
            contentDescription = "$modeTitle. $noticeText"
          }
          .testTag("auth_mode_banner")
      ) {
        Row(
          modifier = Modifier.padding(12.dp),
          verticalAlignment = Alignment.CenterVertically
        ) {
          Icon(
            imageVector = if (isRemoteBackendConfigured) Icons.Filled.CloudDone else Icons.Filled.Info,
            contentDescription = null,
            tint = when {
              isRemoteBackendConfigured -> SuccessGreen
              activeDemoProvider.isDemoModeActive -> WarningAmber
              else -> EmergencyRed
            },
            modifier = Modifier.size(20.dp)
          )
          Spacer(modifier = Modifier.width(10.dp))
          Column {
            Text(
              text = modeTitle,
              fontWeight = FontWeight.Bold,
              fontSize = 12.sp,
              color = when {
                isRemoteBackendConfigured -> SuccessGreen
                activeDemoProvider.isDemoModeActive -> WarningAmber
                else -> EmergencyRed
              }
            )
            Text(
              text = noticeText,
              fontSize = 11.sp,
              color = TextDark,
              lineHeight = 15.sp
            )
          }
        }
      }
      Spacer(modifier = Modifier.height(14.dp))

      if (showLegalViewerDialog) {
        LegalDocumentViewerDialog(
          isHindi = isHindi,
          initialShowTerms = legalViewerShowTermsFirst,
          legalDocs = legalDocs,
          onDismiss = { showLegalViewerDialog = false }
        )
      } else if (pendingPostLoginSession != null || pendingPostLoginDemoMobile != null) {
        AlertDialog(
          onDismissRequest = {
            // Mandatory post-login legal gate remains active until both documents are accepted
          },
          containerColor = CardWhite,
          shape = RoundedCornerShape(16.dp),
          modifier = Modifier.testTag("post_login_legal_consent_gate_dialog"),
          title = {
            Row(verticalAlignment = Alignment.CenterVertically) {
              Icon(
                imageVector = Icons.Filled.Gavel,
                contentDescription = null,
                tint = TealPrimary,
                modifier = Modifier.size(22.dp)
              )
              Spacer(modifier = Modifier.width(8.dp))
              Text(
                text = if (isHindi) {
                  "सेवा की शर्तें एवं गोपनीयता नीति स्वीकार करें"
                } else {
                  "Terms & Privacy Policy Acceptance Required"
                },
                fontWeight = FontWeight.Bold,
                fontSize = 15.sp,
                color = TextDark
              )
            }
          },
          text = {
            Column(
              modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
            ) {
              Text(
                text = if (isHindi) {
                  "मरीज पोर्टल में प्रवेश करने से पहले कृपया आयुव्द्वार सेवा की शर्तें ($requiredTermsVersion) और डीपीडीपी गोपनीयता नीति ($requiredPrivacyVersion) पढ़ें और स्वीकार करें। यह सामान्य कानूनी सहमति किसी भी वैकल्पिक स्वास्थ्य-डेटा साझाकरण (डॉक्टर/लैब/होम-केयर) की अनुमति स्वतः नहीं देती है।"
                } else {
                  "Before entering the Patient Portal, please review and accept the AYUVDWAR Terms & Conditions ($requiredTermsVersion) and DPDP Privacy Policy ($requiredPrivacyVersion). Accepting these mandatory legal documents never auto-grants optional service or health-record sharing consents."
                },
                fontSize = 12.sp,
                color = TextDark,
                lineHeight = 16.sp
              )
              Spacer(modifier = Modifier.height(12.dp))

              // Mandatory Checkbox 1: Terms & Conditions
              Card(
                shape = RoundedCornerShape(10.dp),
                colors = CardDefaults.cardColors(containerColor = SurfaceBackground),
                modifier = Modifier.fillMaxWidth()
              ) {
                Row(
                  modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 10.dp, vertical = 6.dp),
                  verticalAlignment = Alignment.CenterVertically
                ) {
                  Checkbox(
                    checked = postLoginTermsChecked,
                    onCheckedChange = { checked ->
                      postLoginTermsChecked = checked
                      postLoginGateError = null
                    },
                    modifier = Modifier.testTag("post_login_terms_checkbox")
                  )
                  Spacer(modifier = Modifier.width(6.dp))
                  Column(modifier = Modifier.weight(1f)) {
                    Text(
                      text = if (isHindi) {
                        "मैं नियम एवं शर्तों से सहमत हूँ। ($requiredTermsVersion)"
                      } else {
                        "I agree to the Terms & Conditions ($requiredTermsVersion)"
                      },
                      fontSize = 12.sp,
                      fontWeight = FontWeight.Medium,
                      color = TextDark
                    )
                    Text(
                      text = if (isHindi) "शर्तें पढ़ें (Read Terms)" else "Read Terms & Conditions",
                      fontSize = 11.sp,
                      fontWeight = FontWeight.Bold,
                      color = TealPrimary,
                      modifier = Modifier
                        .padding(top = 2.dp)
                        .clickable {
                          legalViewerShowTermsFirst = true
                          showLegalViewerDialog = true
                        }
                        .testTag("post_login_read_terms_link")
                    )
                  }
                }
              }

              Spacer(modifier = Modifier.height(8.dp))

              // Mandatory Checkbox 2: Privacy Policy
              Card(
                shape = RoundedCornerShape(10.dp),
                colors = CardDefaults.cardColors(containerColor = SurfaceBackground),
                modifier = Modifier.fillMaxWidth()
              ) {
                Row(
                  modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 10.dp, vertical = 6.dp),
                  verticalAlignment = Alignment.CenterVertically
                ) {
                  Checkbox(
                    checked = postLoginPrivacyChecked,
                    onCheckedChange = { checked ->
                      postLoginPrivacyChecked = checked
                      postLoginGateError = null
                    },
                    modifier = Modifier.testTag("post_login_privacy_checkbox")
                  )
                  Spacer(modifier = Modifier.width(6.dp))
                  Column(modifier = Modifier.weight(1f)) {
                    Text(
                      text = if (isHindi) {
                        "मैं गोपनीयता नीति को स्वीकार करता/करती हूँ। ($requiredPrivacyVersion)"
                      } else {
                        "I acknowledge the Privacy Policy ($requiredPrivacyVersion)"
                      },
                      fontSize = 12.sp,
                      fontWeight = FontWeight.Medium,
                      color = TextDark
                    )
                    Text(
                      text = if (isHindi) "गोपनीयता नीति पढ़ें (Read Privacy Policy)" else "Read Privacy Policy",
                      fontSize = 11.sp,
                      fontWeight = FontWeight.Bold,
                      color = TealPrimary,
                      modifier = Modifier
                        .padding(top = 2.dp)
                        .clickable {
                          legalViewerShowTermsFirst = false
                          showLegalViewerDialog = true
                        }
                        .testTag("post_login_read_privacy_link")
                    )
                  }
                }
              }

              postLoginGateError?.let { gateErr ->
                Spacer(modifier = Modifier.height(10.dp))
                Text(
                  text = gateErr,
                  color = EmergencyRed,
                  fontSize = 11.sp,
                  fontWeight = FontWeight.SemiBold,
                  modifier = Modifier.testTag("post_login_legal_error_text")
                )
              }
            }
          },
          confirmButton = {
            Button(
              onClick = {
                if (!postLoginTermsChecked || !postLoginPrivacyChecked) {
                  postLoginGateError = if (isHindi) {
                    "जारी रखने के लिए कृपया नियम एवं शर्तें ($requiredTermsVersion) और गोपनीयता नीति ($requiredPrivacyVersion) दोनों स्वीकार करें।"
                  } else {
                    "Please check both Terms & Conditions ($requiredTermsVersion) and Privacy Policy ($requiredPrivacyVersion) to continue to the Patient Portal."
                  }
                  return@Button
                }
                coroutineScope.launch {
                  NityaAyuConsentGovernanceManager.recordFirstLaunchLegalAcceptance(
                    preferencesRepo = preferencesRepo,
                    termsVersion = requiredTermsVersion,
                    privacyVersion = requiredPrivacyVersion
                  )
                  consentRevisionCounter += 1
                  val verifiedSession = pendingPostLoginSession
                  val demoMobile = pendingPostLoginDemoMobile
                  pendingPostLoginSession = null
                  pendingPostLoginDemoMobile = null
                  postLoginGateError = null
                  if (verifiedSession != null) {
                    onPatientBackendSessionVerified?.invoke(verifiedSession)
                  } else if (demoMobile != null) {
                    if (onEnterDebugDemoSandbox != null) {
                      onEnterDebugDemoSandbox(demoMobile)
                    } else {
                      onPatientLoginSuccess(demoMobile)
                    }
                  }
                }
              },
              colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
              shape = RoundedCornerShape(10.dp),
              modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
                .testTag("post_login_legal_accept_continue_btn")
            ) {
              Text(
                text = if (isHindi) "स्वीकार करें और पोर्टल में प्रवेश करें" else "Accept & Continue to Portal",
                fontWeight = FontWeight.Bold
              )
            }
          }
        )
      }

      // Portal Switcher Tabs
      TabRow(
        selectedTabIndex = selectedTab,
        containerColor = CardWhite,
        contentColor = TealPrimary,
        modifier = Modifier
          .fillMaxWidth()
          .clip(RoundedCornerShape(12.dp))
      ) {
        Tab(
          selected = selectedTab == 0,
          onClick = {
            if (!isSubmitting) {
              selectedTab = 0
              errorMessage = null
              hasAttemptedSubmit = false
              isRegistering = false
              isOtpMode = false
            }
          },
          modifier = Modifier.heightIn(min = 48.dp).testTag("auth_tab_patient"),
          text = {
            Text(
              text = if (isHindi) "मरीज पोर्टल" else "Patient Portal",
              fontWeight = if (selectedTab == 0) FontWeight.Bold else FontWeight.Normal
            )
          },
          icon = { Icon(Icons.Filled.Person, contentDescription = null, modifier = Modifier.size(18.dp)) }
        )
        Tab(
          selected = selectedTab == 1,
          onClick = {
            if (!isSubmitting) {
              selectedTab = 1
              errorMessage = null
              hasAttemptedSubmit = false
              isRegistering = false
              isOtpMode = false
            }
          },
          modifier = Modifier.heightIn(min = 48.dp).testTag("auth_tab_staff"),
          text = {
            Text(
              text = if (isHindi) "स्टाफ पोर्टल" else "Clinical Staff",
              fontWeight = if (selectedTab == 1) FontWeight.Bold else FontWeight.Normal
            )
          },
          icon = { Icon(Icons.Filled.LocalHospital, contentDescription = null, modifier = Modifier.size(18.dp)) }
        )
      }

      Spacer(modifier = Modifier.height(20.dp))

      // Error message card with Polite LiveRegion so TalkBack announces validation/server errors immediately
      errorMessage?.let { error ->
        Card(
          shape = RoundedCornerShape(10.dp),
          colors = CardDefaults.cardColors(containerColor = EmergencyBg),
          modifier = Modifier
            .fillMaxWidth()
            .padding(bottom = 14.dp)
            .semantics {
              liveRegion = LiveRegionMode.Polite
              contentDescription = error
            }
            .testTag("auth_error_card")
        ) {
          Row(modifier = Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Filled.Warning, contentDescription = null, tint = EmergencyRed, modifier = Modifier.size(18.dp))
            Spacer(modifier = Modifier.width(8.dp))
            Text(text = error, color = EmergencyRed, fontSize = 12.sp, fontWeight = FontWeight.Medium)
          }
        }
      }

      // Form Container Card
      Card(
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = CardWhite),
        border = BorderStroke(1.dp, BorderMuted),
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
        modifier = Modifier.fillMaxWidth()
      ) {
        Column(modifier = Modifier.padding(20.dp)) {
          if (selectedTab == 0) {
            // Patient Portal Flow (Always uses Real Backend Authentication for primary Sign In / Register)
            Text(
              text = if (isRegistering) {
                if (isHindi) "नया मरीज पंजीकरण (सर्वर प्रमाणीकरण)" else "New Patient Registration (Server Auth)"
              } else {
                if (isHindi) "मरीज लॉगिन (सर्वर प्रमाणीकरण)" else "Patient Login (Server Auth)"
              },
              fontWeight = FontWeight.Bold,
              fontSize = 18.sp,
              color = TextDark
            )
            Text(
              text = if (isRemoteBackendConfigured) {
                if (isHindi) {
                  "आयुव्द्वार बैकएंड सर्वर (/api/v1/auth) से सीधा JWT प्रमाणीकरण"
                } else {
                  "Verified directly against AYUVDWAR backend (/api/v1/auth)"
                }
              } else {
                if (isHindi) {
                  "बैकएंड सर्वर URL कॉन्फ़िगर नहीं है • वास्तविक लॉगिन के लिए सर्वर कनेक्शन आवश्यक है"
                } else {
                  "Backend server URL not configured • Real Sign-In requires server connectivity"
                }
              },
              fontSize = 12.sp,
              color = TextMuted
            )
            Spacer(modifier = Modifier.height(16.dp))

            if (isRegistering) {
              OutlinedTextField(
                value = fullName,
                onValueChange = {
                  fullName = it
                  errorMessage = null
                },
                enabled = !isSubmitting,
                label = { Text(if (isHindi) "पूरा नाम" else "Full Name") },
                leadingIcon = { Icon(Icons.Filled.Badge, contentDescription = null, tint = TealPrimary) },
                isError = isNameInvalidAfterAttempt,
                supportingText = {
                  Text(
                    text = if (isNameInvalidAfterAttempt) {
                      if (isHindi) "पूरा नाम 2 से 120 अक्षरों के बीच होना चाहिए।" else "Full name must be 2–120 characters."
                    } else {
                      if (isHindi) "मरीज का पूरा नाम (2–120 अक्षर)" else "Patient's full name (2–120 characters)"
                    },
                    fontSize = 11.sp
                  )
                },
                keyboardOptions = KeyboardOptions(
                  capitalization = KeyboardCapitalization.Words,
                  keyboardType = KeyboardType.Text,
                  imeAction = ImeAction.Next
                ),
                singleLine = true,
                modifier = Modifier.fillMaxWidth().testTag("auth_name_input")
              )
              Spacer(modifier = Modifier.height(8.dp))
            }

            OutlinedTextField(
              value = mobileNumber,
              onValueChange = { raw ->
                mobileNumber = AuthInputValidator.normalizeMobileInput(raw)
                errorMessage = null
              },
              enabled = !isSubmitting,
              label = { Text(if (isHindi) "भारतीय मोबाइल नंबर (10 अंक)" else "Indian Mobile Number (10 digits)") },
              placeholder = { Text("9876543210") },
              leadingIcon = { Icon(Icons.Filled.Phone, contentDescription = null, tint = TealPrimary) },
              isError = isMobileInvalidAfterAttempt,
              supportingText = {
                Row(
                  modifier = Modifier.fillMaxWidth(),
                  horizontalArrangement = Arrangement.SpaceBetween
                ) {
                  Text(
                    text = if (isMobileInvalidAfterAttempt) {
                      if (isHindi) {
                        "6, 7, 8 या 9 से शुरू होने वाला 10 अंकों का मोबाइल नंबर आवश्यक है"
                      } else {
                        "Valid 10-digit Indian mobile (starting 6–9) required"
                      }
                    } else {
                      if (isHindi) "केवल 10 अंक दर्ज करें (+91 स्वतः हटेगा)" else "Enter 10 digits (+91 auto-trimmed)"
                    },
                    fontSize = 11.sp
                  )
                  Text(
                    text = "${mobileNumber.length}/10",
                    fontSize = 11.sp,
                    fontWeight = if (AuthInputValidator.isValidIndianMobile(mobileNumber)) FontWeight.Bold else FontWeight.Normal,
                    color = if (AuthInputValidator.isValidIndianMobile(mobileNumber)) SuccessGreen else TextMuted
                  )
                }
              },
              keyboardOptions = KeyboardOptions(
                keyboardType = KeyboardType.Number,
                imeAction = if (isOtpMode) ImeAction.Done else ImeAction.Next
              ),
              keyboardActions = KeyboardActions(
                onDone = { focusManager.clearFocus() }
              ),
              singleLine = true,
              modifier = Modifier.fillMaxWidth().testTag("auth_mobile_input")
            )
            Spacer(modifier = Modifier.height(8.dp))

            if (!isOtpMode) {
              OutlinedTextField(
                value = password,
                onValueChange = {
                  password = it
                  errorMessage = null
                },
                enabled = !isSubmitting,
                label = { Text(if (isHindi) "पासवर्ड" else "Password") },
                leadingIcon = { Icon(Icons.Filled.Lock, contentDescription = null, tint = TealPrimary) },
                trailingIcon = {
                  IconButton(
                    onClick = { isPasswordVisible = !isPasswordVisible },
                    enabled = !isSubmitting,
                    modifier = Modifier.testTag("auth_password_visibility_toggle")
                  ) {
                    Icon(
                      imageVector = if (isPasswordVisible) Icons.Filled.VisibilityOff else Icons.Filled.Visibility,
                      contentDescription = if (isPasswordVisible) {
                        if (isHindi) "पासवर्ड छिपाएं" else "Hide password"
                      } else {
                        if (isHindi) "पासवर्ड दिखाएं" else "Show password"
                      },
                      tint = TextMuted
                    )
                  }
                },
                isError = isPasswordInvalidAfterAttempt,
                supportingText = {
                  Text(
                    text = when {
                      isPasswordInvalidAfterAttempt && isRegistering -> {
                        if (isHindi) {
                          "पासवर्ड 8–128 अक्षरों का हो तथा कम से कम 1 अक्षर और 1 अंक शामिल हो।"
                        } else {
                          "Password must be 8–128 chars with at least 1 letter & 1 number."
                        }
                      }
                      isPasswordInvalidAfterAttempt -> {
                        if (isHindi) "कृपया अपना पासवर्ड दर्ज करें।" else "Please enter your password."
                      }
                      isRegistering -> {
                        if (isHindi) {
                          "कम से कम 8 अक्षर (1 अक्षर और 1 अंक अनिवार्य)"
                        } else {
                          "Minimum 8 characters (at least 1 letter and 1 digit)"
                        }
                      }
                      else -> {
                        if (isHindi) "अपना आयुव्द्वार सर्वर पासवर्ड दर्ज करें" else "Enter your AYUVDWAR server account password"
                      }
                    },
                    fontSize = 11.sp
                  )
                },
                visualTransformation = if (isPasswordVisible) VisualTransformation.None else PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(
                  keyboardType = KeyboardType.Password,
                  imeAction = ImeAction.Done
                ),
                keyboardActions = KeyboardActions(
                  onDone = { focusManager.clearFocus() }
                ),
                singleLine = true,
                modifier = Modifier.fillMaxWidth().testTag("auth_password_input")
              )
            } else {
              Card(
                shape = RoundedCornerShape(10.dp),
                colors = CardDefaults.cardColors(containerColor = WarningLight),
                modifier = Modifier.fillMaxWidth().testTag("auth_otp_prerequisite_card")
              ) {
                Column(modifier = Modifier.padding(12.dp)) {
                  Text(
                    text = if (isHindi) "SMS OTP गेटवे जुड़ा नहीं है" else "SMS OTP Provider Not Connected",
                    fontWeight = FontWeight.Bold,
                    fontSize = 12.sp,
                    color = WarningAmber
                  )
                  Spacer(modifier = Modifier.height(4.dp))
                  Text(
                    text = if (isHindi)
                      "बिना वास्तविक SMS गेटवे और प्रमाणीकरण सर्वर के नकली OTP सत्यापन अक्षम है। कृपया पासवर्ड मोड या अतिथि पूर्वावलोकन का उपयोग करें।"
                    else
                      "Fake OTP verification is disabled. Real server authentication and an approved SMS OTP provider are prerequisites for OTP login.",
                    fontSize = 11.sp,
                    color = TextDark,
                    lineHeight = 15.sp
                  )
                }
              }
            }

            if (isRegistering) {
              Spacer(modifier = Modifier.height(10.dp))
              Card(
                shape = RoundedCornerShape(10.dp),
                colors = CardDefaults.cardColors(containerColor = SurfaceBackground),
                modifier = Modifier.fillMaxWidth().testTag("auth_register_legal_consent_box")
              ) {
                Column(
                  modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 10.dp, vertical = 8.dp),
                  verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                  // Mandatory Registration Checkbox 1: Terms & Conditions
                  Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically
                  ) {
                    Checkbox(
                      checked = registrationTermsChecked,
                      onCheckedChange = { checked ->
                        registrationTermsChecked = checked
                        errorMessage = null
                      },
                      modifier = Modifier.testTag("auth_register_terms_checkbox")
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Column(modifier = Modifier.weight(1f)) {
                      Text(
                        text = if (isHindi) {
                          "मैं नियम एवं शर्तों से सहमत हूँ। ($requiredTermsVersion)"
                        } else {
                          "I agree to the Terms & Conditions ($requiredTermsVersion)"
                        },
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Medium,
                        color = TextDark,
                        lineHeight = 15.sp
                      )
                      Text(
                        text = if (isHindi) "शर्तें पढ़ें" else "Read Terms",
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        color = TealPrimary,
                        modifier = Modifier
                          .clickable {
                            legalViewerShowTermsFirst = true
                            showLegalViewerDialog = true
                          }
                          .testTag("auth_register_read_terms_link")
                      )
                    }
                  }

                  // Mandatory Registration Checkbox 2: Privacy Policy
                  Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically
                  ) {
                    Checkbox(
                      checked = registrationPrivacyChecked,
                      onCheckedChange = { checked ->
                        registrationPrivacyChecked = checked
                        errorMessage = null
                      },
                      modifier = Modifier.testTag("auth_register_privacy_checkbox")
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Column(modifier = Modifier.weight(1f)) {
                      Text(
                        text = if (isHindi) {
                          "मैं गोपनीयता नीति को स्वीकार करता/करती हूँ। ($requiredPrivacyVersion)"
                        } else {
                          "I acknowledge the Privacy Policy ($requiredPrivacyVersion)"
                        },
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Medium,
                        color = TextDark,
                        lineHeight = 15.sp
                      )
                      Text(
                        text = if (isHindi) "गोपनीयता नीति पढ़ें" else "Read Privacy Policy",
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        color = TealPrimary,
                        modifier = Modifier
                          .clickable {
                            legalViewerShowTermsFirst = false
                            showLegalViewerDialog = true
                          }
                          .testTag("auth_register_read_privacy_link")
                      )
                    }
                  }
                }
              }
            }

            Spacer(modifier = Modifier.height(16.dp))

            // Primary Patient Action Button (Strictly Real Backend Login or Registration — Never Demo Fallback)
            Button(
              onClick = {
                if (isSubmitting) return@Button
                focusManager.clearFocus()
                hasAttemptedSubmit = true

                if (isOtpMode) {
                  val otpRes = DemoCredentialsProvider.dispatchPatientOtp(mobileNumber)
                  if (otpRes is DemoAuthResult.Failure) {
                    errorMessage = if (isHindi) otpRes.messageHi else otpRes.messageEn
                  }
                  return@Button
                }

                // Mandatory two-checkbox legal acceptance gate before account creation
                if (isRegistering && (!registrationTermsChecked || !registrationPrivacyChecked)) {
                  errorMessage = if (isHindi) {
                    "पंजीकरण से पहले नियम एवं शर्तें ($requiredTermsVersion) और गोपनीयता नीति ($requiredPrivacyVersion) दोनों चेकबॉक्स स्वीकार करना अनिवार्य है।"
                  } else {
                    "Please check both the Terms & Conditions ($requiredTermsVersion) and Privacy Policy ($requiredPrivacyVersion) checkboxes before creating a patient account."
                  }
                  return@Button
                }

                coroutineScope.launch {
                  isSubmitting = true
                  errorMessage = null
                  if (isRegistering && registrationTermsChecked && registrationPrivacyChecked) {
                    NityaAyuConsentGovernanceManager.recordFirstLaunchLegalAcceptance(
                      preferencesRepo = preferencesRepo,
                      termsVersion = requiredTermsVersion,
                      privacyVersion = requiredPrivacyVersion
                    )
                    consentRevisionCounter += 1
                  }
                  val outcome = if (isRegistering) {
                    patientFlowController.submitRealPatientRegistration(
                      fullName = fullName,
                      rawMobile = mobileNumber,
                      password = password
                    )
                  } else {
                    patientFlowController.submitRealPatientLogin(
                      rawMobile = mobileNumber,
                      password = password
                    )
                  }
                  isSubmitting = false

                  when (outcome) {
                    is PatientAuthSubmissionOutcome.RealBackendAuthenticated -> {
                      errorMessage = null
                      hasAttemptedSubmit = false
                      hasCompletedVerifiedAuthInSession = true
                      val hasCurrentLegalAcceptance = NityaAyuConsentGovernanceManager.isFirstLaunchLegalAccepted(
                        preferencesRepo = preferencesRepo,
                        requiredTermsVersion = requiredTermsVersion,
                        requiredPrivacyVersion = requiredPrivacyVersion
                      )
                      if (isRegistering || hasCurrentLegalAcceptance) {
                        onPatientBackendSessionVerified?.invoke(outcome.session)
                      } else {
                        postLoginTermsChecked = false
                        postLoginPrivacyChecked = false
                        postLoginGateError = null
                        pendingPostLoginSession = outcome.session
                      }
                    }
                    is PatientAuthSubmissionOutcome.Failed -> {
                      errorMessage = outcome.localizedMessage(isHindi)
                    }
                    is PatientAuthSubmissionOutcome.OfflineDemoSandboxEntered -> {
                      // Unreachable from primary button
                    }
                    is PatientAuthSubmissionOutcome.IgnoredDuplicateTap -> {
                      // Duplicate tap safely ignored while request in flight
                    }
                  }
                }
              },
              enabled = !isSubmitting,
              colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
              shape = RoundedCornerShape(10.dp),
              modifier = Modifier.fillMaxWidth().height(48.dp).testTag("auth_submit_button")
            ) {
              if (isSubmitting) {
                Row(
                  verticalAlignment = Alignment.CenterVertically,
                  horizontalArrangement = Arrangement.Center
                ) {
                  CircularProgressIndicator(
                    modifier = Modifier.size(18.dp).testTag("auth_loading_indicator"),
                    strokeWidth = 2.dp,
                    color = CardWhite
                  )
                  Spacer(modifier = Modifier.width(8.dp))
                  Text(
                    text = if (isHindi) "सर्वर से सत्यापन हो रहा है..." else "Verifying with server...",
                    fontWeight = FontWeight.Bold,
                    fontSize = 13.sp
                  )
                }
              } else {
                Text(
                  text = if (isRegistering) {
                    if (isHindi) "नया मरीज खाता बनाएं (Create Patient Account)" else "Create Patient Account"
                  } else if (isOtpMode) {
                    if (isHindi) "OTP स्थिति जांचें" else "Request SMS OTP"
                  } else {
                    if (isHindi) "लॉगिन करें (Sign In)" else "Sign In"
                  },
                  fontWeight = FontWeight.Bold
                )
              }
            }

            Spacer(modifier = Modifier.height(12.dp))

            // Mode switchers (mutually exclusive between OTP mode and Password Registration mode)
            FlowRow(
              modifier = Modifier.fillMaxWidth(),
              horizontalArrangement = Arrangement.SpaceBetween,
              verticalArrangement = Arrangement.Center
            ) {
              TextButton(
                onClick = {
                  if (!isSubmitting) {
                    isOtpMode = !isOtpMode
                    if (isOtpMode) {
                      isRegistering = false
                    }
                    hasAttemptedSubmit = false
                    errorMessage = null
                  }
                },
                enabled = !isSubmitting,
                modifier = Modifier.heightIn(min = 48.dp).testTag("auth_otp_mode_toggle")
              ) {
                Text(
                  text = if (isOtpMode) {
                    if (isHindi) "पासवर्ड से लॉगिन करें" else "Use Password"
                  } else {
                    if (isHindi) "OTP से लॉगिन करें" else "Login via OTP"
                  },
                  fontSize = 12.sp,
                  color = TealPrimary
                )
              }

              TextButton(
                onClick = {
                  if (!isSubmitting) {
                    isRegistering = !isRegistering
                    if (isRegistering) {
                      isOtpMode = false
                      registrationTermsChecked = false
                      registrationPrivacyChecked = false
                    }
                    hasAttemptedSubmit = false
                    errorMessage = null
                  }
                },
                enabled = !isSubmitting,
                modifier = Modifier.heightIn(min = 48.dp).testTag("auth_register_mode_toggle")
              ) {
                Text(
                  text = if (isRegistering) {
                    if (isHindi) "पहले से खाता है? लॉगिन करें" else "Have account? Sign in"
                  } else {
                    if (isHindi) "नया खाता बनाएं" else "Create Account"
                  },
                  fontSize = 12.sp,
                  color = TealPrimary
                )
              }
            }

            if (!isRegistering && !isOtpMode) {
              Text(
                text = if (isHindi) {
                  "पासवर्ड भूल गए? ऊपर 'OTP से लॉगिन करें' चुनें या सत्यापित पासवर्ड रीसेट के लिए AYUVDWAR सहायता से संपर्क करें।"
                } else {
                  "Forgot password? Use 'Login via OTP' above or contact AYUVDWAR support for an audited password reset."
                },
                fontSize = 11.sp,
                color = TextMuted,
                lineHeight = 15.sp,
                modifier = Modifier.fillMaxWidth().padding(top = 4.dp)
              )
            }

            // Explicit Separate Debug-Only Offline Demo Sandbox Option
            if (patientFlowController.isDebugSandboxEnabled) {
              HorizontalDivider(
                modifier = Modifier.padding(vertical = 12.dp),
                color = SurfaceBackground
              )
              Card(
                shape = RoundedCornerShape(10.dp),
                colors = CardDefaults.cardColors(containerColor = WarningLight),
                modifier = Modifier.fillMaxWidth().testTag("auth_debug_demo_sandbox_card")
              ) {
                Column(modifier = Modifier.padding(12.dp)) {
                  Text(
                    text = if (isHindi) {
                      "डेवलपर ऑफ़लाइन सैंडबॉक्स (केवल Debug बिल्ड)"
                    } else {
                      "Developer Offline Sandbox (Debug Build Only)"
                    },
                    fontWeight = FontWeight.Bold,
                    fontSize = 12.sp,
                    color = WarningAmber
                  )
                  Spacer(modifier = Modifier.height(4.dp))
                  Text(
                    text = if (isHindi) {
                      "यह विकल्प वास्तविक सर्वर लॉगिन नहीं है। यह केवल स्थानीय नमूना डेटा (Sample Data) दिखाता है।"
                    } else {
                      "This option is NOT a real server login. It opens an isolated local sample-data sandbox."
                    },
                    fontSize = 11.sp,
                    color = TextDark,
                    lineHeight = 15.sp
                  )
                  Spacer(modifier = Modifier.height(10.dp))
                  OutlinedButton(
                    onClick = {
                      if (isSubmitting) return@OutlinedButton
                      focusManager.clearFocus()
                      when (val sandboxOutcome = patientFlowController.enterOfflineDemoSandbox(mobileNumber, password)) {
                        is PatientAuthSubmissionOutcome.OfflineDemoSandboxEntered -> {
                          errorMessage = null
                          hasAttemptedSubmit = false
                          val hasCurrentLegalAcceptance = NityaAyuConsentGovernanceManager.isFirstLaunchLegalAccepted(
                            preferencesRepo = preferencesRepo,
                            requiredTermsVersion = requiredTermsVersion,
                            requiredPrivacyVersion = requiredPrivacyVersion
                          )
                          if (hasCurrentLegalAcceptance) {
                            if (onEnterDebugDemoSandbox != null) {
                              onEnterDebugDemoSandbox(sandboxOutcome.demoMobile)
                            } else {
                              onPatientLoginSuccess(sandboxOutcome.demoMobile)
                            }
                          } else {
                            postLoginTermsChecked = false
                            postLoginPrivacyChecked = false
                            postLoginGateError = null
                            pendingPostLoginDemoMobile = sandboxOutcome.demoMobile
                          }
                        }
                        is PatientAuthSubmissionOutcome.Failed -> {
                          errorMessage = sandboxOutcome.localizedMessage(isHindi)
                        }
                        else -> Unit
                      }
                    },
                    enabled = !isSubmitting,
                    border = BorderStroke(1.dp, WarningAmber),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = TextDark),
                    shape = RoundedCornerShape(8.dp),
                    modifier = Modifier
                      .fillMaxWidth()
                      .heightIn(min = 48.dp)
                      .testTag("auth_debug_demo_sandbox_button")
                  ) {
                    Icon(
                      imageVector = Icons.Filled.Science,
                      contentDescription = null,
                      tint = WarningAmber,
                      modifier = Modifier.size(18.dp)
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(
                      text = if (isHindi) {
                        "Enter Offline Demo Sandbox (Sample Data)"
                      } else {
                        "Enter Offline Demo Sandbox (Sample Data)"
                      },
                      fontSize = 12.sp,
                      fontWeight = FontWeight.SemiBold
                    )
                  }
                }
              }
            }
          } else {
            // Partner & Clinical Staff Portal Flow (All 11 Partner Categories + Admin RBAC Roles)
            Text(
              text = when {
                isRemoteBackendConfigured ->
                  if (isHindi) "पार्टनर व स्टाफ पोर्टल (सर्वर प्रमाणीकरण)" else "Partner & Staff Portal (Server Auth)"
                patientFlowController.isDebugSandboxEnabled ->
                  if (isHindi) "स्टाफ पोर्टल (लोकल डेमो)" else "Staff Portal (Local Demo)"
                else ->
                  if (isHindi) "स्टाफ पोर्टल (सर्वर कनेक्शन आवश्यक)" else "Staff Portal (Server Connection Required)"
              },
              fontWeight = FontWeight.Bold,
              fontSize = 18.sp,
              color = TextDark,
              modifier = Modifier.testTag("auth_staff_portal_heading")
            )
            Text(
              text = when {
                isRemoteBackendConfigured ->
                  if (isHindi)
                    "डॉक्टर, लैब, नर्स, GDA, फिजियो, फ्लेबोटोमिस्ट, फार्मेसी, डिलीवरी, अस्पताल व एडमिन — आपका रोल सर्वर से स्वतः सत्यापित होता है"
                  else
                    "Doctor, Lab, Nurse, GDA, Physio, Phlebotomist, Pharmacy, Delivery, Hospital & Admin — role verified automatically via server RBAC"
                patientFlowController.isDebugSandboxEnabled ->
                  if (isHindi)
                    "लोकल डेमो सैंडबॉक्स • वास्तविक अस्पताल RBAC सर्वर आवश्यक है"
                  else
                    "Local demo sandbox only • Hospital RBAC server & OTP provider required for production"
                else ->
                  if (isHindi)
                    "सर्वर कनेक्शन आवश्यक • रिलीज़ बिल्ड में स्टाफ लॉगिन के लिए क्लिनिकल RBAC सर्वर आवश्यक है"
                  else
                    "Server Connection Required • Clinical staff RBAC server is required in release builds"
              },
              fontSize = 12.sp,
              color = TextMuted
            )
            Spacer(modifier = Modifier.height(16.dp))

            if (!isRemoteBackendConfigured) {
              Text(
                text = if (isHindi) "क्लिनिकल पद चुनें (Demo Role):" else "Select Demo Clinical Role:",
                fontSize = 12.sp,
                fontWeight = FontWeight.SemiBold,
                color = TextDark
              )
              Spacer(modifier = Modifier.height(6.dp))

              staffRoles.forEach { role ->
                Row(
                  modifier = Modifier
                    .fillMaxWidth()
                    .padding(vertical = 2.dp),
                  verticalAlignment = Alignment.CenterVertically
                ) {
                  RadioButton(
                    selected = selectedStaffRole == role,
                    onClick = { selectedStaffRole = role },
                    enabled = !isSubmitting
                  )
                  Text(text = role, fontSize = 13.sp, color = TextDark)
                }
              }

              Spacer(modifier = Modifier.height(12.dp))
            }

            OutlinedTextField(
              value = mobileNumber,
              onValueChange = { raw ->
                mobileNumber = AuthInputValidator.normalizeMobileInput(raw)
                errorMessage = null
              },
              enabled = !isSubmitting,
              label = { Text(if (isHindi) "स्टाफ मोबाइल नंबर (10 अंक)" else "Staff Mobile ID (10 digits)") },
              placeholder = { Text("9811122233") },
              leadingIcon = { Icon(Icons.Filled.Badge, contentDescription = null, tint = StaffNavy) },
              isError = isMobileInvalidAfterAttempt,
              supportingText = {
                Row(
                  modifier = Modifier.fillMaxWidth(),
                  horizontalArrangement = Arrangement.SpaceBetween
                ) {
                  Text(
                    text = if (isMobileInvalidAfterAttempt) {
                      if (isHindi) "10 अंकों का स्टाफ मोबाइल नंबर आवश्यक है" else "10-digit staff mobile ID required"
                    } else {
                      if (isHindi) "10 अंकों का स्टाफ मोबाइल दर्ज करें" else "Enter 10-digit staff mobile number"
                    },
                    fontSize = 11.sp
                  )
                  Text(
                    text = "${mobileNumber.length}/10",
                    fontSize = 11.sp,
                    fontWeight = if (mobileNumber.length == 10) FontWeight.Bold else FontWeight.Normal,
                    color = if (mobileNumber.length == 10) SuccessGreen else TextMuted
                  )
                }
              },
              keyboardOptions = KeyboardOptions(
                keyboardType = KeyboardType.Number,
                imeAction = ImeAction.Next
              ),
              singleLine = true,
              modifier = Modifier.fillMaxWidth().testTag("auth_staff_mobile")
            )
            Spacer(modifier = Modifier.height(8.dp))

            OutlinedTextField(
              value = password,
              onValueChange = {
                password = it
                errorMessage = null
              },
              enabled = !isSubmitting,
              label = { Text(if (isHindi) "क्लिनिकल पासवर्ड" else "Clinical Password") },
              leadingIcon = { Icon(Icons.Filled.Lock, contentDescription = null, tint = StaffNavy) },
              trailingIcon = {
                IconButton(
                  onClick = { isPasswordVisible = !isPasswordVisible },
                  enabled = !isSubmitting,
                  modifier = Modifier.testTag("auth_staff_password_visibility_toggle")
                ) {
                  Icon(
                    imageVector = if (isPasswordVisible) Icons.Filled.VisibilityOff else Icons.Filled.Visibility,
                    contentDescription = if (isPasswordVisible) {
                      if (isHindi) "पासवर्ड छिपाएं" else "Hide password"
                    } else {
                      if (isHindi) "पासवर्ड दिखाएं" else "Show password"
                    },
                    tint = TextMuted
                  )
                }
              },
              isError = isPasswordInvalidAfterAttempt,
              supportingText = {
                Text(
                  text = if (isPasswordInvalidAfterAttempt) {
                    if (isHindi) "कृपया अपना क्लिनिकल पासवर्ड दर्ज करें।" else "Please enter your clinical password."
                  } else if (isRemoteBackendConfigured) {
                    if (isHindi) "सर्वर द्वारा अधिकृत स्टाफ पासवर्ड" else "Server-authorized clinical staff password"
                  } else if (patientFlowController.isDebugSandboxEnabled) {
                    if (isHindi) "केवल अधिकृत डिबग स्टाफ क्रेडेंशियल" else "Authorized debug staff credentials only"
                  } else {
                    if (isHindi) "सर्वर कनेक्शन आवश्यक" else "Server Connection Required"
                  },
                  fontSize = 11.sp
                )
              },
              visualTransformation = if (isPasswordVisible) VisualTransformation.None else PasswordVisualTransformation(),
              keyboardOptions = KeyboardOptions(
                keyboardType = KeyboardType.Password,
                imeAction = ImeAction.Done
              ),
              keyboardActions = KeyboardActions(
                onDone = { focusManager.clearFocus() }
              ),
              singleLine = true,
              modifier = Modifier.fillMaxWidth().testTag("auth_staff_password")
            )

            Spacer(modifier = Modifier.height(16.dp))

            Button(
              onClick = {
                if (isSubmitting) return@Button
                focusManager.clearFocus()
                hasAttemptedSubmit = true
                if (isRemoteBackendConfigured) {
                  val cleanMobile = AuthInputValidator.normalizeMobileInput(mobileNumber)
                  if (!AuthInputValidator.isValidTenDigitMobile(cleanMobile)) {
                    errorMessage = if (isHindi) {
                      "कृपया मान्य 10 अंकों का मोबाइल नंबर दर्ज करें।"
                    } else {
                      "Please enter a valid 10-digit mobile number."
                    }
                    return@Button
                  }
                  if (password.isBlank()) {
                    errorMessage = if (isHindi) {
                      "कृपया अपना क्लिनिकल पासवर्ड दर्ज करें।"
                    } else {
                      "Please enter your clinical password."
                    }
                    return@Button
                  }
                  coroutineScope.launch {
                    isSubmitting = true
                    errorMessage = null
                    val apiRes = resolvedAuthRepository.loginStaff(cleanMobile, password)
                    isSubmitting = false
                    when (apiRes) {
                      is BackendApiResult.Success -> {
                        errorMessage = null
                        hasAttemptedSubmit = false
                        onStaffLoginSuccess(apiRes.data.user.mobile, apiRes.data.user.role)
                      }
                      is BackendApiResult.Unauthorized -> {
                        errorMessage = if (isHindi) apiRes.messageHi else apiRes.messageEn
                      }
                      is BackendApiResult.ValidationError -> {
                        errorMessage = if (isHindi) apiRes.messageHi else apiRes.messageEn
                      }
                      is BackendApiResult.ApiError -> {
                        errorMessage = if (isHindi) apiRes.messageHi else apiRes.messageEn
                      }
                      is BackendApiResult.NetworkError -> {
                        errorMessage = if (isHindi) apiRes.messageHi else apiRes.messageEn
                      }
                      is BackendApiResult.OfflineMode -> {
                        errorMessage = if (isHindi) apiRes.messageHi else apiRes.messageEn
                      }
                    }
                  }
                } else {
                  val res = activeDemoProvider.authenticateStaff(mobileNumber, password, selectedStaffRole)
                  when (res) {
                    is DemoAuthResult.Success -> {
                      errorMessage = null
                      hasAttemptedSubmit = false
                      onStaffLoginSuccess(res.identifier, selectedStaffRole)
                    }
                    is DemoAuthResult.Failure -> {
                      errorMessage = if (isHindi) res.messageHi else res.messageEn
                    }
                  }
                }
              },
              enabled = !isSubmitting,
              colors = ButtonDefaults.buttonColors(containerColor = StaffNavy),
              shape = RoundedCornerShape(10.dp),
              modifier = Modifier.fillMaxWidth().height(48.dp).testTag("auth_staff_submit")
            ) {
              Text(
                text = when {
                  isRemoteBackendConfigured ->
                    if (isHindi) "पार्टनर / स्टाफ कंसोल में प्रवेश करें" else "Sign In to Partner / Staff Console"
                  patientFlowController.isDebugSandboxEnabled ->
                    if (isHindi) "डेमो स्टाफ कंसोल में प्रवेश करें" else "Enter Demo Staff Console"
                  else ->
                    if (isHindi) "सर्वर कनेक्शन आवश्यक" else "Server Connection Required"
                },
                fontWeight = FontWeight.Bold
              )
            }
            Text(
              text = if (isHindi) {
                "पासवर्ड भूल गए? सत्यापित पासवर्ड रीसेट के लिए AYUVDWAR एडमिन सहायता से संपर्क करें।"
              } else {
                "Forgot password? Contact AYUVDWAR Super Admin support for an audited password reset."
              },
              fontSize = 11.sp,
              color = TextMuted,
              lineHeight = 15.sp,
              modifier = Modifier.fillMaxWidth().padding(top = 8.dp)
            )
          }
        }
      }

      if (patientFlowController.isDebugSandboxEnabled) {
        Spacer(modifier = Modifier.height(24.dp))

        // Guest Explore Button (Read-Only Preview — Debug/Test Demo Only)
        OutlinedButton(
          onClick = {
            if (isSubmitting) return@OutlinedButton
            focusManager.clearFocus()
            if (patientFlowController.enterGuestPreview()) {
              onExploreGuest()
            }
          },
          enabled = !isSubmitting,
          shape = RoundedCornerShape(10.dp),
          colors = ButtonDefaults.outlinedButtonColors(contentColor = TealDark),
          modifier = Modifier.fillMaxWidth().height(48.dp).testTag("auth_guest_button")
        ) {
          Icon(Icons.Filled.PersonSearch, contentDescription = null, modifier = Modifier.size(18.dp))
          Spacer(modifier = Modifier.width(8.dp))
          Text(
            text = if (isHindi) "अतिथि के रूप में देखें (Explore as Guest)" else "Explore as Guest (Preview)",
            fontWeight = FontWeight.SemiBold
          )
        }
      }

      Spacer(modifier = Modifier.height(12.dp))

      // Non-blocking Legal Document Links (Terms & Conditions + DPDP Privacy Policy)
      FlowRow(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.Center,
        verticalArrangement = Arrangement.Center
      ) {
        TextButton(
          onClick = {
            legalViewerShowTermsFirst = true
            showLegalViewerDialog = true
          },
          modifier = Modifier.testTag("auth_read_terms_link")
        ) {
          Text(
            text = if (isHindi) "नियम एवं शर्तें ($requiredTermsVersion)" else "Terms & Conditions ($requiredTermsVersion)",
            fontSize = 11.sp,
            fontWeight = FontWeight.SemiBold,
            color = TealPrimary
          )
        }
        Text(
          text = "•",
          fontSize = 11.sp,
          color = TextMuted,
          modifier = Modifier.padding(horizontal = 4.dp)
        )
        TextButton(
          onClick = {
            legalViewerShowTermsFirst = false
            showLegalViewerDialog = true
          },
          modifier = Modifier.testTag("auth_read_privacy_link")
        ) {
          Text(
            text = if (isHindi) "गोपनीयता नीति ($requiredPrivacyVersion)" else "Privacy Policy ($requiredPrivacyVersion)",
            fontSize = 11.sp,
            fontWeight = FontWeight.SemiBold,
            color = TealPrimary
          )
        }
      }

      Spacer(modifier = Modifier.height(8.dp))
      TextButton(
        onClick = {
          if (serverUrlInput.isBlank()) {
            serverUrlInput = NityaAyuBackendClient.DEFAULT_PRODUCTION_API_BASE_URL
          }
          serverConfigFeedback = null
          showServerConfigDialog = true
        },
        modifier = Modifier.heightIn(min = 48.dp).testTag("auth_server_connection_config_btn")
      ) {
        Icon(
          imageVector = Icons.Filled.CloudSync,
          contentDescription = null,
          tint = TealPrimary,
          modifier = Modifier.size(16.dp)
        )
        Spacer(modifier = Modifier.width(6.dp))
        Text(
          text = if (activeBackendClient.connectionMode == BackendConnectionMode.REMOTE_CONFIGURED) {
            if (isHindi)
              "सर्वर कनेक्शन सक्रिय (ऐप + वेबसाइट सिंक) • बदलें"
            else
              "Server Connected (App + Website Sync) • Configure"
          } else {
            if (isHindi)
              "ऐप और वेबसाइट को एक साथ चलाने के लिए सर्वर URL जोड़ें"
            else
              "Connect Backend Server URL (Sync App + Website)"
          },
          fontSize = 11.sp,
          fontWeight = FontWeight.SemiBold,
          color = TealPrimary
        )
      }

      if (showServerConfigDialog) {
        var isTestingServerHealth by remember { mutableStateOf(false) }
        AlertDialog(
          onDismissRequest = { showServerConfigDialog = false },
          title = {
            Text(
              text = if (isHindi)
                "आयुव्द्वार सर्वर कनेक्शन (ऐप + वेबसाइट सिंक)"
              else
                "AYUVDWAR Backend Server URL (App + Website Sync)",
              fontWeight = FontWeight.Bold,
              fontSize = 15.sp
            )
          },
          text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
              Text(
                text = if (isHindi) {
                  if (BuildConfig.DEBUG)
                    "ऐप और वेबसाइट दोनों को एक ही खाते और डेटाबेस से चलाने के लिए अपने बैकएंड सर्वर का HTTPS URL (या लोकल टेस्टिंग के लिए http://127.0.0.1:4000) दर्ज करें:"
                  else
                    "ऐप और वेबसाइट दोनों को एक ही खाते और डेटाबेस से चलाने के लिए सुरक्षित HTTPS बैकएंड सर्वर URL दर्ज करें (डिफ़ॉल्ट: https://api.nityaayu.co.in):"
                } else {
                  if (BuildConfig.DEBUG)
                    "To run both the Android App and Website on the same account and database, enter your Backend Server HTTPS URL (or http://127.0.0.1:4000 for local testing):"
                  else
                    "Enter your verified production HTTPS Backend Server URL to sync with the AYUVDWAR website (default: https://api.nityaayu.co.in):"
                },
                fontSize = 12.sp,
                color = TextDark
              )
              OutlinedTextField(
                value = serverUrlInput,
                onValueChange = {
                  serverUrlInput = it
                  serverConfigFeedback = null
                },
                label = {
                  Text(
                    if (isHindi) "बैकएंड सर्वर URL (HTTPS)" else "Backend Server URL (HTTPS)",
                    fontSize = 12.sp
                  )
                },
                placeholder = { Text(NityaAyuBackendClient.DEFAULT_PRODUCTION_API_BASE_URL, fontSize = 12.sp) },
                singleLine = true,
                modifier = Modifier
                  .fillMaxWidth()
                  .testTag("auth_server_url_input")
              )
              OutlinedButton(
                onClick = {
                  val candidate = serverUrlInput.trim().trimEnd('/')
                  if (!NityaAyuBackendClient.isVerifiedBackendBaseUrl(candidate)) {
                    serverConfigFeedback = false to (
                      if (isHindi)
                        "कृपया वैध HTTPS सर्वर URL दर्ज करें (उदा. https://api.nityaayu.co.in)।"
                      else
                        "Please enter a valid HTTPS server URL (e.g. https://api.nityaayu.co.in)."
                      )
                    return@OutlinedButton
                  }
                  isTestingServerHealth = true
                  serverConfigFeedback = null
                  coroutineScope.launch {
                    val probeClient = NityaAyuBackendClient(configuredBaseUrl = candidate)
                    val healthRes = probeClient.checkBackendHealth()
                    isTestingServerHealth = false
                    serverConfigFeedback = when (healthRes) {
                      is BackendApiResult.Success -> true to (
                        if (isHindi)
                          "ऑनलाइन सर्वर जुड़ा हुआ है: ${healthRes.data}"
                        else
                          "Online server reachable: ${healthRes.data}"
                        )
                      is BackendApiResult.NetworkError -> false to (
                        if (isHindi) healthRes.messageHi else healthRes.messageEn
                        )
                      is BackendApiResult.ApiError -> false to (
                        if (isHindi) healthRes.messageHi else healthRes.messageEn
                        )
                      else -> false to (
                        if (isHindi) "सर्वर हेल्थ जांच पूरी नहीं हो सकी।" else "Unable to verify server health."
                        )
                    }
                  }
                },
                enabled = !isTestingServerHealth,
                shape = RoundedCornerShape(8.dp),
                modifier = Modifier
                  .fillMaxWidth()
                  .heightIn(min = 48.dp)
                  .testTag("auth_test_server_connection_btn")
              ) {
                Icon(Icons.Filled.NetworkCheck, contentDescription = null, modifier = Modifier.size(16.dp), tint = TealPrimary)
                Spacer(modifier = Modifier.width(6.dp))
                Text(
                  text = if (isTestingServerHealth) {
                    if (isHindi) "कनेक्शन जांचा जा रहा है..." else "Testing Server Connection..."
                  } else {
                    if (isHindi) "ऑनलाइन कनेक्शन जांचें (/health)" else "Test Online Connection (/health)"
                  },
                  fontSize = 12.sp,
                  fontWeight = FontWeight.SemiBold,
                  color = TealPrimary
                )
              }
              serverConfigFeedback?.let { (ok, msg) ->
                Text(
                  text = msg,
                  fontSize = 11.sp,
                  fontWeight = FontWeight.SemiBold,
                  color = if (ok) SuccessGreen else EmergencyRed
                )
              }
            }
          },
          confirmButton = {
            Button(
              onClick = {
                coroutineScope.launch {
                  val saved = preferencesRepo.setCustomBackendUrl(serverUrlInput)
                  if (saved) {
                    activeBackendClient = NityaAyuBackendClient.sharedInstance
                    errorMessage = null
                    showServerConfigDialog = false
                  } else {
                    serverConfigFeedback = false to (
                      if (isHindi)
                        if (BuildConfig.DEBUG)
                          "कृपया वैध HTTPS सर्वर URL दर्ज करें (या लोकलहोस्ट के लिए http://127.0.0.1:4000)।"
                        else
                          "कृपया वैध HTTPS सर्वर URL दर्ज करें (उदा. https://api.nityaayu.co.in)।"
                      else
                        if (BuildConfig.DEBUG)
                          "Please enter a valid HTTPS server URL (or http://127.0.0.1:4000 for localhost)."
                        else
                          "Please enter a valid HTTPS server URL (e.g. https://api.nityaayu.co.in)."
                      )
                  }
                }
              },
              colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
              modifier = Modifier.heightIn(min = 48.dp).testTag("auth_save_server_url_btn")
            ) {
              Text(if (isHindi) "सर्वर से जोड़ें" else "Save & Connect")
            }
          },
          dismissButton = {
            TextButton(
              onClick = { showServerConfigDialog = false },
              modifier = Modifier.heightIn(min = 48.dp)
            ) {
              Text(if (isHindi) "बंद करें" else "Cancel")
            }
          }
        )
      }

      Text(
        text = if (activeBackendClient.connectionMode == BackendConnectionMode.REMOTE_CONFIGURED) {
          if (isHindi) "AYUVDWAR • रिमोट सर्वर मोड सक्रिय" else "AYUVDWAR • Remote Server Mode Active"
        } else {
          if (isHindi)
            "AYUVDWAR • संपूर्ण ग्रामीण डिजिटल स्वास्थ्य नेटवर्क • सुरक्षित स्थानीय भंडारण"
          else
            "AYUVDWAR • Rural Healthcare Network • Safe Local Device Isolation"
        },
        fontSize = 11.sp,
        color = TextMuted,
        textAlign = TextAlign.Center
      )
      }
    }
  }
}
