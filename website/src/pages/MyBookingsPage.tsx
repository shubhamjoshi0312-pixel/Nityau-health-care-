import React, { useCallback, useEffect, useState } from 'react';
import { ApiClientError } from '../api/client';
import { marketplaceApi } from '../api/marketplace.api';
import { patientApi } from '../api/patient.api';
import { patientNotificationsApi } from '../api/patientNotifications.api';
import type { PatientNotificationRecord } from '../api/patientNotifications.api';
import type {
  HomeCareBookingRecord,
  MarketplaceBookingRecord,
} from '../api/types';
import { GoogleMapEmbedCard } from '../components/GoogleMapLocationWidget';
import type { AppPageRoute } from '../components/Navbar';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { formatPaiseToInr } from '../i18n/translations';

const PILOT_UPI_ID = import.meta.env.VITE_PILOT_UPI_ID?.trim() || '';

interface MyBookingsPageProps {
  onNavigate: (route: AppPageRoute) => void;
}

export const MyBookingsPage: React.FC<MyBookingsPageProps> = ({ onNavigate }) => {
  const { user } = useAuth();
  const { t } = useLanguage();

  const [marketplaceBookings, setMarketplaceBookings] = useState<MarketplaceBookingRecord[]>([]);
  const [homeCareBookings, setHomeCareBookings] = useState<HomeCareBookingRecord[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<PatientNotificationRecord[]>([]);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);
  const [notificationError, setNotificationError] = useState<string | null>(null);

  // Manual UTR submission inputs keyed by bookingId
  const [utrInputs, setUtrInputs] = useState<Record<string, string>>({});
  const [otpInputs, setOtpInputs] = useState<Record<string, string>>({});
  const [busyBookingId, setBusyBookingId] = useState<string | null>(null);
  const [paymentDialogBooking, setPaymentDialogBooking] = useState<MarketplaceBookingRecord | null>(null);

  const loadAllBookings = useCallback(async () => {
    if (!user || user.role !== 'PATIENT') {
      return;
    }
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const [mkt, hc] = await Promise.all([
        marketplaceApi.listPatientBookings(),
        patientApi.listHomeCareBookings(),
      ]);
      setMarketplaceBookings(mkt);
      setHomeCareBookings(hc);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg(
          t(
            'बुकिंग सूची लोड करने में त्रुटि हुई।',
            'Failed to load your bookings.'
          )
        );
      }
    } finally {
      setIsLoading(false);
    }
  }, [user, t]);

  useEffect(() => {
    void loadAllBookings();
  }, [loadAllBookings]);
  const loadNotifications = useCallback(async () => {
    if (!user || user.role !== 'PATIENT') return;
    try {
      const inbox = await patientNotificationsApi.list(20);
      setNotifications(inbox.items);
      setUnreadNotificationCount(inbox.unreadCount);
      setNotificationError(null);
    } catch (err) {
      setNotificationError(
        err instanceof ApiClientError
          ? err.message
          : t('सूचनाएँ लोड नहीं हो सकीं।', 'Could not load notifications.')
      );
    }
  }, [user, t]);

  useEffect(() => {
    void loadNotifications();
    const interval = window.setInterval(() => void loadNotifications(), 60_000);
    return () => window.clearInterval(interval);
  }, [loadNotifications]);


  const handleSubmitUtr = async (booking: MarketplaceBookingRecord) => {
    const rawUtr = (utrInputs[booking.id] || '').trim().toUpperCase();
    if (!/^[A-Z0-9\-_]{6,64}$/.test(rawUtr)) {
      setErrorMsg(
        t(
          'कृपया वैध 6 से 64 अक्षरों/अंकों का UPI या बैंक UTR संदर्भ नंबर दर्ज करें।',
          'Please enter a valid 6-64 character alphanumeric UPI or Bank UTR reference number.'
        )
      );
      return;
    }

    setBusyBookingId(booking.id);
    setErrorMsg(null);
    setActionSuccess(null);
    try {
      await marketplaceApi.submitManualUtrPayment(booking.id, {
        amountPaise: booking.grossTotalAmountPaise,
        externalReferenceUtr: rawUtr,
      });
      setActionSuccess(
        t(
          `UTR संदर्भ (${rawUtr}) सफलतापूर्वक जमा किया गया। स्थिति: वित्त प्रशासन सत्यापन की प्रतीक्षा (PAYMENT_SUBMITTED_AWAITING_VERIFICATION)।`,
          `UTR Reference (${rawUtr}) submitted. Truthful Status: PAYMENT_SUBMITTED_AWAITING_VERIFICATION (pending Finance Admin verification).`
        )
      );
      await loadAllBookings();
      setPaymentDialogBooking(null);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      }
    } finally {
      setBusyBookingId(null);
    }
  };

  const handleConfirmCompletion = async (booking: MarketplaceBookingRecord) => {
    const rawOtp = (otpInputs[booking.id] || '').trim();
    if (rawOtp && !/^[0-9]{6}$/.test(rawOtp)) {
      setErrorMsg(
        t(
          'पूर्णता OTP 6 अंकों का होना चाहिए।',
          'Completion OTP must be a 6-digit number.'
        )
      );
      return;
    }

    setBusyBookingId(booking.id);
    setErrorMsg(null);
    setActionSuccess(null);
    try {
      await marketplaceApi.confirmServiceCompletion(booking.id, {
        otp: rawOtp || undefined,
        confirmationChannel: rawOtp ? 'OTP_VERIFIED' : 'PATIENT_APP_DIRECT',
      });
      setActionSuccess(
        t(
          'सेवा पूर्णता की पुष्टि सफलतापूर्वक दर्ज हो गई है!',
          'Service completion confirmed successfully!'
        )
      );
      await loadAllBookings();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      }
    } finally {
      setBusyBookingId(null);
    }
  };

  const handleCancelMarketplaceBooking = async (bookingId: string) => {
    setBusyBookingId(bookingId);
    setErrorMsg(null);
    setActionSuccess(null);
    try {
      await marketplaceApi.cancelBooking(
        bookingId,
        'Cancelled by patient from AYUVDWAR web portal'
      );
      setActionSuccess(
        t('मार्केटप्लेस बुकिंग रद्द कर दी गई है।', 'Marketplace booking has been cancelled.')
      );
      await loadAllBookings();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      }
    } finally {
      setBusyBookingId(null);
    }
  };

  const handleCancelHomeCareBooking = async (bookingId: string) => {
    setBusyBookingId(bookingId);
    setErrorMsg(null);
    setActionSuccess(null);
    try {
      await patientApi.cancelHomeCareBooking(
        bookingId,
        'Cancelled by patient from AYUVDWAR web portal'
      );
      setActionSuccess(
        t('होम-केयर शिफ्ट बुकिंग रद्द कर दी गई है।', 'Home-care shift booking cancelled.')
      );
      await loadAllBookings();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      }
    } finally {
      setBusyBookingId(null);
    }
  };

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
              {t('मेरी बुकिंग, UTR भुगतान और सेवा OTP', 'My Bookings, Manual UTR Payments & Completion OTP')}
            </h1>
            <span style={{ fontSize: '0.88rem', color: 'var(--nitya-text-secondary)' }}>
              {t(
                'वास्तविक समय बुकिंग स्थिति, मैनुअल UTR सत्यापन और 6-अंकीय पूर्णता OTP',
                'Live booking status from PostgreSQL, truthful manual UTR verification status, and 6-digit completion OTP'
              )}
            </span>
          </div>
        </div>
        {user && user.role === 'PATIENT' && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void loadAllBookings()}
            disabled={isLoading}
          >
            {t('ताज़ा करें (Refresh)', 'Refresh')}
          </button>
        )}
      </div>

      {!user ? (
        <div className="card" style={{ textAlign: 'center', padding: '2.5rem 1.5rem' }}>
          <h2>{t('अपनी बुकिंग देखने के लिए लॉगिन करें', 'Sign In to View Your Bookings')}</h2>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onNavigate({ page: 'AUTH', initialMode: 'LOGIN' })}
          >
            {t('लॉगिन करें', 'Sign In')}
          </button>
        </div>
      ) : user.role !== 'PATIENT' ? (
        <div className="card" style={{ textAlign: 'center', padding: '2rem' }}>
          <h2>
            {t(
              `आपका खाता ${user.role} भूमिका में है`,
              `You are signed in as ${user.role}`
            )}
          </h2>
          <p style={{ color: 'var(--nitya-text-secondary)' }}>
            {t(
              'पार्टनर बुकिंग और सेवा प्रबंधन के लिए पार्टनर पोर्टल खोलें।',
              'Open the Partner Portal to manage your partner bookings, services, and payouts.'
            )}
          </p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onNavigate({ page: 'PARTNER_ONBOARDING' })}
          >
            {t('पार्टनर पोर्टल खोलें →', 'Open Partner Portal →')}
          </button>
        </div>
      ) : (
        <>
          {errorMsg && (
            <div className="alert alert-error" role="alert">
              {errorMsg}
            </div>
          )}

          {actionSuccess && (
            <div className="alert alert-success" role="status">
              {actionSuccess}
            </div>
          )}

          <section className="card" aria-label={t('सूचनाएँ', 'Notifications')} style={{ marginBottom: '1.25rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
              <h2 style={{ fontSize: '1.15rem', margin: 0 }}>
                {t('सूचनाएँ', 'Notifications')}
                {unreadNotificationCount > 0 ? ` (${unreadNotificationCount})` : ''}
              </h2>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-outline" onClick={() => void loadNotifications()}>
                  {t('रिफ्रेश', 'Refresh')}
                </button>
                {unreadNotificationCount > 0 && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => {
                      void patientNotificationsApi.markAllRead().then(() => {
                        setNotifications((current) => current.map((item) => ({ ...item, readAt: item.readAt || new Date().toISOString() })));
                        setUnreadNotificationCount(0);
                      }).catch((err: unknown) => {
                        setNotificationError(err instanceof ApiClientError ? err.message : t('सूचनाएँ अपडेट नहीं हो सकीं।', 'Could not update notifications.'));
                      });
                    }}
                  >
                    {t('सब पढ़ें', 'Mark all read')}
                  </button>
                )}
              </div>
            </div>
            {notificationError && <div className="alert alert-warning" role="status" style={{ marginTop: '0.75rem' }}>{notificationError}</div>}
            {notifications.length === 0 ? (
              <p style={{ margin: '0.75rem 0 0', color: 'var(--nitya-text-secondary)' }}>
                {t('अभी कोई सूचना नहीं है।', 'No notifications yet.')}
              </p>
            ) : (
              <div style={{ marginTop: '0.75rem', display: 'grid', gap: '0.55rem' }}>
                {notifications.slice(0, 8).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="btn btn-outline"
                    style={{
                      textAlign: 'left',
                      display: 'block',
                      borderColor: item.readAt ? 'var(--nitya-border)' : 'var(--nitya-primary)',
                      background: item.readAt ? 'transparent' : 'var(--nitya-soft-sage)',
                      whiteSpace: 'normal',
                    }}
                    onClick={() => {
                      if (!item.readAt) {
                        void patientNotificationsApi.markRead(item.id).then((result) => {
                          if (result.updated) {
                            setNotifications((current) => current.map((entry) => entry.id === item.id ? { ...entry, readAt: new Date().toISOString() } : entry));
                            setUnreadNotificationCount((count) => Math.max(0, count - 1));
                          }
                        }).catch((err: unknown) => setNotificationError(err instanceof ApiClientError ? err.message : t('सूचना पढ़ी नहीं जा सकी।', 'Could not mark notification read.')));
                      }
                      if (item.targetType === 'MARKETPLACE_BOOKING') {
                        document.getElementById(`marketplace-booking-${item.targetId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                      }
                    }}
                  >
                    <strong>{t(item.titleHi, item.titleEn)}</strong>
                    <span style={{ display: 'block', fontSize: '0.88rem', color: 'var(--nitya-text-secondary)', marginTop: '0.2rem' }}>
                      {t(item.bodyHi, item.bodyEn)}
                    </span>
                    {!item.readAt && <span className="badge badge-warning" style={{ marginTop: '0.35rem' }}>{t('नई', 'New')}</span>}
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Section 1: Marketplace Bookings */}
          <section style={{ marginBottom: '2.5rem' }}>
            <h2 style={{ fontSize: '1.3rem', marginBottom: '0.85rem' }}>
              {t(
                `1. डॉक्टर, लैब एवं फार्मेसी बुकिंग (${marketplaceBookings.length})`,
                `1. Doctor, Lab, Sample Collection & Pharmacy Bookings (${marketplaceBookings.length})`
              )}
            </h2>

            {isLoading ? (
              <div className="card">
                <p style={{ margin: 0 }}>{t('बुकिंग लोड हो रही हैं...', 'Loading bookings...')}</p>
              </div>
            ) : marketplaceBookings.length === 0 ? (
              <div className="card">
                <p style={{ color: 'var(--nitya-text-secondary)', margin: '0 0 1rem' }}>
                  {t(
                    'अभी आपकी कोई मार्केटप्लेस बुकिंग दर्ज नहीं है।',
                    'You have no marketplace bookings yet.'
                  )}
                </p>
                <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => onNavigate({ page: 'SERVICE_BOOKING', serviceKey: 'DOCTOR' })}
                  >
                    {t('डॉक्टर परामर्श बुक करें', 'Book Doctor Consultation')}
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => onNavigate({ page: 'SERVICE_BOOKING', serviceKey: 'LABORATORY' })}
                  >
                    {t('लैब जांच बुक करें', 'Book Lab Test')}
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid-2">
                {marketplaceBookings.map((b) => {
                  const canSubmitUtr = b.bookingStatus === 'PENDING_PAYMENT';
                  const canConfirmCompletion =
                    b.bookingStatus === 'SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION';
                  const isServiceInProgress = b.bookingStatus === 'IN_PROGRESS';
                  const canCancel =
                    b.bookingStatus === 'PENDING_PAYMENT' ||
                    b.bookingStatus === 'PAYMENT_SUBMITTED_AWAITING_VERIFICATION' ||
                    b.bookingStatus === 'CONFIRMED' ||
                    b.bookingStatus === 'PARTNER_ACCEPTED';
                  const activeCompletionOtp =
                    b.patientCompletionOtp ||
                    b.completionOtpForPatient ||
                    b.completionOtpPlaintext ||
                    null;

                  return (
                    <article key={b.id} id={`marketplace-booking-${b.id}`} className="card">
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.45rem', marginBottom: '0.75rem' }}>
                          <span className="badge badge-gold">{b.bookingStatus}</span>
                          <span
                            className={`badge ${
                              b.paymentStatus === 'CAPTURED_VERIFIED'
                                ? 'badge-verified'
                                : 'badge-warning'
                            }`}
                          >
                            {t('भुगतान:', 'Payment:')} {b.paymentStatus}
                          </span>
                        </div>

                        <h3 style={{ fontSize: '1.15rem', marginBottom: '0.3rem' }}>
                          {b.serviceSummary?.serviceNameHi ||
                            b.serviceSummary?.titleHindi ||
                            b.serviceSummary?.serviceNameEn ||
                            b.serviceSummary?.title ||
                            b.partnerCategorySnapshot}
                        </h3>

                        <p style={{ fontSize: '0.9rem', color: 'var(--nitya-text-secondary)', marginBottom: '0.6rem' }}>
                          <strong>{t('प्रदाता (Partner):', 'Provider:')}</strong>{' '}
                          {b.partnerSummary?.displayName || b.partnerProfileId}
                          <br />
                          <strong>{t('समय स्लॉट:', 'Scheduled Slot:')}</strong>{' '}
                          {new Date(b.startDateTime).toLocaleString('en-IN', {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })}
                          <br />
                          <strong>{t('कुल राशि (INR):', 'Gross Amount:')}</strong>{' '}
                          {formatPaiseToInr(b.grossTotalAmountPaise)} (
                          {t('मूल:', 'Base:')} {formatPaiseToInr(b.quotedBasePricePaise)}
                          {b.quotedHomeVisitFeePaise > 0
                            ? ` + ${t('गृह विज़िट:', 'Home Visit:')} ${formatPaiseToInr(b.quotedHomeVisitFeePaise)}`
                            : ''}
                          )
                          {b.patientAddress ? (
                            <>
                              <br />
                              <strong>{t('सेवा पता:', 'Service Address:')}</strong> {b.patientAddress}
                            </>
                          ) : null}
                        </p>

                        <div style={{ marginBottom: '0.75rem' }}>
                          <GoogleMapEmbedCard
                            query={
                              b.patientAddress ||
                              `${b.partnerSummary?.displayName || 'Healthcare partner'}, ${
                                b.partnerSummary?.serviceCity || 'Todabhim'
                              }, Rajasthan ${b.partnerSummary?.servicePincode || '321611'}`
                            }
                            titleHi="सेवा स्थान एवं Google Maps रास्ता"
                            titleEn="Service Location & Google Maps Directions"
                            height={180}
                            collapsible={true}
                            defaultExpanded={false}
                          />
                        </div>

                        {b.latestPayment && (
                          <div className="alert alert-info" style={{ padding: '0.65rem 0.85rem', fontSize: '0.86rem' }}>
                            <strong>{t('जमा किया गया UTR:', 'Submitted Manual UTR:')}</strong>{' '}
                            {b.latestPayment.externalReferenceUtr}
                            <br />
                            <strong>{t('सत्यापन स्थिति:', 'UTR Verification Status:')}</strong>{' '}
                            {b.latestPayment.verificationStatus}
                          </div>
                        )}

                        {(b.bookingStatus === 'COMPLETED' || b.paymentStatus === 'CAPTURED_VERIFIED') && (
                          <div
                            style={{
                              backgroundColor: 'var(--nitya-soft-sage)',
                              padding: '0.75rem 0.9rem',
                              borderRadius: 'var(--radius-sm)',
                              marginBottom: '0.75rem',
                              fontSize: '0.85rem',
                              border: '1px solid var(--nitya-border)',
                            }}
                          >
                            <div style={{ fontWeight: 700, color: 'var(--nitya-deep-emerald)', marginBottom: '0.25rem' }}>
                              {t('सेवा रसीद एवं इतिहास (Service Invoice & Receipt)', 'Service Invoice & Receipt Summary')}
                            </div>
                            <div>
                              <strong>{t('रसीद क्र.:', 'Invoice Ref:')}</strong> INV-{b.id.slice(0, 8).toUpperCase()} •{' '}
                              <strong>{t('भुगतान:', 'Paid:')}</strong> {formatPaiseToInr(b.grossTotalAmountPaise)}
                            </div>
                            <div>
                              <strong>{t('मरीज ID:', 'Patient ID:')}</strong> {b.patientId} •{' '}
                              <strong>{t('सेवा कोड:', 'Service Code:')}</strong> {b.serviceSummary?.serviceCode || b.serviceCatalogId}
                            </div>
                            {import.meta.env.VITE_ENABLE_MEDICAL_RECORDS !== 'false' && (
                              <button
                                type="button"
                                className="btn btn-outline"
                                style={{ marginTop: '0.5rem', padding: '0.35rem 0.7rem', fontSize: '0.82rem' }}
                                onClick={() => onNavigate({ page: 'MEDICAL_RECORDS' })}
                              >
                                {t('मेडिकल रिपोर्ट और लैब रिकॉर्ड देखें →', 'View Lab Reports & Medical Records →')}
                              </button>
                            )}
                          </div>
                        )}

                        {b.deliveryMode === 'TELECONSULTATION' &&
                          typeof b.teleconsultJoinUrl === 'string' &&
                          b.teleconsultJoinUrl.startsWith('https://') && (
                            <div
                              className="alert alert-success"
                              style={{
                                padding: '0.85rem 1rem',
                                marginBottom: '0.75rem',
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                flexWrap: 'wrap',
                                gap: '0.75rem',
                              }}
                            >
                              <div>
                                <strong>
                                  📹 {t('सुरक्षित वीडियो कॉल परामर्श तैयार है', 'Secure Video Consultation Room Ready')}
                                </strong>
                                <div style={{ fontSize: '0.82rem', marginTop: '0.2rem' }}>
                                  {t(
                                    'अपने तय समय पर डॉक्टर के साथ एन्क्रिप्टेड वीडियो कॉल से जुड़ें।',
                                    'Join your private encrypted video consultation room with your verified doctor.'
                                  )}
                                </div>
                              </div>
                              <a
                                href={b.teleconsultJoinUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="btn btn-primary"
                              >
                                📹 {t('वीडियो कॉल से जुड़ें (Join Video Call)', 'Join Video Consultation')}
                              </a>
                            </div>
                          )}

                        {isServiceInProgress && (
                          <div className="alert alert-info" style={{ padding: '0.65rem 0.85rem', fontSize: '0.86rem' }}>
                            {t(
                              'सेवा वर्तमान में प्रगति पर (IN_PROGRESS) है। प्रदाता द्वारा सेवा पूर्ण चिह्नित करने के बाद आपका 6-अंकीय पूर्णता OTP और पुष्टि विकल्प सक्रिय हो जाएगा।',
                              'Service is currently IN_PROGRESS. Your 6-digit completion OTP and confirmation button will unlock once the provider marks the service completed.'
                            )}
                          </div>
                        )}

                        {activeCompletionOtp && (
                          <div className="alert alert-warning" style={{ padding: '0.65rem 0.85rem', fontSize: '0.9rem' }}>
                            <strong>{t('आपका गोपनीय 6-अंकीय सेवा पूर्णता OTP:', 'Your 6-Digit Service Completion OTP:')}</strong>{' '}
                            <span style={{ fontSize: '1.15rem', fontWeight: 800, letterSpacing: '0.08em' }}>
                              {activeCompletionOtp}
                            </span>
                            <div style={{ fontSize: '0.8rem', marginTop: '0.2rem' }}>
                              {t(
                                'यह OTP केवल सेवा पूरी होने पर ही साझा या दर्ज करें।',
                                'Share or submit this OTP only after the healthcare provider has completed the service.'
                              )}
                            </div>
                          </div>
                        )}

                        {canSubmitUtr && PILOT_UPI_ID && (
                          <div
                            className="alert alert-info"
                            style={{ padding: '0.9rem', marginBottom: '0.85rem' }}
                          >
                            <strong>{t('सीमित पायलट UPI भुगतान', 'Limited Pilot UPI Payment')}</strong>
                            <p style={{ margin: '0.45rem 0' }}>
                              {t('प्राप्तकर्ता की UPI ID: ', 'Recipient UPI ID: ')}
                              <strong>{PILOT_UPI_ID}</strong>
                            </p>
                            <a
                              className="btn btn-primary"
                              style={{ display: 'inline-flex', textDecoration: 'none' }}
                              href={`upi://pay?pa=${encodeURIComponent(PILOT_UPI_ID)}&pn=${encodeURIComponent('NityaAyu Healthcare')}&am=${(b.grossTotalAmountPaise / 100).toFixed(2)}&cu=INR&tn=${encodeURIComponent(`NityaAyu booking ${b.id}`)}`}
                            >
                              {t('UPI ऐप से भुगतान करें', 'Pay using UPI app')}
                            </a>
                            <small style={{ display: 'block', marginTop: '0.55rem' }}>
                              {t(
                                'यह सीमित पायलट के लिए व्यक्तिगत UPI खाता है, मर्चेंट खाता नहीं। भुगतान से पहले UPI ऐप में प्राप्तकर्ता का नाम और राशि जाँचें। भुगतान अपने-आप सत्यापित नहीं होगा; भुगतान के बाद UTR नीचे जमा करें।',
                                'This is a personal UPI account for a limited pilot, not a merchant account. Check the beneficiary name and amount in your UPI app before paying. Payment is not verified automatically; submit the UTR below after paying.'
                              )}
                            </small>
                          </div>
                        )}

                        {canSubmitUtr && (
                          <button
                            type="button"
                            className="btn btn-primary"
                            onClick={() => setPaymentDialogBooking(b)}
                            style={{ width: '100%', marginBottom: '0.85rem' }}
                          >
                            {t('भुगतान विंडो खोलें', 'Open Payment Window')} ({formatPaiseToInr(b.grossTotalAmountPaise)})
                          </button>
                        )}

                        {canConfirmCompletion && (
                          <div
                            style={{
                              backgroundColor: 'var(--nitya-gold-soft)',
                              padding: '0.9rem',
                              borderRadius: 'var(--radius-sm)',
                              marginBottom: '0.85rem',
                            }}
                          >
                            <label htmlFor={`otp-${b.id}`} className="form-label" style={{ fontSize: '0.88rem' }}>
                              {t(
                                'सेवा पूर्णता की पुष्टि करें (6-अंकीय OTP वैकल्पिक या प्रत्यक्ष पुष्टि)',
                                'Confirm Service Completion (6-Digit OTP or Direct Patient Confirmation)'
                              )}
                            </label>
                            <div style={{ display: 'flex', gap: '0.5rem' }}>
                              <input
                                id={`otp-${b.id}`}
                                type="text"
                                maxLength={6}
                                className="form-input"
                                value={otpInputs[b.id] || ''}
                                onChange={(e) =>
                                  setOtpInputs((prev) => ({
                                    ...prev,
                                    [b.id]: e.target.value.replace(/[^0-9]/g, ''),
                                  }))
                                }
                                placeholder="6-digit OTP"
                              />
                              <button
                                type="button"
                                className="btn btn-primary"
                                disabled={busyBookingId === b.id}
                                onClick={() => void handleConfirmCompletion(b)}
                              >
                                {t('पुष्टि करें', 'Confirm')}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>

                      {canCancel && (
                        <div>
                          <button
                            type="button"
                            className="btn btn-outline"
                            style={{ width: '100%', color: 'var(--nitya-emergency-coral)', borderColor: 'var(--nitya-emergency-coral)' }}
                            disabled={busyBookingId === b.id}
                            onClick={() => void handleCancelMarketplaceBooking(b.id)}
                          >
                            {t('बुकिंग रद्द करें (Cancel Booking)', 'Cancel Booking')}
                          </button>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* Section 2: Home-Care Shift Bookings */}
          <section>
            <h2 style={{ fontSize: '1.3rem', marginBottom: '0.85rem' }}>
              {t(
                `2. होम-केयर नर्सिंग एवं GDA शिफ्ट बुकिंग (${homeCareBookings.length})`,
                `2. Clinical Home-Care Nursing & GDA Shift Bookings (${homeCareBookings.length})`
              )}
            </h2>

            {homeCareBookings.length === 0 ? (
              <div className="card">
                <p style={{ color: 'var(--nitya-text-secondary)', margin: '0 0 1rem' }}>
                  {t(
                    'अभी आपकी कोई होम-केयर शिफ्ट बुकिंग दर्ज नहीं है।',
                    'You have no home-care shift bookings yet.'
                  )}
                </p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => onNavigate({ page: 'HOME_CARE' })}
                >
                  {t('होम-केयर शिफ्ट बुक करें', 'Book Home-Care Shift')}
                </button>
              </div>
            ) : (
              <div className="grid-2">
                {homeCareBookings.map((hc) => (
                  <article key={hc.id} className="card">
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.6rem' }}>
                        <span className="badge badge-verified">{hc.bookingReference}</span>
                        <span className="badge badge-gold">{hc.statusLabel || hc.status}</span>
                      </div>
                      <h3 style={{ fontSize: '1.15rem', marginBottom: '0.3rem' }}>
                        {hc.serviceTypeLabel} — {hc.shiftTypeLabel}
                      </h3>
                      <p style={{ fontSize: '0.9rem', color: 'var(--nitya-text-secondary)' }}>
                        <strong>{t('तिथि:', 'Date:')}</strong> {hc.serviceDate} ({hc.shiftDisplay.startTime} – {hc.shiftDisplay.endTime})
                        <br />
                        <strong>{t('पता:', 'Address:')}</strong> {hc.address.line}, {hc.address.city} ({hc.address.pincode})
                      </p>
                      <div style={{ marginBottom: '0.75rem' }}>
                        <GoogleMapEmbedCard
                          query={`${hc.address.line}, ${hc.address.city}, ${hc.address.state || 'Rajasthan'} ${hc.address.pincode}`}
                          titleHi="होम-केयर सेवा पते का मैप एवं रास्ता"
                          titleEn="Home-Care Address Map & Directions"
                          height={180}
                          collapsible={true}
                          defaultExpanded={false}
                        />
                      </div>
                    </div>
                    {hc.isCancellable && (
                      <button
                        type="button"
                        className="btn btn-outline"
                        style={{ color: 'var(--nitya-emergency-coral)', borderColor: 'var(--nitya-emergency-coral)' }}
                        disabled={busyBookingId === hc.id}
                        onClick={() => void handleCancelHomeCareBooking(hc.id)}
                      >
                        {t('शिफ्ट रद्द करें (Cancel Shift)', 'Cancel Shift')}
                      </button>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>
        </>
      )}
     {paymentDialogBooking && (
      <div
        role="presentation"
        onClick={(event) => {
          if (event.target === event.currentTarget && busyBookingId !== paymentDialogBooking.id) setPaymentDialogBooking(null);
        }}
        style={{
          position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(0,0,0,0.55)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem',
        }}
      >
        <section
          role="dialog"
          aria-modal="true"
          aria-labelledby="existing-booking-payment-title"
          className="card"
          style={{ width: 'min(100%, 32rem)', maxHeight: '90vh', overflowY: 'auto', padding: '1.25rem' }}
        >
          <h2 id="existing-booking-payment-title">{t('बुकिंग का भुगतान', 'Booking Payment')}</h2>
          <p><strong>{t('बुकिंग:', 'Booking:')}</strong> {paymentDialogBooking.id}</p>
          <p style={{ fontSize: '1.2rem', fontWeight: 800 }}>
            {t('कुल देय राशि:', 'Total Payable:')} {formatPaiseToInr(paymentDialogBooking.grossTotalAmountPaise)}
          </p>
          <div className="alert alert-warning" role="note">
            {t(
              'भुगतान केवल AYUVDWAR द्वारा आधिकारिक रूप से साझा किए गए UPI/बैंक विवरण पर करें। इस विंडो में अभी QR/UPI ID कॉन्फ़िगर नहीं है। किसी व्यक्तिगत खाते में पैसे न भेजें।',
              'AYUVDWAR payment instructions are not available yet. Please wait; do not transfer money or submit a UTR.'
            )}
          </div>
          <label htmlFor="existing-booking-utr" className="form-label">
            {t('भुगतान के बाद UTR / बैंक ट्रांजैक्शन ID', 'UTR / Bank Transaction ID after payment')}
          </label>
          <input
            id="existing-booking-utr"
            type="text"
            className="form-input"
            disabled
            value={utrInputs[paymentDialogBooking.id] || ''}
            maxLength={64}
            onChange={(event) => setUtrInputs((prev) => ({ ...prev, [paymentDialogBooking.id]: event.target.value }))}
            placeholder="UTR1234567890"
          />
          <p style={{ fontSize: '0.82rem', color: 'var(--nitya-text-secondary)' }}>
            {t(
              'कृपया भुगतान करने से पहले आयुव्द्वार के आधिकारिक भुगतान निर्देशों की प्रतीक्षा करें।',
              'Please wait for official AYUVDWAR payment instructions before making any payment.'
            )}
          </p>
          <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-outline"
              disabled={busyBookingId === paymentDialogBooking.id}
              onClick={() => setPaymentDialogBooking(null)}
            >
              {t('बाद में करें', 'Pay Later')}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled
              onClick={() => void handleSubmitUtr(paymentDialogBooking)}
            >
              {t('अभी उपलब्ध नहीं', 'Not available yet')}
            </button>
          </div>
        </section>
      </div>
    )}
    </div>
  );
};