package com.example.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.data.preferences.LegalAcceptanceRecord
import com.example.data.remote.BackendPrivacyRepository
import com.example.data.remote.BilingualDocumentSectionDto
import com.example.data.remote.LegalDocumentsDto
import com.example.ui.theme.*
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * The 6 authoritative document types in the Centralized NityaAyu Document Management System.
 * No screen duplicates full policy text; all screens open or reference this single authoritative catalog.
 */
enum class AuthoritativeDocumentKey(
  val docId: String,
  val titleEn: String,
  val titleHi: String
) {
  TERMS_AND_CONDITIONS(
    docId = "terms_and_conditions",
    titleEn = "Terms & Conditions",
    titleHi = "नियम एवं शर्तें (Terms & Conditions)"
  ),
  PRIVACY_POLICY(
    docId = "privacy_policy",
    titleEn = "Privacy Policy (DPDP)",
    titleHi = "गोपनीयता नीति (Privacy Policy)"
  ),
  HEALTHCARE_DATA_POLICY(
    docId = "healthcare_data_policy",
    titleEn = "Healthcare Data Usage Policy",
    titleHi = "स्वास्थ्य डेटा उपयोग नीति"
  ),
  CANCELLATION_AND_REFUND_POLICY(
    docId = "cancellation_refund_policy",
    titleEn = "Cancellation & Refund Policy",
    titleHi = "बुकिंग रद्दीकरण एवं रिफंड नीति"
  ),
  PARTNER_TERMS_AND_CONDITIONS(
    docId = "partner_terms_and_conditions",
    titleEn = "Partner Terms & Conditions",
    titleHi = "स्वास्थ्य पार्टनर नियम एवं शर्तें"
  ),
  EMERGENCY_DISCLAIMER(
    docId = "emergency_disclaimer",
    titleEn = "Emergency Medical Disclaimer",
    titleHi = "आपातकालीन चिकित्सा अस्वीकरण"
  )
}

data class AuthoritativeDocumentPayload(
  val key: AuthoritativeDocumentKey,
  val version: String,
  val lastUpdated: String,
  val summaryBannerEn: String,
  val summaryBannerHi: String,
  val sections: List<BilingualDocumentSectionDto>
)

/**
 * Purpose-specific contextual consent types requested strictly at the point of use.
 * Each disclosure explicitly answers the 6 mandatory questions:
 * 1. What information will be accessed
 * 2. Why it is required
 * 3. Who will receive it
 * 4. What purpose it serves
 * 5. Whether it is optional or necessary
 * 6. How the user can withdraw permission
 */
enum class ContextualConsentPurpose(
  val purposeCode: String,
  val isBackendSyncedPatientPurpose: Boolean,
  val defaultVersion: String,
  val titleEn: String,
  val titleHi: String,
  val whatInformationEn: String,
  val whatInformationHi: String,
  val whyRequiredEn: String,
  val whyRequiredHi: String,
  val whoReceivesEn: String,
  val whoReceivesHi: String,
  val purposeServedEn: String,
  val purposeServedHi: String,
  val optionalOrNecessaryEn: String,
  val optionalOrNecessaryHi: String,
  val howToWithdrawEn: String,
  val howToWithdrawHi: String
) {
  HOME_CARE_CLINICAL_DELIVERY(
    purposeCode = "HOME_CARE_CLINICAL_DELIVERY",
    isBackendSyncedPatientPurpose = true,
    defaultVersion = "2026.11-DPDP-v1",
    titleEn = "Home-Care Nursing & Caregiver Visit Consent",
    titleHi = "होम-केयर नर्सिंग एवं केयरगिवर विज़िट सहमति",
    whatInformationEn = "Patient name, home visit address, 6-digit PIN code, selected shift schedule, and patient-provided care notes.",
    whatInformationHi = "मरीज का नाम, होम विज़िट का पता, 6-अंकीय पिनकोड, चयनित शिफ्ट समय और देखभाल निर्देश।",
    whyRequiredEn = "Visiting staff nurses and GDA caregivers need your address and care requirements to travel to your home and deliver safe shift care.",
    whyRequiredHi = "आपके घर आकर सुरक्षित नर्सिंग और देखभाल सेवा प्रदान करने के लिए स्टाफ नर्स और जीडीए केयरगिवर को आपके पते और निर्देशों की आवश्यकता होती है।",
    whoReceivesEn = "Only the assigned verified Home-Care nurse/caregiver and Operations Admin coordinating your shift (Finance Admin is blocked).",
    whoReceivesHi = "केवल आपकी शिफ्ट के लिए नियुक्त सत्यापित नर्स/केयरगिवर और ऑपरेशंस एडमिन (फाइनेंस एडमिन के लिए अवरुद्ध)।",
    purposeServedEn = "Fulfilling your requested Home-Care nursing, GDA caregiver, or physiotherapy shift visit.",
    purposeServedHi = "आपके द्वारा अनुरोधित होम-केयर नर्सिंग, जीडीए या फिजियोथेरेपी विज़िट को पूरा करना।",
    optionalOrNecessaryEn = "Optional for general app browsing; necessary only when you submit a Home-Care visit booking.",
    optionalOrNecessaryHi = "सामान्य ऐप उपयोग के लिए वैकल्पिक; केवल होम-केयर विज़िट बुक करते समय आवश्यक।",
    howToWithdrawEn = "You can withdraw this consent anytime in Records -> Privacy & Permissions -> Consents. Withdrawing stops future Home-Care bookings.",
    howToWithdrawHi = "आप 'रिकॉर्ड्स -> गोपनीयता एवं सहमति' में जाकर कभी भी यह सहमति वापस ले सकते हैं। वापस लेने पर भविष्य की होम-केयर बुकिंग रुक जाएगी।"
  ),
  MARKETPLACE_SERVICE_DELIVERY(
    purposeCode = "MARKETPLACE_SERVICE_DELIVERY",
    isBackendSyncedPatientPurpose = true,
    defaultVersion = "2026.11-DPDP-v1",
    titleEn = "Partner Marketplace Service Booking Consent",
    titleHi = "पार्टनर मार्केटप्लेस सेवा बुकिंग सहमति",
    whatInformationEn = "Patient name, selected appointment slot, home visit/delivery address, and optional symptom/clinical notes. (Your 6-digit Completion OTP is never shared automatically.)",
    whatInformationHi = "मरीज का नाम, चयनित समय स्लॉट, सेवा/डिलीवरी पता और ऐच्छिक लक्षण नोट्स। (आपका 6-अंकीय पूर्णता OTP स्वतः साझा नहीं किया जाता।)",
    whyRequiredEn = "The verified Doctor, Diagnostic Lab, Phlebotomist, Nurse, Pharmacy, or Hospital Partner you choose requires your booking details to deliver the service.",
    whyRequiredHi = "आपके द्वारा चुने गए सत्यापित डॉक्टर, लैब, सैंपल कलेक्टर, नर्स, फार्मेसी या अस्पताल पार्टनर को सेवा देने हेतु बुकिंग विवरण की आवश्यकता होती है।",
    whoReceivesEn = "Strictly the VERIFIED_APPROVED healthcare partner you book and Operations Admin. Finance Admin is blocked by the Clinical Firewall.",
    whoReceivesHi = "केवल वह सत्यापित (VERIFIED_APPROVED) पार्टनर जिसके साथ आप बुकिंग कर रहे हैं और ऑपरेशंस एडमिन।",
    purposeServedEn = "Scheduling and delivering your booked consultation, lab sample collection, nursing care, or medicine delivery.",
    purposeServedHi = "आपकी बुक की गई डॉक्टर परामर्श, लैब जांच, नर्सिंग या दवा डिलीवरी सेवा को पूरा करना।",
    optionalOrNecessaryEn = "Optional for browsing the catalog; necessary only when confirming a Partner Marketplace booking.",
    optionalOrNecessaryHi = "सेवा कैटलॉग देखने के लिए वैकल्पिक; केवल पार्टनर बुकिंग कन्फर्म करते समय आवश्यक।",
    howToWithdrawEn = "Withdraw anytime from Records -> Privacy & Permissions -> Consents. Withdrawal prevents future partner bookings.",
    howToWithdrawHi = "'रिकॉर्ड्स -> गोपनीयता एवं सहमति' से कभी भी वापस लें। वापस लेने पर नई पार्टनर बुकिंग बंद हो जाएगी।"
  ),
  CARE_RECORD_PROCESSING(
    purposeCode = "CARE_RECORD_PROCESSING",
    isBackendSyncedPatientPurpose = true,
    defaultVersion = "2026.11-DPDP-v1",
    titleEn = "Self-Reported Health Profile & Vitals Processing Consent",
    titleHi = "स्वयं दर्ज स्वास्थ्य प्रोफ़ाइल एवं वाइटल्स सहमति",
    whatInformationEn = "Self-reported blood group, known allergies, city/PIN code, and self-reported vitals (BP, pulse, SpO2, blood glucose).",
    whatInformationHi = "स्वयं दर्ज रक्त समूह, ज्ञात एलर्जी, शहर/पिनकोड और स्वयं मापे गए वाइटल्स (BP, पल्स, SpO2, शुगर)।",
    whyRequiredEn = "To store your health profile on your device and optionally synchronize your profile with your authenticated AYUVDWAR account.",
    whyRequiredHi = "आपकी स्वास्थ्य प्रोफ़ाइल को सुरक्षित रखने और आपके प्रमाणित आयुव्द्वार खाते के साथ सिंक करने के लिए।",
    whoReceivesEn = "Your authenticated patient account and, only during active consented bookings, your assigned clinician.",
    whoReceivesHi = "आपका प्रमाणित मरीज खाता और केवल सक्रिय बुकिंग के दौरान नियुक्त चिकित्सक/नर्स।",
    purposeServedEn = "Maintaining your patient-reported health summary (always labeled PATIENT_REPORTED).",
    purposeServedHi = "आपका स्वयं दर्ज स्वास्थ्य विवरण सुरक्षित रखना (हमेशा PATIENT_REPORTED के रूप में चिह्नित)।",
    optionalOrNecessaryEn = "Completely optional. You can use AYUVDWAR without entering blood group, allergies, or vitals.",
    optionalOrNecessaryHi = "पूर्णतः वैकल्पिक। आप रक्त समूह, एलर्जी या वाइटल्स दर्ज किए बिना भी ऐप का उपयोग कर सकते हैं।",
    howToWithdrawEn = "Withdraw anytime in Records -> Privacy & Permissions -> Consents or delete individual vital entries directly.",
    howToWithdrawHi = "'रिकॉर्ड्स -> गोपनीयता एवं सहमति' में जाकर कभी भी सहमति वापस लें या वाइटल्स प्रविष्टि हटाएं।"
  ),
  EMERGENCY_CONTACT_DISCLOSURE(
    purposeCode = "EMERGENCY_CONTACT_DISCLOSURE",
    isBackendSyncedPatientPurpose = true,
    defaultVersion = "2026.11-DPDP-v1",
    titleEn = "Emergency Contact & Family Care Circle Consent",
    titleHi = "आपातकालीन संपर्क एवं परिवार देखभाल सहमति",
    whatInformationEn = "Emergency contact person's name, relationship, and phone number.",
    whatInformationHi = "आपातकालीन संपर्क व्यक्ति का नाम, संबंध और फ़ोन नंबर।",
    whyRequiredEn = "Allows quick one-tap dialing during an SOS event and permits contacting your family caregiver if an urgent safety issue occurs during a home visit.",
    whyRequiredHi = "SOS आपातकाल में त्वरित कॉल करने और होम विज़िट के दौरान आकस्मिक स्थिति में परिजनों को सूचित करने के लिए।",
    whoReceivesEn = "Stored locally in your isolated Room database; disclosed to assigned care staff only during an active visit emergency.",
    whoReceivesHi = "आपके डिवाइस के सुरक्षित Room डेटाबेस में संग्रहीत; केवल आपातकालीन स्थिति में देखभाल स्टाफ को।",
    purposeServedEn = "Emergency family coordination and patient safety escalation.",
    purposeServedHi = "आपातकालीन पारिवारिक समन्वय और मरीज सुरक्षा।",
    optionalOrNecessaryEn = "Optional. 108 National Ambulance dialing works even without adding personal emergency contacts.",
    optionalOrNecessaryHi = "वैकल्पिक। व्यक्तिगत संपर्क जोड़े बिना भी 108 एम्बुलेंस कॉल सुविधा काम करती है।",
    howToWithdrawEn = "Withdraw anytime in Records -> Privacy & Permissions -> Consents or delete contacts on the Emergency SOS screen.",
    howToWithdrawHi = "'रिकॉर्ड्स -> गोपनीयता एवं सहमति' से सहमति वापस लें या SOS स्क्रीन से संपर्क हटाएं।"
  ),
  VOICE_ASSISTANT_DISCLOSURE(
    purposeCode = "VOICE_ASSISTANT_DISCLOSURE",
    isBackendSyncedPatientPurpose = false,
    defaultVersion = "2026.11-DPDP-v1",
    titleEn = "AYUVDWAR Voice Assistant Status Access Consent",
    titleHi = "आयुव्द्वार वाणी सहायक स्थिति उपयोग सहमति",
    whatInformationEn = "Read-only summary counts of your local medicine reminders, self-reported vitals count, and saved emergency contacts count (no audio recording is uploaded).",
    whatInformationHi = "आपके स्थानीय दवा रिमाइंडर, स्वयं दर्ज वाइटल्स और आपातकालीन संपर्कों की संख्या का सारांश (कोई ऑडियो रिकॉर्डिंग सर्वर पर नहीं भेजी जाती)।",
    whyRequiredEn = "To generate truthful bilingual (Hindi/English) status summaries and quick navigation prompts inside the AYUVDWAR Voice Assistant.",
    whyRequiredHi = "आयुव्द्वार वाणी सहायक में आपकी वास्तविक स्थानीय स्थिति और त्वरित नेविगेशन विकल्प दिखाने के लिए।",
    whoReceivesEn = "Processed strictly on your device inside the app. No external AI or third-party voice server receives your data.",
    whoReceivesHi = "केवल आपके डिवाइस के भीतर प्रोसेस किया जाता है। किसी बाहरी सर्वर को डेटा नहीं भेजा जाता।",
    purposeServedEn = "Assisting rural and bilingual users in checking dose reminders and opening SOS or records.",
    purposeServedHi = "द्विभाषी मार्गदर्शन द्वारा दवा समय, रिकॉर्ड्स और SOS तक आसान पहुंच।",
    optionalOrNecessaryEn = "Completely optional. All screens remain directly accessible via standard buttons and tabs.",
    optionalOrNecessaryHi = "पूर्णतः वैकल्पिक। सभी स्क्रीन सामान्य बटन और टैब से सीधे खोली जा सकती हैं।",
    howToWithdrawEn = "Withdraw anytime from Records -> Privacy & Permissions -> Consents.",
    howToWithdrawHi = "'रिकॉर्ड्स -> गोपनीयता एवं सहमति' में जाकर कभी भी वापस लें।"
  ),
  MEDICINE_NOTIFICATION_DISCLOSURE(
    purposeCode = "MEDICINE_NOTIFICATION_DISCLOSURE",
    isBackendSyncedPatientPurpose = false,
    defaultVersion = "2026.11-DPDP-v1",
    titleEn = "Medicine Dose Reminder Notification Permission",
    titleHi = "दवा अनुस्मारक (Notification) अनुमति",
    whatInformationEn = "Medicine name, dosage label, and scheduled reminder time stored in your local Room database.",
    whatInformationHi = "आपके स्थानीय Room डेटाबेस में सहेजा गया दवा का नाम, खुराक और निर्धारित समय।",
    whyRequiredEn = "Android requires notification permission (POST_NOTIFICATIONS) to ring and display timely medication dose alerts when the app is in the background.",
    whyRequiredHi = "ऐप बंद होने पर भी सही समय पर दवा की याद दिलाने वाले अलर्ट दिखाने के लिए Android नोटिफिकेशन अनुमति आवश्यक है।",
    whoReceivesEn = "Android OS local notification & AlarmManager on your device only. Never transmitted to external marketing servers.",
    whoReceivesHi = "केवल आपके फ़ोन का स्थानीय Android सिस्टम (AlarmManager)। किसी बाहरी सर्वर को नहीं भेजा जाता।",
    purposeServedEn = "Timely local medication adherence alerts and snooze/mark-taken reminders.",
    purposeServedHi = "समय पर दवा लेने के लिए स्थानीय अलार्म और रिमाइंडर दिखाना।",
    optionalOrNecessaryEn = "Optional. You can view your saved medicine list in-app without OS notifications, or grant it when scheduling alarms.",
    optionalOrNecessaryHi = "वैकल्पिक। आप बिना नोटिफिकेशन के भी ऐप में दवा सूची देख सकते हैं।",
    howToWithdrawEn = "Withdraw anytime in Records -> Privacy & Permissions -> Consents or in Android System Settings -> Notifications.",
    howToWithdrawHi = "'रिकॉर्ड्स -> गोपनीयता एवं सहमति' या फ़ोन की Android Settings से कभी भी बंद करें।"
  ),
  PARTNER_CONFIDENTIALITY_TERMS(
    purposeCode = "PARTNER_CONFIDENTIALITY_TERMS",
    isBackendSyncedPatientPurpose = false,
    defaultVersion = "2026.11-TERMS-v1",
    titleEn = "Healthcare Partner Terms, Licensing & Patient Confidentiality Undertaking",
    titleHi = "स्वास्थ्य पार्टनर नियम, लाइसेंस सत्यता एवं मरीज गोपनीयता वचनबद्धता",
    whatInformationEn = "Partner professional registration/license details, payout bank/UPI details, service pricing in paise, and assigned booking address/care notes.",
    whatInformationHi = "पार्टनर पंजीकरण/लाइसेंस विवरण, बैंक/UPI पेआउट खाता, सेवा शुल्क (पैसे में), और आवंटित बुकिंग का पता/नोट्स।",
    whyRequiredEn = "To verify your clinical credentials (VERIFIED_APPROVED) before public listing and enforce strict confidentiality of assigned patient visit information.",
    whyRequiredHi = "सार्वजनिक सूचीकरण से पहले आपकी योग्यता सत्यापित करने और मरीज की जानकारी की गोपनीयता सुनिश्चित करने के लिए।",
    whoReceivesEn = "AYUVDWAR Operations Admin (for credential verification) and Finance Admin (for settlement payouts only).",
    whoReceivesHi = "आयुव्द्वार ऑपरेशंस एडमिन (योग्यता सत्यापन हेतु) और फाइनेंस एडमिन (केवल पेआउट निपटान हेतु)।",
    purposeServedEn = "Partner onboarding verification, service catalog publication, and lawful service fulfillment.",
    purposeServedHi = "पार्टनर सत्यापन, सेवा कैटलॉग प्रकाशन और विधिसम्मत स्वास्थ्य सेवा वितरण।",
    optionalOrNecessaryEn = "Mandatory for Healthcare Partners submitting onboarding credentials or accepting patient bookings.",
    optionalOrNecessaryHi = "ऑनबोर्डिंग जमा करने या मरीज बुकिंग स्वीकार करने वाले स्वास्थ्य पार्टनर्स के लिए अनिवार्य।",
    howToWithdrawEn = "To cease partner operations and revoke active listings, contact Operations Admin or deactivate your Partner profile.",
    howToWithdrawHi = "पार्टनर सेवाएं बंद करने या प्रोफ़ाइल निष्क्रिय करने हेतु ऑपरेशंस एडमिन से संपर्क करें।"
  )
}

object CentralizedPolicyCatalog {

  fun currentUtcTimestampIso(): String {
    val fmt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US)
    fmt.timeZone = TimeZone.getTimeZone("UTC")
    return fmt.format(Date())
  }

  /**
   * Builds all 6 authoritative policy documents from the single source of truth
   * (`LegalDocumentsDto` from backend `/api/v1/privacy/documents` or offline fallback).
   */
  fun buildAuthoritativeCatalog(
    baseDocs: LegalDocumentsDto = BackendPrivacyRepository.getDefaultBilingualLegalDocuments()
  ): Map<AuthoritativeDocumentKey, AuthoritativeDocumentPayload> {
    val termsSections = baseDocs.termsSections
    val privacySections = baseDocs.privacyPolicySections

    val healthcareDataSections = privacySections.filter {
      it.sectionId in setOf(
        "1_collected_data",
        "2_purpose_of_collection",
        "3_storage_and_encryption",
        "4_access_and_clinical_firewall",
        "5_consent_and_health_record_sharing"
      )
    }.ifEmpty { privacySections }

    val cancellationRefundSections = termsSections.filter {
      it.sectionId in setOf(
        "terms_3_booking_and_cancellation",
        "terms_4_payment_and_manual_utr",
        "terms_5_refund_and_dispute_rules"
      )
    }.ifEmpty { termsSections }

    val partnerTermsSections = termsSections.filter {
      it.sectionId in setOf(
        "terms_2_partner_responsibilities",
        "terms_4_payment_and_manual_utr",
        "terms_5_refund_and_dispute_rules",
        "terms_6_platform_limitations"
      )
    }.ifEmpty { termsSections }

    val emergencyDisclaimerSections = listOf(
      BilingualDocumentSectionDto(
        sectionId = "emergency_1_non_hospital_scope",
        titleEn = "1. Non-Emergency Platform Scope & 108 Ambulance Guidance",
        titleHi = "1. गैर-आपातकालीन प्लेटफ़ॉर्म दायरा एवं 108 एम्बुलेंस मार्गदर्शन",
        bodyEn = baseDocs.nonEmergencyDisclaimerEn,
        bodyHi = baseDocs.nonEmergencyDisclaimerHi
      )
    ) + termsSections.filter { it.sectionId == "terms_6_platform_limitations" }

    return mapOf(
      AuthoritativeDocumentKey.TERMS_AND_CONDITIONS to AuthoritativeDocumentPayload(
        key = AuthoritativeDocumentKey.TERMS_AND_CONDITIONS,
        version = baseDocs.termsVersion,
        lastUpdated = baseDocs.termsLastUpdated,
        summaryBannerEn = baseDocs.nonEmergencyDisclaimerEn,
        summaryBannerHi = baseDocs.nonEmergencyDisclaimerHi,
        sections = termsSections
      ),
      AuthoritativeDocumentKey.PRIVACY_POLICY to AuthoritativeDocumentPayload(
        key = AuthoritativeDocumentKey.PRIVACY_POLICY,
        version = baseDocs.privacyPolicyVersion,
        lastUpdated = baseDocs.privacyPolicyLastUpdated,
        summaryBannerEn = baseDocs.ownerConfirmationNoticeEn,
        summaryBannerHi = baseDocs.ownerConfirmationNoticeHi,
        sections = privacySections
      ),
      AuthoritativeDocumentKey.HEALTHCARE_DATA_POLICY to AuthoritativeDocumentPayload(
        key = AuthoritativeDocumentKey.HEALTHCARE_DATA_POLICY,
        version = baseDocs.privacyPolicyVersion,
        lastUpdated = baseDocs.privacyPolicyLastUpdated,
        summaryBannerEn = "Healthcare Data Usage & Clinical Firewall Policy (Version ${baseDocs.privacyPolicyVersion})",
        summaryBannerHi = "स्वास्थ्य डेटा उपयोग एवं क्लिनिकल फ़ायरवॉल नीति (संस्करण ${baseDocs.privacyPolicyVersion})",
        sections = healthcareDataSections
      ),
      AuthoritativeDocumentKey.CANCELLATION_AND_REFUND_POLICY to AuthoritativeDocumentPayload(
        key = AuthoritativeDocumentKey.CANCELLATION_AND_REFUND_POLICY,
        version = baseDocs.termsVersion,
        lastUpdated = baseDocs.termsLastUpdated,
        summaryBannerEn = "Transparent Integer-Paise Pricing, Cancellation & Refund Rules (Version ${baseDocs.termsVersion})",
        summaryBannerHi = "पारदर्शी शुल्क (पैसे में), बुकिंग रद्दीकरण एवं रिफंड नियम (संस्करण ${baseDocs.termsVersion})",
        sections = cancellationRefundSections
      ),
      AuthoritativeDocumentKey.PARTNER_TERMS_AND_CONDITIONS to AuthoritativeDocumentPayload(
        key = AuthoritativeDocumentKey.PARTNER_TERMS_AND_CONDITIONS,
        version = baseDocs.termsVersion,
        lastUpdated = baseDocs.termsLastUpdated,
        summaryBannerEn = "Verified Partner Licensing, Patient Confidentiality & Settlement Terms (Version ${baseDocs.termsVersion})",
        summaryBannerHi = "सत्यापित पार्टनर लाइसेंस, मरीज गोपनीयता एवं पेआउट शर्तें (संस्करण ${baseDocs.termsVersion})",
        sections = partnerTermsSections
      ),
      AuthoritativeDocumentKey.EMERGENCY_DISCLAIMER to AuthoritativeDocumentPayload(
        key = AuthoritativeDocumentKey.EMERGENCY_DISCLAIMER,
        version = baseDocs.termsVersion,
        lastUpdated = baseDocs.termsLastUpdated,
        summaryBannerEn = baseDocs.nonEmergencyDisclaimerEn,
        summaryBannerHi = baseDocs.nonEmergencyDisclaimerHi,
        sections = emergencyDisclaimerSections
      )
    )
  }
}

/**
 * Single authoritative document viewer modal so no screen duplicates policy text.
 */
@Composable
fun AuthoritativeLegalDocumentModal(
  isHindi: Boolean,
  initialDocumentKey: AuthoritativeDocumentKey = AuthoritativeDocumentKey.TERMS_AND_CONDITIONS,
  allowedDocuments: List<AuthoritativeDocumentKey> = AuthoritativeDocumentKey.entries,
  baseDocs: LegalDocumentsDto = BackendPrivacyRepository.getDefaultBilingualLegalDocuments(),
  onDismiss: () -> Unit
) {
  val catalog = remember(baseDocs) { CentralizedPolicyCatalog.buildAuthoritativeCatalog(baseDocs) }
  var selectedKey by remember(initialDocumentKey) { mutableStateOf(initialDocumentKey) }
  val activeDoc = catalog[selectedKey] ?: catalog.values.first()

  AlertDialog(
    onDismissRequest = onDismiss,
    title = {
      Column {
        Text(
          text = if (isHindi) activeDoc.key.titleHi else activeDoc.key.titleEn,
          fontWeight = FontWeight.Bold,
          fontSize = 16.sp,
          color = NityaDeepEmerald
        )
        Text(
          text = if (isHindi)
            "आधिकारिक संस्करण: ${activeDoc.version} • अंतिम अपडेट: ${activeDoc.lastUpdated}"
          else
            "Authoritative Version: ${activeDoc.version} • Last Updated: ${activeDoc.lastUpdated}",
          fontSize = 11.sp,
          color = TextMuted
        )
      }
    },
    text = {
      Column(
        modifier = Modifier
          .fillMaxWidth()
          .heightIn(max = 420.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
      ) {
        if (allowedDocuments.size > 1) {
          Row(
            modifier = Modifier
              .fillMaxWidth()
              .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(6.dp)
          ) {
            allowedDocuments.forEach { key ->
              FilterChip(
                selected = selectedKey == key,
                onClick = { selectedKey = key },
                label = {
                  Text(
                    text = if (isHindi) key.titleHi else key.titleEn,
                    fontSize = 11.sp
                  )
                },
                modifier = Modifier.testTag("authoritative_doc_tab_${key.docId}")
              )
            }
          }
        }

        Column(
          modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState()),
          verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
          Card(
            shape = RoundedCornerShape(10.dp),
            colors = CardDefaults.cardColors(
              containerColor = if (selectedKey == AuthoritativeDocumentKey.EMERGENCY_DISCLAIMER) EmergencyBg else NityaGoldLight
            ),
            modifier = Modifier.fillMaxWidth()
          ) {
            Text(
              text = if (isHindi) activeDoc.summaryBannerHi else activeDoc.summaryBannerEn,
              fontSize = 11.sp,
              fontWeight = FontWeight.SemiBold,
              color = if (selectedKey == AuthoritativeDocumentKey.EMERGENCY_DISCLAIMER) EmergencyRed else NityaDeepEmerald,
              lineHeight = 16.sp,
              modifier = Modifier.padding(10.dp)
            )
          }

          activeDoc.sections.forEach { section ->
            Card(
              shape = RoundedCornerShape(10.dp),
              colors = CardDefaults.cardColors(containerColor = SurfaceBackground),
              modifier = Modifier
                .fillMaxWidth()
                .testTag("authoritative_doc_section_${section.sectionId}")
            ) {
              Column(modifier = Modifier.padding(10.dp)) {
                Text(
                  text = if (isHindi) section.titleHi else section.titleEn,
                  fontWeight = FontWeight.Bold,
                  fontSize = 12.sp,
                  color = TextDark
                )
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                  text = if (isHindi) section.bodyHi else section.bodyEn,
                  fontSize = 11.sp,
                  color = TextDark,
                  lineHeight = 16.sp
                )
              }
            }
          }
        }
      }
    },
    confirmButton = {
      Button(
        onClick = onDismiss,
        colors = ButtonDefaults.buttonColors(containerColor = NityaDeepEmerald),
        modifier = Modifier.testTag("close_authoritative_doc_modal_btn")
      ) {
        Text(if (isHindi) "बंद करें (Close)" else "Close Document")
      }
    }
  )
}

/**
 * Centralized First-Launch & Pre-Account-Creation Legal Consent Gate.
 *
 * Enforces:
 * - Never pre-checks consent boxes (`isCheckboxChecked` starts `false`).
 * - Allows reading full Terms & Conditions, Privacy Policy, Healthcare Data Usage, and Emergency Disclaimer.
 * - Records version (`termsVersion`, `privacyPolicyVersion`) and timestamp (`acceptedAtIso`).
 * - Does not request acceptance again once the current document versions are accepted.
 * - Automatically requests renewed acceptance if `requiredTermsVersion` or `requiredPrivacyVersion` changes.
 * - Declining records no acceptance and blocks account registration / personal data submission.
 */
@Composable
fun CentralizedFirstLaunchConsentGateCard(
  isHindi: Boolean,
  hasAcceptedCurrentVersions: Boolean,
  existingRecord: LegalAcceptanceRecord?,
  requiredTermsVersion: String,
  requiredPrivacyVersion: String,
  isRenewalRequired: Boolean,
  onOpenDocumentModal: (AuthoritativeDocumentKey) -> Unit,
  onAcceptLegalTerms: () -> Unit,
  onDeclineLegalTerms: () -> Unit,
  modifier: Modifier = Modifier
) {
  var isExplicitlyChecked by remember(hasAcceptedCurrentVersions, requiredTermsVersion, requiredPrivacyVersion) {
    mutableStateOf(false)
  }
  var declineWarningMessage by remember { mutableStateOf<String?>(null) }

  if (hasAcceptedCurrentVersions && existingRecord != null) {
    // Compact verified badge — never re-prompts for the same unchanged document version
    Card(
      shape = RoundedCornerShape(12.dp),
      colors = CardDefaults.cardColors(containerColor = TealLight),
      border = BorderStroke(1.dp, NityaEmerald.copy(alpha = 0.5f)),
      modifier = modifier
        .fillMaxWidth()
        .testTag("central_legal_accepted_summary_badge")
    ) {
      Row(
        modifier = Modifier
          .fillMaxWidth()
          .padding(horizontal = 12.dp, vertical = 10.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
      ) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
          Icon(
            Icons.Filled.VerifiedUser,
            contentDescription = null,
            tint = NityaDeepEmerald,
            modifier = Modifier.size(18.dp)
          )
          Spacer(modifier = Modifier.width(8.dp))
          Column {
            Text(
              text = if (isHindi)
                "नियम एवं गोपनीयता नीति स्वीकृत (${existingRecord.acceptedTermsVersion} / ${existingRecord.acceptedPrivacyVersion})"
              else
                "Terms & Privacy Policy Accepted (${existingRecord.acceptedTermsVersion} / ${existingRecord.acceptedPrivacyVersion})",
              fontWeight = FontWeight.Bold,
              fontSize = 11.sp,
              color = NityaDeepEmerald
            )
            Text(
              text = if (isHindi)
                "स्वीकृति समय: ${existingRecord.acceptedAtIso}"
              else
                "Accepted at: ${existingRecord.acceptedAtIso}",
              fontSize = 10.sp,
              color = TextMuted
            )
          }
        }
        TextButton(
          onClick = { onOpenDocumentModal(AuthoritativeDocumentKey.TERMS_AND_CONDITIONS) },
          modifier = Modifier.testTag("view_accepted_legal_docs_btn")
        ) {
          Text(
            text = if (isHindi) "नीतियां पढ़ें" else "View Policies",
            fontSize = 11.sp,
            fontWeight = FontWeight.Bold,
            color = NityaDeepEmerald
          )
        }
      }
    }
    return
  }

  Card(
    shape = RoundedCornerShape(16.dp),
    colors = CardDefaults.cardColors(containerColor = CardWhite),
    border = BorderStroke(1.5.dp, if (isRenewalRequired) WarningAmber else NityaGold),
    elevation = CardDefaults.cardElevation(defaultElevation = 3.dp),
    modifier = modifier
      .fillMaxWidth()
      .testTag("central_first_launch_consent_card")
  ) {
    Column(
      modifier = Modifier.padding(16.dp),
      verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
      Row(verticalAlignment = Alignment.CenterVertically) {
        Icon(
          Icons.Filled.Gavel,
          contentDescription = null,
          tint = NityaDeepEmerald,
          modifier = Modifier.size(22.dp)
        )
        Spacer(modifier = Modifier.width(8.dp))
        Column {
          Text(
            text = if (isRenewalRequired) {
              if (isHindi)
                "अद्यतन नियम एवं गोपनीयता नीति की पुनः स्वीकृति आवश्यक"
              else
                "Updated Terms & Privacy Policy — Renewed Acceptance Required"
            } else {
              if (isHindi)
                "आयुव्द्वार नियम, गोपनीयता एवं स्वास्थ्य डेटा सहमति"
              else
                "AYUVDWAR Terms, Privacy Policy & Healthcare Data Notice"
            },
            fontWeight = FontWeight.Bold,
            fontSize = 14.sp,
            color = NityaDeepEmerald
          )
          Text(
            text = if (isHindi)
              "नियम संस्करण: $requiredTermsVersion • गोपनीयता संस्करण: $requiredPrivacyVersion"
            else
              "Terms Version: $requiredTermsVersion • Privacy Version: $requiredPrivacyVersion",
            fontSize = 11.sp,
            color = TextMuted
          )
        }
      }

      Text(
        text = if (isHindi)
          "खाता बनाने या व्यक्तिगत स्वास्थ्य सेवाओं का उपयोग करने से पहले कृपया निम्नलिखित आधिकारिक दस्तावेज़ पढ़ें: (1) नियम एवं शर्तें, (2) गोपनीयता नीति (DPDP), (3) स्वास्थ्य डेटा उपयोग नीति, और (4) गैर-आपातकालीन चिकित्सा सेवा सीमाएं (आपातकाल में 108 पर कॉल करें)।"
        else
          "Before creating an account or using personal-data healthcare services, please review our authoritative documents: (1) Terms & Conditions, (2) Privacy Policy (DPDP), (3) Healthcare Data Usage Information, and (4) Non-Emergency Service Limitations (call 108 in emergencies).",
        fontSize = 12.sp,
        color = TextDark,
        lineHeight = 17.sp
      )

      // Quick links to read the complete authoritative documents without duplicating text
      Row(
        modifier = Modifier
          .fillMaxWidth()
          .horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(8.dp)
      ) {
        OutlinedButton(
          onClick = { onOpenDocumentModal(AuthoritativeDocumentKey.TERMS_AND_CONDITIONS) },
          shape = RoundedCornerShape(8.dp),
          contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
          modifier = Modifier.testTag("open_terms_doc_link_btn")
        ) {
          Text(if (isHindi) "नियम एवं शर्तें पढ़ें" else "Read Terms & Conditions", fontSize = 11.sp)
        }
        OutlinedButton(
          onClick = { onOpenDocumentModal(AuthoritativeDocumentKey.PRIVACY_POLICY) },
          shape = RoundedCornerShape(8.dp),
          contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
          modifier = Modifier.testTag("open_privacy_doc_link_btn")
        ) {
          Text(if (isHindi) "गोपनीयता नीति पढ़ें" else "Read Privacy Policy", fontSize = 11.sp)
        }
        OutlinedButton(
          onClick = { onOpenDocumentModal(AuthoritativeDocumentKey.HEALTHCARE_DATA_POLICY) },
          shape = RoundedCornerShape(8.dp),
          contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
          modifier = Modifier.testTag("open_healthcare_data_doc_link_btn")
        ) {
          Text(if (isHindi) "स्वास्थ्य डेटा नीति" else "Healthcare Data Policy", fontSize = 11.sp)
        }
        OutlinedButton(
          onClick = { onOpenDocumentModal(AuthoritativeDocumentKey.EMERGENCY_DISCLAIMER) },
          shape = RoundedCornerShape(8.dp),
          contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
          modifier = Modifier.testTag("open_emergency_disclaimer_link_btn")
        ) {
          Text(if (isHindi) "आपातकालीन अस्वीकरण" else "Emergency Disclaimer", fontSize = 11.sp)
        }
      }

      // Unchecked-by-default explicit acceptance checkbox
      Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier
          .fillMaxWidth()
          .clickable {
            isExplicitlyChecked = !isExplicitlyChecked
            declineWarningMessage = null
          }
          .padding(vertical = 4.dp)
      ) {
        Checkbox(
          checked = isExplicitlyChecked,
          onCheckedChange = {
            isExplicitlyChecked = it
            declineWarningMessage = null
          },
          modifier = Modifier.testTag("central_legal_accept_checkbox")
        )
        Spacer(modifier = Modifier.width(6.dp))
        Text(
          text = if (isHindi)
            "मैंने नियम एवं शर्तें ($requiredTermsVersion), गोपनीयता नीति ($requiredPrivacyVersion), स्वास्थ्य डेटा उपयोग जानकारी और सेवा सीमाएं पढ़ ली हैं और मैं इनसे सहमत हूँ। (वैकल्पिक सेवा अनुमतियां उपयोग के समय अलग से पूछी जाएंगी।)"
          else
            "I have read and agree to the Terms & Conditions ($requiredTermsVersion), Privacy Policy ($requiredPrivacyVersion), Healthcare Data Usage Information, and Service Limitations. (Optional service permissions are requested separately at the point of use.)",
          fontSize = 11.sp,
          color = TextDark,
          lineHeight = 15.sp
        )
      }

      declineWarningMessage?.let { msg ->
        Card(
          shape = RoundedCornerShape(8.dp),
          colors = CardDefaults.cardColors(containerColor = EmergencyBg),
          modifier = Modifier
            .fillMaxWidth()
            .testTag("central_legal_declined_banner")
        ) {
          Text(
            text = msg,
            fontSize = 11.sp,
            color = EmergencyRed,
            fontWeight = FontWeight.Medium,
            modifier = Modifier.padding(10.dp)
          )
        }
      }

      Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(10.dp)
      ) {
        OutlinedButton(
          onClick = {
            isExplicitlyChecked = false
            onDeclineLegalTerms()
            declineWarningMessage = if (isHindi) {
              "आपने सहमति अस्वीकार कर दी है। बिना नियम एवं गोपनीयता नीति स्वीकार किए नया खाता पंजीकरण या व्यक्तिगत डेटा सेवाएं शुरू नहीं की जा सकतीं। आप केवल Read-Only अतिथि पूर्वावलोकन (Guest Preview) देख सकते हैं।"
            } else {
              "You declined the Terms & Privacy Policy. Account registration and personal-data services require acceptance. You may still use Read-Only Guest Preview without providing personal data."
            }
          },
          shape = RoundedCornerShape(8.dp),
          modifier = Modifier
            .weight(1f)
            .testTag("central_legal_decline_btn")
        ) {
          Text(if (isHindi) "अस्वीकार करें" else "Decline", fontSize = 12.sp, color = EmergencyRed)
        }

        Button(
          onClick = {
            if (!isExplicitlyChecked) {
              declineWarningMessage = if (isHindi) {
                "कृपया स्वीकार करने से पहले ऊपर दिए गए सहमति चेकबॉक्स को स्वयं चुनें।"
              } else {
                "Please explicitly check the confirmation box above before accepting."
              }
              return@Button
            }
            declineWarningMessage = null
            onAcceptLegalTerms()
          },
          enabled = isExplicitlyChecked,
          colors = ButtonDefaults.buttonColors(containerColor = NityaDeepEmerald),
          shape = RoundedCornerShape(8.dp),
          modifier = Modifier
            .weight(1.4f)
            .testTag("central_legal_accept_btn")
        ) {
          Text(
            text = if (isHindi) "स्वीकार करें और आगे बढ़ें" else "Accept Terms & Privacy",
            fontSize = 12.sp,
            fontWeight = FontWeight.Bold
          )
        }
      }
    }
  }
}

/**
 * Standardized 6-Point Contextual Consent Dialog displayed strictly at the point of use.
 * Never pre-checks the consent checkbox and never combines unrelated consents.
 */
@Composable
fun ContextualConsentPromptDialog(
  purpose: ContextualConsentPurpose,
  isHindi: Boolean,
  consentVersion: String = purpose.defaultVersion,
  onOpenPrivacyPolicy: () -> Unit,
  onGrantConsent: () -> Unit,
  onDeclineConsent: () -> Unit
) {
  var isConfirmedChecked by remember(purpose) { mutableStateOf(false) }

  AlertDialog(
    onDismissRequest = onDeclineConsent,
    title = {
      Column {
        Text(
          text = if (isHindi) purpose.titleHi else purpose.titleEn,
          fontWeight = FontWeight.Bold,
          fontSize = 16.sp,
          color = NityaDeepEmerald
        )
        Text(
          text = if (isHindi)
            "उद्देश्य-विशिष्ट सहमति • संस्करण: $consentVersion"
          else
            "Purpose-Specific Contextual Consent • Version: $consentVersion",
          fontSize = 11.sp,
          color = TextMuted
        )
      }
    },
    text = {
      Column(
        modifier = Modifier
          .fillMaxWidth()
          .verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(8.dp)
      ) {
        ContextualDisclosureRow(
          label = if (isHindi) "1. कौन-सी जानकारी उपयोग होगी:" else "1. What information will be accessed:",
          value = if (isHindi) purpose.whatInformationHi else purpose.whatInformationEn
        )
        ContextualDisclosureRow(
          label = if (isHindi) "2. यह क्यों आवश्यक है:" else "2. Why it is required:",
          value = if (isHindi) purpose.whyRequiredHi else purpose.whyRequiredEn
        )
        ContextualDisclosureRow(
          label = if (isHindi) "3. यह किसे प्राप्त होगी:" else "3. Who will receive it:",
          value = if (isHindi) purpose.whoReceivesHi else purpose.whoReceivesEn
        )
        ContextualDisclosureRow(
          label = if (isHindi) "4. इसका उद्देश्य क्या है:" else "4. What purpose it serves:",
          value = if (isHindi) purpose.purposeServedHi else purpose.purposeServedEn
        )
        ContextualDisclosureRow(
          label = if (isHindi) "5. वैकल्पिक या आवश्यक:" else "5. Optional or necessary:",
          value = if (isHindi) purpose.optionalOrNecessaryHi else purpose.optionalOrNecessaryEn
        )
        ContextualDisclosureRow(
          label = if (isHindi) "6. सहमति वापस कैसे लें:" else "6. How you can withdraw permission:",
          value = if (isHindi) purpose.howToWithdrawHi else purpose.howToWithdrawEn
        )

        TextButton(
          onClick = onOpenPrivacyPolicy,
          modifier = Modifier.testTag("contextual_consent_view_policy_btn")
        ) {
          Text(
            text = if (isHindi)
              "आधिकारिक गोपनीयता नीति एवं स्वास्थ्य डेटा नियम पढ़ें"
            else
              "Read Authoritative Privacy Policy & Healthcare Data Rules",
            fontSize = 11.sp,
            fontWeight = FontWeight.Bold,
            color = NityaDeepEmerald
          )
        }

        Row(
          verticalAlignment = Alignment.CenterVertically,
          modifier = Modifier
            .fillMaxWidth()
            .clickable { isConfirmedChecked = !isConfirmedChecked }
        ) {
          Checkbox(
            checked = isConfirmedChecked,
            onCheckedChange = { isConfirmedChecked = it },
            modifier = Modifier.testTag("contextual_consent_checkbox_${purpose.purposeCode}")
          )
          Spacer(modifier = Modifier.width(6.dp))
          Text(
            text = if (isHindi)
              "मैं केवल इस विशिष्ट उद्देश्य (${purpose.titleHi}) के लिए अपनी स्पष्ट सहमति देता/देती हूँ।"
            else
              "I explicitly grant permission strictly for this specific purpose (${purpose.titleEn}).",
            fontSize = 11.sp,
            color = TextDark,
            lineHeight = 15.sp
          )
        }
      }
    },
    confirmButton = {
      Button(
        onClick = onGrantConsent,
        enabled = isConfirmedChecked,
        colors = ButtonDefaults.buttonColors(containerColor = NityaDeepEmerald),
        modifier = Modifier.testTag("contextual_consent_grant_btn_${purpose.purposeCode}")
      ) {
        Text(
          text = if (isHindi) "सहमति दें (Grant Permission)" else "Grant Permission",
          fontSize = 12.sp,
          fontWeight = FontWeight.Bold
        )
      }
    },
    dismissButton = {
      OutlinedButton(
        onClick = onDeclineConsent,
        modifier = Modifier.testTag("contextual_consent_decline_btn_${purpose.purposeCode}")
      ) {
        Text(
          text = if (isHindi) "अस्वीकार करें (Decline)" else "Decline",
          fontSize = 12.sp,
          color = EmergencyRed
        )
      }
    }
  )
}

@Composable
private fun ContextualDisclosureRow(
  label: String,
  value: String
) {
  Card(
    shape = RoundedCornerShape(8.dp),
    colors = CardDefaults.cardColors(containerColor = SurfaceBackground),
    modifier = Modifier.fillMaxWidth()
  ) {
    Column(modifier = Modifier.padding(8.dp)) {
      Text(
        text = label,
        fontWeight = FontWeight.Bold,
        fontSize = 11.sp,
        color = NityaDeepEmerald
      )
      Spacer(modifier = Modifier.height(2.dp))
      Text(
        text = value,
        fontSize = 11.sp,
        color = TextDark,
        lineHeight = 15.sp
      )
    }
  }
}
