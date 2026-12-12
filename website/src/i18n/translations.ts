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
  | 'HOME_CARE'
  | 'PHYSIOTHERAPIST'
  | 'HOSPITAL'
  | 'DELIVERY';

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
      hi: 'डॉक्टर परामर्श (क्लिनिक, घर व वीडियो कॉल)',
      en: 'Doctor Consultation (Clinic, Home & Video)',
    },
    subtitle: {
      hi: 'सत्यापित डॉक्टरों से क्लिनिक विज़िट, होम विज़िट या सुरक्षित वीडियो कॉल परामर्श बुक करें',
      en: 'Book verified registered doctors for clinic visits, home visits, or secure video teleconsultation',
    },
    badge: {
      hi: 'लाइसेंस सत्यापन • वीडियो व क्लिनिक परामर्श',
      en: 'Verified Doctors • Clinic, Home & Video',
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
      hi: 'पैथोलॉजी एवं लैब जाँच',
      en: 'Diagnostic Lab Testing',
    },
    subtitle: {
      hi: 'सत्यापित डायग्नोस्टिक लैब में रक्त, मूत्र एवं स्वास्थ्य जांच स्लॉट बुक करें',
      en: 'Reserve diagnostic test slots with verified pathology laboratories',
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
      hi: 'घर से नमूना संग्रह',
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
      hi: 'दवा एवं फार्मेसी ऑर्डर',
      en: 'Pharmacy & Medicine Delivery',
    },
    subtitle: {
      hi: 'लाइसेंस प्राप्त फार्मेसी से स्टोर पिकअप या घर पर दवा डिलीवरी के लिए ऑर्डर बुक करें',
      en: 'Book prescription pickup or home medicine delivery with verified licensed pharmacies',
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
      hi: 'होम-केयर नर्सिंग एवं GDA सेवा',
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
  PHYSIOTHERAPIST: {
    key: 'PHYSIOTHERAPIST',
    partnerCategory: 'PHYSIOTHERAPIST',
    title: {
      hi: 'फिजियोथेरेपी सेवा (घर, क्लिनिक व वीडियो)',
      en: 'Physiotherapy (Home, Clinic & Video)',
    },
    subtitle: {
      hi: 'सत्यापित फिजियोथेरेपिस्ट से जोड़ों के दर्द, सर्जरी के बाद रिकवरी और रिहैबिलिटेशन सत्र बुक करें',
      en: 'Book certified physiotherapists for post-surgery rehab, mobility recovery, and home or video sessions',
    },
    badge: {
      hi: 'सत्यापित फिजियोथेरेपिस्ट',
      en: 'Certified Physiotherapists',
    },
    clinicalNotePrompt: {
      hi: 'दर्द का स्थान, चोट या सर्जरी का विवरण लिखें',
      en: 'Describe pain area, mobility concern, or post-surgery recovery details',
    },
  },
  HOSPITAL: {
    key: 'HOSPITAL',
    partnerCategory: 'HOSPITAL_PARTNER',
    title: {
      hi: 'अस्पताल एवं नर्सिंग होम सेवाएँ',
      en: 'Hospitals & Nursing Homes',
    },
    subtitle: {
      hi: 'सत्यापित अस्पतालों और नर्सिंग होम में OPD, जांच या विशेषज्ञ परामर्श स्लॉट बुक करें',
      en: 'Book OPD, diagnostic, or specialist appointments at verified partner hospitals and nursing homes',
    },
    badge: {
      hi: 'सत्यापित अस्पताल नेटवर्क',
      en: 'Verified Hospital Partners',
    },
    clinicalNotePrompt: {
      hi: 'विभाग, डॉक्टर या आवश्यक अस्पताल सेवा का विवरण लिखें',
      en: 'Specify department, specialist, or hospital appointment details',
    },
  },
  DELIVERY: {
    key: 'DELIVERY',
    partnerCategory: 'DELIVERY_PARTNER',
    title: {
      hi: 'मेडिकल एवं दवा डिलीवरी सेवा',
      en: 'Medical & Medicine Delivery',
    },
    subtitle: {
      hi: 'सत्यापित मेडिकल डिलीवरी पार्टनर से सुरक्षित और OTP-सत्यापित होम डिलीवरी बुक करें',
      en: 'Book OTP-verified doorstep medical and medicine delivery with verified delivery partners',
    },
    badge: {
      hi: 'OTP सत्यापित मेडिकल डिलीवरी',
      en: 'OTP-Verified Medical Delivery',
    },
    clinicalNotePrompt: {
      hi: 'डिलीवरी निर्देश, फार्मेसी नाम या आवश्यक दवा विवरण लिखें',
      en: 'Add delivery instructions, pickup pharmacy details, or package notes',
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
