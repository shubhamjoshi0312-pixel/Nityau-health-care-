import crypto from 'crypto';
import {
  AuditAction,
  ConsentPurpose,
  DisputeTicketStatus,
  HomeCareBookingStatus,
  MarketplaceBookingStatus,
  MarketplaceRefundStatus,
} from '@prisma/client';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { auditService } from '../../common/services/audit.service.js';
import { decryptPrivacyPayload, encryptPrivacyPayload } from '../../common/utils/crypto.util.js';
import { UserRole } from '../../common/types/roles.enum.js';
import {
  prisma,
  runSerializableTransaction,
  type DatabaseClient,
} from '../../database/prisma.js';
import { patientService } from '../patient/patient.service.js';
import {
  adminReviewAccountLifecycleRequestSchema,
  adminReviewPrivacyGrievanceSchema,
  createAccountLifecycleRequestSchema,
  createDataRightsRequestSchema,
  createPrivacyGrievanceSchema,
  parseOrThrowValidation,
  updateSingleConsentSchema,
} from './privacy.schemas.js';
import type {
  AccountLifecycleRequestRecord,
  AccountLifecycleRequestStatus,
  AccountRetentionSummary,
  ConsentHistoryEntry,
  ConsentPurposeDefinition,
  DataRightsRequestRecord,
  LegalDocumentsPayload,
  PrivacyGrievanceRecord,
} from './privacy.types.js';

const ACTIVE_HOMECARE_STATUSES = new Set<HomeCareBookingStatus>([
  HomeCareBookingStatus.PENDING_ASSIGNMENT,
  HomeCareBookingStatus.ASSIGNED,
  HomeCareBookingStatus.IN_PROGRESS,
]);

const ACTIVE_MARKETPLACE_BOOKING_STATUSES = new Set<MarketplaceBookingStatus>([
  MarketplaceBookingStatus.PENDING_PAYMENT,
  MarketplaceBookingStatus.PAYMENT_SUBMITTED_AWAITING_VERIFICATION,
  MarketplaceBookingStatus.CONFIRMED,
  MarketplaceBookingStatus.PARTNER_ACCEPTED,
  MarketplaceBookingStatus.IN_PROGRESS,
  MarketplaceBookingStatus.SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION,
  MarketplaceBookingStatus.UNRESPONSIVE_ESCALATED_ADMIN_REVIEW,
  MarketplaceBookingStatus.DISPUTED,
]);

const OPEN_DISPUTE_STATUSES = new Set<DisputeTicketStatus>([
  DisputeTicketStatus.OPEN,
  DisputeTicketStatus.UNDER_ADMIN_REVIEW,
]);

const PENDING_REFUND_STATUSES = new Set<MarketplaceRefundStatus>([
  MarketplaceRefundStatus.REFUND_REQUESTED,
  MarketplaceRefundStatus.REFUND_APPROVED,
  MarketplaceRefundStatus.REFUND_PROCESSING,
  MarketplaceRefundStatus.REFUND_GATEWAY_RECONCILIATION_REQUIRED,
]);

const RESOURCE_TYPE_ACCOUNT_REQUEST = 'PrivacyAccountRequest';
const RESOURCE_TYPE_DATA_RIGHTS_REQUEST = 'PrivacyDataRightsRequest';
const RESOURCE_TYPE_GRIEVANCE_TICKET = 'PrivacyGrievanceTicket';
const PRIVACY_REQUEST_ACCOUNT = 'ACCOUNT_LIFECYCLE';
const PRIVACY_REQUEST_DATA_RIGHTS = 'DATA_RIGHTS';
const PRIVACY_REQUEST_GRIEVANCE = 'PRIVACY_GRIEVANCE';

function isNewerPrivacyGrievanceRecord(
  candidate: PrivacyGrievanceRecord,
  current: PrivacyGrievanceRecord
): boolean {
  const candidateRevision = candidate.revision ?? 0;
  const currentRevision = current.revision ?? 0;
  if (candidateRevision !== currentRevision) {
    return candidateRevision > currentRevision;
  }

  const candidateUpdatedAt = Date.parse(candidate.updatedAt || candidate.createdAt);
  const currentUpdatedAt = Date.parse(current.updatedAt || current.createdAt);
  if (Number.isFinite(candidateUpdatedAt) && Number.isFinite(currentUpdatedAt) &&
      candidateUpdatedAt !== currentUpdatedAt) {
    return candidateUpdatedAt > currentUpdatedAt;
  }

  // Legacy audit rows may share the same millisecond and have no revision field.
  // RESOLVED is terminal, so prefer the later workflow state when timestamps tie.
  const statusRank: Record<string, number> = {
    SUBMITTED: 1,
    IN_REVIEW: 2,
    RESOLVED: 3,
  };
  const candidateStatusRank = statusRank[candidate.status] ?? 0;
  const currentStatusRank = statusRank[current.status] ?? 0;
  if (candidateStatusRank !== currentStatusRank) {
    return candidateStatusRank > currentStatusRank;
  }

  const candidateCreatedAt = Date.parse(candidate.createdAt);
  const currentCreatedAt = Date.parse(current.createdAt);
  return Number.isFinite(candidateCreatedAt) && Number.isFinite(currentCreatedAt) &&
    candidateCreatedAt > currentCreatedAt;
};

const CONSENT_CATALOG: Omit<ConsentPurposeDefinition, 'currentStatus'>[] = [
  {
    purpose: ConsentPurpose.HOME_CARE_CLINICAL_DELIVERY,
    title: {
      en: 'Home-Care Nursing & Clinical Shift Delivery',
      hi: 'गृह-देखभाल नर्सिंग एवं क्लिनिकल शिफ्ट सेवा',
    },
    description: {
      en: 'Allows your assigned nurse, caregiver (GDA), or physiotherapist to view your home address, care requirements, and shift care tasks during an active Home-Care booking.',
      hi: 'सक्रिय गृह-देखभाल बुकिंग के दौरान आपके नियुक्त नर्स, केयरगिवर (GDA) या फिजियोथेरेपिस्ट को आपका पता, देखभाल आवश्यकताएं और शिफ्ट कार्य देखने की अनुमति देता है।',
    },
    dataShared: {
      en: 'Patient name, service address & PIN code, shift care instructions, and attendance OTP verification status.',
      hi: 'मरीज का नाम, सेवा पता और पिनकोड, शिफ्ट देखभाल निर्देश और उपस्थिति OTP सत्यापन स्थिति।',
    },
    recipients: {
      en: 'Assigned verified Home-Care clinical staff and Operations Admin coordinating the shift.',
      hi: 'नियुक्त सत्यापित गृह-देखभाल क्लिनिकल स्टाफ और शिफ्ट समन्वय करने वाले ऑपरेशंस एडमिन।',
    },
    isOptional: true,
    workflowImpactOnWithdrawal: {
      en: 'You may withdraw this consent at any time. Withdrawing pauses new Home-Care nursing bookings until granted again.',
      hi: 'आप किसी भी समय यह सहमति वापस ले सकते हैं। सहमति वापस लेने पर पुनः अनुमति देने तक नई गृह-देखभाल बुकिंग रुक जाएगी।',
    },
  },
  {
    purpose: ConsentPurpose.MARKETPLACE_SERVICE_DELIVERY,
    title: {
      en: 'Partner Marketplace Service Delivery',
      hi: 'पार्टनर मार्केटप्लेस स्वास्थ्य सेवा वितरण',
    },
    description: {
      en: 'Allows the verified healthcare partner you select (Doctor, Lab, Nurse, Pharmacy, or Hospital Partner) to access your booking address and visit notes to fulfill your booked service.',
      hi: 'आपके द्वारा चुने गए सत्यापित स्वास्थ्य पार्टनर (डॉक्टर, लैब, नर्स, फार्मेसी या अस्पताल पार्टनर) को आपकी बुक की गई सेवा पूरी करने हेतु बुकिंग पता और विज़िट नोट्स देखने की अनुमति देता है।',
    },
    dataShared: {
      en: 'Patient name, booking slot, service address (for home visits), and patient-provided visit notes. (Your 6-digit Completion OTP is never shared with the partner automatically.)',
      hi: 'मरीज का नाम, बुकिंग स्लॉट, सेवा पता (होम विज़िट हेतु), और मरीज द्वारा दिए गए विज़िट नोट्स। (आपका 6-अंकीय पूर्णता OTP कभी भी पार्टनर को स्वतः साझा नहीं किया जाता।)',
    },
    recipients: {
      en: 'Only the specific VERIFIED_APPROVED partner you book and Operations Admin (Finance Admin is blocked from clinical notes and addresses).',
      hi: 'केवल वह विशिष्ट सत्यापित पार्टनर जिसके साथ आप बुकिंग करते हैं और ऑपरेशंस एडमिन (फाइनेंस एडमिन को क्लिनिकल नोट्स और पते देखने की अनुमति नहीं है)।',
    },
    isOptional: true,
    workflowImpactOnWithdrawal: {
      en: 'Withdrawing this consent blocks new Partner Marketplace bookings until you grant it again.',
      hi: 'यह सहमति वापस लेने पर पुनः अनुमति देने तक नई पार्टनर मार्केटप्लेस बुकिंग नहीं की जा सकेगी।',
    },
  },
  {
    purpose: ConsentPurpose.CARE_RECORD_PROCESSING,
    title: {
      en: 'Self-Reported Health Profile & Care Record Processing',
      hi: 'स्वयं दर्ज स्वास्थ्य प्रोफ़ाइल एवं देखभाल रिकॉर्ड प्रसंस्करण',
    },
    description: {
      en: 'Allows AYUVDWAR to store and display your self-reported blood group, known allergies, and medical conditions across your authenticated devices.',
      hi: 'आयुव्द्वार को आपके प्रमाणित उपकरणों पर आपका स्वयं दर्ज रक्त समूह, ज्ञात एलर्जी और स्वास्थ्य विवरण सुरक्षित रखने और दिखाने की अनुमति देता है।',
    },
    dataShared: {
      en: 'Self-reported blood group, allergies, and patient-reported medical alerts (always labeled PATIENT_REPORTED).',
      hi: 'स्वयं दर्ज रक्त समूह, एलर्जी और मरीज द्वारा सूचित स्वास्थ्य अलर्ट (हमेशा PATIENT_REPORTED के रूप में चिह्नित)।',
    },
    recipients: {
      en: 'Authenticated patient account owner and assigned clinical staff during active consented care.',
      hi: 'प्रमाणित मरीज खाता धारक और सक्रिय सहमति वाली देखभाल के दौरान नियुक्त क्लिनिकल स्टाफ।',
    },
    isOptional: true,
    workflowImpactOnWithdrawal: {
      en: 'Withdrawing stops optional clinical profile sharing with care providers.',
      hi: 'सहमति वापस लेने पर देखभाल प्रदाताओं के साथ वैकल्पिक क्लिनिकल प्रोफ़ाइल साझाकरण बंद हो जाता है।',
    },
  },
  {
    purpose: ConsentPurpose.EMERGENCY_CONTACT_DISCLOSURE,
    title: {
      en: 'Emergency Contact Disclosure During SOS / Clinical Escalation',
      hi: 'आपातकालीन SOS / क्लिनिकल स्थिति में आपातकालीन संपर्क साझाकरण',
    },
    description: {
      en: 'Allows your designated family or emergency contacts to be contacted if an urgent safety concern arises during an active home visit.',
      hi: 'सक्रिय होम विज़िट के दौरान कोई तात्कालिक सुरक्षा आवश्यकता उत्पन्न होने पर आपके नामित परिवार या आपातकालीन संपर्कों से संपर्क करने की अनुमति देता है।',
    },
    dataShared: {
      en: 'Emergency contact name, relationship, and phone number.',
      hi: 'आपातकालीन संपर्क का नाम, संबंध और फ़ोन नंबर।',
    },
    recipients: {
      en: 'Assigned clinical care provider or Operations Admin strictly during an active visit emergency.',
      hi: 'केवल सक्रिय विज़िट आपातकाल के दौरान नियुक्त क्लिनिकल प्रदाता या ऑपरेशंस एडमिन।',
    },
    isOptional: true,
    workflowImpactOnWithdrawal: {
      en: 'Optional consent. You can use AYUVDWAR without granting this consent, or withdraw it anytime.',
      hi: 'वैकल्पिक सहमति। आप इस सहमति के बिना भी आयुव्द्वार का उपयोग कर सकते हैं या इसे कभी भी वापस ले सकते हैं।',
    },
  },
];

export class PrivacyService {
  /**
   * Returns bilingual (Hindi + English) Privacy Policy and Terms & Conditions.
   * Never invents company registration numbers, office addresses, legal claims, or contact details.
   * All unconfirmed business details are explicitly marked as placeholders requiring owner confirmation.
   */
  getLegalDocuments(): LegalDocumentsPayload {
    return {
      privacyPolicy: {
        version: '2026.11-DPDP-v1',
        lastUpdatedDate: '2026-11-25',
        ownerConfirmationNotice: {
          en: 'Transparency Notice: Company registration numbers, registered office physical address, Grievance Officer contact details, and public hosting URL are marked as placeholders requiring owner confirmation before public production publication.',
          hi: 'पारदर्शिता सूचना: कंपनी पंजीकरण संख्या, पंजीकृत कार्यालय का पता, शिकायत अधिकारी के संपर्क विवरण और सार्वजनिक वेब URL को सार्वजनिक प्रकाशन से पहले स्वामी की पुष्टि (Owner Confirmation) हेतु प्लेसहोल्डर के रूप में चिह्नित किया गया है।',
        },
        placeholdersRequiringOwnerConfirmation: [
          '[OWNER_CONFIRMATION_REQUIRED: Legal Entity Name & CIN / Registration Number]',
          '[OWNER_CONFIRMATION_REQUIRED: Registered Office Postal Address]',
          '[OWNER_CONFIRMATION_REQUIRED: Data Protection / Grievance Officer Name, Email & Phone]',
          '[OWNER_CONFIRMATION_REQUIRED: Public HTTPS Privacy Policy URL for Google Play Console]',
        ],
        sections: [
          {
            sectionId: '1_collected_data',
            title: {
              en: '1. What Patient Information Is Collected',
              hi: '1. मरीज की कौन-सी जानकारी एकत्र की जाती है',
            },
            body: {
              en: 'We collect only the information you actively enter: (a) Account identity: mobile number, full name, date of birth, gender; (b) Self-reported health details: blood group, known allergies, self-reported vitals (BP, pulse, SpO2, blood glucose), and visit notes (explicitly labeled as patient self-reported); (c) Service location: home address, city, state, and 6-digit PIN code for home-care or partner visits; (d) Emergency contacts designated by you; (e) Transaction records: booking timestamps, service pricing in integer paise, and manual UTR / bank payment references; (f) Consent ledger records with version and timestamps.',
              hi: 'हम केवल वही जानकारी एकत्र करते हैं जो आप स्वयं दर्ज करते हैं: (क) खाता पहचान: मोबाइल नंबर, पूरा नाम, जन्मतिथि, लिंग; (ख) स्वयं दर्ज स्वास्थ्य विवरण: रक्त समूह, ज्ञात एलर्जी, स्वयं मापे गए वाइटल्स (BP, पल्स, SpO2, शुगर), और विज़िट नोट्स (स्पष्ट रूप से रोगी द्वारा स्वयं दर्ज के रूप में चिह्नित); (ग) सेवा स्थान: होम-केयर या पार्टनर विज़िट के लिए घर का पता, शहर, राज्य और 6-अंकीय पिनकोड; (घ) आपके द्वारा नामित आपातकालीन संपर्क; (ङ) लेनदेन रिकॉर्ड: बुकिंग समय, पैसे (integer paise) में शुल्क विवरण और मैनुअल UTR / बैंक संदर्भ; (च) संस्करण और समय के साथ सहमति (Consent) रिकॉर्ड।',
            },
          },
          {
            sectionId: '2_purpose_of_collection',
            title: {
              en: '2. Why Information Is Collected',
              hi: '2. जानकारी क्यों एकत्र की जाती है',
            },
            body: {
              en: 'Your data is processed strictly for: (a) authenticating your account and preventing unauthorized access; (b) coordinating home-care nursing shifts and verified partner marketplace bookings requested by you; (c) displaying your local medicine reminders and self-reported vitals on your device; (d) verifying payments, processing refunds, and maintaining statutory financial/audit logs.',
              hi: 'आपके डेटा का उपयोग केवल इन उद्देश्यों के लिए किया जाता है: (क) आपके खाते को प्रमाणित करने और अनधिकृत पहुंच को रोकने के लिए; (ख) आपके द्वारा अनुरोधित होम-केयर नर्सिंग शिफ्ट और सत्यापित पार्टनर मार्केटप्लेस बुकिंग के समन्वय के लिए; (ग) आपके डिवाइस पर स्थानीय दवा रिमाइंडर और स्वयं दर्ज वाइटल्स दिखाने के लिए; (घ) भुगतान सत्यापन, रिफंड प्रसंस्करण और वैधानिक वित्तीय/ऑडिट लॉग बनाए रखने के लिए।',
            },
          },
          {
            sectionId: '3_storage_and_encryption',
            title: {
              en: '3. Where Information Is Stored & Security Safeguards',
              hi: '3. जानकारी कहाँ संग्रहीत होती है और सुरक्षा उपाय',
            },
            body: {
              en: 'On-device data (medicine reminders, local emergency contacts, and self-reported vitals) is stored in an isolated Android Room SQLite database with Android Auto-Backup and cloud extraction disabled (allowBackup="false"). Server-synced profile and booking records are stored in our PostgreSQL database. Sensitive booking addresses, clinical notes, partner license numbers, payout account details, and 6-digit completion OTPs are encrypted at rest using AES-256-GCM. Passwords are hashed using crypto.scrypt with unique salts, and network traffic enforces HTTPS (cleartext HTTP is blocked in production).',
              hi: 'डिवाइस पर मौजूद डेटा (दवा रिमाइंडर, स्थानीय आपातकालीन संपर्क और स्वयं दर्ज वाइटल्स) Android Auto-Backup और क्लाउड एक्सट्रैक्शन बंद (allowBackup="false") करके सुरक्षित Room डेटाबेस में रखा जाता है। सर्वर-सिंक प्रोफ़ाइल और बुकिंग रिकॉर्ड PostgreSQL डेटाबेस में संग्रहीत होते हैं। संवेदनशील पते, क्लिनिकल नोट्स, पार्टनर लाइसेंस, बैंक विवरण और 6-अंकीय पूर्णता OTP को AES-256-GCM एन्क्रिप्शन से सुरक्षित रखा जाता है। पासवर्ड crypto.scrypt से हैश किए जाते हैं और नेटवर्क संचार में HTTPS अनिवार्य है।',
            },
          },
          {
            sectionId: '4_access_and_clinical_firewall',
            title: {
              en: '4. Who Can Access Your Information (Role-Based Access & Clinical Firewall)',
              hi: '4. आपकी जानकारी कौन देख सकता है (भूमिका-आधारित नियंत्रण एवं क्लिनिकल फ़ायरवॉल)',
            },
            body: {
              en: 'Access is strictly role-restricted: (a) You (the authenticated patient) can view your profile, bookings, consent history, and your patient-only 6-digit completion OTP; (b) Your assigned verified nurse or healthcare partner can view your service address and care notes only for bookings assigned to them; (c) Operations Admin can coordinate bookings and review account requests; (d) Finance Admin is strictly blocked by a server-side Clinical Firewall from viewing clinical notes, patient addresses, or completion OTPs, and can only access payment, refund, and payout ledgers.',
              hi: 'डेटा तक पहुंच सख्ती से भूमिका-आधारित है: (क) आप (प्रमाणित मरीज) अपनी प्रोफ़ाइल, बुकिंग, सहमति इतिहास और केवल मरीज को दिखने वाला 6-अंकीय पूर्णता OTP देख सकते हैं; (ख) आपके नियुक्त सत्यापित नर्स या स्वास्थ्य पार्टनर केवल उन्हें सौंपी गई बुकिंग के लिए सेवा पता और देखभाल नोट्स देख सकते हैं; (ग) ऑपरेशंस एडमिन बुकिंग समन्वय और खाता अनुरोधों की समीक्षा कर सकते हैं; (घ) फाइनेंस एडमिन को सर्वर-साइड क्लिनिकल फ़ायरवॉल द्वारा क्लिनिकल नोट्स, मरीज का पता या OTP देखने से सख्ती से रोका गया है।',
            },
          },
          {
            sectionId: '5_consent_and_health_record_sharing',
            title: {
              en: '5. How Consent Works & Health Record Sharing',
              hi: '5. सहमति कैसे काम करती है और स्वास्थ्य रिकॉर्ड साझाकरण',
            },
            body: {
              en: 'Consent is granular and purpose-specific. We never bundle unrelated optional consents into a single mandatory checkbox. You can grant or withdraw each consent purpose independently from the Privacy & Consent Center, and every change is recorded with a version and timestamp. Note: The Ayushman Bharat Digital Mission (ABDM / ABHA) national health gateway is not connected in this build; no data is transmitted to external ABDM servers.',
              hi: 'सहमति उद्देश्य-विशिष्ट और अलग-अलग है। हम कभी भी असंबंधित वैकल्पिक सहमतियों को एक अनिवार्य चेकबॉक्स में नहीं जोड़ते। आप गोपनीयता एवं सहमति केंद्र से प्रत्येक उद्देश्य के लिए स्वतंत्र रूप से सहमति दे सकते हैं या वापस ले सकते हैं। नोट: इस बिल्ड में आयुष्मान भारत डिजिटल मिशन (ABDM / ABHA) गेटवे जुड़ा नहीं है और बाहरी ABDM सर्वर को कोई डेटा नहीं भेजा जाता है।',
            },
          },
          {
            sectionId: '6_retention_and_deletion',
            title: {
              en: '6. Data Retention, Account Deactivation & Deletion Procedures',
              hi: '6. डेटा प्रतिधारण (Retention), खाता निष्क्रियता एवं विलोपन प्रक्रिया',
            },
            body: {
              en: 'You may request Temporary Deactivation (pauses account activity while preserving records) or Permanent Account Deletion. When Permanent Deletion is approved, personal identifiers (name, address, emergency contacts, self-reported allergies, and medical notes) are permanently anonymized and active consents are revoked. Statutory Retention Exception: Completed clinical service logs, payment UTR verification ledgers, refund records, and unresolved financial dispute records cannot be hard-deleted immediately where retention is required for clinical audit, accounting, or dispute resolution.',
              hi: 'आप अस्थायी खाता निष्क्रियता (Temporary Deactivation) या स्थायी खाता विलोपन (Permanent Deletion) का अनुरोध कर सकते हैं। स्थायी विलोपन स्वीकृत होने पर व्यक्तिगत पहचान डेटा (नाम, पता, आपातकालीन संपर्क, एलर्जी और मेडिकल नोट्स) को स्थायी रूप से अनाम (Anonymize) कर दिया जाता है और सक्रिय सहमतियां रद्द कर दी जाती हैं। वैधानिक प्रतिधारण अपवाद: पूर्ण हो चुकी क्लिनिकल सेवा के लॉग, भुगतान UTR लेजर, रिफंड रिकॉर्ड और अनसुलझे वित्तीय विवाद रिकॉर्ड को क्लिनिकल ऑडिट और लेखा नियमों के तहत तुरंत हार्ड-डिलीट नहीं किया जा सकता।',
            },
          },
          {
            sectionId: '7_grievance_and_owner_placeholders',
            title: {
              en: '7. Grievance Redressal & Business Details (Owner Confirmation Required)',
              hi: '7. शिकायत निवारण एवं व्यावसायिक विवरण (स्वामी की पुष्टि आवश्यक)',
            },
            requiresOwnerConfirmation: true,
            body: {
              en: 'You can submit a privacy grievance or data-rights request directly inside the app and receive a tracking reference ID. Before public launch, the platform owner must confirm and replace the following placeholders: Legal Entity / Registration: [OWNER_CONFIRMATION_REQUIRED: Legal Entity Name & CIN] • Registered Address: [OWNER_CONFIRMATION_REQUIRED: Registered Office Postal Address] • Grievance Officer: [OWNER_CONFIRMATION_REQUIRED: Grievance Officer Name, Email & Phone].',
              hi: 'आप ऐप के भीतर सीधे गोपनीयता शिकायत या डेटा-अधिकार अनुरोध दर्ज कर सकते हैं और ट्रैकिंग संदर्भ आईडी प्राप्त कर सकते हैं। सार्वजनिक लॉन्च से पहले प्लेटफ़ॉर्म स्वामी को निम्नलिखित विवरणों की पुष्टि करनी होगी: विधिक इकाई/पंजीकरण: [OWNER_CONFIRMATION_REQUIRED: Legal Entity Name & CIN] • पंजीकृत पता: [OWNER_CONFIRMATION_REQUIRED: Registered Office Postal Address] • शिकायत अधिकारी: [OWNER_CONFIRMATION_REQUIRED: Grievance Officer Name, Email & Phone]।',
            },
          },
        ],
      },
      termsAndConditions: {
        version: '2026.11-TERMS-v1',
        lastUpdatedDate: '2026-11-25',
        nonEmergencyMedicalDisclaimer: {
          en: 'IMPORTANT MEDICAL DISCLAIMER: AYUVDWAR is a healthcare coordination and home-care / partner service marketplace platform. AYUVDWAR is NOT a hospital and does NOT provide emergency ambulance or emergency life-support services. In a medical emergency, call 108 / 112 or go to the nearest hospital emergency department immediately.',
          hi: 'महत्वपूर्ण चिकित्सा अस्वीकरण: आयुव्द्वार एक स्वास्थ्य समन्वय और गृह-देखभाल / पार्टनर सेवा मार्केटप्लेस प्लेटफ़ॉर्म है। आयुव्द्वार कोई अस्पताल नहीं है और आपातकालीन एम्बुलेंस या आपातकालीन जीवन-रक्षक सेवा प्रदान नहीं करता है। किसी भी चिकित्सा आपातकाल में तुरंत 108 / 112 पर कॉल करें या निकटतम अस्पताल के आपातकालीन विभाग में जाएं।',
        },
        sections: [
          {
            sectionId: 'terms_1_patient_responsibilities',
            title: {
              en: '1. Patient Responsibilities',
              hi: '1. मरीज की जिम्मेदारियां',
            },
            body: {
              en: 'Patients must provide accurate contact, address, and self-reported health information, ensure a safe and respectful home environment for visiting nurses and healthcare partners, and share the 6-digit Completion OTP with the partner only after the booked service has actually been completed.',
              hi: 'मरीजों को सही संपर्क, पता और स्वास्थ्य जानकारी प्रदान करनी चाहिए, घर आने वाले नर्सिंग स्टाफ और स्वास्थ्य पार्टनर्स के लिए सुरक्षित वातावरण सुनिश्चित करना चाहिए, और बुक की गई सेवा वास्तव में पूरी होने के बाद ही पार्टनर के साथ 6-अंकीय पूर्णता OTP साझा करना चाहिए।',
            },
          },
          {
            sectionId: 'terms_2_partner_responsibilities',
            title: {
              en: '2. Healthcare Partner Responsibilities',
              hi: '2. स्वास्थ्य सेवा पार्टनर की जिम्मेदारियां',
            },
            body: {
              en: 'Healthcare partners must maintain valid professional registration/licensing with the relevant authority, undergo admin verification (VERIFIED_APPROVED) before public listing, deliver services according to applicable clinical standards, and protect patient confidentiality.',
              hi: 'स्वास्थ्य सेवा पार्टनर्स को संबंधित प्राधिकरण के साथ वैध व्यावसायिक पंजीकरण/लाइसेंस बनाए रखना होगा, सार्वजनिक सूचीकरण से पहले एडमिन सत्यापन (VERIFIED_APPROVED) पूरा करना होगा, मानक क्लिनिकल प्रोटोकॉल के अनुसार सेवा देनी होगी और मरीज की गोपनीयता की रक्षा करनी होगी।',
            },
          },
          {
            sectionId: 'terms_3_booking_and_cancellation',
            title: {
              en: '3. Booking, Rescheduling & Cancellation',
              hi: '3. बुकिंग, पुनर्निर्धारण एवं रद्दीकरण',
            },
            body: {
              en: 'Bookings are confirmed subject to partner slot capacity and time-conflict checks. Patients or partners may cancel bookings prior to completion with a recorded cancellation reason. Unpaid bookings may expire automatically if payment is not submitted within the reservation window.',
              hi: 'बुकिंग पार्टनर स्लॉट क्षमता और समय-उपलब्धता के आधार पर की जाती है। सेवा पूर्ण होने से पहले मरीज या पार्टनर कारण दर्ज करके बुकिंग रद्द कर सकते हैं। निर्धारित समय में भुगतान न होने पर अवैतनिक बुकिंग समाप्त हो सकती है।',
            },
          },
          {
            sectionId: 'terms_4_payment_and_manual_utr',
            title: {
              en: '4. Payment & Manual UTR Verification Safety',
              hi: '4. भुगतान एवं मैनुअल UTR सत्यापन सुरक्षा',
            },
            body: {
              en: 'All service prices are calculated and displayed in exact integer paise (₹1.00 = 100 paise). When you submit a manual UTR / bank transfer reference, your booking enters PAYMENT_PENDING_VERIFICATION status. A booking is marked PAID_VERIFIED only after Finance Admin verification or authenticated payment gateway confirmation.',
              hi: 'सभी सेवा शुल्क सटीक पूर्णांक पैसे (₹1.00 = 100 पैसे) में प्रदर्शित और गणना किए जाते हैं। जब आप मैनुअल UTR / बैंक संदर्भ जमा करते हैं, तो आपकी बुकिंग PAYMENT_PENDING_VERIFICATION स्थिति में रहती है। फाइनेंस एडमिन द्वारा सत्यापन या प्रमाणित गेटवे पुष्टि के बाद ही बुकिंग PAID_VERIFIED होती है।',
            },
          },
          {
            sectionId: 'terms_5_refunds_and_commission',
            title: {
              en: '5. Refund Rules & Platform Commission Transparency',
              hi: '5. रिफंड नियम एवं प्लेटफ़ॉर्म कमीशन पारदर्शिता',
            },
            body: {
              en: 'Each booking displays the itemized Base Service Fee, Home-Visit Fee, Platform Commission (in basis points / paise), and Gross Total. Eligible refunds are calculated using deterministic integer-paise math (proportional or component-specific split) and processed through the Platform Refund Reserve Account.',
              hi: 'प्रत्येक बुकिंग में बेस सेवा शुल्क, होम-विज़िट शुल्क, प्लेटफ़ॉर्म कमीशन (बेसिस पॉइंट्स / पैसे में) और कुल राशि स्पष्ट रूप से दिखाई जाती है। पात्र रिफंड की गणना सटीक पूर्णांक-पैसे (आनुपातिक या घटक-आधारित) में की जाती है और प्लेटफ़ॉर्म रिफंड रिज़र्व खाते के माध्यम से संसाधित की जाती है।',
            },
          },
          {
            sectionId: 'terms_6_availability_emergency_and_disputes',
            title: {
              en: '6. Service Availability, Emergency Limitations & Dispute Resolution',
              hi: '6. सेवा उपलब्धता, आपातकालीन सीमाएं एवं विवाद समाधान',
            },
            body: {
              en: 'Service availability depends on verified partner schedules in your 6-digit PIN code. AYUVDWAR does not guarantee immediate or emergency medical dispatch. Service quality or billing disputes can be raised within the dispute window for Operations/Finance Admin review.',
              hi: 'सेवा की उपलब्धता आपके 6-अंकीय पिनकोड में सत्यापित पार्टनर्स के स्लॉट पर निर्भर करती है। आयुव्द्वार तत्काल या आपातकालीन चिकित्सा डिस्पैच की गारंटी नहीं देता है। सेवा या बिलिंग संबंधी विवादों को निर्धारित समय में एडमिन समीक्षा हेतु दर्ज किया जा सकता है।',
            },
          },
        ],
      },
    };
  }

  private async verifyPatientOwnershipOrThrow(
    authenticatedUserId: string,
    authenticatedRole: UserRole | string,
    targetUserId?: string,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<void> {
    if (authenticatedRole !== UserRole.PATIENT) {
      await auditService.record({
        actorId: authenticatedUserId,
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
        resourceType: 'PatientPrivacyResource',
        resourceId: targetUserId || authenticatedUserId,
        ipAddress: clientContext?.ip,
        userAgent: clientContext?.userAgent,
        details: {
          reason: 'NON_PATIENT_ROLE_ATTEMPTED_PATIENT_PRIVACY_ACTION',
          actorRole: authenticatedRole,
        },
      });
      throw AppError.forbidden(
        'Only authenticated PATIENT accounts can perform patient privacy and data-rights actions',
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }

    if (targetUserId && targetUserId.trim() !== '' && targetUserId.trim() !== authenticatedUserId) {
      await auditService.record({
        actorId: authenticatedUserId,
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
        resourceType: 'PatientPrivacyResource',
        resourceId: targetUserId.trim(),
        ipAddress: clientContext?.ip,
        userAgent: clientContext?.userAgent,
        details: {
          reason: 'CROSS_PATIENT_IDOR_ATTEMPT_BLOCKED',
          targetUserId: targetUserId.trim(),
        },
      });
      throw AppError.forbidden(
        'Cross-patient access denied: You can only manage privacy and data rights for your own authenticated account',
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }
  }

  /**
   * Returns all 4 consent purposes with bilingual metadata, individual grant status,
   * and operational impact explanations.
   */
  async getConsentDashboard(userId: string): Promise<{
    consents: ConsentPurposeDefinition[];
    history: ConsentHistoryEntry[];
  }> {
    const records = await prisma.patientConsent.findMany({
      where: { patientUserId: userId },
      orderBy: { updatedAt: 'desc' },
    });
    const byPurpose = new Map(records.map((r) => [r.purpose, r]));

    const consents: ConsentPurposeDefinition[] = CONSENT_CATALOG.map((item) => {
      const existing = byPurpose.get(item.purpose);
      return {
        ...item,
        currentStatus: {
          isGranted: existing ? existing.isGranted : false,
          consentVersion: existing ? existing.consentVersion : '1.0',
          grantedAt: existing?.grantedAt ? existing.grantedAt.toISOString() : null,
          revokedAt: existing?.revokedAt ? existing.revokedAt.toISOString() : null,
          updatedAt: existing?.updatedAt ? existing.updatedAt.toISOString() : null,
        },
      };
    });

    const history = await this.getConsentHistory(userId);
    return { consents, history };
  }

  /**
   * Updates a single consent purpose (never bundled) while preserving PatientConsent
   * versioning and AuditLog history.
   */
  async updateSingleConsent(
    userId: string,
    role: UserRole | string,
    rawInput: unknown,
    clientContext?: { ip?: string; userAgent?: string }
  ) {
    const input = parseOrThrowValidation(updateSingleConsentSchema, rawInput);
    await this.verifyPatientOwnershipOrThrow(userId, role, input.targetUserId, clientContext);

    let activeBookingWarning: string | null = null;
    if (!input.isGranted) {
      if (input.purpose === ConsentPurpose.HOME_CARE_CLINICAL_DELIVERY) {
        const homeCareBookings = await prisma.homeCareBooking.findMany({
          where: { patientUserId: userId },
        });
        const activeCount = homeCareBookings.filter((b) =>
          ACTIVE_HOMECARE_STATUSES.has(b.status)
        ).length;
        if (activeCount > 0) {
          activeBookingWarning = `Consent withdrawn. Note: You have ${activeCount} active Home-Care booking(s); no new Home-Care bookings can be created until consent is granted again.`;
        }
      } else if (input.purpose === ConsentPurpose.MARKETPLACE_SERVICE_DELIVERY) {
        const mpBookings = await prisma.marketplaceBooking.findMany({
          where: { bookedByUserId: userId },
        });
        const activeCount = mpBookings.filter((b: any) =>
          ACTIVE_MARKETPLACE_BOOKING_STATUSES.has(b.bookingStatus)
        ).length;
        if (activeCount > 0) {
          activeBookingWarning = `Consent withdrawn. Note: You have ${activeCount} active Marketplace booking(s); new marketplace bookings are blocked until consent is re-granted.`;
        }
      }
    }

    const updated = await patientService.upsertConsent(
      userId,
      {
        purpose: input.purpose,
        isGranted: input.isGranted,
        consentVersion: input.consentVersion,
      },
      clientContext
    );

    // Withdrawal of care-record consent immediately revokes every outstanding provider share.
    if (
      !input.isGranted &&
      input.purpose === ConsentPurpose.CARE_RECORD_PROCESSING
    ) {
      const activeShares = await prisma.medicalDocumentShare.findMany({
        where: { patientUserId: userId, revokedAt: null },
      });

      for (const share of activeShares) {
        const revokedAt = new Date();
        const result = await prisma.medicalDocumentShare.updateMany({
          where: { id: share.id, revokedAt: null },
          data: { revokedAt, revokedByUserId: userId },
        });
        if (result.count !== 1) continue;

        await prisma.medicalDocumentAccessLog.create({
          data: {
            documentId: share.documentId,
            shareId: share.id,
            accessorUserId: userId,
            accessorRole: role as UserRole,
            accessorName: 'Patient (care-record consent withdrawn)',
            actionType: 'CARE_RECORD_CONSENT_WITHDRAWN',
            ipAddress: clientContext?.ip ?? null,
            userAgent: clientContext?.userAgent ?? null,
          },
        });

        await auditService.record({
          actorId: userId,
          action: AuditAction.MEDICAL_RECORD_SHARE_REVOKED,
          resourceType: 'MedicalDocumentShare',
          resourceId: share.id,
          ipAddress: clientContext?.ip,
          userAgent: clientContext?.userAgent,
          details: {
            reason: 'CARE_RECORD_PROCESSING consent withdrawn',
          },
        });
      }
    }

    return {
      consent: updated,
      activeBookingWarning,
    };
  }

  /**
   * Returns the authenticated patient's chronological consent grant/revocation history.
   */
  async getConsentHistory(userId: string): Promise<ConsentHistoryEntry[]> {
    const logs = await prisma.auditLog.findMany({
      where: {
        actorId: userId,
        resourceType: 'PatientConsent',
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    const entries: ConsentHistoryEntry[] = [];
    for (const log of logs) {
      if (
        log.action !== AuditAction.PATIENT_CONSENT_GRANTED &&
        log.action !== AuditAction.PATIENT_CONSENT_REVOKED
      ) {
        continue;
      }
      let details: Record<string, any> = {};
      if (log.detailsJson) {
        try {
          details = JSON.parse(log.detailsJson);
        } catch {
          details = {};
        }
      }
      entries.push({
        eventId: log.id,
        purpose: String(details.purpose || 'UNKNOWN'),
        action: log.action === AuditAction.PATIENT_CONSENT_GRANTED ? 'GRANTED' : 'REVOKED',
        isGranted: log.action === AuditAction.PATIENT_CONSENT_GRANTED,
        consentVersion: String(details.consentVersion || '1.0'),
        timestamp: log.createdAt.toISOString(),
      });
    }
    return entries;
  }

  /**
   * Computes active booking/dispute blockers and statutory clinical/financial retention counts
   * for a patient account.
   */
  async getAccountRetentionSummary(userId: string): Promise<AccountRetentionSummary> {
    const [homeCareBookings, marketplaceBookings] = await Promise.all([
      prisma.homeCareBooking.findMany({ where: { patientUserId: userId } }),
      prisma.marketplaceBooking.findMany({ where: { bookedByUserId: userId } }),
    ]);

    const activeHomeCareBookingsCount = homeCareBookings.filter((b) =>
      ACTIVE_HOMECARE_STATUSES.has(b.status)
    ).length;
    const completedHomeCareCount = homeCareBookings.filter(
      (b) => b.status === HomeCareBookingStatus.COMPLETED
    ).length;

    const activeMarketplaceBookingsCount = marketplaceBookings.filter((b: any) =>
      ACTIVE_MARKETPLACE_BOOKING_STATUSES.has(b.bookingStatus)
    ).length;
    const completedMarketplaceCount = marketplaceBookings.filter(
      (b: any) => b.bookingStatus === MarketplaceBookingStatus.COMPLETED
    ).length;

    let openDisputesCount = 0;
    let pendingRefundsCount = 0;
    let financialLedgerEntriesRetainedCount = 0;

    for (const b of marketplaceBookings) {
      const [disputes, refunds, payments] = await Promise.all([
        prisma.serviceDisputeTicket.findMany({ where: { bookingId: b.id } }),
        prisma.refundRequest.findMany({ where: { bookingId: b.id } }),
        prisma.paymentLedgerEntry.findMany({ where: { bookingId: b.id } }),
      ]);
      openDisputesCount += disputes.filter((d: any) => OPEN_DISPUTE_STATUSES.has(d.status)).length;
      pendingRefundsCount += refunds.filter((r: any) =>
        PENDING_REFUND_STATUSES.has(r.refundStatus)
      ).length;
      financialLedgerEntriesRetainedCount += payments.length + refunds.length;
    }

    const activeBlockerReasons: string[] = [];
    if (activeHomeCareBookingsCount > 0) {
      activeBlockerReasons.push(
        `${activeHomeCareBookingsCount} active Home-Care nursing booking(s) must be completed or cancelled first.`
      );
    }
    if (activeMarketplaceBookingsCount > 0) {
      activeBlockerReasons.push(
        `${activeMarketplaceBookingsCount} active Partner Marketplace booking(s) must be completed or cancelled first.`
      );
    }
    if (openDisputesCount > 0) {
      activeBlockerReasons.push(
        `${openDisputesCount} open Service Dispute Ticket(s) must be resolved before permanent account deletion.`
      );
    }
    if (pendingRefundsCount > 0) {
      activeBlockerReasons.push(
        `${pendingRefundsCount} pending Refund Request(s) must be settled before permanent account deletion.`
      );
    }

    const completedClinicalVisitsRetainedCount =
      completedHomeCareCount + completedMarketplaceCount;

    const legalRetentionExceptions: string[] = [];
    if (completedClinicalVisitsRetainedCount > 0) {
      legalRetentionExceptions.push(
        `${completedClinicalVisitsRetainedCount} completed clinical service visit log(s) are retained in anonymized form for clinical audit compliance.`
      );
    }
    if (financialLedgerEntriesRetainedCount > 0) {
      legalRetentionExceptions.push(
        `${financialLedgerEntriesRetainedCount} payment/refund financial ledger entry(ies) are retained for statutory accounting and tax audit compliance.`
      );
    }
    if (legalRetentionExceptions.length === 0) {
      legalRetentionExceptions.push(
        'Immutable security audit log references are retained without personal health identifiers.'
      );
    }

    return {
      activeHomeCareBookingsCount,
      activeMarketplaceBookingsCount,
      openDisputesCount,
      pendingRefundsCount,
      completedClinicalVisitsRetainedCount,
      financialLedgerEntriesRetainedCount,
      hasActiveBlockers: activeBlockerReasons.length > 0,
      activeBlockerReasons,
      legalRetentionExceptions,
    };
  }

  /**
   * Submits an authenticated Temporary Account Deactivation or Permanent Account Deletion request.
   * Never immediately hard-deletes clinical or financial records that must legally be retained.
   */
  private readonly accountRequestLocksByUser = new Map<string, Promise<unknown>>();

  private async runWithPatientAccountRequestLock<T>(
    userId: string,
    fn: () => Promise<T>
  ): Promise<T> {
    const previous = this.accountRequestLocksByUser.get(userId) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chained = previous.then(() => current, () => current);
    this.accountRequestLocksByUser.set(userId, chained);

    await previous.catch(() => undefined);
    try {
      return await fn();
    } finally {
      release();
      if (this.accountRequestLocksByUser.get(userId) === chained) {
        this.accountRequestLocksByUser.delete(userId);
      }
    }
  }

  private decryptPrivacyRecord<T>(row: { payloadEncrypted: string }): T {
    try {
      return JSON.parse(decryptPrivacyPayload(row.payloadEncrypted)) as T;
    } catch {
      throw AppError.serviceUnavailable(
        'A protected privacy record could not be authenticated or decrypted',
        ErrorCodes.SERVICE_UNAVAILABLE
      );
    }
  }

  private encryptPrivacyRecord(record: object): string {
    return encryptPrivacyPayload(JSON.stringify(record));
  }

  private async legacyPrivacyRecords<T>(
    resourceType: string,
    patientUserId?: string
  ): Promise<T[]> {
    const logs = await prisma.auditLog.findMany({
      where: {
        resourceType,
        ...(patientUserId ? { actorId: patientUserId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    const records: T[] = [];
    for (const log of logs) {
      if (!log.detailsJson) continue;
      try {
        const parsed = JSON.parse(log.detailsJson) as T & { patientUserId?: string };
        if (!patientUserId || parsed.patientUserId === patientUserId) records.push(parsed);
      } catch {
        // Malformed legacy audit payloads are never returned.
      }
    }
    return records;
  }

  private parseAccountLifecycleRequestRecord(
    detailsJson: string | null | undefined
  ): AccountLifecycleRequestRecord | null {
    if (!detailsJson) return null;
    try {
      const parsed = JSON.parse(detailsJson) as Partial<AccountLifecycleRequestRecord>;
      if (
        parsed &&
        typeof parsed === 'object' &&
        typeof parsed.referenceId === 'string' &&
        typeof parsed.requestId === 'string' &&
        typeof parsed.patientUserId === 'string' &&
        typeof parsed.requestType === 'string' &&
        typeof parsed.status === 'string'
      ) {
        return parsed as AccountLifecycleRequestRecord;
      }
    } catch {
      // Ignore malformed JSON
    }
    return null;
  }

  private async listPatientAccountLifecycleRequestsFromDb(
    db: Pick<DatabaseClient, 'privacyRequestRecord' | 'auditLog'>,
    userId: string
  ): Promise<AccountLifecycleRequestRecord[]> {
    const rows = await db.privacyRequestRecord.findMany({
      where: { patientUserId: userId, requestType: PRIVACY_REQUEST_ACCOUNT },
      orderBy: { updatedAt: 'desc' },
    });
    const latest = new Map<string, AccountLifecycleRequestRecord>();
    for (const row of rows) {
      const record = this.decryptPrivacyRecord<AccountLifecycleRequestRecord>(row);
      if (record.patientUserId === userId && !latest.has(record.referenceId)) {
        latest.set(record.referenceId, record);
      }
    }
    // Backward-compatible read during the controlled legacy backfill window.
    const legacy = await db.auditLog.findMany({
      where: { resourceType: RESOURCE_TYPE_ACCOUNT_REQUEST, actorId: userId },
      orderBy: { createdAt: 'desc' },
    });
    for (const log of legacy) {
      const record = this.parseAccountLifecycleRequestRecord(log.detailsJson);
      if (record?.patientUserId === userId && !latest.has(record.referenceId)) {
        latest.set(record.referenceId, record);
      }
    }
    return Array.from(latest.values()).sort(
      (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
    );
  }

  /**
   * Submits an authenticated Temporary Account Deactivation or Permanent Account Deletion request.
   * - Prevents duplicate open requests (SUBMITTED_PENDING_REVIEW or HOLD_ACTIVE_BOOKINGS_OR_DISPUTES) with HTTP 409 CONFLICT.
   * - Serializes concurrent requests for the same patient to prevent race-condition duplicates.
   * - Never immediately hard-deletes clinical or financial records that must legally be retained.
   */
  async createAccountLifecycleRequest(
    userId: string,
    role: UserRole | string,
    rawInput: unknown,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<AccountLifecycleRequestRecord> {
    const input = parseOrThrowValidation(createAccountLifecycleRequestSchema, rawInput);
    await this.verifyPatientOwnershipOrThrow(userId, role, input.targetUserId, clientContext);

    if (!input.confirmUnderstandConsequences) {
      throw AppError.validation(
        'You must explicitly confirm that you understand the consequences of account deactivation or permanent deletion before submitting',
        [
          {
            field: 'confirmUnderstandConsequences',
            message: 'Confirmation checkbox must be checked (true)',
          },
        ]
      );
    }

    return this.runWithPatientAccountRequestLock(userId, async () => {
      return runSerializableTransaction(async (tx) => {
        const existingRequests = await this.listPatientAccountLifecycleRequestsFromDb(tx, userId);
        const existingOpenRequest = existingRequests.find(
          (r) =>
            r.status === 'SUBMITTED_PENDING_REVIEW' ||
            r.status === 'HOLD_ACTIVE_BOOKINGS_OR_DISPUTES'
        );

        if (existingOpenRequest) {
          throw AppError.conflict(
            `An open account lifecycle request (${existingOpenRequest.referenceId}) is already pending (${existingOpenRequest.status}) for this patient`,
            ErrorCodes.CONFLICT
          );
        }

        const patient = await tx.patient.findUnique({ where: { userId } });
        const retentionSummary = await this.getAccountRetentionSummary(userId);

        const requestId = crypto.randomUUID();
        const shortHash = requestId.replace(/-/g, '').slice(0, 8).toUpperCase();
        const prefix = input.requestType === 'PERMANENT_DELETION' ? 'DEL' : 'DEA';
        const referenceId = `ACR-${prefix}-${shortHash}`;
        const nowIso = new Date().toISOString();

        const initialStatus: AccountLifecycleRequestStatus =
          input.requestType === 'PERMANENT_DELETION' && retentionSummary.hasActiveBlockers
            ? 'HOLD_ACTIVE_BOOKINGS_OR_DISPUTES'
            : 'SUBMITTED_PENDING_REVIEW';

        const record: AccountLifecycleRequestRecord = {
          requestId,
          referenceId,
          patientUserId: userId,
          patientId: patient?.patientId ?? null,
          requestType: input.requestType,
          status: initialStatus,
          reason: input.reason,
          confirmedConsequences: true,
          retentionSummary,
          adminReviewNotes: null,
          reviewedByAdminId: null,
          reviewedAt: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        await tx.privacyRequestRecord.create({
          data: {
            id: requestId,
            patientUserId: userId,
            requestType: PRIVACY_REQUEST_ACCOUNT,
            referenceId,
            status: initialStatus,
            payloadEncrypted: this.encryptPrivacyRecord(record),
            createdAt: new Date(nowIso),
            updatedAt: new Date(nowIso),
          },
        });
        await auditService.record({
          actorId: userId,
          action: AuditAction.PATIENT_PROFILE_UPDATED,
          resourceType: 'PrivacyRequestRecord',
          resourceId: referenceId,
          ipAddress: clientContext?.ip,
          userAgent: clientContext?.userAgent,
          details: { requestType: PRIVACY_REQUEST_ACCOUNT, status: initialStatus, event: 'SUBMITTED' },
        }, tx);

        return record;
      });
    });
  }

  /**
   * Lists the authenticated patient's own account deactivation/deletion requests.
   * Uses actorId: userId in the Prisma query so other patients' requests never truncate or leak.
   */
  async listPatientAccountLifecycleRequests(
    userId: string
  ): Promise<AccountLifecycleRequestRecord[]> {
    return this.listPatientAccountLifecycleRequestsFromDb(prisma, userId);
  }

  /**
   * Resolves the latest AccountLifecycleRequestRecord by referenceId (resourceId) or requestId (id)
   * without relying on an arbitrary take: 200 global limit.
   */
  private async findAccountLifecycleRequestByReferenceOrId(
    db: Pick<DatabaseClient, 'privacyRequestRecord' | 'auditLog'>,
    referenceOrRequestId: string
  ): Promise<AccountLifecycleRequestRecord | null> {
    const normalized = referenceOrRequestId.trim();
    if (!normalized) return null;
    const byReference = await db.privacyRequestRecord.findUnique({ where: { referenceId: normalized } });
    if (byReference) return this.decryptPrivacyRecord<AccountLifecycleRequestRecord>(byReference);
    const byId = await db.privacyRequestRecord.findUnique({ where: { id: normalized } });
    if (byId) return this.decryptPrivacyRecord<AccountLifecycleRequestRecord>(byId);

    const legacy = await db.auditLog.findMany({
      where: {
        resourceType: RESOURCE_TYPE_ACCOUNT_REQUEST,
        resourceId: normalized,
      },
      orderBy: { createdAt: 'desc' },
    });
    for (const log of legacy) {
      const parsed = this.parseAccountLifecycleRequestRecord(log.detailsJson);
      if (parsed) return parsed;
    }
    const legacyById = await db.auditLog.findMany({
      where: { resourceType: RESOURCE_TYPE_ACCOUNT_REQUEST, id: normalized },
      orderBy: { createdAt: 'desc' },
      take: 1,
    });
    if (legacyById[0]) {
      const parsed = this.parseAccountLifecycleRequestRecord(legacyById[0].detailsJson);
      if (parsed) {
        const latestForReference = await db.auditLog.findMany({
          where: {
            resourceType: RESOURCE_TYPE_ACCOUNT_REQUEST,
            resourceId: parsed.referenceId,
          },
          orderBy: { createdAt: 'desc' },
        });
        for (const log of latestForReference) {
          const latest = this.parseAccountLifecycleRequestRecord(log.detailsJson);
          if (latest) return latest;
        }
        return parsed;
      }
    }
    return null;
  }

  /**
   * Admin review of an Account Deactivation or Permanent Deletion request.
   * Restricted to OPERATIONS_ADMIN and SUPER_ADMIN (FINANCE_ADMIN is blocked by the Clinical Firewall).
   * When PERMANENT_DELETION is approved and no active bookings/disputes exist, personal & clinical profile fields
   * are atomically anonymized, User.mobile is pseudonymized, active consents are revoked, and the account is
   * deactivated while statutory clinical & financial records are retained.
   */
  async adminReviewAccountLifecycleRequest(
    adminActor: { userId: string; role: UserRole | string },
    referenceOrRequestId: string,
    rawInput: unknown,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<AccountLifecycleRequestRecord> {
    if (adminActor.role === UserRole.FINANCE_ADMIN) {
      await auditService.record({
        actorId: adminActor.userId,
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
        resourceType: RESOURCE_TYPE_ACCOUNT_REQUEST,
        resourceId: referenceOrRequestId,
        ipAddress: clientContext?.ip,
        userAgent: clientContext?.userAgent,
        details: {
          reason: 'FINANCE_ADMIN_CLINICAL_FIREWALL_BLOCKED_PATIENT_ACCOUNT_REVIEW',
        },
      });
      throw AppError.forbidden(
        'Clinical Firewall: FINANCE_ADMIN is restricted to financial ledgers and cannot review patient clinical/privacy account lifecycle requests',
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }

    if (
      adminActor.role !== UserRole.OPERATIONS_ADMIN &&
      adminActor.role !== UserRole.SUPER_ADMIN
    ) {
      throw AppError.forbidden(
        'Only OPERATIONS_ADMIN or SUPER_ADMIN can review patient account lifecycle requests',
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }

    const input = parseOrThrowValidation(adminReviewAccountLifecycleRequestSchema, rawInput);

    const targetRecord = await this.findAccountLifecycleRequestByReferenceOrId(
      prisma,
      referenceOrRequestId
    );

    if (!targetRecord) {
      throw AppError.notFound(
        `Account lifecycle request ${referenceOrRequestId} not found`,
        ErrorCodes.RESOURCE_NOT_FOUND
      );
    }

    const freshRetention = await this.getAccountRetentionSummary(targetRecord.patientUserId);
    const now = new Date();
    const nowIso = now.toISOString();

    return prisma.$transaction(async (tx) => {
      let nextStatus: AccountLifecycleRequestStatus = targetRecord.status;

      if (input.decision === 'REJECT') {
        nextStatus = 'REJECTED';
      } else if (input.decision === 'PLACE_ON_HOLD') {
        nextStatus = 'HOLD_ACTIVE_BOOKINGS_OR_DISPUTES';
      } else if (input.decision === 'APPROVE') {
        if (freshRetention.hasActiveBlockers) {
          throw AppError.conflict(
            `Cannot approve ${targetRecord.requestType} while active bookings, open disputes, or pending refunds exist: ${freshRetention.activeBlockerReasons.join(' ')}`,
            ErrorCodes.CONFLICT
          );
        }

        if (targetRecord.requestType === 'TEMPORARY_DEACTIVATION') {
          nextStatus = 'APPROVED_DEACTIVATED';
          await tx.user.update({
            where: { id: targetRecord.patientUserId },
            data: { isActive: false },
          });
          await tx.refreshToken.updateMany({
            where: { userId: targetRecord.patientUserId, revokedAt: null },
            data: { revokedAt: now },
          });
          await auditService.record({
            actorId: adminActor.userId,
            action: AuditAction.REFRESH_TOKEN_FAMILY_REVOKED,
            resourceType: 'UserSessions',
            resourceId: targetRecord.patientUserId,
            details: { reason: 'ACCOUNT_DEACTIVATED_OR_ANONYMIZED' },
          }, tx);
        } else {
          // PERMANENT_DELETION: Atomically anonymize all personal & clinical identifiers in Patient,
          // revoke all active consents, pseudonymize User.mobile, deactivate login, and preserve
          // statutory clinical/financial ledger entries.
          nextStatus = 'APPROVED_ANONYMIZED_WITH_RETENTION';
          const existingPatient = await tx.patient.findUnique({
            where: { userId: targetRecord.patientUserId },
          });
          if (existingPatient) {
            await tx.patient.update({
              where: { userId: targetRecord.patientUserId },
              data: {
                firstName: null,
                middleName: null,
                lastName: null,
                fullName: `Anonymized Patient (${existingPatient.patientId})`,
                dateOfBirth: null,
                gender: null,
                bloodGroup: null,
                profilePhotoUrl: null,
                addressLine1: null,
                addressLine2: null,
                city: null,
                state: null,
                pincode: null,
                emergencyContactsJson: null,
                allergiesJson: null,
                importantMedicalInfoJson: null,
                profileCompletionPercentage: 0,
              },
            });
          }

          const existingConsents = await tx.patientConsent.findMany({
            where: { patientUserId: targetRecord.patientUserId },
          });
          for (const c of existingConsents) {
            if (c.isGranted) {
              await tx.patientConsent.upsert({
                where: {
                  patientUserId_purpose: {
                    patientUserId: targetRecord.patientUserId,
                    purpose: c.purpose,
                  },
                },
                create: {
                  patientUserId: targetRecord.patientUserId,
                  patientProfileId: existingPatient?.id ?? null,
                  purpose: c.purpose,
                  isGranted: false,
                  consentVersion: c.consentVersion,
                  grantedAt: c.grantedAt,
                  revokedAt: now,
                },
                update: {
                  isGranted: false,
                  revokedAt: now,
                },
              });
            }
          }

          const userPrefix = targetRecord.patientUserId
            .replace(/-/g, '')
            .slice(0, 12)
            .toUpperCase();
          const irreversibleDigest = crypto
            .createHash('sha256')
            .update(`NITYAAYU_DELETED_ACCOUNT:${targetRecord.patientUserId}:${targetRecord.requestId}`)
            .digest('hex')
            .slice(0, 16)
            .toUpperCase();
          const pseudonymizedMobile = `DELETED_${userPrefix}_${irreversibleDigest}`;

          await tx.user.update({
            where: { id: targetRecord.patientUserId },
            data: {
              mobile: pseudonymizedMobile,
              fullName: null,
              isActive: false,
            },
          });
          await tx.refreshToken.updateMany({
            where: { userId: targetRecord.patientUserId, revokedAt: null },
            data: { revokedAt: now },
          });
          await auditService.record({
            actorId: adminActor.userId,
            action: AuditAction.REFRESH_TOKEN_FAMILY_REVOKED,
            resourceType: 'UserSessions',
            resourceId: targetRecord.patientUserId,
            details: { reason: 'ACCOUNT_DEACTIVATED_OR_ANONYMIZED' },
          }, tx);
        }
      }

      const updatedRecord: AccountLifecycleRequestRecord = {
        ...targetRecord,
        status: nextStatus,
        retentionSummary: freshRetention,
        adminReviewNotes: input.reviewNotes,
        reviewedByAdminId: adminActor.userId,
        reviewedAt: nowIso,
        updatedAt: nowIso,
      };

      const stored = await tx.privacyRequestRecord.findUnique({
        where: { referenceId: updatedRecord.referenceId },
      });
      if (stored) {
        await tx.privacyRequestRecord.update({
          where: { id: stored.id },
          data: {
            status: updatedRecord.status,
            payloadEncrypted: this.encryptPrivacyRecord(updatedRecord),
            updatedAt: now,
          },
        });
      } else {
        await tx.privacyRequestRecord.create({
          data: {
            id: updatedRecord.requestId,
            patientUserId: updatedRecord.patientUserId,
            requestType: PRIVACY_REQUEST_ACCOUNT,
            referenceId: updatedRecord.referenceId,
            status: updatedRecord.status,
            payloadEncrypted: this.encryptPrivacyRecord(updatedRecord),
            createdAt: new Date(updatedRecord.createdAt),
            updatedAt: now,
          },
        });
      }
      await auditService.record({
        actorId: adminActor.userId,
        action: AuditAction.PATIENT_PROFILE_UPDATED,
        resourceType: 'PrivacyRequestRecord',
        resourceId: updatedRecord.referenceId,
        ipAddress: clientContext?.ip,
        userAgent: clientContext?.userAgent,
        details: { requestType: PRIVACY_REQUEST_ACCOUNT, status: updatedRecord.status, event: 'REVIEWED' },
      }, tx);

      return updatedRecord;
    });
  }

  /**
   * Exports a machine-readable personal data package for the authenticated patient (Right to Access & Portability).
   * Strictly prevents cross-patient IDOR and strips internal password hashes, salts, and raw encryption ciphertexts.
   */
  async exportPatientPersonalData(
    userId: string,
    role: UserRole | string,
    requestedTargetUserId?: string,
    clientContext?: { ip?: string; userAgent?: string }
  ) {
    await this.verifyPatientOwnershipOrThrow(
      userId,
      role,
      requestedTargetUserId,
      clientContext
    );

    const profile = await patientService.getProfile(userId);
    const { consents, history: consentHistory } = await this.getConsentDashboard(userId);
    const retentionSummary = await this.getAccountRetentionSummary(userId);
    const [homeCareBookings, marketplaceBookings, accountRequests, dataRightsRequests, grievances] =
      await Promise.all([
        prisma.homeCareBooking.findMany({
          where: { patientUserId: userId },
          orderBy: { createdAt: 'desc' },
        }),
        prisma.marketplaceBooking.findMany({
          where: { bookedByUserId: userId },
          orderBy: { createdAt: 'desc' },
        }),
        this.listPatientAccountLifecycleRequests(userId),
        this.listPatientDataRightsRequests(userId),
        this.listPatientGrievances(userId),
      ]);

    const sanitizedHomeCareBookings = homeCareBookings.map((b) => ({
      id: b.id,
      bookingReference: b.bookingReference,
      serviceType: b.serviceType,
      shiftType: b.shiftType,
      serviceDate: b.serviceDate,
      city: b.city,
      state: b.state,
      pincode: b.pincode,
      status: b.status,
      createdAt: b.createdAt.toISOString(),
    }));

    const sanitizedMarketplaceBookings = marketplaceBookings.map((b: any) => ({
      id: b.id,
      partnerProfileId: b.partnerProfileId,
      partnerCategorySnapshot: b.partnerCategorySnapshot,
      serviceCatalogId: b.serviceCatalogId,
      deliveryMode: b.deliveryMode,
      quotedBasePricePaise: b.quotedBasePricePaise,
      quotedHomeVisitFeePaise: b.quotedHomeVisitFeePaise,
      grossTotalAmountPaise: b.grossTotalAmountPaise,
      bookingStatus: b.bookingStatus,
      paymentStatus: b.paymentStatus,
      refundStatus: b.refundStatus,
      createdAt: b.createdAt instanceof Date ? b.createdAt.toISOString() : String(b.createdAt),
    }));

    await auditService.record({
      actorId: userId,
      action: AuditAction.PATIENT_PROFILE_UPDATED,
      resourceType: 'PatientPersonalDataExport',
      resourceId: profile.patientId,
      ipAddress: clientContext?.ip,
      userAgent: clientContext?.userAgent,
      details: {
        exportedAt: new Date().toISOString(),
        homeCareBookingsCount: sanitizedHomeCareBookings.length,
        marketplaceBookingsCount: sanitizedMarketplaceBookings.length,
      },
    });

    return {
      exportReferenceId: `EXP-${profile.patientId}-${Date.now().toString(36).toUpperCase()}`,
      generatedAt: new Date().toISOString(),
      dataPrincipal: {
        userId: profile.userId,
        patientId: profile.patientId,
        mobile: profile.mobile,
        fullName: profile.fullName,
        firstName: profile.firstName,
        middleName: profile.middleName,
        lastName: profile.lastName,
        dateOfBirth: profile.dateOfBirth,
        gender: profile.gender,
        bloodGroup: profile.bloodGroup,
        bloodGroupDisplay: profile.bloodGroupDisplay,
        preferredLanguage: profile.preferredLanguage,
        address: profile.address,
        emergencyContacts: profile.emergencyContacts,
        allergies: profile.allergies,
        importantMedicalInfo: profile.importantMedicalInfo,
        abhaLinked: false,
      },
      consents,
      consentHistory,
      homeCareBookings: sanitizedHomeCareBookings,
      marketplaceBookings: sanitizedMarketplaceBookings,
      retentionSummary,
      accountLifecycleRequests: accountRequests,
      dataRightsRequests,
      grievances,
    };
  }

  /**
   * Submits a Patient Data Rights Request (Portability Copy, Correction, or Erasure of optional fields).
   */
  async createDataRightsRequest(
    userId: string,
    role: UserRole | string,
    rawInput: unknown,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<DataRightsRequestRecord> {
    const input = parseOrThrowValidation(createDataRightsRequestSchema, rawInput);
    await this.verifyPatientOwnershipOrThrow(userId, role, input.targetUserId, clientContext);
    const requestId = crypto.randomUUID();
    const referenceId = `DRR-${requestId.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
    const nowIso = new Date().toISOString();
    let status: DataRightsRequestRecord['status'] = 'SUBMITTED';
    let resolutionNotes: string | null = null;
    if (input.requestType === 'DATA_CORRECTION' && input.proposedCorrections) {
      await patientService.updateProfile(userId, input.proposedCorrections, clientContext);
      status = 'COMPLETED';
      resolutionNotes = `Applied requested profile corrections to fields: ${Object.keys(input.proposedCorrections).join(', ')}`;
    } else if (input.requestType === 'DATA_PORTABILITY_COPY') {
      status = 'COMPLETED';
      resolutionNotes = 'Personal data export generated and made available via GET /api/v1/patient/privacy/data-export';
    } else if (input.requestType === 'DATA_ERASURE') {
      const retention = await this.getAccountRetentionSummary(userId);
      const existingPatient = await prisma.patient.findUnique({ where: { userId } });
      if (existingPatient) {
        const eraseUpdates: Record<string, any> = {};
        if (input.targetFields.includes('allergies')) eraseUpdates.allergiesJson = JSON.stringify([]);
        if (input.targetFields.includes('emergencyContacts')) eraseUpdates.emergencyContactsJson = JSON.stringify([]);
        if (input.targetFields.includes('importantMedicalInfo')) eraseUpdates.importantMedicalInfoJson = null;
        if (input.targetFields.includes('address')) {
          eraseUpdates.addressLine1 = null;
          eraseUpdates.addressLine2 = null;
        }
        if (Object.keys(eraseUpdates).length > 0) {
          await prisma.patient.update({ where: { userId }, data: eraseUpdates });
        }
      }
      status = retention.completedClinicalVisitsRetainedCount > 0 ||
        retention.financialLedgerEntriesRetainedCount > 0
        ? 'PARTIALLY_COMPLETED_WITH_RETENTION' : 'COMPLETED';
      resolutionNotes = 'Requested optional personal profile fields erased. Completed clinical visit logs and financial payment ledgers remain protected under statutory retention rules.';
    }
    const record: DataRightsRequestRecord = {
      requestId, referenceId, patientUserId: userId, requestType: input.requestType,
      status, targetFields: input.targetFields, details: input.details, resolutionNotes,
      createdAt: nowIso, updatedAt: nowIso,
    };
    await prisma.privacyRequestRecord.create({
      data: {
        id: requestId, patientUserId: userId, requestType: PRIVACY_REQUEST_DATA_RIGHTS,
        referenceId, status, payloadEncrypted: this.encryptPrivacyRecord(record),
        createdAt: new Date(nowIso), updatedAt: new Date(nowIso),
      },
    });
    await auditService.record({
      actorId: userId, action: AuditAction.PATIENT_PROFILE_UPDATED,
      resourceType: 'PrivacyRequestRecord', resourceId: referenceId,
      ipAddress: clientContext?.ip, userAgent: clientContext?.userAgent,
      details: { requestType: PRIVACY_REQUEST_DATA_RIGHTS, status, event: 'SUBMITTED' },
    });
    return record;
  }

  async listPatientDataRightsRequests(userId: string): Promise<DataRightsRequestRecord[]> {
    const rows = await prisma.privacyRequestRecord.findMany({
      where: { patientUserId: userId, requestType: PRIVACY_REQUEST_DATA_RIGHTS },
      orderBy: { updatedAt: 'desc' },
      take: 50,
    });
    const items = rows.map((row) => this.decryptPrivacyRecord<DataRightsRequestRecord>(row));
    const legacy = await this.legacyPrivacyRecords<DataRightsRequestRecord>(
      RESOURCE_TYPE_DATA_RIGHTS_REQUEST, userId
    );
    const seen = new Set(items.map((item) => item.referenceId));
    for (const item of legacy) if (!seen.has(item.referenceId)) items.push(item);
    return items.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)).slice(0, 50);
  }

  /**
   * Submits a Patient Privacy Grievance Ticket with tracking Reference ID.
   */
  async createPrivacyGrievance(
    userId: string,
    role: UserRole | string,
    rawInput: unknown,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<PrivacyGrievanceRecord> {
    await this.verifyPatientOwnershipOrThrow(userId, role, undefined, clientContext);
    const input = parseOrThrowValidation(createPrivacyGrievanceSchema, rawInput);
    const grievanceId = crypto.randomUUID();
    const referenceId = `GRV-${grievanceId.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
    const nowIso = new Date().toISOString();
    const record: PrivacyGrievanceRecord = {
      grievanceId, referenceId, patientUserId: userId, category: input.category,
      subject: input.subject, description: input.description,
      preferredContactMobile: input.preferredContactMobile ?? null,
      status: 'OPEN', resolutionNotes: null, createdAt: nowIso, updatedAt: nowIso, revision: 1,
    };
    await prisma.privacyRequestRecord.create({
      data: {
        id: grievanceId, patientUserId: userId, requestType: PRIVACY_REQUEST_GRIEVANCE,
        referenceId, status: record.status, payloadEncrypted: this.encryptPrivacyRecord(record),
        createdAt: new Date(nowIso), updatedAt: new Date(nowIso),
      },
    });
    await auditService.record({
      actorId: userId, action: AuditAction.PATIENT_PROFILE_UPDATED,
      resourceType: 'PrivacyRequestRecord', resourceId: referenceId,
      ipAddress: clientContext?.ip, userAgent: clientContext?.userAgent,
      details: { requestType: PRIVACY_REQUEST_GRIEVANCE, status: record.status, event: 'SUBMITTED' },
    });
    return record;
  }

  async listPatientGrievances(userId: string): Promise<PrivacyGrievanceRecord[]> {
    const rows = await prisma.privacyRequestRecord.findMany({
      where: { patientUserId: userId, requestType: PRIVACY_REQUEST_GRIEVANCE },
      orderBy: { updatedAt: 'desc' },
      take: 50,
    });
    const latest = new Map<string, PrivacyGrievanceRecord>();
    for (const row of rows) {
      const parsed = this.decryptPrivacyRecord<PrivacyGrievanceRecord>(row);
      if (parsed.patientUserId === userId) latest.set(parsed.referenceId, parsed);
    }
    const legacy = await this.legacyPrivacyRecords<PrivacyGrievanceRecord>(
      RESOURCE_TYPE_GRIEVANCE_TICKET, userId
    );
    for (const parsed of legacy) {
      const current = latest.get(parsed.referenceId);
      if (!current || isNewerPrivacyGrievanceRecord(parsed, current)) latest.set(parsed.referenceId, parsed);
    }
    return Array.from(latest.values()).sort(
      (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
    );
  }

  /**
   * Lists all patient account lifecycle requests and privacy grievances for Operations/Super Admin.
   * Strictly enforces FINANCE_ADMIN Clinical Firewall (403 FORBIDDEN).
   */
  async adminReviewPrivacyGrievance(
    adminActor: { userId: string; role: UserRole | string },
    referenceOrGrievanceId: string,
    rawInput: unknown,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<PrivacyGrievanceRecord> {
    if (adminActor.role === UserRole.FINANCE_ADMIN) {
      await auditService.record({
        actorId: adminActor.userId, action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
        resourceType: RESOURCE_TYPE_GRIEVANCE_TICKET, resourceId: referenceOrGrievanceId,
        ipAddress: clientContext?.ip, userAgent: clientContext?.userAgent,
        details: { reason: 'FINANCE_ADMIN_CLINICAL_FIREWALL_BLOCKED_PRIVACY_GRIEVANCE_REVIEW' },
      });
      throw AppError.forbidden(
        'Clinical Firewall: FINANCE_ADMIN cannot review patient privacy grievances',
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }
    if (adminActor.role !== UserRole.OPERATIONS_ADMIN && adminActor.role !== UserRole.SUPER_ADMIN) {
      throw AppError.forbidden('Only OPERATIONS_ADMIN or SUPER_ADMIN can review patient privacy grievances', ErrorCodes.INSUFFICIENT_PERMISSIONS);
    }
    const input = parseOrThrowValidation(adminReviewPrivacyGrievanceSchema, rawInput);
    let row = await prisma.privacyRequestRecord.findUnique({ where: { referenceId: referenceOrGrievanceId } });
    if (!row) row = await prisma.privacyRequestRecord.findUnique({ where: { id: referenceOrGrievanceId } });
    let target: PrivacyGrievanceRecord | null = row
      ? this.decryptPrivacyRecord<PrivacyGrievanceRecord>(row)
      : null;
    if (!target) {
      const legacy = await this.legacyPrivacyRecords<PrivacyGrievanceRecord>(RESOURCE_TYPE_GRIEVANCE_TICKET);
      for (const item of legacy) {
        if (item.referenceId === referenceOrGrievanceId || item.grievanceId === referenceOrGrievanceId) {
          if (!target || isNewerPrivacyGrievanceRecord(item, target)) target = item;
        }
      }
    }
    if (!target) throw AppError.notFound(`Privacy grievance ${referenceOrGrievanceId} not found`, ErrorCodes.RESOURCE_NOT_FOUND);
    if (target.status === 'RESOLVED' && input.status !== 'RESOLVED') {
      throw AppError.conflict('A resolved privacy grievance cannot be reopened through this action', ErrorCodes.CONFLICT);
    }
    const previousUpdatedAt = Date.parse(target.updatedAt || target.createdAt);
    const nextUpdatedAt = new Date(Math.max(Date.now(), Number.isFinite(previousUpdatedAt) ? previousUpdatedAt + 1 : Date.now()));
    const updatedRecord: PrivacyGrievanceRecord = {
      ...target, status: input.status, resolutionNotes: input.resolutionNotes,
      updatedAt: nextUpdatedAt.toISOString(), revision: (target.revision ?? 0) + 1,
    };
    if (row) {
      await prisma.privacyRequestRecord.update({
        where: { id: row.id },
        data: { status: updatedRecord.status, payloadEncrypted: this.encryptPrivacyRecord(updatedRecord), updatedAt: nextUpdatedAt },
      });
    } else {
      await prisma.privacyRequestRecord.create({
        data: {
          id: updatedRecord.grievanceId, patientUserId: updatedRecord.patientUserId,
          requestType: PRIVACY_REQUEST_GRIEVANCE, referenceId: updatedRecord.referenceId,
          status: updatedRecord.status, payloadEncrypted: this.encryptPrivacyRecord(updatedRecord),
          createdAt: new Date(updatedRecord.createdAt), updatedAt: nextUpdatedAt,
        },
      });
    }
    await auditService.record({
      actorId: adminActor.userId, action: AuditAction.PATIENT_PROFILE_UPDATED,
      resourceType: 'PrivacyRequestRecord', resourceId: updatedRecord.referenceId,
      ipAddress: clientContext?.ip, userAgent: clientContext?.userAgent,
      details: { requestType: PRIVACY_REQUEST_GRIEVANCE, status: updatedRecord.status, event: 'REVIEWED' },
    });
    return updatedRecord;
  }

  async listAdminPrivacyOverview(
    adminActor: { userId: string; role: UserRole | string },
    clientContext?: { ip?: string; userAgent?: string }
  ) {
    if (adminActor.role === UserRole.FINANCE_ADMIN) {
      await auditService.record({
        actorId: adminActor.userId, action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
        resourceType: 'AdminPrivacyOverview', resourceId: 'CLINICAL_FIREWALL',
        ipAddress: clientContext?.ip, userAgent: clientContext?.userAgent,
        details: { reason: 'FINANCE_ADMIN_BLOCKED_FROM_PATIENT_PRIVACY_OVERVIEW' },
      });
      throw AppError.forbidden(
        'Clinical Firewall: FINANCE_ADMIN cannot access patient privacy, consent, or clinical deletion records',
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }
    if (adminActor.role !== UserRole.OPERATIONS_ADMIN && adminActor.role !== UserRole.SUPER_ADMIN) {
      throw AppError.forbidden(
        'Only OPERATIONS_ADMIN or SUPER_ADMIN can access the privacy & account deletion review queue',
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }
    const rows = await prisma.privacyRequestRecord.findMany({
      where: { requestType: { in: [PRIVACY_REQUEST_ACCOUNT, PRIVACY_REQUEST_DATA_RIGHTS, PRIVACY_REQUEST_GRIEVANCE] } },
      orderBy: { updatedAt: 'desc' },
      take: 300,
    });
    const accounts: AccountLifecycleRequestRecord[] = [];
    const dataRights: DataRightsRequestRecord[] = [];
    const grievances: PrivacyGrievanceRecord[] = [];
    for (const row of rows) {
      const payload = this.decryptPrivacyRecord<AccountLifecycleRequestRecord | DataRightsRequestRecord | PrivacyGrievanceRecord>(row);
      if (row.requestType === PRIVACY_REQUEST_ACCOUNT) accounts.push(payload as AccountLifecycleRequestRecord);
      else if (row.requestType === PRIVACY_REQUEST_DATA_RIGHTS) dataRights.push(payload as DataRightsRequestRecord);
      else if (row.requestType === PRIVACY_REQUEST_GRIEVANCE) grievances.push(payload as PrivacyGrievanceRecord);
    }
    const [legacyAccounts, legacyDataRights, legacyGrievances] = await Promise.all([
      this.legacyPrivacyRecords<AccountLifecycleRequestRecord>(RESOURCE_TYPE_ACCOUNT_REQUEST),
      this.legacyPrivacyRecords<DataRightsRequestRecord>(RESOURCE_TYPE_DATA_RIGHTS_REQUEST),
      this.legacyPrivacyRecords<PrivacyGrievanceRecord>(RESOURCE_TYPE_GRIEVANCE_TICKET),
    ]);
    const mergeLatest = <T extends { referenceId: string; updatedAt: string }>(primary: T[], legacy: T[]): T[] => {
      const map = new Map<string, T>();
      for (const item of primary) map.set(item.referenceId, item);
      for (const item of legacy) {
        const current = map.get(item.referenceId);
        if (!current || Date.parse(item.updatedAt) > Date.parse(current.updatedAt)) map.set(item.referenceId, item);
      }
      return Array.from(map.values());
    };
    return {
      accountLifecycleRequests: mergeLatest(accounts, legacyAccounts),
      grievances: mergeLatest(grievances, legacyGrievances),
      dataRightsRequests: mergeLatest(dataRights, legacyDataRights),
    };
  }
}

export const privacyService = new PrivacyService();
