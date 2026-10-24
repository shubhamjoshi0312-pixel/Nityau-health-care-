package com.example.ui.screens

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
import com.example.AuthInputValidator
import com.example.BuildConfig
import com.example.DemoAuthResult
import com.example.DemoCredentialsProvider
import com.example.data.remote.BackendApiResult
import com.example.data.remote.BackendAuthRepository
import com.example.data.remote.BackendConnectionMode
import com.example.data.remote.NityaAyuBackendClient
import com.example.security.ReleaseSigningAudit
import com.example.ui.theme.*
import kotlinx.coroutines.launch

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AuthScreen(
  isHindi: Boolean,
  onLanguageToggle: () -> Unit,
  onPatientLoginSuccess: (mobile: String) -> Unit,
  onStaffLoginSuccess: (staffMobile: String, role: String) -> Unit,
  onExploreGuest: () -> Unit,
  backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance,
  initialSessionNotice: String? = null
) {
  val context = LocalContext.current
  val focusManager = LocalFocusManager.current
  val coroutineScope = rememberCoroutineScope()
  val authRepository = remember(backendClient) { BackendAuthRepository(backendClient) }
  val isRemoteBackendConfigured = backendClient.isBackendConfigured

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
    hasAttemptedSubmit && !AuthInputValidator.isValidTenDigitMobile(mobileNumber)
  val isPasswordInvalidAfterAttempt =
    hasAttemptedSubmit && !isOtpMode && password.isBlank()
  val isNameInvalidAfterAttempt =
    hasAttemptedSubmit && selectedTab == 0 && isRegistering && fullName.isBlank()

  val scrollState = rememberScrollState()

  Scaffold(
    topBar = {
      TopAppBar(
        title = {
          Column {
            Text(
              text = if (isHindi) "नित्यायु स्वास्थ्य सेवा" else "NityaAyu Healthcare",
              style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold)
            )
            Text(
              text = if (isHindi) "ग्रामीण एवं डिजिटल क्लिनिकल पोर्टल" else "Rural & Digital Clinical Portal",
              style = MaterialTheme.typography.bodySmall.copy(color = TextMuted, fontSize = 11.sp)
            )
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
    Column(
      modifier = Modifier
        .fillMaxSize()
        .padding(padding)
        .verticalScroll(scrollState)
        .padding(horizontal = 20.dp, vertical = 16.dp),
      horizontalAlignment = Alignment.CenterHorizontally
    ) {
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
        if (isHindi) DemoCredentialsProvider.badgeLabelHi else DemoCredentialsProvider.badgeLabelEn
      }
      val noticeText = when {
        isRemoteBackendConfigured -> {
          if (isHindi) {
            "${backendClient.connectionStatusLabelHi} • वास्तविक सर्वर प्रमाणीकरण (/api/v1/auth) सक्रिय है।"
          } else {
            "${backendClient.connectionStatusLabelEn} • Real server authentication (/api/v1/auth) active."
          }
        }
        selectedTab == 1 && DemoCredentialsProvider.isDemoModeActive -> {
          if (isHindi) DemoCredentialsProvider.staffCredentialHintHi else DemoCredentialsProvider.staffCredentialHintEn
        }
        else -> {
          if (isHindi) DemoCredentialsProvider.bannerNoticeHi else DemoCredentialsProvider.bannerNoticeEn
        }
      }

      Card(
        shape = RoundedCornerShape(12.dp),
        colors = CardDefaults.cardColors(
          containerColor = when {
            isRemoteBackendConfigured -> SuccessLight
            DemoCredentialsProvider.isDemoModeActive -> WarningLight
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
              DemoCredentialsProvider.isDemoModeActive -> WarningAmber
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
                DemoCredentialsProvider.isDemoModeActive -> WarningAmber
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
      Spacer(modifier = Modifier.height(16.dp))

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
            selectedTab = 0
            errorMessage = null
            hasAttemptedSubmit = false
            isRegistering = false
            isOtpMode = false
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
            selectedTab = 1
            errorMessage = null
            hasAttemptedSubmit = false
            isRegistering = false
            isOtpMode = false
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

      // Error message card with Polite LiveRegion so TalkBack announces validation errors immediately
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
        elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
        modifier = Modifier.fillMaxWidth()
      ) {
        Column(modifier = Modifier.padding(20.dp)) {
          if (selectedTab == 0) {
            // Patient Portal Flow
            val modeSuffixEn = if (isRemoteBackendConfigured) "(Server Auth)" else "(Local Demo)"
            val modeSuffixHi = if (isRemoteBackendConfigured) "(सर्वर प्रमाणीकरण)" else "(लोकल डेमो)"
            Text(
              text = if (isRegistering) {
                if (isHindi) "नया मरीज पंजीकरण $modeSuffixHi" else "New Patient Registration $modeSuffixEn"
              } else {
                if (isHindi) "मरीज लॉगिन $modeSuffixHi" else "Patient Login $modeSuffixEn"
              },
              fontWeight = FontWeight.Bold,
              fontSize = 18.sp,
              color = TextDark
            )
            Text(
              text = if (isRemoteBackendConfigured) {
                if (isHindi) "बैकएंड सर्वर (/api/v1/auth) से सीधा सत्यापन" else "Verified directly against NityaAyu backend (/api/v1/auth)"
              } else {
                if (isHindi)
                  "केवल स्थानीय उपकरण सत्र • वास्तविक सर्वर प्रमाणीकरण आवश्यक है"
                else
                  "Local device session only • Real server authentication is a production prerequisite"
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
                label = { Text(if (isHindi) "पूरा नाम" else "Full Name") },
                leadingIcon = { Icon(Icons.Filled.Badge, contentDescription = null, tint = TealPrimary) },
                isError = isNameInvalidAfterAttempt,
                supportingText = {
                  Text(
                    text = if (isNameInvalidAfterAttempt) {
                      if (isHindi) "कृपया अपना पूरा नाम दर्ज करें।" else "Please enter your full name."
                    } else {
                      if (isHindi) "मरीज का पूरा नाम" else "Patient's full name"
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
              label = { Text(if (isHindi) "मोबाइल नंबर (10 अंक)" else "Mobile Number (10 digits)") },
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
                      if (isHindi) "10 अंकों का मोबाइल नंबर आवश्यक है" else "10-digit mobile number required"
                    } else {
                      if (isHindi) "केवल 10 अंक दर्ज करें (+91 स्वतः हटेगा)" else "Enter 10 digits (+91 auto-trimmed)"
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
                label = { Text(if (isHindi) "पासवर्ड" else "Password") },
                leadingIcon = { Icon(Icons.Filled.Lock, contentDescription = null, tint = TealPrimary) },
                trailingIcon = {
                  IconButton(
                    onClick = { isPasswordVisible = !isPasswordVisible },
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
                      isPasswordInvalidAfterAttempt -> {
                        if (isHindi) "कृपया पासवर्ड दर्ज करें।" else "Please enter your password."
                      }
                      isRemoteBackendConfigured -> {
                        if (isHindi) "सर्वर खाता पासवर्ड दर्ज करें" else "Enter your server account password"
                      }
                      else -> {
                        if (isHindi)
                          "लोकल डिबग डेमो: 10 अंकों के मोबाइल नंबर के साथ कोई भी गैर-खाली पासवर्ड"
                        else
                          "Local debug demo: any non-empty password with a 10-digit mobile number"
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

            Spacer(modifier = Modifier.height(16.dp))

            // Action Button
            Button(
              onClick = {
                focusManager.clearFocus()
                hasAttemptedSubmit = true
                if (isOtpMode) {
                  val otpRes = DemoCredentialsProvider.dispatchPatientOtp(mobileNumber)
                  if (otpRes is DemoAuthResult.Failure) {
                    errorMessage = if (isHindi) otpRes.messageHi else otpRes.messageEn
                  }
                } else if (isRemoteBackendConfigured) {
                  // Client-side field validation before making network request
                  val cleanMobile = AuthInputValidator.normalizeMobileInput(mobileNumber)
                  if (isRegistering && fullName.isBlank()) {
                    errorMessage = if (isHindi) "कृपया अपना पूरा नाम दर्ज करें।" else "Please enter your full name."
                    return@Button
                  }
                  if (!AuthInputValidator.isValidTenDigitMobile(cleanMobile)) {
                    errorMessage = if (isHindi) {
                      "कृपया मान्य 10 अंकों का मोबाइल नंबर दर्ज करें।"
                    } else {
                      "Please enter a valid 10-digit mobile number."
                    }
                    return@Button
                  }
                  if (password.isBlank()) {
                    errorMessage = if (isHindi) "कृपया पासवर्ड दर्ज करें।" else "Please enter your password."
                    return@Button
                  }
                  // Real backend authentication against /api/v1/auth/register or /api/v1/auth/login
                  coroutineScope.launch {
                    isSubmitting = true
                    errorMessage = null
                    val apiRes = if (isRegistering) {
                      authRepository.registerPatient(fullName.trim(), cleanMobile, password)
                    } else {
                      authRepository.loginPatient(cleanMobile, password)
                    }
                    isSubmitting = false
                    when (apiRes) {
                      is BackendApiResult.Success -> {
                        errorMessage = null
                        hasAttemptedSubmit = false
                        onPatientLoginSuccess(apiRes.data.user.mobile)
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
                  // Local Offline Development Mode (`LOCAL_OFFLINE_DEV`)
                  val authResult = if (isRegistering) {
                    DemoCredentialsProvider.registerPatient(fullName, mobileNumber, password)
                  } else {
                    DemoCredentialsProvider.authenticatePatientPassword(mobileNumber, password)
                  }
                  when (authResult) {
                    is DemoAuthResult.Success -> {
                      errorMessage = null
                      hasAttemptedSubmit = false
                      onPatientLoginSuccess(authResult.identifier)
                    }
                    is DemoAuthResult.Failure -> {
                      errorMessage = if (isHindi) authResult.messageHi else authResult.messageEn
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
                CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp, color = CardWhite)
              } else {
                Text(
                  text = if (isRegistering) {
                    if (isHindi) "पंजीकरण पूर्ण करें" else "Complete Registration"
                  } else if (isOtpMode) {
                    if (isHindi) "OTP स्थिति जांचें" else "Request SMS OTP"
                  } else {
                    if (isHindi) "लॉगिन करें" else "Sign In"
                  },
                  fontWeight = FontWeight.Bold
                )
              }
            }

            Spacer(modifier = Modifier.height(12.dp))

            // Mode switchers (mutually exclusive between OTP mode and Password Registration mode)
            Row(
              modifier = Modifier.fillMaxWidth(),
              horizontalArrangement = Arrangement.SpaceBetween
            ) {
              TextButton(
                onClick = {
                  isOtpMode = !isOtpMode
                  if (isOtpMode) {
                    isRegistering = false
                  }
                  hasAttemptedSubmit = false
                  errorMessage = null
                },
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
                  isRegistering = !isRegistering
                  if (isRegistering) {
                    isOtpMode = false
                  }
                  hasAttemptedSubmit = false
                  errorMessage = null
                },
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

          } else {
            // Clinical Staff Flow
            Text(
              text = if (isRemoteBackendConfigured) {
                if (isHindi) "स्टाफ पोर्टल (सर्वर प्रमाणीकरण)" else "Staff Portal (Server Auth)"
              } else {
                if (isHindi) "स्टाफ पोर्टल (लोकल डेमो)" else "Staff Portal (Local Demo)"
              },
              fontWeight = FontWeight.Bold,
              fontSize = 18.sp,
              color = TextDark
            )
            Text(
              text = if (isRemoteBackendConfigured) {
                if (isHindi)
                  "नित्यायु बैकएंड सर्वर RBAC प्रमाणीकरण सक्रिय"
                else
                  "Verified against NityaAyu backend RBAC (/api/v1/auth/login)"
              } else {
                if (isHindi)
                  "लोकल डेमो सैंडबॉक्स • वास्तविक अस्पताल RBAC सर्वर आवश्यक है"
                else
                  "Local demo sandbox only • Hospital RBAC server & OTP provider required for production"
              },
              fontSize = 12.sp,
              color = TextMuted
            )
            Spacer(modifier = Modifier.height(16.dp))

            Text(
              text = if (isHindi) "क्लिनिकल पद चुनें (Staff Role):" else "Select Clinical Role:",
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
                  onClick = { selectedStaffRole = role }
                )
                Text(text = role, fontSize = 13.sp, color = TextDark)
              }
            }

            Spacer(modifier = Modifier.height(12.dp))

            OutlinedTextField(
              value = mobileNumber,
              onValueChange = { raw ->
                mobileNumber = AuthInputValidator.normalizeMobileInput(raw)
                errorMessage = null
              },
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
              label = { Text(if (isHindi) "क्लिनिकल पासवर्ड" else "Clinical Password") },
              leadingIcon = { Icon(Icons.Filled.Lock, contentDescription = null, tint = StaffNavy) },
              trailingIcon = {
                IconButton(
                  onClick = { isPasswordVisible = !isPasswordVisible },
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
                  } else {
                    if (isHindi) "केवल अधिकृत डिबग स्टाफ क्रेडेंशियल" else "Authorized debug staff credentials only"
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
                    val apiRes = authRepository.loginStaff(cleanMobile, password)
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
                  val res = DemoCredentialsProvider.authenticateStaff(mobileNumber, password, selectedStaffRole)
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
                text = if (isRemoteBackendConfigured) {
                  if (isHindi) "सर्वर स्टाफ कंसोल में प्रवेश करें" else "Sign In to Staff Console"
                } else {
                  if (isHindi) "डेमो स्टाफ कंसोल में प्रवेश करें" else "Enter Demo Staff Console"
                },
                fontWeight = FontWeight.Bold
              )
            }
          }
        }
      }

      Spacer(modifier = Modifier.height(24.dp))

      // Guest Explore Button
      OutlinedButton(
        onClick = onExploreGuest,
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

      Spacer(modifier = Modifier.height(16.dp))
      Text(
        text = if (backendClient.connectionMode == BackendConnectionMode.REMOTE_CONFIGURED) {
          if (isHindi) "NityaAyu • रिमोट सर्वर मोड सक्रिय" else "NityaAyu • Remote Server Mode Active"
        } else {
          if (isHindi)
            "NityaAyu • संपूर्ण ग्रामीण डिजिटल स्वास्थ्य नेटवर्क • सुरक्षित स्थानीय भंडारण"
          else
            "NityaAyu • Rural Healthcare Network • Safe Local Device Isolation"
        },
        fontSize = 11.sp,
        color = TextMuted,
        textAlign = TextAlign.Center
      )
    }
  }
}
