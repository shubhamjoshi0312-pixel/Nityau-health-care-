/** Reference-only pathology catalog. Partner confirmation and admin approval are required before publication. */
export interface LabTestMasterEntry { serviceCode: string; category: string; title: string; titleHindi: string; specimen: string; fastingRequired: boolean; }
export const LAB_TEST_MASTER_CATALOG: readonly LabTestMasterEntry[] = [
  {
    "serviceCode": "LAB_CBC",
    "category": "Haematology",
    "title": "Complete Blood Count (CBC)",
    "titleHindi": "कम्प्लीट ब्लड काउंट (CBC)",
    "specimen": "EDTA blood",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_HB",
    "category": "Haematology",
    "title": "Haemoglobin (Hb)",
    "titleHindi": "हीमोग्लोबिन",
    "specimen": "Blood",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_ESR",
    "category": "Haematology",
    "title": "Erythrocyte Sedimentation Rate (ESR)",
    "titleHindi": "ईएसआर",
    "specimen": "EDTA blood",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_PBS",
    "category": "Haematology",
    "title": "Peripheral Blood Smear",
    "titleHindi": "पेरिफेरल ब्लड स्मियर",
    "specimen": "EDTA blood",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_ABO_RH",
    "category": "Haematology",
    "title": "Blood Group and Rh Typing",
    "titleHindi": "ब्लड ग्रुप और आरएच टाइपिंग",
    "specimen": "Blood",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_PT_INR",
    "category": "Haematology",
    "title": "PT / INR",
    "titleHindi": "पीटी / आईएनआर",
    "specimen": "Citrated plasma",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_APTT",
    "category": "Haematology",
    "title": "APTT",
    "titleHindi": "एपीटीटी",
    "specimen": "Citrated plasma",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_RETIC",
    "category": "Haematology",
    "title": "Reticulocyte Count",
    "titleHindi": "रेटिकुलोसाइट काउंट",
    "specimen": "EDTA blood",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_FBS",
    "category": "Diabetes",
    "title": "Fasting Blood Glucose (FBS)",
    "titleHindi": "फास्टिंग ब्लड शुगर",
    "specimen": "Fluoride plasma",
    "fastingRequired": true
  },
  {
    "serviceCode": "LAB_PPBS",
    "category": "Diabetes",
    "title": "Post Prandial Blood Glucose (PPBS)",
    "titleHindi": "खाने के बाद की ब्लड शुगर",
    "specimen": "Fluoride plasma",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_RBS",
    "category": "Diabetes",
    "title": "Random Blood Glucose (RBS)",
    "titleHindi": "रैंडम ब्लड शुगर",
    "specimen": "Fluoride plasma",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_HBA1C",
    "category": "Diabetes",
    "title": "HbA1c",
    "titleHindi": "एचबीए1सी",
    "specimen": "EDTA blood",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_GTT",
    "category": "Diabetes",
    "title": "Oral Glucose Tolerance Test (OGTT)",
    "titleHindi": "ओरल ग्लूकोज टॉलरेंस टेस्ट",
    "specimen": "Timed blood samples",
    "fastingRequired": true
  },
  {
    "serviceCode": "LAB_LIPID",
    "category": "Biochemistry",
    "title": "Lipid Profile",
    "titleHindi": "लिपिड प्रोफाइल",
    "specimen": "Serum",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_LFT",
    "category": "Biochemistry",
    "title": "Liver Function Test (LFT)",
    "titleHindi": "लिवर फंक्शन टेस्ट",
    "specimen": "Serum",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_KFT",
    "category": "Biochemistry",
    "title": "Kidney Function Test (KFT)",
    "titleHindi": "किडनी फंक्शन टेस्ट",
    "specimen": "Serum",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_ELECTRO",
    "category": "Biochemistry",
    "title": "Serum Electrolytes",
    "titleHindi": "सीरम इलेक्ट्रोलाइट्स",
    "specimen": "Serum or plasma",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_CALCIUM",
    "category": "Biochemistry",
    "title": "Serum Calcium",
    "titleHindi": "सीरम कैल्शियम",
    "specimen": "Serum",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_PHOS",
    "category": "Biochemistry",
    "title": "Serum Phosphorus",
    "titleHindi": "सीरम फॉस्फोरस",
    "specimen": "Serum",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_URIC",
    "category": "Biochemistry",
    "title": "Uric Acid",
    "titleHindi": "यूरिक एसिड",
    "specimen": "Serum",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_AMYLASE",
    "category": "Biochemistry",
    "title": "Amylase",
    "titleHindi": "एमाइलेज",
    "specimen": "Serum",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_LIPASE",
    "category": "Biochemistry",
    "title": "Lipase",
    "titleHindi": "लाइपेज",
    "specimen": "Serum",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_TSH",
    "category": "Thyroid",
    "title": "Thyroid Stimulating Hormone (TSH)",
    "titleHindi": "थायरॉइड टीएसएच",
    "specimen": "Serum",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_T3T4TSH",
    "category": "Thyroid",
    "title": "Thyroid Profile (T3, T4, TSH)",
    "titleHindi": "थायरॉइड प्रोफाइल (टी3, टी4, टीएसएच)",
    "specimen": "Serum",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_FT3",
    "category": "Thyroid",
    "title": "Free T3",
    "titleHindi": "फ्री टी3",
    "specimen": "Serum",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_FT4",
    "category": "Thyroid",
    "title": "Free T4",
    "titleHindi": "फ्री टी4",
    "specimen": "Serum",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_VITD",
    "category": "Vitamins",
    "title": "25-OH Vitamin D",
    "titleHindi": "विटामिन डी",
    "specimen": "Serum",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_B12",
    "category": "Vitamins",
    "title": "Vitamin B12",
    "titleHindi": "विटामिन बी12",
    "specimen": "Serum",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_FERRITIN",
    "category": "Vitamins",
    "title": "Ferritin",
    "titleHindi": "फेरिटिन",
    "specimen": "Serum",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_IRON",
    "category": "Vitamins",
    "title": "Iron Studies",
    "titleHindi": "आयरन स्टडीज",
    "specimen": "Serum",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_URINE_RM",
    "category": "Urine",
    "title": "Urine Routine and Microscopy",
    "titleHindi": "यूरिन रूटीन और माइक्रोस्कोपी",
    "specimen": "Urine",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_URINE_CULT",
    "category": "Urine",
    "title": "Urine Culture and Sensitivity",
    "titleHindi": "यूरिन कल्चर और सेंसिटिविटी",
    "specimen": "Midstream urine",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_MICROALB",
    "category": "Urine",
    "title": "Urine Microalbumin",
    "titleHindi": "यूरिन माइक्रोएल्ब्यूमिन",
    "specimen": "Urine",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_ACR",
    "category": "Urine",
    "title": "Urine Albumin Creatinine Ratio (ACR)",
    "titleHindi": "यूरिन एसीआर",
    "specimen": "Urine",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_STOOL_RM",
    "category": "Stool",
    "title": "Stool Routine Examination",
    "titleHindi": "स्टूल रूटीन जाँच",
    "specimen": "Stool",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_STOOL_OCCULT",
    "category": "Stool",
    "title": "Stool Occult Blood",
    "titleHindi": "स्टूल ऑकल्ट ब्लड",
    "specimen": "Stool",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_STOOL_CULT",
    "category": "Stool",
    "title": "Stool Culture",
    "titleHindi": "स्टूल कल्चर",
    "specimen": "Stool",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_HBSAG",
    "category": "Serology",
    "title": "HBsAg",
    "titleHindi": "एचबीएसएजी",
    "specimen": "Serum",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_ANTI_HCV",
    "category": "Serology",
    "title": "Anti-HCV",
    "titleHindi": "एंटी एचसीवी",
    "specimen": "Serum",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_HIV",
    "category": "Serology",
    "title": "HIV 1 and 2 Screening",
    "titleHindi": "एचआईवी 1 और 2 स्क्रीनिंग",
    "specimen": "Serum or plasma",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_VDRL",
    "category": "Serology",
    "title": "VDRL",
    "titleHindi": "वीडीआरएल",
    "specimen": "Serum",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_DENGUE_NS1",
    "category": "Serology",
    "title": "Dengue NS1 Antigen",
    "titleHindi": "डेंगू एनएस1 एंटीजन",
    "specimen": "Serum",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_DENGUE_IGM",
    "category": "Serology",
    "title": "Dengue IgM / IgG",
    "titleHindi": "डेंगू आईजीएम / आईजीजी",
    "specimen": "Serum",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_MALARIA",
    "category": "Serology",
    "title": "Malaria Antigen / Parasite Test",
    "titleHindi": "मलेरिया जाँच",
    "specimen": "Blood",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_WIDAL",
    "category": "Serology",
    "title": "Widal Test",
    "titleHindi": "विडाल टेस्ट",
    "specimen": "Serum",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_CRPM",
    "category": "Inflammation",
    "title": "C-Reactive Protein (CRP)",
    "titleHindi": "सीआरपी",
    "specimen": "Serum",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_HSCRP",
    "category": "Inflammation",
    "title": "High Sensitivity CRP (hs-CRP)",
    "titleHindi": "एचएस-सीआरपी",
    "specimen": "Serum",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_PROCALC",
    "category": "Inflammation",
    "title": "Procalcitonin",
    "titleHindi": "प्रोकैल्सिटोनिन",
    "specimen": "Serum",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_BHCG",
    "category": "Hormones",
    "title": "Beta-hCG",
    "titleHindi": "बीटा एचसीजी",
    "specimen": "Serum",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_PROLACTIN",
    "category": "Hormones",
    "title": "Prolactin",
    "titleHindi": "प्रोलैक्टिन",
    "specimen": "Serum",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_TESTOST",
    "category": "Hormones",
    "title": "Testosterone",
    "titleHindi": "टेस्टोस्टेरोन",
    "specimen": "Serum",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_FSHLH",
    "category": "Hormones",
    "title": "FSH and LH",
    "titleHindi": "एफएसएच और एलएच",
    "specimen": "Serum",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_PSA",
    "category": "Hormones",
    "title": "Prostate Specific Antigen (PSA)",
    "titleHindi": "पीएसए",
    "specimen": "Serum",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_CORTISOL",
    "category": "Hormones",
    "title": "Cortisol",
    "titleHindi": "कॉर्टिसोल",
    "specimen": "Serum",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_TROPONIN",
    "category": "Cardiac",
    "title": "Troponin I / T",
    "titleHindi": "ट्रोपोनिन आई / टी",
    "specimen": "Serum or plasma",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_CKMB",
    "category": "Cardiac",
    "title": "CK-MB",
    "titleHindi": "सीके-एमबी",
    "specimen": "Serum",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_DDIMER",
    "category": "Coagulation",
    "title": "D-Dimer",
    "titleHindi": "डी-डाइमर",
    "specimen": "Citrated plasma",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_BLOOD_CULT",
    "category": "Microbiology",
    "title": "Blood Culture",
    "titleHindi": "ब्लड कल्चर",
    "specimen": "Blood culture bottles",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_SPUTUM_CULT",
    "category": "Microbiology",
    "title": "Sputum Culture",
    "titleHindi": "स्पुटम कल्चर",
    "specimen": "Sputum",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_AFB",
    "category": "Microbiology",
    "title": "AFB Smear",
    "titleHindi": "एएफबी स्मियर",
    "specimen": "Sputum or specified sample",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_PAP",
    "category": "Cytology",
    "title": "Pap Smear",
    "titleHindi": "पैप स्मियर",
    "specimen": "Cervical sample",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_FNAC",
    "category": "Cytology",
    "title": "FNAC",
    "titleHindi": "एफएनएसी",
    "specimen": "Needle aspirate",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_HISTO",
    "category": "Histopathology",
    "title": "Histopathology / Biopsy Examination",
    "titleHindi": "हिस्टोपैथोलॉजी / बायोप्सी जाँच",
    "specimen": "Tissue sample",
    "fastingRequired": false
  },
  {
    "serviceCode": "LAB_PREG_URINE",
    "category": "Rapid Tests",
    "title": "Urine Pregnancy Test",
    "titleHindi": "यूरिन प्रेग्नेंसी टेस्ट",
    "specimen": "Urine",
    "fastingRequired": false
  }
] as const;
export const LAB_TEST_MASTER_BY_CODE = new Map(LAB_TEST_MASTER_CATALOG.map((test) => [test.serviceCode, test]));
