import React, { useCallback, useEffect, useState } from 'react';
import { ApiClientError } from '../api/client';
import { marketplaceApi } from '../api/marketplace.api';
import { patientApi } from '../api/patient.api';
import { patientNotificationsApi, type PatientNotificationRecord } from '../api/patientNotifications.api';
import { PatientCollectorTrackingPanel } from '../components/PatientCollectorTrackingPanel';
import type {
  HomeCareBookingRecord,
  MarketplaceBookingRecord,
} from '../api/types';
import type { AppPageRoute } from '../components/Navbar';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { formatPaiseToInr } from '../i18n/translations';

const AYUVDWAR_COLLECTION_UPI_VPA = '9314410801-2@ybl';

interface MyBookingsPageProps {
  onNavigate: (route: AppPageRoute) => void;
  initialBookingId?: string;
}

const BOOKING_STATUS_LABELS: Record<string, [string, string]> = {
  PENDING_PAYMENT: ['भुगतान बाकी', 'Payment required'],
  PAYMENT_SUBMITTED_AWAITING_VERIFICATION: ['भुगतान की जाँच हो रही है', 'Payment being checked'],
  CONFIRMED: ['बुकिंग पक्की हो गई', 'Booking confirmed'],
  PARTNER_ACCEPTED: ['पार्टनर ने बुकिंग स्वीकार की', 'Accepted by provider'],
  IN_PROGRESS: ['सेवा जारी है', 'Service in progress'],
  SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION: ['सेवा पूरी — आपकी पुष्टि बाकी', 'Service complete — your confirmation needed'],
  COMPLETED: ['सेवा पूरी हो गई', 'Service completed'],
  CANCELLED_BY_PATIENT: ['आपने बुकिंग रद्द की', 'Cancelled by you'],
  CANCELLED_BY_PARTNER: ['पार्टनर ने बुकिंग रद्द की', 'Cancelled by provider'],
  EXPIRED_UNPAID: ['समय पर भुगतान नहीं हुआ', 'Payment window expired'],
  REFUND_PENDING: ['रिफंड की प्रक्रिया शुरू है', 'Refund being processed'],
  REFUNDED: ['रिफंड पूरा हो गया', 'Refund completed'],
};

const PAYMENT_STATUS_LABELS: Record<string, [string, string]> = {
  UNPAID: ['भुगतान बाकी', 'Payment due'],
  PAYMENT_PENDING_VERIFICATION: ['भुगतान की जाँच हो रही है', 'Payment being checked'],
  PAID_VERIFIED: ['भुगतान की पुष्टि हो गई', 'Payment verified'],
  CAPTURED_VERIFIED: ['भुगतान की पुष्टि हो गई', 'Payment verified'],
  PAYMENT_FAILED: ['भुगतान सफल नहीं हुआ', 'Payment not successful'],
  PAYMENT_REJECTED: ['भुगतान की पुष्टि नहीं हो सकी', 'Payment could not be verified'],
  REFUND_PENDING: ['रिफंड की प्रक्रिया जारी है', 'Refund in progress'],
  REFUNDED: ['रिफंड पूरा हो गया', 'Refund completed'],
};

function getBookingStatusLabel(status: string, language: string): string {
  const labels = BOOKING_STATUS_LABELS[status];
  if (!labels) return language === 'HI' ? 'स्थिति अपडेट हो रही है' : language === 'EN' ? 'Status updating' : 'स्थिति अपडेट हो रही है (Status updating)';
  return language === 'HI' ? labels[0] : language === 'EN' ? labels[1] : `${labels[0]} (${labels[1]})`;
}

function getPaymentStatusLabel(status: string, language: string): string {
  const labels = PAYMENT_STATUS_LABELS[status];
  if (!labels) return language === 'HI' ? 'भुगतान की स्थिति अपडेट हो रही है' : language === 'EN' ? 'Payment status updating' : 'भुगतान की स्थिति अपडेट हो रही है (Payment status updating)';
  return language === 'HI' ? labels[0] : language === 'EN' ? labels[1] : `${labels[0]} (${labels[1]})`;
}

function getFriendlyError(err: unknown, hindi: boolean): string {
  if (err instanceof ApiClientError) {
    if (err.isNetworkError || err.statusCode === 0) {
      return hindi ? 'इंटरनेट कनेक्शन जाँचें और फिर प्रयास करें।' : 'Please check your internet connection and try again.';
    }
    if (err.statusCode === 401) return hindi ? 'आपका सत्र समाप्त हो गया है। कृपया दोबारा लॉगिन करें।' : 'Your session has expired. Please sign in again.';
    if (err.statusCode === 403) return hindi ? 'इस काम की अनुमति उपलब्ध नहीं है। सहायता के लिए संपर्क करें।' : 'You do not have permission to do this. Please contact support.';
    if (err.statusCode === 409) return hindi ? 'यह बुकिंग अभी इस काम के लिए उपलब्ध नहीं है। स्थिति ताज़ा करके देखें।' : 'This booking is not ready for that action. Refresh and check its status.';
    if (err.statusCode === 422 || err.statusCode === 400) return hindi ? 'दी गई जानकारी जाँचें और दोबारा प्रयास करें।' : 'Please check the information and try again.';
    if (err.statusCode === 429) return hindi ? 'अभी बहुत सारे अनुरोध आ रहे हैं। थोड़ी देर बाद फिर प्रयास करें।' : 'There are too many requests right now. Please try again shortly.';
    if (err.statusCode >= 500) return hindi ? 'सेवा अभी अस्थायी रूप से उपलब्ध नहीं है। आपका डेटा सुरक्षित है; थोड़ी देर बाद प्रयास करें।' : 'The service is temporarily unavailable. Your information is safe; please try again shortly.';
  }
  return hindi ? 'अभी यह काम पूरा नहीं हो सका। कृपया फिर प्रयास करें।' : 'We could not complete that action. Please try again.';
}

export const MyBookingsPage: React.FC<MyBookingsPageProps> = ({ onNavigate, initialBookingId }) => {
  const { user } = useAuth();
  const { t, language } = useLanguage();

  const [marketplaceBookings, setMarketplaceBookings] = useState<MarketplaceBookingRecord[]>([]);
  const [homeCareBookings, setHomeCareBookings] = useState<HomeCareBookingRecord[]>([]);
  const [notifications, setNotifications] = useState<PatientNotificationRecord[]>([]);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  // Manual UTR submission inputs keyed by bookingId
  const [utrInputs, setUtrInputs] = useState<Record<string, string>>({});
  const [otpInputs, setOtpInputs] = useState<Record<string, string>>({});
  const [busyBookingId, setBusyBookingId] = useState<string | null>(null);
  const [selectedPaymentBooking, setSelectedPaymentBooking] = useState<MarketplaceBookingRecord | null>(null);

  useEffect(() => {
    if (!initialBookingId || isLoading) return;
    const timer = window.setTimeout(() => document.getElementById(`marketplace-booking-${initialBookingId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 100);
    return () => window.clearTimeout(timer);
  }, [initialBookingId, isLoading, marketplaceBookings]);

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
      try {
        const inbox = await patientNotificationsApi.list(15);
        setNotifications(inbox.items);
        setUnreadNotifications(inbox.unreadCount);
      } catch {
        // Booking access remains available if the optional notification inbox is temporarily unavailable.
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(getFriendlyError(err, language !== 'EN'));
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

  const handleSubmitUtr = async (booking: MarketplaceBookingRecord): Promise<boolean> => {
    const rawUtr = (utrInputs[booking.id] || '').trim().toUpperCase();
    if (!/^[A-Z0-9\-_]{6,64}$/.test(rawUtr)) {
      setErrorMsg(
        t(
          'कृपया अपने UPI ऐप में दिख रहा सही भुगतान संदर्भ नंबर दर्ज करें।',
          'Please enter the payment reference number shown by your UPI app.'
        )
      );
      return false;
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
          `आपका भुगतान संदर्भ (${rawUtr}) जमा हो गया है। भुगतान की पुष्टि होने के बाद बुकिंग आगे बढ़ेगी।`,
          `Your payment reference (${rawUtr}) has been submitted. The booking will proceed after payment verification.`
        )
      );
      await loadAllBookings();
      return true;
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(getFriendlyError(err, language !== 'EN'));
      } else {
        setErrorMsg(t('भुगतान संदर्भ जमा नहीं हो सका। फिर प्रयास करें।', 'Could not submit the payment reference. Please try again.'));
      }
      return false;
    } finally {
      setBusyBookingId(null);
    }
  };

  const handleConfirmCompletion = async (booking: MarketplaceBookingRecord) => {
    const rawOtp = (otpInputs[booking.id] || '').trim();
    if (rawOtp && !/^[0-9]{6}$/.test(rawOtp)) {
      setErrorMsg(
        t(
          'कृपया 6 अंकों का सही पुष्टि कोड दर्ज करें।',
          'Please enter the correct 6-digit confirmation code.'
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
        setErrorMsg(getFriendlyError(err, language !== 'EN'));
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
        t('आपकी बुकिंग रद्द कर दी गई है।', 'Your booking has been cancelled.')
      );
      await loadAllBookings();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(getFriendlyError(err, language !== 'EN'));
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
        setErrorMsg(getFriendlyError(err, language !== 'EN'));
      }
    } finally {
      setBusyBookingId(null);
    }
  };

  const handleMarkNotificationRead = async (notificationId: string) => {
    try {
      const result = await patientNotificationsApi.markRead(notificationId);
      if (result.updated) {
        setNotifications((items) => items.map((item) => item.id === notificationId ? { ...item, readAt: new Date().toISOString() } : item));
        setUnreadNotifications((count) => Math.max(0, count - 1));
      }
    } catch {
      setErrorMsg(t('सूचना अपडेट नहीं हो सकी। फिर प्रयास करें।', 'Could not update the notification. Please try again.'));
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    try {
      await patientNotificationsApi.markAllRead();
      setNotifications((items) => items.map((item) => ({ ...item, readAt: item.readAt ?? new Date().toISOString() })));
      setUnreadNotifications(0);
    } catch {
      setErrorMsg(t('सूचनाएँ अपडेट नहीं हो सकीं। फिर प्रयास करें।', 'Could not update notifications. Please try again.'));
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
              {t('मेरी बुकिंग, भुगतान और सेवा की पुष्टि', 'My Bookings, Payments & Service Confirmation')}
            </h1>
            <span style={{ fontSize: '0.88rem', color: 'var(--nitya-text-secondary)' }}>
              {t(
                'अपनी बुकिंग, भुगतान और सेवा की स्थिति यहाँ देखें।',
                'View your booking, payment and service updates in one place.'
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


      {user?.role === 'PATIENT' && (
        <section className="card" aria-label={t('बुकिंग सूचनाएँ', 'Booking notifications')} style={{ marginBottom: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
            <h2 style={{ fontSize: '1.05rem', margin: 0 }}>
              {t('बुकिंग अपडेट', 'Booking updates')} {unreadNotifications > 0 ? '(' + unreadNotifications + ')' : ''}
            </h2>
            {unreadNotifications > 0 && (
              <button type="button" className="btn btn-outline" onClick={() => void handleMarkAllNotificationsRead()}>
                {t('सभी पढ़ें', 'Mark all read')}
              </button>
            )}
          </div>
          {notifications.length === 0 ? (
            <p style={{ color: 'var(--nitya-text-secondary)', marginBottom: 0 }}>
              {t('अभी कोई नया अपडेट नहीं है। आपकी बुकिंग की स्थिति यहाँ दिखाई देगी।', 'No new updates yet. Your booking progress will appear here.')}
            </p>
          ) : (
            <div style={{ display: 'grid', gap: '0.65rem', marginTop: '0.75rem' }}>
              {notifications.map((item) => (
                <article key={item.id} style={{ padding: '0.75rem', borderRadius: '0.65rem', border: '1px solid var(--nitya-border)', background: item.readAt ? 'transparent' : 'var(--nitya-soft-sage)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem', alignItems: 'flex-start' }}>
                    <div>
                      <strong>{language === 'EN' ? item.titleEn : item.titleHi}</strong>
                      <p style={{ margin: '0.25rem 0', color: 'var(--nitya-text-secondary)' }}>{language === 'EN' ? item.bodyEn : item.bodyHi}</p>
                      <small style={{ color: 'var(--nitya-text-muted)' }}>{new Date(item.createdAt).toLocaleString(language === 'EN' ? 'en-IN' : 'hi-IN')}</small>
                    </div>
                    {!item.readAt && (
                      <button type="button" className="btn btn-outline" onClick={() => void handleMarkNotificationRead(item.id)}>
                        {t('पढ़ लिया', 'Read')}
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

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

          {/* Section 1: Marketplace Bookings */}
          <section style={{ marginBottom: '2.5rem' }}>
            <h2 style={{ fontSize: '1.3rem', marginBottom: '0.85rem' }}>
              {t(
                `डॉक्टर, लैब एवं फार्मेसी बुकिंग (${marketplaceBookings.length})`,
                `Doctor, Lab, Sample Collection & Pharmacy Bookings (${marketplaceBookings.length})`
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
                    'You have no bookings yet.'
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
                  const isLabWalkIn = b.partnerCategorySnapshot === 'LABORATORY' && b.deliveryMode === 'CLINIC_OR_FACILITY';
                  const canSubmitUtr = b.bookingStatus === 'PENDING_PAYMENT' && !isLabWalkIn;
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
                    <article id={`marketplace-booking-${b.id}`} key={b.id} className="card" style={initialBookingId === b.id ? { outline: '3px solid var(--nitya-emerald, #0e8b70)', outlineOffset: 3 } : undefined}>
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.45rem', marginBottom: '0.75rem' }}>
                          <span className="badge badge-gold">{getBookingStatusLabel(b.bookingStatus, language)}</span>
                          <span
                            className={`badge ${
                              b.paymentStatus === 'CAPTURED_VERIFIED'
                                ? 'badge-verified'
                                : 'badge-warning'
                            }`}
                          >
                            {t('भुगतान:', 'Payment:')} {getPaymentStatusLabel(b.paymentStatus, language)}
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
                        </p>

                        {b.latestPayment && (
                          <div className="alert alert-info" style={{ padding: '0.65rem 0.85rem', fontSize: '0.86rem' }}>
                            <strong>{t('जमा किया गया भुगतान संदर्भ:', 'Payment reference submitted:')}</strong>{' '}
                            {b.latestPayment.externalReferenceUtr}
                            <br />
                            <strong>{t('सत्यापन स्थिति:', 'Payment review status:')}</strong>{' '}
                            {b.latestPayment.verificationStatus === 'PENDING' ? t('जाँच बाकी', 'Under review') : b.latestPayment.verificationStatus === 'VERIFIED' ? t('पुष्टि हो गई', 'Verified') : b.latestPayment.verificationStatus === 'REJECTED' ? t('पुष्टि नहीं हुई', 'Not verified') : t('स्थिति अपडेट हो रही है', 'Status updating')}
                          </div>
                        )}

                        {isServiceInProgress && (
                          <div className="alert alert-info" style={{ padding: '0.65rem 0.85rem', fontSize: '0.86rem' }}>
                            {t(
                              'आपकी सेवा जारी है। प्रदाता के सेवा पूरी करने के बाद पुष्टि का विकल्प दिखाई देगा।',
                              'Your service is in progress. You can confirm it after the provider marks it complete.'
                            )}
                          </div>
                        )}

                        {activeCompletionOtp && (
                          <div className="alert alert-warning" style={{ padding: '0.65rem 0.85rem', fontSize: '0.9rem' }}>
                            <strong>{t('सेवा पूरी होने की पुष्टि का कोड:', 'Service confirmation code:')}</strong>{' '}
                            <span style={{ fontSize: '1.15rem', fontWeight: 800, letterSpacing: '0.08em' }}>
                              {activeCompletionOtp}
                            </span>
                            <div style={{ fontSize: '0.8rem', marginTop: '0.2rem' }}>
                              {t(
                                'यह कोड केवल सेवा पूरी होने के बाद ही साझा या दर्ज करें।',
                                'Share or enter this code only after the healthcare provider has completed the service.'
                              )}
                            </div>
                          </div>
                        )}

                        {canSubmitUtr && (
                          <button
                            type="button"
                            className="btn btn-primary"
                            style={{ width: '100%', marginBottom: '0.85rem' }}
                            onClick={() => setSelectedPaymentBooking(b)}
                          >
                            {t('भुगतान करें', 'Make payment')}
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
                                'सेवा पूरी होने की पुष्टि करें (6 अंकों का कोड या सीधे पुष्टि)',
                                'Confirm service completion (6-digit code or direct confirmation)'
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
                                placeholder="6-digit confirmation code"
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

                      {b.deliveryMode === 'SAMPLE_PICKUP' && (
                        <PatientCollectorTrackingPanel bookingId={b.id} />
                      )}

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
      {selectedPaymentBooking && (
        <div
          role="presentation"
          onClick={(event) => { if (event.target === event.currentTarget && busyBookingId !== selectedPaymentBooking.id) setSelectedPaymentBooking(null); }}
          style={{ position: 'fixed', inset: 0, zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem', background: 'rgba(0,0,0,.58)' }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="payment-dialog-title"
            className="card"
            style={{ width: 'min(100%, 480px)', maxHeight: '90vh', overflowY: 'auto', background: 'var(--nitya-surface, #fff)', boxShadow: '0 18px 55px rgba(0,0,0,.28)' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem' }}>
              <h2 id="payment-dialog-title" style={{ margin: 0, fontSize: '1.2rem' }}>{t('भुगतान पूरा करें', 'Complete payment')}</h2>
              <button type="button" className="btn btn-outline" aria-label={t('बंद करें', 'Close')} disabled={busyBookingId === selectedPaymentBooking.id} onClick={() => setSelectedPaymentBooking(null)}>✕</button>
            </div>
            <p style={{ margin: '0.75rem 0' }}>
              <strong>{t('देय राशि:', 'Amount due:')} {formatPaiseToInr(selectedPaymentBooking.grossTotalAmountPaise)}</strong>
            </p>
            <p style={{ margin: '0.4rem 0' }}>{t('UPI ID:', 'UPI ID:')} <strong>{AYUVDWAR_COLLECTION_UPI_VPA}</strong></p>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
              <button type="button" className="btn btn-primary" onClick={() => {
                const upiUrl = new URL('upi://pay');
                upiUrl.searchParams.set('pa', AYUVDWAR_COLLECTION_UPI_VPA);
                upiUrl.searchParams.set('pn', 'AYUVDWAR');
                upiUrl.searchParams.set('am', (selectedPaymentBooking.grossTotalAmountPaise / 100).toFixed(2));
                upiUrl.searchParams.set('cu', 'INR');
                upiUrl.searchParams.set('tn', 'AYUVDWAR Healthcare Payment');
                window.location.href = upiUrl.toString();
              }}>{t('UPI ऐप खोलें', 'Open UPI app')}</button>
              <button type="button" className="btn btn-outline" onClick={() => {
                void navigator.clipboard?.writeText(AYUVDWAR_COLLECTION_UPI_VPA);
                setActionSuccess(t('UPI ID कॉपी करने का अनुरोध भेजा गया।', 'Copy request sent for UPI ID.'));
              }}>{t('UPI ID कॉपी करें', 'Copy UPI ID')}</button>
            </div>
            <label htmlFor="payment-reference-dialog" className="form-label">{t('UPI भुगतान के बाद भुगतान संदर्भ नंबर दर्ज करें', 'After paying in your UPI app, enter the payment reference number')}</label>
            <input
              id="payment-reference-dialog"
              type="text"
              className="form-input"
              value={utrInputs[selectedPaymentBooking.id] || ''}
              onChange={(event) => setUtrInputs((previous) => ({ ...previous, [selectedPaymentBooking.id]: event.target.value }))}
              placeholder={t('उदाहरण: 123456789012', 'Example: 123456789012')}
              autoComplete="off"
            />
            <p style={{ margin: '0.6rem 0', fontSize: '0.86rem', color: 'var(--nitya-text-secondary)' }}>
              {t('भुगतान संदर्भ जमा करने के बाद एडमिन बैंक में भुगतान जाँचेंगे। पुष्टि होने तक बुकिंग आगे नहीं बढ़ेगी।', 'After submission, our team will check the bank credit. Your booking will not proceed until payment is verified.')}
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-outline" disabled={busyBookingId === selectedPaymentBooking.id} onClick={() => setSelectedPaymentBooking(null)}>{t('बाद में', 'Cancel')}</button>
              <button type="button" className="btn btn-primary" disabled={busyBookingId === selectedPaymentBooking.id || !(utrInputs[selectedPaymentBooking.id] || '').trim()} onClick={async () => {
                const submitted = await handleSubmitUtr(selectedPaymentBooking);
                if (submitted) setSelectedPaymentBooking(null);
              }}>{busyBookingId === selectedPaymentBooking.id ? t('जमा हो रहा है…', 'Submitting…') : t('भुगतान संदर्भ जमा करें', 'Submit payment reference')}</button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
