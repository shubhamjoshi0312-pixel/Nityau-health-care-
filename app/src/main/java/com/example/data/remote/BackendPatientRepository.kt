package com.example.data.remote

import android.content.Context
import androidx.room.withTransaction
import com.example.data.local.NityaAyuDatabase
import com.example.data.local.dao.CareTaskDao
import com.example.data.local.dao.EmergencyContactDao
import com.example.data.local.dao.MedicineReminderDao
import com.example.data.local.dao.PatientLocalProfileDao
import com.example.data.local.dao.PregnancyProfileDao
import com.example.data.local.dao.PregnancyAppointmentDao
import com.example.data.local.dao.SelfReportedVitalDao
import com.example.data.local.dao.ShiftHandoverDao
import com.example.data.local.entity.PatientLocalProfileEntity
import com.example.notification.MedicineAlarmScheduler
import com.example.notification.PregnancyAppointmentAlarmScheduler
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

/**
 * Typed Android repository for NityaAyu patient profile and consent endpoints (`/api/v1/patient/...`).
 *
 * Security & Honesty Invariants:
 * 1. Never claims a profile or consent update succeeded on the server unless the backend returns
 *    a verified 200 response with the updated server record.
 * 2. Preserves the server-enforced `classification` (`PATIENT_REPORTED` vs `CLINICIAN_VERIFIED`)
 *    and never sends protected immutable fields (`userId`, `role`, `profileCompletionPercentage`).
 * 3. Enforces verified `SERVER_AUTHENTICATED` session state when coordinated with [BackendAuthRepository],
 *    blocks calls in `OFFLINE_UNVERIFIED` / `LOCAL_DEBUG_DEMO` / `GUEST_PREVIEW` / `UNAUTHENTICATED`,
 *    deduplicates concurrent profile requests per user, verifies `profile.userId == authenticatedUser.id`,
 *    cancels in-flight requests on logout/account-switch, and never stores clinical PHI (`bloodGroup`,
 *    `allergies`) in plaintext SQLite `patient_profiles`.
 */
class BackendPatientRepository(
  private val backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance,
  private val authRepository: BackendAuthRepository? = null,
  private val defaultDatabase: NityaAyuDatabase? = null,
  private val defaultProfileDao: PatientLocalProfileDao? = defaultDatabase?.patientLocalProfileDao(),
  private val defaultVitalDao: SelfReportedVitalDao? = defaultDatabase?.selfReportedVitalDao(),
  private val defaultReminderDao: MedicineReminderDao? = defaultDatabase?.medicineReminderDao(),
  private val defaultEmergencyContactDao: EmergencyContactDao? = defaultDatabase?.emergencyContactDao(),
  private val defaultCareTaskDao: CareTaskDao? = defaultDatabase?.careTaskDao(),
  private val defaultShiftHandoverDao: ShiftHandoverDao? = defaultDatabase?.shiftHandoverDao(),
  private val defaultPregnancyProfileDao: PregnancyProfileDao? = defaultDatabase?.pregnancyProfileDao(),
  private val defaultPregnancyAppointmentDao: PregnancyAppointmentDao? = defaultDatabase?.pregnancyAppointmentDao(),
  private val appContext: Context? = null,
  private val reminderAlarmCanceller: ((String) -> Unit)? = null
) {
  companion object {
    /**
     * Builds a strictly data-minimized [PatientLocalProfileEntity] for Room caching.
     *
     * Privacy & Data Minimization Invariant (FIND-CP4-002):
     * - Scopes `patientId` to `"server_patient_<authenticatedUserId>"`.
     * - Caches ONLY non-sensitive location summary fields (`city`, `pincode`, `isClinicianVerified`).
     * - Explicitly sets both `bloodGroup = ""` and `allergies = ""` in unencrypted SQLite so
     *   sensitive clinical PHI (`bloodGroup`, `allergies`, `conditions`, `surgeries`, `implants`,
     *   `alerts`, `emergencyContacts`) remains strictly in verified RAM [profileState] during the
     *   active authenticated session.
     */
    fun buildMinimalRoomCacheEntity(
      authenticatedUserId: String,
      remote: RemotePatientProfileDto,
      existingCreatedAt: Long? = null,
      nowEpochMs: Long = System.currentTimeMillis()
    ): PatientLocalProfileEntity {
      require(authenticatedUserId.isNotBlank()) { "authenticatedUserId must not be blank" }
      require(remote.userId == authenticatedUserId) {
        "Profile ownership mismatch: remote.userId does not match authenticatedUserId"
      }
      val scopedId = BackendAuthRepository.scopedServerPatientId(authenticatedUserId)
      return PatientLocalProfileEntity(
        patientId = scopedId,
        bloodGroup = "",
        allergies = "",
        city = remote.address.city.orEmpty(),
        pincode = remote.address.pincode.orEmpty(),
        isClinicianVerified = remote.importantMedicalInfo.classification == "CLINICIAN_VERIFIED",
        createdAt = existingCreatedAt ?: nowEpochMs,
        updatedAt = nowEpochMs
      )
    }

    fun parseProfileJson(json: JSONObject): RemotePatientProfileDto {
      val addrObj = json.optJSONObject("address")
      val address = RemotePatientAddressDto(
        line1 = addrObj?.optString("line1")?.takeIf { it.isNotBlank() && it != "null" },
        line2 = addrObj?.optString("line2")?.takeIf { it.isNotBlank() && it != "null" },
        city = addrObj?.optString("city")?.takeIf { it.isNotBlank() && it != "null" },
        state = addrObj?.optString("state")?.takeIf { it.isNotBlank() && it != "null" },
        pincode = addrObj?.optString("pincode")?.takeIf { it.isNotBlank() && it != "null" }
      )

      val contactsList = mutableListOf<RemoteEmergencyContactDto>()
      val contactsArr = json.optJSONArray("emergencyContacts")
      if (contactsArr != null) {
        for (i in 0 until contactsArr.length()) {
          val c = contactsArr.optJSONObject(i) ?: continue
          contactsList.add(
            RemoteEmergencyContactDto(
              name = c.optString("name", ""),
              relationship = c.optString("relationship", "Family"),
              mobile = c.optString("mobile", ""),
              priority = c.optInt("priority", i + 1),
              isActive = c.optBoolean("isActive", true)
            )
          )
        }
      }

      val allergiesList = mutableListOf<RemoteAllergyDto>()
      val allergiesArr = json.optJSONArray("allergies")
      if (allergiesArr != null) {
        for (i in 0 until allergiesArr.length()) {
          val a = allergiesArr.optJSONObject(i) ?: continue
          allergiesList.add(
            RemoteAllergyDto(
              allergen = a.optString("allergen", ""),
              severity = a.optString("severity", "MILD"),
              reaction = a.optString("reaction").takeIf { it.isNotBlank() && it != "null" },
              notes = a.optString("notes").takeIf { it.isNotBlank() && it != "null" }
            )
          )
        }
      }

      val medObj = json.optJSONObject("importantMedicalInfo")
      val medicalInfo = RemoteImportantMedicalInfoDto(
        conditions = parseStringArray(medObj?.optJSONArray("conditions")),
        surgeries = parseStringArray(medObj?.optJSONArray("surgeries")),
        implants = parseStringArray(medObj?.optJSONArray("implants")),
        alerts = parseStringArray(medObj?.optJSONArray("alerts")),
        classification = medObj?.optString("classification", "PATIENT_REPORTED") ?: "PATIENT_REPORTED"
      )

      return RemotePatientProfileDto(
        id = json.getString("id"),
        patientId = json.getString("patientId"),
        userId = json.getString("userId"),
        mobile = json.optString("mobile", ""),
        firstName = json.optString("firstName").takeIf { it.isNotBlank() && it != "null" },
        middleName = json.optString("middleName").takeIf { it.isNotBlank() && it != "null" },
        lastName = json.optString("lastName").takeIf { it.isNotBlank() && it != "null" },
        fullName = json.optString("fullName", ""),
        dateOfBirth = json.optString("dateOfBirth").takeIf { it.isNotBlank() && it != "null" },
        gender = json.optString("gender", "NOT_SPECIFIED"),
        bloodGroup = json.optString("bloodGroup", "NOT_SPECIFIED"),
        bloodGroupDisplay = json.optString("bloodGroupDisplay", "Not Specified"),
        profilePhotoUrl = json.optString("profilePhotoUrl").takeIf { it.isNotBlank() && it != "null" },
        address = address,
        emergencyContacts = contactsList,
        allergies = allergiesList,
        importantMedicalInfo = medicalInfo,
        preferredLanguage = json.optString("preferredLanguage", "hi"),
        profileCompletionPercentage = json.optInt("profileCompletionPercentage", 0),
        abhaLinked = json.optBoolean("abhaLinked", false),
        createdAt = json.optString("createdAt", ""),
        updatedAt = json.optString("updatedAt", "")
      )
    }

    fun parseCompletionJson(json: JSONObject): RemoteProfileCompletionDto {
      return RemoteProfileCompletionDto(
        percentage = json.optInt("percentage", 0),
        isComplete = json.optBoolean("isComplete", false),
        completedFields = parseStringArray(json.optJSONArray("completedFields")),
        missingFields = parseStringArray(json.optJSONArray("missingFields")),
        totalFieldsCount = json.optInt("totalFieldsCount", 8)
      )
    }

    fun parseConsentJson(json: JSONObject): RemotePatientConsentDto {
      return RemotePatientConsentDto(
        id = json.getString("id"),
        patientId = json.getString("patientId"),
        purpose = json.getString("purpose"),
        isGranted = json.getBoolean("isGranted"),
        consentVersion = json.optString("consentVersion", "1.0"),
        grantedAt = json.optString("grantedAt").takeIf { it.isNotBlank() && it != "null" },
        revokedAt = json.optString("revokedAt").takeIf { it.isNotBlank() && it != "null" },
        updatedAt = json.optString("updatedAt", "")
      )
    }

    private fun parseStringArray(arr: JSONArray?): List<String> {
      if (arr == null) return emptyList()
      val result = mutableListOf<String>()
      for (i in 0 until arr.length()) {
        val item = arr.optString(i)
        if (item.isNotBlank()) result.add(item)
      }
      return result
    }
  }

  private val profileCoordinationLock = Any()
  private var sessionGeneration: Long = 0L
  private var inFlightProfileRequest: CompletableDeferred<BackendApiResult<RemotePatientProfileDto>>? = null
  private var inFlightProfileOwnerId: String? = null
  private var inFlightHttpJob: Job? = null
  private var inFlightUpdateHttpJob: Job? = null
  private var lastAbortedUnauthorizedResult: BackendApiResult.Unauthorized? = null
  private val _profileState = MutableStateFlow<RemoteResourceState<RemotePatientProfileDto>>(RemoteResourceState.Idle)
  val profileState: StateFlow<RemoteResourceState<RemotePatientProfileDto>> = _profileState.asStateFlow()

  @Volatile
  var activeOwnerUserId: String? = null
    private set

  init {
    backendClient.addInternalSessionInvalidationObserver { event ->
      markSessionUnauthorized(
        messageEn = event.messageEn,
        messageHi = event.messageHi,
        errorCode = event.errorCode,
        reason = event.reason,
        requestId = event.requestId
      )
    }
    authRepository?.addSessionCleanupListener { _ ->
      if (authRepository.sessionState.value.appSessionState != AppSessionState.SESSION_EXPIRED) {
        clearProfileState()
      } else {
        synchronized(profileCoordinationLock) {
          sessionGeneration++
          activeOwnerUserId = null
          abortInFlightProfileRequestLocked(
            messageEn = "Session expired: in-flight profile request aborted.",
            messageHi = "सत्र समाप्त होने के कारण प्रोफ़ाइल अनुरोध निरस्त कर दिया गया。"
          )
        }
      }
    }
  }

  private fun abortInFlightProfileRequestLocked(
    messageEn: String = "Profile request cancelled because the active session changed or logged out.",
    messageHi: String = "सत्र लॉगआउट या बदलने के कारण प्रोफ़ाइल अनुरोध निरस्त कर दिया गया।",
    errorCode: String = BackendErrorCodes.UNAUTHORIZED,
    reason: SessionInvalidationReason = SessionInvalidationReason.UNAUTHORIZED,
    requestId: String? = null
  ) {
    val activeDeferred = inFlightProfileRequest
    val activeGetJob = inFlightHttpJob
    val activePatchJob = inFlightUpdateHttpJob
    inFlightProfileRequest = null
    inFlightProfileOwnerId = null
    inFlightHttpJob = null
    inFlightUpdateHttpJob = null

    val unauthResult = BackendApiResult.Unauthorized(
      code = errorCode,
      reason = reason,
      messageEn = messageEn,
      messageHi = messageHi,
      requestId = requestId
    )
    lastAbortedUnauthorizedResult = unauthResult

    val cancellationCause = CancellationException(messageEn)
    activeGetJob?.cancel(cancellationCause)
    activePatchJob?.cancel(cancellationCause)

    if (activeDeferred != null && activeDeferred.isActive) {
      activeDeferred.complete(unauthResult)
    }
  }

  fun markSessionUnauthorized(
    messageEn: String,
    messageHi: String,
    errorCode: String = BackendErrorCodes.UNAUTHORIZED,
    reason: SessionInvalidationReason = SessionInvalidationReason.UNAUTHORIZED,
    requestId: String? = null
  ) {
    synchronized(profileCoordinationLock) {
      sessionGeneration++
      activeOwnerUserId = null
      abortInFlightProfileRequestLocked(
        messageEn = messageEn,
        messageHi = messageHi,
        errorCode = errorCode,
        reason = reason,
        requestId = requestId
      )
      _profileState.value = RemoteResourceState.Unauthorized(
        messageEn = messageEn,
        messageHi = messageHi
      )
    }
  }

  fun clearProfileState() {
    synchronized(profileCoordinationLock) {
      sessionGeneration++
      activeOwnerUserId = null
      abortInFlightProfileRequestLocked()
      _profileState.value = RemoteResourceState.Idle
    }
  }

  private fun isLiveSessionValidForUser(userId: String): Boolean {
    if (userId.isBlank()) return false
    val repo = authRepository ?: return backendClient.hasActiveSessionToken() || !backendClient.isBackendConfigured
    if (!repo.isServerAuthenticated()) return false
    val liveUser = repo.sessionState.value.user ?: return false
    return liveUser.id == userId
  }

  suspend fun syncMinimalProfileToRoom(
    profileDao: PatientLocalProfileDao,
    authenticatedUserId: String,
    remote: RemotePatientProfileDto
  ): Boolean {
    if (authenticatedUserId.isBlank() || remote.userId != authenticatedUserId) {
      return false
    }
    if (!isLiveSessionValidForUser(authenticatedUserId)) {
      return false
    }
    if (activeOwnerUserId != null && activeOwnerUserId != authenticatedUserId) {
      return false
    }
    val scopedId = BackendAuthRepository.scopedServerPatientId(authenticatedUserId)
    val existing = profileDao.getProfileForPatientOnce(scopedId)
    if (!isLiveSessionValidForUser(authenticatedUserId)) {
      return false
    }
    val entity = buildMinimalRoomCacheEntity(
      authenticatedUserId = authenticatedUserId,
      remote = remote,
      existingCreatedAt = existing?.createdAt
    )
    profileDao.upsert(entity)
    return true
  }

  /**
   * Clears in-memory profile state (cancelling any in-flight GET/PATCH profile requests) and
   * atomically wipes all 7 patient-scoped Room tables (`patient_profiles`, `self_reported_vitals`,
   * `medicine_reminders`, `emergency_contacts`, `care_tasks`, and `shift_handovers`) plus
   * scheduled OS `AlarmManager` medicine reminders for the exact [previousUserId].
   *
   * Security Invariants (FIND-CP4-002):
   * - Uses ONLY exact `WHERE patient_id = :patientId` (`"server_patient_<previousUserId>"`) queries.
   * - Never uses `LIKE 'server_patient_%'` wildcard deletion.
   * - If [previousUserId] is null or blank (e.g., entering Guest Preview or Debug Sandbox from an
   *   unauthenticated screen, or when no prior session identity exists), clears in-memory state only
   *   and performs NO broad database deletion so other patients' local records remain untouched.
   * - Executes all 8 DAO deletions inside a single `database.withTransaction { ... }` block so any
   *   failure rolls back atomically without leaving partial state.
   * - Queries the patient's medicine reminder IDs before deletion and cancels their scheduled OS
   *   `AlarmManager` `PendingIntent`s via [MedicineAlarmScheduler.cancelReminder].
   */
  suspend fun clearPatientSessionAndRoomCache(
    profileDao: PatientLocalProfileDao? = defaultProfileDao,
    previousUserId: String? = null,
    vitalDao: SelfReportedVitalDao? = defaultVitalDao,
    reminderDao: MedicineReminderDao? = defaultReminderDao,
    emergencyContactDao: EmergencyContactDao? = defaultEmergencyContactDao,
    careTaskDao: CareTaskDao? = defaultCareTaskDao,
    shiftHandoverDao: ShiftHandoverDao? = defaultShiftHandoverDao,
    database: NityaAyuDatabase? = defaultDatabase,
    context: Context? = appContext,
    alarmCanceller: ((String) -> Unit)? = reminderAlarmCanceller,
    preserveUnauthorizedState: Boolean = false,
    pregnancyProfileDao: PregnancyProfileDao? = defaultPregnancyProfileDao,
    pregnancyAppointmentDao: PregnancyAppointmentDao? = defaultPregnancyAppointmentDao
  ) {
    if (preserveUnauthorizedState) {
      synchronized(profileCoordinationLock) {
        sessionGeneration++
        activeOwnerUserId = null
        abortInFlightProfileRequestLocked()
        if (_profileState.value !is RemoteResourceState.Unauthorized) {
          _profileState.value = RemoteResourceState.Idle
        }
      }
    } else {
      clearProfileState()
    }

    val cleanPreviousUserId = previousUserId?.trim().orEmpty()
    if (cleanPreviousUserId.isEmpty()) {
      // Safe fail-closed policy (FIND-CP4-002): never perform a wildcard/broad DELETE across other
      // patients' records when no specific previousUserId identity is present.
      return
    }

    val scopedId = BackendAuthRepository.scopedServerPatientId(cleanPreviousUserId)

    // Strict fail-closed transaction: all patient-scoped DAOs, including pregnancy history,
    // and the Room database MUST be available before any deletion starts. Partial deletion is forbidden.
    val nonNullDb = checkNotNull(database) {
      "FIND-CP4-002: NityaAyuDatabase must not be null during atomic 8-DAO session cleanup"
    }
    val nonNullProfileDao = checkNotNull(profileDao) {
      "FIND-CP4-002: PatientLocalProfileDao must not be null during atomic 8-DAO session cleanup"
    }
    val nonNullVitalDao = checkNotNull(vitalDao) {
      "FIND-CP4-002: SelfReportedVitalDao must not be null during atomic 8-DAO session cleanup"
    }
    val nonNullReminderDao = checkNotNull(reminderDao) {
      "FIND-CP4-002: MedicineReminderDao must not be null during atomic 8-DAO session cleanup"
    }
    val nonNullContactDao = checkNotNull(emergencyContactDao) {
      "FIND-CP4-002: EmergencyContactDao must not be null during atomic 8-DAO session cleanup"
    }
    val nonNullCareTaskDao = checkNotNull(careTaskDao) {
      "FIND-CP4-002: CareTaskDao must not be null during atomic 8-DAO session cleanup"
    }
    val nonNullHandoverDao = checkNotNull(shiftHandoverDao) {
      "FIND-CP4-002: ShiftHandoverDao must not be null during atomic patient session cleanup"
    }
    val nonNullPregnancyDao = checkNotNull(pregnancyProfileDao) {
      "PregnancyProfileDao must not be null during atomic patient session cleanup"
    }
    val nonNullAppointmentDao = checkNotNull(pregnancyAppointmentDao) {
      "PregnancyAppointmentDao must not be null during atomic patient session cleanup"
    }

    val alarmIdsToCancel = nonNullDb.withTransaction {
      val reminderIds = nonNullReminderDao.getReminderIdsForPatient(scopedId)
      val appointmentIds = nonNullAppointmentDao.getAppointmentIdsForPatient(scopedId)
      nonNullProfileDao.deleteForPatient(scopedId)
      nonNullVitalDao.deleteAllForPatient(scopedId)
      nonNullReminderDao.deleteAllForPatient(scopedId)
      nonNullContactDao.deleteAllForPatient(scopedId)
      nonNullCareTaskDao.deleteAllForPatient(scopedId)
      nonNullHandoverDao.deleteAllForPatient(scopedId)
      nonNullPregnancyDao.deleteAllForPatient(scopedId)
      nonNullPregnancyDao.deleteAllHistoryForPatient(scopedId)
      nonNullAppointmentDao.deleteAllForPatient(scopedId)
      Pair(reminderIds, appointmentIds)
    }

    // Disarm scheduled OS AlarmManager PendingIntents ONLY after the Room transaction has committed,
    // so a rolled-back transaction never leaves existing reminder records without their scheduled alarms.
    for (reminderId in alarmIdsToCancel.first) {
      if (reminderId.isNotBlank()) {
        if (context != null) {
          runCatching { MedicineAlarmScheduler.cancelReminder(context, reminderId) }
        }
        if (alarmCanceller != null) {
          runCatching { alarmCanceller(reminderId) }
        }
      }
    }
    for (appointmentId in alarmIdsToCancel.second) {
      if (appointmentId.isNotBlank() && context != null) {
        runCatching { PregnancyAppointmentAlarmScheduler.cancel(context, appointmentId) }
      }
    }
  }

  private fun checkProtectedSessionGuard(): BackendApiResult<Nothing>? {
    val repo = authRepository
    if (repo != null) {
      val currentSession = repo.sessionState.value
      if (currentSession.appSessionState == AppSessionState.OFFLINE_UNVERIFIED) {
        return BackendApiResult.OfflineMode(
          messageEn = "Offline unverified session: Server verification is required before loading or modifying patient profile data.",
          messageHi = "ऑफ़लाइन असत्यापित सत्र: प्रोफ़ाइल डेटा लोड या अपडेट करने से पहले सर्वर सत्यापन आवश्यक है।"
        )
      }
      if (!repo.isServerAuthenticated()) {
        return BackendApiResult.Unauthorized(
          code = BackendErrorCodes.UNAUTHORIZED,
          reason = SessionInvalidationReason.UNAUTHORIZED,
          messageEn = "Verified server session required for patient profile API.",
          messageHi = "मरीज प्रोफ़ाइल API के लिए सत्यापित सर्वर सत्र आवश्यक है।"
        )
      }
    } else if (!backendClient.hasActiveSessionToken() && backendClient.isBackendConfigured) {
      return BackendApiResult.Unauthorized(
        code = BackendErrorCodes.UNAUTHORIZED,
        reason = SessionInvalidationReason.UNAUTHORIZED,
        messageEn = "Please sign in with your AYUVDWAR account to access patient profile.",
        messageHi = "कृपया मरीज प्रोफ़ाइल देखने के लिए अपने आयुव्द्वार खाते से लॉगिन करें।"
      )
    }
    return null
  }

  suspend fun loadAuthenticatedPatientProfile(
    expectedUser: RemoteAuthenticatedUser? = authRepository?.sessionState?.value?.user,
    profileDao: PatientLocalProfileDao? = defaultProfileDao
  ): BackendApiResult<RemotePatientProfileDto> {
    val result = getProfileInternal(expectedUser = expectedUser)
    val resolvedProfileDao = profileDao ?: defaultProfileDao
    if (result is BackendApiResult.Success && resolvedProfileDao != null) {
      val ownerId = expectedUser?.id ?: result.data.userId
      if (isLiveSessionValidForUser(ownerId) && activeOwnerUserId == ownerId) {
        syncMinimalProfileToRoom(
          profileDao = resolvedProfileDao,
          authenticatedUserId = ownerId,
          remote = result.data
        )
      }
    }
    return result
  }

  suspend fun getProfile(): BackendApiResult<RemotePatientProfileDto> {
    return getProfileInternal(expectedUser = authRepository?.sessionState?.value?.user)
  }

  private suspend fun getProfileInternal(
    expectedUser: RemoteAuthenticatedUser?
  ): BackendApiResult<RemotePatientProfileDto> {
    checkProtectedSessionGuard()?.let { blocked ->
      synchronized(profileCoordinationLock) {
        activeOwnerUserId = null
        _profileState.value = when (blocked) {
          is BackendApiResult.OfflineMode -> RemoteResourceState.OfflineLocalOnly(blocked.messageEn, blocked.messageHi)
          is BackendApiResult.Unauthorized -> RemoteResourceState.Unauthorized(blocked.messageEn, blocked.messageHi)
          else -> RemoteResourceState.ServerError(
            code = BackendErrorCodes.UNAUTHORIZED,
            isTimeout = false,
            messageEn = "Verified server session required.",
            messageHi = "सत्यापित सर्वर सत्र आवश्यक है।"
          )
        }
      }
      return blocked
    }

    val capturedExpectedUser = expectedUser ?: authRepository?.sessionState?.value?.user ?: backendClient.getAuthenticatedSessionUser()
    val requestedOwnerId = capturedExpectedUser?.id
    val callerJob = currentCoroutineContext()[Job]
    val existingDeferred: CompletableDeferred<BackendApiResult<RemotePatientProfileDto>>?
    val ownDeferred: CompletableDeferred<BackendApiResult<RemotePatientProfileDto>>?
    val requestHttpJob: Job?
    val capturedGeneration: Long

    synchronized(profileCoordinationLock) {
      val current = inFlightProfileRequest
      if (current != null && current.isActive && inFlightProfileOwnerId == requestedOwnerId) {
        existingDeferred = current
        ownDeferred = null
        requestHttpJob = null
        capturedGeneration = sessionGeneration
      } else {
        if (current != null && current.isActive && inFlightProfileOwnerId != requestedOwnerId) {
          sessionGeneration++
          abortInFlightProfileRequestLocked(
            messageEn = "Profile request superseded by account switch.",
            messageHi = "खाता बदलने के कारण पिछला प्रोफ़ाइल अनुरोध निरस्त कर दिया गया।"
          )
        }
        existingDeferred = null
        val created = CompletableDeferred<BackendApiResult<RemotePatientProfileDto>>()
        val createdJob = Job(callerJob)
        inFlightProfileRequest = created
        inFlightProfileOwnerId = requestedOwnerId
        inFlightHttpJob = createdJob
        ownDeferred = created
        requestHttpJob = createdJob
        capturedGeneration = sessionGeneration
        _profileState.value = RemoteResourceState.Loading
      }
    }

    if (existingDeferred != null) {
      return existingDeferred.await()
    }

    val deferred = checkNotNull(ownDeferred)
    val activeHttpJob = checkNotNull(requestHttpJob)

    return try {
      val rawResult = withContext(activeHttpJob) {
        backendClient.executeJsonRequest(
          method = "GET",
          path = "/api/v1/patient/profile",
          requiresAuth = true,
          responseParser = ::parseProfileJson
        )
      }
      val finalResult = validateAndApplyProfileResult(
        result = rawResult,
        expectedUser = capturedExpectedUser,
        requestGeneration = capturedGeneration,
        expectedUserId = requestedOwnerId
      )
      deferred.complete(finalResult)
      finalResult
    } catch (cancelEx: CancellationException) {
      // Distinguish external caller coroutine cancellation from session-change/logout abort of activeHttpJob:
      // - If the caller's own coroutine was cancelled, ensureActive() immediately rethrows CancellationException.
      // - If only activeHttpJob was cancelled by abortInFlightProfileRequestLocked() on logout/account-switch/401,
      //   return the recorded Unauthorized result without turning cancellation into NetworkError or mutating the new session's state.
      currentCoroutineContext().ensureActive()
      val abortedResult = synchronized(profileCoordinationLock) {
        if (sessionGeneration == capturedGeneration && _profileState.value is RemoteResourceState.Loading) {
          _profileState.value = RemoteResourceState.Idle
        }
        lastAbortedUnauthorizedResult
      } ?: BackendApiResult.Unauthorized(
        code = BackendErrorCodes.UNAUTHORIZED,
        reason = SessionInvalidationReason.UNAUTHORIZED,
        messageEn = "Profile request cancelled because the active session changed or logged out.",
        messageHi = "सत्र लॉगआउट या बदलने के कारण प्रोफ़ाइल अनुरोध निरस्त कर दिया गया।"
      )
      deferred.complete(abortedResult)
      abortedResult
    } catch (t: Throwable) {
      deferred.completeExceptionally(t)
      throw t
    } finally {
      activeHttpJob.cancel()
      synchronized(profileCoordinationLock) {
        if (inFlightProfileRequest === deferred) {
          inFlightProfileRequest = null
          inFlightProfileOwnerId = null
        }
        if (inFlightHttpJob === activeHttpJob) {
          inFlightHttpJob = null
        }
      }
    }
  }

  private fun validateAndApplyProfileResult(
    result: BackendApiResult<RemotePatientProfileDto>,
    expectedUser: RemoteAuthenticatedUser?,
    requestGeneration: Long,
    expectedUserId: String? = expectedUser?.id
  ): BackendApiResult<RemotePatientProfileDto> {
    synchronized(profileCoordinationLock) {
      // 1. Strict Generation Guard (FIND-CP4-005):
      // Must be evaluated FIRST before any Success, Unauthorized, ValidationError, ApiError, or NetworkError
      // handling so a stale response from Patient A never mutates Patient B's activeOwnerUserId or _profileState.
      if (sessionGeneration != requestGeneration) {
        if (result is BackendApiResult.Unauthorized) {
          return result
        }
        return lastAbortedUnauthorizedResult ?: BackendApiResult.Unauthorized(
          code = BackendErrorCodes.UNAUTHORIZED,
          reason = SessionInvalidationReason.UNAUTHORIZED,
          messageEn = "Stale profile response ignored because the session state changed.",
          messageHi = "सत्र बदलने के कारण पुराना प्रोफ़ाइल उत्तर अस्वीकार कर दिया गया।"
        )
      }

      // 2. Live Session & Expected Owner Guard (FIND-CP4-005):
      val liveSessionUser = authRepository?.sessionState?.value?.user
      if (authRepository != null) {
        if (!authRepository.isServerAuthenticated() || liveSessionUser == null) {
          activeOwnerUserId = null
          if (_profileState.value is RemoteResourceState.Loading) {
            _profileState.value = RemoteResourceState.Idle
          }
          return BackendApiResult.Unauthorized(
            code = BackendErrorCodes.UNAUTHORIZED,
            reason = SessionInvalidationReason.UNAUTHORIZED,
            messageEn = "Session is no longer authenticated; profile response ignored.",
            messageHi = "सत्र अब प्रमाणित नहीं है; प्रोफ़ाइल उत्तर अस्वीकार कर दिया गया।"
          )
        }
        if (!expectedUserId.isNullOrBlank() && liveSessionUser.id != expectedUserId) {
          return BackendApiResult.Unauthorized(
            code = BackendErrorCodes.UNAUTHORIZED,
            reason = SessionInvalidationReason.UNAUTHORIZED,
            messageEn = "Active account switched; stale profile response for previous user ignored.",
            messageHi = "सक्रिय खाता बदल गया है; पिछले उपयोगकर्ता का प्रोफ़ाइल उत्तर अस्वीकार किया गया।"
          )
        }
      } else {
        val currentClientUser = backendClient.getAuthenticatedSessionUser()
        if (!expectedUserId.isNullOrBlank() && currentClientUser != null && currentClientUser.id != expectedUserId) {
          return BackendApiResult.Unauthorized(
            code = BackendErrorCodes.UNAUTHORIZED,
            reason = SessionInvalidationReason.UNAUTHORIZED,
            messageEn = "Active account switched; stale profile response for previous user ignored.",
            messageHi = "सक्रिय खाता बदल गया है; पिछले उपयोगकर्ता का प्रोफ़ाइल उत्तर अस्वीकार किया गया।"
          )
        }
        if (!expectedUserId.isNullOrBlank() && activeOwnerUserId != null && activeOwnerUserId != expectedUserId) {
          return BackendApiResult.Unauthorized(
            code = BackendErrorCodes.UNAUTHORIZED,
            reason = SessionInvalidationReason.UNAUTHORIZED,
            messageEn = "Active profile owner switched; stale profile response for previous user ignored.",
            messageHi = "सक्रिय प्रोफ़ाइल उपयोगकर्ता बदल गया है; पुराना प्रोफ़ाइल उत्तर अस्वीकार किया गया।"
          )
        }
      }

      if (result is BackendApiResult.Unauthorized) {
        activeOwnerUserId = null
        _profileState.value = RemoteResourceState.Unauthorized(result.messageEn, result.messageHi)
        return result
      }

      val resolvedExpectedUser = liveSessionUser ?: expectedUser
      return when (result) {
        is BackendApiResult.Success -> {
          val profile = result.data
          if (resolvedExpectedUser != null && profile.userId != resolvedExpectedUser.id) {
            val msgEn = "Security verification failed: Profile userId does not match the authenticated session user."
            val msgHi = "सुरक्षा सत्यापन विफल: प्रोफ़ाइल userId प्रमाणित सत्र उपयोगकर्ता से मेल नहीं खाता।"
            activeOwnerUserId = null
            _profileState.value = RemoteResourceState.ServerError(
              code = BackendErrorCodes.INSUFFICIENT_PERMISSIONS,
              isTimeout = false,
              messageEn = msgEn,
              messageHi = msgHi
            )
            return BackendApiResult.ApiError(
              statusCode = 403,
              code = BackendErrorCodes.INSUFFICIENT_PERMISSIONS,
              messageEn = msgEn,
              messageHi = msgHi,
              requestId = result.requestId
            )
          }
          if (!expectedUserId.isNullOrBlank() && profile.userId != expectedUserId) {
            val msgEn = "Security verification failed: Profile userId does not match the requested user."
            val msgHi = "सुरक्षा सत्यापन विफल: प्रोफ़ाइल userId अनुरोधित उपयोगकर्ता से मेल नहीं खाता।"
            activeOwnerUserId = null
            _profileState.value = RemoteResourceState.ServerError(
              code = BackendErrorCodes.INSUFFICIENT_PERMISSIONS,
              isTimeout = false,
              messageEn = msgEn,
              messageHi = msgHi
            )
            return BackendApiResult.ApiError(
              statusCode = 403,
              code = BackendErrorCodes.INSUFFICIENT_PERMISSIONS,
              messageEn = msgEn,
              messageHi = msgHi,
              requestId = result.requestId
            )
          }
          activeOwnerUserId = profile.userId
          _profileState.value = RemoteResourceState.Success(
            data = profile,
            requestId = result.requestId
          )
          result
        }
        is BackendApiResult.OfflineMode -> {
          activeOwnerUserId = null
          _profileState.value = RemoteResourceState.OfflineLocalOnly(result.messageEn, result.messageHi)
          result
        }
        is BackendApiResult.Unauthorized -> {
          activeOwnerUserId = null
          _profileState.value = RemoteResourceState.Unauthorized(result.messageEn, result.messageHi)
          result
        }
        is BackendApiResult.ValidationError -> {
          activeOwnerUserId = null
          _profileState.value = RemoteResourceState.ValidationError(
            messageEn = result.messageEn,
            messageHi = result.messageHi,
            issues = result.fieldIssues
          )
          result
        }
        is BackendApiResult.ApiError -> {
          activeOwnerUserId = null
          _profileState.value = RemoteResourceState.ServerError(
            code = result.code,
            isTimeout = false,
            messageEn = result.messageEn,
            messageHi = result.messageHi
          )
          result
        }
        is BackendApiResult.NetworkError -> {
          activeOwnerUserId = null
          _profileState.value = RemoteResourceState.ServerError(
            code = if (result.isTimeout) "NETWORK_TIMEOUT" else "NETWORK_UNAVAILABLE",
            isTimeout = result.isTimeout,
            messageEn = result.messageEn,
            messageHi = result.messageHi
          )
          result
        }
      }
    }
  }

  suspend fun updateProfile(
    request: UpdatePatientProfileRequest,
    expectedUser: RemoteAuthenticatedUser? = null,
    profileDao: PatientLocalProfileDao? = defaultProfileDao
  ): BackendApiResult<RemotePatientProfileDto> {
    checkProtectedSessionGuard()?.let { blocked ->
      synchronized(profileCoordinationLock) {
        if (blocked is BackendApiResult.Unauthorized) {
          activeOwnerUserId = null
          _profileState.value = RemoteResourceState.Unauthorized(blocked.messageEn, blocked.messageHi)
        }
      }
      return blocked
    }

    // FIND-CP4-005: Capture expectedUser, expectedUserId, and sessionGeneration BEFORE starting HTTP PATCH
    // and bind the PATCH call to inFlightUpdateHttpJob so logout or account switch cancels it immediately
    // and prevents any stale response (200, 422, 500, or NetworkError) from affecting another patient.
    val callerJob = currentCoroutineContext()[Job]
    val capturedExpectedUser: RemoteAuthenticatedUser?
    val capturedExpectedUserId: String?
    val capturedGeneration: Long
    val patchHttpJob: Job

    synchronized(profileCoordinationLock) {
      capturedExpectedUser =
        expectedUser
          ?: authRepository?.sessionState?.value?.user
          ?: backendClient.getAuthenticatedSessionUser()
      capturedExpectedUserId = capturedExpectedUser?.id ?: activeOwnerUserId
      capturedGeneration = sessionGeneration
      inFlightUpdateHttpJob?.cancel(
        CancellationException("Superseded by a newer profile update request.")
      )
      patchHttpJob = Job(callerJob)
      inFlightUpdateHttpJob = patchHttpJob
    }

    val body = JSONObject().apply {
      request.firstName?.let { put("firstName", it) }
      request.middleName?.let { put("middleName", it) }
      request.lastName?.let { put("lastName", it) }
      request.dateOfBirth?.let { put("dateOfBirth", it) }
      request.gender?.let { put("gender", it) }
      request.bloodGroup?.takeIf { it.isNotBlank() }?.let { put("bloodGroup", it) }
      request.addressLine1?.let { put("addressLine1", it) }
      request.addressLine2?.let { put("addressLine2", it) }
      request.city?.takeIf { it.isNotBlank() }?.let { put("city", it) }
      request.state?.takeIf { it.isNotBlank() }?.let { put("state", it) }
      request.pincode?.takeIf { it.isNotBlank() }?.let { put("pincode", it) }
      request.preferredLanguage?.takeIf { it.isNotBlank() }?.let { put("preferredLanguage", it) }

      request.emergencyContacts?.let { contacts ->
        val arr = JSONArray()
        contacts.forEach { c ->
          arr.put(
            JSONObject().apply {
              put("name", c.name)
              put("relationship", c.relationship)
              put("mobile", c.mobile)
              put("priority", c.priority)
              put("isActive", c.isActive)
            }
          )
        }
        put("emergencyContacts", arr)
      }

      request.allergies?.let { allergies ->
        val arr = JSONArray()
        allergies.forEach { a ->
          arr.put(
            JSONObject().apply {
              put("allergen", a.allergen)
              put("severity", a.severity)
              a.reaction?.let { put("reaction", it) }
              a.notes?.let { put("notes", it) }
            }
          )
        }
        put("allergies", arr)
      }
    }

    return try {
      val rawResult = withContext(patchHttpJob) {
        backendClient.executeJsonRequest(
          method = "PATCH",
          path = "/api/v1/patient/profile",
          requiresAuth = true,
          requestBodyJson = body,
          responseParser = ::parseProfileJson
        )
      }
      val validatedResult = validateAndApplyProfileResult(
        result = rawResult,
        expectedUser = capturedExpectedUser,
        requestGeneration = capturedGeneration,
        expectedUserId = capturedExpectedUserId
      )
      val resolvedProfileDao = profileDao ?: defaultProfileDao ?: defaultDatabase?.patientLocalProfileDao()
      if (validatedResult is BackendApiResult.Success && resolvedProfileDao != null) {
        val ownerId = capturedExpectedUserId ?: validatedResult.data.userId
        val generationStillCurrent = synchronized(profileCoordinationLock) {
          sessionGeneration == capturedGeneration && activeOwnerUserId == ownerId
        }
        if (generationStillCurrent && isLiveSessionValidForUser(ownerId)) {
          syncMinimalProfileToRoom(
            profileDao = resolvedProfileDao,
            authenticatedUserId = ownerId,
            remote = validatedResult.data
          )
        }
      }
      validatedResult
    } catch (cancelEx: CancellationException) {
      currentCoroutineContext().ensureActive()
      BackendApiResult.Unauthorized(
        code = BackendErrorCodes.UNAUTHORIZED,
        reason = SessionInvalidationReason.UNAUTHORIZED,
        messageEn = "Profile update cancelled because the active session changed or logged out.",
        messageHi = "सत्र लॉगआउट या बदलने के कारण प्रोफ़ाइल अपडेट निरस्त कर दिया गया।"
      )
    } finally {
      patchHttpJob.cancel()
      synchronized(profileCoordinationLock) {
        if (inFlightUpdateHttpJob === patchHttpJob) {
          inFlightUpdateHttpJob = null
        }
      }
    }
  }

  suspend fun getProfileCompletion(): BackendApiResult<RemoteProfileCompletionDto> {
    checkProtectedSessionGuard()?.let { return it }
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/patient/profile/completion",
      requiresAuth = true,
      responseParser = ::parseCompletionJson
    )
  }

  suspend fun listConsents(): BackendApiResult<List<RemotePatientConsentDto>> {
    checkProtectedSessionGuard()?.let { return it }
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/patient/consents",
      requiresAuth = true,
      responseParser = { json ->
        val arr = json.optJSONArray("items") ?: JSONArray()
        val list = mutableListOf<RemotePatientConsentDto>()
        for (i in 0 until arr.length()) {
          val obj = arr.optJSONObject(i) ?: continue
          list.add(parseConsentJson(obj))
        }
        list
      }
    )
  }

  suspend fun upsertConsent(request: UpdatePatientConsentRequest): BackendApiResult<RemotePatientConsentDto> {
    checkProtectedSessionGuard()?.let { return it }
    val body = JSONObject().apply {
      put("purpose", request.purpose)
      put("isGranted", request.isGranted)
      request.consentVersion?.let { put("consentVersion", it) }
    }

    return backendClient.executeJsonRequest(
      method = "PUT",
      path = "/api/v1/patient/consents",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = ::parseConsentJson
    )
  }
}
