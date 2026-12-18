import React, { useCallback, useEffect, useState } from 'react';
import { ApiClientError } from '../api/client';
import {
  type LabSampleTrackingRecord,
  type MedicalDocumentAccessLogRecord,
  type MedicalDocumentCategory,
  type MedicalDocumentRecord,
  type MedicalDocumentShareRecord,
  type VerifiedProviderForSharing,
  medicalRecordsApi,
  triggerBase64FileDownload,
} from '../api/medicalRecords.api';
import type { AppPageRoute } from '../components/Navbar';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useDebouncedValue } from '../hooks/useDebouncedValue';

interface MedicalRecordsPageProps {
  onNavigate: (route: AppPageRoute) => void;
}

const CATEGORY_OPTIONS: Array<{
  value: MedicalDocumentCategory;
  hi: string;
  en: string;
}> = [
  { value: 'PRESCRIPTION', hi: 'डॉक्टर का पर्चा (Prescription)', en: 'Doctor Prescription' },
  { value: 'LAB_REPORT', hi: 'पैथोलॉजी लैब रिपोर्ट (Lab Report)', en: 'Pathology Lab Report' },
  { value: 'DIAGNOSTIC_REPORT', hi: 'डायग्नोस्टिक जांच (Diagnostic Report)', en: 'Diagnostic Report' },
  { value: 'IMAGING_SCAN', hi: 'एक्स-रे / स्कैन (Imaging / Scan)', en: 'X-Ray / Ultrasound / Scan' },
  { value: 'DISCHARGE_SUMMARY', hi: 'डिस्चार्ज समरी (Discharge Summary)', en: 'Hospital Discharge Summary' },
  { value: 'VACCINATION_RECORD', hi: 'टीकाकरण रिकॉर्ड (Vaccination)', en: 'Vaccination Record' },
  { value: 'OTHER', hi: 'अन्य स्वास्थ्य दस्तावेज़ (Other)', en: 'Other Medical Document' },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const MedicalRecordsPage: React.FC<MedicalRecordsPageProps> = ({
  onNavigate,
}) => {
  const { user } = useAuth();
  const { t } = useLanguage();

  const [activeTab, setActiveTab] = useState<
    'ALL_RECORDS' | 'UPLOAD' | 'LAB_REPORTS' | 'SHARING_AUDIT'
  >('ALL_RECORDS');

  const [records, setRecords] = useState<MedicalDocumentRecord[]>([]);
  const [sampleTrackings, setSampleTrackings] = useState<
    LabSampleTrackingRecord[]
  >([]);
  const [storageReady, setStorageReady] = useState<boolean>(false);
  const [storageStatus, setStorageStatus] = useState<string>('DISCONNECTED');
  const [verifiedProviders, setVerifiedProviders] = useState<VerifiedProviderForSharing[]>([]);
  const [shares, setShares] = useState<MedicalDocumentShareRecord[]>([]);
  const [accessLogs, setAccessLogs] = useState<MedicalDocumentAccessLogRecord[]>([]);

  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Filters
  const [filterCategory, setFilterCategory] = useState<string>('');
  const [filterSource, setFilterSource] = useState<string>('');
  const [filterFromDate, setFilterFromDate] = useState<string>('');
  const [filterToDate, setFilterToDate] = useState<string>('');
  const [filterSearch, setFilterSearch] = useState<string>('');
  const debouncedFilterSearch = useDebouncedValue(filterSearch, 300);

  // Upload Form
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadCategory, setUploadCategory] =
    useState<MedicalDocumentCategory>('PRESCRIPTION');
  const [uploadHospitalOrLab, setUploadHospitalOrLab] = useState('');
  const [uploadDoctorName, setUploadDoctorName] = useState('');
  const [uploadReportDate, setUploadReportDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [uploadNotes, setUploadNotes] = useState('');
  const [selectedFileName, setSelectedFileName] = useState('');
  const [selectedMimeType, setSelectedMimeType] = useState<
    'application/pdf' | 'image/png' | 'image/jpeg'
  >('application/pdf');
  const [selectedFileBase64, setSelectedFileBase64] = useState('');
  const [selectedFileSizeBytes, setSelectedFileSizeBytes] = useState(0);
  const [grantCareConsentOnUpload, setGrantCareConsentOnUpload] = useState(true);
  const [isUploading, setIsUploading] = useState(false);

  // Share Modal / Panel State
  const [sharingDoc, setSharingDoc] = useState<MedicalDocumentRecord | null>(null);
  const [shareRecipientId, setShareRecipientId] = useState('');
  const [sharePurpose, setSharePurpose] = useState(
    'Follow-up clinical consultation and report review'
  );
  const [shareExpiryHours, setShareExpiryHours] = useState(72);
  const [shareExplicitConsent, setShareExplicitConsent] = useState(false);
  const [isSharing, setIsSharing] = useState(false);

  // Detail Modal / Panel State
  const [detailDoc, setDetailDoc] = useState<MedicalDocumentRecord | null>(null);
  const [busyDocId, setBusyDocId] = useState<string | null>(null);

  const loadMedicalRecords = useCallback(async () => {
    if (!user || user.role !== 'PATIENT') return;
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const [listRes, providersRes, sharesRes] = await Promise.all([
        medicalRecordsApi.listMyRecords({
          category: filterCategory || undefined,
          sourceType: filterSource || undefined,
          fromDate: filterFromDate || undefined,
          toDate: filterToDate || undefined,
          search: debouncedFilterSearch.trim() || undefined,
        }),
        medicalRecordsApi.listVerifiedProviders().catch(() => ({ items: [] })),
        medicalRecordsApi
          .listMySharesAndAccessHistory()
          .catch(() => ({ shares: [], accessLogs: [] })),
      ]);

      setRecords(listRes.items);
      setSampleTrackings(listRes.sampleTrackings ?? []);
      setStorageReady(listRes.storageReady);
      setStorageStatus(listRes.storageStatus);
      setVerifiedProviders(providersRes.items);
      if (providersRes.items.length > 0) {
        setShareRecipientId((prev) => prev || providersRes.items[0].partnerProfileId);
      }
      setShares(sharesRes.shares);
      setAccessLogs(sharesRes.accessLogs);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      }
    } finally {
      setIsLoading(false);
    }
  }, [
    user,
    filterCategory,
    filterSource,
    filterFromDate,
    filterToDate,
    debouncedFilterSearch,
  ]);

  useEffect(() => {
    void loadMedicalRecords();
    const interval = window.setInterval(() => {
      void loadMedicalRecords();
    }, 60_000);
    return () => window.clearInterval(interval);
  }, [loadMedicalRecords]);

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg(null);
    const file = e.target.files?.[0];
    if (!file) {
      setSelectedFileName('');
      setSelectedFileBase64('');
      setSelectedFileSizeBytes(0);
      return;
    }

    const allowedTypes = ['application/pdf', 'image/png', 'image/jpeg'];
    if (!allowedTypes.includes(file.type)) {
      setErrorMsg(
        t(
          'अमान्य फ़ाइल प्रकार: केवल PDF, PNG या JPEG स्वास्थ्य रिपोर्ट अपलोड की जा सकती हैं।',
          'Unsupported file type: Only PDF, PNG, or JPEG medical reports are allowed.'
        )
      );
      e.target.value = '';
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setErrorMsg(
        t(
          'फ़ाइल का आकार 10 MB से अधिक नहीं हो सकता।',
          'File size cannot exceed 10 MB.'
        )
      );
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const resultStr = typeof reader.result === 'string' ? reader.result : '';
      const base64Part = resultStr.replace(/^data:[^;]+;base64,/i, '');
      setSelectedFileName(file.name);
      setSelectedMimeType(
        file.type as 'application/pdf' | 'image/png' | 'image/jpeg'
      );
      setSelectedFileBase64(base64Part);
      setSelectedFileSizeBytes(file.size);
    };
    reader.readAsDataURL(file);
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!selectedFileBase64 || !selectedFileName) {
      setErrorMsg(
        t(
          'कृपया अपलोड करने के लिए एक वैध PDF या छवि फ़ाइल चुनें।',
          'Please select a valid PDF or image file to upload.'
        )
      );
      return;
    }

    setIsUploading(true);
    try {
      await medicalRecordsApi.uploadMyRecord({
        title: uploadTitle.trim(),
        category: uploadCategory,
        hospitalOrLabName: uploadHospitalOrLab.trim() || undefined,
        doctorName: uploadDoctorName.trim() || undefined,
        reportDate: uploadReportDate,
        notes: uploadNotes.trim() || undefined,
        fileName: selectedFileName,
        mimeType: selectedMimeType,
        fileContentBase64: selectedFileBase64,
        grantCareRecordConsent: grantCareConsentOnUpload,
      });

      setUploadTitle('');
      setUploadHospitalOrLab('');
      setUploadDoctorName('');
      setUploadNotes('');
      setSelectedFileName('');
      setSelectedFileBase64('');
      setSelectedFileSizeBytes(0);

      setSuccessMsg(
        t(
          'आपका मेडिकल दस्तावेज़ निजी रूप से एन्क्रिप्टेड स्टोरेज में सुरक्षित कर लिया गया है।',
          'Your medical document has been securely verified and stored in your private vault.'
        )
      );
      setActiveTab('ALL_RECORDS');
      await loadMedicalRecords();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      }
    } finally {
      setIsUploading(false);
    }
  };

  const handleDownloadRecord = async (doc: MedicalDocumentRecord) => {
    setBusyDocId(doc.id);
    setErrorMsg(null);
    try {
      const payload = await medicalRecordsApi.downloadMyRecord(doc.id);
      triggerBase64FileDownload(
        payload.fileContentBase64,
        payload.fileName,
        payload.mimeType
      );
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      }
    } finally {
      setBusyDocId(null);
    }
  };

  const handleViewDetail = async (doc: MedicalDocumentRecord) => {
    setBusyDocId(doc.id);
    setErrorMsg(null);
    try {
      const fullDetail = await medicalRecordsApi.getRecordDetail(doc.id);
      setDetailDoc(fullDetail);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      }
    } finally {
      setBusyDocId(null);
    }
  };

  const handleDeleteRecord = async (doc: MedicalDocumentRecord) => {
    const confirmed = window.confirm(
      t(
        `क्या आप निश्चित रूप से "${doc.title}" को हटाना चाहते हैं? इसके सभी डॉक्टर साझाकरण तुरंत रद्द हो जाएंगे।`,
        `Are you sure you want to delete "${doc.title}"? All active doctor shares for this document will be immediately revoked.`
      )
    );
    if (!confirmed) return;

    setBusyDocId(doc.id);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await medicalRecordsApi.deleteMyRecord(doc.id);
      setSuccessMsg(
        t(
          'दस्तावेज़ निजी स्टोरेज से हटा दिया गया है और सभी साझाकरण रद्द कर दिए गए हैं।',
          'Document removed from private storage and all active shares revoked.'
        )
      );
      if (detailDoc?.id === doc.id) {
        setDetailDoc(null);
      }
      await loadMedicalRecords();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      }
    } finally {
      setBusyDocId(null);
    }
  };

  const handleShareSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sharingDoc) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!shareExplicitConsent) {
      setErrorMsg(
        t(
          'कृपया साझा करने से पहले अपनी स्पष्ट रोगी सहमति (DPDP Consent) की पुष्टि करें।',
          'Please confirm your explicit patient consent before sharing this medical record.'
        )
      );
      return;
    }

    setIsSharing(true);
    try {
      await medicalRecordsApi.shareRecord(sharingDoc.id, {
        recipientPartnerProfileId: shareRecipientId,
        purpose: sharePurpose.trim(),
        expiresInHours: Number(shareExpiryHours),
        explicitConsentConfirmed: true,
      });

      setSharingDoc(null);
      setShareExplicitConsent(false);
      setSuccessMsg(
        t(
          'चयनित सत्यापित डॉक्टर/प्रदाता को समय-सीमित पहुँच प्रदान कर दी गई है। आप इसे कभी भी रद्द कर सकते हैं।',
          'Time-bounded access granted to the selected verified healthcare provider. You can revoke it at any time.'
        )
      );
      await loadMedicalRecords();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      }
    } finally {
      setIsSharing(false);
    }
  };

  const handleRevokeShare = async (shareId: string) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await medicalRecordsApi.revokeShare(shareId);
      setSuccessMsg(
        t(
          'साझा पहुँच तुरंत रद्द कर दी गई है। संबंधित प्रदाता अब इस रिपोर्ट को नहीं देख सकता।',
          'Shared access revoked immediately. The provider can no longer view or download this report.'
        )
      );
      await loadMedicalRecords();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      }
    }
  };

  if (!user || user.role !== 'PATIENT') {
    return (
      <div className="card" style={{ maxWidth: 680, margin: '2rem auto' }}>
        <h2 style={{ color: 'var(--nitya-deep-emerald)', marginTop: 0 }}>
          {t('मेडिकल रिकॉर्ड एवं लैब रिपोर्ट', 'Medical Records & Lab Reports')}
        </h2>
        <p>
          {t(
            'यह निजी स्वास्थ्य रिकॉर्ड वॉल्ट केवल पंजीकृत मरीजों के लिए है। लैब पार्टनर और डॉक्टर पार्टनर पोर्टल का उपयोग करें।',
            'This private medical records vault is for authenticated patient accounts. Laboratory partners and doctors can manage reports in the Partner Portal.'
          )}
        </p>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => onNavigate({ page: 'PARTNER_ONBOARDING' })}
        >
          {t('पार्टनर पोर्टल खोलें', 'Open Partner Portal')}
        </button>
      </div>
    );
  }

  const labOnlyRecords = records.filter(
    (r) => r.sourceType === 'LAB_PARTNER_UPLOADED'
  );

  return (
    <div style={{ display: 'grid', gap: '1.5rem' }}>
      {/* HEADER BANNER */}
      <section
        className="card"
        style={{
          background:
            'linear-gradient(135deg, var(--nitya-deep-emerald) 0%, #0A6E58 100%)',
          color: '#FFFFFF',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            flexWrap: 'wrap',
            gap: '1rem',
          }}
        >
          <div>
            <span className="badge badge-gold">
              {t(
                'DPDP गोपनीयता एवं निजी मेडिकल वॉल्ट',
                'DPDP PRIVACY & PRIVATE MEDICAL VAULT'
              )}
            </span>
            <h1 style={{ margin: '0.6rem 0 0.35rem', fontSize: '1.65rem' }}>
              {t(
                'सुरक्षित मेडिकल रिकॉर्ड एवं पैथोलॉजी लैब रिपोर्ट',
                'Secure Medical Records & Pathology Lab Reports'
              )}
            </h1>
            <p style={{ margin: 0, opacity: 0.92, maxWidth: 740 }}>
              {t(
                'आपके सभी पर्चे, जांच रिपोर्ट और सत्यापित लैब रिपोर्ट निजी रूप से संग्रहीत हैं। बिना आपकी स्पष्ट सहमति के कोई भी डॉक्टर या अन्य व्यक्ति इन्हें नहीं देख सकता।',
                'All your prescriptions, diagnostic scans, and verified lab reports are stored privately. No doctor or third party can access them without your explicit, revocable consent.'
              )}
            </p>
          </div>
          <div
            style={{
              background: 'rgba(255,255,255,0.12)',
              padding: '0.85rem 1.1rem',
              borderRadius: '0.75rem',
              fontSize: '0.85rem',
            }}
          >
            <div>
              <strong>{t('निजी स्टोरेज स्थिति:', 'Private Vault Status:')}</strong>{' '}
              <span
                className={`badge ${storageReady ? 'badge-verified' : 'badge-gold'}`}
              >
                {storageReady
                  ? t('सक्रिय (CONNECTED)', 'CONNECTED')
                  : storageStatus}
              </span>
            </div>
            <div style={{ marginTop: '0.35rem' }}>
              {t('कुल दस्तावेज़:', 'Total Documents:')} <strong>{records.length}</strong>{' '}
              • {t('लैब रिपोर्ट:', 'Lab Reports:')}{' '}
              <strong>{labOnlyRecords.length}</strong>
            </div>
          </div>
        </div>

        {/* NAVIGATION TABS */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '0.6rem',
            marginTop: '1.25rem',
          }}
        >
          <button
            type="button"
            className="btn"
            style={{
              background:
                activeTab === 'ALL_RECORDS'
                  ? 'var(--nitya-gold)'
                  : 'rgba(255,255,255,0.14)',
              color:
                activeTab === 'ALL_RECORDS'
                  ? 'var(--nitya-text-primary)'
                  : '#FFFFFF',
              fontWeight: 700,
            }}
            onClick={() => setActiveTab('ALL_RECORDS')}
          >
            {t('1. मेरे सभी रिकॉर्ड', '1. All My Records')} ({records.length})
          </button>

          <button
            type="button"
            className="btn"
            style={{
              background:
                activeTab === 'UPLOAD'
                  ? 'var(--nitya-gold)'
                  : 'rgba(255,255,255,0.14)',
              color:
                activeTab === 'UPLOAD' ? 'var(--nitya-text-primary)' : '#FFFFFF',
              fontWeight: 700,
            }}
            onClick={() => setActiveTab('UPLOAD')}
          >
            {t('2. नया दस्तावेज़ अपलोड करें', '2. Upload Medical Record')}
          </button>

          <button
            type="button"
            className="btn"
            style={{
              background:
                activeTab === 'LAB_REPORTS'
                  ? 'var(--nitya-gold)'
                  : 'rgba(255,255,255,0.14)',
              color:
                activeTab === 'LAB_REPORTS'
                  ? 'var(--nitya-text-primary)'
                  : '#FFFFFF',
              fontWeight: 700,
            }}
            onClick={() => setActiveTab('LAB_REPORTS')}
          >
            {t('3. सत्यापित लैब रिपोर्ट', '3. Verified Lab Reports')} (
            {labOnlyRecords.length})
          </button>

          <button
            type="button"
            className="btn"
            style={{
              background:
                activeTab === 'SHARING_AUDIT'
                  ? 'var(--nitya-gold)'
                  : 'rgba(255,255,255,0.14)',
              color:
                activeTab === 'SHARING_AUDIT'
                  ? 'var(--nitya-text-primary)'
                  : '#FFFFFF',
              fontWeight: 700,
            }}
            onClick={() => setActiveTab('SHARING_AUDIT')}
          >
            {t(
              '4. डॉक्टर साझाकरण एवं ऑडिट लॉग',
              '4. Doctor Sharing & Audit Log'
            )}{' '}
            ({shares.filter((s) => s.status === 'ACTIVE').length})
          </button>
        </div>
      </section>

      {!storageReady && (
        <div
          className="card"
          role="status"
          style={{
            borderLeft: '4px solid var(--nitya-gold)',
            background: '#FFFDF5',
          }}
        >
          <strong>
            {t(
              'निजी क्लाउड स्टोरेज सूचना:',
              'Private Cloud Storage Notice:'
            )}
          </strong>{' '}
          {t(
            `Google Drive निजी स्टोरेज वर्तमान में ${storageStatus} स्थिति में है। नई फ़ाइल अपलोड करने के लिए Super Admin द्वारा Google Drive OAuth कनेक्ट होना आवश्यक है।`,
            `Google Drive private storage is currently ${storageStatus}. Uploading or downloading binary files requires Super Admin Google Drive OAuth connection.`
          )}
        </div>
      )}

      {errorMsg && (
        <div className="alert-banner alert-error" role="alert">
          {errorMsg}
        </div>
      )}

      {successMsg && (
        <div className="alert-banner alert-success" role="status">
          {successMsg}
        </div>
      )}

      {/* TAB 1: ALL RECORDS + FILTERS */}
      {activeTab === 'ALL_RECORDS' && (
        <>
          <section className="card">
            <h2
              style={{
                marginTop: 0,
                color: 'var(--nitya-deep-emerald)',
                fontSize: '1.15rem',
              }}
            >
              {t('रिकॉर्ड खोजें और फ़िल्टर करें', 'Search & Filter Medical Records')}
            </h2>
            <div className="grid-3">
              <div className="form-group">
                <label className="form-label">
                  {t('दस्तावेज़ श्रेणी', 'Document Category')}
                </label>
                <select
                  className="form-select"
                  value={filterCategory}
                  onChange={(e) => setFilterCategory(e.target.value)}
                >
                  <option value="">{t('सभी श्रेणियाँ', 'All Categories')}</option>
                  {CATEGORY_OPTIONS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {t(c.hi, c.en)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">
                  {t('स्रोत (Source)', 'Record Source')}
                </label>
                <select
                  className="form-select"
                  value={filterSource}
                  onChange={(e) => setFilterSource(e.target.value)}
                >
                  <option value="">{t('सभी स्रोत', 'All Sources')}</option>
                  <option value="PATIENT_UPLOADED">
                    {t('मरीज द्वारा अपलोड (Patient Uploaded)', 'Patient Uploaded')}
                  </option>
                  <option value="LAB_PARTNER_UPLOADED">
                    {t('सत्यापित लैब रिपोर्ट (Verified Lab)', 'Verified Lab Partner')}
                  </option>
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">
                  {t('शीर्षक / डॉक्टर / अस्पताल खोजें', 'Search Title / Doctor / Lab')}
                </label>
                <input
                  type="text"
                  className="form-input"
                  value={filterSearch}
                  onChange={(e) => setFilterSearch(e.target.value)}
                  placeholder={t('उदा. CBC, डॉ. शर्मा...', 'e.g. CBC, Dr. Sharma...')}
                />
              </div>

              <div className="form-group">
                <label className="form-label">
                  {t('प्रारंभ तिथि (From Date)', 'From Date')}
                </label>
                <input
                  type="date"
                  className="form-input"
                  value={filterFromDate}
                  onChange={(e) => setFilterFromDate(e.target.value)}
                />
              </div>

              <div className="form-group">
                <label className="form-label">
                  {t('अंतिम तिथि (To Date)', 'To Date')}
                </label>
                <input
                  type="date"
                  className="form-input"
                  value={filterToDate}
                  onChange={(e) => setFilterToDate(e.target.value)}
                />
              </div>

              <div
                className="form-group"
                style={{ display: 'flex', alignItems: 'flex-end', gap: '0.5rem' }}
              >
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => {
                    setFilterCategory('');
                    setFilterSource('');
                    setFilterFromDate('');
                    setFilterToDate('');
                    setFilterSearch('');
                  }}
                >
                  {t('फ़िल्टर रीसेट करें', 'Reset Filters')}
                </button>
              </div>
            </div>
          </section>

          <section className="card">
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '1rem',
              }}
            >
              <h2
                style={{
                  margin: 0,
                  color: 'var(--nitya-deep-emerald)',
                  fontSize: '1.25rem',
                }}
              >
                {t('मेरे मेडिकल दस्तावेज़', 'My Medical Documents')}
              </h2>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setActiveTab('UPLOAD')}
              >
                + {t('नया दस्तावेज़ अपलोड करें', 'Upload Record')}
              </button>
            </div>

            {isLoading ? (
              <p>{t('मेडिकल रिकॉर्ड लोड हो रहे हैं...', 'Loading medical records...')}</p>
            ) : records.length === 0 ? (
              <div
                style={{
                  textAlign: 'center',
                  padding: '2.5rem 1rem',
                  background: 'var(--nitya-ivory)',
                  borderRadius: '0.75rem',
                }}
              >
                <h3 style={{ marginTop: 0, color: 'var(--nitya-deep-emerald)' }}>
                  {t(
                    'कोई मेडिकल रिकॉर्ड उपलब्ध नहीं है',
                    'No Medical Records Found'
                  )}
                </h3>
                <p style={{ color: 'var(--nitya-text-secondary)' }}>
                  {t(
                    'अपना पहला डॉक्टर पर्चा, जांच रिपोर्ट या डिस्चार्ज समरी PDF अपलोड करें।',
                    'Upload your first doctor prescription, lab test report, or discharge summary PDF.'
                  )}
                </p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setActiveTab('UPLOAD')}
                >
                  {t('दस्तावेज़ अपलोड करें', 'Upload Medical Document')}
                </button>
              </div>
            ) : (
              <div className="grid-2">
                {records.map((doc) => (
                  <article
                    key={doc.id}
                    className="card"
                    style={{
                      background: 'var(--nitya-ivory)',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                    }}
                  >
                    <div>
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          gap: '0.5rem',
                          flexWrap: 'wrap',
                        }}
                      >
                        <span
                          className={`badge ${
                            doc.isLabVerifiedReport
                              ? 'badge-verified'
                              : 'badge-gold'
                          }`}
                        >
                          {doc.isLabVerifiedReport
                            ? t(
                                'सत्यापित लैब रिपोर्ट (VERIFIED LAB)',
                                'VERIFIED LAB PARTNER REPORT'
                              )
                            : t('मरीज द्वारा अपलोड', 'PATIENT UPLOADED')}
                        </span>
                        <span className="badge badge-pending">
                          {doc.category}
                        </span>
                      </div>

                      <h3
                        style={{
                          margin: '0.65rem 0 0.25rem',
                          color: 'var(--nitya-deep-emerald)',
                        }}
                      >
                        {doc.title}
                      </h3>

                      <p
                        style={{
                          fontSize: '0.88rem',
                          color: 'var(--nitya-text-secondary)',
                          margin: '0.25rem 0',
                        }}
                      >
                        <strong>{t('रिपोर्ट तिथि:', 'Report Date:')}</strong>{' '}
                        {doc.reportDate}
                        {doc.hospitalOrLabName ? (
                          <>
                            {' • '}
                            <strong>{t('अस्पताल/लैब:', 'Hospital/Lab:')}</strong>{' '}
                            {doc.hospitalOrLabName}
                          </>
                        ) : null}
                        {doc.doctorName ? (
                          <>
                            <br />
                            <strong>{t('डॉक्टर:', 'Doctor:')}</strong>{' '}
                            {doc.doctorName}
                          </>
                        ) : null}
                      </p>

                      {doc.notes && (
                        <p
                          style={{
                            fontSize: '0.84rem',
                            background: '#FFFFFF',
                            padding: '0.5rem 0.75rem',
                            borderRadius: '0.5rem',
                            margin: '0.5rem 0',
                          }}
                        >
                          {doc.notes}
                        </p>
                      )}

                      <p
                        style={{
                          fontSize: '0.78rem',
                          color: 'var(--nitya-text-muted)',
                          margin: '0.4rem 0',
                        }}
                      >
                        {doc.safeFileName} ({formatBytes(doc.fileSizeBytes)} •{' '}
                        {doc.mimeType}) •{' '}
                        {t('सक्रिय साझाकरण:', 'Active Shares:')}{' '}
                        <strong>{doc.activeShareCount}</strong>
                      </p>
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: '0.5rem',
                        marginTop: '0.85rem',
                      }}
                    >
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={busyDocId === doc.id}
                        onClick={() => void handleDownloadRecord(doc)}
                      >
                        {t('डाउनलोड करें (Download)', 'Download')}
                      </button>

                      <button
                        type="button"
                        className="btn btn-outline"
                        onClick={() => {
                          setSharingDoc(doc);
                          setShareExplicitConsent(false);
                        }}
                      >
                        {t('डॉक्टर के साथ साझा करें', 'Share with Doctor')}
                      </button>

                      <button
                        type="button"
                        className="btn btn-outline"
                        disabled={busyDocId === doc.id}
                        onClick={() => void handleViewDetail(doc)}
                      >
                        {t('विवरण एवं ऑडिट', 'Details & Audit')}
                      </button>

                      {doc.canPatientDelete && (
                        <button
                          type="button"
                          className="btn btn-outline"
                          style={{ borderColor: '#B42318', color: '#B42318' }}
                          disabled={busyDocId === doc.id}
                          onClick={() => void handleDeleteRecord(doc)}
                        >
                          {t('हटाएं (Delete)', 'Delete')}
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {/* TAB 2: UPLOAD MEDICAL RECORD */}
      {activeTab === 'UPLOAD' && (
        <section className="card">
          <h2 style={{ marginTop: 0, color: 'var(--nitya-deep-emerald)' }}>
            {t(
              'नया मेडिकल रिकॉर्ड / रिपोर्ट अपलोड करें',
              'Upload New Medical Record or Report'
            )}
          </h2>
          <p style={{ color: 'var(--nitya-text-secondary)' }}>
            {t(
              'केवल PDF (application/pdf), PNG या JPEG फाइलें (अधिकतम 10 MB) स्वीकार की जाती हैं। प्रत्येक फ़ाइल की बाइनरी सिग्नेचर (Magic Bytes) और SHA-256 चेकसम की जांच की जाती है।',
              'Only PDF (application/pdf), PNG, or JPEG files up to 10 MB are accepted. Every file undergoes strict binary magic-byte verification and SHA-256 checksum validation.'
            )}
          </p>

          <form onSubmit={(e) => void handleUploadSubmit(e)}>
            <div className="grid-2">
              <div className="form-group">
                <label className="form-label">
                  {t('दस्तावेज़ का शीर्षक *', 'Document Title *')}
                </label>
                <input
                  type="text"
                  className="form-input"
                  required
                  minLength={2}
                  maxLength={160}
                  value={uploadTitle}
                  onChange={(e) => setUploadTitle(e.target.value)}
                  placeholder={t(
                    'उदा. पूर्ण रक्त जांच (CBC) या ओपीडी पर्चा',
                    'e.g. Complete Blood Count (CBC) or OPD Prescription'
                  )}
                />
              </div>

              <div className="form-group">
                <label className="form-label">
                  {t('दस्तावेज़ श्रेणी *', 'Document Category *')}
                </label>
                <select
                  className="form-select"
                  value={uploadCategory}
                  onChange={(e) =>
                    setUploadCategory(e.target.value as MedicalDocumentCategory)
                  }
                >
                  {CATEGORY_OPTIONS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {t(c.hi, c.en)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">
                  {t('अस्पताल / लैब का नाम', 'Hospital or Laboratory Name')}
                </label>
                <input
                  type="text"
                  className="form-input"
                  maxLength={160}
                  value={uploadHospitalOrLab}
                  onChange={(e) => setUploadHospitalOrLab(e.target.value)}
                  placeholder={t(
                    'उदा. सामुदायिक स्वास्थ्य केंद्र, टोडाभीम',
                    'e.g. CHC Todabhim / AYUVDWAR Diagnostic Lab'
                  )}
                />
              </div>

              <div className="form-group">
                <label className="form-label">
                  {t('डॉक्टर का नाम', 'Doctor Name')}
                </label>
                <input
                  type="text"
                  className="form-input"
                  maxLength={120}
                  value={uploadDoctorName}
                  onChange={(e) => setUploadDoctorName(e.target.value)}
                  placeholder={t('उदा. डॉ. राजेश शर्मा', 'e.g. Dr. Rajesh Sharma')}
                />
              </div>

              <div className="form-group">
                <label className="form-label">
                  {t('रिपोर्ट / पर्चे की तिथि *', 'Report Date *')}
                </label>
                <input
                  type="date"
                  className="form-input"
                  required
                  value={uploadReportDate}
                  onChange={(e) => setUploadReportDate(e.target.value)}
                />
              </div>

              <div className="form-group">
                <label className="form-label">
                  {t(
                    'PDF या छवि फ़ाइल चुनें (अधिकतम 10 MB) *',
                    'Select PDF, PNG, or JPEG File (Max 10 MB) *'
                  )}
                </label>
                <input
                  type="file"
                  className="form-input"
                  accept="application/pdf,image/png,image/jpeg,.pdf,.png,.jpg,.jpeg"
                  required
                  onChange={handleFileInputChange}
                />
                {selectedFileName && (
                  <small style={{ color: 'var(--nitya-deep-emerald)' }}>
                    {t('चयनित फ़ाइल:', 'Selected:')}{' '}
                    <strong>{selectedFileName}</strong> (
                    {formatBytes(selectedFileSizeBytes)})
                  </small>
                )}
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">
                {t('वैकल्पिक नोट्स / विवरण', 'Optional Clinical Notes')}
              </label>
              <textarea
                className="form-textarea"
                rows={3}
                maxLength={1000}
                value={uploadNotes}
                onChange={(e) => setUploadNotes(e.target.value)}
                placeholder={t(
                  'कोई अतिरिक्त लक्षण या दवा संबंधी नोट...',
                  'Optional notes about symptoms, fasting state, or follow-up...'
                )}
              />
            </div>

            <div
              className="form-group"
              style={{
                background: 'var(--nitya-ivory)',
                padding: '0.85rem 1rem',
                borderRadius: '0.6rem',
              }}
            >
              <label
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '0.6rem',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={grantCareConsentOnUpload}
                  onChange={(e) => setGrantCareConsentOnUpload(e.target.checked)}
                />
                <span style={{ fontSize: '0.9rem' }}>
                  {t(
                    'मैं आयुव्द्वार को अपने स्वास्थ्य रिकॉर्ड को निजी, एन्क्रिप्टेड स्टोरेज में सुरक्षित रखने की DPDP सहमति (CARE_RECORD_PROCESSING) प्रदान करता/करती हूँ।',
                    'I grant DPDP Care Record Processing consent (CARE_RECORD_PROCESSING) for AYUVDWAR to store this medical document in my private encrypted vault.'
                  )}
                </span>
              </label>
            </div>

            <div style={{ display: 'flex', gap: '0.75rem' }}>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={isUploading}
              >
                {isUploading
                  ? t('सुरक्षित रूप से अपलोड हो रहा है...', 'Uploading securely...')
                  : t('निजी वॉल्ट में अपलोड करें', 'Upload to Private Vault')}
              </button>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setActiveTab('ALL_RECORDS')}
              >
                {t('रद्द करें', 'Cancel')}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* TAB 3: VERIFIED LAB REPORTS & SAMPLE LIFECYCLE TRACKING */}
      {activeTab === 'LAB_REPORTS' && (
        <section className="card">
          <h2 style={{ marginTop: 0, color: 'var(--nitya-deep-emerald)' }}>
            {t(
              'सत्यापित पैथोलॉजी लैब रिपोर्ट एवं सैंपल स्थिति',
              'Verified Pathology Lab Reports & Sample Lifecycle'
            )}
          </h2>
          <p style={{ color: 'var(--nitya-text-secondary)' }}>
            {t(
              'यहाँ आपकी बुकिंग से जुड़े सैंपल की लाइव स्थिति (SAMPLE_COLLECTED → RECEIVED_AT_LAB → PROCESSING → REPORT_READY) और सत्यापित लैब द्वारा अपलोड की गई रिपोर्ट दिखाई देती हैं।',
              'Track your sample status in real time (SAMPLE_COLLECTED → RECEIVED_AT_LAB → PROCESSING → REPORT_READY) and view or download reports uploaded by verified laboratories.'
            )}
          </p>

          {sampleTrackings.length > 0 && (
            <div style={{ marginBottom: '1.5rem' }}>
              <h3
                style={{
                  fontSize: '1.08rem',
                  margin: '0 0 0.65rem',
                  color: 'var(--nitya-deep-emerald)',
                }}
              >
                {t(
                  'सैंपल कलेक्शन एवं लैब प्रोसेसिंग स्थिति',
                  'Sample Collection & Laboratory Processing Status'
                )}
              </h3>
              <div style={{ display: 'grid', gap: '0.65rem' }}>
                {sampleTrackings.map((sample) => (
                  <div
                    key={sample.id}
                    style={{
                      padding: '0.85rem 1rem',
                      background: 'var(--nitya-ivory)',
                      borderRadius: '0.6rem',
                      border: '1px solid var(--nitya-border)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: '0.5rem',
                        marginBottom: '0.35rem',
                      }}
                    >
                      <span>
                        <strong>{t('बारकोड:', 'Sample Barcode:')}</strong>{' '}
                        <code>{sample.sampleBarcode}</code> •{' '}
                        <strong>{t('प्रकार:', 'Specimen:')}</strong>{' '}
                        {sample.sampleType}
                      </span>
                      <span
                        className={
                          sample.status === 'REPORT_READY'
                            ? 'badge badge-verified'
                            : sample.status === 'RECOLLECTION_REQUIRED' ||
                                sample.status === 'REJECTED'
                              ? 'badge badge-pending'
                              : 'badge badge-gold'
                        }
                      >
                        {sample.status}
                      </span>
                    </div>
                    <small style={{ color: 'var(--nitya-text-secondary)' }}>
                      {t('बुकिंग संदर्भ:', 'Booking Ref:')}{' '}
                      {sample.marketplaceBookingId.slice(0, 8).toUpperCase()} •{' '}
                      {t('कलेक्शन माध्यम:', 'Collection Mode:')}{' '}
                      {sample.collectionMode}
                      {sample.updatedAt
                        ? ` • ${t('अंतिम अपडेट:', 'Updated:')} ${new Date(
                            sample.updatedAt
                          ).toLocaleString('en-IN', {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })}`
                        : ''}
                    </small>
                    {(sample.collectorName || sample.collectorMobile) && (
                      <div
                        style={{
                          marginTop: '0.45rem',
                          padding: '0.55rem 0.7rem',
                          borderRadius: '0.45rem',
                          background: 'var(--nitya-surface, #f3f7f4)',
                          fontSize: '0.88rem',
                        }}
                      >
                        <strong>{t('सैंपल कलेक्टर:', 'Sample collector:')}</strong>{' '}
                        {sample.collectorName || t('नाम उपलब्ध नहीं', 'Name unavailable')}
                        {sample.collectorMobile && (
                          <div>
                            <strong>{t('संपर्क नंबर:', 'Contact number:')}</strong>{' '}
                            <a href={`tel:${sample.collectorMobile}`}>{sample.collectorMobile}</a>
                          </div>
                        )}
                      </div>
                    )}
                    {sample.statusReason && (
                      <div
                        style={{
                          marginTop: '0.4rem',
                          color: '#b42318',
                          fontSize: '0.85rem',
                          fontWeight: 600,
                        }}
                      >
                        {t('लैब सूचना / कारण:', 'Lab Reason:')}{' '}
                        {sample.statusReason}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {labOnlyRecords.length === 0 ? (
            <div
              style={{
                textAlign: 'center',
                padding: '2rem',
                background: 'var(--nitya-ivory)',
                borderRadius: '0.75rem',
              }}
            >
              <p style={{ margin: 0, fontWeight: 600 }}>
                {t(
                  'अभी तक कोई लैब पार्टनर रिपोर्ट प्राप्त नहीं हुई है।',
                  'No laboratory partner reports have been uploaded to your account yet.'
                )}
              </p>
            </div>
          ) : (
            <div className="grid-2">
              {labOnlyRecords.map((doc) => (
                <article
                  key={doc.id}
                  className="card"
                  style={{ background: 'var(--nitya-ivory)' }}
                >
                  <div
                    style={{
                      display: 'flex',
                      gap: '0.45rem',
                      flexWrap: 'wrap',
                    }}
                  >
                    <span className="badge badge-verified">
                      {t('सत्यापित लैब रिपोर्ट', 'VERIFIED LAB REPORT')}
                    </span>
                    <span className="badge badge-gold">
                      {doc.sampleStatus || 'REPORT_READY'}
                    </span>
                  </div>
                  <h3
                    style={{
                      margin: '0.6rem 0 0.25rem',
                      color: 'var(--nitya-deep-emerald)',
                    }}
                  >
                    {doc.title}
                  </h3>
                  <p style={{ fontSize: '0.88rem', margin: '0.25rem 0' }}>
                    <strong>{t('लैब पार्टनर:', 'Laboratory:')}</strong>{' '}
                    {doc.partnerDisplayName || doc.hospitalOrLabName}
                    <br />
                    <strong>{t('रिपोर्ट तिथि:', 'Report Date:')}</strong>{' '}
                    {doc.reportDate}
                    {doc.sampleBarcode ? (
                      <>
                        <br />
                        <strong>{t('सैंपल बारकोड:', 'Sample Barcode:')}</strong>{' '}
                        <code>{doc.sampleBarcode}</code>
                        {doc.sampleType ? ` (${doc.sampleType})` : ''}
                      </>
                    ) : null}
                    {doc.marketplaceBookingId ? (
                      <>
                        <br />
                        <strong>{t('बुकिंग संदर्भ:', 'Booking ID:')}</strong>{' '}
                        {doc.marketplaceBookingId.slice(0, 8)}...
                      </>
                    ) : null}
                  </p>
                  <div
                    style={{
                      display: 'flex',
                      gap: '0.5rem',
                      flexWrap: 'wrap',
                      marginTop: '0.75rem',
                    }}
                  >
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => void handleDownloadRecord(doc)}
                    >
                      {t('रिपोर्ट खोलें / डाउनलोड करें', 'Open / Download Report')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={() => {
                        setSharingDoc(doc);
                        setShareExplicitConsent(false);
                      }}
                    >
                      {t('डॉक्टर के साथ साझा करें', 'Share with Doctor')}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* TAB 4: DOCTOR SHARING & ACCESS AUDIT LOG */}
      {activeTab === 'SHARING_AUDIT' && (
        <div style={{ display: 'grid', gap: '1.5rem' }}>
          <section className="card">
            <h2 style={{ marginTop: 0, color: 'var(--nitya-deep-emerald)' }}>
              {t(
                'डॉक्टर एवं स्वास्थ्य प्रदाता साझाकरण अनुमतियाँ',
                'Doctor & Provider Sharing Permissions'
              )}
            </h2>
            <p style={{ color: 'var(--nitya-text-secondary)' }}>
              {t(
                'आप किसी भी सक्रिय साझाकरण को एक क्लिक में तुरंत रद्द (Revoke) कर सकते हैं। रद्द या समाप्त होने के बाद डॉक्टर उस रिपोर्ट को नहीं देख सकते।',
                'You can revoke any active share immediately with one click. Expired or revoked shares stop working immediately.'
              )}
            </p>

            {shares.length === 0 ? (
              <p style={{ color: 'var(--nitya-text-muted)' }}>
                {t(
                  'आपने अभी तक कोई मेडिकल रिकॉर्ड किसी डॉक्टर के साथ साझा नहीं किया है।',
                  'You have not shared any medical documents with a healthcare provider yet.'
                )}
              </p>
            ) : (
              <div style={{ display: 'grid', gap: '0.75rem' }}>
                {shares.map((s) => (
                  <div
                    key={s.id}
                    className="card"
                    style={{
                      background: 'var(--nitya-ivory)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '0.75rem',
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                        <span
                          className={`badge ${
                            s.status === 'ACTIVE'
                              ? 'badge-verified'
                              : s.status === 'REVOKED'
                                ? 'badge-error'
                                : 'badge-pending'
                          }`}
                        >
                          {s.status}
                        </span>
                        <strong>{s.documentTitle || s.documentId}</strong>
                      </div>
                      <p style={{ margin: '0.35rem 0 0', fontSize: '0.86rem' }}>
                        <strong>{t('प्राप्तकर्ता डॉक्टर/प्रदाता:', 'Recipient:')}</strong>{' '}
                        {s.recipientDisplayName} ({s.recipientCategory}) •{' '}
                        <strong>{t('उद्देश्य:', 'Purpose:')}</strong> {s.purpose}
                        <br />
                        <strong>{t('समाप्ति समय:', 'Expires At:')}</strong>{' '}
                        {new Date(s.expiresAt).toLocaleString('en-IN')} •{' '}
                        <strong>{t('देखे जाने की संख्या:', 'Access Count:')}</strong>{' '}
                        {s.accessCount}
                      </p>
                    </div>

                    {s.status === 'ACTIVE' && (
                      <button
                        type="button"
                        className="btn btn-outline"
                        style={{ borderColor: '#B42318', color: '#B42318' }}
                        onClick={() => void handleRevokeShare(s.id)}
                      >
                        {t('पहुँच तुरंत रद्द करें (Revoke)', 'Revoke Access Now')}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="card">
            <h2 style={{ marginTop: 0, color: 'var(--nitya-deep-emerald)' }}>
              {t(
                'मेडिकल रिकॉर्ड एक्सेस ऑडिट लॉग (किसने कब देखा)',
                'Medical Record Access Audit Log (Who Accessed & When)'
              )}
            </h2>
            {accessLogs.length === 0 ? (
              <p style={{ color: 'var(--nitya-text-muted)' }}>
                {t('कोई एक्सेस लॉग दर्ज नहीं है।', 'No access audit events recorded yet.')}
              </p>
            ) : (
              <div style={{ display: 'grid', gap: '0.5rem' }}>
                {accessLogs.map((log) => (
                  <div
                    key={log.id}
                    style={{
                      padding: '0.65rem 0.9rem',
                      background: 'var(--nitya-ivory)',
                      borderRadius: '0.5rem',
                      fontSize: '0.85rem',
                      display: 'flex',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: '0.5rem',
                    }}
                  >
                    <span>
                      <strong>{log.actionType}</strong> —{' '}
                      {log.documentTitle || log.documentId} •{' '}
                      {t('द्वारा:', 'By:')} {log.accessorName || log.accessorRole} (
                      {log.accessorRole})
                    </span>
                    <span style={{ color: 'var(--nitya-text-muted)' }}>
                      {new Date(log.createdAt).toLocaleString('en-IN')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* SHARE DOCUMENT MODAL / PANEL */}
      {sharingDoc && (
        <section
          className="card"
          style={{
            border: '2px solid var(--nitya-emerald)',
            background: '#F4FBF7',
          }}
        >
          <h3 style={{ marginTop: 0, color: 'var(--nitya-deep-emerald)' }}>
            {t(
              `डॉक्टर के साथ साझा करें: "${sharingDoc.title}"`,
              `Share Medical Document with Verified Provider: "${sharingDoc.title}"`
            )}
          </h3>
          {verifiedProviders.length === 0 ? (
            <p>
              {t(
                'वर्तमान में कोई VERIFIED_APPROVED डॉक्टर/प्रदाता उपलब्ध नहीं है।',
                'No VERIFIED_APPROVED healthcare providers are currently listed for sharing.'
              )}
            </p>
          ) : (
            <form onSubmit={(e) => void handleShareSubmit(e)}>
              <div className="grid-3">
                <div className="form-group">
                  <label className="form-label">
                    {t('सत्यापित डॉक्टर / प्रदाता चुनें *', 'Select Verified Provider *')}
                  </label>
                  <select
                    className="form-select"
                    value={shareRecipientId}
                    onChange={(e) => setShareRecipientId(e.target.value)}
                    required
                  >
                    {verifiedProviders.map((p) => (
                      <option key={p.partnerProfileId} value={p.partnerProfileId}>
                        {p.displayName} ({p.partnerCategory} • {p.serviceCity})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">
                    {t('पहुँच की अवधि (Expiry) *', 'Access Duration (Expiry) *')}
                  </label>
                  <select
                    className="form-select"
                    value={shareExpiryHours}
                    onChange={(e) => setShareExpiryHours(Number(e.target.value))}
                  >
                    <option value={24}>{t('24 घंटे (1 दिन)', '24 Hours (1 Day)')}</option>
                    <option value={72}>{t('72 घंटे (3 दिन)', '72 Hours (3 Days)')}</option>
                    <option value={168}>{t('7 दिन', '7 Days (168 Hours)')}</option>
                    <option value={720}>{t('30 दिन', '30 Days (720 Hours)')}</option>
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">
                    {t('साझा करने का उद्देश्य *', 'Purpose of Sharing *')}
                  </label>
                  <input
                    type="text"
                    className="form-input"
                    required
                    minLength={3}
                    maxLength={300}
                    value={sharePurpose}
                    onChange={(e) => setSharePurpose(e.target.value)}
                  />
                </div>
              </div>

              <div className="form-group" style={{ marginTop: '0.5rem' }}>
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={shareExplicitConsent}
                    onChange={(e) => setShareExplicitConsent(e.target.checked)}
                  />
                  <span>
                    {t(
                      'मैं इस विशिष्ट दस्तावेज़ को चुने गए सत्यापित प्रदाता के साथ सीमित समय के लिए साझा करने की स्पष्ट सहमति देता/देती हूँ।',
                      'I explicitly consent to share this specific medical document with the selected verified healthcare provider for the specified purpose and duration.'
                    )}
                  </span>
                </label>
              </div>

              <div style={{ display: 'flex', gap: '0.75rem' }}>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={isSharing}
                >
                  {isSharing
                    ? t('साझा किया जा रहा है...', 'Granting access...')
                    : t('सहमति के साथ साझा करें', 'Confirm & Share Record')}
                </button>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setSharingDoc(null)}
                >
                  {t('बंद करें', 'Cancel')}
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      {/* DOCUMENT DETAIL & AUDIT PANEL */}
      {detailDoc && (
        <section
          className="card"
          style={{
            border: '2px solid var(--nitya-deep-emerald)',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <h3 style={{ margin: 0, color: 'var(--nitya-deep-emerald)' }}>
              {t('दस्तावेज़ विवरण एवं सुरक्षा ऑडिट:', 'Document Details & Security Audit:')}{' '}
              {detailDoc.title}
            </h3>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => setDetailDoc(null)}
            >
              {t('बंद करें', 'Close')}
            </button>
          </div>
          <p style={{ fontSize: '0.86rem', margin: '0.75rem 0' }}>
            <strong>{t('फ़ाइल का नाम:', 'File Name:')}</strong> {detailDoc.safeFileName} •{' '}
            <strong>{t('आकार:', 'Size:')}</strong> {formatBytes(detailDoc.fileSizeBytes)} •{' '}
            <strong>MIME:</strong> {detailDoc.mimeType}
            <br />
            <strong>SHA-256 Checksum:</strong>{' '}
            <code style={{ fontSize: '0.78rem' }}>{detailDoc.checksumSha256}</code>
          </p>
          {detailDoc.accessLogs && detailDoc.accessLogs.length > 0 && (
            <div>
              <strong>{t('एक्सेस इतिहास:', 'Access Audit Trail:')}</strong>
              <ul style={{ fontSize: '0.84rem', margin: '0.4rem 0 0' }}>
                {detailDoc.accessLogs.map((l) => (
                  <li key={l.id}>
                    {l.actionType} — {l.accessorName || l.accessorRole} (
                    {new Date(l.createdAt).toLocaleString('en-IN')})
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
