package com.example.data.remote

/**
 * Standardized backend error codes aligned with `backend/src/common/errors/error-codes.ts`.
 */
object BackendErrorCodes {
  const val UNAUTHORIZED = "UNAUTHORIZED"
  const val INVALID_CREDENTIALS = "INVALID_CREDENTIALS"
  const val TOKEN_EXPIRED = "TOKEN_EXPIRED"
  const val INVALID_TOKEN = "INVALID_TOKEN"
  const val INSUFFICIENT_PERMISSIONS = "INSUFFICIENT_PERMISSIONS"
  const val RESOURCE_NOT_FOUND = "RESOURCE_NOT_FOUND"
  const val CONFLICT = "CONFLICT"
  const val DUPLICATE_MOBILE = "DUPLICATE_MOBILE"
  const val VALIDATION_ERROR = "VALIDATION_ERROR"
  const val RATE_LIMIT_EXCEEDED = "RATE_LIMIT_EXCEEDED"
  const val RATE_LIMITED = "RATE_LIMITED"
  const val INTERNAL_ERROR = "INTERNAL_ERROR"
  const val SERVICE_UNAVAILABLE = "SERVICE_UNAVAILABLE"
  const val NETWORK_TIMEOUT = "NETWORK_TIMEOUT"
  const val NETWORK_UNREACHABLE = "NETWORK_UNREACHABLE"
  const val OFFLINE_MODE = "OFFLINE_MODE"
  const val UNVERIFIED_HOST_BLOCKED = "UNVERIFIED_HOST_BLOCKED"
}

enum class SessionInvalidationReason {
  EXPIRED,
  REVOKED_OR_INVALID,
  UNAUTHORIZED,
  USER_LOGOUT
}

data class SessionInvalidationEvent(
  val reason: SessionInvalidationReason,
  val errorCode: String,
  val messageEn: String,
  val messageHi: String,
  val requestId: String? = null
)

/**
 * Distinguish how a user session was established and whether data is local-only or server-synchronized.
 */
enum class SessionSyncOrigin {
  LOCAL_OFFLINE_DEV,
  LOCAL_DEBUG_DEMO,
  SERVER_AUTHENTICATED
}

/**
 * Typed result envelope for all NityaAyu backend API operations.
 * Never logs or exposes passwords, bearer tokens, OTPs, or raw clinical payloads.
 */
sealed class BackendApiResult<out T> {
  data class Success<T>(
    val data: T,
    val statusCode: Int,
    val requestId: String,
    val timestamp: String? = null
  ) : BackendApiResult<T>()

  data class OfflineMode(
    val messageEn: String,
    val messageHi: String
  ) : BackendApiResult<Nothing>()

  data class Unauthorized(
    val code: String,
    val reason: SessionInvalidationReason,
    val messageEn: String,
    val messageHi: String,
    val requestId: String? = null
  ) : BackendApiResult<Nothing>()

  data class ValidationError(
    val messageEn: String,
    val messageHi: String,
    val fieldIssues: List<String> = emptyList(),
    val requestId: String? = null
  ) : BackendApiResult<Nothing>()

  data class ApiError(
    val statusCode: Int,
    val code: String,
    val messageEn: String,
    val messageHi: String,
    val requestId: String? = null
  ) : BackendApiResult<Nothing>()

  data class NetworkError(
    val isTimeout: Boolean,
    val messageEn: String,
    val messageHi: String,
    val requestId: String? = null
  ) : BackendApiResult<Nothing>()
}

/**
 * UI-layer state representation for backend-integrated features (Profile, Consents, Home-Care Bookings).
 */
sealed class RemoteResourceState<out T> {
  object Idle : RemoteResourceState<Nothing>()
  object Loading : RemoteResourceState<Nothing>()

  data class OfflineLocalOnly(
    val noticeEn: String,
    val noticeHi: String
  ) : RemoteResourceState<Nothing>()

  data class Empty(
    val messageEn: String,
    val messageHi: String,
    val requestId: String
  ) : RemoteResourceState<Nothing>()

  data class Success<T>(
    val data: T,
    val requestId: String,
    val syncedAtMillis: Long = System.currentTimeMillis()
  ) : RemoteResourceState<T>()

  data class Unauthorized(
    val messageEn: String,
    val messageHi: String
  ) : RemoteResourceState<Nothing>()

  data class ValidationError(
    val messageEn: String,
    val messageHi: String,
    val issues: List<String> = emptyList()
  ) : RemoteResourceState<Nothing>()

  data class ServerError(
    val code: String,
    val isTimeout: Boolean = false,
    val messageEn: String,
    val messageHi: String
  ) : RemoteResourceState<Nothing>()
}

// =============================================================================
// AUTHENTICATION & SESSION MODELS (/api/v1/auth/*)
// =============================================================================

data class RegisterUserRequest(
  val mobile: String,
  val password: String,
  val fullName: String,
  val role: String = "PATIENT"
)

data class LoginUserRequest(
  val mobile: String,
  val password: String
)

data class RemoteAuthenticatedUser(
  val id: String,
  val mobile: String,
  val role: String,
  val fullName: String?,
  val isActive: Boolean,
  val lastLoginAt: String? = null,
  val createdAt: String = "",
  val updatedAt: String = ""
)

data class RemoteAuthSession(
  val user: RemoteAuthenticatedUser,
  val accessToken: String,
  val expiresIn: String
)

data class RemoteLogoutResponse(
  val loggedOut: Boolean,
  val revokedAt: String
)

// =============================================================================
// PATIENT PROFILE & CONSENT MODELS (/api/v1/patient/*)
// =============================================================================

data class RemoteEmergencyContactDto(
  val name: String,
  val relationship: String,
  val mobile: String,
  val priority: Int = 1,
  val isActive: Boolean = true
)

data class RemoteAllergyDto(
  val allergen: String,
  val severity: String = "MILD",
  val reaction: String? = null,
  val notes: String? = null
)

data class RemoteImportantMedicalInfoDto(
  val conditions: List<String> = emptyList(),
  val surgeries: List<String> = emptyList(),
  val implants: List<String> = emptyList(),
  val alerts: List<String> = emptyList(),
  val classification: String = "PATIENT_REPORTED"
)

data class RemotePatientAddressDto(
  val line1: String? = null,
  val line2: String? = null,
  val city: String? = null,
  val state: String? = null,
  val pincode: String? = null
)

data class RemotePatientProfileDto(
  val id: String,
  val patientId: String,
  val userId: String,
  val mobile: String,
  val firstName: String? = null,
  val middleName: String? = null,
  val lastName: String? = null,
  val fullName: String,
  val dateOfBirth: String? = null,
  val gender: String = "NOT_SPECIFIED",
  val bloodGroup: String = "NOT_SPECIFIED",
  val bloodGroupDisplay: String = "Not Specified",
  val profilePhotoUrl: String? = null,
  val address: RemotePatientAddressDto = RemotePatientAddressDto(),
  val emergencyContacts: List<RemoteEmergencyContactDto> = emptyList(),
  val allergies: List<RemoteAllergyDto> = emptyList(),
  val importantMedicalInfo: RemoteImportantMedicalInfoDto = RemoteImportantMedicalInfoDto(),
  val preferredLanguage: String = "hi",
  val profileCompletionPercentage: Int = 0,
  val abhaLinked: Boolean = false,
  val createdAt: String = "",
  val updatedAt: String = ""
)

data class UpdatePatientProfileRequest(
  val firstName: String? = null,
  val middleName: String? = null,
  val lastName: String? = null,
  val dateOfBirth: String? = null,
  val gender: String? = null,
  val bloodGroup: String? = null,
  val addressLine1: String? = null,
  val addressLine2: String? = null,
  val city: String? = null,
  val state: String? = null,
  val pincode: String? = null,
  val emergencyContacts: List<RemoteEmergencyContactDto>? = null,
  val allergies: List<RemoteAllergyDto>? = null,
  val preferredLanguage: String? = null
)

data class RemoteProfileCompletionDto(
  val percentage: Int,
  val isComplete: Boolean,
  val completedFields: List<String>,
  val missingFields: List<String>,
  val totalFieldsCount: Int
)

data class RemotePatientConsentDto(
  val id: String,
  val patientId: String,
  val purpose: String,
  val isGranted: Boolean,
  val consentVersion: String,
  val grantedAt: String? = null,
  val revokedAt: String? = null,
  val updatedAt: String = ""
)

data class UpdatePatientConsentRequest(
  val purpose: String,
  val isGranted: Boolean,
  val consentVersion: String? = null
)

// =============================================================================
// HOME-CARE BOOKING MODELS (/api/v1/patient/home-care/bookings/*)
// =============================================================================

data class RemoteShiftDisplayDto(
  val startTime: String,
  val endTime: String,
  val durationHours: Int
)

data class RemoteBookingAddressDto(
  val line: String,
  val landmark: String? = null,
  val city: String,
  val state: String,
  val pincode: String
)

data class RemoteHomeCareBookingDto(
  val id: String,
  val bookingReference: String,
  val patientId: String,
  val serviceType: String,
  val serviceTypeLabel: String,
  val shiftType: String,
  val shiftTypeLabel: String,
  val serviceDate: String,
  val startDateTime: String,
  val endDateTime: String,
  val shiftDisplay: RemoteShiftDisplayDto,
  val address: RemoteBookingAddressDto,
  val patientNotes: String? = null,
  val careRequirements: String? = null,
  val status: String,
  val statusLabel: String,
  val cancellationReason: String? = null,
  val cancelledAt: String? = null,
  val isCancellable: Boolean,
  val createdAt: String,
  val updatedAt: String
)

data class RemotePaginationMetaDto(
  val limit: Int,
  val offset: Int,
  val total: Int
)

data class RemoteHomeCareBookingListDto(
  val items: List<RemoteHomeCareBookingDto>,
  val pagination: RemotePaginationMetaDto
)

data class CreateHomeCareBookingRequest(
  val serviceType: String,
  val shiftType: String,
  val serviceDate: String,
  val address: String,
  val landmark: String? = null,
  val city: String,
  val state: String,
  val pincode: String,
  val patientNotes: String? = null,
  val careRequirements: String? = null,
  val genderPreference: String = "ANY",
  val familyMemberPresentAtNight: Boolean? = null
)

data class CancelHomeCareBookingRequest(
  val reason: String
)

/**
 * Redacts any accidental JWT, bearer token, authorization header, password, OTP, secret,
 * or PostgreSQL connection string from diagnostic messages.
 * Never logs sensitive fields.
 */
object SensitiveDataRedactor {
  private val postgresUrlPattern = Regex("""(?i)postgres(?:ql)?://[^\s"'<>]+""")
  private val jwtPattern = Regex("""eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+""")
  private val bearerPattern = Regex("""(?i)Bearer\s+[A-Za-z0-9._~+/=-]+""")
  private val jsonSecretKeyValPattern =
    Regex("""(?i)"?(password|pass|otp|accessToken|refreshToken|token|secret|authorization)"?\s*:\s*"[^"]*"""")
  private val authHeaderLinePattern =
    Regex("""(?i)\b(Authorization)\s*:\s*(?!Bearer\s+\[REDACTED)(?!"\[REDACTED\]")[^\s,"'}]+""")
  private val queryOrFormSecretPattern =
    Regex("""(?i)\b(password|pass|otp|accessToken|refreshToken|token|secret|authorization)=([^\s&,"'}]+)""")

  fun sanitizeMessage(raw: String?): String {
    if (raw.isNullOrBlank()) return ""
    return raw
      .replace(postgresUrlPattern, "[REDACTED_DB_URL]")
      .replace(jwtPattern, "[REDACTED_JWT]")
      .replace(bearerPattern, "Bearer [REDACTED_TOKEN]")
      .replace(jsonSecretKeyValPattern, "\"$1\":\"[REDACTED]\"")
      .replace(authHeaderLinePattern, "$1: [REDACTED_AUTH]")
      .replace(queryOrFormSecretPattern, "$1=[REDACTED]")
  }
}
