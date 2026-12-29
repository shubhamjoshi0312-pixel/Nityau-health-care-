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
      // Clear failed sections so a refresh failure cannot present old data as current.
      if (bookingResult.status === 'rejected') setPatientBookings([]);
      if (notificationResult.status === 'rejected') {
        setPatientNotifications([]);
        setUnreadNotifications(0);
      }
      if (recordsResult.status === 'rejected') setPatientSamples([]);
      const failedSections = [
        bookingResult.status === 'rejected' ? t('बुकिंग', 'bookings') : null,
        notificationResult.status === 'rejected' ? t('सूचनाएँ', 'notifications') : null,
        recordsResult.status === 'rejected' ? t('मेडिकल रिकॉर्ड', 'medical records') : null,
      ].filter((section): section is string => Boolean(section));

      if (failedSections.length === 3) {
        throw new Error(t('डैशबोर्ड की जानकारी लोड नहीं हो सकी। कृपया दोबारा कोशिश करें।', 'Dashboard information could not be loaded. Please try again.'));
      }
      if (failedSections.length > 0) {
        setDashboardError(
          t(
            `कुछ जानकारी लोड नहीं हो सकी: ${failedSections.join(', ')}। बाकी जानकारी उपलब्ध है।`,
            `Some information could not be loaded: ${failedSections.join(', ')}. The remaining information is available.`
          )
        );
      } else {
        setDashboardError(null);
      }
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
      <section className="hero-banner" aria-labelledby="hero-heading">
        <div className="hero-badge">
          <span>★</span>
          <span>
            {t(
              'टोडाभीम सेवा क्षेत्र • पार्टनर सत्यापन एवं उपलब्धता के अधीन',
              'Todabhim Service Area • Subject to Partner Verification & Availability'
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
            'डॉक्टर परामर्श (क्लिनिक, घर व वीडियो कॉल), लैब जांच, घर से सैंपल संग्रह, फार्मेसी दवा डिलीवरी, फिजियोथेरेपी, अस्पताल और होम-केयर सेवाएँ बुक करें। वास्तविक बुकिंग सत्यापित पार्टनर की उपलब्धता और पुष्टि के बाद सुनिश्चित होती है।',
            'Book verified doctors (clinic, home & video consultation), diagnostic labs, home sample collection, pharmacy medicine delivery, physiotherapy, hospitals, and home-care services. Bookings are confirmed once an approved partner accepts.'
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
                  {t('पार्टनर नेटवर्क (Todabhim Partners)', 'Healthcare Partner Network')}
                </span>
              </div>
              <h3 style={{ fontSize: '1.2rem', marginBottom: '0.5rem' }}>
                {t('चिकित्सक, लैब एवं फार्मेसी पार्टनर जुड़ें', 'Partner Onboarding & KYC Portal')}
              </h3>
              <p style={{ color: 'var(--nitya-text-secondary)', fontSize: '0.95rem' }}>
                {t(
                  'टोडाभीम और करौली के अधिकृत डॉक्टर, लैब, फ्लेबोटोमिस्ट, नर्स, फार्मेसी, अस्पताल और डिलीवरी पार्टनर मालिक द्वारा बनाए गए खाते से KYC, सेवाएँ और उपलब्धता जमा कर सकते हैं।',
                  'Authorized doctors, labs, phlebotomists, nurses, pharmacies, hospitals, and delivery partners can submit KYC, services, and availability through owner-created accounts.'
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
                'आधिकारिक आयुव्द्वार एंड्रॉइड ऐप (Android APK)',
                'Official AYUVDWAR Android App'
              )}
            </h2>
            <p style={{ fontSize: '0.92rem', color: 'var(--nitya-text-secondary)', margin: 0 }}>
              {t(
                'AYUVDWAR वेबसाइट और Android ऐप में एक ही खाते से साइन इन करके अपनी बुकिंग, मेडिकल रिकॉर्ड और लैब रिपोर्ट देख सकते हैं।',
                'Sign in with the same AYUVDWAR account on the website and Android app to access your bookings, medical records, and lab reports.'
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
