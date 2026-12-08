import React, { useCallback, useEffect, useState } from 'react';
import { ApiClientError } from '../api/client';
import { patientApi } from '../api/patient.api';
import type {
  ConsentPurpose,
  LegalDocumentDefinition,
  PatientConsentRecord,
  PublicPrivacyDocumentsResponse,
} from '../api/types';
import type { AppPageRoute } from '../components/Navbar';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';

interface PrivacyPageProps {
  onNavigate: (route: AppPageRoute) => void;
}

const CONSENT_PURPOSES: Array<{
  purpose: ConsentPurpose;
  titleHi: string;
  titleEn: string;
  descHi: string;
  descEn: string;
}> = [
  {
    purpose: 'CARE_RECORD_PROCESSING',
    titleHi: 'स्वास्थ्य रिकॉर्ड प्रसंस्करण (CARE_RECORD_PROCESSING)',
    titleEn: 'Clinical Care Record Processing',
    descHi: 'आपके स्वास्थ्य प्रोफ़ाइल, एलर्जी और चिकित्सा इतिहास को सुरक्षित रूप से संग्रहीत करने हेतु।',
    descEn: 'Required to store and process your patient identity, allergies, and clinical records.',
  },
  {
    purpose: 'MARKETPLACE_SERVICE_DELIVERY',
    titleHi: 'मार्केटप्लेस सेवा वितरण (MARKETPLACE_SERVICE_DELIVERY)',
    titleEn: 'Marketplace Service Delivery',
    descHi: 'सत्यापित डॉक्टर, लैब, फ्लेबोटोमिस्ट और फार्मेसी के साथ बुकिंग विवरण साझा करने हेतु।',
    descEn: 'Required to share appointment details with verified doctors, labs, and pharmacies you book.',
  },
  {
    purpose: 'HOME_CARE_CLINICAL_DELIVERY',
    titleHi: 'होम-केयर क्लिनिकल सेवा (HOME_CARE_CLINICAL_DELIVERY)',
    titleEn: 'Home-Care Nursing & GDA Delivery',
    descHi: 'घर पर नियुक्त स्टाफ नर्स, ICU नर्स या GDA केयरगिवर को सेवा पता व देखभाल निर्देश देने हेतु।',
    descEn: 'Required to dispatch clinical nurses and GDA caregivers to your home address.',
  },
  {
    purpose: 'EMERGENCY_CONTACT_DISCLOSURE',
    titleHi: 'आपातकालीन संपर्क प्रकटीकरण (EMERGENCY_CONTACT_DISCLOSURE)',
    titleEn: 'Emergency Contact Disclosure',
    descHi: 'चिकित्सा आपातकाल की स्थिति में आपके नामित परिवार सदस्य से संपर्क करने हेतु।',
    descEn: 'Allows emergency clinical responders to contact your designated emergency family member.',
  },
];

export const PrivacyPage: React.FC<PrivacyPageProps> = ({ onNavigate }) => {
  const { user } = useAuth();
  const { language, t } = useLanguage();

  const [documents, setDocuments] = useState<PublicPrivacyDocumentsResponse | null>(null);
  const [consents, setConsents] = useState<PatientConsentRecord[]>([]);
  const [isLoadingDocs, setIsLoadingDocs] = useState(false);
  const [busyPurpose, setBusyPurpose] = useState<ConsentPurpose | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadPrivacyData = useCallback(async () => {
    setIsLoadingDocs(true);
    setErrorMsg(null);
    try {
      const docs = await patientApi.getPublicPrivacyDocuments();
      setDocuments(docs);
    } catch {
      setDocuments(null);
    } finally {
      setIsLoadingDocs(false);
    }

    if (user && user.role === 'PATIENT') {
      try {
        const list = await patientApi.listConsents();
        setConsents(list);
      } catch (err) {
        if (err instanceof ApiClientError) {
          setErrorMsg(err.message);
        }
      }
    }
  }, [user]);

  useEffect(() => {
    void loadPrivacyData();
  }, [loadPrivacyData]);

  const handleToggleConsent = async (purpose: ConsentPurpose, nextGrant: boolean) => {
    setBusyPurpose(purpose);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await patientApi.updateConsent({
        purpose,
        isGranted: nextGrant,
        consentVersion: '1.0',
      });
      setStatusMsg(
        nextGrant
          ? t(`सहमति (${purpose}) प्रदान कर दी गई है।`, `Consent (${purpose}) granted.`)
          : t(`सहमति (${purpose}) वापस ले ली गई है।`, `Consent (${purpose}) revoked.`)
      );
      await loadPrivacyData();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      }
    } finally {
      setBusyPurpose(null);
    }
  };

  const renderLegalDocument = (
    headingHi: string,
    headingEn: string,
    doc: LegalDocumentDefinition | undefined
  ) => {
    if (!doc) return null;
    return (
      <div className="card" style={{ marginBottom: '1.5rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.85rem' }}>
          <h3 style={{ fontSize: '1.2rem', margin: 0 }}>{t(headingHi, headingEn)}</h3>
          <span className="badge badge-gold">
            v{doc.version} • {doc.lastUpdatedDate}
          </span>
        </div>

        {doc.ownerConfirmationNotice && (
          <div className="alert alert-info" style={{ fontSize: '0.88rem' }}>
            {language === 'HI'
              ? doc.ownerConfirmationNotice.hi
              : language === 'EN'
                ? doc.ownerConfirmationNotice.en
                : `${doc.ownerConfirmationNotice.hi}\n${doc.ownerConfirmationNotice.en}`}
          </div>
        )}

        <div style={{ display: 'grid', gap: '1rem' }}>
          {doc.sections.map((section) => (
            <div
              key={section.sectionId}
              style={{
                padding: '1rem',
                backgroundColor: 'var(--nitya-soft-sage)',
                borderRadius: 'var(--radius-sm)',
              }}
            >
              <h4 style={{ fontSize: '1.05rem', marginBottom: '0.4rem', color: 'var(--nitya-deep-emerald)' }}>
                {language === 'HI'
                  ? section.title.hi
                  : language === 'EN'
                    ? section.title.en
                    : `${section.title.hi} • ${section.title.en}`}
              </h4>
              {language !== 'EN' && (
                <p style={{ fontSize: '0.92rem', marginBottom: language === 'BILINGUAL' ? '0.45rem' : 0 }}>
                  {section.body.hi}
                </p>
              )}
              {language !== 'HI' && (
                <p style={{ fontSize: '0.9rem', color: 'var(--nitya-text-secondary)', margin: 0 }}>
                  {section.body.en}
                </p>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  };

  const termsDoc = documents?.termsAndConditions || documents?.termsOfUse;

  return (
    <div>
      <div className="page-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => onNavigate({ page: 'HOME' })}
          >
            ← {t('मुखपृष्ठ पर वापस', 'Back to Home')}
          </button>
          <div>
            <h1 style={{ fontSize: '1.35rem', margin: 0 }}>
              {t('DPDP 2023 गोपनीयता, डेटा सुरक्षा एवं रोगी सहमति केंद्र', 'DPDP 2023 Privacy, Data Protection & Patient Consent Center')}
            </h1>
            <span style={{ fontSize: '0.88rem', color: 'var(--nitya-text-secondary)' }}>
              {t(
                'भारतीय डिजिटल व्यक्तिगत डेटा संरक्षण अधिनियम (DPDP Act 2023) के अनुरूप पारदर्शी सहमति प्रबंधन',
                'Granular purpose consent management under India’s Digital Personal Data Protection Act (DPDP 2023)'
              )}
            </span>
          </div>
        </div>
        <span className="badge badge-verified">Selected Sensitive Fields Encrypted</span>
      </div>

      {errorMsg && (
        <div className="alert alert-error" role="alert">
          {errorMsg}
        </div>
      )}

      {statusMsg && (
        <div className="alert alert-success" role="status">
          {statusMsg}
        </div>
      )}

      {/* Patient Granular Consent Toggles */}
      <section style={{ marginBottom: '2rem' }}>
        <h2 style={{ fontSize: '1.3rem', marginBottom: '0.85rem' }}>
          {t('1. रोगी डेटा सहमति प्रबंधन (Granular Purpose Consents)', '1. Patient Data Purpose Consents')}
        </h2>

        {!user || user.role !== 'PATIENT' ? (
          <div className="card">
            <p style={{ margin: '0 0 1rem', color: 'var(--nitya-text-secondary)' }}>
              {t(
                'अपनी व्यक्तिगत DPDP सहमतियों को देखने या बदलने के लिए कृपया रोगी खाते से लॉगिन करें।',
                'Please sign in with a PATIENT account to inspect or update your active DPDP 2023 purpose consents.'
              )}
            </p>
            <button
              type="button"
              className="btn btn-primary"
              style={{ alignSelf: 'flex-start' }}
              onClick={() => onNavigate({ page: 'AUTH', initialMode: 'LOGIN' })}
            >
              {t('रोगी लॉगिन करें', 'Sign In as Patient')}
            </button>
          </div>
        ) : (
          <div className="grid-2">
            {CONSENT_PURPOSES.map((item) => {
              const found = consents.find((c) => c.purpose === item.purpose);
              const isGranted = Boolean(found?.isGranted);

              return (
                <article key={item.purpose} className="card">
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.6rem' }}>
                      <span className={`badge ${isGranted ? 'badge-verified' : 'badge-warning'}`}>
                        {isGranted
                          ? t('सक्रिय सहमति (GRANTED)', 'GRANTED')
                          : t('अस्वीकृत / लंबित (NOT GRANTED)', 'NOT GRANTED')}
                      </span>
                    </div>
                    <h3 style={{ fontSize: '1.1rem', marginBottom: '0.35rem' }}>
                      {t(item.titleHi, item.titleEn)}
                    </h3>
                    <p style={{ fontSize: '0.9rem', color: 'var(--nitya-text-secondary)' }}>
                      {t(item.descHi, item.descEn)}
                    </p>
                  </div>

                  <div style={{ display: 'flex', gap: '0.6rem', marginTop: '0.75rem' }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={busyPurpose === item.purpose || isGranted}
                      onClick={() => void handleToggleConsent(item.purpose, true)}
                    >
                      {t('सहमति दें (Grant)', 'Grant Consent')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline"
                      disabled={busyPurpose === item.purpose || !isGranted}
                      onClick={() => void handleToggleConsent(item.purpose, false)}
                    >
                      {t('वापस लें (Revoke)', 'Revoke')}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section aria-labelledby="gps-privacy-heading" style={{ marginBottom: '2rem' }}>
        <h2 id="gps-privacy-heading" style={{ fontSize: '1.3rem', marginBottom: '0.85rem' }}>
          {t('2. वैकल्पिक GPS लोकेशन और बाहरी मैप सेवाएं', '2. Optional GPS Location & External Map Services')}
        </h2>
        <div className="card">
          <p style={{ margin: '0 0 0.65rem', color: 'var(--nitya-text-secondary)' }}>
            {t(
              'GPS लोकेशन केवल तब मांगी जाती है जब आप स्वयं “मेरी वर्तमान GPS लोकेशन” बटन दबाते हैं और ब्राउज़र अनुमति देते हैं। अनुमति न देने पर आप पता मैन्युअल रूप से दर्ज कर सकते हैं।',
              'GPS location is requested only when you choose the “Use My Current GPS Location” button and grant your browser permission. You can enter an address manually instead.'
            )}
          </p>
          <p style={{ margin: 0, color: 'var(--nitya-text-secondary)' }}>
            {t(
              'GPS चुनने पर निर्देशांक OpenStreetMap Nominatim को पता पहचानने के लिए भेजे जा सकते हैं। आपके द्वारा दर्ज पता या चुने गए निर्देशांक Google Maps को मैप खोज / दिशा दिखाने के लिए भेजे जा सकते हैं। ये बाहरी सेवाएं AYUVDWAR द्वारा संचालित नहीं हैं; उनके मैप परिणाम सत्यापित डॉक्टरों या स्वास्थ्य प्रदाताओं की सूची नहीं हैं।',
              'When you use GPS, coordinates may be sent to OpenStreetMap Nominatim for address lookup. An address you enter or coordinates you select may be sent to Google Maps to display map searches or directions. These external services are not operated by AYUVDWAR, and their map results are not a directory of healthcare providers verified by AYUVDWAR.'
            )}
          </p>
          <p style={{ margin: '0.55rem 0 0', fontSize: '0.82rem' }}>
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">
              OpenStreetMap contributors &amp; copyright
            </a>
            {' · '}
            <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer">
              Google Privacy Policy
            </a>
          </p>
        </div>
      </section>

      {/* Public Legal Documents Summary (F-05 Structured Bilingual Cards) */}
      <section>
        <h2 style={{ fontSize: '1.3rem', marginBottom: '0.85rem' }}>
          {t(
            '3. आधिकारिक गोपनीयता नीति एवं सेवा की शर्तें (/api/v1/privacy/documents)',
            '3. Official Privacy Policy & Terms of Use (/api/v1/privacy/documents)'
          )}
        </h2>
        {isLoadingDocs ? (
          <div className="card">
            <p style={{ margin: 0 }}>{t('दस्तावेज़ लोड हो रहे हैं...', 'Loading official legal documents...')}</p>
          </div>
        ) : documents && (documents.privacyPolicy || termsDoc) ? (
          <>
            {renderLegalDocument(
              'आयुव्द्वार गोपनीयता नीति (AYUVDWAR Privacy Policy)',
              'AYUVDWAR Privacy Policy',
              documents.privacyPolicy
            )}
            {renderLegalDocument(
              'सेवा की शर्तें (Terms & Conditions)',
              'Terms & Conditions',
              termsDoc
            )}
          </>
        ) : (
          <div className="card">
            <p style={{ color: 'var(--nitya-text-secondary)', margin: 0 }}>
              {t(
                'आयुव्द्वार हेल्थकेयर (टोडाभीम, राजस्थान) सर्वर पर चुनिंदा संवेदनशील जानकारी—जैसे बुकिंग पते, क्लिनिकल नोट्स, पार्टनर लाइसेंस/बैंक विवरण और सेवा-पूर्णता OTP—को AES-256-GCM से एन्क्रिप्ट करता है। अन्य डेटा पर अलग सुरक्षा नियंत्रण लागू हैं। सेवा पार्टनर के साथ आवश्यक बुकिंग डेटा तभी साझा किया जाता है जब आप संबंधित सेवा की स्पष्ट सहमति देते हैं।',
                'AYUVDWAR Healthcare (Todabhim, Rajasthan) encrypts selected sensitive backend fields—such as booking addresses, clinical notes, partner license and payout details, and service-completion OTPs—at rest using AES-256-GCM. Other data is protected by separate access and transport controls. Necessary booking data is shared with a selected service partner only after you grant the relevant service-specific consent.'
              )}
            </p>
          </div>
        )}
      </section>
    </div>
  );
};
