import { ServiceDeliveryMode } from '@prisma/client';

export type DiagnosticTestCategory =
  | 'HEMATOLOGY'
  | 'BIOCHEMISTRY'
  | 'CLINICAL_PATHOLOGY'
  | 'MICROBIOLOGY'
  | 'SEROLOGY'
  | 'IMMUNOLOGY'
  | 'HORMONES'
  | 'THYROID'
  | 'DIABETES'
  | 'LIVER_FUNCTION'
  | 'KIDNEY_FUNCTION'
  | 'LIPID_PROFILE'
  | 'CARDIAC_MARKERS'
  | 'VITAMINS'
  | 'URINE_TESTS'
  | 'STOOL_TESTS'
  | 'HISTOPATHOLOGY'
  | 'CYTOLOGY'
  | 'MOLECULAR_DIAGNOSTICS'
  | 'RADIOLOGY_AND_IMAGING';

export type DiagnosticCatalogItemType =
  | 'INDIVIDUAL_TEST'
  | 'CLINICAL_PROFILE'
  | 'DIAGNOSTIC_PACKAGE';

export interface LabMasterTestEntry {
  testCode: string;
  standardName: string;
  englishName: string;
  hindiName: string;
  aliases: string[];
  category: DiagnosticTestCategory;
  itemType: DiagnosticCatalogItemType;
  sampleType: string;
  preparationInstructions: string;
  preparationInstructionsHindi: string;
  unit: string;
  referenceRangeSummary: string;
  clinicalDisclaimer: string;
  defaultTurnaroundHours: number;
  defaultDurationMinutes: number;
  suggestedBasePricePaise: number;
  suggestedHomeCollectionFeePaise: number;
  homeCollectionSupported: boolean;
  defaultDeliveryMode: ServiceDeliveryMode;
}

const STANDARD_CLINICAL_DISCLAIMER =
  'Reference intervals depend on laboratory analyzer methodology, patient age, biological sex, and clinical history. Final clinical interpretation must only be performed by a registered medical practitioner.';

export const LAB_MASTER_CATEGORIES: ReadonlyArray<{
  code: DiagnosticTestCategory;
  nameEn: string;
  nameHi: string;
}> = [
  { code: 'HEMATOLOGY', nameEn: 'Hematology', nameHi: 'रुधिर विज्ञान (हेमेटोलॉजी)' },
  { code: 'BIOCHEMISTRY', nameEn: 'Biochemistry', nameHi: 'जैव रसायन (बायोकेमिस्ट्री)' },
  { code: 'CLINICAL_PATHOLOGY', nameEn: 'Clinical Pathology', nameHi: 'क्लिनिकल पैथोलॉजी' },
  { code: 'MICROBIOLOGY', nameEn: 'Microbiology', nameHi: 'सूक्ष्मजीव विज्ञान (माइक्रोबायोलॉजी)' },
  { code: 'SEROLOGY', nameEn: 'Serology', nameHi: 'सीरोलॉजी जाँच' },
  { code: 'IMMUNOLOGY', nameEn: 'Immunology', nameHi: 'प्रतिरक्षा विज्ञान (इम्यूनोलॉजी)' },
  { code: 'HORMONES', nameEn: 'Hormones', nameHi: 'हार्मोन जाँच' },
  { code: 'THYROID', nameEn: 'Thyroid Profile', nameHi: 'थायरॉइड प्रोफ़ाइल' },
  { code: 'DIABETES', nameEn: 'Diabetes Monitoring', nameHi: 'मधुमेह (डायबिटीज) जाँच' },
  { code: 'LIVER_FUNCTION', nameEn: 'Liver Function (LFT)', nameHi: 'लिवर कार्यक्षमता जाँच (LFT)' },
  { code: 'KIDNEY_FUNCTION', nameEn: 'Kidney Function (KFT/RFT)', nameHi: 'किडनी कार्यक्षमता जाँच (KFT)' },
  { code: 'LIPID_PROFILE', nameEn: 'Lipid Profile', nameHi: 'लिपिड प्रोफ़ाइल (कोलेस्ट्रॉल)' },
  { code: 'CARDIAC_MARKERS', nameEn: 'Cardiac Markers', nameHi: 'हृदय मार्कर जाँच' },
  { code: 'VITAMINS', nameEn: 'Vitamins & Micronutrients', nameHi: 'विटामिन एवं पोषण जाँच' },
  { code: 'URINE_TESTS', nameEn: 'Urine Examination', nameHi: 'मूत्र (यूरिन) परीक्षण' },
  { code: 'STOOL_TESTS', nameEn: 'Stool Examination', nameHi: 'मल (स्टूल) परीक्षण' },
  { code: 'HISTOPATHOLOGY', nameEn: 'Histopathology', nameHi: 'हिस्टोपैथोलॉजी (बायोप्सी)' },
  { code: 'CYTOLOGY', nameEn: 'Cytology', nameHi: 'साइटोलॉजी कोशिका परीक्षण' },
  { code: 'MOLECULAR_DIAGNOSTICS', nameEn: 'Molecular Diagnostics & RT-PCR', nameHi: 'मॉलिक्यूलर एवं आरटी-पीसीआर (RT-PCR)' },
  { code: 'RADIOLOGY_AND_IMAGING', nameEn: 'Radiology & ECG Services', nameHi: 'रेडियोलॉजी, एक्स-रे एवं ईसीजी' },
];

export const LAB_MASTER_TEST_LIBRARY: ReadonlyArray<LabMasterTestEntry> = [
  // 1. HEMATOLOGY
  {
    testCode: 'LAB-HEM-CBC',
    standardName: 'Complete Blood Count (CBC) with 5-Part Differential',
    englishName: 'Complete Blood Count (CBC)',
    hindiName: 'सम्पूर्ण रक्त गणना (सीबीसी जाँच)',
    aliases: ['CBC', 'Hemogram', 'Complete Hemogram', 'Blood Count'],
    category: 'HEMATOLOGY',
    itemType: 'CLINICAL_PROFILE',
    sampleType: 'EDTA Whole Blood (3 mL)',
    preparationInstructions: 'No fasting required. Inform phlebotomist about any active medications.',
    preparationInstructionsHindi: 'खाली पेट रहने की आवश्यकता नहीं है। चल रही दवाओं की जानकारी दें।',
    unit: 'Multi-parameter (g/dL, cells/mcL, %)',
    referenceRangeSummary:
      'Adult Male Hb: 13.0–17.0 g/dL; Adult Female Hb: 12.0–15.0 g/dL; TLC: 4,000–10,000 /mcL; Platelets: 1,50,000–4,10,000 /mcL (age/sex verified)',
    clinicalDisclaimer: STANDARD_CLINICAL_DISCLAIMER,
    defaultTurnaroundHours: 6,
    defaultDurationMinutes: 20,
    suggestedBasePricePaise: 30000,
    suggestedHomeCollectionFeePaise: 5000,
    homeCollectionSupported: true,
    defaultDeliveryMode: ServiceDeliveryMode.SAMPLE_PICKUP,
  },
  {
    testCode: 'LAB-HEM-ESR',
    standardName: 'Erythrocyte Sedimentation Rate (ESR - Westergren)',
    englishName: 'ESR (Westergren Method)',
    hindiName: 'ईएसआर रक्त सूजन जाँच (ESR)',
    aliases: ['ESR', 'Sed Rate'],
    category: 'HEMATOLOGY',
    itemType: 'INDIVIDUAL_TEST',
    sampleType: 'Citrated / EDTA Whole Blood (2 mL)',
    preparationInstructions: 'No special fasting required.',
    preparationInstructionsHindi: 'किसी विशेष उपवास की आवश्यकता नहीं है।',
    unit: 'mm/hr',
    referenceRangeSummary: 'Adult Male: 0–15 mm/hr; Adult Female: 0–20 mm/hr (Westergren 1st hour)',
    clinicalDisclaimer: STANDARD_CLINICAL_DISCLAIMER,
    defaultTurnaroundHours: 4,
    defaultDurationMinutes: 15,
    suggestedBasePricePaise: 15000,
    suggestedHomeCollectionFeePaise: 5000,
    homeCollectionSupported: true,
    defaultDeliveryMode: ServiceDeliveryMode.SAMPLE_PICKUP,
  },
  {
    testCode: 'LAB-HEM-PTINR',
    standardName: 'Prothrombin Time with International Normalized Ratio (PT/INR)',
    englishName: 'Prothrombin Time (PT/INR)',
    hindiName: 'प्रोथ्रोम्बिन टाइम (PT/INR रक्त थक्का जाँच)',
    aliases: ['PT INR', 'Coagulation Profile PT', 'INR Test'],
    category: 'HEMATOLOGY',
    itemType: 'INDIVIDUAL_TEST',
    sampleType: '3.2% Sodium Citrate Plasma (2.7 mL exact fill)',
    preparationInstructions: 'Inform laboratory if taking Warfarin, Acitrom, or other anticoagulants.',
    preparationInstructionsHindi: 'खून पतला करने की दवा (जैसे Warfarin/Acitrom) लेने पर लैब को अवश्य बताएं।',
    unit: 'Seconds / Ratio',
    referenceRangeSummary: 'Non-anticoagulated Adult INR: 0.85–1.15 (Therapeutic target depends on clinical indication)',
    clinicalDisclaimer: STANDARD_CLINICAL_DISCLAIMER,
    defaultTurnaroundHours: 6,
    defaultDurationMinutes: 20,
    suggestedBasePricePaise: 40000,
    suggestedHomeCollectionFeePaise: 5000,
    homeCollectionSupported: true,
    defaultDeliveryMode: ServiceDeliveryMode.SAMPLE_PICKUP,
  },

  // 2. BIOCHEMISTRY
  {
    testCode: 'LAB-BIO-ELECTRO',
    standardName: 'Serum Electrolytes Panel (Sodium, Potassium, Chloride)',
    englishName: 'Serum Electrolytes (Na+, K+, Cl-)',
    hindiName: 'सीरम इलेक्ट्रोलाइट्स (सोडियम, पोटैशियम, क्लोराइड)',
    aliases: ['Electrolytes', 'Na K Cl', 'Sodium Potassium'],
    category: 'BIOCHEMISTRY',
    itemType: 'CLINICAL_PROFILE',
    sampleType: 'Serum (SST Gel Tube, 3 mL)',
    preparationInstructions: 'No mandatory fasting unless combined with fasting metabolic tests.',
    preparationInstructionsHindi: 'अकेले इस जाँच के लिए उपवास आवश्यक नहीं है।',
    unit: 'mmol/L (mEq/L)',
    referenceRangeSummary: 'Adult Serum Sodium: 136–145 mmol/L; Potassium: 3.5–5.1 mmol/L; Chloride: 98–107 mmol/L',
    clinicalDisclaimer: STANDARD_CLINICAL_DISCLAIMER,
    defaultTurnaroundHours: 6,
    defaultDurationMinutes: 20,
    suggestedBasePricePaise: 45000,
    suggestedHomeCollectionFeePaise: 5000,
    homeCollectionSupported: true,
    defaultDeliveryMode: ServiceDeliveryMode.SAMPLE_PICKUP,
  },

  // 3. CLINICAL PATHOLOGY
  {
    testCode: 'LAB-CLP-SEMEN',
    standardName: 'Clinical Pathology Body Fluid Routine & Microscopy',
    englishName: 'Body Fluid Routine & Microscopy Analysis',
    hindiName: 'क्लिनिकल पैथोलॉजी द्रव सूक्ष्म परीक्षण',
    aliases: ['Clinical Pathology Fluid Routine', 'Pleural/Ascitic Fluid Routine'],
    category: 'CLINICAL_PATHOLOGY',
    itemType: 'INDIVIDUAL_TEST',
    sampleType: 'Sterile Container Specimen collected by clinician',
    preparationInstructions: 'Sample must be delivered to laboratory within 1 hour of clinical collection.',
    preparationInstructionsHindi: 'नमूना संग्रह के 1 घंटे के भीतर प्रयोगशाला में पहुँचना आवश्यक है।',
    unit: 'cells/mcL & mg/dL',
    referenceRangeSummary: 'Evaluated against clinical specimen site (pleural, peritoneal, synovial) by pathologist',
    clinicalDisclaimer: STANDARD_CLINICAL_DISCLAIMER,
    defaultTurnaroundHours: 12,
    defaultDurationMinutes: 30,
    suggestedBasePricePaise: 50000,
    suggestedHomeCollectionFeePaise: 0,
    homeCollectionSupported: false,
    defaultDeliveryMode: ServiceDeliveryMode.CLINIC_OR_FACILITY,
  },

  // 4. MICROBIOLOGY
  {
    testCode: 'LAB-MIC-URNCULT',
    standardName: 'Urine Culture and Antimicrobial Sensitivity (Automated/Kirby-Bauer)',
    englishName: 'Urine Culture & Sensitivity (C/S)',
    hindiName: 'यूरिन कल्चर एवं एंटीबायोटिक संवेदनशीलता जाँच',
    aliases: ['Urine C/S', 'Urine Culture', 'Bacterial Culture Urine'],
    category: 'MICROBIOLOGY',
    itemType: 'INDIVIDUAL_TEST',
    sampleType: 'Mid-stream Clean Catch Morning Urine in Sterile Container (15 mL)',
    preparationInstructions: 'Collect prior to starting antibiotics if clinically appropriate; use sterile container.',
    preparationInstructionsHindi: 'एंटीबायोटिक शुरू करने से पहले सुबह का मध्य-धारा (mid-stream) मूत्र जीवाणुरहित डिब्बे में दें।',
    unit: 'CFU/mL',
    referenceRangeSummary: 'No significant bacteriuria (<10,000 CFU/mL in asymptomatic individuals)',
    clinicalDisclaimer: STANDARD_CLINICAL_DISCLAIMER,
    defaultTurnaroundHours: 48,
    defaultDurationMinutes: 20,
    suggestedBasePricePaise: 70000,
    suggestedHomeCollectionFeePaise: 5000,
    homeCollectionSupported: true,
    defaultDeliveryMode: ServiceDeliveryMode.SAMPLE_PICKUP,
  },

  // 5. SEROLOGY
  {
    testCode: 'LAB-SER-DENGUE',
    standardName: 'Dengue Fever Panel (NS1 Antigen + IgM/IgG Rapid/ELISA)',
    englishName: 'Dengue NS1 Antigen & IgG/IgM Panel',
    hindiName: 'डेंगू जाँच पैनल (NS1 एंटीजन एवं IgG/IgM)',
    aliases: ['Dengue Test', 'Dengue NS1', 'Dengue Panel'],
    category: 'SEROLOGY',
    itemType: 'CLINICAL_PROFILE',
    sampleType: 'Serum (SST Tube, 3 mL)',
    preparationInstructions: 'No fasting required. Specify day of fever onset for accurate serology interpretation.',
    preparationInstructionsHindi: 'उपवास आवश्यक नहीं है। बुखार कितने दिनों से है, यह जानकारी अवश्य दें।',
    unit: 'Index / Qualitative (Reactive / Non-Reactive)',
    referenceRangeSummary: 'Non-Reactive (Negative) for NS1 Antigen, Dengue IgM, and Dengue IgG',
    clinicalDisclaimer: STANDARD_CLINICAL_DISCLAIMER,
    defaultTurnaroundHours: 6,
    defaultDurationMinutes: 20,
    suggestedBasePricePaise: 90000,
    suggestedHomeCollectionFeePaise: 5000,
    homeCollectionSupported: true,
    defaultDeliveryMode: ServiceDeliveryMode.SAMPLE_PICKUP,
  },

  // 6. IMMUNOLOGY
  {
    testCode: 'LAB-IMM-CRP',
    standardName: 'C-Reactive Protein Quantitative (CRP - Nephelometry/Turbidimetry)',
    englishName: 'C-Reactive Protein (CRP Quantitative)',
    hindiName: 'सी-रिएक्टिव प्रोटीन (CRP सूजन व संक्रमण जाँच)',
    aliases: ['CRP', 'Quantitative CRP', 'Inflammation Marker'],
    category: 'IMMUNOLOGY',
    itemType: 'INDIVIDUAL_TEST',
    sampleType: 'Serum (3 mL)',
    preparationInstructions: 'No fasting required.',
    preparationInstructionsHindi: 'खाली पेट रहने की आवश्यकता नहीं है।',
    unit: 'mg/L',
    referenceRangeSummary: 'Adult Normal: < 5.0 mg/L (or < 0.5 mg/dL depending on kit calibration)',
    clinicalDisclaimer: STANDARD_CLINICAL_DISCLAIMER,
    defaultTurnaroundHours: 6,
    defaultDurationMinutes: 20,
    suggestedBasePricePaise: 40000,
    suggestedHomeCollectionFeePaise: 5000,
    homeCollectionSupported: true,
    defaultDeliveryMode: ServiceDeliveryMode.SAMPLE_PICKUP,
  },

  // 7. HORMONES
  {
    testCode: 'LAB-HOR-PROLACTIN',
    standardName: 'Serum Prolactin (CLIA / ECLIA Immunoassay)',
    englishName: 'Serum Prolactin Hormone Test',
    hindiName: 'सीरम प्रोलैक्टिन हार्मोन जाँच',
    aliases: ['Prolactin', 'PRL'],
    category: 'HORMONES',
    itemType: 'INDIVIDUAL_TEST',
    sampleType: 'Morning Fasting Serum (3 mL, 2–3 hours after waking)',
    preparationInstructions: 'Collect morning sample 2–3 hours after waking; rest quietly 15 minutes before venipuncture.',
    preparationInstructionsHindi: 'सुबह उठने के 2-3 घंटे बाद शांत अवस्था में रक्त नमूना दें।',
    unit: 'ng/mL',
    referenceRangeSummary: 'Adult Male: 4.0–15.2 ng/mL; Non-pregnant Adult Female: 4.8–23.3 ng/mL',
    clinicalDisclaimer: STANDARD_CLINICAL_DISCLAIMER,
    defaultTurnaroundHours: 12,
    defaultDurationMinutes: 20,
    suggestedBasePricePaise: 55000,
    suggestedHomeCollectionFeePaise: 5000,
    homeCollectionSupported: true,
    defaultDeliveryMode: ServiceDeliveryMode.SAMPLE_PICKUP,
  },

  // 8. THYROID
  {
    testCode: 'LAB-THY-PROFILE',
    standardName: 'Complete Thyroid Profile (Total T3, Total T4, Ultra-Sensitive TSH)',
    englishName: 'Thyroid Profile Total (T3, T4, TSH)',
    hindiName: 'सम्पूर्ण थायरॉइड प्रोफ़ाइल (T3, T4, TSH)',
    aliases: ['TFT', 'Thyroid Test', 'T3 T4 TSH', 'Thyroid Function Test'],
    category: 'THYROID',
    itemType: 'CLINICAL_PROFILE',
    sampleType: 'Morning Serum (SST Tube, 3 mL)',
    preparationInstructions: 'Morning sample preferred prior to taking daily Levothyroxine dose.',
    preparationInstructionsHindi: 'सुबह थायरॉइड की गोली लेने से पहले रक्त नमूना देना सर्वोत्तम है।',
    unit: 'TSH: mIU/L; T3: ng/dL; T4: mcg/dL',
    referenceRangeSummary: 'Adult Euthyroid TSH: 0.40–4.50 mIU/L; Total T3: 80–200 ng/dL; Total T4: 5.1–14.1 mcg/dL (pregnancy trimester ranges differ)',
    clinicalDisclaimer: STANDARD_CLINICAL_DISCLAIMER,
    defaultTurnaroundHours: 8,
    defaultDurationMinutes: 20,
    suggestedBasePricePaise: 55000,
    suggestedHomeCollectionFeePaise: 5000,
    homeCollectionSupported: true,
    defaultDeliveryMode: ServiceDeliveryMode.SAMPLE_PICKUP,
  },

  // 9. DIABETES
  {
    testCode: 'LAB-DIA-HBA1C',
    standardName: 'Glycated Hemoglobin (HbA1c - HPLC NGSP Certified)',
    englishName: 'HbA1c (3-Month Average Blood Sugar)',
    hindiName: 'एचबीए1सी (HbA1c - 3 माह की औसत शुगर जाँच)',
    aliases: ['HbA1c', 'Glycosylated Hemoglobin', 'A1C Test'],
    category: 'DIABETES',
    itemType: 'INDIVIDUAL_TEST',
    sampleType: 'EDTA Whole Blood (2 mL)',
    preparationInstructions: 'No fasting required for HbA1c.',
    preparationInstructionsHindi: 'HbA1c जाँच के लिए खाली पेट रहने की आवश्यकता नहीं है।',
    unit: '% (NGSP)',
    referenceRangeSummary: 'Non-diabetic Adult: < 5.7%; Pre-diabetes: 5.7%–6.4%; Diabetes threshold: >= 6.5% (ADA criteria)',
    clinicalDisclaimer: STANDARD_CLINICAL_DISCLAIMER,
    defaultTurnaroundHours: 6,
    defaultDurationMinutes: 20,
    suggestedBasePricePaise: 45000,
    suggestedHomeCollectionFeePaise: 5000,
    homeCollectionSupported: true,
    defaultDeliveryMode: ServiceDeliveryMode.SAMPLE_PICKUP,
  },
  {
    testCode: 'LAB-DIA-FBS',
    standardName: 'Fasting Plasma Glucose (FBS / FPG)',
    englishName: 'Fasting Blood Sugar (FBS)',
    hindiName: 'फास्टिंग ब्लड शुगर (खाली पेट शुगर जाँच)',
    aliases: ['FBS', 'Fasting Glucose', 'Blood Sugar Fasting'],
    category: 'DIABETES',
    itemType: 'INDIVIDUAL_TEST',
    sampleType: 'Sodium Fluoride / Oxalate Plasma (2 mL)',
    preparationInstructions: '8 to 10 hours overnight fasting required (plain water permitted).',
    preparationInstructionsHindi: '8 से 10 घंटे का रात्रि उपवास आवश्यक है (केवल सादा पानी पी सकते हैं)।',
    unit: 'mg/dL',
    referenceRangeSummary: 'Normal Fasting Adult: 70–99 mg/dL; Impaired Fasting Glucose: 100–125 mg/dL',
    clinicalDisclaimer: STANDARD_CLINICAL_DISCLAIMER,
    defaultTurnaroundHours: 4,
    defaultDurationMinutes: 15,
    suggestedBasePricePaise: 10000,
    suggestedHomeCollectionFeePaise: 5000,
    homeCollectionSupported: true,
    defaultDeliveryMode: ServiceDeliveryMode.SAMPLE_PICKUP,
  },

  // 10. LIVER FUNCTION
  {
    testCode: 'LAB-LFT-PANEL',
    standardName: 'Liver Function Test (LFT Complete Panel - Bilirubin, AST, ALT, ALP, Protein, Albumin)',
    englishName: 'Liver Function Test (LFT Panel)',
    hindiName: 'लिवर फंक्शन टेस्ट (LFT लिवर जाँच पैनल)',
    aliases: ['LFT', 'Liver Panel', 'Hepatic Function Panel'],
    category: 'LIVER_FUNCTION',
    itemType: 'CLINICAL_PROFILE',
    sampleType: 'Serum (SST Tube, 3 mL)',
    preparationInstructions: '8–10 hours fasting recommended for clear non-lipemic serum.',
    preparationInstructionsHindi: 'स्पष्ट परिणाम के लिए 8-10 घंटे खाली पेट रहना अनुशंसित है।',
    unit: 'mg/dL, U/L, g/dL',
    referenceRangeSummary:
      'Total Bilirubin: 0.2–1.2 mg/dL; AST (SGOT): 10–40 U/L; ALT (SGPT): 7–45 U/L; Albumin: 3.5–5.2 g/dL',
    clinicalDisclaimer: STANDARD_CLINICAL_DISCLAIMER,
    defaultTurnaroundHours: 8,
    defaultDurationMinutes: 20,
    suggestedBasePricePaise: 60000,
    suggestedHomeCollectionFeePaise: 5000,
    homeCollectionSupported: true,
    defaultDeliveryMode: ServiceDeliveryMode.SAMPLE_PICKUP,
  },

  // 11. KIDNEY FUNCTION
  {
    testCode: 'LAB-KFT-PANEL',
    standardName: 'Kidney Function Test (KFT / RFT Panel - Urea, Creatinine, Uric Acid, eGFR, Electrolytes)',
    englishName: 'Kidney Function Test (KFT / RFT Panel)',
    hindiName: 'किडनी फंक्शन टेस्ट (KFT गुर्दा जाँच पैनल)',
    aliases: ['KFT', 'RFT', 'Renal Profile', 'Kidney Panel'],
    category: 'KIDNEY_FUNCTION',
    itemType: 'CLINICAL_PROFILE',
    sampleType: 'Serum (SST Tube, 3 mL)',
    preparationInstructions: 'Overnight fasting preferred; maintain normal hydration.',
    preparationInstructionsHindi: 'सुबह का नमूना उपयुक्त है; सामान्य मात्रा में पानी पिएं।',
    unit: 'mg/dL, mL/min/1.73m2, mmol/L',
    referenceRangeSummary:
      'Adult Male Creatinine: 0.7–1.3 mg/dL; Adult Female Creatinine: 0.6–1.1 mg/dL; Blood Urea: 15–40 mg/dL',
    clinicalDisclaimer: STANDARD_CLINICAL_DISCLAIMER,
    defaultTurnaroundHours: 8,
    defaultDurationMinutes: 20,
    suggestedBasePricePaise: 65000,
    suggestedHomeCollectionFeePaise: 5000,
    homeCollectionSupported: true,
    defaultDeliveryMode: ServiceDeliveryMode.SAMPLE_PICKUP,
  },

  // 12. LIPID PROFILE
  {
    testCode: 'LAB-LIP-PROFILE',
    standardName: 'Complete Lipid Profile (Total Cholesterol, Triglycerides, HDL, Direct LDL, VLDL)',
    englishName: 'Complete Lipid Profile (Cholesterol Panel)',
    hindiName: 'लिपिड प्रोफ़ाइल (कोलेस्ट्रॉल एवं ट्राइग्लिसराइड जाँच)',
    aliases: ['Lipid Profile', 'Cholesterol Test', 'Heart Lipid Panel'],
    category: 'LIPID_PROFILE',
    itemType: 'CLINICAL_PROFILE',
    sampleType: 'Fasting Serum (SST Tube, 3 mL)',
    preparationInstructions: 'Mandatory 10 to 12 hours overnight fasting (water only). Avoid alcohol for 24 hours prior.',
    preparationInstructionsHindi: '10 से 12 घंटे का रात्रि उपवास अनिवार्य है (केवल सादा पानी)।',
    unit: 'mg/dL',
    referenceRangeSummary:
      'Desirable Total Cholesterol: < 200 mg/dL; Triglycerides: < 150 mg/dL; Optimal LDL: < 100 mg/dL; HDL: >= 40 mg/dL (Male) / >= 50 mg/dL (Female)',
    clinicalDisclaimer: STANDARD_CLINICAL_DISCLAIMER,
    defaultTurnaroundHours: 8,
    defaultDurationMinutes: 20,
    suggestedBasePricePaise: 60000,
    suggestedHomeCollectionFeePaise: 5000,
    homeCollectionSupported: true,
    defaultDeliveryMode: ServiceDeliveryMode.SAMPLE_PICKUP,
  },

  // 13. CARDIAC MARKERS
  {
    testCode: 'LAB-CRD-TROPI',
    standardName: 'High-Sensitivity Cardiac Troponin-I (hs-TnI Quantitative)',
    englishName: 'Cardiac Troponin-I (hs-TnI)',
    hindiName: 'कार्डियक ट्रोपोनिन-I (हृदय आघात मार्कर जाँच)',
    aliases: ['Troponin I', 'hs-Troponin', 'Cardiac Marker Troponin'],
    category: 'CARDIAC_MARKERS',
    itemType: 'INDIVIDUAL_TEST',
    sampleType: 'Serum or Heparinized Plasma (3 mL)',
    preparationInstructions: 'Emergency Notice: For acute chest pain or suspected heart attack, call 108/112 or proceed to an emergency department immediately.',
    preparationInstructionsHindi: 'आपातकालीन सूचना: सीने में तेज दर्द होने पर तुरंत 108/112 पर कॉल करें या नजदीकी आपातकालीन अस्पताल जाएं।',
    unit: 'ng/L (pg/mL)',
    referenceRangeSummary: '99th percentile upper reference limit is sex- and assay-specific (typically < 16 ng/L Female, < 34 ng/L Male)',
    clinicalDisclaimer: STANDARD_CLINICAL_DISCLAIMER,
    defaultTurnaroundHours: 3,
    defaultDurationMinutes: 20,
    suggestedBasePricePaise: 110000,
    suggestedHomeCollectionFeePaise: 5000,
    homeCollectionSupported: true,
    defaultDeliveryMode: ServiceDeliveryMode.SAMPLE_PICKUP,
  },

  // 14. VITAMINS
  {
    testCode: 'LAB-VIT-D25',
    standardName: '25-Hydroxy Vitamin D Total (25-OH Cholecalciferol - CLIA)',
    englishName: 'Vitamin D (25-OH Total)',
    hindiName: 'विटामिन डी (25-OH कुल स्तर जाँच)',
    aliases: ['Vitamin D', '25 OH Vitamin D', 'Calcidiol'],
    category: 'VITAMINS',
    itemType: 'INDIVIDUAL_TEST',
    sampleType: 'Serum (3 mL)',
    preparationInstructions: 'No mandatory fasting required.',
    preparationInstructionsHindi: 'खाली पेट रहने की अनिवार्यता नहीं है।',
    unit: 'ng/mL',
    referenceRangeSummary: 'Deficiency: < 20 ng/mL; Insufficiency: 20–29 ng/mL; Sufficiency: 30–100 ng/mL',
    clinicalDisclaimer: STANDARD_CLINICAL_DISCLAIMER,
    defaultTurnaroundHours: 12,
    defaultDurationMinutes: 20,
    suggestedBasePricePaise: 95000,
    suggestedHomeCollectionFeePaise: 5000,
    homeCollectionSupported: true,
    defaultDeliveryMode: ServiceDeliveryMode.SAMPLE_PICKUP,
  },
  {
    testCode: 'LAB-VIT-B12',
    standardName: 'Serum Vitamin B12 (Cyanocobalamin - CLIA)',
    englishName: 'Vitamin B12 Test',
    hindiName: 'विटामिन बी-12 (B12 तंत्रिका एवं रक्त पोषण जाँच)',
    aliases: ['Vitamin B12', 'Cobalamin'],
    category: 'VITAMINS',
    itemType: 'INDIVIDUAL_TEST',
    sampleType: 'Fasting Serum (3 mL)',
    preparationInstructions: 'Overnight fasting preferred; avoid B12 supplements 24 hours prior.',
    preparationInstructionsHindi: 'जाँच से 24 घंटे पहले विटामिन B12 सप्लीमेंट न लें।',
    unit: 'pg/mL',
    referenceRangeSummary: 'Adult Reference Interval: 211–911 pg/mL',
    clinicalDisclaimer: STANDARD_CLINICAL_DISCLAIMER,
    defaultTurnaroundHours: 12,
    defaultDurationMinutes: 20,
    suggestedBasePricePaise: 75000,
    suggestedHomeCollectionFeePaise: 5000,
    homeCollectionSupported: true,
    defaultDeliveryMode: ServiceDeliveryMode.SAMPLE_PICKUP,
  },

  // 15. URINE TESTS
  {
    testCode: 'LAB-URN-ROUTINE',
    standardName: 'Complete Urine Examination (Urine Routine & Microscopy)',
    englishName: 'Urine Routine & Microscopy (CUE)',
    hindiName: 'यूरिन रूटीन एवं माइक्रोस्कोपी (मूत्र सामान्य जाँच)',
    aliases: ['Urine R/M', 'Urine Routine', 'CUE', 'Urinalysis'],
    category: 'URINE_TESTS',
    itemType: 'INDIVIDUAL_TEST',
    sampleType: 'First Morning Mid-Stream Urine in Clean Container (15 mL)',
    preparationInstructions: 'Collect mid-stream urine sample in a clean, dry container provided by phlebotomist or lab.',
    preparationInstructionsHindi: 'साफ और सूखे कंटेनर में सुबह का मध्य-धारा (mid-stream) मूत्र नमूना एकत्र करें।',
    unit: 'Qualitative / cells per HPF',
    referenceRangeSummary: 'Protein/Glucose/Ketones: Nil; Pus cells: 0–5 /HPF; RBC: Nil; Epithelial cells: Few',
    clinicalDisclaimer: STANDARD_CLINICAL_DISCLAIMER,
    defaultTurnaroundHours: 4,
    defaultDurationMinutes: 15,
    suggestedBasePricePaise: 15000,
    suggestedHomeCollectionFeePaise: 5000,
    homeCollectionSupported: true,
    defaultDeliveryMode: ServiceDeliveryMode.SAMPLE_PICKUP,
  },

  // 16. STOOL TESTS
  {
    testCode: 'LAB-STL-ROUTINE',
    standardName: 'Stool Routine & Microscopy (Ova, Cysts, Trophozoites & Occult Blood)',
    englishName: 'Stool Routine & Microscopy',
    hindiName: 'स्टूल रूटीन एवं माइक्रोस्कोपी (मल परीक्षण)',
    aliases: ['Stool R/M', 'Stool Examination', 'Fecal Routine'],
    category: 'STOOL_TESTS',
    itemType: 'INDIVIDUAL_TEST',
    sampleType: 'Fresh Stool Specimen in Clean Wide-Mouth Container',
    preparationInstructions: 'Do not contaminate specimen with urine or water.',
    preparationInstructionsHindi: 'नमूने में पानी या मूत्र न मिलने दें; साफ डिब्बे में ताजा नमूना दें।',
    unit: 'Microscopic / HPF',
    referenceRangeSummary: 'No ova, cysts, parasites, or pathogenic cellular exudate detected',
    clinicalDisclaimer: STANDARD_CLINICAL_DISCLAIMER,
    defaultTurnaroundHours: 6,
    defaultDurationMinutes: 15,
    suggestedBasePricePaise: 20000,
    suggestedHomeCollectionFeePaise: 5000,
    homeCollectionSupported: true,
    defaultDeliveryMode: ServiceDeliveryMode.SAMPLE_PICKUP,
  },

  // 17. HISTOPATHOLOGY
  {
    testCode: 'LAB-HIS-BIOPSY',
    standardName: 'Histopathology Small Biopsy Tissue Examination (H&E Stain)',
    englishName: 'Histopathology Small Tissue Biopsy',
    hindiName: 'हिस्टोपैथोलॉजी ऊतक बायोप्सी परीक्षण',
    aliases: ['Biopsy Test', 'Histopathology Small Specimen'],
    category: 'HISTOPATHOLOGY',
    itemType: 'INDIVIDUAL_TEST',
    sampleType: 'Excised Tissue Fixed in 10% Neutral Buffered Formalin',
    preparationInstructions: 'Must be accompanied by operating surgeon clinical summary and site details.',
    preparationInstructionsHindi: 'डॉक्टर के क्लिनिकल नोट्स एवं बायोप्सी स्थान के विवरण के साथ फॉर्मेलिन में सुरक्षित नमूना जमा करें।',
    unit: 'Histopathological Diagnosis Report',
    referenceRangeSummary: 'Interpreted microscopically by MD Pathologist',
    clinicalDisclaimer: STANDARD_CLINICAL_DISCLAIMER,
    defaultTurnaroundHours: 96,
    defaultDurationMinutes: 30,
    suggestedBasePricePaise: 150000,
    suggestedHomeCollectionFeePaise: 0,
    homeCollectionSupported: false,
    defaultDeliveryMode: ServiceDeliveryMode.CLINIC_OR_FACILITY,
  },

  // 18. CYTOLOGY
  {
    testCode: 'LAB-CYT-PAP',
    standardName: 'Cervical Cytology Pap Smear (Liquid-Based / Conventional Bethesda System)',
    englishName: 'Pap Smear Cervical Cytology',
    hindiName: 'पैप स्मीयर सर्वाइकल साइटोलॉजी जाँच',
    aliases: ['Pap Smear', 'Cervical Cancer Screening Cytology'],
    category: 'CYTOLOGY',
    itemType: 'INDIVIDUAL_TEST',
    sampleType: 'Endocervical / Ectocervical Brush Specimen collected by Gynecologist',
    preparationInstructions: 'Schedule 5 days after menstrual period ends; avoid vaginal creams/douching 48 hours prior.',
    preparationInstructionsHindi: 'मासिक धर्म समाप्त होने के 5 दिन बाद जाँच कराएं।',
    unit: 'Bethesda Cytology Classification',
    referenceRangeSummary: 'Negative for Intraepithelial Lesion or Malignancy (NILM)',
    clinicalDisclaimer: STANDARD_CLINICAL_DISCLAIMER,
    defaultTurnaroundHours: 72,
    defaultDurationMinutes: 30,
    suggestedBasePricePaise: 80000,
    suggestedHomeCollectionFeePaise: 0,
    homeCollectionSupported: false,
    defaultDeliveryMode: ServiceDeliveryMode.CLINIC_OR_FACILITY,
  },

  // 19. MOLECULAR DIAGNOSTICS
  {
    testCode: 'LAB-MOL-RTPCR',
    standardName: 'Real-Time Reverse Transcription PCR (RT-PCR Respiratory Viral / MTB Panel)',
    englishName: 'Molecular RT-PCR Diagnostic Test',
    hindiName: 'आरटी-पीसीआर (RT-PCR मॉलिक्यूलर जाँच)',
    aliases: ['RT-PCR', 'Molecular PCR', 'Viral RT-PCR'],
    category: 'MOLECULAR_DIAGNOSTICS',
    itemType: 'INDIVIDUAL_TEST',
    sampleType: 'Nasopharyngeal / Oropharyngeal Swab in Viral Transport Medium (VTM)',
    preparationInstructions: 'Valid government photo ID required at time of sample collection.',
    preparationInstructionsHindi: 'नमूना देते समय वैध पहचान पत्र साथ रखें।',
    unit: 'Qualitative (Detected / Not Detected with Ct value)',
    referenceRangeSummary: 'Target RNA/DNA Not Detected',
    clinicalDisclaimer: STANDARD_CLINICAL_DISCLAIMER,
    defaultTurnaroundHours: 24,
    defaultDurationMinutes: 20,
    suggestedBasePricePaise: 90000,
    suggestedHomeCollectionFeePaise: 10000,
    homeCollectionSupported: true,
    defaultDeliveryMode: ServiceDeliveryMode.SAMPLE_PICKUP,
  },

  // 20. RADIOLOGY AND IMAGING
  {
    testCode: 'LAB-RAD-ECG-HOME',
    standardName: '12-Lead Digital Electrocardiogram (Portable Home / Clinic ECG)',
    englishName: '12-Lead Digital ECG',
    hindiName: '12-लीड डिजिटल ईसीजी (ECG हृदय गति जाँच)',
    aliases: ['ECG', 'EKG', 'Electrocardiogram'],
    category: 'RADIOLOGY_AND_IMAGING',
    itemType: 'INDIVIDUAL_TEST',
    sampleType: 'Non-invasive 12-Lead Surface Electrode Recording',
    preparationInstructions: 'Wear loose-fitting chest clothing; rest 10 minutes before recording. For acute chest pain call 108/112 immediately.',
    preparationInstructionsHindi: 'आरामदायक कपड़े पहनें। सीने में तीव्र दर्द होने पर तुरंत 108/112 आपातकालीन सेवा बुलाएं।',
    unit: 'ms / BPM / Rhythm Trace',
    referenceRangeSummary: 'Normal Sinus Rhythm (Adult resting heart rate 60–100 BPM); cardiologist/physician review required',
    clinicalDisclaimer: STANDARD_CLINICAL_DISCLAIMER,
    defaultTurnaroundHours: 2,
    defaultDurationMinutes: 30,
    suggestedBasePricePaise: 40000,
    suggestedHomeCollectionFeePaise: 15000,
    homeCollectionSupported: true,
    defaultDeliveryMode: ServiceDeliveryMode.SAMPLE_PICKUP,
  },

  // PREVENTIVE PACKAGE
  {
    testCode: 'LAB-PKG-SWASTHYA',
    standardName: 'Ayuvdwar Complete Preventive Health Package (CBC, FBS, HbA1c, LFT, KFT, Lipid, Thyroid, Urine R/M)',
    englishName: 'Ayuvdwar Preventive Full Body Checkup Package',
    hindiName: 'आयुव्द्वार सम्पूर्ण स्वास्थ्य जाँच पैकेज (CBC, शुगर, लिवर, किडनी, कोलेस्ट्रॉल, थायरॉइड)',
    aliases: ['Full Body Checkup', 'Master Health Checkup', 'Swasthya Package'],
    category: 'BIOCHEMISTRY',
    itemType: 'DIAGNOSTIC_PACKAGE',
    sampleType: 'EDTA Whole Blood + Fasting Serum + Morning Mid-Stream Urine',
    preparationInstructions: '10 to 12 hours overnight fasting mandatory (plain water permitted).',
    preparationInstructionsHindi: '10 से 12 घंटे का रात्रि उपवास अनिवार्य है (केवल सादा पानी पी सकते हैं)।',
    unit: 'Multi-system Comprehensive Panel (60+ parameters)',
    referenceRangeSummary: 'Organ-specific age and biological sex reference intervals provided on individual parameter rows',
    clinicalDisclaimer: STANDARD_CLINICAL_DISCLAIMER,
    defaultTurnaroundHours: 12,
    defaultDurationMinutes: 30,
    suggestedBasePricePaise: 199900,
    suggestedHomeCollectionFeePaise: 0,
    homeCollectionSupported: true,
    defaultDeliveryMode: ServiceDeliveryMode.SAMPLE_PICKUP,
  },
];

const MASTER_TEST_BY_CODE = new Map<string, LabMasterTestEntry>(
  LAB_MASTER_TEST_LIBRARY.map((entry) => [entry.testCode.toUpperCase(), entry])
);

export function getLabMasterTestByCode(testCode: string): LabMasterTestEntry | null {
  return MASTER_TEST_BY_CODE.get(testCode.trim().toUpperCase()) ?? null;
}

export function searchLabMasterTestLibrary(filters?: {
  category?: string;
  itemType?: string;
  search?: string;
  homeCollectionOnly?: boolean;
}): {
  categories: typeof LAB_MASTER_CATEGORIES;
  totalCount: number;
  items: LabMasterTestEntry[];
} {
  let items = [...LAB_MASTER_TEST_LIBRARY];

  if (filters?.category && filters.category.trim() !== '') {
    const cat = filters.category.trim().toUpperCase();
    items = items.filter((item) => item.category === cat);
  }

  if (filters?.itemType && filters.itemType.trim() !== '') {
    const type = filters.itemType.trim().toUpperCase();
    items = items.filter((item) => item.itemType === type);
  }

  if (filters?.homeCollectionOnly === true) {
    items = items.filter((item) => item.homeCollectionSupported);
  }

  if (filters?.search && filters.search.trim() !== '') {
    const q = filters.search.trim().toLowerCase();
    items = items.filter(
      (item) =>
        item.testCode.toLowerCase().includes(q) ||
        item.standardName.toLowerCase().includes(q) ||
        item.englishName.toLowerCase().includes(q) ||
        item.hindiName.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.aliases.some((alias) => alias.toLowerCase().includes(q))
    );
  }

  return {
    categories: LAB_MASTER_CATEGORIES,
    totalCount: items.length,
    items,
  };
}
