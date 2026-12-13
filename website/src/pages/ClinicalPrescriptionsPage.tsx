import React, { useCallback, useEffect, useState } from 'react';
import { ApiClientError } from '../api/client';
import {
  clinicalPrescriptionsApi,
  type DoctorPrescription,
  type PatientPrescription,
  type PrescriptionContent,
  type PrescriptionNotification,
} from '../api/clinicalPrescriptions.api';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';

const EMPTY_CONTENT: PrescriptionContent = {
  investigations: [],
  medicines: [],
  injectables: [],
  followUp: { required: false },
  advice: '',
};

function prettyDate(value?: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

function contentJson(value: PrescriptionContent | null | undefined): string {
  return JSON.stringify(value ?? EMPTY_CONTENT, null, 2);
}

export const ClinicalPrescriptionsPage: React.FC = () => {
  const { user } = useAuth();
  const { t } = useLanguage();
  const isDoctor = user?.role === 'DOCTOR';
  const [doctorItems, setDoctorItems] = useState<DoctorPrescription[]>([]);
  const [patientItems, setPatientItems] = useState<PatientPrescription[]>([]);
  const [notifications, setNotifications] = useState<PrescriptionNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [selectedId, setSelectedId] = useState('');
  const [editorText, setEditorText] = useState('');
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
        const result = await clinicalPrescriptionsApi.listDoctor();
        setDoctorItems(result.items);
        setSelectedId((current) => current && result.items.some((item) => item.id === current)
          ? current
          : result.items[0]?.id ?? '');
      } else if (user?.role === 'PATIENT') {
        const [prescriptions, inbox] = await Promise.all([
          clinicalPrescriptionsApi.listPatient(),
          clinicalPrescriptionsApi.listNotifications(),
        ]);
        setPatientItems(prescriptions.items);
        setNotifications(inbox.items);
        setUnreadCount(inbox.unreadCount);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : t('जानकारी लोड नहीं हो सकी।', 'Unable to load prescriptions.'));
    } finally {
      setLoading(false);
    }
  }, [isDoctor, user?.role, t]);

  useEffect(() => { void load(); }, [load]);

  const selected = doctorItems.find((item) => item.id === selectedId) ?? null;
  useEffect(() => {
    setEditorText(contentJson(selected?.version?.content));
    setAmendmentReason('');
  }, [selectedId, selected?.currentVersion]);

  const saveDraft = async () => {
    if (!selected) return;
    setError('');
    setSuccess('');
    let parsed: PrescriptionContent;
    try {
      parsed = JSON.parse(editorText) as PrescriptionContent;
    } catch {
      setError(t('पर्ची का JSON सही नहीं है। कृपया टेक्स्ट ठीक करें।', 'The prescription JSON is invalid. Please correct it.'));
      return;
    }
    if (selected.status === 'ISSUED' && amendmentReason.trim().length < 5) {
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
    if (editorText.trim() !== contentJson(selected.version?.content).trim()) {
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
      </div>

      {loading ? <div className="card">{t('पर्चियाँ लोड हो रही हैं…', 'Loading prescriptions…')}</div> : isDoctor ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 0.8fr) minmax(0, 1.7fr)', gap: '1rem' }}>
          <div className="card">
            <h2>{t('आपकी पर्चियाँ', 'Your prescriptions')}</h2>
            {doctorItems.length === 0 && <p>{t('अभी कोई पर्ची उपलब्ध नहीं है।', 'No prescriptions are available yet.')}</p>}
            {doctorItems.map((item) => (
              <button key={item.id} type="button" onClick={() => setSelectedId(item.id)}
                aria-pressed={selectedId === item.id}
                style={{ display: 'block', width: '100%', textAlign: 'left', padding: '0.8rem', marginBottom: '0.5rem', borderRadius: 10, border: selectedId === item.id ? '2px solid var(--nitya-deep-emerald)' : '1px solid #d8e2dc', background: selectedId === item.id ? '#edf7f2' : '#fff', color: 'inherit' }}>
                <strong>{t('पर्ची', 'Prescription')} • v{item.currentVersion}</strong>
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
              <label htmlFor="clinical-prescription-json" style={{ display: 'block', fontWeight: 700, marginBottom: 6 }}>{t('पर्ची का विवरण (संपादन योग्य JSON)', 'Prescription details (editable JSON)')}</label>
              <textarea id="clinical-prescription-json" value={editorText} onChange={(event) => setEditorText(event.target.value)} rows={18} spellCheck={false} style={{ width: '100%', fontFamily: 'monospace', fontSize: '0.9rem', padding: '0.8rem', border: '1px solid #b9c9c0', borderRadius: 8 }} />
              {selected.status === 'ISSUED' && <>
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
      ) : (
        <div style={{ display: 'grid', gap: '1rem' }}>
          {notifications.length > 0 && <div className="card">
            <h2>{t('पर्ची की सूचनाएँ', 'Prescription notifications')}</h2>
            {notifications.map((item) => <div key={item.id} style={{ padding: '0.7rem 0', borderBottom: '1px solid #e1e8e3' }}>
              <strong>{item.title}</strong><p>{item.message}</p>
              <small>{prettyDate(item.createdAt)}</small>
              {!item.readAt && <button type="button" className="btn btn-secondary" onClick={() => void markRead(item.id)}>{t('पढ़ लिया', 'Mark as read')}</button>}
            </div>)}
          </div>}
          {patientItems.length === 0 ? <div className="card"><p>{t('अभी डॉक्टर द्वारा पुष्टि की गई कोई डिजिटल पर्ची उपलब्ध नहीं है।', 'No doctor-confirmed digital prescriptions are available yet.')}</p></div> :
            patientItems.map((item) => <article className="card" key={item.version.id}>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <h2 style={{ marginTop: 0 }}>{t('डिजिटल पर्ची', 'Digital prescription')} • v{item.version.version}</h2>
                <span className="badge">{item.isLatestIssuedVersion ? t('नवीनतम जारी', 'Latest issued') : t('पुराना संस्करण', 'Previous version')}</span>
              </div>
              <p>{t('डॉक्टर की पुष्टि:', 'Doctor confirmed:')} {prettyDate(item.version.confirmedAt)}</p>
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
