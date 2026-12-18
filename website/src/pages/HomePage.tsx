import React, { useCallback, useEffect, useState } from 'react';
import {
  GoogleMapEmbedCard,
  GpsLocationDetectorButton,
} from '../components/GoogleMapLocationWidget';
import type { AppPageRoute } from '../components/Navbar';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { DEDICATED_SERVICES, type ServiceRouteKey } from '../i18n/translations';
import { marketplaceApi } from '../api/marketplace.api';
import type { MarketplaceBookingRecord } from '../api/types';
import { medicalRecordsApi, type LabSampleTrackingRecord } from '../api/medicalRecords.api';
import { patientNotificationsApi, type PatientNotificationRecord } from '../api/patientNotifications.api';

interface HomePageProps {
  onNavigate: (route: AppPageRoute) => void;
}

export const HomePage: React.FC<HomePageProps> = ({ onNavigate }) => {
  const { user } = useAuth();
  const { t, tb } = useLanguage();
  const [hubMapQuery, setHubMapQuery] = useState(
    'Todabhim, District Karauli, Rajasthan 321611'
  );
  const [patientBookings, setPatientBookings] = useState<MarketplaceBookingRecord[]>([]);
  const [patientSamples, setPatientSamples] = useState<LabSampleTrackingRecord[]>([]);
  const [patientNotifications, setPatientNotifications] = useState<PatientNotificationRecord[]>([]);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [dashboardError, setDashboardError] = useState<string | null>(null);

  const refreshPatientDashboard = useCallback(async () => {
    if (!user || user.role !== 'PATIENT') return;
    setDashboardLoading(true);
    try {
      const [bookingResult, notificationResult, recordsResult] = await Promise.allSettled([
        marketplaceApi.listPatientBookings(),
        patientNotificationsApi.list(5),
        medicalRecordsApi.listMyRecords(),
      ]);
      if (bookingResult.status === 'fulfilled') {
        setPatientBookings(bookingResult.value);
      }
      if (notificationResult.status === 'fulfilled') {
        setPatientNotifications(notificationResult.value.items);
        setUnreadNotifications(notificationResult.value.unreadCount);
      }
      if (recordsResult.status === 'fulfilled') {
        setPatientSamples(recordsResult.value.sampleTrackings ?? []);
      }
      if ([bookingResult, notificationResult, recordsResult].every((result) => result.status === 'rejected')) {
        throw new Error(t('डैशबोर्ड जानकारी लोड नहीं हो सकी।', 'Dashboard information could not be loaded.'));
      }
      setDashboardError(null);
    } catch (error) {
      setDashboardError(error instanceof Error ? error.message : t('डैशबोर्ड जानकारी लोड नहीं हो सकी।', 'Dashboard information could not be loaded.'));
    } finally {
      setDashboardLoading(false);
    }
  }, [user, t]);

  useEffect(() => {
    if (!user || user.role !== 'PATIENT') {
      setPatientBookings([]);
      setPatientSamples([]);
      setPatientNotifications([]);
      setUnreadNotifications(0);
      return;
    }
    void refreshPatientDashboard();
    const interval = window.setInterval(() => void refreshPatientDashboard(), 60_000);
    return () => window.clearInterval(interval);
  }, [user?.id, user?.role, refreshPatientDashboard]);

  const activePatientBookings = patientBookings
    .filter((booking) => ![
      'COMPLETED', 'CANCELLED_BY_PATIENT', 'CANCELLED_BY_PARTNER',
      'CANCELLED_BY_ADMIN', 'EXPIRED_UNPAID',
    ].includes(booking.bookingStatus))
    .slice(0, 3);

  const getBookingProgress = (booking: MarketplaceBookingRecord) => {
    const isLab = ['LAB', 'LABORATORY'].includes(booking.partnerCategorySnapshot);
    const sample = patientSamples.find((item) => item.marketplaceBookingId === booking.id);
    const total = isLab ? 6 : 5;
    let completed = 0;
    let hi = 'बुकिंग की स्थिति अपडेट हो रही है';
    let en = 'Booking status is updating';

    if (booking.paymentStatus === 'UNPAID' || booking.paymentStatus === 'PAYMENT_FAILED') {
      hi = 'भुगतान करना बाकी'; en = 'Payment required';
    } else if (booking.paymentStatus === 'PAYMENT_PENDING_VERIFICATION') {
      hi = 'भुगतान सत्यापन लंबित'; en = 'Payment verification pending';
    } else if (isLab) {
      switch (sample?.status) {
        case 'SAMPLE_COLLECTED': completed = 3; hi = 'सैंपल एकत्र हो गया'; en = 'Sample collected'; break;
        case 'RECEIVED_AT_LAB': completed = 4; hi = 'सैंपल लैब पहुँच गया'; en = 'Sample received at lab'; break;
        case 'PROCESSING': completed = 5; hi = 'लैब में जाँच जारी है'; en = 'Testing in progress'; break;
        case 'REPORT_READY': completed = 6; hi = 'रिपोर्ट तैयार है'; en = 'Report ready'; break;
        case 'RECOLLECTION_REQUIRED': completed = 2; hi = 'दोबारा सैंपल देना होगा'; en = 'Sample recollection required'; break;
        case 'REJECTED': completed = 2; hi = 'सैंपल स्वीकार नहीं हुआ'; en = 'Sample rejected'; break;
        default:
          completed = booking.bookingStatus === 'PARTNER_ACCEPTED' || booking.bookingStatus === 'IN_PROGRESS' ? 2 : 1;
          hi = booking.bookingStatus === 'PARTNER_ACCEPTED' ? 'लैब ने बुकिंग स्वीकार की' : 'सैंपल कलेक्शन की प्रतीक्षा';
          en = booking.bookingStatus === 'PARTNER_ACCEPTED' ? 'Lab accepted booking' : 'Waiting for sample collection';
      }
    } else {
      switch (booking.bookingStatus) {
        case 'CONFIRMED': completed = 1; hi = 'पार्टनर की स्वीकृति बाकी'; en = 'Awaiting provider acceptance'; break;
        case 'PARTNER_ACCEPTED': completed = 2; hi = 'पार्टनर ने बुकिंग स्वीकार की'; en = 'Provider accepted'; break;
        case 'IN_PROGRESS': completed = 3; hi = 'सेवा की प्रक्रिया जारी'; en = 'Service in progress'; break;
        case 'SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION': completed = 4; hi = 'आपकी पुष्टि बाकी'; en = 'Awaiting your confirmation'; break;
        default: completed = 1; hi = 'भुगतान सत्यापित'; en = 'Payment verified';
      }
    }
    return { percent: Math.round((completed / total) * 100), hi, en, sample };
  };

  const markHomeNotificationRead = async (item: PatientNotificationRecord) => {
    if (!item.readAt) {
      try {
        const result = await patientNotificationsApi.markRead(item.id);
        if (result.updated) {
          setPatientNotifications((current) => current.map((entry) =>
            entry.id === item.id ? { ...entry, readAt: new Date().toISOString() } : entry
          ));
          setUnreadNotifications((count) => Math.max(0, count - 1));
        }
      } catch {
        setDashboardError(t('सूचना पढ़ी नहीं जा सकी।', 'Could not mark notification as read.'));
      }
    }
    onNavigate({ page: 'MY_BOOKINGS' });
  };

  const serviceKeys: ServiceRouteKey[] = [
    'DOCTOR',
    'LABORATORY',
    'PHLEBOTOMIST',
    'PHARMACY',
    'HOME_CARE',
    'PHYSIOTHERAPIST',
    'HOSPITAL',
    'DELIVERY',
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
      <section className="hero-banner" aria-labelledby="hero-heading" style={{ padding: '1.15rem', marginBottom: '1rem' }}>
        <div className="hero-badge">
          <span aria-hidden="true">★</span>
          <span>{t('टोडाभीम सेवा क्षेत्र • सत्यापित पार्टनर की उपलब्धता के अनुसार', 'Todabhim Service Area • Subject to verified partner availability')}</span>
        </div>
        <h1 id="hero-heading" className="hero-title" style={{ marginBottom: '0.45rem' }}>
          {t('आयुव्द्वार — स्वास्थ्य सेवा, आपके द्वार', 'AYUVDWAR — Healthcare at Your Doorstep')}
        </h1>
        <p className="hero-subtitle" style={{ marginBottom: user ? 0 : '0.85rem' }}>
          {t('अपनी ज़रूरत की सेवा चुनें। बुकिंग की स्थिति और रिपोर्ट यहीं देखें।', 'Choose the care you need. Track bookings and reports here.')}
        </p>
        {!user && (
          <button type="button" className="btn btn-outline" onClick={() => onNavigate({ page: 'AUTH', initialMode: 'REGISTER' })}>
            {t('नया रोगी खाता बनाएँ', 'Create Patient Account')}
          </button>
        )}
      </section>

      <section aria-labelledby="quick-actions-heading" style={{ marginBottom: '1.25rem' }}>
        <h2 id="quick-actions-heading" style={{ fontSize: '1.25rem', margin: '0 0 0.75rem', color: 'var(--nitya-deep-emerald)' }}>
          {t('आपको क्या चाहिए?', 'What do you need today?')}
        </h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.7rem' }}>
          {([
            { icon: '🧪', hi: 'लैब टेस्ट बुक करें', en: 'Book Lab Tests', action: () => onNavigate({ page: 'SERVICE_BOOKING', serviceKey: 'LABORATORY' }) },
            { icon: '🩺', hi: 'डॉक्टर दिखाएँ', en: 'See a Doctor', action: () => onNavigate({ page: 'SERVICE_BOOKING', serviceKey: 'DOCTOR' }) },
            { icon: '📋', hi: 'मेरी बुकिंग और रिपोर्ट', en: 'My Bookings & Reports', action: () => onNavigate({ page: 'MY_BOOKINGS' }) },
            { icon: '🏠', hi: 'घर पर नर्स / देखभाल', en: 'Nursing & Home Care', action: () => onNavigate({ page: 'HOME_CARE' }) },
          ] as const).map((item) => (
            <button
              key={item.hi}
              type="button"
              onClick={item.action}
              className="card card-interactive"
              style={{
                minHeight: 116,
                padding: '1rem 0.7rem',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.5rem',
                textAlign: 'center',
                border: '2px solid var(--nitya-primary)',
                background: '#ffffff',
                color: 'var(--nitya-deep-emerald)',
                fontSize: '1rem',
                fontWeight: 750,
                lineHeight: 1.35,
                cursor: 'pointer',
                touchAction: 'manipulation',
              }}
            >
              <span aria-hidden="true" style={{ fontSize: '2rem', lineHeight: 1 }}>{item.icon}</span>
              <span>{t(item.hi, item.en)}</span>
            </button>
          ))}
        </div>
      </section>

      {user?.role === 'PATIENT' && (
        <section aria-label={t('आपकी बुकिंग और सूचनाएँ', 'Your bookings and notifications')} className="card" style={{ marginBottom: '2rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            <h2 style={{ margin: 0, fontSize: '1.25rem' }}>{t('आपकी स्वास्थ्य सेवाएँ', 'Your healthcare activity')}</h2>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-outline" onClick={() => void refreshPatientDashboard()} disabled={dashboardLoading}>
                {dashboardLoading ? t('लोड हो रहा है…', 'Loading…') : t('रिफ्रेश', 'Refresh')}
              </button>
              <button type="button" className="btn btn-primary" onClick={() => onNavigate({ page: 'MY_BOOKINGS' })}>
                {t('सभी बुकिंग देखें', 'View all bookings')}
              </button>
            </div>
          </div>
          {dashboardError && <p className="alert alert-warning" role="status">{dashboardError}</p>}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 18rem), 1fr))', gap: '1rem', marginTop: '1rem' }}>
            <div>
              <h3 style={{ fontSize: '1rem', margin: '0 0 0.75rem' }}>{t('सक्रिय बुकिंग', 'Active bookings')}</h3>
              {activePatientBookings.length === 0 ? (
                <p style={{ color: 'var(--nitya-text-secondary)' }}>{t('अभी कोई सक्रिय बुकिंग नहीं है।', 'No active bookings right now.')}</p>
              ) : activePatientBookings.map((booking) => {
                const progress = getBookingProgress(booking);
                return (
                  <article key={booking.id} style={{ border: '1px solid var(--nitya-border)', borderRadius: '0.75rem', padding: '0.8rem', marginBottom: '0.65rem' }}>
                    <strong>{t(booking.serviceSummary?.serviceNameHi || booking.partnerCategorySnapshot, booking.serviceSummary?.serviceNameEn || booking.partnerCategorySnapshot)}</strong>
                    <p style={{ margin: '0.25rem 0', fontSize: '0.85rem', color: 'var(--nitya-text-secondary)' }}>#{booking.id.slice(0, 8)}</p>
                    <div role="progressbar" aria-label={t(progress.hi, progress.en)} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.percent} style={{ height: '0.55rem', background: 'var(--nitya-soft-sage)', borderRadius: '99px', overflow: 'hidden', margin: '0.55rem 0' }}>
                      <div style={{ width: `${progress.percent}%`, height: '100%', background: 'var(--nitya-primary)', borderRadius: '99px' }} />
                    </div>
                    <p style={{ margin: 0, fontSize: '0.88rem' }}>{progress.percent}% • {t(progress.hi, progress.en)}</p>
                    {progress.sample?.sampleBarcode && <p style={{ margin: '0.25rem 0 0', fontSize: '0.78rem', color: 'var(--nitya-text-secondary)' }}>{t('सैंपल बारकोड:', 'Sample barcode:')} {progress.sample.sampleBarcode}</p>}
                    {progress.sample?.statusReason && <p style={{ margin: '0.25rem 0 0', fontSize: '0.78rem', color: 'var(--nitya-text-secondary)' }}>{t('कारण:', 'Reason:')} {progress.sample.statusReason}</p>}
                  </article>
                );
              })}
            </div>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', alignItems: 'center' }}>
                <h3 style={{ fontSize: '1rem', margin: 0 }}>{t('सूचनाएँ', 'Notifications')} {unreadNotifications > 0 ? `(${unreadNotifications})` : ''}</h3>
                {unreadNotifications > 0 && <button type="button" className="btn btn-outline" onClick={() => void patientNotificationsApi.markAllRead().then(() => { setPatientNotifications((items) => items.map((item) => ({ ...item, readAt: item.readAt || new Date().toISOString() }))); setUnreadNotifications(0); }).catch(() => setDashboardError(t('सूचनाएँ अपडेट नहीं हो सकीं।', 'Could not update notifications.')))}>{t('सब पढ़ें', 'Mark all read')}</button>}
              </div>
              {patientNotifications.length === 0 ? (
                <p style={{ color: 'var(--nitya-text-secondary)' }}>{t('अभी कोई सूचना नहीं है।', 'No notifications yet.')}</p>
              ) : patientNotifications.slice(0, 5).map((item) => (
                <button key={item.id} type="button" className="btn btn-outline" onClick={() => void markHomeNotificationRead(item)} style={{ width: '100%', display: 'block', textAlign: 'left', whiteSpace: 'normal', marginTop: '0.55rem', background: item.readAt ? 'transparent' : 'var(--nitya-soft-sage)' }}>
                  <strong>{t(item.titleHi, item.titleEn)}</strong>
                  <span style={{ display: 'block', fontSize: '0.82rem', marginTop: '0.2rem', color: 'var(--nitya-text-secondary)' }}>{t(item.bodyHi, item.bodyEn)}</span>
                  {!item.readAt && <span className="badge badge-warning">{t('नई', 'New')}</span>}
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      <section aria-labelledby="services-heading" style={{ marginBottom: '1.25rem' }}>
        <details className="card" style={{ padding: '1rem' }}>
          <summary id="services-heading" style={{ cursor: 'pointer', color: 'var(--nitya-deep-emerald)', fontSize: '1.1rem', fontWeight: 750, minHeight: 44, display: 'flex', alignItems: 'center' }}>
            {t('अन्य सेवाएँ', 'Other Services')}
          </summary>
          <p style={{ color: 'var(--nitya-text-secondary)', margin: '0.5rem 0 1rem' }}>
            {t('नीचे दी गई सेवाओं में से अपनी ज़रूरत चुनें।', 'Choose from the additional services below.')}
          </p>
          <div className="grid-3">
            {(['PHLEBOTOMIST', 'PHARMACY', 'PHYSIOTHERAPIST', 'HOSPITAL', 'DELIVERY'] as ServiceRouteKey[]).map((key) => {
              const meta = DEDICATED_SERVICES[key];
              return (
                <article key={key} className="card card-interactive">
                  <h3 style={{ fontSize: '1.05rem', margin: '0 0 0.45rem' }}>{tb(meta.title)}</h3>
                  <p style={{ color: 'var(--nitya-text-secondary)', fontSize: '0.9rem' }}>{tb(meta.subtitle)}</p>
                  <button type="button" className="btn btn-primary" style={{ width: '100%', minHeight: 44 }} onClick={() => handleOpenService(key)}>
                    {t('सेवा खोलें', 'Open Service')}
                  </button>
                </article>
              );
            })}
          </div>
          <article className="card card-interactive" style={{ marginTop: '1rem', backgroundColor: 'var(--nitya-gold-soft)', borderColor: 'var(--nitya-gold)' }}>
            <h3 style={{ fontSize: '1.1rem', marginTop: 0 }}>{t('स्वास्थ्य सेवा पार्टनर बनें', 'Become a Healthcare Partner')}</h3>
            <p style={{ color: 'var(--nitya-text-secondary)', fontSize: '0.92rem' }}>
              {t('डॉक्टर, लैब, नर्स, फार्मेसी और अन्य सेवा प्रदाता अपना सत्यापन और सेवाएँ जमा कर सकते हैं।', 'Doctors, labs, nurses, pharmacies and other providers can submit verification and services.')}
            </p>
            <button type="button" className="btn btn-gold" style={{ width: '100%', minHeight: 44 }} onClick={() => onNavigate({ page: 'PARTNER_ONBOARDING' })}>
              {t('पार्टनर पोर्टल खोलें', 'Open Partner Portal')}
            </button>
          </article>
        </details>
      </section>

      <details style={{ marginTop: '1rem' }}>
        <summary style={{ cursor: 'pointer', minHeight: 48, display: 'flex', alignItems: 'center', padding: '0.75rem 1rem', border: '1px solid var(--nitya-border)', borderRadius: '0.75rem', fontWeight: 750, color: 'var(--nitya-deep-emerald)', background: '#ffffff' }}>
          {t('सुरक्षा और गोपनीयता की जानकारी', 'Safety & Privacy Information')}
        </summary>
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

      </details>

      <details style={{ marginTop: '1rem' }}>
        <summary style={{ cursor: 'pointer', minHeight: 48, display: 'flex', alignItems: 'center', padding: '0.75rem 1rem', border: '1px solid var(--nitya-border)', borderRadius: '0.75rem', fontWeight: 750, color: 'var(--nitya-deep-emerald)', background: '#ffffff' }}>
          {t('Android ऐप की जानकारी', 'Android App Information')}
        </summary>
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

      </details>

      <details style={{ marginTop: '1rem' }}>
        <summary style={{ cursor: 'pointer', minHeight: 48, display: 'flex', alignItems: 'center', padding: '0.75rem 1rem', border: '1px solid var(--nitya-border)', borderRadius: '0.75rem', fontWeight: 750, color: 'var(--nitya-deep-emerald)', background: '#ffffff' }}>
          {t('अपने क्षेत्र का नक्शा देखें', 'Explore the Area Map')}
        </summary>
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
      </details>

    </div>
  );
};
