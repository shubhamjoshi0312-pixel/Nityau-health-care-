package com.example.data.remote

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.util.Locale
import java.util.UUID

/**
 * Partner categories across all 11 healthcare partner disciplines supported by
 * NityaAyu Checkpoint 4.5-B1 Partner Service Marketplace.
 */
enum class MarketplacePartnerCategory(
  val apiCode: String,
  val labelEn: String,
  val labelHi: String,
  val matchingStaffRoles: Set<String>
) {
  DOCTOR(
    apiCode = "DOCTOR",
    labelEn = "Doctor",
    labelHi = "डॉक्टर (Doctor)",
    matchingStaffRoles = setOf("DOCTOR")
  ),
  LABORATORY(
    apiCode = "LABORATORY",
    labelEn = "Lab",
    labelHi = "पैथोलॉजी लैब (Lab)",
    matchingStaffRoles = setOf("LAB_PARTNER", "LABORATORY")
  ),
  STAFF_NURSE(
    apiCode = "STAFF_NURSE",
    labelEn = "Nurse",
    labelHi = "स्टाफ नर्स (Nurse)",
    matchingStaffRoles = setOf("STAFF_NURSE")
  ),
  GDA_CAREGIVER(
    apiCode = "GDA_CAREGIVER",
    labelEn = "GDA",
    labelHi = "जीडीए केयरगिवर (GDA)",
    matchingStaffRoles = setOf("GDA")
  ),
  PHYSIOTHERAPIST(
    apiCode = "PHYSIOTHERAPIST",
    labelEn = "Physiotherapist",
    labelHi = "फिजियोथेरेपिस्ट (Physio)",
    matchingStaffRoles = setOf("PHYSIOTHERAPIST")
  ),
  PHLEBOTOMIST(
    apiCode = "PHLEBOTOMIST",
    labelEn = "Phlebotomist",
    labelHi = "फ्लेबोटोमिस्ट (Sample Pickup)",
    matchingStaffRoles = setOf("PHLEBOTOMIST")
  ),
  ICU_NURSE(
    apiCode = "ICU_NURSE",
    labelEn = "ICU",
    labelHi = "आईसीयू नर्स (ICU)",
    matchingStaffRoles = setOf("ICU_NURSE")
  ),
  CRITICAL_CARE_NURSE(
    apiCode = "CRITICAL_CARE_NURSE",
    labelEn = "Critical Care",
    labelHi = "क्रिटिकल केयर (Critical Care)",
    matchingStaffRoles = setOf("CRITICAL_CARE_NURSE")
  ),
  PHARMACY(
    apiCode = "PHARMACY",
    labelEn = "Pharmacy",
    labelHi = "फार्मेसी (Pharmacy)",
    matchingStaffRoles = setOf("PHARMACY_PARTNER", "PHARMACY")
  ),
  DELIVERY_PARTNER(
    apiCode = "DELIVERY_PARTNER",
    labelEn = "Delivery",
    labelHi = "दवा डिलीवरी (Delivery)",
    matchingStaffRoles = setOf("DELIVERY_PARTNER")
  ),
  HOSPITAL_PARTNER(
    apiCode = "HOSPITAL_PARTNER",
    labelEn = "Hospital",
    labelHi = "अस्पताल (Hospital)",
    matchingStaffRoles = setOf("HOSPITAL_PARTNER")
  );

  companion object {
    fun fromApiCode(code: String?): MarketplacePartnerCategory? {
      if (code.isNullOrBlank()) return null
      return entries.find { it.apiCode.equals(code.trim(), ignoreCase = true) }
    }
  }
}

data class RemotePartnerProfileDto(
  val id: String,
  val userId: String,
  val partnerCategory: String,
  val displayName: String,
  val legalBusinessName: String?,
  val registrationNumber: String,
  val licenseAuthority: String,
  val licenseExpiryDate: String,
  val qualificationSummary: String?,
  val yearsOfExperience: Int,
  val serviceCity: String,
  val servicePincode: String,
  val serviceRadiusKm: Int,
  val clinicAddress: String?,
  val verificationStatus: String,
  val rejectionOrSuspensionReason: String?,
  val isPubliclyListed: Boolean,
  val isAcceptingBookings: Boolean
)

data class RemotePartnerServiceCatalogDto(
  val id: String,
  val partnerProfileId: String,
  val serviceCode: String,
  val serviceNameEn: String,
  val serviceNameHi: String,
  val descriptionEn: String?,
  val descriptionHi: String?,
  val homeCollectionAvailable: Boolean,
  val centerVisitAvailable: Boolean,
  val deliveryMode: String,
  val durationMinutes: Int,
  val basePricePaise: Long,
  val homeVisitFeePaise: Long,
  val maxConcurrentCapacity: Int,
  val preparationInstructionsEn: String?,
  val preparationInstructionsHi: String?,
  val approvalStatus: String,
  val approvalNotes: String?,
  val isActive: Boolean
) {
  val totalIndicativePricePaise: Long
    get() = if (
      deliveryMode == "HOME_VISIT" ||
      deliveryMode == "SAMPLE_PICKUP" ||
      deliveryMode == "MEDICINE_DELIVERY"
    ) {
      basePricePaise + homeVisitFeePaise
    } else {
      basePricePaise
    }
}

data class RemotePartnerAvailabilitySlotDto(
  val id: String,
  val partnerProfileId: String,
  val serviceCatalogId: String?,
  val slotStartTime: String,
  val slotEndTime: String,
  val maxConcurrentCapacity: Int,
  val bookedCount: Int,
  val isBlocked: Boolean
) {
  val remainingCapacity: Int
    get() = (maxConcurrentCapacity - bookedCount).coerceAtLeast(0)
}

data class RemoteMarketplaceCatalogItemDto(
  val service: RemotePartnerServiceCatalogDto,
  val partner: RemotePartnerProfileDto,
  val availableSlots: List<RemotePartnerAvailabilitySlotDto>
)

data class RemoteLabMasterCategoryDto(
  val code: String,
  val nameEn: String,
  val nameHi: String
)

data class RemoteLabSpecimenGuideDto(
  val status: String,
  val specimenType: String?,
  val vacutainerOrContainer: String?,
  val additive: String?,
  val requiredVolume: String?,
  val collectionMethod: String?,
  val patientPreparation: String?,
  val precautions: String?,
  val storageAndTransport: String?,
  val rejectionCriteria: String?,
  val contraindications: String?,
  val methodNotes: String?,
  val reviewNotes: String?
)

data class RemoteLabConfigurationDto(
  val serviceCatalogId: String,
  val isSelectedByLab: Boolean,
  val isEnabled: Boolean,
  val basePricePaise: Long,
  val homeVisitFeePaise: Long,
  val homeCollectionAvailable: Boolean,
  val centerVisitAvailable: Boolean,
  val deliveryMode: String,
  val durationMinutes: Int,
  val preparationInstructions: String?,
  val approvalStatus: String,
  val rejectionReason: String?,
  val updatedAt: String?
)

data class RemoteLabLegacySelectionDto(
  val id: String,
  val status: String,
  val basePricePaise: Long?,
  val durationMinutes: Int?,
  val rejectionReason: String?
)

data class RemoteLabMasterTestDto(
  val testCode: String,
  val standardName: String,
  val englishName: String,
  val hindiName: String,
  val category: String,
  val itemType: String,
  val homeCollectionSupported: Boolean,
  val clinicalReviewStatus: String,
  val specimenGuide: RemoteLabSpecimenGuideDto?,
  val patientPreparation: String?,
  val patientPrecautions: String?,
  val patientInstructionNotice: String,
  val availableLabCount: Int,
  val labConfiguration: RemoteLabConfigurationDto? = null,
  val legacySelection: RemoteLabLegacySelectionDto? = null
)

data class RemoteLabMasterLibraryDto(
  val categories: List<RemoteLabMasterCategoryDto>,
  val totalCount: Int,
  val items: List<RemoteLabMasterTestDto>
)

data class RemoteMarketplacePaymentDto(
  val id: String,
  val bookingId: String,
  val paymentChannel: String,
  val amountPaise: Long,
  val currency: String,
  val utrOrBankReference: String?,
  val gatewayPaymentId: String?,
  val verificationStatus: String,
  val verificationNotes: String?,
  val createdAt: String
)

data class RemoteMarketplaceRefundDto(
  val id: String,
  val bookingId: String,
  val requestedAmountPaise: Long,
  val approvedAmountPaise: Long?,
  val refundStatus: String,
  val reason: String,
  val createdAt: String
)

data class RemoteMarketplaceBookingDto(
  val id: String,
  val idempotencyKey: String,
  val patientId: String,
  val bookedByUserId: String,
  val partnerProfileId: String,
  val partnerCategorySnapshot: String,
  val serviceCatalogId: String,
  val availabilitySlotId: String,
  val deliveryMode: String,
  val startDateTime: String,
  val endDateTime: String,
  val quotedBasePricePaise: Long,
  val quotedHomeVisitFeePaise: Long,
  val grossTotalAmountPaise: Long,
  val appliedCommissionBps: Int,
  val appliedHomeVisitCommissionBps: Int,
  val platformCommissionPaise: Long,
  val partnerNetPayablePaise: Long,
  val bookingStatus: String,
  val paymentStatus: String,
  val refundStatus: String,
  val settlementStatus: String,
  val patientAddress: String?,
  val clinicalNotes: String?,
  val completionNotes: String?,
  val completionOtpForPatient: String?,
  val partnerDisplayName: String?,
  val partnerVerificationStatus: String?,
  val partnerCity: String?,
  val partnerPincode: String?,
  val serviceNameEn: String?,
  val serviceNameHi: String?,
  val serviceCode: String?,
  val durationMinutes: Int?,
  val latestPayment: RemoteMarketplacePaymentDto?,
  val latestRefund: RemoteMarketplaceRefundDto?,
  val createdAt: String
)

data class RemotePartnerPayoutAccountDto(
  val id: String,
  val partnerProfileId: String,
  val payoutMethod: String,
  val beneficiaryName: String,
  val maskedAccountDisplay: String,
  val verificationStatus: String,
  val verificationNotes: String?,
  val isPrimary: Boolean
)

data class RemotePartnerSettlementLedgerDto(
  val id: String,
  val bookingId: String,
  val partnerProfileId: String,
  val grossBookingAmountPaise: Long,
  val platformCommissionPaise: Long,
  val netPartnerReceivablePaise: Long,
  val settlementStatus: String,
  val disputeHoldExpiresAt: String,
  val payoutRequestId: String?
)

data class RemotePartnerPayoutRequestDto(
  val id: String,
  val partnerProfileId: String,
  val payoutAccountId: String,
  val grossEligiblePaise: Long,
  val recoveryDeductedPaise: Long,
  val netDisbursedPaise: Long,
  val payoutStatus: String,
  val bankUtrReference: String?,
  val createdAt: String
)

data class RemotePartnerRecoveryLedgerDto(
  val id: String,
  val partnerProfileId: String,
  val sourceBookingId: String,
  val originalLiabilityPaise: Long,
  val recoveredPaise: Long,
  val remainingBalancePaise: Long,
  val recoveryStatus: String,
  val partnerDisputeReason: String?
)

data class RemoteLabTestSelectionDto(
  val id: String,
  val serviceCode: String,
  val category: String,
  val title: String,
  val titleHindi: String,
  val specimen: String,
  val fastingRequired: Boolean,
  val basePricePaise: Long?,
  val preparationNotes: String?,
  val durationMinutes: Int?,
  val status: String,
  val rejectionReason: String?,
  val submittedAt: String?
)

data class RemotePartnerWorkspaceOverviewDto(
  val profile: RemotePartnerProfileDto?,
  val payoutAccounts: List<RemotePartnerPayoutAccountDto>,
  val services: List<RemotePartnerServiceCatalogDto>,
  val availabilitySlots: List<RemotePartnerAvailabilitySlotDto>,
  val bookings: List<RemoteMarketplaceBookingDto>,
  val settlements: List<RemotePartnerSettlementLedgerDto>,
  val payoutRequests: List<RemotePartnerPayoutRequestDto>,
  val recoveries: List<RemotePartnerRecoveryLedgerDto>
)

data class CreateMarketplaceBookingInput(
  val idempotencyKey: String = "mp_bk_${UUID.randomUUID()}",
  val partnerProfileId: String,
  val serviceCatalogId: String,
  val availabilitySlotId: String,
  val fulfillmentMode: String? = null,
  val patientAddress: String? = null,
  val clinicalNotes: String? = null
)

data class RegisterPartnerProfileInput(
  val displayName: String,
  val legalBusinessName: String? = null,
  val registrationNumber: String,
  val licenseAuthority: String,
  val licenseExpiryDate: String,
  val qualificationSummary: String? = null,
  val yearsOfExperience: Int = 5,
  val serviceCity: String,
  val servicePincode: String,
  val serviceRadiusKm: Int = 15,
  val clinicAddress: String? = null,
  val submitForVerification: Boolean = true
)

data class CreatePartnerPayoutAccountInput(
  val payoutMethod: String,
  val beneficiaryName: String,
  val accountNumber: String? = null,
  val ifscCode: String? = null,
  val upiVpa: String? = null
)

data class CreatePartnerServiceCatalogInput(
  val serviceCode: String,
  val serviceNameEn: String,
  val serviceNameHi: String,
  val descriptionEn: String,
  val preparationInstructions: String? = null,
  val deliveryMode: String,
  val durationMinutes: Int,
  val basePricePaise: Long,
  val homeVisitFeePaise: Long = 0L,
  val maxConcurrentCapacity: Int = 1
)

data class CreatePartnerAvailabilitySlotInput(
  val serviceCatalogId: String? = null,
  val slotStartTime: String,
  val slotEndTime: String,
  val maxConcurrentCapacity: Int = 1
)

/**
 * Additive Android repository for NityaAyu Partner Service Marketplace
 * (`/api/v1/patient/marketplace/...` and `/api/v1/partner/marketplace/...`).
 *
 * Uses `NityaAyuBackendClient.executeJsonRequest` exclusively without modifying
 * any protected Checkpoint 4.4 authentication/session or patient/home-care files.
 */
class BackendMarketplaceRepository(
  private val backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance,
  private val authRepository: BackendAuthRepository? = null
) {
  private val _catalogState =
    MutableStateFlow<RemoteResourceState<List<RemoteMarketplaceCatalogItemDto>>>(RemoteResourceState.Idle)
  val catalogState: StateFlow<RemoteResourceState<List<RemoteMarketplaceCatalogItemDto>>> =
    _catalogState.asStateFlow()

  private val _patientBookingsState =
    MutableStateFlow<RemoteResourceState<List<RemoteMarketplaceBookingDto>>>(RemoteResourceState.Idle)
  val patientBookingsState: StateFlow<RemoteResourceState<List<RemoteMarketplaceBookingDto>>> =
    _patientBookingsState.asStateFlow()

  private val _partnerWorkspaceState =
    MutableStateFlow<RemoteResourceState<RemotePartnerWorkspaceOverviewDto>>(RemoteResourceState.Idle)
  val partnerWorkspaceState: StateFlow<RemoteResourceState<RemotePartnerWorkspaceOverviewDto>> =
    _partnerWorkspaceState.asStateFlow()

  fun clearMarketplaceState() {
    _catalogState.value = RemoteResourceState.Idle
    _patientBookingsState.value = RemoteResourceState.Idle
    _partnerWorkspaceState.value = RemoteResourceState.Idle
  }

  companion object {
    /**
     * Exact integer-paise to Rupee display formatter (no floating-point precision loss).
     */
    fun formatPaiseToInr(paise: Long, includePaiseCode: Boolean = false): String {
      val sign = if (paise < 0) "-" else ""
      val absPaise = kotlin.math.abs(paise)
      val rupees = absPaise / 100L
      val remPaise = absPaise % 100L
      val formatted = String.format(Locale.US, "%s₹%d.%02d", sign, rupees, remPaise)
      return if (includePaiseCode) "$formatted ($paise paise)" else formatted
    }

    fun isValidIndianPincode(pincode: String): Boolean {
      return Regex("^[1-9][0-9]{5}$").matches(pincode.trim())
    }

    fun parsePartnerProfileJson(json: JSONObject): RemotePartnerProfileDto {
      return RemotePartnerProfileDto(
        id = json.optString("id", ""),
        userId = json.optString("userId", ""),
        partnerCategory = json.optString("partnerCategory", ""),
        displayName = json.optString("displayName", ""),
        legalBusinessName = json.optString("legalBusinessName").takeIf { it.isNotBlank() && it != "null" },
        registrationNumber = json.optString("registrationNumber", ""),
        licenseAuthority = json.optString("licenseAuthority", ""),
        licenseExpiryDate = json.optString("licenseExpiryDate", ""),
        qualificationSummary = json.optString("qualificationSummary").takeIf { it.isNotBlank() && it != "null" },
        yearsOfExperience = json.optInt("yearsOfExperience", 0),
        serviceCity = json.optString("serviceCity", ""),
        servicePincode = json.optString("servicePincode", ""),
        serviceRadiusKm = json.optInt("serviceRadiusKm", 10),
        clinicAddress = json.optString("clinicAddress").takeIf { it.isNotBlank() && it != "null" },
        verificationStatus = json.optString("verificationStatus", "DRAFT"),
        rejectionOrSuspensionReason = json.optString("rejectionOrSuspensionReason").takeIf { it.isNotBlank() && it != "null" },
        isPubliclyListed = json.optBoolean("isPubliclyListed", false),
        isAcceptingBookings = json.optBoolean("isAcceptingBookings", false)
      )
    }

    fun parseServiceCatalogJson(json: JSONObject): RemotePartnerServiceCatalogDto {
      return RemotePartnerServiceCatalogDto(
        id = json.optString("id", ""),
        partnerProfileId = json.optString("partnerProfileId", ""),
        serviceCode = json.optString("serviceCode", ""),
        serviceNameEn = json.optString("serviceNameEn").takeIf { it.isNotBlank() && it != "null" }
          ?: json.optString("title", ""),
        serviceNameHi = json.optString("serviceNameHi").takeIf { it.isNotBlank() && it != "null" }
          ?: json.optString("titleHindi", ""),
        descriptionEn = json.optString("descriptionEn").takeIf { it.isNotBlank() && it != "null" }
          ?: json.optString("description").takeIf { it.isNotBlank() && it != "null" },
        descriptionHi = json.optString("descriptionHi").takeIf { it.isNotBlank() && it != "null" },
        homeCollectionAvailable = json.optBoolean("homeCollectionAvailable", json.optString("deliveryMode") == "SAMPLE_PICKUP"),
        centerVisitAvailable = json.optBoolean("centerVisitAvailable", json.optString("deliveryMode") == "CLINIC_OR_FACILITY"),
        deliveryMode = json.optString("deliveryMode", "HOME_VISIT"),
        durationMinutes = json.optInt("durationMinutes", 30),
        basePricePaise = json.optLong("basePricePaise", 0L),
        homeVisitFeePaise = json.optLong("homeVisitFeePaise", 0L),
        maxConcurrentCapacity = json.optInt("maxConcurrentCapacity", 1),
        preparationInstructionsEn = json.optString("preparationInstructionsEn").takeIf { it.isNotBlank() && it != "null" }
          ?: json.optString("preparationInstructions").takeIf { it.isNotBlank() && it != "null" },
        preparationInstructionsHi = json.optString("preparationInstructionsHi").takeIf { it.isNotBlank() && it != "null" },
        approvalStatus = json.optString("approvalStatus", "PENDING_APPROVAL"),
        approvalNotes = json.optString("approvalNotes").takeIf { it.isNotBlank() && it != "null" },
        isActive = json.optBoolean("isActive", true)
      )
    }

    fun parseAvailabilitySlotJson(json: JSONObject): RemotePartnerAvailabilitySlotDto {
      return RemotePartnerAvailabilitySlotDto(
        id = json.optString("id", ""),
        partnerProfileId = json.optString("partnerProfileId", ""),
        serviceCatalogId = json.optString("serviceCatalogId").takeIf { it.isNotBlank() && it != "null" },
        slotStartTime = json.optString("slotStartTime", ""),
        slotEndTime = json.optString("slotEndTime", ""),
        maxConcurrentCapacity = json.optInt("maxConcurrentCapacity", 1),
        bookedCount = json.optInt("bookedCount", 0),
        isBlocked = json.optBoolean("isBlocked", false)
      )
    }

    /**
     * Parses public catalog list and enforces a client-side defense-in-depth verification gate:
     * NEVER allows unverified partners (`verificationStatus != "VERIFIED_APPROVED"`) or
     * unapproved services (`approvalStatus != "APPROVED"`) to appear as bookable.
     */
    fun parseCatalogListJson(json: JSONObject): List<RemoteMarketplaceCatalogItemDto> {
      val arr = json.optJSONArray("items") ?: JSONArray()
      val items = mutableListOf<RemoteMarketplaceCatalogItemDto>()
      for (i in 0 until arr.length()) {
        val obj = arr.optJSONObject(i) ?: continue
        val svcObj = obj.optJSONObject("service") ?: continue
        val partnerObj = obj.optJSONObject("partner") ?: continue
        val service = parseServiceCatalogJson(svcObj)
        val partner = parsePartnerProfileJson(partnerObj)

        // Defense-in-depth: strictly reject unverified or unapproved catalog entries
        if (
          partner.verificationStatus != "VERIFIED_APPROVED" ||
          !partner.isPubliclyListed ||
          !partner.isAcceptingBookings ||
          service.approvalStatus != "APPROVED" ||
          !service.isActive
        ) {
          continue
        }

        val slotsArr = obj.optJSONArray("availableSlots") ?: JSONArray()
        val slots = mutableListOf<RemotePartnerAvailabilitySlotDto>()
        for (j in 0 until slotsArr.length()) {
          val slotObj = slotsArr.optJSONObject(j) ?: continue
          val parsedSlot = parseAvailabilitySlotJson(slotObj)
          if (!parsedSlot.isBlocked && parsedSlot.remainingCapacity > 0) {
            slots.add(parsedSlot)
          }
        }

        items.add(
          RemoteMarketplaceCatalogItemDto(
            service = service,
            partner = partner,
            availableSlots = slots
          )
        )
      }
      return items
    }

    fun parsePaymentJson(json: JSONObject): RemoteMarketplacePaymentDto {
      return RemoteMarketplacePaymentDto(
        id = json.optString("id", ""),
        bookingId = json.optString("bookingId", ""),
        paymentChannel = json.optString("paymentChannel", "MANUAL_UTR_VERIFIED"),
        amountPaise = json.optLong("amountPaise", 0L),
        currency = json.optString("currency", "INR"),
        utrOrBankReference = json.optString("utrOrBankReference").takeIf { it.isNotBlank() && it != "null" },
        gatewayPaymentId = json.optString("gatewayPaymentId").takeIf { it.isNotBlank() && it != "null" },
        verificationStatus = json.optString("verificationStatus", "PAYMENT_PENDING_VERIFICATION"),
        verificationNotes = json.optString("verificationNotes").takeIf { it.isNotBlank() && it != "null" },
        createdAt = json.optString("createdAt", "")
      )
    }

    fun parseRefundJson(json: JSONObject): RemoteMarketplaceRefundDto {
      return RemoteMarketplaceRefundDto(
        id = json.optString("id", ""),
        bookingId = json.optString("bookingId", ""),
        requestedAmountPaise = json.optLong("requestedAmountPaise", 0L),
        approvedAmountPaise = if (json.has("approvedAmountPaise") && !json.isNull("approvedAmountPaise")) {
          json.optLong("approvedAmountPaise")
        } else {
          null
        },
        refundStatus = json.optString("refundStatus", "REFUND_REQUESTED"),
        reason = json.optString("reason", ""),
        createdAt = json.optString("createdAt", "")
      )
    }

    fun parseMarketplaceBookingJson(json: JSONObject): RemoteMarketplaceBookingDto {
      val partnerSummary = json.optJSONObject("partnerSummary")
      val serviceSummary = json.optJSONObject("serviceSummary")
      val latestPayObj = json.optJSONObject("latestPayment")
      val latestRefObj = json.optJSONObject("latestRefund")

      return RemoteMarketplaceBookingDto(
        id = json.optString("id", ""),
        idempotencyKey = json.optString("idempotencyKey", ""),
        patientId = json.optString("patientId", ""),
        bookedByUserId = json.optString("bookedByUserId", ""),
        partnerProfileId = json.optString("partnerProfileId", ""),
        partnerCategorySnapshot = json.optString("partnerCategorySnapshot", ""),
        serviceCatalogId = json.optString("serviceCatalogId", ""),
        availabilitySlotId = json.optString("availabilitySlotId", ""),
        deliveryMode = json.optString("deliveryMode", "HOME_VISIT"),
        startDateTime = json.optString("startDateTime", ""),
        endDateTime = json.optString("endDateTime", ""),
        quotedBasePricePaise = json.optLong("quotedBasePricePaise", 0L),
        quotedHomeVisitFeePaise = json.optLong("quotedHomeVisitFeePaise", 0L),
        grossTotalAmountPaise = json.optLong("grossTotalAmountPaise", 0L),
        appliedCommissionBps = json.optInt("appliedCommissionBps", 0),
        appliedHomeVisitCommissionBps = json.optInt("appliedHomeVisitCommissionBps", 0),
        platformCommissionPaise = json.optLong("platformCommissionPaise", 0L),
        partnerNetPayablePaise = json.optLong("partnerNetPayablePaise", 0L),
        bookingStatus = json.optString("bookingStatus", "PENDING_PAYMENT"),
        paymentStatus = json.optString("paymentStatus", "UNPAID"),
        refundStatus = json.optString("refundStatus", "NONE"),
        settlementStatus = json.optString("settlementStatus", "NOT_ELIGIBLE"),
        patientAddress = json.optString("patientAddress").takeIf { it.isNotBlank() && it != "null" },
        clinicalNotes = json.optString("clinicalNotes").takeIf { it.isNotBlank() && it != "null" },
        completionNotes = json.optString("completionNotes").takeIf { it.isNotBlank() && it != "null" },
        completionOtpForPatient = json.optString("completionOtpForPatient").takeIf { it.isNotBlank() && it != "null" },
        partnerDisplayName = partnerSummary?.optString("displayName")?.takeIf { it.isNotBlank() && it != "null" },
        partnerVerificationStatus = partnerSummary?.optString("verificationStatus")?.takeIf { it.isNotBlank() && it != "null" },
        partnerCity = partnerSummary?.optString("serviceCity")?.takeIf { it.isNotBlank() && it != "null" },
        partnerPincode = partnerSummary?.optString("servicePincode")?.takeIf { it.isNotBlank() && it != "null" },
        serviceNameEn = serviceSummary?.optString("serviceNameEn")?.takeIf { it.isNotBlank() && it != "null" },
        serviceNameHi = serviceSummary?.optString("serviceNameHi")?.takeIf { it.isNotBlank() && it != "null" },
        serviceCode = serviceSummary?.optString("serviceCode")?.takeIf { it.isNotBlank() && it != "null" },
        durationMinutes = serviceSummary?.optInt("durationMinutes")?.takeIf { it > 0 },
        latestPayment = latestPayObj?.let(::parsePaymentJson),
        latestRefund = latestRefObj?.let(::parseRefundJson),
        createdAt = json.optString("createdAt", "")
      )
    }

    fun parseMarketplaceBookingListJson(json: JSONObject): List<RemoteMarketplaceBookingDto> {
      val arr = json.optJSONArray("items") ?: JSONArray()
      val list = mutableListOf<RemoteMarketplaceBookingDto>()
      for (i in 0 until arr.length()) {
        val obj = arr.optJSONObject(i) ?: continue
        list.add(parseMarketplaceBookingJson(obj))
      }
      return list
    }

    fun parsePayoutAccountJson(json: JSONObject): RemotePartnerPayoutAccountDto {
      return RemotePartnerPayoutAccountDto(
        id = json.optString("id", ""),
        partnerProfileId = json.optString("partnerProfileId", ""),
        payoutMethod = json.optString("payoutMethod", "UNKNOWN"),
        beneficiaryName = json.optString("beneficiaryName", ""),
        maskedAccountDisplay = json.optString("maskedDestination", json.optString("maskedAccountDisplay", "****")),
        verificationStatus = json.optString("verificationStatus", "PENDING_VERIFICATION"),
        verificationNotes = json.optString("verificationNotes").takeIf { it.isNotBlank() && it != "null" },
        isPrimary = json.optBoolean("isPrimary", true)
      )
    }

    fun parseSettlementLedgerJson(json: JSONObject): RemotePartnerSettlementLedgerDto {
      return RemotePartnerSettlementLedgerDto(
        id = json.optString("id", ""),
        bookingId = json.optString("bookingId", ""),
        partnerProfileId = json.optString("partnerProfileId", ""),
        grossBookingAmountPaise = json.optLong("grossBookingAmountPaise", 0L),
        platformCommissionPaise = json.optLong("platformCommissionPaise", 0L),
        netPartnerReceivablePaise = json.optLong("netPartnerReceivablePaise", 0L),
        settlementStatus = json.optString("settlementStatus", "NOT_ELIGIBLE"),
        disputeHoldExpiresAt = json.optString("disputeHoldExpiresAt", ""),
        payoutRequestId = json.optString("payoutRequestId").takeIf { it.isNotBlank() && it != "null" }
      )
    }

    fun parsePayoutRequestJson(json: JSONObject): RemotePartnerPayoutRequestDto {
      return RemotePartnerPayoutRequestDto(
        id = json.optString("id", ""),
        partnerProfileId = json.optString("partnerProfileId", ""),
        payoutAccountId = json.optString("payoutAccountId", ""),
        grossEligiblePaise = json.optLong("grossEligiblePaise", 0L),
        recoveryDeductedPaise = json.optLong("recoveryDeductedPaise", 0L),
        netDisbursedPaise = json.optLong("netDisbursedPaise", 0L),
        payoutStatus = json.optString("payoutStatus", "REQUESTED"),
        bankUtrReference = json.optString("bankUtrReference").takeIf { it.isNotBlank() && it != "null" },
        createdAt = json.optString("createdAt", "")
      )
    }

    fun parseRecoveryLedgerJson(json: JSONObject): RemotePartnerRecoveryLedgerDto {
      return RemotePartnerRecoveryLedgerDto(
        id = json.optString("id", ""),
        partnerProfileId = json.optString("partnerProfileId", ""),
        sourceBookingId = json.optString("sourceBookingId", ""),
        originalLiabilityPaise = json.optLong("originalLiabilityPaise", 0L),
        recoveredPaise = json.optLong("recoveredPaise", 0L),
        remainingBalancePaise = json.optLong("remainingBalancePaise", 0L),
        recoveryStatus = json.optString("recoveryStatus", "ACTIVE_RECOVERY"),
        partnerDisputeReason = json.optString("partnerDisputeReason").takeIf { it.isNotBlank() && it != "null" }
      )
    }

    fun parseLabTestSelectionJson(json: JSONObject): RemoteLabTestSelectionDto {
      return RemoteLabTestSelectionDto(
        id = json.optString("id", ""),
        serviceCode = json.optString("serviceCode", ""),
        category = json.optString("category", ""),
        title = json.optString("title", ""),
        titleHindi = json.optString("titleHindi", ""),
        specimen = json.optString("specimen", ""),
        fastingRequired = json.optBoolean("fastingRequired", false),
        basePricePaise = if (json.isNull("basePricePaise")) null else json.optLong("basePricePaise"),
        preparationNotes = json.optString("preparationNotes").takeIf { it.isNotBlank() && it != "null" },
        durationMinutes = if (json.isNull("durationMinutes")) null else json.optInt("durationMinutes"),
        status = json.optString("status", "DRAFT"),
        rejectionReason = json.optString("rejectionReason").takeIf { it.isNotBlank() && it != "null" },
        submittedAt = json.optString("submittedAt").takeIf { it.isNotBlank() && it != "null" }
      )
    }

    fun parsePartnerWorkspaceOverviewJson(json: JSONObject): RemotePartnerWorkspaceOverviewDto {
      val profileObj = json.optJSONObject("profile")
      val payoutArr = json.optJSONArray("payoutAccounts") ?: JSONArray()
      val servicesArr = json.optJSONArray("services") ?: JSONArray()
      val slotsArr = json.optJSONArray("availabilitySlots") ?: JSONArray()
      val bookingsArr = json.optJSONArray("bookings") ?: JSONArray()
      val settlementsArr = json.optJSONArray("settlements") ?: JSONArray()
      val payoutReqArr = json.optJSONArray("payoutRequests") ?: JSONArray()
      val recoveriesArr = json.optJSONArray("recoveries") ?: JSONArray()

      val payoutAccounts = (0 until payoutArr.length()).mapNotNull { i ->
        payoutArr.optJSONObject(i)?.let(::parsePayoutAccountJson)
      }
      val services = (0 until servicesArr.length()).mapNotNull { i ->
        servicesArr.optJSONObject(i)?.let(::parseServiceCatalogJson)
      }
      val slots = (0 until slotsArr.length()).mapNotNull { i ->
        slotsArr.optJSONObject(i)?.let(::parseAvailabilitySlotJson)
      }
      // Strict defense-in-depth for Partner Console: strip completionOtpForPatient if ever present
      val bookings = (0 until bookingsArr.length()).mapNotNull { i ->
        bookingsArr.optJSONObject(i)?.let(::parseMarketplaceBookingJson)?.copy(
          completionOtpForPatient = null
        )
      }
      val settlements = (0 until settlementsArr.length()).mapNotNull { i ->
        settlementsArr.optJSONObject(i)?.let(::parseSettlementLedgerJson)
      }
      val payoutRequests = (0 until payoutReqArr.length()).mapNotNull { i ->
        payoutReqArr.optJSONObject(i)?.let(::parsePayoutRequestJson)
      }
      val recoveries = (0 until recoveriesArr.length()).mapNotNull { i ->
        recoveriesArr.optJSONObject(i)?.let(::parseRecoveryLedgerJson)
      }

      return RemotePartnerWorkspaceOverviewDto(
        profile = profileObj?.let(::parsePartnerProfileJson),
        payoutAccounts = payoutAccounts,
        services = services,
        availabilitySlots = slots,
        bookings = bookings,
        settlements = settlements,
        payoutRequests = payoutRequests,
        recoveries = recoveries
      )
    }
    fun parseLabMasterLibraryJson(json: JSONObject): RemoteLabMasterLibraryDto {
      val categoryArray = json.optJSONArray("categories") ?: JSONArray()
      val categories = (0 until categoryArray.length()).mapNotNull { index ->
        val item = categoryArray.optJSONObject(index) ?: return@mapNotNull null
        RemoteLabMasterCategoryDto(
          code = item.optString("code", ""),
          nameEn = item.optString("nameEn", ""),
          nameHi = item.optString("nameHi", "")
        )
      }
      val itemArray = json.optJSONArray("items") ?: JSONArray()
      val items = (0 until itemArray.length()).mapNotNull { index ->
        val item = itemArray.optJSONObject(index) ?: return@mapNotNull null
        val guide = item.optJSONObject("specimenGuide")?.let { value ->
          RemoteLabSpecimenGuideDto(
            status = value.optString("status", "PENDING_CLINICAL_REVIEW"),
            specimenType = value.optString("specimenType").takeIf { it.isNotBlank() && it != "null" },
            vacutainerOrContainer = value.optString("vacutainerOrContainer").takeIf { it.isNotBlank() && it != "null" },
            additive = value.optString("additive").takeIf { it.isNotBlank() && it != "null" },
            requiredVolume = value.optString("requiredVolume").takeIf { it.isNotBlank() && it != "null" },
            collectionMethod = value.optString("collectionMethod").takeIf { it.isNotBlank() && it != "null" },
            patientPreparation = value.optString("patientPreparation").takeIf { it.isNotBlank() && it != "null" },
            precautions = value.optString("precautions").takeIf { it.isNotBlank() && it != "null" },
            storageAndTransport = value.optString("storageAndTransport").takeIf { it.isNotBlank() && it != "null" },
            rejectionCriteria = value.optString("rejectionCriteria").takeIf { it.isNotBlank() && it != "null" },
            contraindications = value.optString("contraindications").takeIf { it.isNotBlank() && it != "null" },
            methodNotes = value.optString("methodNotes").takeIf { it.isNotBlank() && it != "null" },
            reviewNotes = value.optString("reviewNotes").takeIf { it.isNotBlank() && it != "null" }
          )
        }
        RemoteLabMasterTestDto(
          testCode = item.optString("testCode", ""),
          standardName = item.optString("standardName", ""),
          englishName = item.optString("englishName", item.optString("standardName", "")),
          hindiName = item.optString("hindiName", item.optString("standardName", "")),
          category = item.optString("category", ""),
          itemType = item.optString("itemType", "INDIVIDUAL_TEST"),
          homeCollectionSupported = item.optBoolean("homeCollectionSupported", false),
          clinicalReviewStatus = item.optString("clinicalReviewStatus", "PENDING_CLINICAL_REVIEW"),
          specimenGuide = guide,
          patientPreparation = item.optString("patientPreparation").takeIf { it.isNotBlank() && it != "null" },
          patientPrecautions = item.optString("patientPrecautions").takeIf { it.isNotBlank() && it != "null" },
          patientInstructionNotice = item.optString(
            "patientInstructionNotice",
            "Confirm preparation and collection instructions with the performing laboratory."
          ),
          availableLabCount = item.optInt("availableLabCount", 0),
          labConfiguration = item.optJSONObject("labConfiguration")?.let { configuration ->
            RemoteLabConfigurationDto(
              serviceCatalogId = configuration.optString("serviceCatalogId", ""),
              isSelectedByLab = configuration.optBoolean("isSelectedByLab", false),
              isEnabled = configuration.optBoolean("isEnabled", false),
              basePricePaise = configuration.optLong("basePricePaise", 0L),
              homeVisitFeePaise = configuration.optLong("homeVisitFeePaise", 0L),
              homeCollectionAvailable = configuration.optBoolean("homeCollectionAvailable", false),
              centerVisitAvailable = configuration.optBoolean("centerVisitAvailable", true),
              deliveryMode = configuration.optString("deliveryMode", "CLINIC_OR_FACILITY"),
              durationMinutes = configuration.optInt("durationMinutes", 30),
              preparationInstructions = configuration.optString("preparationInstructions").takeIf { it.isNotBlank() && it != "null" },
              approvalStatus = configuration.optString("approvalStatus", "PENDING_APPROVAL"),
              rejectionReason = configuration.optString("rejectionReason").takeIf { it.isNotBlank() && it != "null" },
              updatedAt = configuration.optString("updatedAt").takeIf { it.isNotBlank() && it != "null" }
            )
          }
          ,
          legacySelection = item.optJSONObject("legacySelection")?.let { legacy ->
            RemoteLabLegacySelectionDto(
              id = legacy.optString("id", ""),
              status = legacy.optString("status", ""),
              basePricePaise = if (legacy.has("basePricePaise") && !legacy.isNull("basePricePaise")) legacy.optLong("basePricePaise") else null,
              durationMinutes = if (legacy.has("durationMinutes") && !legacy.isNull("durationMinutes")) legacy.optInt("durationMinutes") else null,
              rejectionReason = legacy.optString("rejectionReason").takeIf { it.isNotBlank() && it != "null" }
            )
          }
        )
      }
      return RemoteLabMasterLibraryDto(
        categories = categories,
        totalCount = json.optInt("totalCount", items.size),
        items = items
      )
    }

  }

  private fun checkProtectedSessionGuard(): BackendApiResult<Nothing>? {
    val repo = authRepository
    if (repo != null) {
      val currentSession = repo.sessionState.value
      if (currentSession.appSessionState == AppSessionState.OFFLINE_UNVERIFIED) {
        return BackendApiResult.OfflineMode(
          messageEn = "Offline unverified session: Server verification (/api/v1/auth/me) is required before accessing Partner Marketplace.",
          messageHi = "ऑफ़लाइन असत्यापित सत्र: पार्टनर मार्केटप्लेस के लिए सर्वर सत्यापन आवश्यक है।"
        )
      }
      if (!repo.isServerAuthenticated()) {
        return BackendApiResult.Unauthorized(
          code = BackendErrorCodes.UNAUTHORIZED,
          reason = SessionInvalidationReason.UNAUTHORIZED,
          messageEn = "Verified server session required for Partner Marketplace API.",
          messageHi = "पार्टनर मार्केटप्लेस API के लिए सत्यापित सर्वर सत्र आवश्यक है।"
        )
      }
    } else if (!backendClient.hasActiveSessionToken() && backendClient.isBackendConfigured) {
      return BackendApiResult.Unauthorized(
        code = BackendErrorCodes.UNAUTHORIZED,
        reason = SessionInvalidationReason.UNAUTHORIZED,
        messageEn = "Please sign in with your verified NityaAyu account to access Partner Marketplace.",
        messageHi = "कृपया पार्टनर मार्केटप्लेस का उपयोग करने के लिए अपने सत्यापित खाते से लॉगिन करें।"
      )
    }
    return null
  }

  // ==========================================================================
  // 1. PATIENT MARKETPLACE ENDPOINTS (/api/v1/patient/marketplace)
  // ==========================================================================

  suspend fun listPublicCatalog(
    category: String? = null,
    city: String? = null,
    pincode: String? = null,
    deliveryMode: String? = null,
    searchQuery: String? = null
  ): BackendApiResult<List<RemoteMarketplaceCatalogItemDto>> {
    checkProtectedSessionGuard()?.let { return it }
    if (!pincode.isNullOrBlank() && !isValidIndianPincode(pincode)) {
      return BackendApiResult.ValidationError(
        messageEn = "Pincode filter must be a valid 6-digit Indian PIN code.",
        messageHi = "पिनकोड 6 अंकों का वैध भारतीय पिनकोड होना चाहिए।",
        fieldIssues = listOf("pincode: Must be 6 digits"),
        requestId = UUID.randomUUID().toString()
      )
    }

    val params = mutableListOf<String>()
    if (!category.isNullOrBlank()) {
      params.add("category=${URLEncoder.encode(category.trim(), StandardCharsets.UTF_8.name())}")
    }
    if (!city.isNullOrBlank()) {
      params.add("city=${URLEncoder.encode(city.trim(), StandardCharsets.UTF_8.name())}")
    }
    if (!pincode.isNullOrBlank()) {
      params.add("pincode=${URLEncoder.encode(pincode.trim(), StandardCharsets.UTF_8.name())}")
    }
    if (!deliveryMode.isNullOrBlank()) {
      params.add("deliveryMode=${URLEncoder.encode(deliveryMode.trim(), StandardCharsets.UTF_8.name())}")
    }
    val querySuffix = if (params.isEmpty()) "" else "?${params.joinToString("&")}"

    val res = backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/patient/marketplace/catalog$querySuffix",
      requiresAuth = true,
      responseParser = ::parseCatalogListJson
    )

    if (res is BackendApiResult.Success && !searchQuery.isNullOrBlank()) {
      val q = searchQuery.trim().lowercase(Locale.ROOT)
      val filtered = res.data.filter { item ->
        item.service.serviceNameEn.lowercase(Locale.ROOT).contains(q) ||
          item.service.serviceNameHi.lowercase(Locale.ROOT).contains(q) ||
          item.service.serviceCode.lowercase(Locale.ROOT).contains(q) ||
          (item.service.descriptionEn?.lowercase(Locale.ROOT)?.contains(q) == true) ||
          item.partner.displayName.lowercase(Locale.ROOT).contains(q) ||
          item.partner.serviceCity.lowercase(Locale.ROOT).contains(q) ||
          item.partner.servicePincode.contains(q)
      }
      return res.copy(data = filtered)
    }
    return res
  }

  suspend fun grantMarketplaceConsent(
    isGranted: Boolean = true
  ): BackendApiResult<Boolean> {
    checkProtectedSessionGuard()?.let { return it }
    val body = JSONObject().apply {
      put("isGranted", isGranted)
      put("consentVersion", "1.0")
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/patient/marketplace/consent",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = { json -> json.optBoolean("isGranted", true) }
    )
  }

  suspend fun listLabMasterTests(
    category: String? = null,
    searchQuery: String? = null
  ): BackendApiResult<RemoteLabMasterLibraryDto> {
    checkProtectedSessionGuard()?.let { return it }
    val params = mutableListOf<String>()
    if (!category.isNullOrBlank()) {
      params.add("category=${URLEncoder.encode(category.trim(), StandardCharsets.UTF_8.name())}")
    }
    if (!searchQuery.isNullOrBlank()) {
      params.add("search=${URLEncoder.encode(searchQuery.trim(), StandardCharsets.UTF_8.name())}")
    }
    val querySuffix = if (params.isEmpty()) "" else "?${params.joinToString("&")}"
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/patient/marketplace/lab-master-tests$querySuffix",
      requiresAuth = true,
      responseParser = ::parseLabMasterLibraryJson
    )
  }

  suspend fun createBooking(
    input: CreateMarketplaceBookingInput
  ): BackendApiResult<RemoteMarketplaceBookingDto> {
    checkProtectedSessionGuard()?.let { return it }
    val body = JSONObject().apply {
      put("idempotencyKey", input.idempotencyKey.trim())
      put("partnerProfileId", input.partnerProfileId.trim())
      put("serviceCatalogId", input.serviceCatalogId.trim())
      put("availabilitySlotId", input.availabilitySlotId.trim())
      if (!input.fulfillmentMode.isNullOrBlank()) {
        put("fulfillmentMode", input.fulfillmentMode.trim())
      }
      if (!input.patientAddress.isNullOrBlank()) {
        put("patientAddress", input.patientAddress.trim())
      }
      if (!input.clinicalNotes.isNullOrBlank()) {
        put("clinicalNotes", input.clinicalNotes.trim())
      }
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/patient/marketplace/bookings",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = ::parseMarketplaceBookingJson
    )
  }

  suspend fun listPatientBookings(): BackendApiResult<List<RemoteMarketplaceBookingDto>> {
    checkProtectedSessionGuard()?.let { return it }
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/patient/marketplace/bookings",
      requiresAuth = true,
      responseParser = ::parseMarketplaceBookingListJson
    )
  }

  suspend fun getBookingById(
    bookingId: String
  ): BackendApiResult<RemoteMarketplaceBookingDto> {
    require(bookingId.isNotBlank()) { "bookingId must not be blank" }
    checkProtectedSessionGuard()?.let { return it }
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/patient/marketplace/bookings/${bookingId.trim()}",
      requiresAuth = true,
      responseParser = ::parseMarketplaceBookingJson
    )
  }

  /**
   * Submits a Manual UTR / Bank Reference payment for a patient's marketplace booking.
   *
   * Payment Safety Rule: Never marks the booking PAID locally or on submission;
   * payment status transitions strictly to `PAYMENT_PENDING_VERIFICATION` until a
   * Finance Admin or Super Admin verifies the UTR on the server.
   */
  suspend fun submitManualUtrPayment(
    bookingId: String,
    amountPaise: Long,
    utrOrBankReference: String,
    paymentIdempotencyKey: String = "mp_pay_${UUID.randomUUID()}"
  ): BackendApiResult<RemoteMarketplacePaymentDto> {
    require(bookingId.isNotBlank()) { "bookingId must not be blank" }
    checkProtectedSessionGuard()?.let { return it }
    val cleanUtr = utrOrBankReference.trim().uppercase(Locale.ROOT)
    if (!Regex("^[A-Za-z0-9\\-]{6,64}$").matches(cleanUtr)) {
      return BackendApiResult.ValidationError(
        messageEn = "Please enter a valid 6–64 character alphanumeric UTR / bank transaction reference.",
        messageHi = "कृपया 6 से 64 अक्षरों/अंकों का वैध UTR / बैंक संदर्भ नंबर दर्ज करें।",
        fieldIssues = listOf("utrOrBankReference: Must be 6-64 alphanumeric characters"),
        requestId = UUID.randomUUID().toString()
      )
    }
    val body = JSONObject().apply {
      put("paymentIdempotencyKey", paymentIdempotencyKey)
      put("paymentChannel", "MANUAL_UTR_VERIFIED")
      put("amountPaise", amountPaise)
      put("utrOrBankReference", cleanUtr)
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/patient/marketplace/bookings/${bookingId.trim()}/payments",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = { json ->
        val paymentObj = json.optJSONObject("paymentRecord") ?: json
        parsePaymentJson(paymentObj)
      }
    )
  }

  suspend fun confirmServiceCompletionByPatient(
    bookingId: String,
    confirmationNotes: String? = null
  ): BackendApiResult<RemoteMarketplaceBookingDto> {
    require(bookingId.isNotBlank()) { "bookingId must not be blank" }
    checkProtectedSessionGuard()?.let { return it }
    val body = JSONObject().apply {
      if (!confirmationNotes.isNullOrBlank()) {
        put("confirmationNotes", confirmationNotes.trim())
      }
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/patient/marketplace/bookings/${bookingId.trim()}/confirm-completion",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = { json ->
        val bookingObj = json.optJSONObject("booking") ?: json
        parseMarketplaceBookingJson(bookingObj)
      }
    )
  }

  suspend fun cancelBooking(
    bookingId: String,
    cancellationReason: String
  ): BackendApiResult<RemoteMarketplaceBookingDto> {
    require(bookingId.isNotBlank()) { "bookingId must not be blank" }
    checkProtectedSessionGuard()?.let { return it }
    val body = JSONObject().apply {
      put("cancellationReason", cancellationReason.trim())
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/patient/marketplace/bookings/${bookingId.trim()}/cancel",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = ::parseMarketplaceBookingJson
    )
  }

  suspend fun requestRefund(
    bookingId: String,
    requestedAmountPaise: Long,
    reason: String,
    refundIdempotencyKey: String = "mp_ref_${UUID.randomUUID()}"
  ): BackendApiResult<RemoteMarketplaceRefundDto> {
    require(bookingId.isNotBlank()) { "bookingId must not be blank" }
    checkProtectedSessionGuard()?.let { return it }
    val body = JSONObject().apply {
      put("refundIdempotencyKey", refundIdempotencyKey)
      put("requestedAmountPaise", requestedAmountPaise)
      put("reason", reason.trim())
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/patient/marketplace/bookings/${bookingId.trim()}/refunds",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = ::parseRefundJson
    )
  }

  // ==========================================================================
  // 2. PARTNER CONSOLE ENDPOINTS (/api/v1/partner/marketplace)
  // ==========================================================================

  suspend fun getPartnerWorkspace(): BackendApiResult<RemotePartnerWorkspaceOverviewDto> {
    checkProtectedSessionGuard()?.let { return it }
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/partner/marketplace/workspace",
      requiresAuth = true,
      responseParser = ::parsePartnerWorkspaceOverviewJson
    )
  }

  suspend fun getOwnLabTestSelections(): BackendApiResult<List<RemoteLabTestSelectionDto>> {
    checkProtectedSessionGuard()?.let { return it }
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/partner/marketplace/lab-test-selections",
      requiresAuth = true,
      responseParser = { json ->
        val items = json.optJSONArray("items") ?: JSONArray()
        (0 until items.length()).mapNotNull { index ->
          items.optJSONObject(index)?.let(::parseLabTestSelectionJson)
        }
      }
    )
  }

  suspend fun createOwnLabTestSelection(serviceCode: String): BackendApiResult<RemoteLabTestSelectionDto> {
    require(serviceCode.isNotBlank()) { "serviceCode must not be blank" }
    checkProtectedSessionGuard()?.let { return it }
    val body = JSONObject().put("serviceCode", serviceCode.trim().uppercase(Locale.ROOT))
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/partner/marketplace/lab-test-selections",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = ::parseLabTestSelectionJson
    )
  }

  suspend fun updateOwnLabTestSelection(
    selectionId: String,
    basePricePaise: Long?,
    durationMinutes: Int?,
    preparationNotes: String?
  ): BackendApiResult<RemoteLabTestSelectionDto> {
    require(selectionId.isNotBlank()) { "selectionId must not be blank" }
    checkProtectedSessionGuard()?.let { return it }
    val body = JSONObject().apply {
      if (basePricePaise != null) put("basePricePaise", basePricePaise)
      if (durationMinutes != null) put("durationMinutes", durationMinutes)
      if (!preparationNotes.isNullOrBlank()) put("preparationNotes", preparationNotes.trim())
    }
    return backendClient.executeJsonRequest(
      method = "PATCH",
      path = "/api/v1/partner/marketplace/lab-test-selections/${selectionId.trim()}",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = ::parseLabTestSelectionJson
    )
  }

  suspend fun submitOwnLabTestSelectionForReview(
    selectionId: String
  ): BackendApiResult<RemoteLabTestSelectionDto> {
    require(selectionId.isNotBlank()) { "selectionId must not be blank" }
    checkProtectedSessionGuard()?.let { return it }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/partner/marketplace/lab-test-selections/${selectionId.trim()}/submit",
      requiresAuth = true,
      requestBodyJson = JSONObject(),
      responseParser = ::parseLabTestSelectionJson
    )
  }

  suspend fun registerPartnerProfile(
    input: RegisterPartnerProfileInput
  ): BackendApiResult<RemotePartnerProfileDto> {
    checkProtectedSessionGuard()?.let { return it }
    val body = JSONObject().apply {
      put("displayName", input.displayName.trim())
      if (!input.legalBusinessName.isNullOrBlank()) {
        put("legalBusinessName", input.legalBusinessName.trim())
      }
      put("registrationNumber", input.registrationNumber.trim())
      put("licenseAuthority", input.licenseAuthority.trim())
      put("licenseExpiryDate", input.licenseExpiryDate.trim())
      if (!input.qualificationSummary.isNullOrBlank()) {
        put("qualificationSummary", input.qualificationSummary.trim())
      }
      put("yearsOfExperience", input.yearsOfExperience)
      put("serviceCity", input.serviceCity.trim())
      put("servicePincode", input.servicePincode.trim())
      put("serviceRadiusKm", input.serviceRadiusKm)
      if (!input.clinicAddress.isNullOrBlank()) {
        put("clinicAddress", input.clinicAddress.trim())
      }
      put("submitForVerification", input.submitForVerification)
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/partner/marketplace/profile",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = ::parsePartnerProfileJson
    )
  }

  suspend fun updateAcceptingBookings(enabled: Boolean): BackendApiResult<RemotePartnerProfileDto> {
    checkProtectedSessionGuard()?.let { return it }
    val body = JSONObject().put("isAcceptingBookings", enabled)
    return backendClient.executeJsonRequest(
      method = "PATCH",
      path = "/api/v1/partner/marketplace/profile",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = ::parsePartnerProfileJson
    )
  }

  suspend fun createPayoutAccount(
    input: CreatePartnerPayoutAccountInput
  ): BackendApiResult<RemotePartnerPayoutAccountDto> {
    checkProtectedSessionGuard()?.let { return it }
    val body = JSONObject().apply {
      put("payoutMethod", input.payoutMethod)
      put("beneficiaryName", input.beneficiaryName.trim())
      if (!input.accountNumber.isNullOrBlank()) {
        put("accountNumber", input.accountNumber.trim())
      }
      if (!input.ifscCode.isNullOrBlank()) {
        put("ifscCode", input.ifscCode.trim().uppercase(Locale.ROOT))
      }
      if (!input.upiVpa.isNullOrBlank()) {
        put("upiId", input.upiVpa.trim())
      }
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/partner/marketplace/payout-accounts",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = ::parsePayoutAccountJson
    )
  }

  suspend fun createServiceCatalogItem(
    input: CreatePartnerServiceCatalogInput
  ): BackendApiResult<RemotePartnerServiceCatalogDto> {
    checkProtectedSessionGuard()?.let { return it }
    val body = JSONObject().apply {
      put("serviceCode", input.serviceCode.trim().uppercase(Locale.ROOT))
      put("title", input.serviceNameEn.trim())
      if (input.serviceNameHi.isNotBlank()) put("titleHindi", input.serviceNameHi.trim())
      put("description", input.descriptionEn.trim())
      if (!input.preparationInstructions.isNullOrBlank()) {
        put("preparationInstructions", input.preparationInstructions.trim())
      }
      put("deliveryMode", input.deliveryMode)
      put("durationMinutes", input.durationMinutes)
      put("basePricePaise", input.basePricePaise)
      put("homeVisitFeePaise", input.homeVisitFeePaise)
      put("maxConcurrentCapacity", input.maxConcurrentCapacity)
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/partner/marketplace/services",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = ::parseServiceCatalogJson
    )
  }

  suspend fun updateServiceCatalogItem(
    serviceId: String,
    basePricePaise: Long? = null,
    homeVisitFeePaise: Long? = null,
    isActive: Boolean? = null
  ): BackendApiResult<RemotePartnerServiceCatalogDto> {
    require(serviceId.isNotBlank()) { "serviceId must not be blank" }
    checkProtectedSessionGuard()?.let { return it }
    val body = JSONObject().apply {
      if (basePricePaise != null) put("basePricePaise", basePricePaise)
      if (homeVisitFeePaise != null) put("homeVisitFeePaise", homeVisitFeePaise)
      if (isActive != null) put("isActive", isActive)
    }
    return backendClient.executeJsonRequest(
      method = "PATCH",
      path = "/api/v1/partner/marketplace/services/${serviceId.trim()}",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = ::parseServiceCatalogJson
    )
  }

  suspend fun updateAvailabilitySlot(
    slotId: String,
    isBlocked: Boolean
  ): BackendApiResult<RemotePartnerAvailabilitySlotDto> {
    require(slotId.isNotBlank()) { "slotId must not be blank" }
    checkProtectedSessionGuard()?.let { return it }
    val body = JSONObject().put("isBlocked", isBlocked)
    return backendClient.executeJsonRequest(
      method = "PATCH",
      path = "/api/v1/partner/marketplace/availability-slots/${slotId.trim()}",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = ::parseAvailabilitySlotJson
    )
  }

  suspend fun createAvailabilitySlot(
    input: CreatePartnerAvailabilitySlotInput
  ): BackendApiResult<RemotePartnerAvailabilitySlotDto> {
    checkProtectedSessionGuard()?.let { return it }
    val body = JSONObject().apply {
      if (!input.serviceCatalogId.isNullOrBlank()) {
        put("serviceCatalogId", input.serviceCatalogId.trim())
      }
      put("slotStartTime", input.slotStartTime.trim())
      put("slotEndTime", input.slotEndTime.trim())
      put("maxConcurrentCapacity", input.maxConcurrentCapacity)
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/partner/marketplace/availability-slots",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = ::parseAvailabilitySlotJson
    )
  }

  suspend fun getPartnerLabMasterTests(
    searchQuery: String? = null
  ): BackendApiResult<RemoteLabMasterLibraryDto> {
    checkProtectedSessionGuard()?.let { return it }
    val querySuffix = if (searchQuery.isNullOrBlank()) "" else
      "?search=${URLEncoder.encode(searchQuery.trim(), StandardCharsets.UTF_8.name())}"
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/partner/marketplace/lab-master-tests$querySuffix",
      requiresAuth = true,
      responseParser = ::parseLabMasterLibraryJson
    )
  }

  suspend fun updatePartnerLabMasterTest(
    testCode: String,
    basePricePaise: Long,
    homeCollectionAvailable: Boolean,
    centerVisitAvailable: Boolean,
    homeVisitFeePaise: Long,
    durationMinutes: Int? = null,
    isEnabled: Boolean = true
  ): BackendApiResult<Boolean> {
    require(testCode.isNotBlank()) { "testCode must not be blank" }
    checkProtectedSessionGuard()?.let { return it }
    val body = JSONObject().apply {
      put("basePricePaise", basePricePaise)
      put("homeCollectionAvailable", homeCollectionAvailable)
      put("centerVisitAvailable", centerVisitAvailable)
      put("homeVisitFeePaise", if (homeCollectionAvailable) homeVisitFeePaise else 0L)
      if (durationMinutes != null) put("durationMinutes", durationMinutes)
      put("isEnabled", isEnabled)
      put("submitForApproval", true)
      put("priceChangeReason", "Laboratory updated its master test configuration")
    }
    return backendClient.executeJsonRequest(
      method = "PATCH",
      path = "/api/v1/partner/marketplace/lab-master-tests/${URLEncoder.encode(testCode.trim().uppercase(Locale.ROOT), StandardCharsets.UTF_8.name())}",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = { true }
    )
  }

  suspend fun selectPartnerLabMasterTest(
    testCode: String,
    basePricePaise: Long,
    homeCollectionAvailable: Boolean,
    centerVisitAvailable: Boolean,
    homeVisitFeePaise: Long
  ): BackendApiResult<Boolean> {
    require(testCode.isNotBlank()) { "testCode must not be blank" }
    checkProtectedSessionGuard()?.let { return it }
    val body = JSONObject().apply {
      put("testCode", testCode.trim().uppercase(Locale.ROOT))
      put("basePricePaise", basePricePaise)
      put("homeCollectionAvailable", homeCollectionAvailable)
      put("centerVisitAvailable", centerVisitAvailable)
      put("homeVisitFeePaise", if (homeCollectionAvailable) homeVisitFeePaise else 0L)
      put("isEnabled", true)
      put("submitForApproval", true)
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/partner/marketplace/lab-master-tests",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = { true }
    )
  }

  suspend fun respondToBooking(
    bookingId: String,
    decision: String,
    partnerReason: String? = null
  ): BackendApiResult<RemoteMarketplaceBookingDto> {
    require(bookingId.isNotBlank()) { "bookingId must not be blank" }
    checkProtectedSessionGuard()?.let { return it }
    val body = JSONObject().apply {
      put("decision", decision)
      if (!partnerReason.isNullOrBlank()) {
        put("partnerReason", partnerReason.trim())
      }
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/partner/marketplace/bookings/${bookingId.trim()}/respond",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = ::parseMarketplaceBookingJson
    )
  }

  suspend fun startService(
    bookingId: String
  ): BackendApiResult<RemoteMarketplaceBookingDto> {
    require(bookingId.isNotBlank()) { "bookingId must not be blank" }
    checkProtectedSessionGuard()?.let { return it }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/partner/marketplace/bookings/${bookingId.trim()}/start",
      requiresAuth = true,
      requestBodyJson = JSONObject(),
      responseParser = ::parseMarketplaceBookingJson
    )
  }

  suspend fun markServiceCompleted(
    bookingId: String,
    completionNotes: String? = null
  ): BackendApiResult<RemoteMarketplaceBookingDto> {
    require(bookingId.isNotBlank()) { "bookingId must not be blank" }
    checkProtectedSessionGuard()?.let { return it }
    val body = JSONObject().apply {
      if (!completionNotes.isNullOrBlank()) {
        put("completionNotes", completionNotes.trim())
      }
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/partner/marketplace/bookings/${bookingId.trim()}/complete",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = ::parseMarketplaceBookingJson
    )
  }

  suspend fun confirmCompletionWithOtp(
    bookingId: String,
    otp: String
  ): BackendApiResult<RemoteMarketplaceBookingDto> {
    require(bookingId.isNotBlank()) { "bookingId must not be blank" }
    checkProtectedSessionGuard()?.let { return it }
    val cleanOtp = otp.trim()
    if (!Regex("^[0-9]{6}$").matches(cleanOtp)) {
      return BackendApiResult.ValidationError(
        messageEn = "Completion OTP must be a 6-digit numeric code shared by the patient.",
        messageHi = "पूर्णता OTP मरीज द्वारा साझा किया गया 6 अंकों का कोड होना चाहिए।",
        fieldIssues = listOf("otp: Must be 6 numeric digits"),
        requestId = UUID.randomUUID().toString()
      )
    }
    val body = JSONObject().apply {
      put("otp", cleanOtp)
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/partner/marketplace/bookings/${bookingId.trim()}/confirm-otp",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = { json ->
        val bookingObj = json.optJSONObject("booking") ?: json
        parseMarketplaceBookingJson(bookingObj).copy(completionOtpForPatient = null)
      }
    )
  }

  suspend fun createPayoutRequest(
    payoutAccountId: String,
    payoutIdempotencyKey: String = "mp_pout_${UUID.randomUUID()}",
    partnerNotes: String? = null
  ): BackendApiResult<RemotePartnerPayoutRequestDto> {
    require(payoutAccountId.isNotBlank()) { "payoutAccountId must not be blank" }
    checkProtectedSessionGuard()?.let { return it }
    val body = JSONObject().apply {
      put("payoutIdempotencyKey", payoutIdempotencyKey)
      put("payoutAccountId", payoutAccountId.trim())
      if (!partnerNotes.isNullOrBlank()) {
        put("partnerNotes", partnerNotes.trim())
      }
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/partner/marketplace/payout-requests",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = ::parsePayoutRequestJson
    )
  }
}
