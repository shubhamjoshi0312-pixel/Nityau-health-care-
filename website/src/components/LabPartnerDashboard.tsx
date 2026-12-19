import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { ApiClientError } from '../api/client';
import { partnerApi } from '../api/partner.api';
import { medicalRecordsApi, type LabPartnerDashboardOverviewResponse } from '../api/medicalRecords.api';
import type { MarketplacePartnerSummary, PartnerWorkspaceOverview } from '../api/types';
import { useLanguage } from '../context/LanguageContext';
import { formatPaiseToInr } from '../i18n/translations';
import './LabPartnerDashboard.css';

const PartnerMedicalRecordsSection = lazy(() => import('../components/PartnerMedicalRecordsSection').then((m) => ({ default: m.PartnerMedicalRecordsSection })));
const LabMasterTestLibrarySection = lazy(() => import('../components/LabMasterTestLibrarySection').then((m) => ({ default: m.LabMasterTestLibrarySection })));

type LabTab = 'bookings' | 'services' | 'slots' | 'earnings';
interface Props {
  profile: MarketplacePartnerSummary;
  workspace: PartnerWorkspaceOverview;
  onRefresh: () => Promise<void>;
}

const money = (paise?: number) => formatPaiseToInr(Number(paise || 0));
const statusLabel = (value: string) => {
  const labels: Record<string, string> = {
    PENDING_VERIFICATION: 'Verification pending',
    VERIFIED: 'Verified',
    REQUESTED: 'Requested',
    APPROVED_PROCESSING: 'Processing',
    SETTLED: 'Paid',
    FAILED: 'Failed',
  };
  return labels[value] || value.replaceAll('_', ' ');
};

export const LabPartnerDashboard: React.FC<Props> = ({ profile, workspace, onRefresh }) => {
  const { t } = useLanguage();
  const [tab, setTab] = useState<LabTab>('bookings');
  const [menuOpen, setMenuOpen] = useState(false);
  const [savingAvailability, setSavingAvailability] = useState(false);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [requestingPayout, setRequestingPayout] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [beneficiaryName, setBeneficiaryName] = useState(profile.displayName);
  const [upiId, setUpiId] = useState('');
  const [days, setDays] = useState<number[]>(workspace.weeklySchedule?.daysOfWeek || [1, 2, 3, 4, 5, 6]);
  const [startTime, setStartTime] = useState(workspace.weeklySchedule?.startTime || '08:00');
  const [endTime, setEndTime] = useState(workspace.weeklySchedule?.endTime || '18:00');
  const [capacity, setCapacity] = useState(workspace.weeklySchedule?.capacity || 1);
  const [payoutSummary, setPayoutSummary] = useState<Awaited<ReturnType<typeof medicalRecordsApi.listLabEligibleBookings>>['payoutSummary']>();
  const [labBookings, setLabBookings] = useState<LabPartnerDashboardOverviewResponse['items']>([]);
  const [respondingBookingId, setRespondingBookingId] = useState<string | null>(null);
  const [otpInputs, setOtpInputs] = useState<Record<string, string>>({});
  const [collectorRoster, setCollectorRoster] = useState<Awaited<ReturnType<typeof medicalRecordsApi.listLabCollectorRoster>>>([]);
  const [collectorAssignments, setCollectorAssignments] = useState<Awaited<ReturnType<typeof medicalRecordsApi.listLabCollectorAssignments>>>([]);
  const [selectedCollectorByBooking, setSelectedCollectorByBooking] = useState<Record<string, string>>({});


  useEffect(() => {
    let active = true;
    const refreshLabWorkspace = () => {
      if (!active || document.visibilityState !== 'visible') return;
      void Promise.all([
        medicalRecordsApi.listLabEligibleBookings(),
        medicalRecordsApi.listLabCollectorRoster(),
        medicalRecordsApi.listLabCollectorAssignments(),
      ]).then(([data, roster, assignments]) => {
        if (active) {
          setPayoutSummary(data.payoutSummary);
          setLabBookings(data.items);
          setCollectorRoster(roster);
          setCollectorAssignments(assignments);
        }
      }).catch(() => {
        if (active) setPayoutSummary(undefined);
      });
    };
    refreshLabWorkspace();
    const interval = window.setInterval(refreshLabWorkspace, 30_000);
    window.addEventListener('focus', refreshLabWorkspace);
    document.addEventListener('visibilitychange', refreshLabWorkspace);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshLabWorkspace);
      document.removeEventListener('visibilitychange', refreshLabWorkspace);
    };
  }, [workspace.payoutRequests.length, workspace.settlements.length]);

  const tabs = useMemo(() => [
    { id: 'bookings' as const, hi: 'बुकिंग्स', en: 'Bookings', icon: '📋' },
    { id: 'services' as const, hi: 'मेरी सेवाएं', en: 'Services', icon: '🧪' },
    { id: 'slots' as const, hi: 'समय स्लॉट', en: 'Time Slots', icon: '🗓️' },
    { id: 'earnings' as const, hi: 'कमाई और पेआउट', en: 'Earnings & Payout', icon: '₹' },
  ], []);

  const chooseTab = (next: LabTab) => {
    setTab(next);
    setMenuOpen(false);
    setError('');
    setNotice('');
  };

  const toggleAccepting = async () => {
    setSavingAvailability(true); setError(''); setNotice('');
    try {
      await partnerApi.updateOwnProfile({ isAcceptingBookings: !profile.isAcceptingBookings });
      setNotice(!profile.isAcceptingBookings
        ? t('नई बुकिंग चालू कर दी गई हैं।', 'New bookings are now ON.')
        : t('नई बुकिंग रोक दी गई हैं। पहले से पुष्टि बुकिंग प्रभावित नहीं होंगी।', 'New bookings are paused. Existing confirmed bookings are unchanged.'));
      await onRefresh();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : t('बुकिंग स्थिति अपडेट नहीं हुई।', 'Could not update booking availability.'));
    } finally { setSavingAvailability(false); }
  };

  const saveSchedule = async (e: React.FormEvent) => {
    e.preventDefault(); setSavingSchedule(true); setError(''); setNotice('');
    if (!days.length) { setError(t('कम से कम एक दिन चुनें।', 'Select at least one day.')); setSavingSchedule(false); return; }
    if (endTime <= startTime) { setError(t('बंद होने का समय खुलने के समय के बाद होना चाहिए।', 'Closing time must be later than opening time.')); setSavingSchedule(false); return; }
    try {
      await partnerApi.saveWeeklySchedule({ daysOfWeek: days, startTime, endTime, slotMinutes: 30, capacity, timezone: 'Asia/Kolkata' });
      setNotice(t('साप्ताहिक समय-सारणी सेव हो गई। अगले 60 दिनों के उपलब्ध स्लॉट बनाए/अपडेट किए गए हैं।', 'Weekly schedule saved. Available slots have been generated for the next 60 days.'));
      await onRefresh();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : t('साप्ताहिक समय-सारणी सेव नहीं हुई।', 'Could not save weekly schedule.'));
    } finally { setSavingSchedule(false); }
  };

  const saveUpi = async (e: React.FormEvent) => {
    e.preventDefault(); setError(''); setNotice('');
    try {
      await partnerApi.createPayoutAccount({ payoutMethod: 'UPI_VPA', beneficiaryName: beneficiaryName.trim(), upiId: upiId.trim() });
      setUpiId('');
      setNotice(t('UPI ID सत्यापन के लिए जमा हो गई।', 'UPI ID submitted for verification.'));
      await onRefresh();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : t('UPI विवरण सेव नहीं हुए।', 'Could not save UPI details.'));
    }
  };

  const respondToBooking = async (bookingId: string, decision: 'ACCEPT' | 'REJECT') => {
    setRespondingBookingId(bookingId); setError(''); setNotice('');
    try {
      await partnerApi.respondToBooking(bookingId, {
        decision,
        ...(decision === 'REJECT' ? { rejectionReason: 'Lab capacity unavailable' } : {}),
      });
      setNotice(decision === 'ACCEPT' ? t('बुकिंग स्वीकार हो गई।', 'Booking accepted.') : t('बुकिंग अस्वीकार कर दी गई।', 'Booking rejected.'));
      await onRefresh();
      const refreshed = await medicalRecordsApi.listLabEligibleBookings();
      setLabBookings(refreshed.items);
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : t('बुकिंग अपडेट नहीं हुई।', 'Could not update booking.'));
    } finally { setRespondingBookingId(null); }
  };

  const refreshLabBookings = async () => {
    const [refreshed, assignments] = await Promise.all([
      medicalRecordsApi.listLabEligibleBookings(),
      medicalRecordsApi.listLabCollectorAssignments(),
    ]);
    setPayoutSummary(refreshed.payoutSummary);
    setLabBookings(refreshed.items);
    setCollectorAssignments(assignments);
    await onRefresh();
  };

  const assignCollector = async (bookingId: string) => {
    const staffMembershipId = selectedCollectorByBooking[bookingId];
    if (!staffMembershipId) {
      setError(t('पहले कलेक्टर चुनें।', 'Select a collector first.'));
      return;
    }
    setRespondingBookingId(bookingId); setError(''); setNotice('');
    try {
      await medicalRecordsApi.assignLabCollector(bookingId, staffMembershipId);
      setNotice(t('कलेक्टर नियुक्त हो गया। अब वह अपने PHLEBOTOMIST खाते में काम स्वीकार कर सकता है।', 'Collector assigned. They can now accept the job in their PHLEBOTOMIST account.'));
      await refreshLabBookings();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : t('कलेक्टर नियुक्त नहीं हो सका।', 'Could not assign collector.'));
    } finally { setRespondingBookingId(null); }
  };

  const startLabService = async (bookingId: string) => {
    setRespondingBookingId(bookingId); setError(''); setNotice('');
    try {
      await partnerApi.startService(bookingId);
      setNotice(t('सैंपल कलेक्शन कार्य शुरू हो गया।', 'Sample collection workflow started.'));
      await refreshLabBookings();
    } catch (e) { setError(e instanceof ApiClientError ? e.message : t('बुकिंग शुरू नहीं हुई।','Could not start booking.')); }
    finally { setRespondingBookingId(null); }
  };

  const completeLabService = async (bookingId: string) => {
    setRespondingBookingId(bookingId); setError(''); setNotice('');
    try {
      await partnerApi.completeService(bookingId);
      setNotice(t('रिपोर्ट तैयार है। अब मरीज से 6-अंकीय पुष्टि कोड लेकर बुकिंग पूरी करें।','Report is ready. Enter the patient’s 6-digit confirmation code to complete the booking.'));
      await refreshLabBookings();
    } catch (e) { setError(e instanceof ApiClientError ? e.message : t('बुकिंग पूर्णता अपडेट नहीं हुई।','Could not update booking completion.')); }
    finally { setRespondingBookingId(null); }
  };

  const confirmLabCompletion = async (bookingId: string) => {
    const otp = (otpInputs[bookingId] || '').trim();
    if (!/^[0-9]{6}$/.test(otp)) { setError(t('मरीज का 6-अंकीय कोड दर्ज करें।','Enter the patient’s 6-digit code.')); return; }
    setRespondingBookingId(bookingId); setError(''); setNotice('');
    try {
      await partnerApi.confirmCompletionWithOtp(bookingId, otp);
      setNotice(t('बुकिंग सफलतापूर्वक पूर्ण हो गई।','Booking completed successfully.'));
      setOtpInputs((old) => ({ ...old, [bookingId]: '' }));
      await refreshLabBookings();
    } catch (e) { setError(e instanceof ApiClientError ? e.message : t('पुष्टि कोड स्वीकार नहीं हुआ।','The confirmation code was not accepted.')); }
    finally { setRespondingBookingId(null); }
  };

  const requestPayout = async (accountId: string) => {
    setRequestingPayout(true); setError(''); setNotice('');
    try {
      await partnerApi.createPayoutRequest({ idempotencyKey: `lab-payout-${crypto.randomUUID()}`, payoutAccountId: accountId });
      setNotice(t('पेआउट अनुरोध जमा हो गया। भुगतान Owner द्वारा मैन्युअल UPI ट्रांसफर और सत्यापन के बाद होगा।', 'Payout request submitted. The owner will manually transfer and verify the payment.'));
      await onRefresh();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : t('पेआउट अनुरोध जमा नहीं हुआ।', 'Could not submit payout request.'));
    } finally { setRequestingPayout(false); }
  };

  const payoutHistory = payoutSummary?.recentPayoutRequests || workspace.payoutRequests.slice(0, 8).map((p: any) => ({
    id: String(p.id || ''),
    requestedAmountPaise: Number(p.requestedAmountPaise || p.amountPaise || 0),
    payoutStatus: String(p.payoutStatus || p.status || 'REQUESTED'),
    bankReferenceUtr: (p.bankReferenceUtr as string | null) || null,
    createdAt: String(p.createdAt || ''),
  }));

  return (
    <div className="lab-portal">
      <header className="lab-portal-header">
        <div className="lab-portal-brand">
          <button type="button" className="lab-hamburger" aria-label={t('मेन्यू खोलें','Open menu')} aria-expanded={menuOpen} onClick={() => setMenuOpen((v) => !v)}>☰</button>
          <div><p className="lab-kicker">AYUVDWAR • LAB PARTNER</p><h1>{profile.displayName}</h1><p>{t('प्रयोगशाला संचालन केंद्र', 'Laboratory Operations Portal')} · {t('KYC Verified', 'KYC Verified')}</p></div>
        </div>
        <div className="lab-accept-card">
          <div><strong>{t('नई बुकिंग स्वीकार कर रहे हैं', 'Accepting Bookings')}</strong><small>{profile.isAcceptingBookings ? t('नई बुकिंग चालू हैं', 'New bookings are ON') : t('नई बुकिंग बंद हैं', 'New bookings are OFF')}</small></div>
          <button type="button" className={`lab-switch ${profile.isAcceptingBookings ? 'is-on' : ''}`} role="switch" aria-checked={profile.isAcceptingBookings} disabled={savingAvailability} onClick={() => void toggleAccepting()}><span /></button>
        </div>
      </header>

      <nav className={`lab-tab-nav ${menuOpen ? 'is-open' : ''}`} aria-label="Laboratory navigation">
        {tabs.map((item) => <button key={item.id} type="button" className={tab === item.id ? 'active' : ''} onClick={() => chooseTab(item.id)}><span>{item.icon}</span>{t(item.hi,item.en)}</button>)}
      </nav>

      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {notice && <div className="alert alert-success" role="status">{notice}</div>}

      {tab === 'bookings' && (
        <section className="lab-tab-panel">
          <div className="lab-panel-heading"><div><h2>{t('मरीजों की बुकिंग', 'Patient Bookings')}</h2><p>{t('बुकिंग स्वीकार करें, सैंपल कलेक्टर और रिपोर्ट की स्थिति अपडेट करें।', 'Accept bookings, assign a sample collector, and update sample/report progress.')}</p></div><span className="lab-count">{workspace.bookings.length} {t('बुकिंग', 'bookings')}</span></div>
          <div className="lab-booking-queue">
            <div className="lab-booking-heading"><h3>{t('आने वाली बुकिंग्स','Incoming Bookings')}</h3><button type="button" className="btn btn-outline" onClick={() => void refreshLabBookings()}>{t('रीफ्रेश','Refresh')}</button></div>
            {labBookings.length === 0 ? <p>{t('अभी कोई पात्र लैब बुकिंग नहीं है।','No eligible lab bookings yet.')}</p> : labBookings.map((b) => <article className="lab-booking-card" key={b.bookingId}>
              <div><strong>{b.patientFullName}</strong><small>{b.patientMobile || t('फोन नंबर उपलब्ध नहीं','Phone number unavailable')} · {b.patientCode}</small></div>
              <div><strong>{b.serviceTitle}</strong><small>{new Date(b.startDateTime).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'})}</small></div>
              {b.serviceAddressLine && <p>{t('होम कलेक्शन पता:','Home collection address:')} {b.serviceAddressLine}</p>}
              <div className="lab-booking-actions">
                <span>{b.bookingStatus === 'CONFIRMED' ? t('नई बुकिंग','New booking') : b.bookingStatus === 'PARTNER_ACCEPTED' ? t('स्वीकृत','Accepted') : b.bookingStatus === 'IN_PROGRESS' ? t('काम जारी','In progress') : b.bookingStatus === 'SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION' ? t('मरीज की पुष्टि बाकी','Awaiting patient confirmation') : t('पूर्ण','Completed')}</span>
                {b.bookingStatus === 'CONFIRMED' && <><button type="button" className="btn btn-primary" disabled={respondingBookingId === b.bookingId} onClick={() => void respondToBooking(b.bookingId,'ACCEPT')}>{t('स्वीकार करें','Accept')}</button><button type="button" className="btn btn-outline" disabled={respondingBookingId === b.bookingId} onClick={() => void respondToBooking(b.bookingId,'REJECT')}>{t('अस्वीकार करें','Reject')}</button></>}
                {b.bookingStatus === 'PARTNER_ACCEPTED' && <button type="button" className="btn btn-primary" disabled={respondingBookingId === b.bookingId} onClick={() => void startLabService(b.bookingId)}>{t('सैंपल कलेक्शन शुरू करें','Start Sample Collection')}</button>}
                {b.bookingStatus === 'IN_PROGRESS' && b.uploadedReportCount > 0 && <button type="button" className="btn btn-primary" disabled={respondingBookingId === b.bookingId} onClick={() => void completeLabService(b.bookingId)}>{t('पूर्ण करें','Mark Completed')}</button>}
              </div>
              {b.deliveryMode === 'SAMPLE_PICKUP' && ['PARTNER_ACCEPTED', 'IN_PROGRESS'].includes(b.bookingStatus) && (
                <div className="lab-collector-assignment" style={{ marginTop: '0.7rem', padding: '0.75rem', border: '1px solid var(--nitya-border)', borderRadius: '10px' }}>
                  <strong>{t('होम कलेक्शन कलेक्टर', 'Home Collection Collector')}</strong>
                  {collectorAssignments.find((a) => a.bookingId === b.bookingId && !['DECLINED', 'CANCELLED', 'EXPIRED'].includes(a.status)) ? (
                    <p style={{ margin: '0.4rem 0 0' }}>
                      {collectorAssignments.find((a) => a.bookingId === b.bookingId && !['DECLINED', 'CANCELLED', 'EXPIRED'].includes(a.status))?.collectorName} · {collectorAssignments.find((a) => a.bookingId === b.bookingId && !['DECLINED', 'CANCELLED', 'EXPIRED'].includes(a.status))?.status.replaceAll('_', ' ')}
                    </p>
                  ) : collectorRoster.length > 0 ? (
                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.45rem' }}>
                      <select
                        aria-label={t('कलेक्टर चुनें', 'Select collector')}
                        value={selectedCollectorByBooking[b.bookingId] || ''}
                        onChange={(e) => setSelectedCollectorByBooking((old) => ({ ...old, [b.bookingId]: e.target.value }))}
                        style={{ minWidth: '180px', minHeight: '42px', padding: '0.45rem', borderRadius: '8px' }}
                      >
                        <option value="">{t('कलेक्टर चुनें', 'Choose collector')}</option>
                        {collectorRoster.map((person) => <option key={person.id} value={person.id}>{person.fullName}</option>)}
                      </select>
                      <button type="button" className="btn btn-primary" disabled={respondingBookingId === b.bookingId || !selectedCollectorByBooking[b.bookingId]} onClick={() => void assignCollector(b.bookingId)}>
                        {t('कलेक्टर नियुक्त करें', 'Assign collector')}
                      </button>
                    </div>
                  ) : (
                    <p style={{ margin: '0.4rem 0 0' }}>{t('अभी कोई स्वीकृत PHLEBOTOMIST कलेक्टर नहीं है। Admin से collector account enrollment और approval करवाएँ।', 'No approved PHLEBOTOMIST is available yet. Ask Admin to enroll and approve a collector account.')}</p>
                  )}
                </div>
              )}
              {b.bookingStatus === 'SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION' && <div className="lab-otp-row"><input type="text" inputMode="numeric" maxLength={6} value={otpInputs[b.bookingId] || ''} onChange={(e) => setOtpInputs((old) => ({ ...old, [b.bookingId]: e.target.value.replace(/[^0-9]/g, '').slice(0,6) }))} placeholder={t('मरीज का 6-अंकीय कोड','Patient 6-digit code')} /><button type="button" className="btn btn-primary" disabled={respondingBookingId === b.bookingId} onClick={() => void confirmLabCompletion(b.bookingId)}>{t('बुकिंग पूरी करें','Confirm Completion')}</button></div>}
            </article>)}
          </div>
          <Suspense fallback={<div className="card">{t('बुकिंग और रिपोर्ट पैनल लोड हो रहा है…','Loading bookings and reports…')}</div>}>
            <PartnerMedicalRecordsSection partnerCategory={profile.partnerCategory} isVerifiedApproved={profile.verificationStatus === 'VERIFIED_APPROVED'} />
          </Suspense>
        </section>
      )}

      {tab === 'services' && (
        <section className="lab-tab-panel">
          <div className="lab-panel-heading"><div><h2>{t('मेरी लैब सेवाएं', 'My Lab Services')}</h2><p>{t('कॉमन टेस्ट लाइब्रेरी से CBC, Thyroid Profile जैसे टेस्ट चुनें और अपना रेट सेट करें।', 'Choose tests such as CBC and Thyroid Profile from the master test library and set your rate.')}</p></div></div>
          <Suspense fallback={<div className="card">{t('टेस्ट लाइब्रेरी लोड हो रही है…','Loading test library…')}</div>}>
            <LabMasterTestLibrarySection isVerifiedApproved={profile.verificationStatus === 'VERIFIED_APPROVED'} onCatalogChanged={() => void onRefresh()} />
          </Suspense>
          <div className="card lab-existing-services"><h3>{t('आपकी सेवाएं', 'Your Services')}</h3>
            {workspace.services.length === 0 ? <p>{t('अभी कोई टेस्ट नहीं चुना गया है।','No tests selected yet.')}</p> : workspace.services.map((service) => <div className="lab-service-row" key={service.id}><div><strong>{service.title || service.serviceNameEn || service.serviceCode}</strong><small>{money(service.basePricePaise)} · {service.approvalStatus === 'APPROVED' ? t('स्वीकृत','Approved') : t('अनुमोदन लंबित','Approval pending')} · {service.isActive ? t('सक्रिय','Active') : t('रुकी हुई','Paused')}</small></div><span className={service.isActive ? 'lab-status-active' : 'lab-status-paused'}>{service.isActive ? t('Active','Active') : t('Paused','Paused')}</span></div>)}
          </div>
        </section>
      )}

      {tab === 'slots' && (
        <section className="lab-tab-panel">
          <div className="lab-panel-heading"><div><h2>{t('साप्ताहिक समय-सारणी', 'Weekly Schedule')}</h2><p>{t('एक बार समय सेट करें। सिस्टम 30 मिनट के स्लॉट अगले 60 दिनों के लिए बनाएगा।', 'Set your weekly hours once. The system generates 30-minute slots for the next 60 days.')}</p></div></div>
          <form className="card lab-schedule-form" onSubmit={saveSchedule}>
            <label>{t('काम के दिन', 'Working days')}</label>
            <div className="lab-weekdays">{[{n:0,h:'रवि',e:'Sun'},{n:1,h:'सोम',e:'Mon'},{n:2,h:'मंगल',e:'Tue'},{n:3,h:'बुध',e:'Wed'},{n:4,h:'गुरु',e:'Thu'},{n:5,h:'शुक्र',e:'Fri'},{n:6,h:'शनि',e:'Sat'}].map((d) => <label key={d.n} className={days.includes(d.n) ? 'selected' : ''}><input type="checkbox" checked={days.includes(d.n)} onChange={(e) => setDays((old) => e.target.checked ? [...old,d.n].sort() : old.filter((x) => x !== d.n))}/><span>{t(d.h,d.e)}</span></label>)}</div>
            <div className="lab-schedule-fields"><label>{t('खुलने का समय','Opening time')}<input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} required /></label><label>{t('बंद होने का समय','Closing time')}<input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} required /></label><label>{t('हर स्लॉट की क्षमता','Capacity per slot')}<input type="number" min={1} max={50} value={capacity} onChange={(e) => setCapacity(Number(e.target.value))} required /></label></div>
            <div className="lab-slot-note"><strong>30 {t('मिनट का स्लॉट','minute slot')}</strong><span>{t('टेस्ट बुकिंग के लिए हर आधे घंटे में उपलब्ध क्षमता।', 'Each half-hour has the selected number of booking spaces.')}</span></div>
            <button type="submit" className="btn btn-primary" disabled={savingSchedule || !workspace.services.some((s) => s.approvalStatus === 'APPROVED' && s.isActive)}>{savingSchedule ? t('सेव हो रहा है…','Saving…') : t('साप्ताहिक समय सेव करें','Save Weekly Schedule')}</button>
            {!workspace.services.some((s) => s.approvalStatus === 'APPROVED' && s.isActive) && <p className="form-help">{t('समय-सारणी बनाने से पहले कम से कम एक टेस्ट Admin से स्वीकृत होना चाहिए।','At least one test must be approved by Admin before publishing availability.')}</p>}
          </form>
          <div className="card"><h3>{t('आने वाले स्लॉट', 'Upcoming Slots')}</h3>{workspace.availabilitySlots.filter((s) => new Date(s.slotStartTime).getTime() >= Date.now()).slice(0,40).map((s) => <div className="lab-slot-row" key={s.id}><span>{new Date(s.slotStartTime).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'})} – {new Date(s.slotEndTime).toLocaleTimeString('en-IN',{timeStyle:'short'})}</span><small>{s.bookedCount}/{s.maxConcurrentCapacity} · {s.isBlocked ? t('बंद','Blocked') : t('खुला','Open')}</small></div>)}</div>
        </section>
      )}

      {tab === 'earnings' && (
        <section className="lab-tab-panel">
          <div className="lab-panel-heading"><div><h2>{t('कमाई और पेआउट', 'Earnings & Payout')}</h2><p>{t('कमाई का हिसाब, UPI विवरण और पेआउट अनुरोध देखें।', 'Review earnings, UPI details, and payout requests.')}</p></div></div>
          <div className="lab-earnings-grid">
            <div className="lab-earning-card"><small>{t('कुल कमाई','Total Earnings')}</small><strong>{money(payoutSummary?.totalBookingNetPayablePaise)}</strong></div>
            <div className="lab-earning-card"><small>{t('लंबित बैलेंस','Pending Balance')}</small><strong>{money(payoutSummary?.eligibleForPayoutPaise)}</strong></div>
            <div className="lab-earning-card"><small>{t('पहले भुगतान','Already Paid')}</small><strong>{money(payoutSummary?.settledPaidPaise)}</strong></div>
          </div>
          <div className="card">
            <h3>{t('UPI पेआउट विवरण','UPI Payout Details')}</h3>
            <form onSubmit={saveUpi} className="lab-upi-form"><label>{t('लाभार्थी का नाम','Beneficiary name')}<input value={beneficiaryName} onChange={(e) => setBeneficiaryName(e.target.value)} required minLength={2}/></label><label>UPI ID (VPA)<input value={upiId} onChange={(e) => setUpiId(e.target.value)} placeholder="lab@bank" autoComplete="off" required/><small>{t('UPI PIN या OTP कभी साझा न करें।', 'Never share your UPI PIN or OTP.')}</small></label><button type="submit" className="btn btn-primary">{t('UPI ID जोड़ें','Add UPI ID')}</button></form>
            {workspace.payoutAccounts.map((account) => <div className="lab-payout-account" key={account.id}><div><strong>{account.beneficiaryName}</strong><small>{account.maskedDestination} · {statusLabel(account.verificationStatus)}</small></div>{account.payoutMethod === 'UPI_VPA' && account.verificationStatus === 'VERIFIED' && account.isActive && <button type="button" className="btn btn-primary" disabled={requestingPayout || Number(payoutSummary?.eligibleForPayoutPaise || 0) <= 0} onClick={() => void requestPayout(account.id)}>{requestingPayout ? t('भेज रहे हैं…','Submitting…') : t('पेआउट माँगें','Request Payout')}</button>}</div>)}
          </div>
          <div className="card"><h3>{t('पेआउट इतिहास','Payout History')}</h3>{payoutHistory.length === 0 ? <p>{t('अभी कोई पेआउट रिकॉर्ड नहीं है।','No payout history yet.')}</p> : payoutHistory.map((p) => <div className="lab-payout-history" key={p.id}><span>{p.createdAt ? new Date(p.createdAt).toLocaleDateString('en-IN') : '—'}</span><strong>{money(p.requestedAmountPaise)}</strong><span>{statusLabel(p.payoutStatus)}</span></div>)}</div>
        </section>
      )}
    </div>
  );
};
