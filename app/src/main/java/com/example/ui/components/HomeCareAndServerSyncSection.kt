package com.example.ui.components

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.data.local.entity.PatientLocalProfileEntity
import com.example.data.remote.*
import com.example.ui.theme.*
import kotlinx.coroutines.launch

/**
 * Coordinates patient profile synchronization and home-care booking state with the real
 * NityaAyu backend APIs (`BackendPatientRepository` and `BackendHomeCareRepository`).
 *
 * Truthfulness & Safety Invariants:
 * 1. When `backendClient.isBackendConfigured == false` (`LOCAL_OFFLINE_DEV`) or when the user is
 *    in a local demo/guest session without a verified server JWT, clearly labels data as
 *    `LOCAL ON-DEVICE ONLY` and never sends patient data to any external or placeholder server.
 * 2. Never claims a profile update or home-care booking succeeded on the server until the backend
 *    returns a verified 200/201 response.
 * 3. Explicitly surfaces Loading, Empty, Offline, Unauthorized (expired/revoked session),
 *    Validation Error (422), and Server/Network Error states.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomeCareAndServerSyncSection(
  patientId: String,
  isGuest: Boolean,
  isHindi: Boolean,
  localProfile: PatientLocalProfileEntity?,
  backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance,
  appSessionState: AppSessionState = AppSessionState.SERVER_AUTHENTICATED,
  authRepository: BackendAuthRepository? = null,
  patientRepository: BackendPatientRepository? = null,
  homeCareRepository: BackendHomeCareRepository? = null,
  onSessionExpiredOrRevoked: () -> Unit = {}
) {
  val coroutineScope = rememberCoroutineScope()
  val resolvedPatientRepository = remember(patientRepository, backendClient, authRepository) {
    patientRepository ?: BackendPatientRepository(backendClient, authRepository)
  }
  val resolvedHomeCareRepository = remember(homeCareRepository, backendClient, authRepository) {
    homeCareRepository ?: BackendHomeCareRepository(backendClient, authRepository)
  }

  val sharedProfileState by resolvedPatientRepository.profileState.collectAsState()

  val isRemoteConfigured = backendClient.isBackendConfigured
  val hasServerToken = backendClient.hasActiveSessionToken()
  val isServerSessionActive =
    appSessionState == AppSessionState.SERVER_AUTHENTICATED &&
      isRemoteConfigured &&
      hasServerToken &&
      !isGuest &&
      (authRepository?.isServerAuthenticated() ?: true)

  fun buildOfflineProfileNotice(): RemoteResourceState<RemotePatientProfileDto> {
    return when {
      appSessionState == AppSessionState.GUEST_PREVIEW || isGuest ->
        RemoteResourceState.OfflineLocalOnly(
          noticeEn = "Guest Preview Mode (Read-Only): Server profile synchronization and local modifications are disabled.",
          noticeHi = "अतिथि पूर्वावलोकन मोड (Read-Only): सर्वर प्रोफ़ाइल सिंक और स्थानीय बदलाव बंद हैं।"
        )
      appSessionState == AppSessionState.LOCAL_DEBUG_DEMO ->
        RemoteResourceState.OfflineLocalOnly(
          noticeEn = "Local Debug Demo Sandbox: Sample data only. Disconnected from NityaAyu server.",
          noticeHi = "लोकल डिबग डेमो सैंडबॉक्स: केवल नमूना डेटा। नित्यायु सर्वर से अलग।"
        )
      appSessionState == AppSessionState.OFFLINE_UNVERIFIED ->
        RemoteResourceState.OfflineLocalOnly(
          noticeEn = "Offline Unverified Session: Server verification (/api/v1/auth/me) is required before accessing server profile or bookings.",
          noticeHi = "ऑफ़लाइन असत्यापित सत्र: सर्वर प्रोफ़ाइल या बुकिंग के लिए पहले सर्वर सत्यापन आवश्यक है।"
        )
      !isRemoteConfigured ->
        RemoteResourceState.OfflineLocalOnly(
          noticeEn = "Local Offline Development Mode: Profile & vitals are stored only in on-device Room storage.",
          noticeHi = "लोकल ऑफ़लाइन डेवलपमेंट मोड: प्रोफ़ाइल और संकेत केवल डिवाइस के Room स्टोरेज में सुरक्षित हैं।"
        )
      else ->
        RemoteResourceState.OfflineLocalOnly(
          noticeEn = "Local Session Only: Sign in with a verified backend account to synchronize with the server.",
          noticeHi = "केवल स्थानीय सत्र: सर्वर से सिंक करने के लिए सत्यापित खाते से लॉगिन करें।"
        )
    }
  }

  fun buildOfflineBookingsNotice(): RemoteResourceState<List<RemoteHomeCareBookingDto>> {
    return when {
      appSessionState == AppSessionState.GUEST_PREVIEW || isGuest ->
        RemoteResourceState.OfflineLocalOnly(
          noticeEn = "Guest Preview Mode (Read-Only): Sign in with a verified patient account to request or view Home-Care bookings.",
          noticeHi = "अतिथि पूर्वावलोकन मोड (Read-Only): होम-केयर बुकिंग देखने या अनुरोध करने के लिए सत्यापित खाते से लॉगिन करें।"
        )
      appSessionState == AppSessionState.LOCAL_DEBUG_DEMO ->
        RemoteResourceState.OfflineLocalOnly(
          noticeEn = "Local Debug Demo Sandbox: Server Home-Care bookings are disabled in Demo Sandbox mode.",
          noticeHi = "लोकल डिबग डेमो सैंडबॉक्स: डेमो सैंडबॉक्स मोड में सर्वर होम-केयर बुकिंग बंद हैं।"
        )
      appSessionState == AppSessionState.OFFLINE_UNVERIFIED ->
        RemoteResourceState.OfflineLocalOnly(
          noticeEn = "Offline Unverified Session: Reconnect and verify your session with the server before accessing Home-Care bookings.",
          noticeHi = "ऑफ़लाइन असत्यापित सत्र: होम-केयर बुकिंग के लिए पहले इंटरनेट से जुड़कर सत्र सत्यापित करें।"
        )
      !isRemoteConfigured ->
        RemoteResourceState.OfflineLocalOnly(
          noticeEn = "Home-care nursing bookings require a configured NityaAyu backend server (currently in LOCAL_OFFLINE_DEV mode).",
          noticeHi = "होम-केयर नर्सिंग बुकिंग के लिए नित्यायु बैकएंड सर्वर आवश्यक है (वर्तमान में LOCAL_OFFLINE_DEV मोड सक्रिय है)।"
        )
      else ->
        RemoteResourceState.OfflineLocalOnly(
          noticeEn = "Sign in with a server-authenticated patient account to view or request home-care nursing bookings.",
          noticeHi = "होम-केयर बुकिंग देखने या अनुरोध करने के लिए सर्वर-प्रमाणित मरीज खाते से लॉगिन करें।"
        )
    }
  }

  var profileSyncState by remember(patientId, appSessionState, isServerSessionActive) {
    mutableStateOf<RemoteResourceState<RemotePatientProfileDto>>(
      if (!isServerSessionActive) {
        buildOfflineProfileNotice()
      } else if (sharedProfileState !is RemoteResourceState.Idle) {
        sharedProfileState
      } else {
        RemoteResourceState.Idle
      }
    )
  }

  LaunchedEffect(sharedProfileState, isServerSessionActive) {
    if (isServerSessionActive && sharedProfileState !is RemoteResourceState.Idle) {
      profileSyncState = sharedProfileState
    } else if (!isServerSessionActive) {
      profileSyncState = buildOfflineProfileNotice()
    }
  }

  var bookingsState by remember(patientId, appSessionState, isServerSessionActive) {
    mutableStateOf<RemoteResourceState<List<RemoteHomeCareBookingDto>>>(
      if (!isServerSessionActive) {
        buildOfflineBookingsNotice()
      } else {
        RemoteResourceState.Idle
      }
    )
  }

  var bookingActionBanner by remember(patientId) { mutableStateOf<String?>(null) }
  var bookingActionIsError by remember(patientId) { mutableStateOf(false) }
  var isSubmittingBooking by remember(patientId) { mutableStateOf(false) }
  var showCreateBookingDialog by remember(patientId) { mutableStateOf(false) }

  fun refreshBookingsOnly() {
    if (!isServerSessionActive) {
      bookingsState = buildOfflineBookingsNotice()
      return
    }
    coroutineScope.launch {
      bookingsState = RemoteResourceState.Loading
      when (val bookRes = resolvedHomeCareRepository.listBookings()) {
        is BackendApiResult.Success -> {
          val items = bookRes.data.items
          bookingsState = if (items.isEmpty()) {
            RemoteResourceState.Empty(
              messageEn = "No server-confirmed home-care bookings found for this patient.",
              messageHi = "इस मरीज के लिए कोई सर्वर-पुष्ट होम-केयर बुकिंग नहीं मिली।",
              requestId = bookRes.requestId
            )
          } else {
            RemoteResourceState.Success(items, bookRes.requestId)
          }
        }
        is BackendApiResult.OfflineMode -> {
          bookingsState = RemoteResourceState.OfflineLocalOnly(bookRes.messageEn, bookRes.messageHi)
        }
        is BackendApiResult.Unauthorized -> {
          bookingsState = RemoteResourceState.Unauthorized(bookRes.messageEn, bookRes.messageHi)
          onSessionExpiredOrRevoked()
        }
        is BackendApiResult.ValidationError -> {
          bookingsState = RemoteResourceState.ValidationError(bookRes.messageEn, bookRes.messageHi, bookRes.fieldIssues)
        }
        is BackendApiResult.ApiError -> {
          bookingsState = RemoteResourceState.ServerError(bookRes.code, false, bookRes.messageEn, bookRes.messageHi)
        }
        is BackendApiResult.NetworkError -> {
          bookingsState = RemoteResourceState.ServerError(
            code = if (bookRes.isTimeout) BackendErrorCodes.NETWORK_TIMEOUT else BackendErrorCodes.NETWORK_UNREACHABLE,
            isTimeout = bookRes.isTimeout,
            messageEn = bookRes.messageEn,
            messageHi = bookRes.messageHi
          )
        }
      }
    }
  }

  fun refreshServerData() {
    if (!isServerSessionActive) {
      profileSyncState = buildOfflineProfileNotice()
      bookingsState = buildOfflineBookingsNotice()
      return
    }
    coroutineScope.launch {
      if (sharedProfileState !is RemoteResourceState.Success && sharedProfileState !is RemoteResourceState.Loading) {
        profileSyncState = RemoteResourceState.Loading
        when (val profRes = resolvedPatientRepository.getProfile()) {
          is BackendApiResult.Success -> {
            profileSyncState = RemoteResourceState.Success(profRes.data, profRes.requestId)
          }
          is BackendApiResult.OfflineMode -> {
            profileSyncState = RemoteResourceState.OfflineLocalOnly(profRes.messageEn, profRes.messageHi)
          }
          is BackendApiResult.Unauthorized -> {
            profileSyncState = RemoteResourceState.Unauthorized(profRes.messageEn, profRes.messageHi)
            onSessionExpiredOrRevoked()
          }
          is BackendApiResult.ValidationError -> {
            profileSyncState = RemoteResourceState.ValidationError(profRes.messageEn, profRes.messageHi, profRes.fieldIssues)
          }
          is BackendApiResult.ApiError -> {
            profileSyncState = RemoteResourceState.ServerError(profRes.code, false, profRes.messageEn, profRes.messageHi)
          }
          is BackendApiResult.NetworkError -> {
            profileSyncState = RemoteResourceState.ServerError(
              code = if (profRes.isTimeout) BackendErrorCodes.NETWORK_TIMEOUT else BackendErrorCodes.NETWORK_UNREACHABLE,
              isTimeout = profRes.isTimeout,
              messageEn = profRes.messageEn,
              messageHi = profRes.messageHi
            )
          }
        }
      }
      refreshBookingsOnly()
    }
  }

  LaunchedEffect(patientId, isServerSessionActive) {
    if (isServerSessionActive) {
      if (patientRepository != null) {
        // PatientPortalScreen already triggers profile load via shared patientRepository; load bookings here
        refreshBookingsOnly()
      } else {
        refreshServerData()
      }
    } else {
      profileSyncState = buildOfflineProfileNotice()
      bookingsState = buildOfflineBookingsNotice()
    }
  }

  Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
    // 1. Data Storage & Server Synchronization Boundary Card
    Card(
      shape = RoundedCornerShape(14.dp),
      colors = CardDefaults.cardColors(containerColor = CardWhite),
      elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
      modifier = Modifier.fillMaxWidth().testTag("data_sync_status_card")
    ) {
      Column(modifier = Modifier.padding(14.dp)) {
        Row(
          modifier = Modifier.fillMaxWidth(),
          horizontalArrangement = Arrangement.SpaceBetween,
          verticalAlignment = Alignment.CenterVertically
        ) {
          Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(
              imageVector = if (profileSyncState is RemoteResourceState.Success) Icons.Filled.CloudDone else Icons.Filled.Storage,
              contentDescription = null,
              tint = if (profileSyncState is RemoteResourceState.Success) SuccessGreen else TealPrimary,
              modifier = Modifier.size(20.dp)
            )
            Spacer(modifier = Modifier.width(8.dp))
            Text(
              text = if (isHindi) "डेटा सिंक एवं स्टोरेज स्थिति" else "Data Storage & Sync Status",
              fontWeight = FontWeight.Bold,
              fontSize = 14.sp,
              color = TextDark
            )
          }

          val pillText = when (profileSyncState) {
            is RemoteResourceState.Success -> if (isHindi) "सर्वर सिंक" else "SERVER SYNCED"
            is RemoteResourceState.Loading -> if (isHindi) "जांच जारी..." else "SYNCING..."
            is RemoteResourceState.Unauthorized -> if (isHindi) "सत्र समाप्त" else "SESSION EXPIRED"
            is RemoteResourceState.ValidationError,
            is RemoteResourceState.ServerError -> if (isHindi) "सिंक विफल" else "SYNC FAILED"
            else -> if (isHindi) "केवल लोकल डिवाइस" else "LOCAL ON-DEVICE ONLY"
          }
          val pillBg = when (profileSyncState) {
            is RemoteResourceState.Success -> SuccessLight
            is RemoteResourceState.Unauthorized,
            is RemoteResourceState.ValidationError,
            is RemoteResourceState.ServerError -> EmergencyBg
            else -> WarningLight
          }
          val pillColor = when (profileSyncState) {
            is RemoteResourceState.Success -> SuccessGreen
            is RemoteResourceState.Unauthorized,
            is RemoteResourceState.ValidationError,
            is RemoteResourceState.ServerError -> EmergencyRed
            else -> WarningAmber
          }

          StatusPill(text = pillText, bg = pillBg, textColor = pillColor)
        }

        Spacer(modifier = Modifier.height(6.dp))

        when (val state = profileSyncState) {
          is RemoteResourceState.OfflineLocalOnly -> {
            Text(
              text = if (isHindi) state.noticeHi else state.noticeEn,
              fontSize = 11.sp,
              color = TextMuted,
              lineHeight = 15.sp
            )
          }
          is RemoteResourceState.Loading -> {
            Row(verticalAlignment = Alignment.CenterVertically) {
              CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp, color = TealPrimary)
              Spacer(modifier = Modifier.width(8.dp))
              Text(
                text = if (isHindi) "सर्वर प्रोफ़ाइल सत्यापित की जा रही है..." else "Verifying patient profile with server...",
                fontSize = 11.sp,
                color = TextMuted
              )
            }
          }
          is RemoteResourceState.Success -> {
            val remote = state.data
            Text(
              text = if (isHindi)
                "सर्वर द्वारा पुष्ट मरीज आईडी: ${remote.patientId} • प्रोफ़ाइल पूर्णता: ${remote.profileCompletionPercentage}% • वर्गीकरण: ${remote.importantMedicalInfo.classification}"
              else
                "Server-Confirmed ID: ${remote.patientId} • Completion: ${remote.profileCompletionPercentage}% • Classification: ${remote.importantMedicalInfo.classification}",
              fontSize = 11.sp,
              color = TextDark,
              fontWeight = FontWeight.Medium
            )
          }
          is RemoteResourceState.Unauthorized -> {
            Text(
              text = if (isHindi) state.messageHi else state.messageEn,
              fontSize = 11.sp,
              color = EmergencyRed,
              fontWeight = FontWeight.Medium
            )
            Spacer(modifier = Modifier.height(6.dp))
            OutlinedButton(
              onClick = onSessionExpiredOrRevoked,
              modifier = Modifier.testTag("reauth_session_btn")
            ) {
              Text(if (isHindi) "पुनः लॉगिन करें" else "Sign In Again", fontSize = 11.sp)
            }
          }
          is RemoteResourceState.ValidationError -> {
            Text(
              text = if (isHindi) state.messageHi else state.messageEn,
              fontSize = 11.sp,
              color = EmergencyRed
            )
          }
          is RemoteResourceState.ServerError -> {
            Text(
              text = if (isHindi) state.messageHi else state.messageEn,
              fontSize = 11.sp,
              color = EmergencyRed
            )
          }
          is RemoteResourceState.Empty, is RemoteResourceState.Idle -> {
            Text(
              text = if (isHindi) "सर्वर कनेक्शन तैयार है।" else "Server connection ready.",
              fontSize = 11.sp,
              color = TextMuted
            )
          }
        }

        if (isServerSessionActive && localProfile != null) {
          Spacer(modifier = Modifier.height(8.dp))
          OutlinedButton(
            onClick = {
              if (!isServerSessionActive) return@OutlinedButton
              coroutineScope.launch {
                val currentServerProfile =
                  (resolvedPatientRepository.profileState.value as? RemoteResourceState.Success<RemotePatientProfileDto>)?.data
                profileSyncState = RemoteResourceState.Loading
                val parsedLocalAllergies = localProfile.allergies
                  .split(",")
                  .map { it.trim() }
                  .filter { it.isNotBlank() }
                  .map { RemoteAllergyDto(allergen = it, severity = "MILD") }
                val allergyList: List<RemoteAllergyDto> =
                  if (parsedLocalAllergies.isNotEmpty()) parsedLocalAllergies
                  else currentServerProfile?.allergies ?: emptyList()

                val effectiveBloodGroup: String? = localProfile.bloodGroup.takeIf { it.isNotBlank() }
                  ?: currentServerProfile?.bloodGroupDisplay?.takeIf { it.isNotBlank() }

                val updateReq = UpdatePatientProfileRequest(
                  bloodGroup = effectiveBloodGroup,
                  city = localProfile.city.takeIf { it.isNotBlank() },
                  pincode = localProfile.pincode.takeIf { it.isNotBlank() },
                  allergies = if (allergyList.isNotEmpty()) allergyList else null,
                  preferredLanguage = if (isHindi) "hi" else "en"
                )
                when (val res = resolvedPatientRepository.updateProfile(updateReq)) {
                  is BackendApiResult.Success -> {
                    profileSyncState = RemoteResourceState.Success(res.data, res.requestId)
                  }
                  is BackendApiResult.Unauthorized -> {
                    profileSyncState = RemoteResourceState.Unauthorized(res.messageEn, res.messageHi)
                    onSessionExpiredOrRevoked()
                  }
                  is BackendApiResult.ValidationError -> {
                    profileSyncState = RemoteResourceState.ValidationError(res.messageEn, res.messageHi, res.fieldIssues)
                  }
                  is BackendApiResult.ApiError -> {
                    profileSyncState = RemoteResourceState.ServerError(res.code, false, res.messageEn, res.messageHi)
                  }
                  is BackendApiResult.NetworkError -> {
                    profileSyncState = RemoteResourceState.ServerError(
                      code = if (res.isTimeout) BackendErrorCodes.NETWORK_TIMEOUT else BackendErrorCodes.NETWORK_UNREACHABLE,
                      isTimeout = res.isTimeout,
                      messageEn = res.messageEn,
                      messageHi = res.messageHi
                    )
                  }
                  is BackendApiResult.OfflineMode -> {
                    profileSyncState = RemoteResourceState.OfflineLocalOnly(res.messageEn, res.messageHi)
                  }
                }
              }
            },
            shape = RoundedCornerShape(8.dp),
            modifier = Modifier.fillMaxWidth().testTag("sync_profile_to_server_btn")
          ) {
            Icon(Icons.Filled.Sync, contentDescription = null, modifier = Modifier.size(16.dp))
            Spacer(modifier = Modifier.width(6.dp))
            Text(
              text = if (isHindi) "स्थानीय प्रोफ़ाइल को सर्वर से सिंक करें" else "Sync Local Profile to Backend Server",
              fontSize = 12.sp
            )
          }
        }
      }
    }

    // 2. Home-Care Nursing Bookings Section
    SectionHeader(
      title = if (isHindi) "होम-केयर नर्सिंग बुकिंग (Home-Care Visits)" else "Home-Care Nursing & Caregiver Bookings",
      subtitle = if (isServerSessionActive) {
        if (isHindi) "सर्वर एपीआई से जुड़ा" else "Backend API Connected"
      } else {
        if (isHindi) "लोकल ऑफ़लाइन मोड" else "Offline Mode"
      }
    )

    Card(
      shape = RoundedCornerShape(14.dp),
      colors = CardDefaults.cardColors(containerColor = CardWhite),
      elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
      modifier = Modifier.fillMaxWidth().testTag("home_care_bookings_card")
    ) {
      Column(modifier = Modifier.padding(16.dp)) {
        bookingActionBanner?.let { msg ->
          Card(
            shape = RoundedCornerShape(8.dp),
            colors = CardDefaults.cardColors(
              containerColor = if (bookingActionIsError) EmergencyBg else SuccessLight
            ),
            modifier = Modifier
              .fillMaxWidth()
              .padding(bottom = 10.dp)
              .testTag(if (bookingActionIsError) "home_care_action_error_banner" else "home_care_action_success_banner")
          ) {
            Text(
              text = msg,
              fontSize = 11.sp,
              color = if (bookingActionIsError) EmergencyRed else SuccessGreen,
              fontWeight = FontWeight.Medium,
              modifier = Modifier.padding(10.dp)
            )
          }
        }

        when (val state = bookingsState) {
          is RemoteResourceState.OfflineLocalOnly -> {
            Column(modifier = Modifier.fillMaxWidth().testTag("home_care_offline_state")) {
              Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Filled.CloudOff, contentDescription = null, tint = WarningAmber, modifier = Modifier.size(20.dp))
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                  text = if (isHindi) "सर्वर बुकिंग ऑफ़लाइन है" else "Home-Care Server Booking Unavailable Offline",
                  fontWeight = FontWeight.Bold,
                  fontSize = 13.sp,
                  color = TextDark
                )
              }
              Spacer(modifier = Modifier.height(6.dp))
              Text(
                text = if (isHindi) state.noticeHi else state.noticeEn,
                fontSize = 11.sp,
                color = TextMuted,
                lineHeight = 16.sp
              )
            }
          }

          is RemoteResourceState.Loading -> {
            Row(
              modifier = Modifier.fillMaxWidth().padding(vertical = 12.dp).testTag("home_care_loading_state"),
              verticalAlignment = Alignment.CenterVertically,
              horizontalArrangement = Arrangement.Center
            ) {
              CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp, color = TealPrimary)
              Spacer(modifier = Modifier.width(10.dp))
              Text(
                text = if (isHindi) "होम-केयर बुकिंग लोड हो रही हैं..." else "Loading server-confirmed home-care bookings...",
                fontSize = 12.sp,
                color = TextMuted
              )
            }
          }

          is RemoteResourceState.Empty -> {
            Column(
              modifier = Modifier.fillMaxWidth().testTag("home_care_empty_state"),
              horizontalAlignment = Alignment.CenterHorizontally
            ) {
              Text(
                text = if (isHindi) state.messageHi else state.messageEn,
                fontSize = 12.sp,
                color = TextMuted
              )
              Spacer(modifier = Modifier.height(10.dp))
              Button(
                onClick = {
                  if (!isServerSessionActive) return@Button
                  bookingActionBanner = null
                  showCreateBookingDialog = true
                },
                enabled = isServerSessionActive,
                colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
                shape = RoundedCornerShape(8.dp),
                modifier = Modifier.fillMaxWidth().testTag("open_create_booking_dialog_btn")
              ) {
                Icon(Icons.Filled.MedicalServices, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(modifier = Modifier.width(6.dp))
                Text(if (isHindi) "नई होम-केयर बुकिंग का अनुरोध करें" else "Request Home-Care Nursing Visit", fontSize = 12.sp)
              }
            }
          }

          is RemoteResourceState.Success -> {
            Column(
              modifier = Modifier.fillMaxWidth().testTag("home_care_booking_list"),
              verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
              state.data.forEach { booking ->
                Card(
                  shape = RoundedCornerShape(10.dp),
                  colors = CardDefaults.cardColors(containerColor = SurfaceBackground),
                  modifier = Modifier.fillMaxWidth().testTag("booking_item_${booking.id}")
                ) {
                  Column(modifier = Modifier.padding(12.dp)) {
                    Row(
                      modifier = Modifier.fillMaxWidth(),
                      horizontalArrangement = Arrangement.SpaceBetween,
                      verticalAlignment = Alignment.CenterVertically
                    ) {
                      Text(
                        text = "${booking.bookingReference} • ${booking.serviceTypeLabel}",
                        fontWeight = FontWeight.Bold,
                        fontSize = 13.sp,
                        color = TextDark
                      )
                      StatusPill(
                        text = booking.statusLabel,
                        bg = if (booking.status == "CANCELLED") EmergencyBg else SuccessLight,
                        textColor = if (booking.status == "CANCELLED") EmergencyRed else SuccessGreen
                      )
                    }
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                      text = "${booking.serviceDate} • ${booking.shiftTypeLabel} (${booking.shiftDisplay.startTime} - ${booking.shiftDisplay.endTime})",
                      fontSize = 11.sp,
                      color = TextDark
                    )
                    Text(
                      text = "${booking.address.line}, ${booking.address.city} - ${booking.address.pincode}",
                      fontSize = 11.sp,
                      color = TextMuted
                    )
                    if (booking.isCancellable) {
                      Spacer(modifier = Modifier.height(8.dp))
                      OutlinedButton(
                        onClick = {
                          if (!isServerSessionActive) return@OutlinedButton
                          coroutineScope.launch {
                            isSubmittingBooking = true
                            val cancelRes = resolvedHomeCareRepository.cancelBooking(
                              bookingId = booking.id,
                              reason = "Cancelled by patient from Android app"
                            )
                            isSubmittingBooking = false
                            when (cancelRes) {
                              is BackendApiResult.Success -> {
                                bookingActionIsError = false
                                bookingActionBanner = if (isHindi) {
                                  "सर्वर द्वारा बुकिंग ${cancelRes.data.bookingReference} रद्द करने की पुष्टि की गई।"
                                } else {
                                  "Server confirmed cancellation of booking ${cancelRes.data.bookingReference}."
                                }
                                refreshBookingsOnly()
                              }
                              is BackendApiResult.Unauthorized -> {
                                bookingsState = RemoteResourceState.Unauthorized(cancelRes.messageEn, cancelRes.messageHi)
                                onSessionExpiredOrRevoked()
                              }
                              is BackendApiResult.ValidationError -> {
                                bookingActionIsError = true
                                bookingActionBanner = if (isHindi) cancelRes.messageHi else cancelRes.messageEn
                              }
                              is BackendApiResult.ApiError -> {
                                bookingActionIsError = true
                                bookingActionBanner = if (isHindi) cancelRes.messageHi else cancelRes.messageEn
                              }
                              is BackendApiResult.NetworkError -> {
                                bookingActionIsError = true
                                bookingActionBanner = if (isHindi) cancelRes.messageHi else cancelRes.messageEn
                              }
                              is BackendApiResult.OfflineMode -> {
                                bookingsState = RemoteResourceState.OfflineLocalOnly(cancelRes.messageEn, cancelRes.messageHi)
                              }
                            }
                          }
                        },
                        enabled = !isSubmittingBooking && isServerSessionActive,
                        modifier = Modifier.testTag("cancel_booking_btn_${booking.id}")
                      ) {
                        Text(if (isHindi) "बुकिंग रद्द करें" else "Cancel Booking", fontSize = 11.sp, color = EmergencyRed)
                      }
                    }
                  }
                }
              }

              Button(
                onClick = {
                  if (!isServerSessionActive) return@Button
                  bookingActionBanner = null
                  showCreateBookingDialog = true
                },
                enabled = isServerSessionActive,
                colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
                shape = RoundedCornerShape(8.dp),
                modifier = Modifier.fillMaxWidth().testTag("open_create_booking_dialog_btn")
              ) {
                Icon(Icons.Filled.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(modifier = Modifier.width(6.dp))
                Text(if (isHindi) "नई होम-केयर बुकिंग का अनुरोध करें" else "Request New Home-Care Visit", fontSize = 12.sp)
              }
            }
          }

          is RemoteResourceState.Unauthorized -> {
            Column(modifier = Modifier.fillMaxWidth().testTag("home_care_unauthorized_state")) {
              Text(
                text = if (isHindi) state.messageHi else state.messageEn,
                fontSize = 12.sp,
                color = EmergencyRed,
                fontWeight = FontWeight.Medium
              )
              Spacer(modifier = Modifier.height(8.dp))
              Button(
                onClick = onSessionExpiredOrRevoked,
                colors = ButtonDefaults.buttonColors(containerColor = EmergencyRed),
                modifier = Modifier.testTag("home_care_relogin_btn")
              ) {
                Text(if (isHindi) "पुनः लॉगिन करें" else "Sign In Again", fontSize = 12.sp)
              }
            }
          }

          is RemoteResourceState.ValidationError -> {
            Column(modifier = Modifier.fillMaxWidth().testTag("home_care_validation_error_banner")) {
              Text(
                text = if (isHindi) state.messageHi else state.messageEn,
                fontSize = 12.sp,
                color = EmergencyRed
              )
              Spacer(modifier = Modifier.height(8.dp))
              OutlinedButton(onClick = { refreshServerData() }) {
                Text(if (isHindi) "पुनः प्रयास करें" else "Retry", fontSize = 11.sp)
              }
            }
          }

          is RemoteResourceState.ServerError -> {
            Column(modifier = Modifier.fillMaxWidth().testTag("home_care_server_error_banner")) {
              Text(
                text = if (isHindi) state.messageHi else state.messageEn,
                fontSize = 12.sp,
                color = EmergencyRed
              )
              Spacer(modifier = Modifier.height(8.dp))
              OutlinedButton(
                onClick = { refreshServerData() },
                modifier = Modifier.testTag("retry_home_care_btn")
              ) {
                Text(if (isHindi) "पुनः प्रयास करें" else "Retry Server Request", fontSize = 11.sp)
              }
            }
          }

          is RemoteResourceState.Idle -> {
            OutlinedButton(
              onClick = { refreshServerData() },
              enabled = isServerSessionActive,
              modifier = Modifier.fillMaxWidth()
            ) {
              Text(if (isHindi) "बुकिंग लोड करें" else "Load Server Bookings", fontSize = 12.sp)
            }
          }
        }
      }
    }
  }

  if (showCreateBookingDialog) {
    var selectedServiceType by remember { mutableStateOf("STAFF_NURSE") }
    var selectedShiftType by remember { mutableStateOf("MORNING") }
    var serviceDate by remember { mutableStateOf("2026-11-01") }
    var addressLine by remember { mutableStateOf("") }
    var city by remember { mutableStateOf(localProfile?.city ?: "") }
    var stateName by remember { mutableStateOf("Rajasthan") }
    var pincode by remember { mutableStateOf(localProfile?.pincode ?: "") }
    var careRequirements by remember { mutableStateOf("") }

    AlertDialog(
      onDismissRequest = { if (!isSubmittingBooking) showCreateBookingDialog = false },
      title = {
        Text(
          text = if (isHindi) "होम-केयर नर्सिंग अनुरोध" else "Request Home-Care Nursing Visit",
          fontWeight = FontWeight.Bold,
          fontSize = 16.sp
        )
      },
      text = {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
          Text(
            text = if (isHindi)
              "सर्वर से पुष्टि मिलने के बाद ही बुकिंग संदर्भ (Booking Reference) जारी किया जाएगा।"
            else
              "A booking is confirmed only after the NityaAyu backend server validates and stores the request.",
            fontSize = 11.sp,
            color = TextMuted
          )
          Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            listOf("STAFF_NURSE", "GDA", "PHYSIOTHERAPY").forEach { svc ->
              FilterChip(
                selected = selectedServiceType == svc,
                onClick = { selectedServiceType = svc },
                label = { Text(svc, fontSize = 10.sp) }
              )
            }
          }
          Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            listOf("MORNING", "AFTERNOON", "NIGHT").forEach { shf ->
              FilterChip(
                selected = selectedShiftType == shf,
                onClick = { selectedShiftType = shf },
                label = { Text(shf, fontSize = 10.sp) }
              )
            }
          }
          OutlinedTextField(
            value = serviceDate,
            onValueChange = { serviceDate = it },
            label = { Text(if (isHindi) "तिथि (YYYY-MM-DD)" else "Service Date (YYYY-MM-DD)") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().testTag("booking_input_date")
          )
          OutlinedTextField(
            value = addressLine,
            onValueChange = { addressLine = it },
            label = { Text(if (isHindi) "पूरा पता (Address)" else "Street / Village Address") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().testTag("booking_input_address")
          )
          Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(
              value = city,
              onValueChange = { city = it },
              label = { Text(if (isHindi) "शहर" else "City") },
              singleLine = true,
              modifier = Modifier.weight(1f).testTag("booking_input_city")
            )
            OutlinedTextField(
              value = pincode,
              onValueChange = { pincode = it.filter { c -> c.isDigit() }.take(6) },
              label = { Text(if (isHindi) "पिनकोड" else "Pincode") },
              singleLine = true,
              modifier = Modifier.weight(1f).testTag("booking_input_pincode")
            )
          }
          OutlinedTextField(
            value = careRequirements,
            onValueChange = { careRequirements = it },
            label = { Text(if (isHindi) "देखभाल आवश्यकताएं" else "Care Requirements (Optional)") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().testTag("booking_input_requirements")
          )
        }
      },
      confirmButton = {
        Button(
          onClick = {
            if (!isServerSessionActive) {
              showCreateBookingDialog = false
              return@Button
            }
            coroutineScope.launch {
              isSubmittingBooking = true
              bookingActionBanner = null
              val req = CreateHomeCareBookingRequest(
                serviceType = selectedServiceType,
                shiftType = selectedShiftType,
                serviceDate = serviceDate,
                address = addressLine,
                city = city,
                state = stateName,
                pincode = pincode,
                careRequirements = careRequirements.takeIf { it.isNotBlank() }
              )
              val res = resolvedHomeCareRepository.createBooking(req)
              isSubmittingBooking = false
              when (res) {
                is BackendApiResult.Success -> {
                  bookingActionIsError = false
                  bookingActionBanner = if (isHindi) {
                    "सर्वर द्वारा बुकिंग की पुष्टि की गई: ${res.data.bookingReference}"
                  } else {
                    "Server confirmed booking: ${res.data.bookingReference} (${res.data.statusLabel})"
                  }
                  showCreateBookingDialog = false
                  refreshBookingsOnly()
                }
                is BackendApiResult.ValidationError -> {
                  bookingActionIsError = true
                  bookingActionBanner = if (isHindi) res.messageHi else res.messageEn
                }
                is BackendApiResult.Unauthorized -> {
                  showCreateBookingDialog = false
                  bookingsState = RemoteResourceState.Unauthorized(res.messageEn, res.messageHi)
                  onSessionExpiredOrRevoked()
                }
                is BackendApiResult.ApiError -> {
                  bookingActionIsError = true
                  bookingActionBanner = if (isHindi) res.messageHi else res.messageEn
                }
                is BackendApiResult.NetworkError -> {
                  bookingActionIsError = true
                  bookingActionBanner = if (isHindi) res.messageHi else res.messageEn
                }
                is BackendApiResult.OfflineMode -> {
                  showCreateBookingDialog = false
                  bookingsState = RemoteResourceState.OfflineLocalOnly(res.messageEn, res.messageHi)
                }
              }
            }
          },
          enabled = !isSubmittingBooking && isServerSessionActive,
          colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
          modifier = Modifier.testTag("submit_booking_btn")
        ) {
          Text(if (isHindi) "सर्वर पर भेजें" else "Submit to Server")
        }
      },
      dismissButton = {
        TextButton(
          onClick = { showCreateBookingDialog = false },
          enabled = !isSubmittingBooking
        ) {
          Text(if (isHindi) "रद्द करें" else "Cancel")
        }
      }
    )
  }
}
