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
  const [hubMapQuery, setHubMapQuery] = useState(
    'Todabhim, District Karauli, Rajasthan 321611'
  );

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
              'टोडाभीम पायलट (PIN 321611) • 100% सत्यापित स्वास्थ्य प्रदाता',
              'Todabhim Pilot (PIN 321611) • 100% Admin-Verified Healthcare Providers'
            )}
          </span>
        </div>

        <h1 id="hero-heading" className="hero-title">
          {t(
            'आयुव्द्वार हेल्थकेयर — आपके परिवार की भरोसेमंद ग्रामीण एवं शहरी स्वास्थ्य सेवा',
            'AYUVDWAR Healthcare — Trusted Clinical & Home-Care Portal for Your Family'
          )}
        </h1>

        <p className="hero-subtitle">
          {t(
            'पंजीकृत डॉक्टर परामर्श, पैथोलॉजी लैब जांच, घर से ब्लड सैंपल कलेक्शन, लाइसेंस प्राप्त फार्मेसी और प्रशिक्षित होम-केयर नर्सिंग व GDA सेवाएं — अब टोडाभीम (राजस्थान) में सीधे ऑनलाइन बुक करें।',
            'Book registered doctor consultations, diagnostic lab tests, doorstep sample collection, licensed pharmacy orders, and shift-based clinical home-care nursing in Todabhim, Rajasthan.'
          )}
        </p>

        <div className="hero-actions">
          <button
            type="button"
            className="btn btn-gold"
            onClick={() => onNavigate({ page: 'SERVICE_BOOKING', serviceKey: 'DOCTOR' })}
          >
            {t('डॉक्टर परामर्श बुक करें', 'Book Doctor Consultation')}
          </button>

          <button
            type="button"
            className="btn btn-outline"
            style={{ backgroundColor: 'rgba(255,255,255,0.12)', color: '#ffffff', borderColor: '#ffffff' }}
            onClick={() => onNavigate({ page: 'HOME_CARE' })}
          >
            {t('होम-केयर नर्सिंग / GDA बुक करें', 'Book Home-Care Nursing / GDA')}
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
              'प्रत्येक सेवा का अपना अलग पूर्ण-स्क्रीन बुकिंग पृष्ठ है जिसमें केवल प्रशासन द्वारा सत्यापित (VERIFIED_APPROVED) प्रदाता और वास्तविक समय स्लॉट दिखते हैं।',
              'Each service opens a dedicated full-screen booking page connected directly to verified providers and live PostgreSQL availability slots.'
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
                    <span className="badge badge-verified">✓ {tb(meta.badge)}</span>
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
                    {t('समर्पित बुकिंग पृष्ठ खोलें →', 'Open Dedicated Booking Page →')}
                  </button>
                </div>
              </article>
            );
          })}

          <article className="card card-interactive" style={{ backgroundColor: 'var(--nitya-gold-soft)', borderColor: 'var(--nitya-gold)' }}>
            <div>
              <div style={{ marginBottom: '0.75rem' }}>
                <span className="badge badge-gold">
                  {t('पार्टनर नेटवर्क (Todabhim Partners)', 'Healthcare Partner Network')}
                </span>
              </div>
              <h3 style={{ fontSize: '1.2rem', marginBottom: '0.5rem' }}>
                {t('चिकित्सक, लैब एवं फार्मेसी पार्टनर जुड़ें', 'Partner Onboarding & KYC Portal')}
              </h3>
              <p style={{ color: 'var(--nitya-text-secondary)', fontSize: '0.95rem' }}>
                {t(
                  'टोडाभीम और करौली के पंजीकृत डॉक्टर, पैथोलॉजी लैब, फ्लेबोटोमिस्ट, नर्स और मेडिकल स्टोर अपना लाइसेंस व सेवा शुल्क पंजीकृत करें।',
                  'Registered doctors, labs, phlebotomists, nurses, and pharmacies in Todabhim can submit KYC credentials, services, and availability slots.'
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
                'कोई भी नकली या अपंजीकृत प्रदाता सूचीबद्ध नहीं किया जाता। केवल प्रशासन द्वारा लाइसेंस जांच (VERIFIED_APPROVED) के बाद ही बुकिंग खुलती है।',
                'Zero unverified listings. Providers appear in the patient catalog only after administrative license verification (VERIFIED_APPROVED).'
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
                'आपका एक ही 10-अंकीय मोबाइल नंबर और पासवर्ड इस वेबसाइट (AYUVDWAR.co.in) और आधिकारिक आयुव्द्वार एंड्रॉइड ऐप दोनों पर काम करता है। सभी बुकिंग, UTR भुगतान और DPDP सहमतियां केंद्रीय PostgreSQL डेटाबेस में तुरंत सिंक होती हैं।',
                'Your single 10-digit mobile number and password work across both this website (AYUVDWAR.co.in) and the official AYUVDWAR Android app. All bookings, UTR payments, and DPDP consents sync centrally through PostgreSQL.'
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
              📍 {t('Google Maps सेवा क्षेत्र एवं नेविगेशन', 'Google Maps Service Coverage & Navigation')}
            </span>
            <h2 id="google-maps-hub-heading" style={{ fontSize: '1.25rem', marginBottom: '0.3rem' }}>
              {t(
                'आयुव्द्वार सेवा केंद्र, नजदीकी अस्पताल एवं क्लिनिक मैप (टोडाभीम • करौली)',
                'AYUVDWAR Service Hubs, Verified Clinics & Hospital Navigation Map'
              )}
            </h2>
            <p style={{ fontSize: '0.9rem', color: 'var(--nitya-text-secondary)', margin: 0 }}>
              {t(
                'नीचे दिए गए क्षेत्रीय केंद्रों पर क्लिक करें या अपनी वर्तमान GPS लोकेशन चुनकर नजदीकी स्वास्थ्य केंद्र और रास्ता (Directions) देखें।',
                'Select a regional service hub below or detect your live GPS location to view nearby clinics and turn-by-turn Google Maps directions.'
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
          titleHi="आयुव्द्वार क्षेत्रीय स्वास्थ्य सेवा मानचित्र (Google Maps)"
          titleEn="AYUVDWAR Regional Healthcare Map (Google Maps)"
          height={290}
          zoom={14}
        />
      </section>
    </div>
  );
};
