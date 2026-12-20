import React from 'react';
import type { AppPageRoute } from '../components/Navbar';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { DEDICATED_SERVICES, type ServiceRouteKey } from '../i18n/translations';
import { patientMedicalRecordsApi, type PatientLabSampleTracking } from '../api/patientMedicalRecords.api';

interface HomePageProps {
  onNavigate: (route: AppPageRoute) => void;
}

export const HomePage: React.FC<HomePageProps> = ({ onNavigate }) => {
  const { user } = useAuth();
  const { t, tb } = useLanguage();
  const [sampleTrackings, setSampleTrackings] = React.useState<PatientLabSampleTracking[]>([]);
  const [trackingLoadFailed, setTrackingLoadFailed] = React.useState(false);

  React.useEffect(() => {
    if (user?.role !== 'PATIENT') {
      setSampleTrackings([]);
      setTrackingLoadFailed(false);
      return;
    }

    let active = true;
    let timeoutId: number | undefined;
    const loadTracking = async () => {
      try {
        const rows = await patientMedicalRecordsApi.listSampleTrackings();
        if (active) {
          setSampleTrackings(rows);
          setTrackingLoadFailed(false);
        }
      } catch {
        if (active) setTrackingLoadFailed(true);
      } finally {
        // Schedule the next refresh after the current request finishes to avoid overlapping requests.
        if (active) timeoutId = window.setTimeout(() => void loadTracking(), 30_000);
      }
    };

    void loadTracking();
    return () => {
      active = false;
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
    };
  }, [user?.id, user?.role]);

  const sampleStatusLabel = (status: string) => {
    const labels: Record<string, [string, string]> = {
      SAMPLE_COLLECTED: ['सैंपल एकत्र हो गया', 'Sample collected'],
      RECEIVED_AT_LAB: ['लैब में सैंपल पहुँच गया', 'Received at lab'],
      PROCESSING: ['जाँच जारी है', 'Testing in progress'],
      REPORT_READY: ['रिपोर्ट तैयार है', 'Report ready'],
      RECOLLECTION_REQUIRED: ['दोबारा सैंपल देना होगा', 'Recollection required'],
      REJECTED: ['सैंपल स्वीकार नहीं हुआ', 'Sample rejected'],
    };
    const label = labels[status] ?? ['स्थिति अपडेट हुई', status.replaceAll('_', ' ')];
    return t(label[0], label[1]);
  };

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

      {user?.role === 'PATIENT' && (
        <section className="card" aria-labelledby="patient-lab-progress-heading" style={{ marginTop: '1.25rem', marginBottom: '1.5rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
            <div>
              <h2 id="patient-lab-progress-heading" style={{ fontSize: '1.2rem', marginBottom: '0.25rem' }}>
                {t('मेरी लैब जाँच की स्थिति', 'My Lab Test Progress')}
              </h2>
              <p style={{ margin: 0, color: 'var(--nitya-text-secondary)', fontSize: '0.9rem' }}>
                {t('स्थिति अपने-आप हर 30 सेकंड में अपडेट होती है।', 'Status refreshes automatically every 30 seconds.')}
              </p>
            </div>
            <button type="button" className="btn btn-outline" onClick={() => onNavigate({ page: 'MY_BOOKINGS' })}>
              {t('सभी बुकिंग देखें', 'View all bookings')}
            </button>
          </div>
          {trackingLoadFailed ? (
            <p role="status" style={{ color: 'var(--nitya-text-secondary)', marginBottom: 0 }}>
              {t('अभी स्थिति लोड नहीं हो सकी। कृपया थोड़ी देर बाद फिर देखें।', 'Progress could not be loaded right now. Please try again shortly.')}
            </p>
          ) : sampleTrackings.length === 0 ? (
            <p style={{ color: 'var(--nitya-text-secondary)', marginBottom: 0 }}>
              {t('अभी कोई सैंपल ट्रैकिंग अपडेट उपलब्ध नहीं है। लैब द्वारा सैंपल दर्ज होने पर यहाँ दिखाई देगा।', 'No sample tracking update is available yet. It will appear here after the lab records the sample.')}
            </p>
          ) : (
            <div style={{ display: 'grid', gap: '0.75rem', marginTop: '1rem' }}>
              {sampleTrackings.slice(0, 4).map((sample) => (
                <article key={sample.id} style={{ border: '1px solid var(--nitya-border)', borderRadius: '0.75rem', padding: '0.85rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
                    <strong>{sampleStatusLabel(sample.status)}</strong>
                    <span className="badge badge-verified">{sample.sampleBarcode}</span>
                  </div>
                  {sample.collectorName && (
                    <p style={{ margin: '0.4rem 0 0', color: 'var(--nitya-text-secondary)', fontSize: '0.9rem' }}>
                      {t('कलेक्टर', 'Collector')}: {sample.collectorName}
                      {sample.collectorMobile ? ` • ${sample.collectorMobile}` : ''}
                    </p>
                  )}
                  <p style={{ margin: '0.35rem 0 0', color: 'var(--nitya-text-muted)', fontSize: '0.8rem' }}>
                    {t('आखिरी अपडेट', 'Last updated')}: {sample.updatedAt ? new Date(sample.updatedAt).toLocaleString() : t('उपलब्ध नहीं', 'Unavailable')}
                  </p>
                  {sample.eventHistory.length > 0 && (
                    <ol style={{ margin: '0.75rem 0 0', paddingLeft: '1.2rem', display: 'grid', gap: '0.4rem' }}>
                      {sample.eventHistory.slice(-4).reverse().map((event) => (
                        <li key={event.id} style={{ color: 'var(--nitya-text-secondary)', fontSize: '0.85rem' }}>
                          <strong>{sampleStatusLabel(event.status)}</strong>
                          <span style={{ display: 'block', color: 'var(--nitya-text-muted)', fontSize: '0.78rem' }}>
                            {new Date(event.timestamp).toLocaleString()}
                          </span>
                          {event.reason && <span>{event.reason}</span>}
                        </li>
                      ))}
                    </ol>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      )}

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
            'आयुव्द्वार की पारदर्शिता, सुरक्षा और क्लिनिकल प्रोटोकॉल (Clinical & Financial Integrity)',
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
                'सेवा पूर्ण होने की पुष्टि रोगी के 6-अंकीय OTP से होती है और रोगी का स्वास्थ्य डेटा AES-256-GCM एन्क्रिप्शन व DPDP सहमति से सुरक्षित रहता है।',
                'Service completion is protected by a patient-held 6-digit OTP and explicit DPDP 2023 purpose consents with AES-256-GCM encrypted PHI.'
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
                'आपका एक ही 10-अंकीय मोबाइल नंबर और पासवर्ड AYUVDWAR वेबसाइट और आधिकारिक Android ऐप दोनों पर काम करता है। आपकी बुकिंग और भुगतान की जानकारी सुरक्षित रूप से एक ही सिस्टम में जुड़ी रहती है।',
                'Your single 10-digit mobile number and password work across both this website (NityaAyu.co.in) and the official AYUVDWAR Android app. All bookings, UTR payments, and DPDP consents sync centrally through PostgreSQL.'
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
    </div>
  );
};
