import React, { useCallback, useEffect, useState } from 'react';
import { ApiClientError } from '../api/client';
import { marketplaceApi } from '../api/marketplace.api';
import { openCashfreeSandboxCheckout } from '../api/cashfree-checkout';
import { patientApi } from '../api/patient.api';
import type {
  HomeCareBookingRecord,
  MarketplaceBookingRecord,
} from '../api/types';
import type { AppPageRoute } from '../components/Navbar';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { formatPaiseToInr } from '../i18n/translations';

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

  // Manual UTR submission inputs keyed by bookingId
  const [utrInputs, setUtrInputs] = useState<Record<string, string>>({});
  const [otpInputs, setOtpInputs] = useState<Record<string, string>>({});
  const [busyBookingId, setBusyBookingId] = useState<string | null>(null);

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

  const handleCashfreeCheckout = async (booking: MarketplaceBookingRecord) => {
    setBusyBookingId(booking.id);
    setErrorMsg(null);
    setActionSuccess(null);
    try {
      const checkout = await marketplaceApi.createCashfreeCheckoutOrder(booking.id);
      if (
        checkout.environment !== 'test' ||
        !checkout.orderId ||
        !checkout.paymentSessionId
      ) {
        throw new Error('AYUVDWAR did not return a valid Cashfree Sandbox checkout session.');
      }

      // Cashfree's popup callback is not payment proof. Always poll AYUVDWAR's
      // authenticated booking API for the server/webhook-confirmed state.
      await openCashfreeSandboxCheckout(checkout.paymentSessionId);
      for (let attempt = 0; attempt < 8; attempt += 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 1250));
        const latest = await marketplaceApi.listPatientBookings();
        setMarketplaceBookings(latest);
        const updated = latest.find((item) => item.id === booking.id);
        if (updated?.paymentStatus === 'PAID_VERIFIED') {
          setActionSuccess(
            t(
              'Cashfree भुगतान AYUVDWAR सर्वर द्वारा सत्यापित हो गया है। आपकी बुकिंग कन्फर्म है।',
              'Cashfree payment verified by AYUVDWAR. Your booking is confirmed.'
            )
          );
          return;
        }
        if (updated?.paymentStatus === 'REFUND_PENDING') {
          setActionSuccess(
            t(
              'पेमेंट प्राप्त हुआ, लेकिन बुकिंग समाप्त थी। रिफंड समीक्षा लंबित है।',
              'Payment was received after the booking ended. A refund review is pending.'
            )
          );
          return;
        }
      }
      setActionSuccess(
        t(
          'पेमेंट का अंतिम स्टेटस अभी अपडेट नहीं हुआ है। कुछ देर बाद रीफ़्रेश करें; दोबारा भुगतान न करें।',
          'Final payment status has not updated yet. Refresh shortly; do not make another payment.'
        )
      );
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      } else if (err instanceof Error) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg(t('Cashfree checkout शुरू नहीं हो सका।', 'Could not start Cashfree checkout.'));
      }
    } finally {
      setBusyBookingId(null);
      await loadAllBookings();
    }
  };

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
                    <article key={b.id} className="card">
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.45rem', marginBottom: '0.75rem' }}>
                          <span className="badge badge-gold">{b.bookingStatus}</span>
                          <span
                            className={`badge ${
                              b.paymentStatus === 'PAID_VERIFIED' || b.paymentStatus === 'CAPTURED_VERIFIED'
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
                        </p>

                        {b.latestPayment && (b.latestPayment.externalReferenceUtr || b.latestPayment.gatewayPaymentId) && (
                          <div className="alert alert-info" style={{ padding: '0.65rem 0.85rem', fontSize: '0.86rem' }}>
                            <strong>
                              {b.latestPayment.gatewayPaymentId
                                ? t('Cashfree पेमेंट संदर्भ:', 'Cashfree Payment Reference:')
                                : t('जमा किया गया UTR:', 'Submitted Manual UTR:')}
                            </strong>{' '}
                            {b.latestPayment.gatewayPaymentId || b.latestPayment.externalReferenceUtr}
                            <br />
                            <strong>{t('सत्यापन स्थिति:', 'Payment Verification Status:')}</strong>{' '}
                            {b.latestPayment.verificationStatus}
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

                        {canSubmitUtr && (
                          <div
                            style={{
                              backgroundColor: 'var(--nitya-soft-sage)',
                              padding: '0.9rem',
                              borderRadius: 'var(--radius-sm)',
                              marginBottom: '0.85rem',
                            }}
                          >
                            <button
                              type="button"
                              className="btn btn-primary"
                              style={{ width: '100%', marginBottom: '0.75rem' }}
                              disabled={busyBookingId === b.id}
                              onClick={() => void handleCashfreeCheckout(b)}
                            >
                              {busyBookingId === b.id
                                ? t('सुरक्षित पेमेंट तैयार हो रहा है…', 'Preparing secure checkout…')
                                : t('Cashfree से सुरक्षित भुगतान करें', 'Pay securely with Cashfree')}
                            </button>
                            <small style={{ color: 'var(--nitya-text-secondary)', display: 'block', marginBottom: '0.55rem' }}>
                              {t(
                                'UPI, कार्ड और नेट बैंकिंग उपलब्ध विकल्पों में से चुनें। मैनुअल UTR नीचे वैकल्पिक तरीका है।',
                                'Choose from available UPI, card and net-banking options. Manual UTR remains as a fallback below.'
                              )}
                            </small>
                            <label htmlFor={`utr-${b.id}`} className="form-label" style={{ fontSize: '0.88rem' }}>
                              {t(
                                `मैनुअल UPI / बैंक UTR संदर्भ जमा करें (${formatPaiseToInr(b.grossTotalAmountPaise)})`,
                                `Submit Manual UPI / Bank UTR Reference (${formatPaiseToInr(b.grossTotalAmountPaise)})`
                              )}
                            </label>
                            <div style={{ display: 'flex', gap: '0.5rem' }}>
                              <input
                                id={`utr-${b.id}`}
                                type="text"
                                className="form-input"
                                value={utrInputs[b.id] || ''}
                                onChange={(e) =>
                                  setUtrInputs((prev) => ({ ...prev, [b.id]: e.target.value }))
                                }
                                placeholder="UTR1234567890"
                              />
                              <button
                                type="button"
                                className="btn btn-primary"
                                disabled={busyBookingId === b.id}
                                onClick={() => void handleSubmitUtr(b)}
                              >
                                {t('UTR जमा करें', 'Submit UTR')}
                              </button>
                            </div>
                            <small style={{ color: 'var(--nitya-text-secondary)', display: 'block', marginTop: '0.35rem' }}>
                              {t(
                                'नोट: UTR जमा करने के बाद स्थिति PAYMENT_SUBMITTED_AWAITING_VERIFICATION रहेगी जब तक वित्त एडमिन सत्यापित न करे।',
                                'Note: Submitting UTR sets status to PAYMENT_SUBMITTED_AWAITING_VERIFICATION until verified by Finance Admin.'
                              )}
                            </small>
                          </div>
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
    </div>
  );
};
