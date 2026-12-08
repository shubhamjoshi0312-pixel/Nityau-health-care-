package com.example.data.remote

import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

data class BilingualDocumentSectionDto(
  val sectionId: String,
  val titleEn: String,
  val titleHi: String,
  val bodyEn: String,
  val bodyHi: String,
  val requiresOwnerConfirmation: Boolean = false
)

data class LegalDocumentsDto(
  val privacyPolicyVersion: String,
  val privacyPolicyLastUpdated: String,
  val ownerConfirmationNoticeEn: String,
  val ownerConfirmationNoticeHi: String,
  val placeholdersRequiringOwnerConfirmation: List<String>,
  val privacyPolicySections: List<BilingualDocumentSectionDto>,
  val termsVersion: String,
  val termsLastUpdated: String,
  val nonEmergencyDisclaimerEn: String,
  val nonEmergencyDisclaimerHi: String,
  val termsSections: List<BilingualDocumentSectionDto>
)

data class GranularConsentPurposeDto(
  val purpose: String,
  val titleEn: String,
  val titleHi: String,
  val descriptionEn: String,
  val descriptionHi: String,
  val dataSharedEn: String,
  val dataSharedHi: String,
  val recipientsEn: String,
  val recipientsHi: String,
  val isOptional: Boolean,
  val workflowImpactEn: String,
  val workflowImpactHi: String,
  val isGranted: Boolean,
  val consentVersion: String,
  val grantedAt: String?,
  val revokedAt: String?,
  val updatedAt: String?
)

data class ConsentHistoryEntryDto(
  val eventId: String,
  val purpose: String,
  val action: String,
  val isGranted: Boolean,
  val consentVersion: String,
  val timestamp: String
)

data class ConsentDashboardDto(
  val consents: List<GranularConsentPurposeDto>,
  val history: List<ConsentHistoryEntryDto>
)

data class SingleConsentUpdateResultDto(
  val purpose: String,
  val isGranted: Boolean,
  val consentVersion: String,
  val grantedAt: String?,
  val revokedAt: String?,
  val activeBookingWarning: String?
)

data class AccountRetentionSummaryDto(
  val activeHomeCareBookingsCount: Int,
  val activeMarketplaceBookingsCount: Int,
  val openDisputesCount: Int,
  val pendingRefundsCount: Int,
  val completedClinicalVisitsRetainedCount: Int,
  val financialLedgerEntriesRetainedCount: Int,
  val hasActiveBlockers: Boolean,
  val activeBlockerReasons: List<String>,
  val legalRetentionExceptions: List<String>
)

data class AccountLifecycleRequestDto(
  val requestId: String,
  val referenceId: String,
  val patientUserId: String,
  val patientId: String?,
  val requestType: String,
  val status: String,
  val reason: String,
  val confirmedConsequences: Boolean,
  val retentionSummary: AccountRetentionSummaryDto,
  val adminReviewNotes: String?,
  val createdAt: String,
  val updatedAt: String
)

data class DataRightsRequestDto(
  val requestId: String,
  val referenceId: String,
  val patientUserId: String,
  val requestType: String,
  val status: String,
  val targetFields: List<String>,
  val details: String,
  val resolutionNotes: String?,
  val createdAt: String
)

data class PrivacyGrievanceDto(
  val grievanceId: String,
  val referenceId: String,
  val patientUserId: String,
  val category: String,
  val subject: String,
  val description: String,
  val preferredContactMobile: String?,
  val status: String,
  val resolutionNotes: String?,
  val createdAt: String
)

data class PersonalDataExportDto(
  val exportReferenceId: String,
  val generatedAt: String,
  val patientId: String,
  val fullName: String,
  val mobile: String,
  val bloodGroupDisplay: String,
  val city: String?,
  val pincode: String?,
  val consentsCount: Int,
  val homeCareBookingsCount: Int,
  val marketplaceBookingsCount: Int,
  val rawExportJson: String
)

/**
 * Additive Android repository for Day 3 Privacy, DPDP Consent Management,
 * Account Deactivation/Deletion, and Patient Data Rights.
 *
 * Uses `NityaAyuBackendClient.executeJsonRequest` exclusively without modifying
 * any protected Checkpoint 4.4 authentication/session or patient/home-care files.
 */
class BackendPrivacyRepository(
  private val backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance,
  private val authRepository: BackendAuthRepository? = null
) {

  companion object {
    /**
     * Built-in Bilingual (Hindi + English) Privacy Policy & Terms and Conditions
     * available both offline and online. Never invents company registration details,
     * office addresses, legal claims, or contact information — explicitly marks
     * unknown business details as placeholders requiring owner confirmation.
     */
    fun getDefaultBilingualLegalDocuments(): LegalDocumentsDto {
      return LegalDocumentsDto(
        privacyPolicyVersion = "2026.11-DPDP-v1",
        privacyPolicyLastUpdated = "2026-11-25",
        ownerConfirmationNoticeEn = "Transparency Notice: Company registration numbers, registered office address, Grievance Officer contact details, and public hosting URL are marked as placeholders requiring owner confirmation before public production release.",
        ownerConfirmationNoticeHi = "पारदर्शिता सूचना: कंपनी पंजीकरण संख्या, पंजीकृत कार्यालय का पता, शिकायत अधिकारी के संपर्क विवरण और सार्वजनिक वेब URL को सार्वजनिक प्रकाशन से पहले स्वामी की पुष्टि (Owner Confirmation) हेतु प्लेसहोल्डर के रूप में चिह्नित किया गया है।",
        placeholdersRequiringOwnerConfirmation = listOf(
          "[OWNER_CONFIRMATION_REQUIRED: Legal Entity Name & CIN / Registration Number]",
          "[OWNER_CONFIRMATION_REQUIRED: Registered Office Postal Address]",
          "[OWNER_CONFIRMATION_REQUIRED: Data Protection / Grievance Officer Name, Email & Phone]",
          "[OWNER_CONFIRMATION_REQUIRED: Public HTTPS Privacy Policy URL for Google Play Console]"
        ),
        privacyPolicySections = listOf(
          BilingualDocumentSectionDto(
            sectionId = "1_collected_data",
            titleEn = "1. What Patient Information Is Collected",
            titleHi = "1. मरीज की कौन-सी जानकारी एकत्र की जाती है",
            bodyEn = "We collect only the information you actively enter: (a) Account identity: mobile number, full name, date of birth, gender; (b) Self-reported health details: blood group, known allergies, self-reported vitals (BP, pulse, SpO2, blood glucose), and visit notes (always labeled as patient self-reported); (c) Service location: home address, city, state, and 6-digit PIN code for home-care or partner visits; (d) Emergency contacts designated by you; (e) Transaction records: booking timestamps, service pricing in integer paise, and manual UTR / bank payment references; (f) Granular consent ledger records with version and timestamps.",
            bodyHi = "हम केवल वही जानकारी एकत्र करते हैं जो आप स्वयं दर्ज करते हैं: (क) खाता पहचान: मोबाइल नंबर, पूरा नाम, जन्मतिथि, लिंग; (ख) स्वयं दर्ज स्वास्थ्य विवरण: रक्त समूह, ज्ञात एलर्जी, स्वयं मापे गए वाइटल्स (BP, पल्स, SpO2, शुगर), और विज़िट नोट्स (स्पष्ट रूप से रोगी द्वारा स्वयं दर्ज के रूप में चिह्नित); (ग) सेवा स्थान: होम-केयर या पार्टनर विज़िट के लिए घर का पता, शहर, राज्य और 6-अंकीय पिनकोड; (घ) आपके द्वारा नामित आपातकालीन संपर्क; (ङ) लेनदेन रिकॉर्ड: बुकिंग समय, पैसे (integer paise) में शुल्क विवरण और मैनुअल UTR / बैंक संदर्भ; (च) संस्करण और समय के साथ सहमति (Consent) रिकॉर्ड।"
          ),
          BilingualDocumentSectionDto(
            sectionId = "2_purpose_of_collection",
            titleEn = "2. Why Information Is Collected",
            titleHi = "2. जानकारी क्यों एकत्र की जाती है",
            bodyEn = "Your data is processed strictly for: (a) authenticating your account and preventing unauthorized access; (b) coordinating home-care nursing shifts and verified partner marketplace bookings requested by you; (c) displaying your local medicine reminders and self-reported vitals on your device; (d) verifying payments, processing refunds, and maintaining statutory financial/audit logs.",
            bodyHi = "आपके डेटा का उपयोग केवल इन उद्देश्यों के लिए किया जाता है: (क) आपके खाते को प्रमाणित करने और अनधिकृत पहुंच को रोकने के लिए; (ख) आपके द्वारा अनुरोधित होम-केयर नर्सिंग शिफ्ट और सत्यापित पार्टनर मार्केटप्लेस बुकिंग के समन्वय के लिए; (ग) आपके डिवाइस पर स्थानीय दवा रिमाइंडर और स्वयं दर्ज वाइटल्स दिखाने के लिए; (घ) भुगतान सत्यापन, रिफंड प्रसंस्करण और वैधानिक वित्तीय/ऑडिट लॉग बनाए रखने के लिए।"
          ),
          BilingualDocumentSectionDto(
            sectionId = "3_storage_and_encryption",
            titleEn = "3. Where Information Is Stored & Security Safeguards",
            titleHi = "3. जानकारी कहाँ संग्रहीत होती है और सुरक्षा उपाय",
            bodyEn = "On-device data (medicine reminders, local emergency contacts, and self-reported vitals) is stored in an isolated Android Room SQLite database with Android Auto-Backup and cloud extraction disabled (allowBackup=\"false\"). Server-synced profile and booking records are stored in our PostgreSQL database. Sensitive booking addresses, clinical notes, partner license numbers, payout account details, and 6-digit completion OTPs are encrypted at rest using AES-256-GCM. Passwords are hashed using crypto.scrypt with unique salts, and network traffic enforces HTTPS.",
            bodyHi = "डिवाइस पर मौजूद डेटा (दवा रिमाइंडर, स्थानीय आपातकालीन संपर्क और स्वयं दर्ज वाइटल्स) Android Auto-Backup और क्लाउड एक्सट्रैक्शन बंद (allowBackup=\"false\") करके सुरक्षित Room डेटाबेस में रखा जाता है। सर्वर-सिंक प्रोफ़ाइल और बुकिंग रिकॉर्ड PostgreSQL डेटाबेस में संग्रहीत होते हैं। संवेदनशील पते, क्लिनिकल नोट्स, पार्टनर लाइसेंस, बैंक विवरण और 6-अंकीय पूर्णता OTP को AES-256-GCM एन्क्रिप्शन से सुरक्षित रखा जाता है। पासवर्ड crypto.scrypt से हैश किए जाते हैं और नेटवर्क संचार में HTTPS अनिवार्य है।"
          ),
          BilingualDocumentSectionDto(
            sectionId = "4_access_and_clinical_firewall",
            titleEn = "4. Who Can Access Your Information (Role-Based Access & Clinical Firewall)",
            titleHi = "4. आपकी जानकारी कौन देख सकता है (भूमिका-आधारित नियंत्रण एवं क्लिनिकल फ़ायरवॉल)",
            bodyEn = "Access is strictly role-restricted: (a) You (the authenticated patient) can view your profile, bookings, consent history, and your patient-only 6-digit completion OTP; (b) Your assigned verified nurse or healthcare partner can view your service address and care notes only for bookings assigned to them; (c) Operations Admin can coordinate bookings and review account requests; (d) Finance Admin is strictly blocked by a server-side Clinical Firewall from viewing clinical notes, patient addresses, or completion OTPs.",
            bodyHi = "डेटा तक पहुंच सख्ती से भूमिका-आधारित है: (क) आप (प्रमाणित मरीज) अपनी प्रोफ़ाइल, बुकिंग, सहमति इतिहास और केवल मरीज को दिखने वाला 6-अंकीय पूर्णता OTP देख सकते हैं; (ख) आपके नियुक्त सत्यापित नर्स या स्वास्थ्य पार्टनर केवल उन्हें सौंपी गई बुकिंग के लिए सेवा पता और देखभाल नोट्स देख सकते हैं; (ग) ऑपरेशंस एडमिन बुकिंग समन्वय और खाता अनुरोधों की समीक्षा कर सकते हैं; (घ) फाइनेंस एडमिन को सर्वर-साइड क्लिनिकल फ़ायरवॉल द्वारा क्लिनिकल नोट्स, मरीज का पता या OTP देखने से सख्ती से रोका गया है।"
          ),
          BilingualDocumentSectionDto(
            sectionId = "5_consent_and_health_record_sharing",
            titleEn = "5. How Consent Works & Health Record Sharing",
            titleHi = "5. सहमति कैसे काम करती है और स्वास्थ्य रिकॉर्ड साझाकरण",
            bodyEn = "Consent is granular and purpose-specific. We never bundle unrelated optional consents into a single mandatory checkbox. You can grant or withdraw each consent purpose independently, and every change is recorded with a version and timestamp. Note: The Ayushman Bharat Digital Mission (ABDM / ABHA) gateway is not connected in this build; no data is sent to external ABDM servers.",
            bodyHi = "सहमति उद्देश्य-विशिष्ट और अलग-अलग है। हम कभी भी असंबंधित वैकल्पिक सहमतियों को एक अनिवार्य चेकबॉक्स में नहीं जोड़ते। आप प्रत्येक उद्देश्य के लिए स्वतंत्र रूप से सहमति दे सकते हैं या वापस ले सकते हैं। नोट: इस बिल्ड में आयुष्मान भारत डिजिटल मिशन (ABDM / ABHA) गेटवे जुड़ा नहीं है।"
          ),
          BilingualDocumentSectionDto(
            sectionId = "6_retention_and_deletion",
            titleEn = "6. Data Retention, Account Deactivation & Deletion Procedures",
            titleHi = "6. डेटा प्रतिधारण (Retention), खाता निष्क्रियता एवं विलोपन प्रक्रिया",
            bodyEn = "You may request Temporary Deactivation (pauses account activity while preserving records) or Permanent Account Deletion. When Permanent Deletion is approved, personal identifiers (name, address, emergency contacts, self-reported allergies, and medical notes) are permanently anonymized and active consents are revoked. Statutory Retention Exception: Completed clinical service logs, payment UTR verification ledgers, refund records, and unresolved financial dispute records cannot be hard-deleted immediately where retention is required for clinical audit, accounting, or dispute resolution.",
            bodyHi = "आप अस्थायी खाता निष्क्रियता (Temporary Deactivation) या स्थायी खाता विलोपन (Permanent Deletion) का अनुरोध कर सकते हैं। स्थायी विलोपन स्वीकृत होने पर व्यक्तिगत पहचान डेटा (नाम, पता, आपातकालीन संपर्क, एलर्जी और मेडिकल नोट्स) को स्थायी रूप से अनाम (Anonymize) कर दिया जाता है और सक्रिय सहमतियां रद्द कर दी जाती हैं। वैधानिक प्रतिधारण अपवाद: पूर्ण हो चुकी क्लिनिकल सेवा के लॉग, भुगतान UTR लेजर, रिफंड रिकॉर्ड और अनसुलझे वित्तीय विवाद रिकॉर्ड को तुरंत हार्ड-डिलीट नहीं किया जा सकता।"
          ),
          BilingualDocumentSectionDto(
            sectionId = "7_grievance_and_owner_placeholders",
            titleEn = "7. Grievance Redressal & Business Details (Owner Confirmation Required)",
            titleHi = "7. शिकायत निवारण एवं व्यावसायिक विवरण (स्वामी की पुष्टि आवश्यक)",
            bodyEn = "You can submit a privacy grievance or data-rights request directly inside the app and receive a tracking reference ID. Before public launch, the platform owner must confirm and replace the following placeholders: Legal Entity / Registration: [OWNER_CONFIRMATION_REQUIRED: Legal Entity Name & CIN] • Registered Address: [OWNER_CONFIRMATION_REQUIRED: Registered Office Postal Address] • Grievance Officer: [OWNER_CONFIRMATION_REQUIRED: Grievance Officer Name, Email & Phone].",
            bodyHi = "आप ऐप के भीतर सीधे गोपनीयता शिकायत या डेटा-अधिकार अनुरोध दर्ज कर सकते हैं और ट्रैकिंग संदर्भ आईडी प्राप्त कर सकते हैं। सार्वजनिक लॉन्च से पहले प्लेटफ़ॉर्म स्वामी को निम्नलिखित विवरणों की पुष्टि करनी होगी: विधिक इकाई/पंजीकरण: [OWNER_CONFIRMATION_REQUIRED: Legal Entity Name & CIN] • पंजीकृत पता: [OWNER_CONFIRMATION_REQUIRED: Registered Office Postal Address] • शिकायत अधिकारी: [OWNER_CONFIRMATION_REQUIRED: Grievance Officer Name, Email & Phone]।",
            requiresOwnerConfirmation = true
          )
        ),
        termsVersion = "2026.11-TERMS-v1",
        termsLastUpdated = "2026-11-25",
        nonEmergencyDisclaimerEn = "IMPORTANT MEDICAL DISCLAIMER: AYUVDWAR is a healthcare coordination and home-care / partner service marketplace platform. AYUVDWAR is NOT a hospital and does NOT provide emergency ambulance or emergency life-support services. In a medical emergency, call 108 / 112 or go to the nearest hospital emergency department immediately.",
        nonEmergencyDisclaimerHi = "महत्वपूर्ण चिकित्सा अस्वीकरण: आयुव्द्वार एक स्वास्थ्य समन्वय और गृह-देखभाल / पार्टनर सेवा मार्केटप्लेस प्लेटफ़ॉर्म है। आयुव्द्वार कोई अस्पताल नहीं है और आपातकालीन एम्बुलेंस या आपातकालीन जीवन-रक्षक सेवा प्रदान नहीं करता है। किसी भी चिकित्सा आपातकाल में तुरंत 108 / 112 पर कॉल करें या निकटतम अस्पताल के आपातकालीन विभाग में जाएं।",
        termsSections = listOf(
          BilingualDocumentSectionDto(
            sectionId = "terms_1_patient_responsibilities",
            titleEn = "1. Patient Responsibilities",
            titleHi = "1. मरीज की जिम्मेदारियां",
            bodyEn = "Patients must provide accurate contact, address, and self-reported health information, ensure a safe environment for visiting nurses and healthcare partners, and share the 6-digit Completion OTP with the partner only after the booked service has actually been completed.",
            bodyHi = "मरीजों को सही संपर्क, पता और स्वास्थ्य जानकारी प्रदान करनी चाहिए, घर आने वाले नर्सिंग स्टाफ और स्वास्थ्य पार्टनर्स के लिए सुरक्षित वातावरण सुनिश्चित करना चाहिए, और बुक की गई सेवा वास्तव में पूरी होने के बाद ही पार्टनर के साथ 6-अंकीय पूर्णता OTP साझा करना चाहिए।"
          ),
          BilingualDocumentSectionDto(
            sectionId = "terms_2_partner_responsibilities",
            titleEn = "2. Healthcare Partner Responsibilities",
            titleHi = "2. स्वास्थ्य सेवा पार्टनर की जिम्मेदारियां",
            bodyEn = "Healthcare partners must maintain valid professional registration/licensing with the relevant authority, undergo admin verification (VERIFIED_APPROVED) before public listing, deliver services according to applicable clinical standards, and protect patient confidentiality.",
            bodyHi = "स्वास्थ्य सेवा पार्टनर्स को संबंधित प्राधिकरण के साथ वैध व्यावसायिक पंजीकरण/लाइसेंस बनाए रखना होगा, सार्वजनिक सूचीकरण से पहले एडमिन सत्यापन (VERIFIED_APPROVED) पूरा करना होगा, मानक क्लिनिकल प्रोटोकॉल के अनुसार सेवा देनी होगी और मरीज की गोपनीयता की रक्षा करनी होगी।"
          ),
          BilingualDocumentSectionDto(
            sectionId = "terms_3_booking_and_cancellation",
            titleEn = "3. Booking, Rescheduling & Cancellation",
            titleHi = "3. बुकिंग, पुनर्निर्धारण एवं रद्दीकरण",
            bodyEn = "Bookings are confirmed subject to partner slot capacity and time-conflict checks. Patients or partners may cancel bookings prior to completion with a recorded cancellation reason.",
            bodyHi = "बुकिंग पार्टनर स्लॉट क्षमता और समय-उपलब्धता के आधार पर की जाती है। सेवा पूर्ण होने से पहले मरीज या पार्टनर कारण दर्ज करके बुकिंग रद्द कर सकते हैं।"
          ),
          BilingualDocumentSectionDto(
            sectionId = "terms_4_payment_and_manual_utr",
            titleEn = "4. Payment & Manual UTR Verification Safety",
            titleHi = "4. भुगतान एवं मैनुअल UTR सत्यापन सुरक्षा",
            bodyEn = "All service prices are calculated and displayed in exact integer paise (₹1.00 = 100 paise). When you submit a manual UTR / bank transfer reference, your booking enters PAYMENT_PENDING_VERIFICATION status. A booking is marked PAID_VERIFIED only after Finance Admin verification or authenticated payment gateway confirmation.",
            bodyHi = "सभी सेवा शुल्क सटीक पूर्णांक पैसे (₹1.00 = 100 पैसे) में प्रदर्शित और गणना किए जाते हैं। जब आप मैनुअल UTR / बैंक संदर्भ जमा करते हैं, तो आपकी बुकिंग PAYMENT_PENDING_VERIFICATION स्थिति में रहती है। फाइनेंस एडमिन द्वारा सत्यापन या प्रमाणित गेटवे पुष्टि के बाद ही बुकिंग PAID_VERIFIED होती है।"
          ),
          BilingualDocumentSectionDto(
            sectionId = "terms_5_refunds_and_commission",
            titleEn = "5. Refund Rules & Platform Commission Transparency",
            titleHi = "5. रिफंड नियम एवं प्लेटफ़ॉर्म कमीशन पारदर्शिता",
            bodyEn = "Each booking displays the itemized Base Service Fee, Home-Visit Fee, Platform Commission (in basis points / paise), and Gross Total. Eligible refunds are calculated using deterministic integer-paise math and processed through the Platform Refund Reserve Account.",
            bodyHi = "प्रत्येक बुकिंग में बेस सेवा शुल्क, होम-विज़िट शुल्क, प्लेटफ़ॉर्म कमीशन (बेसिस पॉइंट्स / पैसे में) और कुल राशि स्पष्ट रूप से दिखाई जाती है। पात्र रिफंड की गणना सटीक पूर्णांक-पैसे में की जाती है और प्लेटफ़ॉर्म रिफंड रिज़र्व खाते के माध्यम से संसाधित की जाती है।"
          ),
          BilingualDocumentSectionDto(
            sectionId = "terms_6_availability_emergency_and_disputes",
            titleEn = "6. Service Availability, Emergency Limitations & Dispute Resolution",
            titleHi = "6. सेवा उपलब्धता, आपातकालीन सीमाएं एवं विवाद समाधान",
            bodyEn = "Service availability depends on verified partner schedules in your 6-digit PIN code. AYUVDWAR does not guarantee immediate or emergency medical dispatch. Service quality or billing disputes can be raised within the dispute window for Operations/Finance Admin review.",
            bodyHi = "सेवा की उपलब्धता आपके 6-अंकीय पिनकोड में सत्यापित पार्टनर्स के स्लॉट पर निर्भर करती है। आयुव्द्वार तत्काल या आपातकालीन चिकित्सा डिस्पैच की गारंटी नहीं देता है। सेवा या बिलिंग संबंधी विवादों को निर्धारित समय में एडमिन समीक्षा हेतु दर्ज किया जा सकता है।"
          )
        )
      )
    }

    fun getDefaultGranularConsentCatalog(): List<GranularConsentPurposeDto> {
      return listOf(
        GranularConsentPurposeDto(
          purpose = "HOME_CARE_CLINICAL_DELIVERY",
          titleEn = "Home-Care Nursing & Clinical Shift Delivery",
          titleHi = "गृह-देखभाल नर्सिंग एवं क्लिनिकल शिफ्ट सेवा",
          descriptionEn = "Allows your assigned nurse, caregiver (GDA), or physiotherapist to view your home address, care requirements, and shift care tasks during an active Home-Care booking.",
          descriptionHi = "सक्रिय गृह-देखभाल बुकिंग के दौरान आपके नियुक्त नर्स, केयरगिवर (GDA) या फिजियोथेरेपिस्ट को आपका पता, देखभाल आवश्यकताएं और शिफ्ट कार्य देखने की अनुमति देता है।",
          dataSharedEn = "Patient name, service address & PIN code, shift care instructions, and attendance OTP verification status.",
          dataSharedHi = "मरीज का नाम, सेवा पता और पिनकोड, शिफ्ट देखभाल निर्देश और उपस्थिति OTP सत्यापन स्थिति।",
          recipientsEn = "Assigned verified Home-Care clinical staff and Operations Admin coordinating the shift.",
          recipientsHi = "नियुक्त सत्यापित गृह-देखभाल क्लिनिकल स्टाफ और शिफ्ट समन्वय करने वाले ऑपरेशंस एडमिन।",
          isOptional = true,
          workflowImpactEn = "You may withdraw this consent at any time. Withdrawing pauses new Home-Care nursing bookings until granted again.",
          workflowImpactHi = "आप किसी भी समय यह सहमति वापस ले सकते हैं। सहमति वापस लेने पर पुनः अनुमति देने तक नई गृह-देखभाल बुकिंग रुक जाएगी।",
          isGranted = false,
          consentVersion = "1.0",
          grantedAt = null,
          revokedAt = null,
          updatedAt = null
        ),
        GranularConsentPurposeDto(
          purpose = "MARKETPLACE_SERVICE_DELIVERY",
          titleEn = "Partner Marketplace Service Delivery",
          titleHi = "पार्टनर मार्केटप्लेस स्वास्थ्य सेवा वितरण",
          descriptionEn = "Allows the verified healthcare partner you select (Doctor, Lab, Nurse, Pharmacy, or Hospital Partner) to access your booking address and visit notes to fulfill your booked service.",
          descriptionHi = "आपके द्वारा चुने गए सत्यापित स्वास्थ्य पार्टनर (डॉक्टर, लैब, नर्स, फार्मेसी या अस्पताल पार्टनर) को आपकी बुक की गई सेवा पूरी करने हेतु बुकिंग पता और विज़िट नोट्स देखने की अनुमति देता है।",
          dataSharedEn = "Patient name, booking slot, service address (for home visits), and patient-provided visit notes. (Your 6-digit Completion OTP is never shared with the partner automatically.)",
          dataSharedHi = "मरीज का नाम, बुकिंग स्लॉट, सेवा पता (होम विज़िट हेतु), और मरीज द्वारा दिए गए विज़िट नोट्स। (आपका 6-अंकीय पूर्णता OTP कभी भी पार्टनर को स्वतः साझा नहीं किया जाता।)",
          recipientsEn = "Only the specific VERIFIED_APPROVED partner you book and Operations Admin (Finance Admin is blocked from clinical notes and addresses).",
          recipientsHi = "केवल वह विशिष्ट सत्यापित पार्टनर जिसके साथ आप बुकिंग करते हैं और ऑपरेशंस एडमिन (फाइनेंस एडमिन को क्लिनिकल नोट्स और पते देखने की अनुमति नहीं है)।",
          isOptional = true,
          workflowImpactEn = "Withdrawing this consent blocks new Partner Marketplace bookings until you grant it again.",
          workflowImpactHi = "यह सहमति वापस लेने पर पुनः अनुमति देने तक नई पार्टनर मार्केटप्लेस बुकिंग नहीं की जा सकेगी।",
          isGranted = false,
          consentVersion = "1.0",
          grantedAt = null,
          revokedAt = null,
          updatedAt = null
        ),
        GranularConsentPurposeDto(
          purpose = "CARE_RECORD_PROCESSING",
          titleEn = "Self-Reported Health Profile & Care Record Processing",
          titleHi = "स्वयं दर्ज स्वास्थ्य प्रोफ़ाइल एवं देखभाल रिकॉर्ड प्रसंस्करण",
          descriptionEn = "Allows AYUVDWAR to store and display your self-reported blood group, known allergies, and medical conditions across your authenticated devices.",
          descriptionHi = "आयुव्द्वार को आपके प्रमाणित उपकरणों पर आपका स्वयं दर्ज रक्त समूह, ज्ञात एलर्जी और स्वास्थ्य विवरण सुरक्षित रखने और दिखाने की अनुमति देता है।",
          dataSharedEn = "Self-reported blood group, allergies, and patient-reported medical alerts (always labeled PATIENT_REPORTED).",
          dataSharedHi = "स्वयं दर्ज रक्त समूह, एलर्जी और मरीज द्वारा सूचित स्वास्थ्य अलर्ट (हमेशा PATIENT_REPORTED के रूप में चिह्नित)।",
          recipientsEn = "Authenticated patient account owner and assigned clinical staff during active consented care.",
          recipientsHi = "प्रमाणित मरीज खाता धारक और सक्रिय सहमति वाली देखभाल के दौरान नियुक्त क्लिनिकल स्टाफ।",
          isOptional = true,
          workflowImpactEn = "Withdrawing stops optional clinical profile sharing with care providers.",
          workflowImpactHi = "सहमति वापस लेने पर देखभाल प्रदाताओं के साथ वैकल्पिक क्लिनिकल प्रोफ़ाइल साझाकरण बंद हो जाता है।",
          isGranted = false,
          consentVersion = "1.0",
          grantedAt = null,
          revokedAt = null,
          updatedAt = null
        ),
        GranularConsentPurposeDto(
          purpose = "EMERGENCY_CONTACT_DISCLOSURE",
          titleEn = "Emergency Contact Disclosure During SOS / Clinical Escalation",
          titleHi = "आपातकालीन SOS / क्लिनिकल स्थिति में आपातकालीन संपर्क साझाकरण",
          descriptionEn = "Allows your designated family or emergency contacts to be contacted if an urgent safety concern arises during an active home visit.",
          descriptionHi = "सक्रिय होम विज़िट के दौरान कोई तात्कालिक सुरक्षा आवश्यकता उत्पन्न होने पर आपके नामित परिवार या आपातकालीन संपर्कों से संपर्क करने की अनुमति देता है।",
          dataSharedEn = "Emergency contact name, relationship, and phone number.",
          dataSharedHi = "आपातकालीन संपर्क का नाम, संबंध और फ़ोन नंबर।",
          recipientsEn = "Assigned clinical care provider or Operations Admin strictly during an active visit emergency.",
          recipientsHi = "केवल सक्रिय विज़िट आपातकाल के दौरान नियुक्त क्लिनिकल प्रदाता या ऑपरेशंस एडमिन।",
          isOptional = true,
          workflowImpactEn = "Optional consent. You can use AYUVDWAR without granting this consent, or withdraw it anytime.",
          workflowImpactHi = "वैकल्पिक सहमति। आप इस सहमति के बिना भी आयुव्द्वार का उपयोग कर सकते हैं या इसे कभी भी वापस ले सकते हैं।",
          isGranted = false,
          consentVersion = "1.0",
          grantedAt = null,
          revokedAt = null,
          updatedAt = null
        )
      )
    }

    private fun parseSectionsArray(arr: JSONArray?): List<BilingualDocumentSectionDto> {
      if (arr == null) return emptyList()
      val list = mutableListOf<BilingualDocumentSectionDto>()
      for (i in 0 until arr.length()) {
        val obj = arr.optJSONObject(i) ?: continue
        val title = obj.optJSONObject("title")
        val body = obj.optJSONObject("body")
        list.add(
          BilingualDocumentSectionDto(
            sectionId = obj.optString("sectionId", "sec_$i"),
            titleEn = title?.optString("en", "") ?: "",
            titleHi = title?.optString("hi", "") ?: "",
            bodyEn = body?.optString("en", "") ?: "",
            bodyHi = body?.optString("hi", "") ?: "",
            requiresOwnerConfirmation = obj.optBoolean("requiresOwnerConfirmation", false)
          )
        )
      }
      return list
    }

    fun parseLegalDocumentsJson(json: JSONObject): LegalDocumentsDto {
      val pp = json.optJSONObject("privacyPolicy") ?: return getDefaultBilingualLegalDocuments()
      val tc = json.optJSONObject("termsAndConditions") ?: return getDefaultBilingualLegalDocuments()
      val notice = pp.optJSONObject("ownerConfirmationNotice")
      val disclaimer = tc.optJSONObject("nonEmergencyMedicalDisclaimer")
      val placeholdersArr = pp.optJSONArray("placeholdersRequiringOwnerConfirmation") ?: JSONArray()
      val placeholders = (0 until placeholdersArr.length()).mapNotNull { i ->
        placeholdersArr.optString(i).takeIf { it.isNotBlank() }
      }

      return LegalDocumentsDto(
        privacyPolicyVersion = pp.optString("version", "2026.11-DPDP-v1"),
        privacyPolicyLastUpdated = pp.optString("lastUpdatedDate", "2026-11-25"),
        ownerConfirmationNoticeEn = notice?.optString("en", "") ?: "",
        ownerConfirmationNoticeHi = notice?.optString("hi", "") ?: "",
        placeholdersRequiringOwnerConfirmation = placeholders,
        privacyPolicySections = parseSectionsArray(pp.optJSONArray("sections")),
        termsVersion = tc.optString("version", "2026.11-TERMS-v1"),
        termsLastUpdated = tc.optString("lastUpdatedDate", "2026-11-25"),
        nonEmergencyDisclaimerEn = disclaimer?.optString("en", "") ?: "",
        nonEmergencyDisclaimerHi = disclaimer?.optString("hi", "") ?: "",
        termsSections = parseSectionsArray(tc.optJSONArray("sections"))
      )
    }

    fun parseConsentDashboardJson(json: JSONObject): ConsentDashboardDto {
      val consentsArr = json.optJSONArray("consents") ?: JSONArray()
      val historyArr = json.optJSONArray("history") ?: JSONArray()

      val consents = mutableListOf<GranularConsentPurposeDto>()
      for (i in 0 until consentsArr.length()) {
        val obj = consentsArr.optJSONObject(i) ?: continue
        val title = obj.optJSONObject("title")
        val desc = obj.optJSONObject("description")
        val shared = obj.optJSONObject("dataShared")
        val rec = obj.optJSONObject("recipients")
        val impact = obj.optJSONObject("workflowImpactOnWithdrawal")
        val status = obj.optJSONObject("currentStatus")
        consents.add(
          GranularConsentPurposeDto(
            purpose = obj.optString("purpose", ""),
            titleEn = title?.optString("en", "") ?: "",
            titleHi = title?.optString("hi", "") ?: "",
            descriptionEn = desc?.optString("en", "") ?: "",
            descriptionHi = desc?.optString("hi", "") ?: "",
            dataSharedEn = shared?.optString("en", "") ?: "",
            dataSharedHi = shared?.optString("hi", "") ?: "",
            recipientsEn = rec?.optString("en", "") ?: "",
            recipientsHi = rec?.optString("hi", "") ?: "",
            isOptional = obj.optBoolean("isOptional", true),
            workflowImpactEn = impact?.optString("en", "") ?: "",
            workflowImpactHi = impact?.optString("hi", "") ?: "",
            isGranted = status?.optBoolean("isGranted", false) ?: false,
            consentVersion = status?.optString("consentVersion", "1.0") ?: "1.0",
            grantedAt = status?.optString("grantedAt")?.takeIf { it.isNotBlank() && it != "null" },
            revokedAt = status?.optString("revokedAt")?.takeIf { it.isNotBlank() && it != "null" },
            updatedAt = status?.optString("updatedAt")?.takeIf { it.isNotBlank() && it != "null" }
          )
        )
      }

      val history = mutableListOf<ConsentHistoryEntryDto>()
      for (i in 0 until historyArr.length()) {
        val obj = historyArr.optJSONObject(i) ?: continue
        history.add(
          ConsentHistoryEntryDto(
            eventId = obj.optString("eventId", ""),
            purpose = obj.optString("purpose", ""),
            action = obj.optString("action", ""),
            isGranted = obj.optBoolean("isGranted", false),
            consentVersion = obj.optString("consentVersion", "1.0"),
            timestamp = obj.optString("timestamp", "")
          )
        )
      }

      return ConsentDashboardDto(
        consents = if (consents.isNotEmpty()) consents else getDefaultGranularConsentCatalog(),
        history = history
      )
    }

    fun parseRetentionSummaryJson(json: JSONObject): AccountRetentionSummaryDto {
      val blockersArr = json.optJSONArray("activeBlockerReasons") ?: JSONArray()
      val exceptionsArr = json.optJSONArray("legalRetentionExceptions") ?: JSONArray()
      return AccountRetentionSummaryDto(
        activeHomeCareBookingsCount = json.optInt("activeHomeCareBookingsCount", 0),
        activeMarketplaceBookingsCount = json.optInt("activeMarketplaceBookingsCount", 0),
        openDisputesCount = json.optInt("openDisputesCount", 0),
        pendingRefundsCount = json.optInt("pendingRefundsCount", 0),
        completedClinicalVisitsRetainedCount = json.optInt("completedClinicalVisitsRetainedCount", 0),
        financialLedgerEntriesRetainedCount = json.optInt("financialLedgerEntriesRetainedCount", 0),
        hasActiveBlockers = json.optBoolean("hasActiveBlockers", false),
        activeBlockerReasons = (0 until blockersArr.length()).mapNotNull { i ->
          blockersArr.optString(i).takeIf { it.isNotBlank() }
        },
        legalRetentionExceptions = (0 until exceptionsArr.length()).mapNotNull { i ->
          exceptionsArr.optString(i).takeIf { it.isNotBlank() }
        }
      )
    }

    fun parseAccountLifecycleRequestJson(json: JSONObject): AccountLifecycleRequestDto {
      val retentionObj = json.optJSONObject("retentionSummary") ?: JSONObject()
      return AccountLifecycleRequestDto(
        requestId = json.optString("requestId", ""),
        referenceId = json.optString("referenceId", ""),
        patientUserId = json.optString("patientUserId", ""),
        patientId = json.optString("patientId").takeIf { it.isNotBlank() && it != "null" },
        requestType = json.optString("requestType", "TEMPORARY_DEACTIVATION"),
        status = json.optString("status", "SUBMITTED_PENDING_REVIEW"),
        reason = json.optString("reason", ""),
        confirmedConsequences = json.optBoolean("confirmedConsequences", true),
        retentionSummary = parseRetentionSummaryJson(retentionObj),
        adminReviewNotes = json.optString("adminReviewNotes").takeIf { it.isNotBlank() && it != "null" },
        createdAt = json.optString("createdAt", ""),
        updatedAt = json.optString("updatedAt", "")
      )
    }

    fun parseDataRightsRequestJson(json: JSONObject): DataRightsRequestDto {
      val fieldsArr = json.optJSONArray("targetFields") ?: JSONArray()
      return DataRightsRequestDto(
        requestId = json.optString("requestId", ""),
        referenceId = json.optString("referenceId", ""),
        patientUserId = json.optString("patientUserId", ""),
        requestType = json.optString("requestType", "DATA_PORTABILITY_COPY"),
        status = json.optString("status", "SUBMITTED"),
        targetFields = (0 until fieldsArr.length()).mapNotNull { i ->
          fieldsArr.optString(i).takeIf { it.isNotBlank() }
        },
        details = json.optString("details", ""),
        resolutionNotes = json.optString("resolutionNotes").takeIf { it.isNotBlank() && it != "null" },
        createdAt = json.optString("createdAt", "")
      )
    }

    fun parsePrivacyGrievanceJson(json: JSONObject): PrivacyGrievanceDto {
      return PrivacyGrievanceDto(
        grievanceId = json.optString("grievanceId", ""),
        referenceId = json.optString("referenceId", ""),
        patientUserId = json.optString("patientUserId", ""),
        category = json.optString("category", "OTHER_PRIVACY_GRIEVANCE"),
        subject = json.optString("subject", ""),
        description = json.optString("description", ""),
        preferredContactMobile = json.optString("preferredContactMobile").takeIf { it.isNotBlank() && it != "null" },
        status = json.optString("status", "OPEN"),
        resolutionNotes = json.optString("resolutionNotes").takeIf { it.isNotBlank() && it != "null" },
        createdAt = json.optString("createdAt", "")
      )
    }

    fun parsePersonalDataExportJson(json: JSONObject): PersonalDataExportDto {
      val dp = json.optJSONObject("dataPrincipal") ?: JSONObject()
      val addr = dp.optJSONObject("address") ?: JSONObject()
      val consentsArr = json.optJSONArray("consents") ?: JSONArray()
      val hcArr = json.optJSONArray("homeCareBookings") ?: JSONArray()
      val mpArr = json.optJSONArray("marketplaceBookings") ?: JSONArray()
      return PersonalDataExportDto(
        exportReferenceId = json.optString("exportReferenceId", ""),
        generatedAt = json.optString("generatedAt", ""),
        patientId = dp.optString("patientId", ""),
        fullName = dp.optString("fullName", ""),
        mobile = dp.optString("mobile", ""),
        bloodGroupDisplay = dp.optString("bloodGroupDisplay", "Not Specified"),
        city = addr.optString("city").takeIf { it.isNotBlank() && it != "null" },
        pincode = addr.optString("pincode").takeIf { it.isNotBlank() && it != "null" },
        consentsCount = consentsArr.length(),
        homeCareBookingsCount = hcArr.length(),
        marketplaceBookingsCount = mpArr.length(),
        rawExportJson = json.toString(2)
      )
    }
  }

  private fun checkProtectedSessionGuard(): BackendApiResult<Nothing>? {
    val repo = authRepository
    if (repo != null) {
      val currentSession = repo.sessionState.value
      if (currentSession.appSessionState == AppSessionState.OFFLINE_UNVERIFIED) {
        return BackendApiResult.OfflineMode(
          messageEn = "Offline unverified session: Server verification (/api/v1/auth/me) is required before submitting privacy or account requests.",
          messageHi = "ऑफ़लाइन असत्यापित सत्र: गोपनीयता या खाता अनुरोध भेजने से पहले सर्वर सत्यापन आवश्यक है।"
        )
      }
      if (!repo.isServerAuthenticated()) {
        return BackendApiResult.Unauthorized(
          code = BackendErrorCodes.UNAUTHORIZED,
          reason = SessionInvalidationReason.UNAUTHORIZED,
          messageEn = "Verified server session required for Patient Privacy & Data Rights.",
          messageHi = "मरीज गोपनीयता एवं डेटा अधिकार के लिए सत्यापित सर्वर सत्र आवश्यक है।"
        )
      }
    } else if (!backendClient.hasActiveSessionToken() && backendClient.isBackendConfigured) {
      return BackendApiResult.Unauthorized(
        code = BackendErrorCodes.UNAUTHORIZED,
        reason = SessionInvalidationReason.UNAUTHORIZED,
        messageEn = "Please sign in with your verified AYUVDWAR account to manage server privacy & data rights.",
        messageHi = "कृपया सर्वर गोपनीयता एवं डेटा अधिकार प्रबंधित करने के लिए अपने सत्यापित खाते से लॉगिन करें।"
      )
    }
    return null
  }

  suspend fun fetchLegalDocuments(): BackendApiResult<LegalDocumentsDto> {
    if (!backendClient.isBackendConfigured) {
      return BackendApiResult.Success(
        data = getDefaultBilingualLegalDocuments(),
        statusCode = 200,
        requestId = "local-legal-docs"
      )
    }
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/privacy/documents",
      requiresAuth = false,
      responseParser = ::parseLegalDocumentsJson
    )
  }

  suspend fun fetchConsentDashboard(): BackendApiResult<ConsentDashboardDto> {
    checkProtectedSessionGuard()?.let { return it }
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/patient/privacy/consents",
      requiresAuth = true,
      responseParser = ::parseConsentDashboardJson
    )
  }

  /**
   * Grants or withdraws a single granular consent purpose (never bundled).
   */
  suspend fun updateSingleConsent(
    purpose: String,
    isGranted: Boolean,
    consentVersion: String = "1.0",
    withdrawalReason: String? = null
  ): BackendApiResult<SingleConsentUpdateResultDto> {
    require(purpose.isNotBlank()) { "Consent purpose must not be blank" }
    checkProtectedSessionGuard()?.let { return it }
    val body = JSONObject().apply {
      put("purpose", purpose.trim())
      put("isGranted", isGranted)
      put("consentVersion", consentVersion.trim())
      if (!withdrawalReason.isNullOrBlank()) {
        put("withdrawalReason", withdrawalReason.trim())
      }
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/patient/privacy/consents",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = { json ->
        val consentObj = json.optJSONObject("consent") ?: json
        SingleConsentUpdateResultDto(
          purpose = consentObj.optString("purpose", purpose),
          isGranted = consentObj.optBoolean("isGranted", isGranted),
          consentVersion = consentObj.optString("consentVersion", consentVersion),
          grantedAt = consentObj.optString("grantedAt").takeIf { it.isNotBlank() && it != "null" },
          revokedAt = consentObj.optString("revokedAt").takeIf { it.isNotBlank() && it != "null" },
          activeBookingWarning = json.optString("activeBookingWarning").takeIf { it.isNotBlank() && it != "null" }
        )
      }
    )
  }

  suspend fun fetchRetentionSummary(): BackendApiResult<AccountRetentionSummaryDto> {
    checkProtectedSessionGuard()?.let { return it }
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/patient/privacy/retention-summary",
      requiresAuth = true,
      responseParser = ::parseRetentionSummaryJson
    )
  }

  /**
   * Submits an Account Deactivation (`TEMPORARY_DEACTIVATION`) or Permanent Account Deletion (`PERMANENT_DELETION`)
   * request with mandatory confirmation before submission.
   */
  suspend fun submitAccountLifecycleRequest(
    requestType: String,
    reason: String,
    confirmUnderstandConsequences: Boolean
  ): BackendApiResult<AccountLifecycleRequestDto> {
    checkProtectedSessionGuard()?.let { return it }
    if (!confirmUnderstandConsequences) {
      return BackendApiResult.ValidationError(
        messageEn = "Please confirm that you understand the impact of account deactivation/deletion before submitting.",
        messageHi = "कृपया अनुरोध भेजने से पहले पुष्टि करें कि आप खाता निष्क्रियता/विलोपन के प्रभावों को समझते हैं।",
        fieldIssues = listOf("confirmUnderstandConsequences: Confirmation required"),
        requestId = UUID.randomUUID().toString()
      )
    }
    if (reason.trim().length < 5) {
      return BackendApiResult.ValidationError(
        messageEn = "Please enter a brief reason (at least 5 characters) for your account request.",
        messageHi = "कृपया अपने खाता अनुरोध के लिए संक्षिप्त कारण (कम से कम 5 अक्षर) दर्ज करें।",
        fieldIssues = listOf("reason: Minimum 5 characters required"),
        requestId = UUID.randomUUID().toString()
      )
    }
    val body = JSONObject().apply {
      put("requestType", requestType.trim())
      put("reason", reason.trim())
      put("confirmUnderstandConsequences", true)
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/patient/privacy/account-requests",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = ::parseAccountLifecycleRequestJson
    )
  }

  suspend fun listAccountLifecycleRequests(): BackendApiResult<List<AccountLifecycleRequestDto>> {
    checkProtectedSessionGuard()?.let { return it }
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/patient/privacy/account-requests",
      requiresAuth = true,
      responseParser = { json ->
        val arr = json.optJSONArray("items") ?: JSONArray()
        (0 until arr.length()).mapNotNull { i ->
          arr.optJSONObject(i)?.let(::parseAccountLifecycleRequestJson)
        }
      }
    )
  }

  suspend fun exportPersonalData(): BackendApiResult<PersonalDataExportDto> {
    checkProtectedSessionGuard()?.let { return it }
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/patient/privacy/data-export",
      requiresAuth = true,
      responseParser = ::parsePersonalDataExportJson
    )
  }

  suspend fun submitDataRightsRequest(
    requestType: String,
    targetFields: List<String>,
    details: String,
    proposedCity: String? = null,
    proposedPincode: String? = null
  ): BackendApiResult<DataRightsRequestDto> {
    checkProtectedSessionGuard()?.let { return it }
    if (targetFields.isEmpty()) {
      return BackendApiResult.ValidationError(
        messageEn = "Please select at least one data field for your request.",
        messageHi = "कृपया अपने अनुरोध के लिए कम से कम एक डेटा फ़ील्ड चुनें।",
        fieldIssues = listOf("targetFields: At least 1 field required"),
        requestId = UUID.randomUUID().toString()
      )
    }
    if (details.trim().length < 5) {
      return BackendApiResult.ValidationError(
        messageEn = "Please provide details (at least 5 characters) for your data-rights request.",
        messageHi = "कृपया अपने डेटा-अधिकार अनुरोध के लिए विवरण (कम से कम 5 अक्षर) दर्ज करें।",
        fieldIssues = listOf("details: Minimum 5 characters required"),
        requestId = UUID.randomUUID().toString()
      )
    }
    val body = JSONObject().apply {
      put("requestType", requestType.trim())
      val fieldsArr = JSONArray()
      targetFields.forEach { fieldsArr.put(it.trim()) }
      put("targetFields", fieldsArr)
      put("details", details.trim())
      if (!proposedCity.isNullOrBlank() || !proposedPincode.isNullOrBlank()) {
        val corrections = JSONObject()
        if (!proposedCity.isNullOrBlank()) corrections.put("city", proposedCity.trim())
        if (!proposedPincode.isNullOrBlank()) corrections.put("pincode", proposedPincode.trim())
        put("proposedCorrections", corrections)
      }
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/patient/privacy/data-rights-requests",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = ::parseDataRightsRequestJson
    )
  }

  suspend fun listDataRightsRequests(): BackendApiResult<List<DataRightsRequestDto>> {
    checkProtectedSessionGuard()?.let { return it }
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/patient/privacy/data-rights-requests",
      requiresAuth = true,
      responseParser = { json ->
        val arr = json.optJSONArray("items") ?: JSONArray()
        (0 until arr.length()).mapNotNull { i ->
          arr.optJSONObject(i)?.let(::parseDataRightsRequestJson)
        }
      }
    )
  }

  suspend fun submitPrivacyGrievance(
    category: String,
    subject: String,
    description: String,
    preferredContactMobile: String? = null
  ): BackendApiResult<PrivacyGrievanceDto> {
    checkProtectedSessionGuard()?.let { return it }
    if (subject.trim().length < 4 || description.trim().length < 10) {
      return BackendApiResult.ValidationError(
        messageEn = "Please enter a subject (4+ chars) and detailed grievance description (10+ chars).",
        messageHi = "कृपया विषय (4+ अक्षर) और विस्तृत शिकायत विवरण (10+ अक्षर) दर्ज करें।",
        fieldIssues = listOf("description: Minimum 10 characters required"),
        requestId = UUID.randomUUID().toString()
      )
    }
    val body = JSONObject().apply {
      put("category", category.trim())
      put("subject", subject.trim())
      put("description", description.trim())
      if (!preferredContactMobile.isNullOrBlank()) {
        put("preferredContactMobile", preferredContactMobile.trim())
      }
    }
    return backendClient.executeJsonRequest(
      method = "POST",
      path = "/api/v1/patient/privacy/grievances",
      requiresAuth = true,
      requestBodyJson = body,
      responseParser = ::parsePrivacyGrievanceJson
    )
  }

  suspend fun listPrivacyGrievances(): BackendApiResult<List<PrivacyGrievanceDto>> {
    checkProtectedSessionGuard()?.let { return it }
    return backendClient.executeJsonRequest(
      method = "GET",
      path = "/api/v1/patient/privacy/grievances",
      requiresAuth = true,
      responseParser = { json ->
        val arr = json.optJSONArray("items") ?: JSONArray()
        (0 until arr.length()).mapNotNull { i ->
          arr.optJSONObject(i)?.let(::parsePrivacyGrievanceJson)
        }
      }
    )
  }
}
