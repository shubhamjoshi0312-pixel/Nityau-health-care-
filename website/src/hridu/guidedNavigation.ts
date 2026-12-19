/**
 * HridU guided navigation foundation.
 *
 * This module is intentionally deterministic and contains no API client,
 * patient data, model call, or mutation capability. It tells users where to go;
 * existing authenticated screens remain the only place to perform actions.
 */

export type HridURole = 'PATIENT' | 'LAB_PARTNER';
export type HridUTask = 'BOOK_LAB_TEST' | 'MANAGE_LAB_BOOKING';
export type HridULanguage = 'hi' | 'en';

export interface HridUStep {
  id: string;
  titleHi: string;
  titleEn: string;
  explanationHi: string;
  explanationEn: string;
  route: string;
  confirmationRequired: true;
}

export interface HridUProgress {
  role: HridURole;
  task: HridUTask;
  stepIndex: number;
  completedStepIds: string[];
}

const PATIENT_BOOKING_STEPS: HridUStep[] = [
  { id: 'open-lab', titleHi: 'लैब जाँच खोलें', titleEn: 'Open lab tests', explanationHi: 'लैब जाँच वाले पेज पर जाएँ। आगे बढ़ने से पहले सही पेज खुलने की पुष्टि करें।', explanationEn: 'Open the lab tests page and confirm that the correct page is visible.', route: 'LAB_BOOKING', confirmationRequired: true },
  { id: 'choose-test', titleHi: 'जाँच और सत्यापित लैब चुनें', titleEn: 'Choose a test and verified lab', explanationHi: 'उपलब्ध कैटलॉग में जाँच, सत्यापित लैब और Backend से मिले उपलब्ध स्लॉट देखें। HridU स्लॉट नहीं बनाएगा।', explanationEn: 'Choose a test, verified lab, and a slot returned by the backend. HridU never invents availability.', route: 'LAB_BOOKING', confirmationRequired: true },
  { id: 'choose-mode', titleHi: 'जाँच का तरीका चुनें', titleEn: 'Choose collection mode', explanationHi: 'लैब जाकर जाँच या घर से सैंपल कलेक्शन चुनें। घर से कलेक्शन में सही पता आवश्यक है।', explanationEn: 'Choose center visit or home sample collection. Home collection requires the correct address.', route: 'LAB_BOOKING', confirmationRequired: true },
  { id: 'review-consent', titleHi: 'विवरण और सहमति जाँचें', titleEn: 'Review details and consent', explanationHi: 'स्लॉट, पता, शुल्क और सहमति ध्यान से जाँचें। बुकिंग केवल आप स्वयं सबमिट करें।', explanationEn: 'Review the slot, address, charges, and consent. Submit the booking yourself.', route: 'LAB_BOOKING', confirmationRequired: true },
  { id: 'verify-booking', titleHi: 'बुकिंग की स्थिति देखें', titleEn: 'Check booking status', explanationHi: 'बुकिंग बनने के बाद मेरी बुकिंग में Backend की वास्तविक स्थिति देखें। पेमेंट निर्देश उपलब्ध न हों तो पैसे न भेजें।', explanationEn: 'After booking, check the backend status in My Bookings. Do not pay if official payment instructions are unavailable.', route: 'MY_BOOKINGS', confirmationRequired: true },
];

const LAB_PARTNER_STEPS: HridUStep[] = [
  { id: 'open-bookings', titleHi: 'बुकिंग सूची खोलें', titleEn: 'Open bookings', explanationHi: 'लैब पार्टनर पोर्टल में नई बुकिंग देखें। केवल अपने खाते में दिखाई गई बुकिंग पर काम करें।', explanationEn: 'Open new bookings in the lab partner portal and work only on bookings visible to your account.', route: 'LAB_PARTNER', confirmationRequired: true },
  { id: 'review-request', titleHi: 'बुकिंग और स्लॉट जाँचें', titleEn: 'Review booking and slot', explanationHi: 'जाँच, चुना हुआ स्लॉट, कलेक्शन तरीका और उपलब्ध विवरण सत्यापित करें। स्वीकार या अस्वीकार का निर्णय आप स्वयं करें।', explanationEn: 'Verify the test, selected slot, collection mode, and available details. You decide whether to accept or decline.', route: 'LAB_PARTNER', confirmationRequired: true },
  { id: 'sample-lifecycle', titleHi: 'सैंपल की स्थिति अपडेट करें', titleEn: 'Update sample status', explanationHi: 'सैंपल मिलने और लैब में पहुँचने के बाद ही संबंधित स्थिति चुनें। गलत या अनुमानित स्थिति दर्ज न करें।', explanationEn: 'Update sample status only after the real event occurs. Never enter an estimated or fabricated status.', route: 'LAB_PARTNER', confirmationRequired: true },
  { id: 'upload-report', titleHi: 'रिपोर्ट सुरक्षित रूप से अपलोड करें', titleEn: 'Upload report securely', explanationHi: 'सही मरीज और बुकिंग की पुष्टि करके अधिकृत पोर्टल से रिपोर्ट अपलोड करें। HridU रिपोर्ट नहीं पढ़ेगा या अपलोड नहीं करेगा।', explanationEn: 'Verify the correct patient and booking, then upload through the authorized portal. HridU does not read or upload reports.', route: 'LAB_PARTNER', confirmationRequired: true },
  { id: 'patient-confirmation', titleHi: 'मरीज की पुष्टि की प्रतीक्षा करें', titleEn: 'Wait for patient confirmation', explanationHi: 'रिपोर्ट तैयार होने के बाद मरीज की आवश्यक पुष्टि स्वयं मरीज से होनी चाहिए। OTP या पुष्टि कोड HridU को न दें।', explanationEn: 'After the report is ready, required confirmation must come from the patient. Never share an OTP or confirmation code with HridU.', route: 'LAB_PARTNER', confirmationRequired: true },
];

export function getHridUGuide(role: HridURole, task: HridUTask): HridUStep[] {
  if (role === 'PATIENT' && task === 'BOOK_LAB_TEST') return PATIENT_BOOKING_STEPS;
  if (role === 'LAB_PARTNER' && task === 'MANAGE_LAB_BOOKING') return LAB_PARTNER_STEPS;
  return [];
}

export function createHridUProgress(role: HridURole, task: HridUTask): HridUProgress {
  return { role, task, stepIndex: 0, completedStepIds: [] };
}

/** Advance only after an explicit user confirmation for the current step. */
export function confirmHridUStep(progress: HridUProgress, confirmed: boolean): HridUProgress {
  if (!confirmed) return progress;
  const steps = getHridUGuide(progress.role, progress.task);
  const current = steps[progress.stepIndex];
  if (!current) return progress;
  return {
    ...progress,
    stepIndex: Math.min(progress.stepIndex + 1, steps.length),
    completedStepIds: progress.completedStepIds.includes(current.id)
      ? progress.completedStepIds
      : [...progress.completedStepIds, current.id],
  };
}

export function goBackHridUStep(progress: HridUProgress): HridUProgress {
  return { ...progress, stepIndex: Math.max(0, progress.stepIndex - 1) };
}

export function getHridUStepText(step: HridUStep, language: HridULanguage) {
  return language === 'hi'
    ? { title: step.titleHi, explanation: step.explanationHi }
    : { title: step.titleEn, explanation: step.explanationEn };
}

/** Advisory only: do not imply a payment is due or accepted from this helper. */
export function getHridUPaymentGuidance(
  fulfillmentMode: 'CENTER_VISIT' | 'HOME_SAMPLE_COLLECTION',
  paymentStatus: string | null | undefined,
  officialInstructionsConfigured: boolean,
  language: HridULanguage,
): string {
  if (fulfillmentMode === 'CENTER_VISIT') {
    return language === 'hi'
      ? 'लैब विज़िट के भुगतान/ऑफलाइन विकल्प की पुष्टि बुकिंग स्क्रीन और Backend से करें। HridU भुगतान नहीं लेता।'
      : 'Confirm center-visit payment or offline options in the booking screen and backend. HridU never collects payment.';
  }
  if (!officialInstructionsConfigured) {
    return language === 'hi'
      ? 'आधिकारिक UPI/भुगतान निर्देश उपलब्ध नहीं हैं। अभी पैसे न भेजें और UTR जमा न करें।'
      : 'Official payment instructions are unavailable. Do not transfer money or submit a UTR.';
  }
  if (paymentStatus === 'PAYMENT_SUBMITTED_AWAITING_VERIFICATION') {
    return language === 'hi'
      ? 'भुगतान संदर्भ जमा है और प्रशासनिक सत्यापन बाकी है। इसे सफल भुगतान न मानें।'
      : 'Payment reference is submitted and awaiting admin verification. Do not treat it as paid.';
  }
  return language === 'hi'
    ? 'देय राशि और भुगतान स्थिति केवल बुकिंग स्क्रीन/Backend से जाँचें। HridU राशि या भुगतान स्थिति का अनुमान नहीं लगाएगा।'
    : 'Check the amount and payment status in the booking screen/backend. HridU will not infer an amount or payment state.';
}
