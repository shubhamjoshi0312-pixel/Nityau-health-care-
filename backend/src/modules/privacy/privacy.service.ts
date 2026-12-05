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
import { UserRole } from '../../common/types/roles.enum.js';
import {
  prisma,
  runSerializableTransaction,
  type DatabaseClient,
} from '../../database/prisma.js';
import { patientService } from '../patient/patient.service.js';
import {
  adminReviewAccountLifecycleRequestSchema,
  createAccountLifecycleRequestSchema,
  createDataRightsRequestSchema,
  createPrivacyGrievanceSchema,
  adminReviewPrivacyGrievanceSchema,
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
      en: 'Allows NityaAyu to store and display your self-reported blood group, known allergies, and medical conditions across your authenticated devices.',
      hi: 'नित्यायु को आपके प्रमाणित उपकरणों पर आपका स्वयं दर्ज रक्त समूह, ज्ञात एलर्जी और स्वास्थ्य विवरण सुरक्षित रखने और दिखाने की अनुमति देता है।',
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
      en: 'Optional consent. You can use NityaAyu without granting this consent, or withdraw it anytime.',
      hi: 'वैकल्पिक सहमति। आप इस सहमति के बिना भी नित्यायु का उपयोग कर सकते हैं या इसे कभी भी वापस ले सकते हैं।',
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
        version: '2026.12-DPDP-v2',
        lastUpdatedDate: '2026-12-04',
        ownerConfirmationNotice: {
          en: 'Transparency Notice: The legal operating entity name and business form, applicable registration details, principal business address, customer-care and grievance contacts, and public HTTPS policy URL are marked as owner-confirmation items and must be completed before public marketplace launch.',
          hi: 'पारदर्शिता सूचना: विधिक संचालन इकाई का नाम और व्यवसाय का स्वरूप, लागू पंजीकरण विवरण, मुख्य व्यावसायिक पता, ग्राहक सहायता/शिकायत संपर्क और सार्वजनिक HTTPS नीति URL स्वामी की पुष्टि हेतु लंबित हैं; सार्वजनिक मार्केटप्लेस लॉन्च से पहले इन्हें पूरा करना आवश्यक है।',
        },
        placeholdersRequiringOwnerConfirmation: [
          '[OWNER_CONFIRMATION_REQUIRED: Legal Operating Entity Name, Business Form and Applicable Registration Details (CIN/LLPIN/GSTIN only if applicable)]',
          '[OWNER_CONFIRMATION_REQUIRED: Registered Office Postal Address]',
          '[OWNER_CONFIRMATION_REQUIRED: Data Protection / Privacy Grievance Contact Name, Email & Phone]',
          '[OWNER_CONFIRMATION_REQUIRED: Consumer Grievance Officer Name, Designation, Email & Phone]',
          '[OWNER_CONFIRMATION_REQUIRED: Customer Care Email & Phone]',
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
              en: 'Depending on the feature you use, we may collect information you provide and information generated to operate and secure the service: (a) account identity and contact details; (b) self-reported health details, uploaded prescriptions/reports and care notes; (c) service address and emergency contacts; (d) booking, payment, refund, payout and dispute records; (e) consent and policy-version records; and (f) technical/security records such as IP address, device/app details, timestamps, session events and user-agent data where generated by the service. We will describe feature-specific data and recipients at the point of collection where required. We do not claim that every listed data category is collected in every app build.',
              hi: 'आपके द्वारा उपयोग की गई सुविधा के अनुसार हम आपके द्वारा दी गई जानकारी और सेवा चलाने/सुरक्षित रखने के लिए बनी जानकारी एकत्र कर सकते हैं: (क) खाता पहचान और संपर्क विवरण; (ख) स्वयं दर्ज स्वास्थ्य विवरण, अपलोड किए गए प्रिस्क्रिप्शन/रिपोर्ट और देखभाल नोट्स; (ग) सेवा पता और आपातकालीन संपर्क; (घ) बुकिंग, भुगतान, रिफंड, भुगतान-निपटान और विवाद रिकॉर्ड; (ङ) सहमति और नीति-संस्करण रिकॉर्ड; तथा (च) जहाँ सेवा द्वारा बनाया जाता है, IP पता, डिवाइस/ऐप विवरण, समय-मुद्राएँ, सत्र घटनाएँ और user-agent जैसे तकनीकी/सुरक्षा रिकॉर्ड। जहाँ आवश्यक होगा, सुविधा के समय संबंधित डेटा और प्राप्तकर्ताओं की जानकारी दी जाएगी। हम यह दावा नहीं करते कि ऐप के हर संस्करण में सूची की हर श्रेणी एकत्र होती है।',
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
              en: 'You can submit a privacy grievance or data-rights request directly inside the app and receive a tracking reference ID. Before public launch, the platform owner must confirm and replace the following placeholders: Legal Entity / Registration: [OWNER_CONFIRMATION_REQUIRED: Legal Operating Entity Name and Applicable Registration Details] • Registered Address: [OWNER_CONFIRMATION_REQUIRED: Registered Office Postal Address] • Grievance Officer: [OWNER_CONFIRMATION_REQUIRED: Grievance Officer Name, Email & Phone].',
              hi: 'आप ऐप के भीतर सीधे गोपनीयता शिकायत या डेटा-अधिकार अनुरोध दर्ज कर सकते हैं और ट्रैकिंग संदर्भ आईडी प्राप्त कर सकते हैं। सार्वजनिक लॉन्च से पहले प्लेटफ़ॉर्म स्वामी को निम्नलिखित विवरणों की पुष्टि करनी होगी: विधिक इकाई/पंजीकरण: [OWNER_CONFIRMATION_REQUIRED: Legal Entity Name & CIN] • पंजीकृत पता: [OWNER_CONFIRMATION_REQUIRED: Registered Office Postal Address] • शिकायत अधिकारी: [OWNER_CONFIRMATION_REQUIRED: Grievance Officer Name, Email & Phone]।',
            },
          },

          {
            sectionId: '8_lawful_disclosure_and_public_authorities',
            title: {
              en: '8. Disclosure Required by Law, Courts, Police or Government Authorities',
              hi: '8. कानून, न्यायालय, पुलिस या सरकारी प्राधिकरण के वैध आदेश पर जानकारी साझा करना',
            },
            body: {
              en: 'NityaAyu does not provide routine or unrestricted access to patient information to any police, government department or other third party. However, we may preserve, review or disclose the minimum information reasonably necessary when we receive a legally valid and applicable court order, warrant, statutory notice, lawful direction or other binding legal process from a competent authority, or when disclosure is otherwise permitted or required by applicable Indian law to address an imminent threat to life, safety, or a serious security incident. We will take reasonable steps to verify the issuing authority, legal basis, scope and authenticity; limit disclosure to the information legally required; maintain an internal record of the request and disclosure; and, where legally permitted and safe, notify the affected person. We may seek clarification or challenge an overbroad request where lawful. We do not promise advance notice where a law or order prohibits it, where it could prejudice an investigation, or where urgent safety needs make notice impracticable. Nothing in this policy authorises unlawful surveillance, informal fishing requests, or voluntary bulk disclosure.',
              hi: 'नित्यायु पुलिस, किसी सरकारी विभाग या अन्य तीसरे पक्ष को मरीज की जानकारी तक नियमित या असीमित पहुँच नहीं देता। फिर भी, सक्षम प्राधिकरण से लागू और विधिसम्मत न्यायालय आदेश, वारंट, वैधानिक नोटिस, वैध निर्देश या अन्य बाध्यकारी कानूनी प्रक्रिया प्राप्त होने पर, अथवा भारतीय कानून के तहत जीवन/सुरक्षा के आसन्न खतरे या गंभीर सुरक्षा घटना से निपटने के लिए जहाँ अनुमति या बाध्यता हो, हम आवश्यक न्यूनतम जानकारी सुरक्षित रख सकते हैं, जाँच सकते हैं या साझा कर सकते हैं। हम उचित सीमा तक जारीकर्ता की पहचान, कानूनी आधार, दायरा और प्रामाणिकता जाँचेंगे; केवल कानूनन आवश्यक जानकारी देंगे; अनुरोध और खुलासे का आंतरिक रिकॉर्ड रखेंगे; और जहाँ कानूनन अनुमति हो तथा सुरक्षित हो, प्रभावित व्यक्ति को सूचित करेंगे। जहाँ कानून अनुमति देता है, वहाँ अस्पष्ट या अत्यधिक व्यापक अनुरोध पर स्पष्टीकरण माँगा या आपत्ति की जा सकती है। यदि कानून/आदेश सूचना देने से रोकता हो, सूचना से जाँच प्रभावित हो सकती हो या तत्काल सुरक्षा आवश्यकता के कारण सूचना देना संभव न हो, तो पहले से सूचना देने की गारंटी नहीं है। यह नीति अवैध निगरानी, अनौपचारिक मनमाने अनुरोध या बिना कारण बड़े पैमाने पर डेटा साझा करने की अनुमति नहीं देती।',
            },
          },
          {
            sectionId: '9_processors_partners_and_cross_border_processing',
            title: {
              en: '9. Service Providers, Healthcare Partners & Data Transfers',
              hi: '9. सेवा प्रदाता, स्वास्थ्य पार्टनर और डेटा स्थानांतरण',
            },
            body: {
              en: 'To operate requested services, limited information may be processed by contracted hosting, messaging, payment, security, support or other technology providers, and shared with the specific verified healthcare partner selected for a booking. Such recipients must receive only information needed for their assigned function and are expected to protect it under applicable law and contractual safeguards. Healthcare partners act under their own professional and legal duties for the care they provide. We do not sell personal or health data. If processing or storage outside India is proposed, it will be assessed against applicable Indian law, government restrictions and required safeguards before activation; this policy does not claim that all data is currently stored only in India.',
              hi: 'अनुरोधित सेवाएँ चलाने के लिए सीमित जानकारी अनुबंधित होस्टिंग, संदेश, भुगतान, सुरक्षा, सहायता या अन्य तकनीकी सेवा प्रदाताओं द्वारा संसाधित की जा सकती है और बुकिंग के लिए चुने गए विशिष्ट सत्यापित स्वास्थ्य पार्टनर के साथ साझा की जा सकती है। ऐसे प्राप्तकर्ताओं को उनके कार्य के लिए आवश्यक जानकारी ही दी जानी चाहिए और उनसे लागू कानून तथा अनुबंधित सुरक्षा उपायों के अनुसार जानकारी सुरक्षित रखने की अपेक्षा है। स्वास्थ्य पार्टनर अपनी दी गई चिकित्सा सेवा के लिए अपने पेशेवर और कानूनी दायित्वों के अधीन रहते हैं। हम व्यक्तिगत या स्वास्थ्य डेटा बेचते नहीं हैं। भारत के बाहर डेटा संसाधन या भंडारण प्रस्तावित होने पर उसे लागू भारतीय कानून, सरकारी प्रतिबंधों और आवश्यक सुरक्षा उपायों के अनुसार जाँचे बिना सक्रिय नहीं किया जाएगा; यह नीति यह दावा नहीं करती कि वर्तमान में सारा डेटा केवल भारत में ही रखा जाता है।',
            },
          },
          {
            sectionId: '10_retention_security_incidents_and_user_choices',
            title: {
              en: '10. Retention, Security Incidents & Your Choices',
              hi: '10. डेटा अवधि, सुरक्षा घटनाएँ और आपके विकल्प',
            },
            body: {
              en: 'We retain personal data only for as long as needed for the stated service purpose, account operation, safety, dispute handling, security, and applicable legal or professional record-keeping duties. When the purpose ends, data will be erased or de-identified unless a lawful retention ground applies; backups and security logs may expire under documented retention cycles. You may request access, correction, erasure, grievance review or withdrawal of optional consent through the available in-app process. Withdrawal does not undo processing already lawfully completed and may prevent a service that needs the withdrawn information. If a personal-data breach occurs, NityaAyu will assess, contain, investigate, document and make notifications to affected persons and authorities within the timelines and manner required by the provisions of Indian law then in force. No digital system can be guaranteed completely risk-free; safeguards are applied according to risk and deployment configuration.',
              hi: 'व्यक्तिगत डेटा उतनी ही अवधि तक रखा जाएगा जितना घोषित सेवा उद्देश्य, खाता संचालन, सुरक्षा, विवाद निपटान, साइबर सुरक्षा और लागू कानूनी या पेशेवर रिकॉर्ड दायित्वों के लिए आवश्यक हो। उद्देश्य पूरा होने पर डेटा मिटाया या पहचान-रहित किया जाएगा, जब तक उसे रखने का कोई वैध कानूनी आधार न हो; बैकअप और सुरक्षा लॉग दस्तावेजीकृत अवधि के अनुसार समाप्त हो सकते हैं। उपलब्ध इन-ऐप प्रक्रिया से आप डेटा देखने, सुधारने, मिटाने, शिकायत की समीक्षा या वैकल्पिक सहमति वापस लेने का अनुरोध कर सकते हैं। सहमति वापस लेने से पहले वैध रूप से पूरा किया गया प्रसंस्करण पूर्वव्यापी रूप से अवैध नहीं बनता और जिस सेवा को वह जानकारी चाहिए, वह सेवा रुक सकती है। व्यक्तिगत डेटा उल्लंघन होने पर नित्यायु घटना का आकलन, रोकथाम, जाँच और रिकॉर्ड करेगा तथा उस समय लागू भारतीय कानून के अनुसार प्रभावित व्यक्तियों और प्राधिकरणों को निर्धारित समय और तरीके से सूचना देगा। कोई डिजिटल प्रणाली पूर्णतः जोखिम-मुक्त होने की गारंटी नहीं दे सकती; सुरक्षा उपाय जोखिम और वास्तविक deployment configuration के अनुसार लागू किए जाते हैं।',
            },
          },
          {
            sectionId: '11_children_and_guardian_accounts',
            title: {
              en: '11. Children & Guardian-Managed Use',
              hi: '11. बच्चों और अभिभावक द्वारा संचालित खातों का उपयोग',
            },
            body: {
              en: 'A parent or lawful guardian must create or supervise an account and provide any legally required verifiable consent before a child uses personal-data or healthcare features. We will not knowingly use a child’s data for targeted advertising or behavioural monitoring prohibited by applicable law. Age, guardian authority and any child-specific service restrictions must be verified before enabling relevant features. Emergency help must never be delayed because an app consent screen is incomplete.',
              hi: 'बच्चे द्वारा व्यक्तिगत डेटा या स्वास्थ्य सुविधाओं के उपयोग से पहले माता-पिता या वैध अभिभावक को खाता बनाना/निगरानी करना होगा और कानूनन आवश्यक सत्यापन योग्य सहमति देनी होगी। लागू कानून द्वारा निषिद्ध बच्चों के लक्षित विज्ञापन या व्यवहार निगरानी के लिए हम जानबूझकर बच्चे का डेटा उपयोग नहीं करेंगे। संबंधित सुविधाएँ चालू करने से पहले आयु, अभिभावक का अधिकार और बच्चों से जुड़ी सेवा सीमाओं का सत्यापन आवश्यक होगा। ऐप की सहमति स्क्रीन अधूरी होने के कारण आपातकालीन सहायता में कभी देरी नहीं होनी चाहिए।',
            },
          },
        ],
      },
      termsAndConditions: {
        version: '2026.12-TERMS-v2',
        lastUpdatedDate: '2026-12-04',
        nonEmergencyMedicalDisclaimer: {
          en: 'IMPORTANT MEDICAL DISCLAIMER: NityaAyu is a healthcare coordination and home-care / partner service marketplace platform. NityaAyu is NOT a hospital and does NOT provide emergency ambulance or emergency life-support services. In a medical emergency, call 108 / 112 or go to the nearest hospital emergency department immediately.',
          hi: 'महत्वपूर्ण चिकित्सा अस्वीकरण: नित्यायु एक स्वास्थ्य समन्वय और गृह-देखभाल / पार्टनर सेवा मार्केटप्लेस प्लेटफ़ॉर्म है। नित्यायु कोई अस्पताल नहीं है और आपातकालीन एम्बुलेंस या आपातकालीन जीवन-रक्षक सेवा प्रदान नहीं करता है। किसी भी चिकित्सा आपातकाल में तुरंत 108 / 112 पर कॉल करें या निकटतम अस्पताल के आपातकालीन विभाग में जाएं।',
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
              en: 'Bookings are confirmed subject to partner slot capacity and time-conflict checks. Cancellation, rescheduling, provider no-show, patient no-show, dispatch and refund rules must be shown clearly before confirmation. No cancellation charge may be imposed unless it was disclosed in advance and is lawful; any consumer cancellation charge must also comply with applicable requirements when the platform or seller cancels. Emergency exceptions and a dispute/waiver route must be available. Unpaid bookings may expire automatically if payment is not submitted within the reservation window.',
              hi: 'बुकिंग पार्टनर स्लॉट क्षमता और समय-उपलब्धता के आधार पर की जाती है। रद्दीकरण, पुनर्निर्धारण, प्रदाता की अनुपस्थिति, मरीज की अनुपस्थिति, डिस्पैच और रिफंड नियम पुष्टि से पहले स्पष्ट दिखाए जाने चाहिए। रद्दीकरण शुल्क तभी लिया जा सकता है जब वह पहले से बताया गया हो और कानूनन मान्य हो; प्लेटफ़ॉर्म/विक्रेता द्वारा रद्द करने की स्थिति में उपभोक्ता से शुल्क लेने के नियम भी लागू कानून के अनुरूप होंगे। आपातकालीन अपवाद और विवाद/छूट का रास्ता उपलब्ध होना चाहिए। निर्धारित समय में भुगतान न होने पर अवैतनिक बुकिंग समाप्त हो सकती है।',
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
              en: 'Before confirmation, the booking must show all applicable service charges, platform/fulfilment charges, travel allowance, taxes if applicable, and the total payable amount. The applicable refund calculation, method and expected processing information must be disclosed before payment or booking confirmation. Refunds are processed only after eligibility and payment reconciliation checks, through the original payment source or another lawful, disclosed method. No customer wallet is offered in this platform version. The backend may maintain an internal refund-reserve accounting ledger to govern refund approvals and available reserve; that ledger is not, by itself, a customer wallet or a legally constituted escrow/trust account. Actual custody, settlement and transfer of money must be separately structured and verified against applicable payment and financial laws before live payments are enabled.',
              hi: 'पुष्टि से पहले बुकिंग में लागू सेवा शुल्क, प्लेटफ़ॉर्म/पूर्ति शुल्क, यात्रा भत्ता, लागू कर और कुल देय राशि दिखाई जानी चाहिए। रिफंड की पात्रता, गणना, तरीका और अनुमानित प्रक्रिया की जानकारी भुगतान/बुकिंग पुष्टि से पहले दी जानी चाहिए। भुगतान मिलान और पात्रता जाँच के बाद रिफंड मूल भुगतान स्रोत या किसी अन्य वैध और पहले से बताई गई विधि से किया जाएगा। इस प्लेटफ़ॉर्म संस्करण में ग्राहक वॉलेट उपलब्ध नहीं है। बैकएंड रिफंड स्वीकृति और उपलब्ध रिज़र्व नियंत्रित करने के लिए आंतरिक रिफंड-रिज़र्व लेखा रिकॉर्ड रख सकता है; केवल ऐसा रिकॉर्ड अपने-आप ग्राहक वॉलेट या कानूनी एस्क्रो/ट्रस्ट खाता नहीं बनता। लाइव भुगतान चालू करने से पहले धन की वास्तविक अभिरक्षा, सेटलमेंट और हस्तांतरण को लागू भुगतान तथा वित्तीय कानूनों के अनुसार अलग से संरचित और सत्यापित करना होगा।',
            },
          },
          {
            sectionId: 'terms_6_availability_emergency_and_disputes',
            title: {
              en: '6. Service Availability, Emergency Limitations & Dispute Resolution',
              hi: '6. सेवा उपलब्धता, आपातकालीन सीमाएं एवं विवाद समाधान',
            },
            body: {
              en: 'Service availability depends on verified partner schedules in your 6-digit PIN code. NityaAyu does not guarantee immediate or emergency medical dispatch. Service quality or billing disputes can be raised within the dispute window for Operations/Finance Admin review.',
              hi: 'सेवा की उपलब्धता आपके 6-अंकीय पिनकोड में सत्यापित पार्टनर्स के स्लॉट पर निर्भर करती है। नित्यायु तत्काल या आपातकालीन चिकित्सा डिस्पैच की गारंटी नहीं देता है। सेवा या बिलिंग संबंधी विवादों को निर्धारित समय में एडमिन समीक्षा हेतु दर्ज किया जा सकता है।',
            },
          },

          {
            sectionId: 'terms_7_lawful_orders_and_cooperation',
            title: {
              en: '7. Legal Compliance, Lawful Government Requests & Record Preservation',
              hi: '7. कानून का पालन, वैध सरकारी अनुरोध और रिकॉर्ड सुरक्षित रखना',
            },
            body: {
              en: 'NityaAyu will comply with applicable Indian laws and binding directions issued by competent courts and legally authorised authorities. Where legally required, we may preserve relevant account, booking, payment, access or security records and disclose the minimum information required by a valid legal process. We will use reasonable verification and documentation procedures and will not treat an informal request as automatic authority for unrestricted access. Notice to a user may be delayed or withheld where prohibited by law, court order, or a legitimate investigation or urgent safety need. Users and partners must not destroy, alter, conceal or fabricate records, obstruct a lawful investigation, impersonate an official, or use the platform to commit or facilitate an offence. Nothing in these Terms prevents a person from reporting suspected crime, contacting emergency services, cooperating truthfully with lawful authorities, or exercising legal rights.',
              hi: 'नित्यायु लागू भारतीय कानूनों तथा सक्षम न्यायालयों और कानूनी रूप से अधिकृत प्राधिकरणों के बाध्यकारी निर्देशों का पालन करेगा। जहाँ कानूनन आवश्यक होगा, वहाँ हम संबंधित खाता, बुकिंग, भुगतान, पहुँच या सुरक्षा रिकॉर्ड सुरक्षित रख सकते हैं और वैध कानूनी प्रक्रिया के तहत आवश्यक न्यूनतम जानकारी साझा कर सकते हैं। हम अनुरोध की उचित जाँच और दस्तावेजीकरण करेंगे; किसी अनौपचारिक अनुरोध को असीमित पहुँच का स्वतः अधिकार नहीं मानेंगे। कानून, न्यायालय आदेश, वैध जाँच या तत्काल सुरक्षा आवश्यकता के कारण उपयोगकर्ता को सूचना देना रोका या टाला जा सकता है। उपयोगकर्ता और पार्टनर रिकॉर्ड नष्ट, बदल, छिपा या गढ़ नहीं सकते; वैध जाँच में बाधा नहीं डाल सकते; अधिकारी का रूप धारण नहीं कर सकते; और प्लेटफ़ॉर्म का उपयोग किसी अपराध को करने या उसमें सहायता के लिए नहीं कर सकते। ये शर्तें किसी व्यक्ति को संदिग्ध अपराध की सूचना देने, आपातकालीन सेवाओं से संपर्क करने, वैध प्राधिकरणों से सत्यपूर्वक सहयोग करने या अपने कानूनी अधिकारों का उपयोग करने से नहीं रोकतीं।',
            },
          },
          {
            sectionId: 'terms_8_clinical_scope_and_provider_independence',
            title: {
              en: '8. Clinical Scope, Professional Responsibility & Emergency Care',
              hi: '8. चिकित्सा सेवा की सीमा, पेशेवर जिम्मेदारी और आपातकालीन देखभाल',
            },
            body: {
              en: 'NityaAyu is a coordination and technology platform, not a hospital, ambulance operator or substitute for an appropriately registered medical practitioner (RMP). Diagnosis, prescription, treatment decisions and clinical judgement remain with the qualified professional legally responsible for the service. Nurses, ANMs, pharmacists, laboratories, hospitals and attendants may perform only activities permitted by their registration, competence, applicable law, clinical orders and approved protocols; an attendant/GDA must never be represented as a registered nurse. AI or automated tools are assistive only and do not independently diagnose or prescribe. For chest pain, breathing difficulty, unconsciousness, severe bleeding, stroke signs, poisoning, suicidal crisis or other suspected emergency, call 112/108 or go to the nearest emergency department; do not wait for an app response or home-care booking.',
              hi: 'नित्यायु स्वास्थ्य समन्वय और तकनीकी प्लेटफ़ॉर्म है; यह अस्पताल, एम्बुलेंस संचालक या विधिवत पंजीकृत चिकित्सा व्यवसायी (RMP) का विकल्प नहीं है। निदान, प्रिस्क्रिप्शन, उपचार निर्णय और क्लिनिकल निर्णय उस योग्य पेशेवर की जिम्मेदारी हैं जो कानूनन सेवा के लिए उत्तरदायी है। नर्स, ANM, फार्मासिस्ट, लैब, अस्पताल और अटेंडेंट केवल वही कार्य कर सकते हैं जिनकी अनुमति उनके पंजीकरण, योग्यता, लागू कानून, चिकित्सकीय आदेश और स्वीकृत प्रोटोकॉल देते हैं; GDA/अटेंडेंट को पंजीकृत नर्स बताना मना है। AI या स्वचालित उपकरण केवल सहायता के लिए हैं; वे स्वतंत्र रूप से निदान या दवा लिखते नहीं हैं। सीने में दर्द, साँस लेने में कठिनाई, बेहोशी, गंभीर रक्तस्राव, स्ट्रोक के लक्षण, विषाक्तता, आत्म-हानि संकट या अन्य संभावित आपातस्थिति में 112/108 पर कॉल करें या निकटतम आपातकालीन विभाग जाएँ; ऐप के उत्तर या होम-केयर बुकिंग की प्रतीक्षा न करें।',
            },
          },
          {
            sectionId: 'terms_9_prohibited_use_and_safety',
            title: {
              en: '9. Prohibited Conduct, Fraud Prevention & Account Action',
              hi: '9. निषिद्ध आचरण, धोखाधड़ी से बचाव और खाता कार्रवाई',
            },
            body: {
              en: 'Users and partners must not submit false identity, qualifications, prescriptions, reports, payment references or service-completion confirmations; access another person’s account or health records; misuse OTPs; harass, threaten, discriminate against or exploit patients or staff; solicit unauthorised cash or off-platform charges; upload malicious code; scrape or attack the service; or use NityaAyu for unlawful activity. Report suspected fraud, unsafe care, credential misuse, privacy incidents or demands for extra payment through the in-app grievance route or the published support contact. NityaAyu may restrict, suspend or terminate access where reasonably necessary to protect people, investigate credible abuse, comply with law or prevent security harm. Where practicable, the affected person will be told the reason and given a review/appeal route, except where notice is legally restricted or would create a safety or investigation risk.',
              hi: 'उपयोगकर्ता और पार्टनर झूठी पहचान, योग्यता, प्रिस्क्रिप्शन, रिपोर्ट, भुगतान संदर्भ या सेवा पूर्णता पुष्टि नहीं दे सकते; किसी अन्य व्यक्ति के खाते या स्वास्थ्य रिकॉर्ड तक पहुँच नहीं सकते; OTP का दुरुपयोग नहीं कर सकते; मरीज या स्टाफ को परेशान, धमका, भेदभाव या शोषित नहीं कर सकते; अनधिकृत नकद या ऐप से बाहर अतिरिक्त शुल्क नहीं माँग सकते; हानिकारक कोड अपलोड, सेवा पर हमला या डेटा की अनधिकृत scraping नहीं कर सकते; और नित्यायु का उपयोग गैरकानूनी कार्य के लिए नहीं कर सकते। धोखाधड़ी, असुरक्षित देखभाल, प्रमाणपत्र दुरुपयोग, गोपनीयता घटना या अतिरिक्त भुगतान की माँग की शिकायत इन-ऐप शिकायत सुविधा या प्रकाशित सहायता संपर्क से करें। लोगों की सुरक्षा, विश्वसनीय दुरुपयोग की जाँच, कानून पालन या सुरक्षा जोखिम रोकने के लिए नित्यायु उचित रूप से पहुँच सीमित, निलंबित या समाप्त कर सकता है। जहाँ व्यावहारिक हो, प्रभावित व्यक्ति को कारण और समीक्षा/अपील का रास्ता बताया जाएगा; सिवाय उन स्थितियों के जहाँ कानून सूचना रोकता हो या सूचना से सुरक्षा/जाँच को खतरा हो।',
            },
          },
          {
            sectionId: 'terms_10_fees_no_extra_charges_and_consumer_rights',
            title: {
              en: '10. Prices, No Unapproved Extra Charges & Consumer Rights',
              hi: '10. शुल्क, बिना अनुमति अतिरिक्त भुगतान पर रोक और उपभोक्ता अधिकार',
            },
            body: {
              en: 'Before confirming a booking, the app must show the applicable service price, platform/fulfilment charges, taxes if applicable, travel allowance and total payable amount. A confirmed booking price is the agreed amount for that booking and must not be increased unilaterally. Users should pay only through the payment method and amount shown in the confirmed booking; partners must not demand undisclosed cash, fuel, visit or convenience charges. Report any such demand. Refund, cancellation, no-show and dispute outcomes remain subject to the separately published policy and applicable consumer law. Nothing in these Terms waives statutory consumer rights or excludes liability that cannot lawfully be excluded.',
              hi: 'बुकिंग की पुष्टि से पहले ऐप में लागू सेवा शुल्क, प्लेटफ़ॉर्म/पूर्ति शुल्क, लागू कर, यात्रा भत्ता और कुल देय राशि दिखाई जानी चाहिए। पुष्टि की गई बुकिंग की कीमत उसी बुकिंग के लिए सहमत राशि है और उसे एकतरफा बढ़ाया नहीं जा सकता। उपयोगकर्ता केवल पुष्टि की गई बुकिंग में दिखाए गए भुगतान माध्यम और राशि से भुगतान करें; पार्टनर बिना बताए नकद, ईंधन, विज़िट या सुविधा शुल्क नहीं माँग सकते। ऐसी माँग की शिकायत करें। रिफंड, रद्दीकरण, अनुपस्थिति और विवाद का निर्णय अलग से प्रकाशित नीति तथा लागू उपभोक्ता कानून के अधीन होगा। ये शर्तें वैधानिक उपभोक्ता अधिकारों को समाप्त नहीं करतीं और ऐसी जिम्मेदारी से छूट नहीं देतीं जिसे कानूनन समाप्त नहीं किया जा सकता।',
            },
          },
          {
            sectionId: 'terms_11_liability_and_dispute_process',
            title: {
              en: '11. Responsibility, Complaints, Disputes & Governing Law',
              hi: '11. जिम्मेदारी, शिकायत, विवाद और लागू कानून',
            },
            body: {
              en: 'Each party remains responsible for its own acts, omissions, representations and legal duties. NityaAyu does not guarantee that every partner will always be available or that technology will be uninterrupted, but this does not remove NityaAyu’s responsibility for its own platform operations, data protection duties or representations under applicable law. No clause excludes or limits liability for fraud, wilful misconduct, gross negligence, death or personal injury caused by negligence, or any other liability that cannot legally be limited. Raise service, billing, safety or privacy complaints through the in-app grievance system and retain the reference number. Disputes will be handled under applicable Indian law and by competent courts/fora; any venue clause is subject to mandatory consumer and other statutory jurisdiction rights.',
              hi: 'प्रत्येक पक्ष अपने कार्य, चूक, कथन और कानूनी दायित्व के लिए स्वयं जिम्मेदार रहेगा। नित्यायु यह गारंटी नहीं देता कि हर पार्टनर हर समय उपलब्ध होगा या तकनीक बिना रुकावट चलेगी; लेकिन इससे लागू कानून के तहत नित्यायु की अपनी प्लेटफ़ॉर्म संचालन, डेटा सुरक्षा या अपने कथनों से जुड़ी जिम्मेदारी समाप्त नहीं होती। कोई भी धारा धोखाधड़ी, जानबूझकर गलत आचरण, गंभीर लापरवाही, लापरवाही से हुई मृत्यु या व्यक्तिगत चोट, अथवा ऐसी किसी जिम्मेदारी को समाप्त या सीमित नहीं करती जिसे कानूनन सीमित नहीं किया जा सकता। सेवा, बिलिंग, सुरक्षा या गोपनीयता की शिकायत इन-ऐप शिकायत प्रणाली से करें और संदर्भ संख्या सुरक्षित रखें। विवाद लागू भारतीय कानून और सक्षम न्यायालय/मंच के अनुसार निपटाए जाएँगे; किसी भी स्थान संबंधी शर्त पर अनिवार्य उपभोक्ता और अन्य वैधानिक क्षेत्राधिकार अधिकार प्रभावी रहेंगे।',
            },
          },

          {
            sectionId: 'terms_12_legal_identity_and_grievance_contacts',
            title: {
              en: '12. Legal Entity, Customer Care & Grievance Contacts (Owner Confirmation Required)',
              hi: '12. विधिक इकाई, ग्राहक सहायता और शिकायत संपर्क (स्वामी की पुष्टि आवश्यक)',
            },
            requiresOwnerConfirmation: true,
            body: {
              en: 'Before public marketplace operation, NityaAyu must prominently publish the actual legal operating entity name and applicable registration details, principal business address, customer-care contact details, website/app details, and the name, designation and contact details of the consumer Grievance Officer. A nodal contact must also be appointed where applicable law requires it. These details must be confirmed by the owner and must not be replaced with invented or temporary contact information. In-app grievance tracking does not replace any statutory consumer, privacy or other complaint channel.',
              hi: 'सार्वजनिक मार्केटप्लेस संचालन से पहले नित्यायु को वास्तविक विधिक संचालन इकाई का नाम और लागू पंजीकरण विवरण, मुख्य व्यावसायिक पता, ग्राहक सहायता संपर्क, वेबसाइट/ऐप विवरण तथा उपभोक्ता शिकायत अधिकारी का नाम, पद और संपर्क विवरण स्पष्ट रूप से प्रकाशित करना होगा। जहाँ लागू कानून आवश्यक करे, वहाँ नोडल संपर्क भी नियुक्त करना होगा। इन विवरणों की स्वामी द्वारा पुष्टि जरूरी है; इनके स्थान पर काल्पनिक या अस्थायी संपर्क नहीं दिए जाएँगे। ऐप में शिकायत ट्रैकिंग की सुविधा वैधानिक उपभोक्ता, गोपनीयता या अन्य शिकायत माध्यमों का विकल्प नहीं है।',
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
    db: Pick<DatabaseClient, 'auditLog'>,
    userId: string
  ): Promise<AccountLifecycleRequestRecord[]> {
    // Query strictly scoped to actorId: userId (never fetches global 100 records across all patients)
    const patientInitiatedLogs = await db.auditLog.findMany({
      where: {
        resourceType: RESOURCE_TYPE_ACCOUNT_REQUEST,
        actorId: userId,
      },
      orderBy: { createdAt: 'desc' },
    });

    const latestByReference = new Map<string, AccountLifecycleRequestRecord>();
    for (const log of patientInitiatedLogs) {
      const parsed = this.parseAccountLifecycleRequestRecord(log.detailsJson);
      if (!parsed || parsed.patientUserId !== userId) continue;
      if (!latestByReference.has(parsed.referenceId)) {
        latestByReference.set(parsed.referenceId, parsed);
      }
    }

    // For each referenceId owned by this patient, check if a newer status update (e.g. admin review)
    // was recorded under resourceId = referenceId.
    const resolvedRecords: AccountLifecycleRequestRecord[] = [];
    for (const [referenceId, initialRecord] of latestByReference.entries()) {
      const logsForReference = await db.auditLog.findMany({
        where: {
          resourceType: RESOURCE_TYPE_ACCOUNT_REQUEST,
          resourceId: referenceId,
        },
        orderBy: { createdAt: 'desc' },
      });

      let resolved = initialRecord;
      for (const refLog of logsForReference) {
        const parsedLatest = this.parseAccountLifecycleRequestRecord(refLog.detailsJson);
        if (parsedLatest && parsedLatest.patientUserId === userId) {
          resolved = parsedLatest;
          break;
        }
      }
      resolvedRecords.push(resolved);
    }

    return resolvedRecords;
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

        await tx.auditLog.create({
          data: {
            id: requestId,
            actorId: userId,
            action: AuditAction.PATIENT_PROFILE_UPDATED,
            resourceType: RESOURCE_TYPE_ACCOUNT_REQUEST,
            resourceId: referenceId,
            ipAddress: clientContext?.ip ?? null,
            userAgent: clientContext?.userAgent ?? null,
            detailsJson: JSON.stringify(record),
          },
        });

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
    db: Pick<DatabaseClient, 'auditLog'>,
    referenceOrRequestId: string
  ): Promise<AccountLifecycleRequestRecord | null> {
    const normalized = referenceOrRequestId.trim();
    if (!normalized) return null;

    // 1. Direct lookup by resourceId (referenceId e.g. ACR-DEL-XXXXXXXX)
    const byResourceIdLogs = await db.auditLog.findMany({
      where: {
        resourceType: RESOURCE_TYPE_ACCOUNT_REQUEST,
        resourceId: normalized,
      },
      orderBy: { createdAt: 'desc' },
    });

    for (const log of byResourceIdLogs) {
      const parsed = this.parseAccountLifecycleRequestRecord(log.detailsJson);
      if (parsed) {
        return parsed;
      }
    }

    // 2. Direct lookup by auditLog.id (which equals requestId on initial creation)
    const byIdLogs = await db.auditLog.findMany({
      where: {
        resourceType: RESOURCE_TYPE_ACCOUNT_REQUEST,
        id: normalized,
      },
      orderBy: { createdAt: 'desc' },
      take: 1,
    });

    if (byIdLogs.length > 0) {
      const matchedReferenceId = byIdLogs[0].resourceId;
      if (matchedReferenceId) {
        const latestByMatchedRef = await db.auditLog.findMany({
          where: {
            resourceType: RESOURCE_TYPE_ACCOUNT_REQUEST,
            resourceId: matchedReferenceId,
          },
          orderBy: { createdAt: 'desc' },
        });
        for (const refLog of latestByMatchedRef) {
          const parsed = this.parseAccountLifecycleRequestRecord(refLog.detailsJson);
          if (parsed) {
            return parsed;
          }
        }
      }
      const parsedById = this.parseAccountLifecycleRequestRecord(byIdLogs[0].detailsJson);
      if (parsedById) {
        return parsedById;
      }
    }

    // 3. Unbounded fallback scan by requestId / referenceId across RESOURCE_TYPE_ACCOUNT_REQUEST logs
    const allAccountRequestLogs = await db.auditLog.findMany({
      where: { resourceType: RESOURCE_TYPE_ACCOUNT_REQUEST },
      orderBy: { createdAt: 'desc' },
    });

    for (const log of allAccountRequestLogs) {
      const parsed = this.parseAccountLifecycleRequestRecord(log.detailsJson);
      if (!parsed) continue;
      if (parsed.referenceId === normalized || parsed.requestId === normalized) {
        const latestLogs = await db.auditLog.findMany({
          where: {
            resourceType: RESOURCE_TYPE_ACCOUNT_REQUEST,
            resourceId: parsed.referenceId,
          },
          orderBy: { createdAt: 'desc' },
        });
        for (const latestLog of latestLogs) {
          const latestParsed = this.parseAccountLifecycleRequestRecord(latestLog.detailsJson);
          if (latestParsed) {
            return latestParsed;
          }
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

      await tx.auditLog.create({
        data: {
          actorId: adminActor.userId,
          action: AuditAction.PATIENT_PROFILE_UPDATED,
          resourceType: RESOURCE_TYPE_ACCOUNT_REQUEST,
          resourceId: updatedRecord.referenceId,
          ipAddress: clientContext?.ip ?? null,
          userAgent: clientContext?.userAgent ?? null,
          detailsJson: JSON.stringify(updatedRecord),
        },
      });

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
    const shortHash = requestId.replace(/-/g, '').slice(0, 8).toUpperCase();
    const referenceId = `DRR-${shortHash}`;
    const nowIso = new Date().toISOString();

    let status: DataRightsRequestRecord['status'] = 'SUBMITTED';
    let resolutionNotes: string | null = null;

    if (input.requestType === 'DATA_CORRECTION' && input.proposedCorrections) {
      await patientService.updateProfile(userId, input.proposedCorrections, clientContext);
      status = 'COMPLETED';
      resolutionNotes = `Applied requested profile corrections to fields: ${Object.keys(input.proposedCorrections).join(', ')}`;
    } else if (input.requestType === 'DATA_PORTABILITY_COPY') {
      status = 'COMPLETED';
      resolutionNotes =
        'Personal data export generated and made available via GET /api/v1/patient/privacy/data-export';
    } else if (input.requestType === 'DATA_ERASURE') {
      const retention = await this.getAccountRetentionSummary(userId);
      const existingPatient = await prisma.patient.findUnique({ where: { userId } });
      if (existingPatient) {
        const eraseUpdates: Record<string, any> = {};
        if (input.targetFields.includes('allergies')) {
          eraseUpdates.allergiesJson = JSON.stringify([]);
        }
        if (input.targetFields.includes('emergencyContacts')) {
          eraseUpdates.emergencyContactsJson = JSON.stringify([]);
        }
        if (input.targetFields.includes('importantMedicalInfo')) {
          eraseUpdates.importantMedicalInfoJson = null;
        }
        if (input.targetFields.includes('address')) {
          eraseUpdates.addressLine1 = null;
          eraseUpdates.addressLine2 = null;
        }
        if (Object.keys(eraseUpdates).length > 0) {
          await prisma.patient.update({
            where: { userId },
            data: eraseUpdates,
          });
        }
      }
      status =
        retention.completedClinicalVisitsRetainedCount > 0 ||
        retention.financialLedgerEntriesRetainedCount > 0
          ? 'PARTIALLY_COMPLETED_WITH_RETENTION'
          : 'COMPLETED';
      resolutionNotes =
        'Requested optional personal profile fields erased. Completed clinical visit logs and financial payment ledgers remain protected under statutory retention rules.';
    }

    const record: DataRightsRequestRecord = {
      requestId,
      referenceId,
      patientUserId: userId,
      requestType: input.requestType,
      status,
      targetFields: input.targetFields,
      details: input.details,
      resolutionNotes,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await prisma.auditLog.create({
      data: {
        id: requestId,
        actorId: userId,
        action: AuditAction.PATIENT_PROFILE_UPDATED,
        resourceType: RESOURCE_TYPE_DATA_RIGHTS_REQUEST,
        resourceId: referenceId,
        ipAddress: clientContext?.ip ?? null,
        userAgent: clientContext?.userAgent ?? null,
        detailsJson: JSON.stringify(record),
      },
    });

    return record;
  }

  async listPatientDataRightsRequests(userId: string): Promise<DataRightsRequestRecord[]> {
    const logs = await prisma.auditLog.findMany({
      where: {
        actorId: userId,
        resourceType: RESOURCE_TYPE_DATA_RIGHTS_REQUEST,
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    const items: DataRightsRequestRecord[] = [];
    for (const log of logs) {
      if (!log.detailsJson) continue;
      try {
        const parsed = JSON.parse(log.detailsJson) as DataRightsRequestRecord;
        if (parsed.patientUserId === userId) {
          items.push(parsed);
        }
      } catch {
        // Ignore
      }
    }
    return items;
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
    const shortHash = grievanceId.replace(/-/g, '').slice(0, 8).toUpperCase();
    const referenceId = `GRV-${shortHash}`;
    const nowIso = new Date().toISOString();

    const record: PrivacyGrievanceRecord = {
      grievanceId,
      referenceId,
      patientUserId: userId,
      category: input.category,
      subject: input.subject,
      description: input.description,
      preferredContactMobile: input.preferredContactMobile ?? null,
      status: 'OPEN',
      resolutionNotes: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await prisma.auditLog.create({
      data: {
        id: grievanceId,
        actorId: userId,
        action: AuditAction.PATIENT_PROFILE_UPDATED,
        resourceType: RESOURCE_TYPE_GRIEVANCE_TICKET,
        resourceId: referenceId,
        ipAddress: clientContext?.ip ?? null,
        userAgent: clientContext?.userAgent ?? null,
        detailsJson: JSON.stringify(record),
      },
    });

    return record;
  }

  async adminReviewPrivacyGrievance(
    adminActor: { userId: string; role: UserRole | string },
    referenceId: string,
    rawInput: unknown,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<PrivacyGrievanceRecord> {
    if (adminActor.role === UserRole.FINANCE_ADMIN) {
      await auditService.record({
        actorId: adminActor.userId,
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
        resourceType: RESOURCE_TYPE_GRIEVANCE_TICKET,
        resourceId: referenceId,
        ipAddress: clientContext?.ip,
        userAgent: clientContext?.userAgent,
        details: { reason: 'FINANCE_ADMIN_BLOCKED_FROM_PRIVACY_GRIEVANCE_REVIEW' },
      });
      throw AppError.forbidden(
        'Clinical Firewall: FINANCE_ADMIN cannot review patient privacy grievances',
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }
    if (adminActor.role !== UserRole.OPERATIONS_ADMIN && adminActor.role !== UserRole.SUPER_ADMIN) {
      throw AppError.forbidden(
        'Only OPERATIONS_ADMIN or SUPER_ADMIN can review privacy grievances',
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }

    const input = parseOrThrowValidation(adminReviewPrivacyGrievanceSchema, rawInput);
    const logs = await prisma.auditLog.findMany({
      where: { resourceType: RESOURCE_TYPE_GRIEVANCE_TICKET, resourceId: referenceId },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    let current: PrivacyGrievanceRecord | undefined;
    for (const log of logs) {
      if (!log.detailsJson) continue;
      try {
        const candidate = JSON.parse(log.detailsJson) as Partial<PrivacyGrievanceRecord>;
        if (
          candidate.referenceId === referenceId &&
          typeof candidate.patientUserId === 'string' &&
          typeof candidate.grievanceId === 'string' &&
          typeof candidate.status === 'string'
        ) {
          current = candidate as PrivacyGrievanceRecord;
          break;
        }
      } catch {
        // Ignore unrelated or malformed audit entries for this reference.
      }
    }
    if (!current) {
      throw AppError.notFound('Privacy grievance was not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }
    if (current.status === 'RESOLVED') {
      throw AppError.conflict('A resolved privacy grievance cannot be changed', ErrorCodes.CONFLICT);
    }
    if (input.status === 'IN_REVIEW' && current.status !== 'OPEN') {
      throw AppError.conflict('Only an open grievance can be moved into review', ErrorCodes.CONFLICT);
    }

    const updated: PrivacyGrievanceRecord = {
      ...current,
      status: input.status,
      resolutionNotes: input.resolutionNotes,
      updatedAt: new Date().toISOString(),
    };
    await auditService.record({
      actorId: adminActor.userId,
      action: AuditAction.PATIENT_PROFILE_UPDATED,
      resourceType: RESOURCE_TYPE_GRIEVANCE_TICKET,
      resourceId: referenceId,
      ipAddress: clientContext?.ip,
      userAgent: clientContext?.userAgent,
      details: updated as unknown as Record<string, unknown>,
    });
    return updated;
  }

  async listPatientGrievances(userId: string): Promise<PrivacyGrievanceRecord[]> {
    // Admin review events are authored by admin users, so filtering by actorId
    // would hide the latest grievance state from its patient. Filter by the
    // embedded patientUserId below after loading grievance events.
    // Read every page: a fixed take limit could hide older patients' grievances
    // once the platform has more than one page of grievance audit events.
    const pageSize = 200;
    let cursorId: string | undefined;
    const latestByReference = new Map<string, PrivacyGrievanceRecord>();

    // The in-memory audit adapter keeps admin-authored events outside Prisma.
    // Include those events as well so tests and offline adapter mode expose the
    // same latest grievance state as the persistent database path.
    const memoryEvents = auditService
      .getRecordedEvents()
      .filter((event) => event.resourceType === RESOURCE_TYPE_GRIEVANCE_TICKET)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    for (const event of memoryEvents) {
      const parsed = event.details as Partial<PrivacyGrievanceRecord> | undefined;
      if (
        parsed?.patientUserId === userId &&
        typeof parsed.referenceId === 'string' &&
        !latestByReference.has(parsed.referenceId)
      ) {
        latestByReference.set(parsed.referenceId, parsed as PrivacyGrievanceRecord);
      }
    }

    while (true) {
      const logs = await prisma.auditLog.findMany({
        where: {
          resourceType: RESOURCE_TYPE_GRIEVANCE_TICKET,
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: pageSize,
        ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
      });

      for (const log of logs) {
        if (!log.detailsJson) continue;
        try {
          const parsed = JSON.parse(log.detailsJson) as PrivacyGrievanceRecord;
          if (
            parsed.patientUserId === userId &&
            parsed.referenceId &&
            !latestByReference.has(parsed.referenceId)
          ) {
            latestByReference.set(parsed.referenceId, parsed);
          }
        } catch {
          // Ignore malformed historical audit entries.
        }
      }

      if (logs.length < pageSize) break;
      cursorId = logs[logs.length - 1].id;
    }

    return Array.from(latestByReference.values());
  }

  /**
   * Lists all patient account lifecycle requests and privacy grievances for Operations/Super Admin.
   * Strictly enforces FINANCE_ADMIN Clinical Firewall (403 FORBIDDEN).
   */
  async listAdminPrivacyOverview(
    adminActor: { userId: string; role: UserRole | string },
    clientContext?: { ip?: string; userAgent?: string }
  ) {
    if (adminActor.role === UserRole.FINANCE_ADMIN) {
      await auditService.record({
        actorId: adminActor.userId,
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
        resourceType: 'AdminPrivacyOverview',
        resourceId: 'CLINICAL_FIREWALL',
        ipAddress: clientContext?.ip,
        userAgent: clientContext?.userAgent,
        details: {
          reason: 'FINANCE_ADMIN_BLOCKED_FROM_PATIENT_PRIVACY_OVERVIEW',
        },
      });
      throw AppError.forbidden(
        'Clinical Firewall: FINANCE_ADMIN cannot access patient privacy, consent, or clinical deletion records',
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }

    if (
      adminActor.role !== UserRole.OPERATIONS_ADMIN &&
      adminActor.role !== UserRole.SUPER_ADMIN
    ) {
      throw AppError.forbidden(
        'Only OPERATIONS_ADMIN or SUPER_ADMIN can access the privacy & account deletion review queue',
        ErrorCodes.INSUFFICIENT_PERMISSIONS
      );
    }

    const [accountLogs, grievanceLogs] = await Promise.all([
      prisma.auditLog.findMany({
        where: { resourceType: RESOURCE_TYPE_ACCOUNT_REQUEST },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      prisma.auditLog.findMany({
        where: { resourceType: RESOURCE_TYPE_GRIEVANCE_TICKET },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    ]);

    const latestAccountRequests = new Map<string, AccountLifecycleRequestRecord>();
    for (const log of accountLogs) {
      if (!log.detailsJson) continue;
      try {
        const parsed = JSON.parse(log.detailsJson) as AccountLifecycleRequestRecord;
        if (!latestAccountRequests.has(parsed.referenceId)) {
          latestAccountRequests.set(parsed.referenceId, parsed);
        }
      } catch {
        // Ignore
      }
    }

    const latestGrievances = new Map<string, PrivacyGrievanceRecord>();
    for (const log of grievanceLogs) {
      if (!log.detailsJson) continue;
      try {
        const parsed = JSON.parse(log.detailsJson) as PrivacyGrievanceRecord;
        if (!latestGrievances.has(parsed.referenceId)) {
          latestGrievances.set(parsed.referenceId, parsed);
        }
      } catch {
        // Ignore
      }
    }

    return {
      accountLifecycleRequests: Array.from(latestAccountRequests.values()),
      grievances: Array.from(latestGrievances.values()),
    };
  }
}

export const privacyService = new PrivacyService();
