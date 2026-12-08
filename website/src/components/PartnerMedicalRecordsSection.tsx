import React, { useCallback, useEffect, useState } from 'react';
import { ApiClientError } from '../api/client';
import {
  type LabPartnerEligibleBooking,
  type MedicalDocumentRecord,
  type SharedWithProviderRecord,
  medicalRecordsApi,
  triggerBase64FileDownload,
} from '../api/medicalRecords.api';
import { useLanguage } from '../context/LanguageContext';

interface PartnerMedicalRecordsSectionProps {
  partnerCategory: string;
  isVerifiedApproved: boolean;
}

export const PartnerMedicalRecordsSection: React.FC<
  PartnerMedicalRecordsSectionProps
> = ({ partnerCategory, isVerifiedApproved }) => {
  const { t } = useLanguage();

  const isLabPartner = partnerCategory === 'LABORATORY' || partnerCategory === 'LAB';

  const [eligibleBookings, setEligibleBookings] = useState<LabPartnerEligibleBooking[]>([]);
  const [uploadedReports, setUploadedReports] = useState<MedicalDocumentRecord[]>([]);
  const [sharedRecords, setSharedRecords] = useState<SharedWithProviderRecord[]>([]);

  const [selectedBookingId, setSelectedBookingId] = useState('');
  const [reportTitle, setReportTitle] = useState('');
  const [doctorName, setDoctorName] = useState('');
  const [reportDate, setReportDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [clinicalNotes, setClinicalNotes] = useState('');
  const [fileName, setFileName] = useState('');
  const [mimeType, setMimeType] = useState<
    'application/pdf' | 'image/png' | 'image/jpeg'
  >('application/pdf');
  const [fileBase64, setFileBase64] = useState('');

  const [isLoading, setIsLoading] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [busyShareId, setBusyShareId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadPartnerClinicalData = useCallback(async () => {
    if (!isVerifiedApproved) return;
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const sharedRes = await medicalRecordsApi
        .listSharedWithMeAsProvider()
        .catch(() => ({ totalActiveCount: 0, items: [] }));
      setSharedRecords(sharedRes.items);

      if (isLabPartner) {
        const [bookingsRes, reportsRes] = await Promise.all([
          medicalRecordsApi.listLabEligibleBookings(),
          medicalRecordsApi.listLabUploadedReports(),
        ]);
        setEligibleBookings(bookingsRes.items);
        setUploadedReports(reportsRes.items);
        if (bookingsRes.items.length > 0 && !selectedBookingId) {
          setSelectedBookingId(bookingsRes.items[0].bookingId);
        }
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      }
    } finally {
      setIsLoading(false);
    }
  }, [isVerifiedApproved, isLabPartner, selectedBookingId]);

  useEffect(() => {
    void loadPartnerClinicalData();
  }, [loadPartnerClinicalData]);

  const handleLabFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg(null);
    const file = e.target.files?.[0];
    if (!file) {
      setFileName('');
      setFileBase64('');
      return;
    }

    const allowed = ['application/pdf', 'image/png', 'image/jpeg'];
    if (!allowed.includes(file.type)) {
      setErrorMsg(
        t(
          'केवल PDF, PNG या JPEG लैब रिपोर्ट अपलोड की जा सकती हैं।',
          'Only PDF, PNG, or JPEG lab reports are permitted.'
        )
      );
      e.target.value = '';
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setErrorMsg(
        t(
          'लैब रिपोर्ट फ़ाइल 10 MB से अधिक नहीं हो सकती।',
          'Lab report file size cannot exceed 10 MB.'
        )
      );
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const raw = typeof reader.result === 'string' ? reader.result : '';
      setFileName(file.name);
      setMimeType(file.type as 'application/pdf' | 'image/png' | 'image/jpeg');
      setFileBase64(raw.replace(/^data:[^;]+;base64,/i, ''));
    };
    reader.readAsDataURL(file);
  };

  const handleUploadLabReport = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!selectedBookingId || !fileBase64) {
      setErrorMsg(
        t(
          'कृपया पात्र बुकिंग और वैध लैब रिपोर्ट PDF/छवि चुनें।',
          'Please select an eligible patient booking and a valid lab report file.'
        )
      );
      return;
    }

    setIsUploading(true);
    try {
      await medicalRecordsApi.uploadLabReport({
        bookingId: selectedBookingId,
        title: reportTitle.trim(),
        doctorName: doctorName.trim() || undefined,
        reportDate,
        notes: clinicalNotes.trim() || undefined,
        fileName,
        mimeType,
        fileContentBase64: fileBase64,
      });

      setReportTitle('');
      setDoctorName('');
      setClinicalNotes('');
      setFileName('');
      setFileBase64('');

      setSuccessMsg(
        t(
          'लैब रिपोर्ट सफलतापूर्वक मरीज के निजी खाते में अपलोड कर दी गई है और ऑडिट लॉग दर्ज किया गया है।',
          'Lab report uploaded directly to the linked patient’s private vault and recorded in the clinical audit log.'
        )
      );
      await loadPartnerClinicalData();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      }
    } finally {
      setIsUploading(false);
    }
  };

  const handleDownloadSharedRecord = async (share: SharedWithProviderRecord) => {
    setBusyShareId(share.shareId);
    setErrorMsg(null);
    try {
      const payload = await medicalRecordsApi.downloadSharedWithMeAsProvider(
        share.shareId
      );
      triggerBase64FileDownload(
        payload.fileContentBase64,
        payload.fileName,
        payload.mimeType
      );
      await loadPartnerClinicalData();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      }
    } finally {
      setBusyShareId(null);
    }
  };

  if (!isVerifiedApproved) {
    return null;
  }

  return (
    <div style={{ display: 'grid', gap: '1.5rem' }}>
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

      {/* SECTION A: LAB PARTNER REPORT UPLOAD WORKFLOW */}
      {isLabPartner && (
        <section className="card">
          <span className="badge badge-verified">
            {t(
              'सत्यापित पैथोलॉजी लैब रिपोर्ट अपलोड',
              'VERIFIED LABORATORY REPORT UPLOAD WORKFLOW'
            )}
          </span>
          <h3
            style={{
              margin: '0.5rem 0 0.35rem',
              color: 'var(--nitya-deep-emerald)',
            }}
          >
            {t(
              'बुकिंग से जुड़े मरीज के लिए लैब रिपोर्ट अपलोड करें',
              'Upload Pathology Lab Report for Linked Patient Booking'
            )}
          </h3>
          <p style={{ color: 'var(--nitya-text-secondary)', fontSize: '0.9rem' }}>
            {t(
              'सुरक्षा नियम: केवल आपकी लैब के साथ सक्रिय/पूर्ण बुकिंग वाले मरीजों के लिए ही रिपोर्ट अपलोड की जा सकती है। किसी अन्य लैब या असंबद्ध मरीज के रिकॉर्ड तक पहुँच पूर्णतः प्रतिबंधित है।',
              'Security Rule: You may upload lab reports strictly for patients with a valid booking assigned to your laboratory. Cross-laboratory or unrelated patient access is strictly blocked.'
            )}
          </p>

          {isLoading ? (
            <p>{t('पात्र बुकिंग लोड हो रही हैं...', 'Loading eligible lab bookings...')}</p>
          ) : eligibleBookings.length === 0 ? (
            <div
              style={{
                padding: '1.25rem',
                background: 'var(--nitya-ivory)',
                borderRadius: '0.6rem',
              }}
            >
              <p style={{ margin: 0 }}>
                {t(
                  'वर्तमान में रिपोर्ट अपलोड के लिए कोई पात्र बुकिंग (CONFIRMED / IN_PROGRESS / COMPLETED) उपलब्ध नहीं है।',
                  'No eligible bookings (CONFIRMED, PARTNER_ACCEPTED, IN_PROGRESS, or COMPLETED) are currently waiting for lab report uploads.'
                )}
              </p>
            </div>
          ) : (
            <form onSubmit={(e) => void handleUploadLabReport(e)}>
              <div className="grid-2">
                <div className="form-group">
                  <label className="form-label">
                    {t('पात्र मरीज बुकिंग चुनें *', 'Select Eligible Patient Booking *')}
                  </label>
                  <select
                    className="form-select"
                    value={selectedBookingId}
                    onChange={(e) => setSelectedBookingId(e.target.value)}
                    required
                  >
                    {eligibleBookings.map((b) => (
                      <option key={b.bookingId} value={b.bookingId}>
                        {b.patientFullName} ({b.patientCode}) — {b.serviceTitle} [
                        {b.bookingStatus}]
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">
                    {t('जांच रिपोर्ट का शीर्षक *', 'Lab Report Title *')}
                  </label>
                  <input
                    type="text"
                    className="form-input"
                    required
                    minLength={2}
                    maxLength={160}
                    value={reportTitle}
                    onChange={(e) => setReportTitle(e.target.value)}
                    placeholder={t(
                      'उदा. CBC एवं लिपिड प्रोफाइल रिपोर्ट',
                      'e.g. Complete Blood Count (CBC) & Lipid Profile'
                    )}
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">
                    {t('पैथोलॉजिस्ट / डॉक्टर का नाम', 'Pathologist / Signatory Doctor')}
                  </label>
                  <input
                    type="text"
                    className="form-input"
                    maxLength={120}
                    value={doctorName}
                    onChange={(e) => setDoctorName(e.target.value)}
                    placeholder={t('उदा. डॉ. अनिल वर्मा (MD Pathology)', 'e.g. Dr. Anil Verma (MD Pathology)')}
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">
                    {t('रिपोर्ट जारी होने की तिथि *', 'Report Date *')}
                  </label>
                  <input
                    type="date"
                    className="form-input"
                    required
                    value={reportDate}
                    onChange={(e) => setReportDate(e.target.value)}
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">
                    {t('लैब रिपोर्ट PDF / छवि (अधिकतम 10 MB) *', 'Lab Report PDF / Image (Max 10 MB) *')}
                  </label>
                  <input
                    type="file"
                    className="form-input"
                    accept="application/pdf,image/png,image/jpeg,.pdf,.png,.jpg,.jpeg"
                    required
                    onChange={handleLabFileSelect}
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">
                    {t('लैब क्लिनिकल टिप्पणी (वैकल्पिक)', 'Clinical Remarks (Optional)')}
                  </label>
                  <input
                    type="text"
                    className="form-input"
                    maxLength={1000}
                    value={clinicalNotes}
                    onChange={(e) => setClinicalNotes(e.target.value)}
                    placeholder={t(
                      'उदा. फास्टिंग सैंपल सत्यापित',
                      'e.g. Fasting venous sample verified'
                    )}
                  />
                </div>
              </div>

              <button
                type="submit"
                className="btn btn-primary"
                disabled={isUploading}
              >
                {isUploading
                  ? t('रिपोर्ट अपलोड हो रही है...', 'Uploading lab report...')
                  : t(
                      'मरीज के खाते में लैब रिपोर्ट अपलोड करें',
                      'Upload Lab Report to Patient Account'
                    )}
              </button>
            </form>
          )}

          {uploadedReports.length > 0 && (
            <div style={{ marginTop: '1.25rem' }}>
              <h4 style={{ margin: '0 0 0.5rem', color: 'var(--nitya-deep-emerald)' }}>
                {t(
                  'आपकी लैब द्वारा अपलोड की गई रिपोर्ट',
                  'Reports Uploaded by Your Laboratory'
                )}{' '}
                ({uploadedReports.length})
              </h4>
              <div style={{ display: 'grid', gap: '0.5rem' }}>
                {uploadedReports.map((rep) => (
                  <div
                    key={rep.id}
                    style={{
                      padding: '0.65rem 0.9rem',
                      background: 'var(--nitya-ivory)',
                      borderRadius: '0.5rem',
                      fontSize: '0.86rem',
                      display: 'flex',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: '0.5rem',
                    }}
                  >
                    <span>
                      <strong>{rep.title}</strong> — {rep.patientFullName} (
                      {rep.patientCode}) • {rep.reportDate}
                    </span>
                    <span className="badge badge-verified">
                      {t('मरीज को वितरित', 'DELIVERED TO PATIENT')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* SECTION B: PATIENT RECORDS SHARED WITH THIS DOCTOR / PROVIDER */}
      <section className="card">
        <span className="badge badge-gold">
          {t(
            'मरीज की सहमति से साझा किए गए रिकॉर्ड',
            'PATIENT-CONSENTED SHARED MEDICAL RECORDS'
          )}
        </span>
        <h3
          style={{
            margin: '0.5rem 0 0.35rem',
            color: 'var(--nitya-deep-emerald)',
          }}
        >
          {t(
            'मरीजों द्वारा आपके साथ साझा किए गए मेडिकल दस्तावेज़',
            'Medical Records Explicitly Shared with You by Patients'
          )}
        </h3>
        <p style={{ color: 'var(--nitya-text-secondary)', fontSize: '0.9rem' }}>
          {t(
            'यहाँ केवल वे रिपोर्ट दिखाई देती हैं जिन्हें मरीजों ने अपनी स्पष्ट सहमति से आपके साथ साझा किया है और जिनकी अवधि समाप्त या रद्द नहीं हुई है। प्रत्येक डाउनलोड मरीज के ऑडिट लॉग में दर्ज होता है।',
            'Only medical documents with active, non-expired, non-revoked patient consent appear here. Every view or download is recorded in the patient’s access audit log.'
          )}
        </p>

        {sharedRecords.length === 0 ? (
          <p style={{ color: 'var(--nitya-text-muted)', margin: 0 }}>
            {t(
              'वर्तमान में किसी मरीज द्वारा आपके साथ कोई सक्रिय मेडिकल रिकॉर्ड साझा नहीं किया गया है।',
              'No active patient medical records are currently shared with your provider account.'
            )}
          </p>
        ) : (
          <div className="grid-2">
            {sharedRecords.map((item) => (
              <article
                key={item.shareId}
                className="card"
                style={{ background: 'var(--nitya-ivory)' }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span className="badge badge-verified">{item.category}</span>
                  <small style={{ color: 'var(--nitya-text-muted)' }}>
                    {t('समाप्ति:', 'Expires:')}{' '}
                    {new Date(item.expiresAt).toLocaleString('en-IN')}
                  </small>
                </div>
                <h4
                  style={{
                    margin: '0.5rem 0 0.25rem',
                    color: 'var(--nitya-deep-emerald)',
                  }}
                >
                  {item.title}
                </h4>
                <p style={{ fontSize: '0.86rem', margin: '0.25rem 0' }}>
                  <strong>{t('मरीज:', 'Patient:')}</strong> {item.patientFullName} (
                  {item.patientCode})
                  <br />
                  <strong>{t('साझा करने का उद्देश्य:', 'Purpose:')}</strong>{' '}
                  {item.purpose}
                  <br />
                  <strong>{t('रिपोर्ट तिथि:', 'Report Date:')}</strong>{' '}
                  {item.reportDate}
                </p>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ marginTop: '0.5rem' }}
                  disabled={busyShareId === item.shareId}
                  onClick={() => void handleDownloadSharedRecord(item)}
                >
                  {busyShareId === item.shareId
                    ? t('डाउनलोड हो रहा है...', 'Downloading...')
                    : t('सुरक्षित रूप से डाउनलोड करें (Audited)', 'Download Shared Report (Audited)')}
                </button>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
