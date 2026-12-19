import React from 'react';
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
              'टोडाभीम से शुरुआत • भरोसेमंद स्वास्थ्य सेवाएं',
              'Starting in Todabhim • Trusted Healthcare Services'
            )}
          </span>
        </div>

        <h1 id="hero-heading" className="hero-title">
          {t(
            'AYUVDWAR — आपके परिवार की भरोसेमंद स्वास्थ्य सेवा',
            'AYUVDWAR Healthcare — Trusted Clinical & Home-Care Portal for Your Family'
          )}
        </h1>

        <p className="hero-subtitle">
          {t(
            'डॉक्टर से सलाह लें, लैब जांच बुक करें, घर से सैंपल मंगाएं और नर्सिंग या होम-केयर सेवा पाएं। जरूरी स्वास्थ्य सेवाएं अब एक ही जगह।',
            'Book doctor consultations, lab tests, home sample collection, pharmacy and nursing or home-care services — all in one place.'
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
              'आपको कौन-सी स्वास्थ्य सेवा चाहिए?',
              'Choose a Healthcare Service'
            )}
          </h2>
          <p style={{ color: 'var(--nitya-text-secondary)', margin: 0 }}>
            {t(
              'अपनी जरूरत की सेवा चुनें और उपलब्ध विकल्प व समय देखकर आगे बढ़ें।',
              'Choose a service to see available providers and booking times.'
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
                    {t('सेवा देखें और बुक करें →', 'View Service & Book →')}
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
            'आपकी सेवा और जानकारी की सुरक्षा',
            'Your care and information are handled responsibly'
          )}
        </h2>
        <div className="grid-3">
          <div>
            <h3 style={{ fontSize: '1rem', color: 'var(--nitya-deep-emerald)' }}>
              {t('1. सत्यापित सेवा प्रदाता', 'Verified Service Providers')}
            </h3>
            <p style={{ fontSize: '0.9rem', color: 'var(--nitya-text-secondary)', margin: 0 }}>
              {t(
                'हम केवल जाँचे और मंजूर किए गए डॉक्टर, लैब और सेवा प्रदाताओं को ही दिखाते हैं।',
                'Only reviewed and approved doctors, laboratories and service providers are shown.'
              )}
            </p>
          </div>

          <div>
            <h3 style={{ fontSize: '1rem', color: 'var(--nitya-deep-emerald)' }}>
              {t('2. साफ शुल्क और सुरक्षित भुगतान', 'Clear Pricing & Payment Review')}
            </h3>
            <p style={{ fontSize: '0.9rem', color: 'var(--nitya-text-secondary)', margin: 0 }}>
              {t(
                'बुकिंग का शुल्क पहले से देखें। UPI से भुगतान करके उसका संदर्भ नंबर जमा करें; पुष्टि होने पर बुकिंग आगे बढ़ेगी।',
                'See the booking amount before paying. Submit your UPI payment reference; your booking proceeds after payment is confirmed.'
              )}
            </p>
          </div>

          <div>
            <h3 style={{ fontSize: '1rem', color: 'var(--nitya-deep-emerald)' }}>
              {t('3. आपकी जानकारी की गोपनीयता', 'Your Information Stays Private')}
            </h3>
            <p style={{ fontSize: '0.9rem', color: 'var(--nitya-text-secondary)', margin: 0 }}>
              {t(
                'आपकी स्वास्थ्य जानकारी सुरक्षित रखी जाती है और केवल आपकी अनुमति के अनुसार साझा की जाती है।',
                'Your health information is protected and shared only with your permission.'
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
              {t('एक ही खाता, वेबसाइट और मोबाइल ऐप', 'One account across website and app')}
            </span>
            <h2 id="android-apk-heading" style={{ fontSize: '1.25rem', marginBottom: '0.4rem' }}>
              {t(
                'आयुव्द्वार मोबाइल ऐप और साझा खाता',
                'AYUVDWAR Mobile App & Shared Account'
              )}
            </h2>
            <p style={{ fontSize: '0.92rem', color: 'var(--nitya-text-secondary)', margin: 0 }}>
              {t(
                'एक ही मोबाइल नंबर और पासवर्ड से वेबसाइट और मोबाइल ऐप दोनों में लॉगिन करें। आपकी बुकिंग और भुगतान की जानकारी दोनों जगह उपलब्ध रहेगी।',
                'Use the same mobile number and password on the website and Android app. Your bookings and payment updates stay in sync.'
              )}
            </p>
            {import.meta.env.VITE_ANDROID_APK_SHA256 && (
              <p style={{ fontSize: '0.8rem', color: 'var(--nitya-text-muted)', marginTop: '0.45rem', marginBottom: 0 }}>
                <strong>App file verification:</strong>{' '}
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
    </div>
  );
};
