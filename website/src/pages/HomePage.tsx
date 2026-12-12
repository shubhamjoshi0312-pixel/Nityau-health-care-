import React, { useState } from 'react';
import {
  GoogleMapEmbedCard,
  GpsLocationDetectorButton,
} from '../components/GoogleMapLocationWidget';
import type { AppPageRoute } from '../components/Navbar';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { DEDICATED_SERVICES, type ServiceRouteKey } from '../i18n/translations';

interface HomePageProps {
  onNavigate: (route: AppPageRoute) => void;
}

export const HomePage: React.FC<HomePageProps> = ({ onNavigate }) => {
  const { user } = useAuth();
  const { t, tb } = useLanguage();
  const [hubMapQuery, setHubMapQuery] = useState('India');

  const serviceKeys: ServiceRouteKey[] = [
    'DOCTOR',
    'LABORATORY',
    'PHLEBOTOMIST',
    'PHARMACY',
    'HOME_CARE',
  ];

  const handleOpenService = (key: ServiceRouteKey) => {
    if (key === 'HOME_CARE') {
      onNavigate({ page: 'HOME_CARE' });
    } else {
      onNavigate({ page: 'SERVICE_BOOKING', serviceKey: key });
    }
  };

  return (
    <div>
      <section className="hero-banner" aria-labelledby="hero-heading">
        <div className="hero-badge">
          <span>★</span>
          <span>
            {t(
              'भारतभर में सेवाएँ • आपके PIN code में सत्यापित पार्टनर की उपलब्धता के अनुसार',
              'Services across India • Subject to verified partner availability at your PIN code'
            )}
          </span>
        </div>

        <h1 id="hero-heading" className="hero-title">
          {t(
            'आयुव्द्वार (AYUVDWAR) — स्वास्थ्य सेवा, आपके द्वार',
            'AYUVDWAR (आयुव्द्वार) — स्वास्थ्य सेवा, आपके द्वार | Healthcare at Your Doorstep'
          )}
        </h1>

        <p className="hero-subtitle">
          {t(
            'डॉक्टर परामर्श, लैब जांच, घर से सैंपल संग्रह और होम-केयर सेवाओं के विकल्प देखें। फार्मेसी पार्टनर की जानकारी उपलब्ध है; ऑनलाइन दवा ऑर्डर और डिलीवरी अभी सक्रिय नहीं है। वास्तविक बुकिंग सत्यापित पार्टनर की उपलब्धता और पुष्टि के बाद ही सुनिश्चित होगी.',
            'Explore doctor consultations, lab tests, home sample collection, and home-care options. Pharmacy information is available, but online medicine ordering and delivery are not enabled yet. A booking is confirmed only after an approved partner accepts it and availability is verified.'
          )}
        </p>

        <div className="hero-actions">
          <button
            type="button"
            className="btn btn-gold"
            onClick={() => onNavigate({ page: 'SERVICE_BOOKING', serviceKey: 'DOCTOR' })}
          >
            {t('डॉक्टर सेवा विकल्प देखें', 'View Doctor Service Options')}
          </button>

          <button
            type="button"
            className="btn btn-outline"
            style={{ backgroundColor: 'rgba(255,255,255,0.12)', color: '#ffffff', borderColor: '#ffffff' }}
            onClick={() => onNavigate({ page: 'HOME_CARE' })}
          >
            {t('होम-केयर सेवा विकल्प देखें', 'View Home-Care Service Options')}
          </button>

          {!user && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => onNavigate({ page: 'AUTH', initialMode: 'REGISTER' })}
            >
              {t('नया रोगी खाता बनाएं', 'Create Patient Account')}
            </button>
          )}
        </div>
      </section>

      <section aria-labelledby="services-heading" style={{ marginBottom: '2.5rem' }}>
        <div style={{ marginBottom: '1.25rem' }}>
          <h2 id="services-heading" style={{ fontSize: '1.5rem', marginBottom: '0.35rem' }}>
            {t(
              'समर्पित स्वास्थ्य सेवाएं चुनें (Dedicated Full-Page Booking Services)',
              'Select a Dedicated Healthcare Service'
            )}
          </h2>
          <p style={{ color: 'var(--nitya-text-secondary)', margin: 0 }}>
            {t(
              'हर सेवा का अलग पृष्ठ उपलब्ध है। पार्टनर की सूची और स्लॉट तभी दिखेंगे जब प्रशासनिक सत्यापन पूरा हो और वास्तविक उपलब्धता दर्ज हो; अनुरोध की पुष्टि पार्टनर की स्वीकृति के बाद होगी।',
              'Each service has a dedicated page. Providers and slots appear only after administrative verification and real availability is recorded; requests are confirmed only after partner acceptance.'
            )}
          </p>
        </div>

        <div className="grid-3">
          {serviceKeys.map((key) => {
            const meta = DEDICATED_SERVICES[key];
            return (
              <article key={key} className="card card-interactive">
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                    <span className="badge badge-gold">{t('पार्टनर सत्यापन आवश्यक', 'Partner verification required')}</span>
                  </div>
                  <h3 style={{ fontSize: '1.2rem', marginBottom: '0.5rem' }}>
                    {tb(meta.title)}
                  </h3>
                  <p style={{ color: 'var(--nitya-text-secondary)', fontSize: '0.95rem' }}>
                    {tb(meta.subtitle)}
                  </p>
                </div>

                <div style={{ marginTop: '1rem', paddingTop: '0.9rem', borderTop: '1px solid var(--nitya-border)' }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ width: '100%' }}
                    onClick={() => handleOpenService(key)}
                  >
                    {t('सेवा विकल्प खोलें →', 'View Service Options →')}
                  </button>
                </div>
              </article>
            );
          })}

          <article className="card card-interactive" style={{ backgroundColor: 'var(--nitya-gold-soft)', borderColor: 'var(--nitya-gold)' }}>
            <div>
              <div style={{ marginBottom: '0.75rem' }}>
                <span className="badge badge-gold">
                  {t('राष्ट्रीय हेल्थकेयर पार्टनर नेटवर्क', 'Healthcare Partner Network')}
                </span>
              </div>
              <h3 style={{ fontSize: '1.2rem', marginBottom: '0.5rem' }}>
                {t('चिकित्सक, लैब एवं फार्मेसी पार्टनर जुड़ें', 'Partner Onboarding & KYC Portal')}
              </h3>
              <p style={{ color: 'var(--nitya-text-secondary)', fontSize: '0.95rem' }}>
                {t(
                  'भारत के सभी राज्यों और केंद्रशासित प्रदेशों के पात्र डॉक्टर, लैब, फ्लेबोटोमिस्ट, नर्स, फार्मेसी, अस्पताल और डिलीवरी पार्टनर सत्यापन के बाद अपने क्षेत्र की सेवाएँ और उपलब्धता दर्ज कर सकते हैं।',
                  'Eligible doctors, labs, phlebotomists, nurses, pharmacies, hospitals, and delivery partners across Indian states and union territories can submit their service areas and availability after verification.'
                )}
              </p>
            </div>

            <div style={{ marginTop: '1rem', paddingTop: '0.9rem', borderTop: '1px solid rgba(215, 182, 109, 0.45)' }}>
              <button
                type="button"
                className="btn btn-gold"
                style={{ width: '100%' }}
                onClick={() => onNavigate({ page: 'PARTNER_ONBOARDING' })}
              >
                {t('पार्टनर ऑनबोर्डिंग खोलें →', 'Open Partner Portal →')}
              </button>
            </div>
          </article>
        </div>
      </section>

      <section aria-labelledby="trust-heading" className="card" style={{ backgroundColor: 'var(--nitya-soft-sage)' }}>
        <h2 id="trust-heading" style={{ fontSize: '1.3rem', marginBottom: '0.85rem' }}>
          {t(
            'आयुव्द्वार पारदर्शिता, सुरक्षा और क्लिनिकल प्रोटोकॉल (Clinical & Financial Integrity)',
            'AYUVDWAR Clinical, Financial & Data Privacy Standards'
          )}
        </h2>
        <div className="grid-3">
          <div>
            <h3 style={{ fontSize: '1rem', color: 'var(--nitya-deep-emerald)' }}>
              {t('1. केवल सत्यापित प्रदाता (Verified Providers Only)', '1. Strict License Verification')}
            </h3>
            <p style={{ fontSize: '0.9rem', color: 'var(--nitya-text-secondary)', margin: 0 }}>
              {t(
                'पार्टनर की पहचान और लागू लाइसेंस / पंजीकरण की जाँच पूरी होने के बाद ही उसे मरीजों की सूची में शामिल करने का नियम है।',
                'A partner is eligible for patient listings only after identity and applicable license or registration checks are completed.'
              )}
            </p>
          </div>

          <div>
            <h3 style={{ fontSize: '1rem', color: 'var(--nitya-deep-emerald)' }}>
              {t('2. पारदर्शी शुल्क एवं UTR भुगतान सत्यापन', '2. Exact Paise-to-INR Pricing & UTR Audit')}
            </h3>
            <p style={{ fontSize: '0.9rem', color: 'var(--nitya-text-secondary)', margin: 0 }}>
              {t(
                'सभी शुल्क पूर्णांक पैसे (Integer Paise) से सीधे ₹ में प्रदर्शित होते हैं। UPI/बैंक UTR संदर्भ जमा करने पर वित्त प्रशासन द्वारा सत्यापन किया जाता है।',
                'All fees are computed in exact integer paise and displayed in INR (₹). Manual UPI/Bank UTR submissions are explicitly tracked until verified by Finance Admin.'
              )}
            </p>
          </div>

          <div>
            <h3 style={{ fontSize: '1rem', color: 'var(--nitya-deep-emerald)' }}>
              {t('3. 6-अंकीय पूर्णता OTP एवं DPDP गोपनीयता', '3. 6-Digit Completion OTP & DPDP Privacy')}
            </h3>
            <p style={{ fontSize: '0.9rem', color: 'var(--nitya-text-secondary)', margin: 0 }}>
              {t(
                'सेवा पूर्ण होने की पुष्टि रोगी के 6-अंकीय OTP से होती है। सर्वर पर चुनिंदा संवेदनशील बुकिंग और पार्टनर विवरण AES-256-GCM से एन्क्रिप्ट किए जाते हैं; सेवा के लिए डेटा साझाकरण अलग स्पष्ट सहमति पर आधारित है।',
                'Service completion uses a patient-held 6-digit OTP. Selected sensitive booking and partner fields are encrypted at rest using AES-256-GCM; service-related data sharing requires explicit purpose-specific consent.'
              )}
            </p>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="android-apk-heading"
        className="card"
        style={{
          marginTop: '1.5rem',
          border: '1.5px solid var(--nitya-deep-emerald)',
          backgroundColor: '#ffffff',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
          <div style={{ maxWidth: 740 }}>
            <span className="badge badge-gold" style={{ marginBottom: '0.5rem' }}>
              {t('एकीकृत वेब + एंड्रॉइड प्लेटफ़ॉर्म (Unified Web + Android Platform)', 'Unified Web + Android Platform')}
            </span>
            <h2 id="android-apk-heading" style={{ fontSize: '1.25rem', marginBottom: '0.4rem' }}>
              {t(
                'आधिकारिक आयुव्द्वार एंड्रॉइड ऐप (Android APK) और साझा खाता',
                'Official AYUVDWAR Android Application & Shared PostgreSQL Account'
              )}
            </h2>
            <p style={{ fontSize: '0.92rem', color: 'var(--nitya-text-secondary)', margin: 0 }}>
              {t(
                'वेबसाइट (NityaAyu.co.in) और AYUVDWAR Android ऐप एक ही क्लिनिकल बैकएंड सर्वर और डेटाबेस से जुड़कर काम करते हैं। Android ऐप की लॉगिन स्क्रीन पर "Server Connection" में अपना बैकएंड URL सेट करके आप एक ही रोगी, स्टाफ़ या पार्टनर खाते से वेबसाइट और ऐप दोनों पर बुकिंग, मेडिकल रिकॉर्ड और लैब रिपोर्ट एक्सेस कर सकते हैं।',
                'The Website (NityaAyu.co.in) and AYUVDWAR Android App operate on the same clinical backend server and database. By configuring your backend server URL under "Server Connection" on the Android app sign-in screen, you can use the same Patient, Staff, or Partner account across both the Website and Android App for bookings, medical records, and lab reports.'
              )}
            </p>
            {import.meta.env.VITE_ANDROID_APK_SHA256 && (
              <p style={{ fontSize: '0.8rem', color: 'var(--nitya-text-muted)', marginTop: '0.45rem', marginBottom: 0 }}>
                <strong>Official APK SHA-256:</strong>{' '}
                <code>{import.meta.env.VITE_ANDROID_APK_SHA256}</code>
              </p>
            )}
          </div>

          <div>
            {import.meta.env.VITE_ANDROID_APK_DOWNLOAD_URL ? (
              <a
                href={import.meta.env.VITE_ANDROID_APK_DOWNLOAD_URL}
                className="btn btn-primary"
                download
              >
                {t(
                  `आधिकारिक Android APK डाउनलोड करें (${import.meta.env.VITE_ANDROID_APK_VERSION || 'v1.0'})`,
                  `Download Official Signed Android APK (${import.meta.env.VITE_ANDROID_APK_VERSION || 'v1.0'})`
                )}
              </a>
            ) : (
              <span className="badge badge-warning" style={{ padding: '0.6rem 1rem', fontSize: '0.85rem' }}>
                {t(
                  'हस्ताक्षरित रिलीज़ APK लिंक प्रकाशन के बाद यहाँ सक्रिय होगा',
                  'Signed Release APK Download Link Activates Upon Production Release'
                )}
              </span>
            )}
          </div>
        </div>
      </section>

      <section
        aria-labelledby="google-maps-hub-heading"
        className="card"
        style={{
          marginTop: '1.5rem',
          backgroundColor: '#ffffff',
          border: '1px solid var(--nitya-border)',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            flexWrap: 'wrap',
            gap: '1rem',
            marginBottom: '0.75rem',
          }}
        >
          <div>
            <span className="badge badge-verified" style={{ marginBottom: '0.45rem' }}>
              📍 {t('Google Maps क्षेत्रीय लोकेशन खोज', 'Google Maps Regional Location Search')}
            </span>
            <h2 id="google-maps-hub-heading" style={{ fontSize: '1.25rem', marginBottom: '0.3rem' }}>
              {t(
                'आयुव्द्वार क्षेत्रीय लोकेशन खोज (Google Maps)',
                'AYUVDWAR Regional Location Search (Google Maps)'
              )}
            </h2>
            <p style={{ fontSize: '0.9rem', color: 'var(--nitya-text-secondary)', margin: 0 }}>
              {t(
                'किसी क्षेत्र को चुनें या अपनी GPS लोकेशन से Google Maps में स्थान खोजें और उपलब्ध दिशा-निर्देश खोलें। Maps के परिणाम AYUVDWAR द्वारा सत्यापित स्वास्थ्य प्रदाताओं की सूची नहीं हैं।',
                'Choose an area or use your GPS location to search Google Maps and open directions. Map results are not a directory of healthcare providers verified by AYUVDWAR.'
              )}
            </p>
          </div>

          <GpsLocationDetectorButton
            buttonLabelHi="मेरी वर्तमान GPS लोकेशन मैप पर देखें"
            buttonLabelEn="Show My Current GPS Location on Map"
            onLocationResolved={(loc) => setHubMapQuery(loc.mapsQuery)}
          />
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.5rem' }}>
          {[
            {
              labelHi: 'टोडाभीम मुख्य केंद्र (PIN 321611)',
              labelEn: 'Todabhim Pilot Hub (321611)',
              query: 'Todabhim, District Karauli, Rajasthan 321611',
            },
            {
              labelHi: 'CHC सरकारी अस्पताल, टोडाभीम',
              labelEn: 'CHC Hospital Todabhim',
              query: 'Community Health Centre Todabhim, Rajasthan 321611',
            },
            {
              labelHi: 'करौली जिला अस्पताल केंद्र',
              labelEn: 'Karauli District Hospital Hub',
              query: 'General Hospital Karauli, Rajasthan 322241',
            },
            {
              labelHi: 'हिंडौन सिटी डायग्नोस्टिक कॉरिडोर',
              labelEn: 'Hindaun City Diagnostic Corridor',
              query: 'Government Hospital Hindaun City, Rajasthan 322230',
            },
          ].map((hub) => (
            <button
              key={hub.query}
              type="button"
              className={hubMapQuery === hub.query ? 'btn btn-primary' : 'btn btn-outline'}
              style={{ padding: '0.4rem 0.8rem', minHeight: 36, fontSize: '0.82rem' }}
              onClick={() => setHubMapQuery(hub.query)}
            >
              {t(hub.labelHi, hub.labelEn)}
            </button>
          ))}
        </div>

        <GoogleMapEmbedCard
          query={hubMapQuery}
          titleHi="आयुव्द्वार क्षेत्रीय लोकेशन खोज (Google Maps)"
          titleEn="AYUVDWAR Regional Location Search (Google Maps)"
          height={290}
          zoom={14}
        />
      </section>
    </div>
  );
};
