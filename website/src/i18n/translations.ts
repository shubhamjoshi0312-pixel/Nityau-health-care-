export type LanguageMode = 'BILINGUAL' | 'HI' | 'EN';

export interface BilingualText {
  hi: string;
  en: string;
}

export type ServiceRouteKey =
  | 'DOCTOR'
  | 'LABORATORY'
  | 'PHLEBOTOMIST'
  | 'PHARMACY'
  | 'HOME_CARE';

export interface DedicatedServiceMeta {
  key: ServiceRouteKey;
  partnerCategory: string;
  title: BilingualText;
  subtitle: BilingualText;
  badge: BilingualText;
  clinicalNotePrompt: BilingualText;
}

export const DEDICATED_SERVICES: Record<ServiceRouteKey, DedicatedServiceMeta> = {
  DOCTOR: {
    key: 'DOCTOR',
    partnerCategory: 'DOCTOR',
    title: {
      hi: 'डॉक्टर परामर्श (Doctor Consultation)',
      en: 'Doctor Consultation',
    },
    subtitle: {
      hi: 'टोडाभीम एवं आसपास के पंजीकृत चिकित्सकों से क्लिनिक, टेली-परामर्श या गृह विज़िट बुकिंग',
      en: 'Book verified registered medical practitioners for clinic visits, teleconsultation, or home visits in Todabhim',
    },
    badge: {
      hi: 'पंजीकृत चिकित्सक (NMC / RMC Verified)',
      en: 'Registered Medical Practitioners',
    },
    clinicalNotePrompt: {
      hi: 'मुख्य लक्षण या समस्या लिखें (जैसे बुखार, रक्तचाप, पेट दर्द)',
      en: 'Describe primary symptoms or chief complaint (e.g., fever, blood pressure check, abdominal pain)',
    },
  },
  LABORATORY: {
    key: 'LABORATORY',
    partnerCategory: 'LABORATORY',
    title: {
      hi: 'पैथोलॉजी एवं लैब जांच (Lab Tests)',
      en: 'Diagnostic Lab Testing',
    },
    subtitle: {
      hi: 'सत्यापित डायग्नोस्टिक लैब में रक्त, मूत्र एवं स्वास्थ्य जांच स्लॉट बुक करें',
      en: 'Reserve diagnostic test slots with verified pathology laboratories in Todabhim',
    },
    badge: {
      hi: 'सत्यापित पैथोलॉजी लैब',
      en: 'Verified Diagnostic Labs',
    },
    clinicalNotePrompt: {
      hi: 'डॉक्टर द्वारा लिखी गई जांच या लक्षण दर्ज करें (जैसे CBC, Blood Sugar, Thyroid)',
      en: 'Enter prescribed lab test names or fasting notes (e.g., CBC, HbA1c, Lipid Profile)',
    },
  },
  PHLEBOTOMIST: {
    key: 'PHLEBOTOMIST',
    partnerCategory: 'PHLEBOTOMIST',
    title: {
      hi: 'घर से सैंपल कलेक्शन (Home Sample Collection)',
      en: 'Home Sample Collection',
    },
    subtitle: {
      hi: 'प्रशिक्षित फ्लेबोटोमिस्ट द्वारा आपके घर से सुरक्षित रक्त एवं यूरिन सैंपल संग्रह',
      en: 'Doorstep blood and diagnostic sample collection by verified phlebotomists at your home address',
    },
    badge: {
      hi: 'घर पर सैंपल सेवा (Doorstep Collection)',
      en: 'Doorstep Phlebotomy Service',
    },
    clinicalNotePrompt: {
      hi: 'सैंपल के लिए आवश्यक जांच और सुबह खाली पेट (Fasting) विवरण लिखें',
      en: 'Specify requested blood/urine tests and any morning fasting requirements',
    },
  },
  PHARMACY: {
    key: 'PHARMACY',
    partnerCategory: 'PHARMACY',
    title: {
      hi: 'दवा एवं फार्मेसी ऑर्डर (Pharmacy & Medicines)',
      en: 'Pharmacy & Medicine Ordering',
    },
    subtitle: {
      hi: 'लाइसेंस प्राप्त स्थानीय मेडिकल स्टोर से दवाइयों की उपलब्धता एवं होम डिलीवरी स्लॉट बुक करें',
      en: 'Order prescribed medicines from licensed local pharmacies with doorstep delivery or pickup slots',
    },
    badge: {
      hi: 'लाइसेंस प्राप्त फार्मेसी (Licensed Pharmacy)',
      en: 'Licensed Local Pharmacies',
    },
    clinicalNotePrompt: {
      hi: 'डॉक्टर के पर्चे (Prescription) की दवाइयों के नाम और मात्रा स्पष्ट रूप से लिखें',
      en: 'List prescribed medicine names, dosage strength, and quantity clearly',
    },
  },
  HOME_CARE: {
    key: 'HOME_CARE',
    partnerCategory: 'STAFF_NURSE',
    title: {
      hi: 'होम-केयर नर्सिंग एवं GDA सेवा (Home Care)',
      en: 'Home-Care Nursing, ICU & GDA Care',
    },
    subtitle: {
      hi: 'घर पर प्रशिक्षित स्टाफ नर्स, ICU नर्स, GDA केयरगिवर और फिजियोथेरेपी शिफ्ट बुकिंग',
      en: 'Book shift-based clinical nursing, ICU care, GDA elderly assistance, and physiotherapy at home',
    },
    badge: {
      hi: 'सुबह / दोपहर / रात्रि शिफ्ट (IST Shifts)',
      en: 'Morning, Afternoon & Night Clinical Shifts',
    },
    clinicalNotePrompt: {
      hi: 'रोगी की स्थिति और आवश्यक नर्सिंग देखभाल (जैसे IV ड्रिप, ड्रेसिंग, बुजुर्ग देखभाल) लिखें',
      en: 'Describe patient condition and nursing care requirements (e.g., wound dressing, vitals monitoring, mobility support)',
    },
  },
};

export function formatBilingual(text: BilingualText, mode: LanguageMode): string {
  if (mode === 'HI') return text.hi;
  if (mode === 'EN') return text.en;
  if (text.hi.includes(text.en)) return text.hi;
  return `${text.hi} • ${text.en}`;
}

/**
 * Converts integer paise from the Express backend into formatted INR (₹).
 * Never uses floating-point price approximations for ledger values.
 */
export function formatPaiseToInr(paise: number | null | undefined): string {
  if (typeof paise !== 'number' || !Number.isFinite(paise)) {
    return '₹0.00';
  }
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(paise));
  const rupees = Math.floor(abs / 100);
  const remPaise = abs % 100;
  const formattedRupees = rupees.toLocaleString('en-IN');
  return remPaise === 0
    ? `${sign}₹${formattedRupees}`
    : `${sign}₹${formattedRupees}.${String(remPaise).padStart(2, '0')}`;
}
