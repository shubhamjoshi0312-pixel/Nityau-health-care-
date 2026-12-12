import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiClientError } from '../api/client';
import {
  type LabPartnerDashboardOverviewResponse,
  type LabPartnerEligibleBooking,
  type LabSampleStatusType,
  type LabSampleTypeValue,
  type MedicalDocumentRecord,
  type SharedWithProviderRecord,
  medicalRecordsApi,
  triggerBase64FileDownload,
} from '../api/medicalRecords.api';
import { useLanguage } from '../context/LanguageContext';
import { useDebouncedValue } from '../hooks/useDebouncedValue';

interface PartnerMedicalRecordsSectionProps {
  partnerCategory: string;
  isVerifiedApproved: boolean;
}

const bookingStatusLabel = (value: string, translate: (hi: string, en: string) => string) => {
  const labels: Record<string, [string, string]> = {
    CONFIRMED: ['नई बुकिंग', 'New booking'],
    PARTNER_ACCEPTED: ['स्वीकृत', 'Accepted'],
    IN_PROGRESS: ['काम जारी', 'In progress'],
    SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION: ['मरीज की पुष्टि बाकी', 'Awaiting patient confirmation'],
    COMPLETED: ['पूर्ण', 'Completed'],
  };
  const label = labels[value];
  return label ? translate(label[0], label[1]) : translate('अपडेट आवश्यक', 'Update required');
};
const sampleStatusLabel = (value: string, translate: (hi: string, en: string) => string) => {
  const labels: Record<string, [string, string]> = {
    PENDING_COLLECTION: ['सैंपल कलेक्शन बाकी', 'Awaiting sample collection'],
    SAMPLE_COLLECTED: ['सैंपल एकत्र', 'Sample collected'],
    RECEIVED_AT_LAB: ['लैब में प्राप्त', 'Received at lab'],
    PROCESSING: ['जाँच जारी', 'Processing'],
    REPORT_READY: ['रिपोर्ट तैयार', 'Report ready'],
    RECOLLECTION_REQUIRED: ['दोबारा सैंपल चाहिए', 'Recollection required'],
    REJECTED: ['अस्वीकृत', 'Rejected'],
  };
  const label = labels[value];
  return label ? translate(label[0], label[1]) : translate('अपडेट आवश्यक', 'Update required');
};

const SAMPLE_STATUS_OPTIONS: Array<{
  value: LabSampleStatusType;
  hi: string;
  en: string;
}> = [
  {
    value: 'SAMPLE_COLLECTED',
    hi: '1. सैंपल एकत्र किया गया',
    en: '1. Sample Collected',
  },
  {
    value: 'RECEIVED_AT_LAB',
    hi: '2. लैब में प्राप्त हुआ',
    en: '2. Received at Lab',
  },
  {
    value: 'PROCESSING',
    hi: '3. जाँच प्रक्रिया में',
    en: '3. Processing in Lab',
  },
  {
    value: 'RECOLLECTION_REQUIRED',
    hi: '5. पुनः सैंपल आवश्यक',
    en: '5. Recollection Required',
  },
  {
    value: 'REJECTED',
    hi: '6. सैंपल अस्वीकृत',
    en: '6. Sample Rejected',
  },
];

const SAMPLE_STATUS_FILTER_OPTIONS: Array<{ value: string; hi: string; en: string }> = [
  { value: 'PENDING_COLLECTION', hi: 'सैंपल कलेक्शन बाकी', en: 'Awaiting sample collection' },
  { value: 'SAMPLE_COLLECTED', hi: 'सैंपल एकत्र', en: 'Sample collected' },
  { value: 'RECEIVED_AT_LAB', hi: 'लैब में प्राप्त', en: 'Received at lab' },
  { value: 'PROCESSING', hi: 'जाँच जारी', en: 'Processing' },
  { value: 'REPORT_READY', hi: 'रिपोर्ट तैयार', en: 'Report ready' },
  { value: 'RECOLLECTION_REQUIRED', hi: 'दोबारा सैंपल चाहिए', en: 'Recollection required' },
  { value: 'REJECTED', hi: 'अस्वीकृत', en: 'Rejected' },
];

const SAMPLE_TYPE_OPTIONS: Array<{
  value: LabSampleTypeValue;
  hi: string;
  en: string;
}> = [
  { value: 'BLOOD', hi: 'रक्त (Blood)', en: 'Blood (Venous / Capillary)' },
  { value: 'URINE', hi: 'मूत्र (Urine)', en: 'Urine Sample' },
  { value: 'SWAB', hi: 'स्वाब (Swab / Nasal / Throat)', en: 'Swab (Nasal / Throat)' },
  { value: 'STOOL', hi: 'मल (Stool)', en: 'Stool Sample' },
  { value: 'SPUTUM', hi: 'बलगम (Sputum)', en: 'Sputum Sample' },
  { value: 'BIOPSY', hi: 'बायोप्सी / ऊतक (Biopsy)', en: 'Biopsy / Tissue' },
  { value: 'OTHER', hi: 'अन्य (Other)', en: 'Other Specimen' },
];

function formatPaiseToInr(paise?: number): string {
  const safe = Number.isFinite(Number(paise)) ? Number(paise) : 0;
  return `₹${(safe / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export const PartnerMedicalRecordsSection: React.FC<
  PartnerMedicalRecordsSectionProps
> = ({ partnerCategory, isVerifiedApproved }) => {
  const { t } = useLanguage();

  const isLabPartner =
    partnerCategory === 'LABORATORY' || partnerCategory === 'LAB';

  const [dashboardOverview, setDashboardOverview] =
    useState<LabPartnerDashboardOverviewResponse | null>(null);
  const [eligibleBookings, setEligibleBookings] = useState<
    LabPartnerEligibleBooking[]
  >([]);
  const [uploadedReports, setUploadedReports] = useState<
    MedicalDocumentRecord[]
  >([]);
  const [sharedRecords, setSharedRecords] = useState<
    SharedWithProviderRecord[]
  >([]);

  // Search & Filter Controls
  const [bookingStatusFilter, setBookingStatusFilter] = useState<string>('ALL');
  const [sampleStatusFilter, setSampleStatusFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const debouncedSearchQuery = useDebouncedValue(searchQuery, 300);

  // Selected Booking for Sample Lifecycle & Report Upload
  const [selectedBookingId, setSelectedBookingId] = useState('');

  // Sample Lifecycle Form State
  const [sampleType, setSampleType] = useState<LabSampleTypeValue>('BLOOD');
  const [sampleBarcode, setSampleBarcode] = useState('');
  const [sampleStatus, setSampleStatus] =
    useState<LabSampleStatusType>('SAMPLE_COLLECTED');
  const [collectionMode, setCollectionMode] = useState<
    'HOME_COLLECTION' | 'LAB_WALK_IN'
  >('HOME_COLLECTION');
  const [collectorName, setCollectorName] = useState('');
  const [collectorMobile, setCollectorMobile] = useState('');
  const [collectionAddress, setCollectionAddress] = useState('');
  const [sampleReason, setSampleReason] = useState('');
  const [sampleNotes, setSampleNotes] = useState('');
  const [isUpdatingSample, setIsUpdatingSample] = useState(false);

  // Lab Report Upload Form State
  const [reportTitle, setReportTitle] = useState('');
  const [doctorName, setDoctorName] = useState('');
  const [reportDate, setReportDate] = useState(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())
  );
  const [clinicalNotes, setClinicalNotes] = useState('');
  const [fileName, setFileName] = useState('');
  const [mimeType, setMimeType] = useState<
    'application/pdf' | 'image/png' | 'image/jpeg'
  >('application/pdf');
  const [fileBase64, setFileBase64] = useState('');
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [uploadProgressPct, setUploadProgressPct] = useState<number>(0);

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
          medicalRecordsApi.listLabEligibleBookings({
            bookingStatus:
              bookingStatusFilter !== 'ALL' ? bookingStatusFilter : undefined,
            sampleStatus: sampleStatusFilter || undefined,
            search: debouncedSearchQuery.trim() || undefined,
          }),
          medicalRecordsApi.listLabUploadedReports(),
        ]);
        setDashboardOverview(bookingsRes);
        setEligibleBookings(bookingsRes.items);
        setUploadedReports(reportsRes.items);
        if (bookingsRes.items.length > 0) {
          setSelectedBookingId((prev) =>
            !prev || !bookingsRes.items.some((b) => b.bookingId === prev)
              ? bookingsRes.items[0].bookingId
              : prev
          );
        }
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      }
    } finally {
      setIsLoading(false);
    }
  }, [
    isVerifiedApproved,
    isLabPartner,
    bookingStatusFilter,
    sampleStatusFilter,
    debouncedSearchQuery,
  ]);

  useEffect(() => {
    void loadPartnerClinicalData();
  }, [loadPartnerClinicalData]);

  const selectedBooking = useMemo(
    () =>
      eligibleBookings.find((b) => b.bookingId === selectedBookingId) ?? null,
    [eligibleBookings, selectedBookingId]
  );
  const currentSampleStatus =
    selectedBooking?.sampleStatus ??
    selectedBooking?.sampleTracking?.status ??
    'PENDING_COLLECTION';
  const allowedNextSampleStatuses: Record<string, string[]> = {
    PENDING_COLLECTION: ['SAMPLE_COLLECTED', 'RECOLLECTION_REQUIRED', 'REJECTED'],
    SAMPLE_COLLECTED: ['SAMPLE_COLLECTED', 'RECEIVED_AT_LAB', 'RECOLLECTION_REQUIRED', 'REJECTED'],
    RECEIVED_AT_LAB: ['RECEIVED_AT_LAB', 'PROCESSING', 'RECOLLECTION_REQUIRED', 'REJECTED'],
    PROCESSING: ['PROCESSING', 'RECOLLECTION_REQUIRED', 'REJECTED'],
    RECOLLECTION_REQUIRED: ['SAMPLE_COLLECTED', 'RECOLLECTION_REQUIRED', 'REJECTED'],
    REPORT_READY: [],
    REJECTED: [],
  };
  const availableSampleStatusOptions = SAMPLE_STATUS_OPTIONS.filter((option) =>
    (allowedNextSampleStatuses[currentSampleStatus] || []).includes(option.value)
  );

  // Sync sample tracking form fields whenever selected booking changes
  useEffect(() => {
    if (!selectedBooking) return;
    const tracking = selectedBooking.sampleTracking;
    if (tracking) {
      setSampleType(tracking.sampleType || 'BLOOD');
      setSampleBarcode(tracking.sampleBarcode || '');
      setSampleStatus(tracking.status || 'SAMPLE_COLLECTED');
      setCollectionMode(
        tracking.collectionMode === 'LAB_WALK_IN'
          ? 'LAB_WALK_IN'
          : 'HOME_COLLECTION'
      );
      setCollectorName(tracking.collectorName || '');
      setCollectorMobile(tracking.collectorMobile || '');
      setCollectionAddress(
        tracking.collectionAddress || selectedBooking.serviceAddressLine || ''
      );
      setSampleReason(tracking.statusReason || '');
      setSampleNotes(tracking.collectionNotes || '');
    } else {
      const defaultBarcode = `AYUVDWAR-LAB-${selectedBooking.bookingId
        .slice(0, 8)
        .toUpperCase()}`;
      setSampleType('BLOOD');
      setSampleBarcode(defaultBarcode);
      setSampleStatus('SAMPLE_COLLECTED');
      setCollectionMode(
        selectedBooking.deliveryMode === 'CLINIC_OR_FACILITY'
          ? 'LAB_WALK_IN'
          : 'HOME_COLLECTION'
      );
      setCollectorName('');
      setCollectionAddress(selectedBooking.serviceAddressLine || '');
      setSampleReason('');
      setSampleNotes('');
    }
  }, [selectedBooking]);

  const handleUpdateSampleStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!selectedBookingId) {
      setErrorMsg(
        t('कृपया पहले बुकिंग चुनें।', 'Please select a booking first.')
      );
      return;
    }

    if (
      (sampleStatus === 'RECOLLECTION_REQUIRED' ||
        sampleStatus === 'REJECTED') &&
      sampleReason.trim().length < 5
    ) {
      setErrorMsg(
        t(
          'पुनः सैंपल या अस्वीकृत स्थिति के लिए न्यूनतम 5 अक्षरों का कारण देना अनिवार्य है।',
          'A mandatory clinical reason (at least 5 characters) is required when a sample must be recollected or rejected.'
        )
      );
      return;
    }

    setIsUpdatingSample(true);
    try {
      await medicalRecordsApi.updateLabSampleStatus(selectedBookingId, {
        sampleType,
        sampleBarcode: sampleBarcode.trim().toUpperCase(),
        status: sampleStatus,
        reason: sampleReason.trim() || undefined,
        collectionMode,
        collectorName: collectorName.trim() || undefined,
        collectorMobile: collectorMobile.trim() || undefined,
        collectionAddress: collectionAddress.trim() || undefined,
        notes: sampleNotes.trim() || undefined,
      });

      setSuccessMsg(
        t(
          `सैंपल स्थिति (${sampleStatus}) और बारकोड (${sampleBarcode.toUpperCase()}) टाइमस्टैम्प सहित अपडेट कर दिए गए हैं।`,
          `Sample status (${sampleStatus}) and barcode (${sampleBarcode.toUpperCase()}) recorded with timestamp in event history.`
        )
      );
      await loadPartnerClinicalData();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      }
    } finally {
      setIsUpdatingSample(false);
    }
  };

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
    setUploadProgressPct(25);
    try {
      setUploadProgressPct(60);
      await medicalRecordsApi.uploadLabReport({
        bookingId: selectedBookingId,
        title: reportTitle.trim(),
        doctorName: doctorName.trim() || undefined,
        reportDate,
        notes: clinicalNotes.trim() || undefined,
        fileName,
        mimeType,
        fileContentBase64: fileBase64,
        sampleBarcode: sampleBarcode.trim() || undefined,
        sampleType,
        replaceExisting,
      });
      setUploadProgressPct(100);

      setReportTitle('');
      setDoctorName('');
      setClinicalNotes('');
      setFileName('');
      setFileBase64('');
      setReplaceExisting(false);

      setSuccessMsg(
        t(
          'लैब रिपोर्ट निजी Google Drive में सुरक्षित रूप से अपलोड हो गई है, रिपोर्ट तैयार हो गई है, और मरीज को रिपोर्ट उपलब्ध करा दी गई है।',
          'Lab report uploaded to Private Google Drive, sample status updated to Report Ready, and report delivered to the linked patient account.'
        )
      );
      await loadPartnerClinicalData();
    } catch (err) {
      setUploadProgressPct(0);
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

  const summary = dashboardOverview?.summary;
  const payoutSummary = dashboardOverview?.payoutSummary;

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

      {/* SECTION A: COMPLETE OPERATIONAL LAB PARTNER DASHBOARD */}
      {isLabPartner && (
        <>
          <section className="card">
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '0.75rem',
                marginBottom: '0.75rem',
              }}
            >
              <div>
                <span className="badge badge-verified">
                  {t(
                    'पैथोलॉजी लैब पार्टनर ऑपरेशनल डैशबोर्ड',
                    'LABORATORY PARTNER OPERATIONAL DASHBOARD'
                  )}
                </span>
                <h3
                  style={{
                    margin: '0.45rem 0 0.2rem',
                    color: 'var(--nitya-deep-emerald)',
                  }}
                >
                  {dashboardOverview?.labDisplayName ||
                    t('सत्यापित पैथोलॉजी लैब', 'Verified Pathology Laboratory')}
                </h3>
                <p
                  style={{
                    margin: 0,
                    color: 'var(--nitya-text-secondary)',
                    fontSize: '0.88rem',
                  }}
                >
                  {t(
                    'सैंपल कलेक्शन, बारकोड ट्रैकिंग, सैंपल लाइफसाइकल, सुरक्षित Google Drive रिपोर्ट अपलोड और UPI पेआउट प्रबंधन।',
                    'Sample collection, barcode tracking, sample lifecycle, secure Google Drive report upload, and UPI payout summary.'
                  )}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => void loadPartnerClinicalData()}
                disabled={isLoading}
              >
                {t('डैशबोर्ड रीफ्रेश करें', 'Refresh Dashboard')}
              </button>
            </div>

            {/* 1. Dashboard Overview & Booking Statistics */}
            {summary && (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(155px, 1fr))',
                  gap: '0.75rem',
                  marginBottom: '1.25rem',
                }}
              >
                <div
                  style={{
                    padding: '0.85rem',
                    background: 'var(--nitya-ivory)',
                    borderRadius: '0.6rem',
                    border: '1px solid var(--nitya-border)',
                  }}
                >
                  <small style={{ color: 'var(--nitya-text-secondary)' }}>
                    {t('कुल लैब बुकिंग', 'Total Lab Bookings')}
                  </small>
                  <div
                    style={{
                      fontSize: '1.35rem',
                      fontWeight: 700,
                      color: 'var(--nitya-deep-emerald)',
                    }}
                  >
                    {summary.totalBookings}
                  </div>
                </div>
                <div
                  style={{
                    padding: '0.85rem',
                    background: 'var(--nitya-ivory)',
                    borderRadius: '0.6rem',
                    border: '1px solid var(--nitya-border)',
                  }}
                >
                  <small style={{ color: 'var(--nitya-text-secondary)' }}>
                    {t('नई / स्वीकृत बुकिंग', 'New / Accepted')}
                  </small>
                  <div
                    style={{
                      fontSize: '1.35rem',
                      fontWeight: 700,
                      color: 'var(--nitya-deep-emerald)',
                    }}
                  >
                    {summary.newConfirmedCount} / {summary.acceptedCount}
                  </div>
                </div>
                <div
                  style={{
                    padding: '0.85rem',
                    background: 'var(--nitya-ivory)',
                    borderRadius: '0.6rem',
                    border: '1px solid var(--nitya-border)',
                  }}
                >
                  <small style={{ color: 'var(--nitya-text-secondary)' }}>
                    {t('प्रगति में / पूर्ण बुकिंग', 'In Progress / Completed')}
                  </small>
                  <div
                    style={{
                      fontSize: '1.35rem',
                      fontWeight: 700,
                      color: 'var(--nitya-deep-emerald)',
                    }}
                  >
                    {summary.inProgressCount} / {summary.completedCount}
                  </div>
                </div>
                <div
                  style={{
                    padding: '0.85rem',
                    background: 'var(--nitya-ivory)',
                    borderRadius: '0.6rem',
                    border: '1px solid var(--nitya-border)',
                  }}
                >
                  <small style={{ color: 'var(--nitya-text-secondary)' }}>
                    {t('जांच प्रक्रिया में सैंपल', 'Samples in Processing')}
                  </small>
                  <div
                    style={{
                      fontSize: '1.35rem',
                      fontWeight: 700,
                      color: 'var(--nitya-deep-emerald)',
                    }}
                  >
                    {summary.samplesInProcessingCount}
                  </div>
                </div>
                <div
                  style={{
                    padding: '0.85rem',
                    background: 'var(--nitya-ivory)',
                    borderRadius: '0.6rem',
                    border: '1px solid var(--nitya-border)',
                  }}
                >
                  <small style={{ color: 'var(--nitya-text-secondary)' }}>
                    {t('रिपोर्ट तैयार', 'Reports Ready')}
                  </small>
                  <div
                    style={{
                      fontSize: '1.35rem',
                      fontWeight: 700,
                      color: '#0e7c61',
                    }}
                  >
                    {summary.reportsReadyCount}
                  </div>
                </div>
                <div
                  style={{
                    padding: '0.85rem',
                    background: 'var(--nitya-ivory)',
                    borderRadius: '0.6rem',
                    border: '1px solid var(--nitya-border)',
                  }}
                >
                  <small style={{ color: 'var(--nitya-text-secondary)' }}>
                    {t('पुनः सैंपल / अस्वीकृत', 'Recollection / Rejected')}
                  </small>
                  <div
                    style={{
                      fontSize: '1.35rem',
                      fontWeight: 700,
                      color:
                        summary.recollectionOrRejectedCount > 0
                          ? '#b42318'
                          : 'var(--nitya-deep-emerald)',
                    }}
                  >
                    {summary.recollectionOrRejectedCount}
                  </div>
                </div>
              </div>
            )}

            {/* 2. Search by Booking ID / Patient Reference & Status Filters */}
            <div
              style={{
                padding: '1rem',
                background: 'var(--nitya-soft-sage)',
                borderRadius: '0.65rem',
                marginBottom: '1.25rem',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '0.5rem',
                  marginBottom: '0.75rem',
                }}
              >
                {[
                  {
                    key: 'ALL',
                    hi: 'सभी बुकिंग (All)',
                    en: 'All Bookings',
                  },
                  {
                    key: 'CONFIRMED',
                    hi: 'नई बुकिंग',
                    en: 'New',
                  },
                  {
                    key: 'PARTNER_ACCEPTED',
                    hi: 'स्वीकृत (ACCEPTED)',
                    en: 'Accepted',
                  },
                  {
                    key: 'IN_PROGRESS',
                    hi: 'प्रगति में',
                    en: 'In Progress',
                  },
                  {
                    key: 'COMPLETED_GROUP',
                    hi: 'पूर्ण बुकिंग',
                    en: 'Completed',
                  },
                ].map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    className={
                      bookingStatusFilter === tab.key
                        ? 'btn btn-primary'
                        : 'btn btn-outline'
                    }
                    onClick={() => setBookingStatusFilter(tab.key)}
                  >
                    {t(tab.hi, tab.en)}
                  </button>
                ))}
              </div>

              <div className="grid-2">
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">
                    {t(
                      'बुकिंग ID / मरीज संदर्भ / बारकोड से खोजें',
                      'Search by Booking ID, Patient Ref, or Sample Barcode'
                    )}
                  </label>
                  <input
                    type="text"
                    className="form-input"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={t(
                      'उदा. LAB-12AB34CD, NITYA-PAT-..., या बारकोड',
                      'e.g. LAB-12AB34CD, Patient ID, or Sample Barcode'
                    )}
                  />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">
                    {t('सैंपल स्थिति फ़िल्टर', 'Filter by Sample Lifecycle Status')}
                  </label>
                  <select
                    className="form-select"
                    value={sampleStatusFilter}
                    onChange={(e) => setSampleStatusFilter(e.target.value)}
                  >
                    <option value="">
                      {t('सभी सैंपल स्थितियाँ (All Sample Statuses)', 'All Sample Statuses')}
                    </option>
                    {SAMPLE_STATUS_FILTER_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {t(opt.hi, opt.en)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* 3. Bookings List & Active Selection */}
            {isLoading ? (
              <p>
                {t(
                  'लैब बुकिंग और सैंपल स्थिति लोड हो रही हैं...',
                  'Loading lab bookings and sample lifecycle records...'
                )}
              </p>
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
                    'चयनित फ़िल्टर/खोज के लिए कोई पात्र बुकिंग नहीं मिली।',
                    'No eligible laboratory bookings match the current search or filter.'
                  )}
                </p>
              </div>
            ) : (
              <div
                style={{
                  display: 'grid',
                  gap: '0.65rem',
                  marginBottom: '1.5rem',
                }}
              >
                {eligibleBookings.map((b) => {
                  const isSelected = b.bookingId === selectedBookingId;
                  return (
                    <div
                      key={b.bookingId}
                      onClick={() => setSelectedBookingId(b.bookingId)}
                      style={{
                        padding: '0.85rem 1rem',
                        borderRadius: '0.6rem',
                        border: isSelected
                          ? '2px solid var(--nitya-deep-emerald)'
                          : '1px solid var(--nitya-border)',
                        background: isSelected
                          ? '#f0faf5'
                          : 'var(--nitya-ivory)',
                        cursor: 'pointer',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '0.65rem',
                      }}
                    >
                      <div>
                        <div
                          style={{
                            fontWeight: 700,
                            color: 'var(--nitya-deep-emerald)',
                          }}
                        >
                          {b.patientFullName} ({b.patientCode}) —{' '}
                          {b.serviceTitle}
                        </div>
                        <small style={{ color: 'var(--nitya-text-secondary)' }}>
                          {t('बुकिंग संदर्भ:', 'Booking Ref:')}{' '}
                          <strong>
                            {b.bookingReference || b.bookingId.slice(0, 8)}
                          </strong>{' '}
                          • {t('माध्यम:', 'Mode:')} {b.deliveryMode} •{' '}
                          {new Date(b.startDateTime).toLocaleString('en-IN', {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })}
                          {b.sampleBarcode
                            ? ` • Barcode: ${b.sampleBarcode}`
                            : ''}
                        </small>
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          gap: '0.45rem',
                          flexWrap: 'wrap',
                        }}
                      >
                        <span className="badge badge-gold">
                          {bookingStatusLabel(b.bookingStatus, t)}
                        </span>
                        <span className="badge badge-verified">
                          {sampleStatusLabel(b.sampleStatus || 'PENDING_COLLECTION', t)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* 4. Selected Booking Details + Sample Collection & Barcode Lifecycle Management */}
            {selectedBooking && (
              <div
                style={{
                  borderTop: '1px solid var(--nitya-border)',
                  paddingTop: '1.25rem',
                  display: 'grid',
                  gap: '1.5rem',
                }}
              >
                {/* Patient & Sample Collection Details Summary */}
                <div
                  style={{
                    padding: '1rem',
                    background: 'var(--nitya-ivory)',
                    borderRadius: '0.65rem',
                    border: '1px solid var(--nitya-border)',
                  }}
                >
                  <h4
                    style={{
                      margin: '0 0 0.5rem',
                      color: 'var(--nitya-deep-emerald)',
                    }}
                  >
                    {t(
                      'चयनित बुकिंग एवं सैंपल कलेक्शन विवरण',
                      'Selected Booking & Sample Collection Details'
                    )}
                  </h4>
                  <div className="grid-2" style={{ fontSize: '0.9rem' }}>
                    <div>
                      <strong>{t('मरीज का नाम:', 'Patient Name:')}</strong>{' '}
                      {selectedBooking.patientFullName} (
                      {selectedBooking.patientCode})
                      <br />
                      <strong>{t('बुकिंग ID:', 'Booking ID:')}</strong>{' '}
                      {selectedBooking.bookingId}
                      <br />
                      <strong>{t('जांच सेवा:', 'Diagnostic Test:')}</strong>{' '}
                      {selectedBooking.serviceTitle} (
                      {selectedBooking.serviceCode})
                    </div>
                    <div>
                      <strong>
                        {t('सैंपल कलेक्शन माध्यम:', 'Collection Mode:')}
                      </strong>{' '}
                      {selectedBooking.deliveryMode}
                      <br />
                      <strong>
                        {t('कलेक्शन पता / शहर:', 'Collection Address / City:')}
                      </strong>{' '}
                      {selectedBooking.serviceAddressLine ||
                        selectedBooking.patientCity ||
                        t('लैब केंद्र', 'Lab Center')}
                      <br />
                      <strong>
                        {t('वर्तमान सैंपल स्थिति:', 'Current Sample Status:')}
                      </strong>{' '}
                      <span className="badge badge-verified">
                        {selectedBooking.sampleStatus || 'PENDING_COLLECTION'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Sample Type, Barcode & Lifecycle Status Update Form */}
                {(selectedBooking.sampleStatus === 'REPORT_READY' || selectedBooking.sampleStatus === 'REJECTED') && (
                  <div className="alert alert-info" role="status">
                    {selectedBooking.sampleStatus === 'REPORT_READY'
                      ? t('रिपोर्ट अपलोड होने के बाद सैंपल स्थिति लॉक है। सुधार के लिए अधिकृत रिपोर्ट-संशोधन प्रक्रिया का उपयोग करें।', 'Sample status is locked after report upload. Use the authorized report replacement workflow for corrections.')
                      : t('अस्वीकृत सैंपल बंद है; नया सैंपल/बुकिंग प्रक्रिया से आगे बढ़ाएँ।', 'This rejected sample is closed; proceed through a new sample or booking workflow.')}
                  </div>
                )}
                <form
                  onSubmit={(e) => void handleUpdateSampleStatus(e)}
                  style={{
                    padding: '1.15rem',
                    background: '#f8fcf9',
                    borderRadius: '0.65rem',
                    border: '1px solid var(--nitya-border)',
                  }}
                >
                  <h4
                    style={{
                      margin: '0 0 0.65rem',
                      color: 'var(--nitya-deep-emerald)',
                    }}
                  >
                    {t(
                      '1. सैंपल बारकोड एवं सैंपल लाइफसाइकल स्थिति अपडेट करें',
                      '1. Sample Barcode & Lifecycle Status Tracking'
                    )}
                  </h4>
                  <div className="grid-2">
                    <div className="form-group">
                      <label className="form-label">
                        {t('सैंपल बारकोड (Unique Barcode) *', 'Sample Barcode (Unique) *')}
                      </label>
                      <input
                        type="text"
                        className="form-input"
                        required
                        minLength={4}
                        maxLength={64}
                        value={sampleBarcode}
                        onChange={(e) => setSampleBarcode(e.target.value)}
                        placeholder="e.g. AYUVDWAR-LAB-89AF12"
                      />
                    </div>

                    <div className="form-group">
                      <label className="form-label">
                        {t('सैंपल का प्रकार (Sample Type) *', 'Sample Type *')}
                      </label>
                      <select
                        className="form-select"
                        value={sampleType}
                        onChange={(e) =>
                          setSampleType(e.target.value as LabSampleTypeValue)
                        }
                      >
                        {SAMPLE_TYPE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {t(opt.hi, opt.en)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="form-group">
                      <label className="form-label">
                        {t(
                          'सैंपल लाइफसाइकल स्थिति (Sample Lifecycle Status) *',
                          'Sample Lifecycle Status *'
                        )}
                      </label>
                      <select
                        className="form-select"
                        value={sampleStatus}
                        disabled={currentSampleStatus === 'REPORT_READY' || currentSampleStatus === 'REJECTED'}
                        onChange={(e) =>
                          setSampleStatus(e.target.value as LabSampleStatusType)
                        }
                      >
                        {sampleStatus === 'REPORT_READY' && (
                          <option value="REPORT_READY" disabled>
                            {t('4. रिपोर्ट तैयार (रिपोर्ट अपलोड के बाद स्वतः)', '4. Report Ready (set after report upload)')}
                          </option>
                        )}
                        {availableSampleStatusOptions.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {t(opt.hi, opt.en)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="form-group">
                      <label className="form-label">
                        {t(
                          'फ्लेबोटोमिस्ट / सैंपल संग्राहक का नाम',
                          'Phlebotomist / Collector Name'
                        )}
                      </label>
                      <input
                        type="text"
                        className="form-input"
                        maxLength={120}
                        value={collectorName}
                        onChange={(e) => setCollectorName(e.target.value)}
                        placeholder={t(
                          'उदा. राजेश शर्मा (Phlebotomist)',
                          'e.g. Rajesh Sharma (Phlebotomist)'
                        )}
                      />
                      <label className="form-label" style={{ display: 'block', marginTop: '0.6rem' }}>
                        {t('कलेक्टर का मोबाइल नंबर', 'Collector Mobile Number')}
                      </label>
                      <input
                        type="tel"
                        inputMode="numeric"
                        className="form-input"
                        maxLength={10}
                        value={collectorMobile}
                        onChange={(e) => setCollectorMobile(e.target.value.replace(/[^0-9]/g, '').slice(0, 10))}
                        placeholder="10-digit mobile number"
                        pattern="[6-9][0-9]{9}"
                      />
                    </div>
                  </div>

                  {(sampleStatus === 'RECOLLECTION_REQUIRED' ||
                    sampleStatus === 'REJECTED') && (
                    <div className="form-group">
                      <label
                        className="form-label"
                        style={{ color: '#b42318', fontWeight: 700 }}
                      >
                        {t(
                          'पुनः सैंपल या अस्वीकृति का अनिवार्य कारण (Mandatory Reason) *',
                          'Mandatory Clinical Reason for Recollection / Rejection *'
                        )}
                      </label>
                      <input
                        type="text"
                        className="form-input"
                        required
                        minLength={5}
                        maxLength={400}
                        value={sampleReason}
                        onChange={(e) => setSampleReason(e.target.value)}
                        placeholder={t(
                          'उदा. सैंपल हेमोलाइज्ड था / अपर्याप्त मात्रा — पुनः सैंपल आवश्यक',
                          'e.g. Hemolyzed specimen / insufficient volume — recollection required'
                        )}
                      />
                    </div>
                  )}

                  <div className="form-group">
                    <label className="form-label">
                      {t('सैंपल कलेक्शन / लैब नोट्स', 'Sample Collection / Handling Notes')}
                    </label>
                    <input
                      type="text"
                      className="form-input"
                      maxLength={500}
                      value={sampleNotes}
                      onChange={(e) => setSampleNotes(e.target.value)}
                      placeholder={t(
                        'उदा. कोल्ड-चेन बॉक्स में प्राप्त, फास्टिंग सत्यापित',
                        'e.g. Received in cold-chain box, fasting verified'
                      )}
                    />
                  </div>

                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={isUpdatingSample || currentSampleStatus === 'REPORT_READY' || currentSampleStatus === 'REJECTED'}
                  >
                    {isUpdatingSample
                      ? t('सैंपल स्थिति सहेजी जा रही है...', 'Saving sample status...')
                      : t(
                          'सैंपल बारकोड और स्थिति अपडेट करें',
                          'Save Sample Barcode & Lifecycle Status'
                        )}
                  </button>

                  {/* Timestamp & Event History Timeline */}
                  {selectedBooking.sampleTracking &&
                    selectedBooking.sampleTracking.eventHistory.length > 0 && (
                      <div style={{ marginTop: '1rem' }}>
                        <h5
                          style={{
                            margin: '0 0 0.45rem',
                            color: 'var(--nitya-deep-emerald)',
                          }}
                        >
                          {t(
                            'सैंपल स्थिति परिवर्तन इतिहास (Timestamp & Event History)',
                            'Sample Status Change Timestamp & Event History'
                          )}
                        </h5>
                        <div style={{ display: 'grid', gap: '0.4rem' }}>
                          {selectedBooking.sampleTracking.eventHistory.map(
                            (ev) => (
                              <div
                                key={ev.id}
                                style={{
                                  padding: '0.5rem 0.75rem',
                                  background: 'var(--nitya-ivory)',
                                  borderRadius: '0.45rem',
                                  fontSize: '0.82rem',
                                  borderLeft:
                                    '3px solid var(--nitya-deep-emerald)',
                                }}
                              >
                                <strong>{ev.status}</strong> • Barcode:{' '}
                                <code>{ev.sampleBarcode}</code> ({ev.sampleType})
                                •{' '}
                                {new Date(ev.timestamp).toLocaleString(
                                  'en-IN',
                                  {
                                    dateStyle: 'medium',
                                    timeStyle: 'short',
                                  }
                                )}
                                {ev.reason ? (
                                  <div style={{ color: '#b42318' }}>
                                    <strong>
                                      {t('कारण:', 'Reason:')}
                                    </strong>{' '}
                                    {ev.reason}
                                  </div>
                                ) : null}
                                {ev.notes ? (
                                  <div
                                    style={{
                                      color: 'var(--nitya-text-secondary)',
                                    }}
                                  >
                                    {ev.notes}
                                  </div>
                                ) : null}
                              </div>
                            )
                          )}
                        </div>
                      </div>
                    )}
                </form>

                {/* 5. Lab Report Upload Form (with Progress & Duplicate Handling) */}
                <form
                  onSubmit={(e) => void handleUploadLabReport(e)}
                  style={{
                    padding: '1.15rem',
                    background: 'var(--nitya-ivory)',
                    borderRadius: '0.65rem',
                    border: '1px solid var(--nitya-border)',
                  }}
                >
                  <h4
                    style={{
                      margin: '0 0 0.5rem',
                      color: 'var(--nitya-deep-emerald)',
                    }}
                  >
                    {t(
                      '2. चयनित बुकिंग के लिए लैब रिपोर्ट अपलोड करें (Private Google Drive)',
                      '2. Upload Verified Lab Report for Selected Booking (Private Google Drive)'
                    )}
                  </h4>
                  <p
                    style={{
                      margin: '0 0 0.85rem',
                      fontSize: '0.86rem',
                      color: 'var(--nitya-text-secondary)',
                    }}
                  >
                    {t(
                      'केवल PDF, PNG या JPEG (अधिकतम 10 MB)। अपलोड सफल होते ही सैंपल स्थिति स्वतः रिपोर्ट तैयार हो जाएगी और मरीज को रिपोर्ट दिखने लगेगी।',
                      'Only PDF, PNG, or JPEG (max 10 MB). Upon upload, sample status automatically changes to Report Ready and the report appears in the patient’s Medical Records.'
                    )}
                  </p>
                  {!(currentSampleStatus === 'PROCESSING' || (currentSampleStatus === 'REPORT_READY' && replaceExisting)) && (
                    <div className="alert alert-info" role="status">
                      {currentSampleStatus === 'REPORT_READY'
                        ? t('रिपोर्ट पहले से तैयार है। संशोधित रिपोर्ट अपलोड करने के लिए “पुरानी रिपोर्ट बदलें” चुनें।', 'A report is already ready. Select “Replace existing report” to upload a revision.')
                        : t('रिपोर्ट अपलोड करने से पहले सैंपल स्थिति को “जाँच प्रक्रिया में” तक अपडेट करें।', 'Complete sample tracking through “Processing” before uploading the report.')}
                    </div>
                  )}

                  <div className="grid-2">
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
                        {t(
                          'पैथोलॉजिस्ट / डॉक्टर का नाम',
                          'Pathologist / Signatory Doctor'
                        )}
                      </label>
                      <input
                        type="text"
                        className="form-input"
                        maxLength={120}
                        value={doctorName}
                        onChange={(e) => setDoctorName(e.target.value)}
                        placeholder={t(
                          'उदा. डॉ. अनिल वर्मा (MD Pathology)',
                          'e.g. Dr. Anil Verma (MD Pathology)'
                        )}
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
                        {t(
                          'लैब रिपोर्ट PDF / छवि (अधिकतम 10 MB) *',
                          'Lab Report PDF / Image (Max 10 MB) *'
                        )}
                      </label>
                      <input
                        type="file"
                        className="form-input"
                        accept="application/pdf,image/png,image/jpeg,.pdf,.png,.jpg,.jpeg"
                        required
                        onChange={handleLabFileSelect}
                      />
                    </div>
                  </div>

                  <div className="form-group">
                    <label className="form-label">
                      {t(
                        'लैब क्लिनिकल टिप्पणी (वैकल्पिक)',
                        'Clinical Remarks (Optional)'
                      )}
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

                  {selectedBooking.uploadedReportCount > 0 && (
                    <div className="form-group">
                      <label
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.5rem',
                          fontSize: '0.88rem',
                          cursor: 'pointer',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={replaceExisting}
                          onChange={(e) => setReplaceExisting(e.target.checked)}
                        />
                        <span>
                          {t(
                            'इस बुकिंग की पुरानी रिपोर्ट को संशोधित/नई रिपोर्ट से बदलें (Replace existing report)',
                            'Replace existing uploaded report for this booking with this revised version'
                          )}
                        </span>
                      </label>
                    </div>
                  )}

                  {isUploading && uploadProgressPct > 0 && (
                    <div
                      style={{
                        marginBottom: '0.75rem',
                        background: '#e2ece7',
                        borderRadius: '999px',
                        overflow: 'hidden',
                        height: '8px',
                      }}
                    >
                      <div
                        style={{
                          width: `${uploadProgressPct}%`,
                          height: '100%',
                          background: 'var(--nitya-deep-emerald)',
                          transition: 'width 0.25s ease',
                        }}
                      />
                    </div>
                  )}

                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={isUploading || !(currentSampleStatus === 'PROCESSING' || (currentSampleStatus === 'REPORT_READY' && replaceExisting))}
                  >
                    {isUploading
                      ? t(
                          `रिपोर्ट अपलोड हो रही है (${uploadProgressPct}%)...`,
                          `Uploading lab report (${uploadProgressPct}%)...`
                        )
                      : t(
                          'मरीज के खाते में लैब रिपोर्ट अपलोड करें',
                          'Upload Lab Report to Patient Account'
                        )}
                  </button>
                </form>
              </div>
            )}

            {/* 6. Uploaded Reports List */}
            {uploadedReports.length > 0 && (
              <div style={{ marginTop: '1.25rem' }}>
                <h4
                  style={{
                    margin: '0 0 0.5rem',
                    color: 'var(--nitya-deep-emerald)',
                  }}
                >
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
                        {rep.sampleBarcode
                          ? ` • Barcode: ${rep.sampleBarcode}`
                          : ''}
                      </span>
                      <span className="badge badge-verified">
                        {t('रिपोर्ट तैयार • मरीज को उपलब्ध', 'Report ready • Delivered')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* 7. Lab Partner Earnings & UPI VPA-Only Payout Summary */}
          {payoutSummary && (
            <section className="card">
              <span className="badge badge-gold">
                {t(
                  'लैब पार्टनर कमाई एवं UPI VPA पेआउट विवरण',
                  'LAB PARTNER EARNINGS & UPI VPA PAYOUT SUMMARY'
                )}
              </span>
              <h3
                style={{
                  margin: '0.5rem 0 0.35rem',
                  color: 'var(--nitya-deep-emerald)',
                }}
              >
                {t(
                  'कमाई, निपटान और UPI VPA पेआउट इतिहास',
                  'Lab Earnings, Settlements & UPI VPA Payout History'
                )}
              </h3>
              <p
                style={{
                  margin: '0 0 0.85rem',
                  fontSize: '0.88rem',
                  color: 'var(--nitya-text-secondary)',
                }}
              >
                {t(
                  'सुरक्षा नियम (UPI VPA Only): लैब पार्टनर पेआउट केवल सत्यापित UPI VPA (UPI ID) के माध्यम से होते हैं। हम कभी भी Bank Account Number, IFSC, UPI PIN या OTP नहीं माँगते।',
                  'Security Policy (UPI VPA Only): Lab partner payouts use verified UPI VPA addresses only. We never collect Bank Account Numbers, IFSC, UPI PIN, or OTP.'
                )}
              </p>

              <div className="grid-3" style={{ marginBottom: '1rem' }}>
                <div
                  style={{
                    padding: '0.85rem',
                    background: 'var(--nitya-ivory)',
                    borderRadius: '0.55rem',
                    border: '1px solid var(--nitya-border)',
                  }}
                >
                  <small style={{ color: 'var(--nitya-text-secondary)' }}>
                    {t('कुल बुकिंग नेट अंश', 'Total Booking Net Share')}
                  </small>
                  <div
                    style={{
                      fontSize: '1.2rem',
                      fontWeight: 700,
                      color: 'var(--nitya-deep-emerald)',
                    }}
                  >
                    {formatPaiseToInr(payoutSummary.totalBookingNetPayablePaise)}
                  </div>
                </div>
                <div
                  style={{
                    padding: '0.85rem',
                    background: 'var(--nitya-ivory)',
                    borderRadius: '0.55rem',
                    border: '1px solid var(--nitya-border)',
                  }}
                >
                  <small style={{ color: 'var(--nitya-text-secondary)' }}>
                    {t('पेआउट हेतु पात्र राशि', 'Eligible for Payout')}
                  </small>
                  <div
                    style={{
                      fontSize: '1.2rem',
                      fontWeight: 700,
                      color: 'var(--nitya-deep-emerald)',
                    }}
                  >
                    {formatPaiseToInr(payoutSummary.eligibleForPayoutPaise)}
                  </div>
                </div>
                <div
                  style={{
                    padding: '0.85rem',
                    background: 'var(--nitya-ivory)',
                    borderRadius: '0.55rem',
                    border: '1px solid var(--nitya-border)',
                  }}
                >
                  <small style={{ color: 'var(--nitya-text-secondary)' }}>
                    {t('भुगतान की गई राशि (Settled)', 'Settled / Paid Out')}
                  </small>
                  <div
                    style={{
                      fontSize: '1.2rem',
                      fontWeight: 700,
                      color: '#0e7c61',
                    }}
                  >
                    {formatPaiseToInr(payoutSummary.settledPaidPaise)}
                  </div>
                </div>
              </div>

              {payoutSummary.upiPayoutAccounts.length > 0 && (
                <div style={{ fontSize: '0.86rem' }}>
                  <strong>
                    {t('पंजीकृत UPI VPA खाते:', 'Registered UPI VPA Accounts:')}
                  </strong>{' '}
                  {payoutSummary.upiPayoutAccounts
                    .map(
                      (a) =>
                        `${a.beneficiaryName} (${a.upiVpaMasked} • ${a.verificationStatus})`
                    )
                    .join(' | ')}
                </div>
              )}
            </section>
          )}
        </>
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
                <span className="badge badge-verified">{item.category}</span>
                <h4
                  style={{
                    margin: '0.45rem 0 0.25rem',
                    color: 'var(--nitya-deep-emerald)',
                  }}
                >
                  {item.title}
                </h4>
                <p
                  style={{
                    margin: '0 0 0.5rem',
                    fontSize: '0.86rem',
                    color: 'var(--nitya-text-secondary)',
                  }}
                >
                  <strong>{t('मरीज:', 'Patient:')}</strong>{' '}
                  {item.patientFullName} ({item.patientCode})
                  <br />
                  <strong>{t('रिपोर्ट तिथि:', 'Report Date:')}</strong>{' '}
                  {item.reportDate}
                  <br />
                  <strong>{t('उद्देश्य:', 'Purpose:')}</strong> {item.purpose}
                  <br />
                  <strong>{t('मान्य समय:', 'Expires:')}</strong>{' '}
                  {new Date(item.expiresAt).toLocaleString()}
                </p>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busyShareId === item.shareId}
                  onClick={() => void handleDownloadSharedRecord(item)}
                >
                  {busyShareId === item.shareId
                    ? t('डाउनलोड हो रहा है...', 'Downloading...')
                    : t('रिपोर्ट देखें / डाउनलोड करें', 'View / Download Report')}
                </button>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
