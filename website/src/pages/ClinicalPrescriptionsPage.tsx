import React, { useCallback, useEffect, useState } from 'react';
import { ApiClientError } from '../api/client';
import {
  clinicalPrescriptionsApi,
  type DoctorPrescription,
  type PatientPrescription,
  type PrescriptionContent,
  type PrescriptionNotification,
  type ConsultationPatientMatch,
  type ConsultationEncounter,
  type VideoConsultationInvitation,
} from '../api/clinicalPrescriptions.api';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { patientApi } from '../api/patient.api';

type SpeechResultEvent = { results: ArrayLike<ArrayLike<{ transcript: string }>> };
type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
};
type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

const EMPTY_CONTENT: PrescriptionContent = {
  investigations: [],
  medicines: [],
  injectables: [],
  followUp: { required: false },
  advice: '',
};

function toLocalDateTimeInput(value?: string): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function prettyDate(value?: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}


export const ClinicalPrescriptionsPage: React.FC = () => {
  const { user } = useAuth();
  const { t, language } = useLanguage();
  const isDoctor = user?.role === 'DOCTOR';
  const [doctorItems, setDoctorItems] = useState<DoctorPrescription[]>([]);
  const [patientItems, setPatientItems] = useState<PatientPrescription[]>([]);
  const [notifications, setNotifications] = useState<PrescriptionNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [clinicalConsentGranted, setClinicalConsentGranted] = useState(false);
  const [selectedId, setSelectedId] = useState('');
  const [patientCode, setPatientCode] = useState('');
  const [patientMatch, setPatientMatch] = useState<ConsultationPatientMatch | null>(null);
  const [consultationMode, setConsultationMode] = useState<ConsultationEncounter['mode']>('IN_CLINIC');
  const [activeEncounter, setActiveEncounter] = useState<ConsultationEncounter | null>(null);
  const [activeEncounters, setActiveEncounters] = useState<Array<ConsultationEncounter & { patientCode: string | null; patientDisplayName: string }>>([]);
  const [videoInvitations, setVideoInvitations] = useState<VideoConsultationInvitation[]>([]);
  const [videoBusyId, setVideoBusyId] = useState('');
  const [editorContent, setEditorContent] = useState<PrescriptionContent>(EMPTY_CONTENT);
  const [voiceListening, setVoiceListening] = useState(false);
  const [printingId, setPrintingId] = useState('');
  const [amendmentReason, setAmendmentReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      if (isDoctor) {
        const [result, activeResult] = await Promise.all([
          clinicalPrescriptionsApi.listDoctor(),
          clinicalPrescriptionsApi.listActiveEncounters(),
        ]);
        setActiveEncounters(activeResult.items);
        setActiveEncounter((current) => current ?? activeResult.items[0] ?? null);
        setDoctorItems(result.items);
        setSelectedId((current) => current && result.items.some((item) => item.id === current)
          ? current
          : result.items[0]?.id ?? '');
      } else if (user?.role === 'PATIENT') {
        const [prescriptions, inbox, consents] = await Promise.all([
          clinicalPrescriptionsApi.listPatient(),
          clinicalPrescriptionsApi.listNotifications(),
          patientApi.listConsents(),
        ]);
        setPatientItems(prescriptions.items);
        setNotifications(inbox.items);
        setUnreadCount(inbox.unreadCount);
        const clinicalConsent = consents.find((item) => item.purpose === 'CLINICAL_CONSULTATION');
        setClinicalConsentGranted(Boolean(clinicalConsent?.isGranted && clinicalConsent.grantedAt && !clinicalConsent.revokedAt));
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : t('जानकारी लोड नहीं हो सकी।', 'Unable to load prescriptions.'));
    } finally {
      setLoading(false);
    }
  }, [isDoctor, user?.role, t]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!user || (!isDoctor && user.role !== 'PATIENT')) return;
    let cancelled = false;
    const refreshInvitations = async () => {
      try {
        const result = isDoctor
          ? await clinicalPrescriptionsApi.listDoctorVideoInvitations()
          : await clinicalPrescriptionsApi.listPatientVideoInvitations();
        if (!cancelled) setVideoInvitations(result.items);
      } catch {
        // Keep the last known invitation state; the main page displays API errors separately.
      }
    };
    void refreshInvitations();
    const timer = window.setInterval(() => { void refreshInvitations(); }, 10_000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [user?.role, isDoctor]);

  const acceptVideoInvitation = async (encounterId: string) => {
    setVideoBusyId(encounterId); setError(''); setSuccess('');
    try {
      await clinicalPrescriptionsApi.acceptVideoCall(encounterId);
      const result = await clinicalPrescriptionsApi.listDoctorVideoInvitations();
      setVideoInvitations(result.items);
      setSuccess(t('डॉक्टर ने वीडियो कॉल स्वीकार कर ली है। वेबसाइट पर वीडियो कॉल अभी उपलब्ध नहीं है; लाइव कॉल के लिए AYUVDWAR Android ऐप खोलें।', 'Video call invitation accepted. Browser video calling is not enabled on the website yet; use the AYUVDWAR Android app for the live call.'));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : t('कॉल स्वीकार नहीं हो सकी। सूची रीफ्रेश करके फिर प्रयास करें।', 'Unable to accept the call. Refresh and try again.'));
    } finally { setVideoBusyId(''); }
  };


  const selected = doctorItems.find((item) => item.id === selectedId) ?? null;
  useEffect(() => {
    setEditorContent(selected?.version?.content ?? EMPTY_CONTENT);
    setAmendmentReason('');
  }, [selectedId, selected?.currentVersion]);

  const lookupPatient = async () => {
    setError(''); setSuccess(''); setPatientMatch(null);
    if (!patientCode.trim()) { setError(t('मरीज की AYUVDWAR ID लिखें।', 'Enter the patient AYUVDWAR ID.')); return; }
    setBusy(true);
    try {
      const match = await clinicalPrescriptionsApi.lookupPatient(patientCode);
      setPatientMatch(match);
      setSuccess(t('मरीज मिल गया है और क्लिनिकल परामर्श की सहमति सक्रिय है।', 'Patient found and clinical consultation consent is active.'));
    } catch (err) { setError(err instanceof ApiClientError ? err.message : t('मरीज की जाँच नहीं हो सकी।', 'Unable to verify patient.')); }
    finally { setBusy(false); }
  };

  const startConsultation = async () => {
    if (!patientMatch?.consentActive) return;
    setBusy(true); setError(''); setSuccess('');
    try {
      const encounter = await clinicalPrescriptionsApi.startEncounter(patientMatch.patientId, consultationMode);
      setActiveEncounter(encounter);
      setSuccess(t('परामर्श शुरू हो गया। पूरा होने पर नीचे बटन दबाएँ।', 'Consultation started. Use the button below when it has ended.'));
    } catch (err) { setError(err instanceof ApiClientError ? err.message : t('परामर्श शुरू नहीं हो सका।', 'Unable to start consultation.')); }
    finally { setBusy(false); }
  };

  const finishConsultationAndCreateDraft = async () => {
    if (!activeEncounter) return;
    setBusy(true); setError(''); setSuccess('');
    try {
      if (activeEncounter.status === 'IN_PROGRESS') {
        await clinicalPrescriptionsApi.completeEncounter(activeEncounter.id);
        setActiveEncounter({ ...activeEncounter, status: 'COMPLETED' });
      }
      const draft = await clinicalPrescriptionsApi.createDraft(activeEncounter.id, EMPTY_CONTENT);
      setActiveEncounter(null); setActiveEncounters((items) => items.filter((item) => item.id !== activeEncounter.id)); setPatientMatch(null); setPatientCode('');
      await load(); setSelectedId(draft.id);
      setSuccess(t('परामर्श पूरा हुआ। खाली पर्ची ड्राफ्ट बन गई है—जाँचें, दवाइयाँ और सलाह भरकर सेव करें।', 'Consultation completed. A blank prescription draft is ready—enter tests, medicines and advice, then save.'));
    } catch (err) { setError(err instanceof ApiClientError ? err.message : t('ड्राफ्ट नहीं बन सका। परामर्श की स्थिति जाँचें और पुनः प्रयास करें।', 'Could not create the draft. Check consultation status and retry.')); }
    finally { setBusy(false); }
  };
  const saveDraft = async () => {
    if (!selected) return;
    setError('');
    setSuccess('');
    const parsed: PrescriptionContent = editorContent;
    if (parsed.investigations.some((item) => !item.name.trim())) {
      setError(t('हर जाँच का नाम भरें या खाली जाँच हटाएँ।', 'Enter a name for every test or remove the empty test.'));
      return;
    }
    if (parsed.medicines.some((item) =>
      !item.name.trim() || !item.strength.trim() || !item.dosageForm.trim() ||
      !item.dose.trim() || !item.route.trim() || !item.frequency.trim() || !item.duration.trim()
    )) {
      setError(t('हर दवा के लिए नाम, ताकत, रूप, खुराक, तरीका, बारंबारता और अवधि भरें।', 'Complete medicine name, strength, form, dose, route, frequency and duration.'));
      return;
    }
    if (parsed.injectables.some((item) =>
      !item.name.trim() || !item.strength.trim() || !item.dose.trim() ||
      !item.route.trim() || !item.frequency.trim() || !item.duration.trim()
    )) {
      setError(t('हर इंजेक्शन का नाम, ताकत, खुराक, तरीका, बारंबारता और अवधि भरें।', 'Complete injectable name, strength, dose, route, frequency and duration.'));
      return;
    }
    if (parsed.followUp.required && !parsed.followUp.reason?.trim()) {
      setError(t('फॉलो-अप जरूरी है तो उसका कारण लिखें।', 'Enter a reason when follow-up is required.'));
      return;
    }
    if (selected.hasIssuedHistory && amendmentReason.trim().length < 5) {
      setError(t('जारी पर्ची बदलने का कारण कम से कम 5 अक्षरों में लिखें।', 'Enter an amendment reason of at least 5 characters.'));
      return;
    }
    setBusy(true);
    try {
      await clinicalPrescriptionsApi.updateDraft(selected.id, parsed, amendmentReason.trim() || undefined);
      setSuccess(t('ड्राफ्ट सेव हो गया। मरीज को अभी सूचना नहीं भेजी गई है।', 'Draft saved. The patient has not been notified.'));
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : t('ड्राफ्ट सेव नहीं हुआ।', 'Unable to save draft.'));
    } finally { setBusy(false); }
  };

  const confirm = async () => {
    if (!selected) return;
    if (JSON.stringify(editorContent) !== JSON.stringify(selected.version?.content ?? EMPTY_CONTENT)) {
      setError(t('पहले बदलाव सेव करें। बिना सेव किए टेक्स्ट की पुष्टि नहीं होगी।', 'Save your edits first. Unsaved text cannot be confirmed.'));
      return;
    }
    if (!window.confirm(t('क्या आपने दवाइयाँ, खुराक, जांच और फॉलो-अप जाँच लिए हैं? पुष्टि के बाद मरीज को सूचना मिलेगी।', 'Have you checked medicines, doses, tests and follow-up? Confirming will notify the patient.'))) return;
    setBusy(true); setError(''); setSuccess('');
    try {
      await clinicalPrescriptionsApi.confirm(selected.id);
      setSuccess(t('डॉक्टर की पुष्टि दर्ज हुई। मरीज के इनबॉक्स में सूचना बनाई गई है।', 'Doctor confirmation recorded. A patient inbox notification was created.'));
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : t('पर्ची जारी नहीं हो सकी।', 'Unable to issue prescription.'));
    } finally { setBusy(false); }
  };

  const updateClinicalConsent = async () => {
    const nextValue = !clinicalConsentGranted;
    if (nextValue && !window.confirm(t(
      'मैं सहमति देता/देती हूँ कि AYUVDWAR पर मेरी चुनी हुई डॉक्टर परामर्श सेवा के लिए आवश्यक क्लिनिकल जानकारी और पर्ची सुरक्षित रूप से दर्ज की जा सकती है। मैं यह सहमति कभी भी वापस ले सकता/सकती हूँ।',
      'I consent to the necessary clinical consultation details and prescription being securely recorded in AYUVDWAR for my chosen doctor consultation. I can withdraw this consent at any time.'
    ))) return;
    setBusy(true); setError(''); setSuccess('');
    try {
      await patientApi.updateConsent({ purpose: 'CLINICAL_CONSULTATION', isGranted: nextValue, consentVersion: '1.0' });
      setClinicalConsentGranted(nextValue);
      setSuccess(nextValue ? t('क्लिनिकल परामर्श की सहमति सक्रिय हो गई।', 'Clinical consultation consent is now active.') : t('क्लिनिकल परामर्श की सहमति वापस ले ली गई।', 'Clinical consultation consent has been withdrawn.'));
    } catch (err) { setError(err instanceof ApiClientError ? err.message : t('सहमति अपडेट नहीं हुई।', 'Unable to update consent.')); }
    finally { setBusy(false); }
  };
  const markRead = async (id: string) => {
    try {
      await clinicalPrescriptionsApi.markNotificationRead(id);
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : t('सूचना अपडेट नहीं हुई।', 'Unable to update notification.'));
    }
  };

  if (!user || (!isDoctor && user.role !== 'PATIENT')) {
    return <section className="card"><h2>{t('अनुमति उपलब्ध नहीं', 'Access unavailable')}</h2></section>;
  }

  return (
    <section style={{ maxWidth: 1040, margin: '1.5rem auto', padding: '0 0.75rem' }}>
      <style>{'@media print { body * { visibility: hidden !important; } .clinical-prescription-print-target, .clinical-prescription-print-target * { visibility: visible !important; } .clinical-prescription-print-target { position: absolute !important; inset: 0 auto auto 0 !important; width: 100% !important; max-width: none !important; box-shadow: none !important; border: 0 !important; } .clinical-prescription-print-target button { display: none !important; } }'}</style>
      <div className="card" style={{ marginBottom: '1rem' }}>
        <h1 style={{ marginTop: 0, color: 'var(--nitya-deep-emerald)' }}>
          {isDoctor ? t('डॉक्टर पर्ची समीक्षा', 'Doctor prescription review') : t('मेरी डिजिटल पर्चियाँ', 'My digital prescriptions')}
        </h1>
        <p>{isDoctor
          ? t('ड्राफ्ट की जाँच करें, जरूरत हो तो बदलाव करें और मरीज को जारी करने से पहले स्वयं पुष्टि करें।', 'Review each draft, edit if needed, and personally confirm before issuing it to the patient.')
          : t('यहाँ केवल डॉक्टर द्वारा पुष्टि की गई पर्चियाँ दिखाई देती हैं।', 'Only prescriptions confirmed by your doctor appear here.')}</p>
        {unreadCount > 0 && !isDoctor && <p role="status">{t('नई सूचनाएँ:', 'New notifications:')} {unreadCount}</p>}
        {error && <p role="alert" style={{ color: '#b42318' }}>{error}</p>}
        {success && <p role="status" style={{ color: '#087443' }}>{success}</p>}
        <button className="btn btn-secondary" type="button" onClick={() => void load()} disabled={loading || busy}>
          {t('रीफ्रेश करें', 'Refresh')}
        </button>
        <section aria-live="polite" style={{ marginTop: 14, padding: 12, border: '1px solid #d8e2dc', borderRadius: 10 }}>
          <h2 style={{ marginTop: 0 }}>{isDoctor ? t('वीडियो कॉल रिक्वेस्ट', 'Video call requests') : t('मेरी वीडियो कॉल', 'My video consultations')}</h2>
          {videoInvitations.length === 0
            ? <p>{t('अभी कोई सक्रिय वीडियो कॉल रिक्वेस्ट नहीं है।', 'There are no active video call requests right now.')}</p>
            : videoInvitations.map((invitation) => (
              <div key={invitation.encounterId} style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between', padding: '10px 0', borderTop: '1px solid #e5ebe7' }}>
                <span>
                  <strong>{isDoctor ? invitation.patientDisplayName : invitation.doctorDisplayName}</strong>
                  <br /><small>{invitation.callStatus === 'IN_CALL' ? t('डॉक्टर ने कॉल स्वीकार की है', 'Doctor accepted the call') : t('डॉक्टर की स्वीकृति बाकी है', 'Waiting for doctor acceptance')}</small>
                </span>
                {isDoctor && invitation.callStatus === 'WAITING_FOR_DOCTOR' && (
                  <button type="button" className="btn btn-primary" disabled={Boolean(videoBusyId)} onClick={() => void acceptVideoInvitation(invitation.encounterId)}>
                    {videoBusyId === invitation.encounterId ? t('स्वीकार हो रहा है…', 'Accepting…') : t('कॉल स्वीकार करें', 'Accept call')}
                  </button>
                )}
                {!isDoctor && invitation.callStatus === 'IN_CALL' && <span role="status">{t('कॉल शुरू होने के लिए तैयार', 'Call is ready to join')}</span>}
              </div>
            ))}
          <small>{t('स्थिति हर 10 सेकंड में अपडेट होती है। यह सूची स्वयं कैमरा/माइक कॉल नहीं जोड़ती।', 'Status refreshes every 10 seconds. This list does not itself connect camera or microphone.')}</small>
        </section>
      </div>

      {loading ? <div className="card">{t('पर्चियाँ लोड हो रही हैं…', 'Loading prescriptions…')}</div> : isDoctor ? (
        <>
        <div className="card" style={{ marginBottom: '1rem' }}>
          <h2>{t('नया मरीज परामर्श', 'Start a patient consultation')}</h2>
          <p>{t('मरीज से उसकी AYUVDWAR Patient ID लें। केवल वही मरीज आगे बढ़ेगा जिसकी क्लिनिकल परामर्श सहमति सक्रिय है।', 'Ask the patient for their AYUVDWAR Patient ID. Only a patient with active clinical consultation consent can proceed.')}</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: 10, alignItems: 'end' }}>
            <label>{t('मरीज की ID', 'Patient ID')}<input value={patientCode} onChange={(e) => { setPatientCode(e.target.value.toUpperCase()); setPatientMatch(null); }} placeholder="NA-P-XXXXXXXX" autoComplete="off" /></label>
            <button type="button" className="btn btn-secondary" disabled={busy || !patientCode.trim()} onClick={() => void lookupPatient()}>{t('मरीज और सहमति जाँचें', 'Verify patient & consent')}</button>
            <label>{t('परामर्श का प्रकार', 'Consultation type')}<select value={consultationMode} onChange={(e) => setConsultationMode(e.target.value as ConsultationEncounter['mode'])} disabled={Boolean(activeEncounter)}>
              <option value="IN_CLINIC">{t('क्लिनिक में', 'In clinic')}</option>
              <option value="AUDIO">{t('ऑडियो', 'Audio')}</option>
              <option value="VIDEO">{t('वीडियो', 'Video')}</option>
            </select></label>
          </div>
          {patientMatch && <div style={{ marginTop: 10, padding: 10, borderRadius: 8, background: '#edf7f2' }}>
            <strong>{patientMatch.displayName}</strong> • {patientMatch.patientCode}
            <p style={{ margin: '4px 0' }}>{t('क्लिनिकल सहमति सक्रिय है।', 'Clinical consent is active.')}</p>
            {!activeEncounter && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void startConsultation()}>{t('परामर्श शुरू करें', 'Start consultation')}</button>}
          </div>}
          {activeEncounters.length > 0 && <div style={{ marginTop: 12 }}>
            <h3>{t('पहले से शुरू परामर्श', 'Previously started consultations')}</h3>
            {activeEncounters.map((encounter) => <div key={encounter.id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: 8, borderBottom: '1px solid #e1e8e3' }}>
              <span><strong>{encounter.patientDisplayName}</strong> • {encounter.patientCode ?? '—'}<br /><small>{t('शुरू:', 'Started:')} {prettyDate(encounter.startedAt)} • {encounter.mode}</small></span>
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setActiveEncounter(encounter)}>{t('फिर से खोलें', 'Resume')}</button>
            </div>)}
          </div>}
          {activeEncounter && <div style={{ marginTop: 10, padding: 10, border: '1px solid #d8e2dc', borderRadius: 8 }}>
            <strong>{activeEncounter.patientDisplayName ? activeEncounter.patientDisplayName + ' • ' : ''}{t('परामर्श स्थिति:', 'Consultation status:')} {activeEncounter.status === 'IN_PROGRESS' ? t('जारी है', 'In progress') : t('पूरा हुआ', 'Completed')}</strong>
            <p>{t('परामर्श समाप्त होने के बाद ही पर्ची का ड्राफ्ट बनेगा।', 'The prescription draft is created only after the consultation is completed.')}</p>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void finishConsultationAndCreateDraft()}>{activeEncounter.status === 'COMPLETED' ? t('पर्ची ड्राफ्ट बनाएँ', 'Create prescription draft') : t('परामर्श समाप्त करें और पर्ची बनाएँ', 'End consultation & create prescription')}</button>
          </div>}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: '1rem' }}>
          <div className="card">
            <h2>{t('आपकी पर्चियाँ', 'Your prescriptions')}</h2>
            {doctorItems.length === 0 && <p>{t('अभी कोई पर्ची उपलब्ध नहीं है।', 'No prescriptions are available yet.')}</p>}
            {doctorItems.map((item) => (
              <button key={item.id} type="button" onClick={() => setSelectedId(item.id)}
                aria-pressed={selectedId === item.id}
                style={{ display: 'block', width: '100%', textAlign: 'left', padding: '0.8rem', marginBottom: '0.5rem', borderRadius: 10, border: selectedId === item.id ? '2px solid var(--nitya-deep-emerald)' : '1px solid #d8e2dc', background: selectedId === item.id ? '#edf7f2' : '#fff', color: 'inherit' }}>
                <strong>{item.patientDisplayName} • {t('पर्ची', 'Prescription')} v{item.currentVersion}</strong>
                {item.patientCode && <div><small>{t('मरीज ID:', 'Patient ID:')} {item.patientCode}</small></div>}
                <div>{item.status === 'DRAFT' ? t('ड्राफ्ट — पुष्टि बाकी', 'Draft — confirmation pending') : item.status}</div>
                <small>{prettyDate(item.updatedAt)}</small>
              </button>
            ))}
          </div>
          <div className="card">
            {!selected ? <p>{t('समीक्षा के लिए पर्ची चुनें।', 'Select a prescription to review.')}</p> : <>
              <h2>{t('पर्ची की समीक्षा', 'Review prescription')} • v{selected.currentVersion}</h2>
              <p>{t('स्थिति:', 'Status:')} {selected.status}</p>
              {selected.status === 'ISSUED' && <p>{t('यह पर्ची पहले जारी हो चुकी है। बदलाव करने पर नया संस्करण बनेगा; पुराना संस्करण सुरक्षित रहेगा।', 'This prescription has already been issued. Editing creates a new version and preserves the previous one.')}</p>}
              <div style={{ display: 'grid', gap: '1rem' }}>
                <section>
                  <h3>{t('जाँचें / टेस्ट', 'Investigations / tests')}</h3>
                  {editorContent.investigations.map((item, index) => <div key={index} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))', gap: 8, padding: 10, marginBottom: 8, border: '1px solid #d8e2dc', borderRadius: 8 }}>
                    <label>{t('जाँच का नाम', 'Test name')}<input value={item.name} onChange={(e) => setEditorContent((prev) => ({ ...prev, investigations: prev.investigations.map((x, i) => i === index ? { ...x, name: e.target.value } : x) }))} /></label>
                    <label>{t('कोड (यदि हो)', 'Code (optional)')}<input value={item.code ?? ''} onChange={(e) => setEditorContent((prev) => ({ ...prev, investigations: prev.investigations.map((x, i) => i === index ? { ...x, code: e.target.value } : x) }))} /></label>
                    <label>{t('निर्देश', 'Instructions')}<input value={item.instructions ?? ''} onChange={(e) => setEditorContent((prev) => ({ ...prev, investigations: prev.investigations.map((x, i) => i === index ? { ...x, instructions: e.target.value } : x) }))} /></label>
                    <button type="button" className="btn btn-secondary" onClick={() => setEditorContent((prev) => ({ ...prev, investigations: prev.investigations.filter((_, i) => i !== index) }))}>{t('हटाएँ', 'Remove')}</button>
                  </div>)}
                  <button type="button" className="btn btn-secondary" disabled={editorContent.investigations.length >= 40} onClick={() => setEditorContent((prev) => ({ ...prev, investigations: [...prev.investigations, { name: '' }] }))}>{t('+ जाँच जोड़ें', '+ Add test')}</button>
                </section>
                <section>
                  <h3>{t('दवाइयाँ', 'Medicines')}</h3>
                  {editorContent.medicines.map((item, index) => <div key={index} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(145px,1fr))', gap: 8, padding: 10, marginBottom: 8, border: '1px solid #d8e2dc', borderRadius: 8 }}>
                    {([
                      ['name', t('दवा का नाम', 'Medicine name')], ['strength', t('ताकत', 'Strength')],
                      ['dosageForm', t('रूप (टैबलेट/सिरप)', 'Form (tablet/syrup)')], ['dose', t('एक बार की खुराक', 'Dose')],
                      ['route', t('कैसे लें (मुंह आदि)', 'Route')], ['frequency', t('कितनी बार', 'Frequency')],
                      ['duration', t('कितने दिन', 'Duration')], ['instructions', t('खास निर्देश', 'Extra instructions')],
                    ] as const).map(([key, label]) => <label key={key}>{label}<input value={item[key] ?? ''} onChange={(e) => setEditorContent((prev) => ({ ...prev, medicines: prev.medicines.map((x, i) => i === index ? { ...x, [key]: e.target.value } : x) }))} /></label>)}
                    <button type="button" className="btn btn-secondary" onClick={() => setEditorContent((prev) => ({ ...prev, medicines: prev.medicines.filter((_, i) => i !== index) }))}>{t('दवा हटाएँ', 'Remove medicine')}</button>
                  </div>)}
                  <button type="button" className="btn btn-secondary" disabled={editorContent.medicines.length >= 40} onClick={() => setEditorContent((prev) => ({ ...prev, medicines: [...prev.medicines, { name: '', strength: '', dosageForm: '', dose: '', route: '', frequency: '', duration: '' }] }))}>{t('+ दवा जोड़ें', '+ Add medicine')}</button>
                </section>
                <section>
                  <h3>{t('इंजेक्शन / इंजेक्टेबल', 'Injections / injectables')}</h3>
                  {editorContent.injectables.map((item, index) => <div key={index} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(145px,1fr))', gap: 8, padding: 10, marginBottom: 8, border: '1px solid #d8e2dc', borderRadius: 8 }}>
                    {([
                      ['name', t('नाम', 'Name')], ['strength', t('ताकत', 'Strength')], ['dose', t('खुराक', 'Dose')],
                      ['route', t('कैसे देना है', 'Route')], ['frequency', t('कितनी बार', 'Frequency')],
                      ['duration', t('कितने दिन', 'Duration')], ['setting', t('कहाँ देना है', 'Setting')],
                      ['instructions', t('निर्देश', 'Instructions')],
                    ] as const).map(([key, label]) => <label key={key}>{label}<input value={item[key] ?? ''} onChange={(e) => setEditorContent((prev) => ({ ...prev, injectables: prev.injectables.map((x, i) => i === index ? { ...x, [key]: e.target.value } : x) }))} /></label>)}
                    <p style={{ gridColumn: '1/-1', margin: 0 }}>{t('यह केवल योग्य स्वास्थ्यकर्मी द्वारा दिया जा सकता है।', 'Must be administered by a qualified healthcare professional.')}</p>
                    <button type="button" className="btn btn-secondary" onClick={() => setEditorContent((prev) => ({ ...prev, injectables: prev.injectables.filter((_, i) => i !== index) }))}>{t('हटाएँ', 'Remove')}</button>
                  </div>)}
                  <button type="button" className="btn btn-secondary" disabled={editorContent.injectables.length >= 20} onClick={() => setEditorContent((prev) => ({ ...prev, injectables: [...prev.injectables, { name: '', strength: '', dose: '', route: '', frequency: '', duration: '', administrationBy: 'QUALIFIED_HEALTHCARE_PROFESSIONAL' }] }))}>{t('+ इंजेक्शन जोड़ें', '+ Add injectable')}</button>
                </section>
                <section>
                  <h3>{t('फॉलो-अप / अस्पताल बुलाना', 'Follow-up / hospital visit')}</h3>
                  <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={editorContent.followUp.required} onChange={(e) => setEditorContent((prev) => ({ ...prev, followUp: { ...prev.followUp, required: e.target.checked, ...(!e.target.checked ? { reason: undefined, facilityName: undefined, facilityAddress: undefined, appointmentAt: undefined } : {}) } }))} />{t('मरीज को फॉलो-अप के लिए बुलाना है', 'Patient needs a follow-up visit')}</label>
                  {editorContent.followUp.required && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 8, marginTop: 8 }}>
                    <label>{t('कारण (ज़रूरी)', 'Reason (required)')}<input value={editorContent.followUp.reason ?? ''} onChange={(e) => setEditorContent((prev) => ({ ...prev, followUp: { ...prev.followUp, reason: e.target.value } }))} /></label>
                    <label>{t('क्लिनिक / अस्पताल', 'Clinic / hospital')}<input value={editorContent.followUp.facilityName ?? ''} onChange={(e) => setEditorContent((prev) => ({ ...prev, followUp: { ...prev.followUp, facilityName: e.target.value } }))} /></label>
                    <label>{t('पता', 'Address')}<input value={editorContent.followUp.facilityAddress ?? ''} onChange={(e) => setEditorContent((prev) => ({ ...prev, followUp: { ...prev.followUp, facilityAddress: e.target.value } }))} /></label>
                    <label>{t('तारीख और समय', 'Date and time')}<input type="datetime-local" value={toLocalDateTimeInput(editorContent.followUp.appointmentAt)} onChange={(e) => setEditorContent((prev) => ({ ...prev, followUp: { ...prev.followUp, appointmentAt: e.target.value ? new Date(e.target.value).toISOString() : undefined } }))} /></label>
                  </div>}
                </section>
                <section>
                  <h3>{t('डॉक्टर की सलाह', 'Doctor advice')}</h3>
                  <textarea value={editorContent.advice} onChange={(e) => setEditorContent((prev) => ({ ...prev, advice: e.target.value }))} rows={4} maxLength={4000} style={{ width: '100%', padding: 10, border: '1px solid #b9c9c0', borderRadius: 8 }} />
                  <button type="button" className="btn btn-secondary" disabled={voiceListening} onClick={() => {
                    const speechWindow = window as unknown as { SpeechRecognition?: SpeechRecognitionConstructor; webkitSpeechRecognition?: SpeechRecognitionConstructor };
                    const SpeechRecognition = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
                    if (!SpeechRecognition) { setError(t('इस ब्राउज़र में आवाज़ से लिखना उपलब्ध नहीं है। कृपया टाइप करें।', 'Voice dictation is not supported in this browser. Please type instead.')); return; }
                    const recognition = new SpeechRecognition();
                    recognition.lang = language === 'HI' ? 'hi-IN' : 'en-IN';
                    recognition.interimResults = false;
                    recognition.onresult = (event) => {
                      const transcript = Array.from(event.results).map((result) => result[0]?.transcript ?? '').join(' ').trim();
                      if (transcript) setEditorContent((prev) => ({ ...prev, advice: prev.advice ? prev.advice + '\\n' + transcript : transcript }));
                    };
                    recognition.onerror = () => { setError(t('आवाज़ साफ़ नहीं मिली। कृपया दोबारा बोलें या टाइप करें।', 'Voice was not captured clearly. Please retry or type instead.')); setVoiceListening(false); };
                    recognition.onend = () => setVoiceListening(false);
                    setVoiceListening(true);
                    recognition.start();
                  }}>{voiceListening ? t('सुन रहा है…', 'Listening…') : t('🎙️ सलाह बोलकर लिखें', '🎙️ Dictate advice')}</button>
                  <p style={{ fontSize: '0.82rem', color: 'var(--nitya-text-muted)' }}>{t('आवाज़ का टेक्स्ट केवल ड्राफ्ट में जोड़ा जाएगा। दवा, खुराक या इंजेक्शन की पहचान अपने आप नहीं होगी; डॉक्टर हर विवरण जाँचकर पुष्टि करेंगे।', 'Voice is transcribed into draft advice only. It does not identify medicines, doses or injections automatically; the doctor must review every detail.')}</p>
                </section>
              </div>
              {selected.hasIssuedHistory && <>
                <label htmlFor="amendment-reason" style={{ display: 'block', fontWeight: 700, margin: '0.8rem 0 0.3rem' }}>{t('बदलाव का कारण', 'Reason for amendment')}</label>
                <textarea id="amendment-reason" value={amendmentReason} onChange={(event) => setAmendmentReason(event.target.value)} rows={2} maxLength={500} style={{ width: '100%', padding: '0.7rem', borderRadius: 8, border: '1px solid #b9c9c0' }} />
              </>}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', marginTop: '0.8rem' }}>
                <button className="btn btn-secondary" type="button" disabled={busy} onClick={() => void saveDraft()}>{t('ड्राफ्ट सेव करें', 'Save draft')}</button>
                <button className="btn btn-primary" type="button" disabled={busy || selected.status === 'VOIDED'} onClick={() => void confirm()}>{t('जाँचकर पुष्टि करें और जारी करें', 'Review, confirm & issue')}</button>
              </div>
              <p style={{ fontSize: '0.85rem', color: 'var(--nitya-text-muted)' }}>{t('सुरक्षा: सिस्टम अपने आप दवा या खुराक जारी नहीं करता। अंतिम निर्णय डॉक्टर का है।', 'Safety: the system never issues medicines or doses automatically. The doctor makes the final decision.')}</p>
            </>}
          </div>
        </div>
        </>
      ) : (
        <div style={{ display: 'grid', gap: '1rem' }}>
          <div className="card">
            <h2>{t('डॉक्टर परामर्श की सहमति', 'Doctor consultation consent')}</h2>
            <p>{t('सहमति देने पर डॉक्टर आपकी परामर्श प्रक्रिया और डॉक्टर द्वारा पुष्टि की गई पर्ची AYUVDWAR में सुरक्षित रूप से दर्ज कर सकेंगे। सहमति के बिना नया परामर्श शुरू नहीं होगा। आप इसे कभी भी वापस ले सकते हैं।', 'When you consent, the doctor can record the consultation and doctor-confirmed prescription securely in AYUVDWAR. A new consultation cannot start without consent. You may withdraw consent at any time.')}</p>
            <p role="status">{clinicalConsentGranted ? t('स्थिति: सहमति सक्रिय', 'Status: Consent active') : t('स्थिति: सहमति नहीं दी गई', 'Status: Consent not granted')}</p>
            <button type="button" className={clinicalConsentGranted ? "btn btn-secondary" : "btn btn-primary"} disabled={busy} onClick={() => void updateClinicalConsent()}>{clinicalConsentGranted ? t('सहमति वापस लें', 'Withdraw consent') : t('मैं सहमति देता/देती हूँ', 'I give consent')}</button>
          </div>
          {notifications.length > 0 && <div className="card">
            <h2>{t('पर्ची की सूचनाएँ', 'Prescription notifications')}</h2>
            {notifications.map((item) => <div key={item.id} style={{ padding: '0.7rem 0', borderBottom: '1px solid #e1e8e3' }}>
              <strong>{item.title}</strong><p>{item.message}</p>
              <small>{prettyDate(item.createdAt)}</small>
              {!item.readAt && <button type="button" className="btn btn-secondary" onClick={() => void markRead(item.id)}>{t('पढ़ लिया', 'Mark as read')}</button>}
            </div>)}
          </div>}
          {patientItems.length === 0 ? <div className="card"><p>{t('अभी डॉक्टर द्वारा पुष्टि की गई कोई डिजिटल पर्ची उपलब्ध नहीं है।', 'No doctor-confirmed digital prescriptions are available yet.')}</p></div> :
            patientItems.map((item) => <article className={printingId === item.version.id ? "card clinical-prescription-print-target" : "card"} key={item.version.id}>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <h2 style={{ marginTop: 0 }}>{t('डिजिटल पर्ची', 'Digital prescription')} • v{item.version.version}</h2>
                <span className="badge">{item.isLatestIssuedVersion ? t('नवीनतम जारी', 'Latest issued') : t('पुराना संस्करण', 'Previous version')}</span>
              </div>
              <p>{t('डॉक्टर की पुष्टि:', 'Doctor confirmed:')} {prettyDate(item.version.confirmedAt)}</p>
              <button type="button" className="btn btn-secondary" onClick={() => {
                setPrintingId(item.version.id);
                window.requestAnimationFrame(() => window.print());
                window.onafterprint = () => setPrintingId('');
              }}>{t('प्रिंट / PDF में सेव करें', 'Print / Save as PDF')}</button>
              <h3>{t('जाँचें', 'Investigations')}</h3>
              {item.version.content.investigations.length ? <ul>{item.version.content.investigations.map((x, i) => <li key={i}>{x.name}{x.instructions ? ` — ${x.instructions}` : ''}</li>)}</ul> : <p>—</p>}
              <h3>{t('दवाइयाँ', 'Medicines')}</h3>
              {item.version.content.medicines.length ? item.version.content.medicines.map((x, i) => <div key={i} style={{ padding: '0.55rem 0', borderBottom: '1px solid #e1e8e3' }}>
                <strong>{x.name} ({x.strength})</strong><div>{x.dosageForm} • {x.dose} • {x.route}</div><div>{x.frequency} • {x.duration}</div>{x.instructions && <p>{x.instructions}</p>}
              </div>) : <p>—</p>}
              <h3>{t('इंजेक्शन / इंजेक्टेबल', 'Injectables')}</h3>
              {item.version.content.injectables.length ? item.version.content.injectables.map((x, i) => <div key={i}><strong>{x.name} ({x.strength})</strong><div>{x.dose} • {x.route} • {x.frequency} • {x.duration}</div><small>{t('केवल योग्य स्वास्थ्यकर्मी द्वारा दें।', 'Administration by a qualified healthcare professional only.')}</small></div>) : <p>—</p>}
              <h3>{t('फॉलो-अप', 'Follow-up')}</h3>
              {item.version.content.followUp.required ? <p>{item.version.content.followUp.reason || t('डॉक्टर से फॉलो-अप आवश्यक है।', 'Doctor follow-up is required.')}{item.version.content.followUp.facilityName ? ` • ${item.version.content.followUp.facilityName}` : ''}{item.version.content.followUp.appointmentAt ? ` • ${prettyDate(item.version.content.followUp.appointmentAt)}` : ''}</p> : <p>{t('विशेष फॉलो-अप दर्ज नहीं है।', 'No specific follow-up recorded.')}</p>}
              {item.version.content.advice && <><h3>{t('डॉक्टर की सलाह', 'Doctor advice')}</h3><p style={{ whiteSpace: 'pre-wrap' }}>{item.version.content.advice}</p></>}
              {item.version.amendmentReason && <p><strong>{t('बदलाव का कारण:', 'Amendment reason:')}</strong> {item.version.amendmentReason}</p>}
            </article>)}
        </div>
      )}
    </section>
  );
};
