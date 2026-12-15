import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiClientError, generateIdempotencyKey } from '../api/client';
import { labPartnerApi, type LabEligibleBooking, type LabMasterTest, type LabTestSelection } from '../api/lab-partner.api';
import { partnerApi } from '../api/partner.api';
import type { PartnerWorkspaceOverview } from '../api/types';
import { useLanguage } from '../context/LanguageContext';
import { formatPaiseToInr } from '../i18n/translations';

type Tab = 'bookings' | 'services' | 'slots' | 'earnings';
type SlotDraft = { start: string; end: string };

function errorText(error: unknown): string {
  if (error instanceof ApiClientError) return error.message;
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
}

function toLocalDateInput(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function toLocalDateTimeInput(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('File could not be read.'));
    reader.onerror = () => reject(new Error('File could not be read.'));
    reader.readAsDataURL(file);
  });
}

export const LabPartnerWorkspace: React.FC = () => {
  const { t } = useLanguage();
  const [tab, setTab] = useState<Tab>('bookings');
  const [workspace, setWorkspace] = useState<PartnerWorkspaceOverview | null>(null);
  const [masterTests, setMasterTests] = useState<LabMasterTest[]>([]);
  const [selections, setSelections] = useState<LabTestSelection[]>([]);
  const [eligibleBookings, setEligibleBookings] = useState<LabEligibleBooking[]>([]);
  const [uploadedReports, setUploadedReports] = useState<LabEligibleBooking[]>([]);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('ALL');
  const [busy, setBusy] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [cashReceiptIdempotencyKeys, setCashReceiptIdempotencyKeys] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [accepting, setAccepting] = useState(false);
  const [slotDraft, setSlotDraft] = useState<SlotDraft>(() => {
    const start = new Date(Date.now() + 24 * 60 * 60 * 1000);
    start.setMinutes(0, 0, 0);
    return { start: toLocalDateTimeInput(start), end: toLocalDateTimeInput(new Date(start.getTime() + 60 * 60 * 1000)) };
  });
  const [slotCapacity, setSlotCapacity] = useState(5);
  const [beneficiaryName, setBeneficiaryName] = useState('');
  const [upiId, setUpiId] = useState('');
  const [reportBookingId, setReportBookingId] = useState('');
  const [reportTitle, setReportTitle] = useState('');
  const [reportDate, setReportDate] = useState(() => toLocalDateInput(new Date()));
  const [reportNotes, setReportNotes] = useState('');
  const [reportFile, setReportFile] = useState<File | null>(null);
  const [otpInputs, setOtpInputs] = useState<Record<string, string>>({});
  const [editValues, setEditValues] = useState<Record<string, { price: string; duration: string; notes: string }>>({});

  const loadAll = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const [w, master, chosen, eligible, reports] = await Promise.all([
        partnerApi.getWorkspace(),
        labPartnerApi.getMasterCatalog(),
        labPartnerApi.getTestSelections(),
        labPartnerApi.getEligibleBookings(),
        labPartnerApi.getUploadedReports(),
      ]);
      setWorkspace(w);
      setMasterTests(master.tests);
      setSelections(chosen);
      setEligibleBookings(eligible.items);
      setUploadedReports(reports.items as unknown as LabEligibleBooking[]);
      setAccepting(Boolean(w.profile?.isAcceptingBookings));
      setEditValues(Object.fromEntries(chosen.map((item) => [item.id, {
        price: item.basePricePaise == null ? '' : String(item.basePricePaise / 100),
        duration: item.durationMinutes == null ? '30' : String(item.durationMinutes),
        notes: item.preparationNotes ?? '',
      }])));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => { void loadAll(); }, [loadAll]);

  const categories = useMemo(() => ['ALL', ...Array.from(new Set(masterTests.map((item) => item.category))).sort()], [masterTests]);
  const filteredTests = useMemo(() => masterTests.filter((item) =>
    (category === 'ALL' || item.category === category) &&
    (item.title.toLowerCase().includes(search.toLowerCase()) ||
      item.titleHindi.toLowerCase().includes(search.toLowerCase()) ||
      item.serviceCode.toLowerCase().includes(search.toLowerCase()))
  ), [masterTests, category, search]);
  const selectionByCode = useMemo(() => new Map(selections.map((item) => [item.serviceCode, item])), [selections]);

  const runAction = async (id: string, action: () => Promise<unknown>, message: string): Promise<boolean> => {
    setBusyId(id);
    setError('');
    setSuccess('');
    try {
      await action();
      setSuccess(message);
      await loadAll();
      return true;
    } catch (err) {
      setError(errorText(err));
      return false;
    } finally {
      setBusyId('');
    }
  };

  const saveTest = async (selection: LabTestSelection, submit: boolean) => {
    const values = editValues[selection.id] ?? { price: '', duration: '30', notes: '' };
    const pricePaise = Math.round(Number(values.price) * 100);
    const duration = Number(values.duration);
    if (!Number.isFinite(pricePaise) || pricePaise < 100) {
      setError(t('टेस्ट की कीमत कम से कम ₹1 रखें।', 'Enter a test price of at least ₹1.'));
      return;
    }
    if (!Number.isInteger(duration) || duration < 10 || duration > 720) {
      setError(t('समय 10 से 720 मिनट के बीच रखें।', 'Duration must be between 10 and 720 minutes.'));
      return;
    }
    setBusyId(selection.id);
    setError('');
    setSuccess('');
    try {
      const updated = await labPartnerApi.updateTestSelection(selection.id, {
        basePricePaise: pricePaise,
        durationMinutes: duration,
        preparationNotes: values.notes.trim() || null,
      });
      if (submit) {
        await labPartnerApi.submitTestSelection(updated.id);
        setSuccess(t('टेस्ट कीमत समीक्षा के लिए भेज दी गई है।', 'Test pricing submitted for review.'));
      } else {
        setSuccess(t('टेस्ट की कीमत और समय सेव हो गए।', 'Test price and duration saved.'));
      }
      await loadAll();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusyId('');
    }
  };

  const toggleAccepting = async () => {
    const next = !accepting;
    setBusyId('accepting');
    setError('');
    setSuccess('');
    try {
      const profile = await partnerApi.updateOwnProfile({ isAcceptingBookings: next });
      setAccepting(profile.isAcceptingBookings);
      setSuccess(next ? t('नई बुकिंग चालू कर दी गई हैं।', 'New bookings are now ON.') : t('नई बुकिंग रोक दी गई हैं।', 'New bookings are now OFF.'));
      await loadAll();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusyId('');
    }
  };

  const createSlot = async (event: React.FormEvent) => {
    event.preventDefault();
    const start = new Date(slotDraft.start);
    const end = new Date(slotDraft.end);
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) {
      setError(t('समाप्ति का समय, शुरू होने के समय के बाद होना चाहिए।', 'End time must be after start time.'));
      return;
    }
    await runAction('slot-create', () => partnerApi.createAvailabilitySlot({
      slotStartTime: start.toISOString(),
      slotEndTime: end.toISOString(),
      maxConcurrentCapacity: slotCapacity,
    }), t('समय स्लॉट जोड़ दिया गया।', 'Availability slot added.'));
  };

  const addTest = async (test: LabMasterTest) => {
    await runAction(test.serviceCode, () => labPartnerApi.addTestSelection(test.serviceCode), t('टेस्ट आपकी सूची में जुड़ गया। अब कीमत और समय भरें।', 'Test added. Enter its price and duration.'));
  };

  const uploadReport = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!reportBookingId || !reportFile) {
      setError(t('बुकिंग और रिपोर्ट फ़ाइल चुनें।', 'Choose a booking and report file.'));
      return;
    }
    if (!['application/pdf', 'image/png', 'image/jpeg'].includes(reportFile.type)) {
      setError(t('केवल PDF, PNG या JPG रिपोर्ट स्वीकार है।', 'Only PDF, PNG or JPG reports are accepted.'));
      return;
    }
    if (reportFile.size > 10 * 1024 * 1024) {
      setError(t('रिपोर्ट फ़ाइल 10 MB से छोटी होनी चाहिए।', 'Report file must be 10 MB or smaller.'));
      return;
    }
    setBusyId('report-upload');
    setError('');
    setSuccess('');
    try {
      const fileContentBase64 = await readFileAsDataUrl(reportFile);
      await labPartnerApi.uploadReport({
        bookingId: reportBookingId,
        title: reportTitle.trim() || 'Laboratory Report',
        reportDate,
        notes: reportNotes.trim() || undefined,
        fileName: reportFile.name,
        mimeType: reportFile.type as 'application/pdf' | 'image/png' | 'image/jpeg',
        fileContentBase64,
      });
      setSuccess(t('रिपोर्ट सुरक्षित रूप से मरीज के मेडिकल रिकॉर्ड में अपलोड हो गई।', 'Report securely uploaded to the patient medical record.'));
      setReportFile(null);
      setReportNotes('');
      await loadAll();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusyId('');
    }
  };

  const createPayoutAccount = async (event: React.FormEvent) => {
    event.preventDefault();
    if (beneficiaryName.trim().length < 2 || !/^[A-Za-z0-9._-]{2,256}@[A-Za-z0-9.-]{2,64}$/.test(upiId.trim())) {
      setError(t('लाभार्थी का नाम और सही UPI ID भरें।', 'Enter the beneficiary name and a valid UPI ID.'));
      return;
    }
    const saved = await runAction('payout-account', () => partnerApi.createPayoutAccount({
      payoutMethod: 'UPI_VPA',
      beneficiaryName: beneficiaryName.trim(),
      upiId: upiId.trim(),
    }), t('UPI पेआउट खाता सत्यापन के लिए जमा हो गया।', 'UPI payout account submitted for verification.'));
    if (saved) setUpiId('');
  };

  const requestPayout = async (accountId: string) => {
    await runAction('payout-request', () => partnerApi.createPayoutRequest({
      idempotencyKey: `ayuvdwar-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
      payoutAccountId: accountId,
    }), t('पेआउट अनुरोध जमा हो गया।', 'Payout request submitted.'));
  };

  const respond = async (bookingId: string, decision: 'ACCEPT' | 'REJECT') => {
    await runAction(bookingId, () => partnerApi.respondToBooking(bookingId, { decision, ...(decision === 'REJECT' ? { rejectionReason: 'Unavailable — declined by lab partner' } : {}) }), decision === 'ACCEPT' ? t('बुकिंग स्वीकार की गई।', 'Booking accepted.') : t('बुकिंग अस्वीकार की गई।', 'Booking declined.'));
  };

  const recordCashAtLab = async (booking: LabEligibleBooking) => {
    const amountPaise = Number(booking.grossTotalAmountPaise || 0);
    if (amountPaise < 100) {
      setError(t('बुकिंग की सही राशि उपलब्ध नहीं है। सपोर्ट से संपर्क करें।', 'The confirmed booking amount is unavailable. Contact support.'));
      return;
    }
    const amountLabel = formatPaiseToInr(amountPaise);
    if (!window.confirm(t(
      'क्या मरीज से ' + amountLabel + ' नकद वास्तव में प्राप्त हो गए हैं? पुष्टि के बाद रसीद जारी होगी।',
      'Have you actually received ' + amountLabel + ' in cash from the patient? A receipt will be issued after confirmation.'
    ))) return;
    const idempotencyKey = cashReceiptIdempotencyKeys[booking.bookingId] || generateIdempotencyKey('lab-cash');
    if (!cashReceiptIdempotencyKeys[booking.bookingId]) {
      setCashReceiptIdempotencyKeys((old) => ({ ...old, [booking.bookingId]: idempotencyKey }));
    }
    const success = await runAction(booking.bookingId, () => partnerApi.recordLabCashReceipt(booking.bookingId, { amountPaise, idempotencyKey }),
      t('नकद भुगतान दर्ज हो गया और रसीद जारी कर दी गई।', 'Cash payment recorded and receipt issued.'));
    if (success) {
      setCashReceiptIdempotencyKeys((old) => {
        const next = { ...old };
        delete next[booking.bookingId];
        return next;
      });
    }
  };

  const startBooking = async (bookingId: string) => {
    await runAction(bookingId, () => partnerApi.startService(bookingId), t('सैंपल/सेवा का काम शुरू हो गया।', 'Service marked as started.'));
  };

  const completeBooking = async (bookingId: string) => {
    await runAction(bookingId, () => partnerApi.completeService(bookingId), t('काम पूरा हुआ। मरीज की पुष्टि बाकी है।', 'Service completed. Patient confirmation is pending.'));
  };

  const confirmBookingOtp = async (bookingId: string) => {
    const otp = (otpInputs[bookingId] ?? '').trim();
    if (!/^\d{6}$/.test(otp)) {
      setError(t('मरीज का 6 अंकों का OTP दर्ज करें।', 'Enter the patient 6-digit OTP.'));
      return;
    }
    await runAction(bookingId, () => partnerApi.confirmCompletionWithOtp(bookingId, otp), t('मरीज का OTP सत्यापित हो गया।', 'Patient OTP verified.'));
    setOtpInputs((old) => ({ ...old, [bookingId]: '' }));
  };

  const cashCollectedBookings = (workspace?.bookings ?? []).filter((booking: any) =>
    booking.paymentMethod === 'CASH_AT_LAB' && booking.cashReceipt
  );
  const totalCashCollectedPaise = cashCollectedBookings.reduce(
    (sum: number, booking: any) => sum + Number(booking.cashReceipt.amountPaise || 0), 0
  );
  const totalCashCommissionRecordedPaise = cashCollectedBookings.reduce(
    (sum: number, booking: any) => sum + Number(booking.platformCommissionPaise || 0), 0
  );

  const tabs: Array<{ id: Tab; hi: string; en: string; count: number }> = [
    { id: 'bookings', hi: 'बुकिंग', en: 'Bookings', count: workspace?.bookings.length ?? 0 },
    { id: 'services', hi: 'टेस्ट और कीमतें', en: 'Services', count: selections.length },
    { id: 'slots', hi: 'समय स्लॉट', en: 'Time Slots', count: workspace?.availabilitySlots.length ?? 0 },
    { id: 'earnings', hi: 'कमाई और पेआउट', en: 'Earnings & Payout', count: workspace?.payoutRequests.length ?? 0 },
  ];

  if (busy && !workspace) return <div className="card"><p>{t('लैब पोर्टल लोड हो रहा है...', 'Loading lab workspace...')}</p></div>;

  return (
    <div className="lab-workspace">
      <div className="card" style={{ marginBottom: '1rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem' }}>
          <div>
            <h2 style={{ margin: 0, color: 'var(--nitya-emerald)' }}>{t('AYUVDWAR लैब पार्टनर पोर्टल', 'AYUVDWAR Lab Partner Portal')}</h2>
            <p style={{ margin: '0.35rem 0 0', color: 'var(--nitya-text-secondary)' }}>{workspace?.profile?.displayName ?? 'Laboratory'} · {workspace?.profile?.serviceCity ?? ''}</p>
          </div>
          <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <span className={accepting ? 'badge badge-verified' : 'badge badge-gold'}>{accepting ? t('बुकिंग चालू', 'Accepting ON') : t('बुकिंग बंद', 'Accepting OFF')}</span>
            <button type="button" className={accepting ? 'btn btn-outline' : 'btn btn-primary'} disabled={busyId === 'accepting'} onClick={() => void toggleAccepting()}>{accepting ? t('बुकिंग रोकें', 'Pause bookings') : t('बुकिंग चालू करें', 'Accept bookings')}</button>
            <button type="button" className="btn btn-outline" disabled={busy} onClick={() => void loadAll()}>{t('रिफ्रेश', 'Refresh')}</button>
          </div>
        </div>
      </div>

      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {success && <div className="alert alert-success" role="status">{success}</div>}

      <details className="lab-tabs-menu" style={{ marginBottom: '1rem' }}>
        <summary style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '.6rem', padding: '.7rem 1rem', border: '1px solid var(--nitya-border)', borderRadius: '10px', fontWeight: 700, background: 'var(--nitya-card, #fff)' }}>
          ☰ {t('मेन्यू', 'Menu')} · {t(tabs.find((item) => item.id === tab)?.hi ?? 'बुकिंग', tabs.find((item) => item.id === tab)?.en ?? 'Bookings')}
        </summary>
        <nav aria-label="Lab partner sections" className="lab-tabs" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: '.5rem', marginTop: '.65rem' }}>
          {tabs.map((item) => <button key={item.id} type="button" className={tab === item.id ? 'btn btn-primary' : 'btn btn-outline'} aria-current={tab === item.id ? 'page' : undefined} onClick={(event) => { setTab(item.id); const details = event.currentTarget.closest('details'); if (details) details.open = false; }}>{t(item.hi, item.en)} ({item.count})</button>)}
        </nav>
      </details>

      {tab === 'bookings' && (
        <section className="card">
          <h3>{t('मरीजों की बुकिंग और रिपोर्ट', 'Patient Bookings & Reports')}</h3>
          {eligibleBookings.length === 0 ? <p>{t('अभी कोई योग्य लैब बुकिंग नहीं है।', 'No eligible lab bookings yet.')}</p> : eligibleBookings.map((booking) => (
            <article key={booking.bookingId} style={{ border: '1px solid var(--nitya-border)', borderRadius: '12px', padding: '1rem', marginBottom: '.75rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '.5rem' }}>
                <strong>{booking.patientFullName} · {booking.patientCode}</strong><span className="badge badge-gold">{booking.bookingStatus}</span>
              </div>
              <p style={{ margin: '.4rem 0' }}>{booking.serviceTitle} · {new Date(booking.startDateTime).toLocaleString()}</p>
              <p style={{ margin: '.2rem 0', color: 'var(--nitya-text-secondary)' }}>{t('अपलोड रिपोर्ट:', 'Uploaded reports:')} {booking.uploadedReportCount}</p>
              {booking.paymentMethod === 'CASH_AT_LAB' && (
                <div className="alert alert-info" style={{ margin: '.55rem 0', padding: '.65rem .8rem' }}>
                  <strong>{t('लैब काउंटर पर नकद भुगतान', 'Cash payment at lab counter')}</strong>
                  <div>{t('कुल देय राशि:', 'Amount due:')} {formatPaiseToInr(Number(booking.grossTotalAmountPaise || 0))} · {booking.paymentStatus || 'UNPAID'}</div>
                  {booking.cashReceipt && <div><strong>{t('रसीद नंबर:', 'Receipt number:')}</strong> {booking.cashReceipt.receiptNumber} · {formatPaiseToInr(booking.cashReceipt.amountPaise)}</div>}
                  {booking.cashReceipt && <small>{t('यह राशि लैब ने सीधे मरीज से प्राप्त की है; इसे दोबारा payout में नहीं भेजा जाएगा। प्लेटफ़ॉर्म कमीशन हिसाब में दर्ज है।', 'The lab collected this amount directly from the patient; it will not be paid out again. Platform commission is recorded in the ledger.')}</small>}
                </div>
              )}
              {booking.bookingStatus === 'CONFIRMED' && <div style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-primary" disabled={busyId === booking.bookingId} onClick={() => void respond(booking.bookingId, 'ACCEPT')}>{t('बुकिंग स्वीकार करें', 'Accept booking')}</button>
                <button type="button" className="btn btn-outline" disabled={busyId === booking.bookingId} onClick={() => void respond(booking.bookingId, 'REJECT')}>{t('अस्वीकार करें', 'Decline')}</button>
              </div>}
              {booking.paymentMethod === 'CASH_AT_LAB' && booking.paymentStatus === 'UNPAID' && booking.bookingStatus === 'PARTNER_ACCEPTED' && !booking.cashReceipt && <button type="button" className="btn btn-primary" style={{ marginTop: '.6rem' }} disabled={busyId === booking.bookingId} onClick={() => void recordCashAtLab(booking)}>{t('नकद प्राप्त करें और रसीद जारी करें', 'Record cash and issue receipt')}</button>}
              {booking.bookingStatus === 'PARTNER_ACCEPTED' && (booking.paymentMethod !== 'CASH_AT_LAB' || booking.paymentStatus === 'PAID_VERIFIED') && <button type="button" className="btn btn-outline" style={{ marginTop: '.6rem' }} disabled={busyId === booking.bookingId} onClick={() => void startBooking(booking.bookingId)}>{t('काम शुरू करें', 'Start service')}</button>}
              {booking.bookingStatus === 'IN_PROGRESS' && <button type="button" className="btn btn-primary" style={{ marginTop: '.6rem' }} disabled={busyId === booking.bookingId} onClick={() => void completeBooking(booking.bookingId)}>{t('काम पूरा करें', 'Complete service')}</button>}
              {booking.bookingStatus === 'SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION' && <div className="form-group" style={{ marginTop: '.6rem' }}>
                <label className="form-label" htmlFor={`lab-otp-${booking.bookingId}`}>{t('मरीज का 6 अंकों का OTP', 'Patient 6-digit OTP')}</label>
                <div style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap' }}>
                  <input id={`lab-otp-${booking.bookingId}`} className="form-input" inputMode="numeric" maxLength={6} value={otpInputs[booking.bookingId] ?? ''} onChange={(e) => setOtpInputs((old) => ({ ...old, [booking.bookingId]: e.target.value.replace(/[^0-9]/g, '').slice(0, 6) }))} />
                  <button type="button" className="btn btn-primary" disabled={busyId === booking.bookingId} onClick={() => void confirmBookingOtp(booking.bookingId)}>{t('OTP सत्यापित करें', 'Verify OTP')}</button>
                </div>
              </div>}
              <button type="button" className="btn btn-outline" style={{ marginTop: '.6rem' }} onClick={() => { setReportBookingId(booking.bookingId); setReportTitle(booking.serviceTitle || 'Laboratory Report'); }}>{t('इस बुकिंग की रिपोर्ट अपलोड करें', 'Upload report for this booking')}</button>
            </article>
          ))}
          <div style={{ borderTop: '1px solid var(--nitya-border)', marginTop: '1rem', paddingTop: '1rem' }}>
            <h4>{t('मेडिकल रिपोर्ट अपलोड', 'Upload medical report')}</h4>
            <form onSubmit={uploadReport}>
              <div className="form-group">
                <label className="form-label" htmlFor="lab-report-booking">{t('बुकिंग चुनें', 'Select booking')}</label>
                <select id="lab-report-booking" className="form-input" value={reportBookingId} onChange={(e) => setReportBookingId(e.target.value)} required>
                  <option value="">{t('बुकिंग चुनें', 'Choose a booking')}</option>
                  {eligibleBookings.map((b) => <option key={b.bookingId} value={b.bookingId}>{b.patientFullName} · {b.patientCode} · {b.serviceTitle}</option>)}
                </select>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: '.75rem' }}>
                <div className="form-group"><label className="form-label" htmlFor="lab-report-title">{t('रिपोर्ट का नाम', 'Report title')}</label><input id="lab-report-title" className="form-input" value={reportTitle} onChange={(e) => setReportTitle(e.target.value)} placeholder="CBC Report" required /></div>
                <div className="form-group"><label className="form-label" htmlFor="lab-report-date">{t('रिपोर्ट की तारीख', 'Report date')}</label><input id="lab-report-date" type="date" className="form-input" value={reportDate} onChange={(e) => setReportDate(e.target.value)} required /></div>
              </div>
              <div className="form-group"><label className="form-label" htmlFor="lab-report-notes">{t('नोट (वैकल्पिक)', 'Notes (optional)')}</label><textarea id="lab-report-notes" className="form-input" rows={2} value={reportNotes} onChange={(e) => setReportNotes(e.target.value)} maxLength={1000} /></div>
              <div className="form-group"><label className="form-label" htmlFor="lab-report-file">{t('रिपोर्ट फ़ाइल (PDF / JPG / PNG, अधिकतम 10 MB)', 'Report file (PDF / JPG / PNG, max 10 MB)')}</label><input id="lab-report-file" type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" className="form-input" onChange={(e) => setReportFile(e.target.files?.[0] ?? null)} required /></div>
              <button type="submit" className="btn btn-primary" disabled={busyId === 'report-upload' || !eligibleBookings.length}>{busyId === 'report-upload' ? t('अपलोड हो रहा है...', 'Uploading...') : t('रिपोर्ट सुरक्षित अपलोड करें', 'Upload report securely')}</button>
            </form>
          </div>
          {uploadedReports.length > 0 && <div style={{ marginTop: '1.25rem' }}><h4>{t('हाल में अपलोड की गई रिपोर्ट', 'Recently uploaded reports')}</h4>{uploadedReports.slice(0, 10).map((item: any) => <p key={item.id}>{item.patientFullName} · {item.title} · {item.reportDate}</p>)}</div>}
        </section>
      )}

      {tab === 'services' && (
        <section className="card">
          <h3>{t('टेस्ट लाइब्रेरी और अपनी कीमत तय करें', 'Test library & set your prices')}</h3>
          <p>{t('लिस्ट में से वही जाँच चुनें जो आपकी लैब वास्तव में करती है। कीमत और समय भरकर समीक्षा के लिए भेजें।', 'Choose only tests your lab can actually perform. Set your price and duration, then submit for review.')}</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: '.75rem' }}>
            <div className="form-group"><label className="form-label" htmlFor="lab-test-search">{t('टेस्ट खोजें', 'Search tests')}</label><input id="lab-test-search" className="form-input" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('टेस्ट का नाम लिखें...', 'Search by test name...')} /></div>
            <div className="form-group"><label className="form-label" htmlFor="lab-test-category">{t('श्रेणी', 'Category')}</label><select id="lab-test-category" className="form-input" value={category} onChange={(e) => setCategory(e.target.value)}>{categories.map((c) => <option key={c} value={c}>{c === 'ALL' ? t('सभी श्रेणियाँ', 'All categories') : c}</option>)}</select></div>
          </div>
          <div style={{ display: 'grid', gap: '.75rem' }}>
            {filteredTests.map((test) => {
              const chosen = selectionByCode.get(test.serviceCode);
              return <article key={test.serviceCode} style={{ border: '1px solid var(--nitya-border)', borderRadius: '12px', padding: '1rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: '.75rem', flexWrap: 'wrap' }}>
                  <div><strong>{test.titleHindi || test.title}</strong><div style={{ color: 'var(--nitya-text-secondary)', fontSize: '.88rem' }}>{test.title} · {test.category} · {test.specimen}{test.fastingRequired ? ' · Fasting required' : ''}</div></div>
                  {!chosen ? <button type="button" className="btn btn-outline" disabled={busyId === test.serviceCode} onClick={() => void addTest(test)}>{t('मेरी लैब में जोड़ें', 'Add to my lab')}</button> : <span className="badge badge-gold">{chosen.status}</span>}
                </div>
                {chosen && <div style={{ marginTop: '.75rem' }}>
                  {chosen.status === 'DRAFT' || chosen.status === 'REJECTED' ? <>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: '.75rem' }}>
                      <div className="form-group"><label className="form-label" htmlFor={`price-${chosen.id}`}>{t('आपकी कीमत (₹)', 'Your price (₹)')}</label><input id={`price-${chosen.id}`} type="number" min="1" step="0.01" className="form-input" value={editValues[chosen.id]?.price ?? ''} onChange={(e) => setEditValues((old) => ({ ...old, [chosen.id]: { ...(old[chosen.id] ?? { price: '', duration: '30', notes: '' }), price: e.target.value } }))} /></div>
                      <div className="form-group"><label className="form-label" htmlFor={`duration-${chosen.id}`}>{t('समय (मिनट)', 'Duration (minutes)')}</label><input id={`duration-${chosen.id}`} type="number" min="10" max="720" className="form-input" value={editValues[chosen.id]?.duration ?? '30'} onChange={(e) => setEditValues((old) => ({ ...old, [chosen.id]: { ...(old[chosen.id] ?? { price: '', duration: '30', notes: '' }), duration: e.target.value } }))} /></div>
                      <div className="form-group"><label className="form-label" htmlFor={`notes-${chosen.id}`}>{t('तैयारी निर्देश', 'Preparation notes')}</label><input id={`notes-${chosen.id}`} className="form-input" value={editValues[chosen.id]?.notes ?? ''} onChange={(e) => setEditValues((old) => ({ ...old, [chosen.id]: { ...(old[chosen.id] ?? { price: '', duration: '30', notes: '' }), notes: e.target.value } }))} /></div>
                    </div>
                    {chosen.rejectionReason && <p className="alert alert-error">{t('सुधार का कारण:', 'Review feedback:')} {chosen.rejectionReason}</p>}
                    <div style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap' }}><button type="button" className="btn btn-outline" disabled={busyId === chosen.id} onClick={() => void saveTest(chosen, false)}>{t('सेव करें', 'Save')}</button><button type="button" className="btn btn-primary" disabled={busyId === chosen.id} onClick={() => void saveTest(chosen, true)}>{t('समीक्षा के लिए भेजें', 'Submit for review')}</button></div>
                  </> : <p style={{ margin: '.5rem 0 0' }}>{t('आपकी कीमत:', 'Your price:')} {chosen.basePricePaise == null ? '—' : formatPaiseToInr(chosen.basePricePaise)} · {chosen.durationMinutes ?? '—'} min</p>}
                </div>}
              </article>;
            })}
            {filteredTests.length === 0 && <p>{t('कोई टेस्ट नहीं मिला।', 'No tests match your search.')}</p>}
          </div>
        </section>
      )}

      {tab === 'slots' && (
        <section className="card">
          <h3>{t('लैब के समय स्लॉट', 'Laboratory time slots')}</h3>
          <form onSubmit={createSlot}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: '.75rem' }}>
              <div className="form-group"><label className="form-label" htmlFor="lab-slot-start">{t('शुरू होने का समय', 'Start time')}</label><input id="lab-slot-start" type="datetime-local" className="form-input" value={slotDraft.start} onChange={(e) => setSlotDraft((v) => ({ ...v, start: e.target.value }))} required /></div>
              <div className="form-group"><label className="form-label" htmlFor="lab-slot-end">{t('समाप्ति का समय', 'End time')}</label><input id="lab-slot-end" type="datetime-local" className="form-input" value={slotDraft.end} onChange={(e) => setSlotDraft((v) => ({ ...v, end: e.target.value }))} required /></div>
              <div className="form-group"><label className="form-label" htmlFor="lab-slot-capacity">{t('एक स्लॉट में मरीजों की संख्या', 'Patients per time slot')}</label><input id="lab-slot-capacity" type="number" className="form-input" min={1} max={50} step={1} value={slotCapacity} onChange={(e) => setSlotCapacity(Math.max(1, Math.min(50, Number(e.target.value) || 1)))} required /></div>
            </div>
            <button type="submit" className="btn btn-primary" disabled={busyId === 'slot-create'}>{t('समय स्लॉट जोड़ें', 'Add time slot')}</button>
          </form>
          <div style={{ marginTop: '1rem' }}>
            {(workspace?.availabilitySlots ?? []).map((slot) => <div key={slot.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '.75rem', borderBottom: '1px solid var(--nitya-border)', padding: '.75rem 0', flexWrap: 'wrap' }}>
              <div><strong>{new Date(slot.slotStartTime).toLocaleString()}</strong><div style={{ color: 'var(--nitya-text-secondary)', fontSize: '.88rem' }}>{new Date(slot.slotEndTime).toLocaleTimeString()} · {slot.bookedCount}/{slot.maxConcurrentCapacity} {t('बुकिंग', 'booked')} · {slot.isBlocked ? t('रोक दिया', 'Blocked') : t('उपलब्ध', 'Available')}</div></div>
              <button type="button" className="btn btn-outline" disabled={busyId === slot.id || slot.bookedCount > 0} onClick={() => void runAction(slot.id, () => partnerApi.updateAvailabilitySlot(slot.id, { isBlocked: !slot.isBlocked }), slot.isBlocked ? t('स्लॉट खोल दिया।', 'Slot reopened.') : t('स्लॉट रोक दिया।', 'Slot blocked.'))}>{slot.isBlocked ? t('खोलें', 'Unblock') : t('रोकें', 'Block')}</button>
            </div>)}
            {!workspace?.availabilitySlots.length && <p>{t('अभी कोई समय स्लॉट नहीं है।', 'No time slots created yet.')}</p>}
          </div>
        </section>
      )}

      {tab === 'earnings' && (
        <section className="card">
          <h3>{t('कमाई और पेआउट', 'Earnings & Payout')}</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: '.75rem' }}>
            <div className="card"><strong>{t('सेटलमेंट रिकॉर्ड', 'Settlement records')}</strong><p>{workspace?.settlements.length ?? 0}</p>{(workspace?.settlements ?? []).slice(0, 8).map((item: any) => <p key={item.id ?? JSON.stringify(item)}>{item.settlementStatus ?? '—'} · {item.finalPartnerPayablePaise == null ? '—' : formatPaiseToInr(Number(item.finalPartnerPayablePaise))}</p>)}</div>
            <div className="card"><strong>{t('पेआउट अनुरोध', 'Payout requests')}</strong><p>{workspace?.payoutRequests.length ?? 0}</p>{(workspace?.payoutRequests ?? []).slice(0, 8).map((item: any) => <p key={item.id ?? JSON.stringify(item)}>{item.status ?? item.payoutRequestStatus ?? '—'} · {item.amountPaise == null ? '—' : formatPaiseToInr(Number(item.amountPaise))}</p>)}</div>
            <div className="card">
              <strong>{t('लैब पर नकद प्राप्त', 'Cash collected at lab')}</strong>
              <p>{formatPaiseToInr(totalCashCollectedPaise)}</p>
              <small>{t('दर्ज प्लेटफ़ॉर्म कमीशन:', 'Platform commission recorded:')} {formatPaiseToInr(totalCashCommissionRecordedPaise)}</small>
              <small style={{ display: 'block', marginTop: '.35rem' }}>{t('यह नकद लैब ने सीधे प्राप्त किया है; इसे दोबारा payout नहीं किया जाएगा। कमीशन की वसूली अलग वित्तीय प्रक्रिया में होगी।', 'The lab received this cash directly; it will not be paid out again. Commission collection is handled separately by finance.')}</small>
            </div>
          </div>
          <h4>{t('UPI पेआउट खाता', 'UPI payout account')}</h4>
          <form onSubmit={createPayoutAccount}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: '.75rem' }}>
              <div className="form-group"><label className="form-label" htmlFor="lab-pay-name">{t('लाभार्थी का नाम', 'Beneficiary name')}</label><input id="lab-pay-name" className="form-input" value={beneficiaryName} onChange={(e) => setBeneficiaryName(e.target.value)} required /></div>
              <div className="form-group"><label className="form-label" htmlFor="lab-pay-upi">{t('UPI ID', 'UPI ID')}</label><input id="lab-pay-upi" className="form-input" value={upiId} onChange={(e) => setUpiId(e.target.value)} placeholder="clinic@upi" required /></div>
            </div>
            <button type="submit" className="btn btn-primary" disabled={busyId === 'payout-account'}>{t('UPI खाता जमा करें', 'Submit UPI account')}</button>
          </form>
          {(workspace?.payoutAccounts ?? []).map((account) => <div key={account.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '.75rem', padding: '.75rem 0', borderBottom: '1px solid var(--nitya-border)', flexWrap: 'wrap' }}>
            <div><strong>{account.beneficiaryName}</strong><div>{account.maskedDestination} · {account.verificationStatus}</div></div>
            {account.payoutMethod === 'UPI_VPA' && account.isActive && account.verificationStatus === 'VERIFIED' && <button type="button" className="btn btn-outline" disabled={busyId === 'payout-request'} onClick={() => void requestPayout(account.id)}>{t('पेआउट माँगें', 'Request payout')}</button>}
          </div>)}
          <p style={{ color: 'var(--nitya-text-secondary)', fontSize: '.88rem' }}>{t('पेआउट केवल सत्यापित UPI ID पर मैन्युअल रूप से भेजा जाएगा। बैंक खाता संख्या या IFSC यहाँ दर्ज न करें।', 'Payouts are manually sent to a verified UPI ID. Do not enter bank account numbers or IFSC here.')}</p>
        </section>
      )}
    </div>
  );
};
