import React, { useEffect, useMemo, useState } from 'react';
import { ApiClientError } from '../api/client';
import { medicalMemoryApi, type MedicalMemoryDocument, type MedicalMemorySampleTracking, type UploadMedicalMemoryInput } from '../api/medicalMemory.api';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';

interface Props { onNavigate: (route: { page: 'AUTH'; initialMode: 'LOGIN' }) => void; }

const getLocalDateInputValue = (): string => { const now = new Date(); const month = String(now.getMonth() + 1).padStart(2, '0'); const day = String(now.getDate()).padStart(2, '0'); return `${now.getFullYear()}-${month}-${day}`; };

const sampleStatusLabel = (status: MedicalMemorySampleTracking['status'], t: (hi: string, en: string) => string) => {
  const labels: Record<MedicalMemorySampleTracking['status'], [string, string]> = {
    SAMPLE_COLLECTED: ['सैंपल एकत्र', 'Sample collected'],
    RECEIVED_AT_LAB: ['लैब में प्राप्त', 'Received at lab'],
    PROCESSING: ['जाँच जारी', 'Processing'],
    REPORT_READY: ['रिपोर्ट तैयार', 'Report ready'],
    RECOLLECTION_REQUIRED: ['दोबारा सैंपल चाहिए', 'Recollection required'],
    REJECTED: ['सैंपल अस्वीकृत', 'Sample rejected'],
  };
  return t(...labels[status]);
};

const categoryLabel = (category: MedicalMemoryDocument['category'], t: (hi: string, en: string) => string) => {
  const labels: Record<MedicalMemoryDocument['category'], [string, string]> = {
    PRESCRIPTION: ['डॉक्टर की पर्ची', 'Prescription'],
    DISCHARGE_SUMMARY: ['डिस्चार्ज सारांश', 'Discharge summary'],
    DIAGNOSTIC_REPORT: ['जाँच रिपोर्ट', 'Diagnostic report'],
    LAB_REPORT: ['लैब रिपोर्ट', 'Lab report'],
    IMAGING_SCAN: ['स्कैन / इमेजिंग', 'Imaging / scan'],
    VACCINATION_RECORD: ['टीकाकरण रिकॉर्ड', 'Vaccination record'],
    OTHER: ['अन्य रिकॉर्ड', 'Other record'],
  };
  return t(...labels[category]);
};

export const MedicalMemoryPage: React.FC<Props> = ({ onNavigate }) => {
  const { user, isInitializing } = useAuth();
  const { t } = useLanguage();
  const [items, setItems] = useState<MedicalMemoryDocument[]>([]);
  const [sampleTrackings, setSampleTrackings] = useState<MedicalMemorySampleTracking[]>([]);
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<MedicalMemoryDocument['category'] | 'ALL'>('ALL');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [downloadError, setDownloadError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [uploadSuccess, setUploadSuccess] = useState('');
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadCategory, setUploadCategory] = useState<MedicalMemoryDocument['category']>('PRESCRIPTION');
  const [uploadDoctor, setUploadDoctor] = useState('');
  const [uploadFacility, setUploadFacility] = useState('');
  const [uploadDate, setUploadDate] = useState(getLocalDateInputValue());
  const [uploadNotes, setUploadNotes] = useState('');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadConsent, setUploadConsent] = useState(false);

  useEffect(() => {
    if (isInitializing) return;
    if (!user || user.role !== 'PATIENT') { setLoading(false); return; }
    let active = true;
    medicalMemoryApi.list().then((result) => {
      if (active) { setItems(result.items || []); setSampleTrackings(result.sampleTrackings || []); }
    }).catch((err: unknown) => {
      if (!active) return;
      setError(err instanceof ApiClientError ? err.message : t('मेडिकल रिकॉर्ड लोड नहीं हो पाए।', 'Could not load medical records.'));
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [user, isInitializing, t]);

  const handleRefresh = async () => {
    setRefreshing(true);
    setError('');
    try {
      const result = await medicalMemoryApi.list();
      setItems(result.items || []);
      setSampleTrackings(result.sampleTrackings || []);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : t('मेडिकल रिकॉर्ड रीफ्रेश नहीं हो पाए।', 'Could not refresh medical records.'));
    } finally {
      setRefreshing(false);
    }
  };

  const handleUpload = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setUploadError('');
    setUploadSuccess('');
    if (!uploadFile) { setUploadError(t('कृपया PDF, JPG या PNG फाइल चुनें।', 'Please choose a PDF, JPG or PNG file.')); return; }
    if (uploadFile.size > 10 * 1024 * 1024) { setUploadError(t('फाइल 10 MB से बड़ी है। कृपया छोटी फाइल चुनें।', 'The file is larger than 10 MB. Please choose a smaller file.')); return; }
    if (!uploadConsent) { setUploadError(t('अपलोड से पहले मेडिकल रिकॉर्ड प्रोसेसिंग की सहमति जरूरी है।', 'Consent to medical-record processing is required before upload.')); return; }
    const allowedTypes = ['application/pdf', 'image/png', 'image/jpeg'];
    if (!allowedTypes.includes(uploadFile.type)) { setUploadError(t('केवल PDF, JPG या PNG फाइल स्वीकार है।', 'Only PDF, JPG or PNG files are accepted.')); return; }
    setUploading(true);
    try {
      const fileContentBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error(t('फाइल पढ़ी नहीं जा सकी।', 'Could not read the selected file.')));
        reader.onload = () => { const result = String(reader.result || ''); const comma = result.indexOf(','); if (comma < 0) reject(new Error(t('फाइल का डेटा सही नहीं है।', 'The file data is invalid.'))); else resolve(result.slice(comma + 1)); };
        reader.readAsDataURL(uploadFile);
      });
      const input: UploadMedicalMemoryInput = { title: uploadTitle.trim(), category: uploadCategory, doctorName: uploadDoctor.trim() || undefined, hospitalOrLabName: uploadFacility.trim() || undefined, reportDate: uploadDate, notes: uploadNotes.trim() || undefined, fileName: uploadFile.name, mimeType: uploadFile.type as UploadMedicalMemoryInput['mimeType'], fileContentBase64, grantCareRecordConsent: true };
      await medicalMemoryApi.upload(input);
      setUploadSuccess(t('आपका मेडिकल रिकॉर्ड सुरक्षित रूप से अपलोड हो गया।', 'Your medical record was uploaded successfully.'));
      setUploadTitle(''); setUploadDoctor(''); setUploadFacility(''); setUploadNotes(''); setUploadFile(null); setUploadConsent(false);
      const fileInput = document.getElementById('medical-memory-file') as HTMLInputElement | null; if (fileInput) fileInput.value = '';
      try {
        const result = await medicalMemoryApi.list();
        setItems(result.items || []);
        setSampleTrackings(result.sampleTrackings || []);
      } catch {
        setError(t('रिकॉर्ड अपलोड हो गया है, लेकिन टाइमलाइन रीफ्रेश नहीं हो सकी। रीफ्रेश बटन दबाएँ।', 'The record was uploaded, but the timeline could not refresh. Use the refresh button.'));
      }
    } catch (err) { setUploadError(err instanceof ApiClientError ? err.message : err instanceof Error ? err.message : t('रिकॉर्ड अपलोड नहीं हो सका। कृपया दोबारा कोशिश करें।', 'Could not upload the record. Please try again.')); }
    finally { setUploading(false); }
  };
  const handleDownload = async (item: MedicalMemoryDocument) => {
    setDownloadingId(item.id);
    setDownloadError('');
    try {
      await medicalMemoryApi.download(item.id);
    } catch (err) {
      setDownloadError(err instanceof ApiClientError ? err.message : t('फाइल डाउनलोड नहीं हो सकी।', 'Could not download this file.'));
    } finally {
      setDownloadingId(null);
    }
  };

  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return [...items]
      .filter((item) => categoryFilter === 'ALL' || item.category === categoryFilter)
      .filter((item) => !needle || [item.title, item.doctorName, item.hospitalOrLabName, item.partnerDisplayName, item.notes, item.originalFileName, item.category]
        .filter(Boolean).join(' ').toLocaleLowerCase().includes(needle))
      .sort((a, b) => b.reportDate.localeCompare(a.reportDate));
  }, [items, query, categoryFilter]);

  if (isInitializing || loading) return <section className="card" aria-live="polite">{t('आपकी मेडिकल हिस्ट्री तैयार हो रही है…', 'Loading your medical history…')}</section>;
  if (!user || user.role !== 'PATIENT') return <section className="card"><h1>{t('स्मार्ट मेडिकल मेमोरी', 'Smart Medical Memory')}</h1><p>{t('अपनी मेडिकल हिस्ट्री देखने के लिए मरीज खाते से लॉगिन करें।', 'Sign in with a patient account to view your medical history.')}</p><button className="btn btn-primary" onClick={() => onNavigate({ page: 'AUTH', initialMode: 'LOGIN' })}>{t('लॉगिन करें', 'Sign in')}</button></section>;

  return <section style={{ maxWidth: 900, margin: '0 auto' }}>
    <div className="card" style={{ marginBottom: '1rem' }}>
      <h1 style={{ marginTop: 0 }}>{t('मेरी स्मार्ट मेडिकल मेमोरी', 'My Smart Medical Memory')}</h1>
      <p>{t('आपकी पर्चियाँ, जाँच और मेडिकल रिपोर्ट तारीख के अनुसार एक जगह।', 'Your prescriptions, tests and medical reports in one place, ordered by date.')}</p>
      <label htmlFor="medical-memory-search"><strong>{t('पुराना रिकॉर्ड खोजें', 'Search past records')}</strong></label>
      <input id="medical-memory-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('डॉक्टर, अस्पताल या रिपोर्ट खोजें…', 'Search doctor, hospital or report…')} style={{ width: '100%', boxSizing: 'border-box', padding: '0.8rem', marginTop: '.45rem', border: '1px solid var(--nitya-border)', borderRadius: 'var(--radius-sm)', font: 'inherit' }} />
      <p style={{ fontSize: '.86rem', color: 'var(--nitya-text-secondary)' }}>{t('अभी खोज रिकॉर्ड के शीर्षक, डॉक्टर, अस्पताल और आपके लिखे नोट्स में होती है। पर्ची से दवाइयों की AI पहचान अगला चरण है।', 'Search currently checks record titles, doctors, facilities and your notes. AI medicine extraction from prescription files is a later phase.')}</p>
      <label htmlFor="medical-memory-category" style={{ display: 'block', marginTop: '.8rem' }}><strong>{t('रिकॉर्ड का प्रकार', 'Record type')}</strong></label>
      <select id="medical-memory-category" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value as MedicalMemoryDocument['category'] | 'ALL')} style={{ width: '100%', boxSizing: 'border-box', padding: '0.8rem', marginTop: '.45rem', border: '1px solid var(--nitya-border)', borderRadius: 'var(--radius-sm)', font: 'inherit', background: 'var(--nitya-surface)' }}>
        <option value="ALL">{t('सभी रिकॉर्ड', 'All records')}</option>
        <option value="PRESCRIPTION">{t('डॉक्टर की पर्ची', 'Prescriptions')}</option>
        <option value="LAB_REPORT">{t('लैब रिपोर्ट', 'Lab reports')}</option>
        <option value="DIAGNOSTIC_REPORT">{t('जाँच रिपोर्ट', 'Diagnostic reports')}</option>
        <option value="DISCHARGE_SUMMARY">{t('डिस्चार्ज सारांश', 'Discharge summaries')}</option>
        <option value="IMAGING_SCAN">{t('स्कैन / इमेजिंग', 'Scans / imaging')}</option>
        <option value="VACCINATION_RECORD">{t('टीकाकरण रिकॉर्ड', 'Vaccination records')}</option>
        <option value="OTHER">{t('अन्य रिकॉर्ड', 'Other records')}</option>
      </select>
    </div>
    {sampleTrackings.length > 0 && <div className="card" style={{ marginBottom: '1rem' }}>
      <h2 style={{ marginTop: 0 }}>{t('लैब सैंपल की स्थिति', 'Lab sample tracking')}</h2>
      <p>{t('आपके सैंपल की स्थिति लैब द्वारा अपडेट की जाती है।', 'Your sample status is updated by the laboratory.')}</p>
      <div style={{ display: 'grid', gap: '.75rem' }}>
        {sampleTrackings.map((sample) => <article key={sample.id} style={{ border: '1px solid var(--nitya-border)', borderRadius: 'var(--radius-sm)', padding: '1rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '.75rem', flexWrap: 'wrap' }}>
            <strong>{sampleStatusLabel(sample.status, t)}</strong>
            <span className="badge">{sample.sampleType}</span>
          </div>
          <p style={{ margin: '.4rem 0' }}>{t('सैंपल बारकोड:', 'Sample barcode:')} <code>{sample.sampleBarcode}</code></p>
          {sample.statusReason && (sample.status === 'RECOLLECTION_REQUIRED' || sample.status === 'REJECTED') && <p role="status" style={{ margin: '.45rem 0', padding: '.65rem', borderRadius: '8px', background: 'var(--nitya-surface, #f5f7f5)' }}><strong>{t('लैब का कारण:', 'Lab reason:')}</strong> {sample.statusReason}</p>}
          {sample.eventHistory.length > 0 && <ol style={{ margin: '.5rem 0 0', paddingLeft: '1.2rem' }}>
            {sample.eventHistory.map((event) => <li key={event.id} style={{ marginBottom: '.45rem' }}>
              {sampleStatusLabel(event.status as MedicalMemorySampleTracking['status'], t)} · {new Date(event.timestamp).toLocaleString()}
              {event.reason && <div style={{ marginTop: '.15rem', color: 'var(--nitya-text-secondary)' }}>{t('कारण:', 'Reason:')} {event.reason}</div>}
            </li>)}
          </ol>}
        </article>)}
      </div>
    </div>}
    <div className="card" style={{ marginBottom: '1rem' }}>
      <h2 style={{ marginTop: 0 }}>{t('नई पर्ची या रिपोर्ट जोड़ें', 'Add a prescription or report')}</h2>
      <p>{t('PDF, JPG या PNG फाइल चुनें। अधिकतम आकार 10 MB है।', 'Choose a PDF, JPG or PNG file. Maximum size is 10 MB.')}</p>
      <form onSubmit={(event) => void handleUpload(event)}>
        <label htmlFor="medical-memory-title"><strong>{t('रिकॉर्ड का नाम *', 'Record title *')}</strong></label>
        <input id="medical-memory-title" required minLength={2} maxLength={160} value={uploadTitle} onChange={(event) => setUploadTitle(event.target.value)} style={{ width: '100%', boxSizing: 'border-box', padding: '.75rem', margin: '.4rem 0 .8rem', font: 'inherit' }} />
        <label htmlFor="medical-memory-upload-category"><strong>{t('रिकॉर्ड का प्रकार *', 'Record type *')}</strong></label>
        <select id="medical-memory-upload-category" value={uploadCategory} onChange={(event) => setUploadCategory(event.target.value as MedicalMemoryDocument['category'])} style={{ width: '100%', boxSizing: 'border-box', padding: '.75rem', margin: '.4rem 0 .8rem', font: 'inherit' }}>
          <option value="PRESCRIPTION">{t('डॉक्टर की पर्ची', 'Prescription')}</option><option value="LAB_REPORT">{t('लैब रिपोर्ट', 'Lab report')}</option><option value="DIAGNOSTIC_REPORT">{t('जाँच रिपोर्ट', 'Diagnostic report')}</option><option value="DISCHARGE_SUMMARY">{t('डिस्चार्ज सारांश', 'Discharge summary')}</option><option value="IMAGING_SCAN">{t('स्कैन / इमेजिंग', 'Imaging / scan')}</option><option value="VACCINATION_RECORD">{t('टीकाकरण रिकॉर्ड', 'Vaccination record')}</option><option value="OTHER">{t('अन्य रिकॉर्ड', 'Other record')}</option>
        </select>
        <label htmlFor="medical-memory-doctor"><strong>{t('डॉक्टर का नाम (वैकल्पिक)', 'Doctor name (optional)')}</strong></label>
        <input id="medical-memory-doctor" maxLength={120} value={uploadDoctor} onChange={(event) => setUploadDoctor(event.target.value)} style={{ width: '100%', boxSizing: 'border-box', padding: '.75rem', margin: '.4rem 0 .8rem', font: 'inherit' }} />
        <label htmlFor="medical-memory-facility"><strong>{t('अस्पताल / लैब (वैकल्पिक)', 'Hospital / lab (optional)')}</strong></label>
        <input id="medical-memory-facility" maxLength={160} value={uploadFacility} onChange={(event) => setUploadFacility(event.target.value)} style={{ width: '100%', boxSizing: 'border-box', padding: '.75rem', margin: '.4rem 0 .8rem', font: 'inherit' }} />
        <label htmlFor="medical-memory-date"><strong>{t('पर्ची / रिपोर्ट की तारीख *', 'Prescription / report date *')}</strong></label>
        <input id="medical-memory-date" type="date" required value={uploadDate} onChange={(event) => setUploadDate(event.target.value)} style={{ width: '100%', boxSizing: 'border-box', padding: '.75rem', margin: '.4rem 0 .8rem', font: 'inherit' }} />
        <label htmlFor="medical-memory-notes"><strong>{t('नोट (वैकल्पिक)', 'Notes (optional)')}</strong></label>
        <textarea id="medical-memory-notes" maxLength={1000} rows={3} value={uploadNotes} onChange={(event) => setUploadNotes(event.target.value)} style={{ width: '100%', boxSizing: 'border-box', padding: '.75rem', margin: '.4rem 0 .8rem', font: 'inherit' }} />
        <label htmlFor="medical-memory-file"><strong>{t('फाइल चुनें *', 'Choose file *')}</strong></label>
        <input id="medical-memory-file" type="file" required accept="application/pdf,image/png,image/jpeg,.pdf,.png,.jpg,.jpeg" onChange={(event) => setUploadFile(event.target.files?.[0] || null)} style={{ display: 'block', width: '100%', margin: '.5rem 0 1rem' }} />
        <label style={{ display: 'flex', alignItems: 'flex-start', gap: '.6rem', margin: '.75rem 0' }}><input type="checkbox" checked={uploadConsent} onChange={(event) => setUploadConsent(event.target.checked)} required style={{ marginTop: '.25rem' }} /><span>{t('मैं सहमति देता/देती हूँ कि इस मेडिकल रिकॉर्ड को मेरी देखभाल के लिए सुरक्षित रूप से प्रोसेस और स्टोर किया जाए।', 'I consent to this medical record being securely processed and stored for my care.')}</span></label>
        <p style={{ fontSize: '.84rem', color: 'var(--nitya-text-secondary)' }}>{t('फाइल निजी मेडिकल स्टोरेज में रखी जाएगी। डॉक्टर के साथ साझा करना अलग अनुमति से होगा।', 'The file is stored in private medical storage. Sharing it with a doctor requires separate permission.')}</p>
        {uploadError && <div className="alert alert-error" role="alert">{uploadError}</div>}{uploadSuccess && <div className="alert" role="status">{uploadSuccess}</div>}
        <button type="submit" className="btn btn-primary" disabled={uploading || !uploadConsent || !uploadFile}>{uploading ? t('अपलोड हो रहा है…', 'Uploading…') : t('सुरक्षित रूप से अपलोड करें', 'Upload securely')}</button>
      </form>
    </div>

    <div className="card">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '.75rem', flexWrap: 'wrap' }}>
        <h2 style={{ marginTop: 0 }}>{t('मेडिकल टाइमलाइन', 'Medical timeline')}</h2>
        <div style={{ display: 'flex', alignItems: 'center', gap: '.6rem', flexWrap: 'wrap' }}>
          <span className="badge">{filtered.length} {t('रिकॉर्ड', 'records')}</span>
          <button type="button" className="btn btn-secondary" onClick={() => void handleRefresh()} disabled={refreshing || downloadingId !== null}>
            {refreshing ? t('रीफ्रेश हो रहा है…', 'Refreshing…') : t('रिकॉर्ड रीफ्रेश करें', 'Refresh records')}
          </button>
        </div>
      </div>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {downloadError && <div className="alert alert-error" role="alert">{downloadError}</div>}
      {!error && filtered.length === 0 && <p>{items.length ? t('इस खोज से कोई रिकॉर्ड नहीं मिला।', 'No records matched this search.') : t('अभी कोई मेडिकल रिकॉर्ड अपलोड नहीं है। पर्ची या रिपोर्ट अपलोड होने पर वे यहाँ दिखेंगे।', 'No medical records have been uploaded yet. Prescriptions and reports will appear here after upload.')}</p>}
      <div style={{ display: 'grid', gap: '.85rem' }}>
        {filtered.map((item) => <article key={item.id} style={{ border: '1px solid var(--nitya-border)', borderRadius: 'var(--radius-sm)', padding: '1rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '.75rem', flexWrap: 'wrap' }}>
            <strong>{item.title}</strong><span className="badge">{new Date(item.reportDate + 'T00:00:00').toLocaleDateString()}</span>
          </div>
          <p style={{ margin: '.45rem 0', color: 'var(--nitya-text-secondary)' }}>{categoryLabel(item.category, t)}</p>
          {item.doctorName && <p style={{ margin: '.25rem 0' }}>{t('डॉक्टर', 'Doctor')}: {item.doctorName}</p>}
          {(item.hospitalOrLabName || item.partnerDisplayName) && <p style={{ margin: '.25rem 0' }}>{t('अस्पताल / लैब', 'Hospital / lab')}: {item.hospitalOrLabName || item.partnerDisplayName}</p>}
          {item.notes && <p style={{ margin: '.45rem 0' }}>{item.notes}</p>}
          <p style={{ margin: '.4rem 0', fontSize: '.82rem', color: 'var(--nitya-text-secondary)' }}>{item.isLabVerifiedReport ? t('सत्यापित लैब द्वारा अपलोड', 'Uploaded by verified lab') : t('आपके द्वारा अपलोड', 'Uploaded by you')} · {item.originalFileName}</p>
          <button type="button" className="btn btn-secondary" disabled={downloadingId !== null} onClick={() => void handleDownload(item)}>
            {downloadingId === item.id ? t('डाउनलोड हो रहा है…', 'Downloading…') : t('मूल रिपोर्ट डाउनलोड करें', 'Download original record')}
          </button>
        </article>)}
      </div>
    </div>
    <div className="card" style={{ marginTop: '1rem' }}>
      <h2 style={{ marginTop: 0 }}>{t('दवाइयों की सुरक्षित याददाश्त — अगला चरण', 'Safe medicine memory — next phase')}</h2>
      <p>{t('पुरानी पर्ची में लिखी दवा को “पहले लिखी गई” के रूप में दिखाया जाएगा, “अभी चल रही है” तभी जब आप या डॉक्टर पुष्टि करें। हर जानकारी के साथ पर्ची की तारीख और डॉक्टर का संदर्भ रहेगा।', 'A medicine on an old prescription will be labelled “previously prescribed”. It will be labelled “currently taking” only after you or your clinician confirms it. Each item will retain its prescription date and doctor source.')}</p>
      <p style={{ fontSize: '.86rem', color: 'var(--nitya-text-secondary)' }}>{t('यह पेज इलाज या दवा बदलने की सलाह नहीं देता। आपात स्थिति में सीधे चिकित्सा सहायता लें।', 'This page does not advise treatment or medication changes. Seek medical help directly in an emergency.')}</p>
    </div>
  </section>;
};
