import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiClientError } from '../api/client';
import {
  medicalRecordsApi,
  type MedicalDocumentCategory,
  type MedicalDocumentRecord,
} from '../api/medicalRecords.api';
import type { AppPageRoute } from '../components/Navbar';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';

interface MedicalMemoryPageProps {
  onNavigate: (route: AppPageRoute) => void;
}

const CATEGORY_LABELS: Record<MedicalDocumentCategory, [string, string]> = {
  PRESCRIPTION: ['डॉक्टर की पर्ची', 'Prescription'],
  DISCHARGE_SUMMARY: ['डिस्चार्ज सारांश', 'Discharge summary'],
  DIAGNOSTIC_REPORT: ['जाँच रिपोर्ट', 'Diagnostic report'],
  LAB_REPORT: ['लैब रिपोर्ट', 'Lab report'],
  IMAGING_SCAN: ['एक्स-रे / स्कैन', 'Imaging / scan'],
  VACCINATION_RECORD: ['टीकाकरण रिकॉर्ड', 'Vaccination record'],
  OTHER: ['अन्य रिकॉर्ड', 'Other record'],
};

function formatDate(value: string, language: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(language === 'EN' ? 'en-IN' : 'hi-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
}

export const MedicalMemoryPage: React.FC<MedicalMemoryPageProps> = ({ onNavigate }) => {
  const { user, isInitializing } = useAuth();
  const { language, t } = useLanguage();
  const [records, setRecords] = useState<MedicalDocumentRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [error, setError] = useState<string | null>(null);

  const loadRecords = useCallback(async () => {
    if (!user || user.role !== 'PATIENT') {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const response = await medicalRecordsApi.listPatientRecords();
      setRecords(response.items ?? []);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : t('मेडिकल रिकॉर्ड लोड नहीं हो सके।', 'Could not load medical records.')
      );
    } finally {
      setIsLoading(false);
    }
  }, [user, t]);

  useEffect(() => {
    if (!isInitializing) void loadRecords();
  }, [isInitializing, loadRecords]);

  const filteredRecords = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase();
    return [...records]
      .filter((record) => !category || record.category === category)
      .filter((record) => {
        if (!needle) return true;
        return [
          record.title,
          record.doctorName,
          record.hospitalOrLabName,
          record.partnerDisplayName,
          record.notes,
          CATEGORY_LABELS[record.category]?.[0],
          CATEGORY_LABELS[record.category]?.[1],
        ].some((value) => String(value ?? '').toLocaleLowerCase().includes(needle));
      })
      .sort((a, b) => b.reportDate.localeCompare(a.reportDate));
  }, [records, search, category]);

  const handleDownload = async (record: MedicalDocumentRecord) => {
    setDownloadingId(record.id);
    setError(null);
    try {
      await medicalRecordsApi.downloadPatientRecord(record.id);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : t('मूल दस्तावेज़ नहीं खुल सका।', 'Could not open the original document.')
      );
    } finally {
      setDownloadingId(null);
    }
  };

  const fieldStyle: React.CSSProperties = {
    width: '100%',
    boxSizing: 'border-box',
    padding: '0.75rem',
    border: '1px solid var(--nitya-border)',
    borderRadius: 'var(--radius-sm)',
    background: 'var(--nitya-surface, #fff)',
    color: 'var(--nitya-text-primary)',
    font: 'inherit',
  };

  if (isInitializing || isLoading) {
    return <section className="card" aria-live="polite">{t('आपकी मेडिकल हिस्ट्री लोड हो रही है…', 'Loading your medical history…')}</section>;
  }

  if (!user || user.role !== 'PATIENT') {
    return (
      <section className="card">
        <h1>{t('मेरी मेडिकल मेमोरी', 'My Medical Memory')}</h1>
        <p>{t('यह सुविधा केवल मरीज के लॉगिन में उपलब्ध है।', 'This feature is available only to signed-in patient accounts.')}</p>
        <button className="btn btn-primary" onClick={() => onNavigate({ page: 'AUTH', initialMode: 'LOGIN' })}>
          {t('मरीज लॉगिन करें', 'Patient sign in')}
        </button>
      </section>
    );
  }

  return (
    <section style={{ maxWidth: 900, margin: '0 auto' }}>
      <div className="card" style={{ marginBottom: '1rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', flexWrap: 'wrap' }}>
          <div>
            <h1 style={{ margin: '0 0 0.4rem' }}>{t('मेरी मेडिकल मेमोरी', 'My Medical Memory')}</h1>
            <p style={{ margin: 0, color: 'var(--nitya-text-secondary)' }}>
              {t('आपकी पर्चियाँ, जाँच और रिपोर्ट एक ही जगह — तारीख के क्रम में।', 'Your prescriptions, tests and reports together in date order.')}
            </p>
          </div>
          <span className="badge badge-verified">{records.length} {t('रिकॉर्ड', 'records')}</span>
        </div>
        <div className="alert" role="note" style={{ marginTop: '1rem' }}>
          <strong>{t('ज़रूरी जानकारी:', 'Important:')}</strong>{' '}
          {t(
            'पुरानी पर्ची में लिखी दवाई का मतलब यह नहीं कि आप आज भी वह दवाई ले रहे हैं। दवाई की वर्तमान स्थिति डॉक्टर या आपकी पुष्टि से ही तय होगी।',
            'A medicine on an old prescription does not mean you still take it today. Current use must be confirmed by you or your clinician.'
          )}
        </div>
      </div>

      <div className="card" style={{ marginBottom: '1rem' }}>
        <div className="grid-2">
          <label>
            {t('रिकॉर्ड खोजें', 'Search records')}
            <input
              style={fieldStyle}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t('डॉक्टर, अस्पताल या रिपोर्ट का नाम', 'Doctor, facility or document name')}
            />
          </label>
          <label>
            {t('रिकॉर्ड का प्रकार', 'Record type')}
            <select style={fieldStyle} value={category} onChange={(event) => setCategory(event.target.value)}>
              <option value="">{t('सभी रिकॉर्ड', 'All records')}</option>
              {Object.entries(CATEGORY_LABELS).map(([value, labels]) => (
                <option key={value} value={value}>{t(labels[0], labels[1])}</option>
              ))}
            </select>
          </label>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', marginTop: '1rem' }}>
          <span style={{ color: 'var(--nitya-text-secondary)', fontSize: '0.9rem' }}>
            {t('दिखाए जा रहे रिकॉर्ड:', 'Records shown:')} {filteredRecords.length}
          </span>
          <button className="btn btn-outline" type="button" onClick={() => void loadRecords()}>
            {t('रिफ्रेश करें', 'Refresh')}
          </button>
        </div>
      </div>

      {error && <div className="alert alert-error" role="alert" style={{ marginBottom: '1rem' }}>{error}</div>}

      {filteredRecords.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: '2rem' }}>
          <h2>{records.length === 0 ? t('अभी कोई मेडिकल रिकॉर्ड नहीं है', 'No medical records yet') : t('कोई रिकॉर्ड नहीं मिला', 'No matching records')}</h2>
          <p style={{ color: 'var(--nitya-text-secondary)' }}>
            {records.length === 0
              ? t('जब आप अपनी पर्ची या रिपोर्ट अपलोड करेंगे, वे यहाँ तारीख के क्रम में दिखाई देंगी।', 'Prescriptions and reports you upload will appear here in date order.')
              : t('खोज या रिकॉर्ड प्रकार बदलकर देखें।', 'Try changing the search or record type.')}
          </p>
        </div>
      ) : (
        <div style={{ display: 'grid', gap: '0.85rem' }}>
          {filteredRecords.map((record) => (
            <article className="card" key={record.id} style={{ borderLeft: '4px solid var(--nitya-deep-emerald)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', flexWrap: 'wrap' }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center', marginBottom: '0.45rem' }}>
                    <span className="badge">{t(CATEGORY_LABELS[record.category]?.[0] ?? 'मेडिकल रिकॉर्ड', CATEGORY_LABELS[record.category]?.[1] ?? 'Medical record')}</span>
                    <span style={{ color: 'var(--nitya-text-secondary)', fontSize: '0.85rem' }}>{formatDate(record.reportDate, language)}</span>
                  </div>
                  <h2 style={{ margin: '0 0 0.4rem', fontSize: '1.15rem' }}>{record.title}</h2>
                  {record.doctorName && <p style={{ margin: '0.2rem 0' }}>{t('डॉक्टर:', 'Doctor:')} {record.doctorName}</p>}
                  {(record.hospitalOrLabName || record.partnerDisplayName) && (
                    <p style={{ margin: '0.2rem 0', color: 'var(--nitya-text-secondary)' }}>
                      {t('अस्पताल / लैब:', 'Hospital / Lab:')} {record.hospitalOrLabName || record.partnerDisplayName}
                    </p>
                  )}
                  {record.notes && <p style={{ margin: '0.5rem 0 0', color: 'var(--nitya-text-secondary)' }}>{record.notes}</p>}
                </div>
                <button
                  className="btn btn-primary"
                  type="button"
                  disabled={downloadingId === record.id}
                  onClick={() => void handleDownload(record)}
                >
                  {downloadingId === record.id ? t('खुल रहा है…', 'Opening…') : t('मूल पर्ची / रिपोर्ट खोलें', 'Open original')}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
};
