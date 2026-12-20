import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { ApiClientError } from '../api/client';
import { partnerApi } from '../api/partner.api';
import type {
  MarketplaceBookingRecord,
  PartnerWorkspaceOverview,
  ServiceDeliveryMode,
} from '../api/types';
import {
  GoogleMapEmbedCard,
  GpsLocationDetectorButton,
} from '../components/GoogleMapLocationWidget';
import type { AppPageRoute } from '../components/Navbar';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { formatPaiseToInr } from '../i18n/translations';

const PartnerMedicalRecordsSection = lazy(() =>
  import('../components/PartnerMedicalRecordsSection').then((m) => ({
    default: m.PartnerMedicalRecordsSection,
  }))
);

const LabPartnerDashboard = lazy(() =>
  import('../components/LabPartnerDashboard').then((m) => ({ default: m.LabPartnerDashboard }))
);

const LabMasterTestLibrarySection = lazy(() =>
  import('../components/LabMasterTestLibrarySection').then((m) => ({
    default: m.LabMasterTestLibrarySection,
  }))
);

interface PartnerOnboardingPageProps {
  onNavigate: (route: AppPageRoute) => void;
}

const PARTNER_ROLES = new Set([
  'DOCTOR',
  'LAB',
  'STAFF_NURSE',
  'CRITICAL_CARE_NURSE',
  'ICU_NURSE',
  'GDA',
  'PHYSIOTHERAPIST',
  'PHLEBOTOMIST',
  'PHARMACY',
  'DELIVERY',
  'HOSPITAL',
]);


type NursingUploadFile = File & { type: 'application/pdf' | 'image/png' | 'image/jpeg' };

async function encodeNursingUpload(file: File): Promise<{ fileName: string; mimeType: 'application/pdf' | 'image/png' | 'image/jpeg'; fileContentBase64: string }> {
  const allowed = ['application/pdf', 'image/png', 'image/jpeg'];
  if (!allowed.includes(file.type)) throw new Error('Only PDF, PNG or JPEG documents are accepted.');
  if (file.size <= 0 || file.size > 5 * 1024 * 1024) throw new Error('Each verification document must be 5 MB or smaller.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return {
    fileName: file.name.slice(0, 160),
    mimeType: file.type as 'application/pdf' | 'image/png' | 'image/jpeg',
    fileContentBase64: btoa(binary),
  };
}

const NursingCredentialCard: React.FC = () => {
  const { t } = useLanguage();
  const [profile, setProfile] = useState<import('../api/types').NursingProfileStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [gender, setGender] = useState<'MALE' | 'FEMALE' | 'OTHER' | 'NOT_SPECIFIED'>('NOT_SPECIFIED');
  const [qualification, setQualification] = useState<'ANM' | 'GNM' | 'BSC_NURSING' | 'OTHER'>('GNM');
  const [qualificationOther, setQualificationOther] = useState('');
  const [authority, setAuthority] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [expiry, setExpiry] = useState('');
  const [governmentFile, setGovernmentFile] = useState<File | null>(null);
  const [policeFile, setPoliceFile] = useState<File | null>(null);

  const refresh = async () => {
    setLoading(true);
    try {
      setProfile(await partnerApi.getOwnNursingProfile());
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : 'Could not load nursing verification status.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void refresh(); }, []);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setSuccess('');
    if (!governmentFile || !policeFile) {
      setError(t('सरकारी पहचान और पुलिस सत्यापन—दोनों दस्तावेज़ आवश्यक हैं।', 'Both government ID and police verification documents are required.'));
      return;
    }
    setSubmitting(true);
    try {
      const result = await partnerApi.submitNursingProfile({
        gender,
        qualification,
        ...(qualification === 'OTHER' ? { qualificationOther: qualificationOther.trim() } : {}),
        registrationAuthority: authority.trim(),
        registrationNumber: registrationNumber.trim(),
        registrationExpiryDate: expiry,
        governmentIdFile: await encodeNursingUpload(governmentFile),
        policeVerificationFile: await encodeNursingUpload(policeFile),
      });
      setProfile(result);
      setGovernmentFile(null);
      setPoliceFile(null);
      setSuccess(t('नर्सिंग दस्तावेज़ सुरक्षित रूप से जमा हो गए हैं। प्रशासनिक सत्यापन लंबित है।', 'Nursing credentials were submitted securely. Admin verification is pending.'));
      event.currentTarget.reset();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : e instanceof Error ? e.message : 'Could not submit nursing credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="card" style={{ marginBottom: '1rem' }}>
      <h2 style={{ marginTop: 0 }}>{t('नर्सिंग योग्यता और सुरक्षा सत्यापन', 'Nursing Qualification & Safety Verification')}</h2>
      <p style={{ color: 'var(--nitya-text-secondary)' }}>
        {t('ANM/GNM/B.Sc Nursing पंजीकरण, सरकारी पहचान और पुलिस सत्यापन जमा करें। मंज़ूरी तक Home Care नर्स असाइनमेंट नहीं मिलेंगे।', 'Submit your ANM/GNM/B.Sc Nursing registration, government ID and police verification. Home Care assignments remain unavailable until approved.')}
      </p>
      {loading ? <p>{t('स्थिति लोड हो रही है…', 'Loading status…')}</p> : profile ? (
        <div role="status" aria-live="polite">
          <p><strong>{t('स्थिति:', 'Status:')}</strong> {profile.verificationStatus}</p>
          <p>{t('योग्यता:', 'Qualification:')} {profile.qualification} · {profile.registrationNumberMasked}</p>
          <p>{t('सरकारी पहचान:', 'Government ID:')} {profile.governmentIdStatus} · {t('पुलिस सत्यापन:', 'Police verification:')} {profile.policeVerificationStatus}</p>
          {profile.rejectionReason && <p>{t('सुधार का कारण:', 'Reason for changes:')} {profile.rejectionReason}</p>}
          <button type="button" className="btn btn-outline" onClick={() => void refresh()}>{t('स्थिति ताज़ा करें', 'Refresh status')}</button>
        </div>
      ) : null}
      {error && <p className="alert alert-error" role="alert">{error}</p>}
      {success && <p className="alert alert-success" role="status">{success}</p>}
      {(!profile || profile.verificationStatus === 'REJECTED') && (
        <form onSubmit={(e) => void submit(e)}>
          <div className="grid-2">
            <div className="form-group">
              <label className="form-label">{t('लिंग', 'Gender')}</label>
              <select className="form-select" value={gender} onChange={(e) => setGender(e.target.value as typeof gender)}>
                <option value="NOT_SPECIFIED">{t('नहीं बताया', 'Prefer not to say')}</option>
                <option value="FEMALE">{t('महिला', 'Female')}</option>
                <option value="MALE">{t('पुरुष', 'Male')}</option>
                <option value="OTHER">{t('अन्य', 'Other')}</option>
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">{t('नर्सिंग योग्यता', 'Nursing qualification')}</label>
              <select className="form-select" value={qualification} onChange={(e) => setQualification(e.target.value as typeof qualification)}>
                <option value="ANM">ANM</option><option value="GNM">GNM</option><option value="BSC_NURSING">B.Sc Nursing</option><option value="OTHER">{t('अन्य', 'Other')}</option>
              </select>
            </div>
          </div>
          {qualification === 'OTHER' && <div className="form-group"><label className="form-label">{t('योग्यता का विवरण', 'Qualification details')}</label><input className="form-input" value={qualificationOther} onChange={(e) => setQualificationOther(e.target.value)} required /></div>}
          <div className="grid-2">
            <div className="form-group"><label className="form-label">{t('नर्सिंग काउंसिल / पंजीकरण प्राधिकरण', 'Nursing council / registration authority')}</label><input className="form-input" value={authority} onChange={(e) => setAuthority(e.target.value)} minLength={3} maxLength={160} required /></div>
            <div className="form-group"><label className="form-label">{t('पंजीकरण संख्या', 'Registration number')}</label><input className="form-input" value={registrationNumber} onChange={(e) => setRegistrationNumber(e.target.value)} minLength={3} maxLength={80} required /></div>
          </div>
          <div className="form-group"><label className="form-label">{t('पंजीकरण समाप्ति तिथि', 'Registration expiry date')}</label><input type="date" className="form-input" value={expiry} onChange={(e) => setExpiry(e.target.value)} min={new Date().toISOString().slice(0, 10)} required /></div>
          <div className="grid-2">
            <div className="form-group"><label className="form-label">{t('सरकारी पहचान दस्तावेज़ (PDF/JPG/PNG, अधिकतम 5 MB)', 'Government ID document (PDF/JPG/PNG, max 5 MB)')}</label><input type="file" className="form-input" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" onChange={(e) => setGovernmentFile(e.target.files?.[0] || null)} required /></div>
            <div className="form-group"><label className="form-label">{t('पुलिस सत्यापन दस्तावेज़ (PDF/JPG/PNG, अधिकतम 5 MB)', 'Police verification document (PDF/JPG/PNG, max 5 MB)')}</label><input type="file" className="form-input" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" onChange={(e) => setPoliceFile(e.target.files?.[0] || null)} required /></div>
          </div>
          <button type="submit" className="btn btn-primary" disabled={submitting}>{submitting ? t('जमा हो रहा है…', 'Submitting…') : t('नर्सिंग सत्यापन के लिए जमा करें', 'Submit nursing verification')}</button>
        </form>
      )}
      <p className="section-note">{t('दस्तावेज़ निजी स्टोरेज में रखे जाते हैं। पूरा पहचान नंबर वेबसाइट पर नहीं दिखाया जाता। केवल अधिकृत clinical admin समीक्षा कर सकते हैं।', 'Documents are stored privately. Full identity numbers are not displayed in the portal. Only authorized clinical admins can review them.')}</p>
    </section>
  );
};

export const PartnerOnboardingPage: React.FC<PartnerOnboardingPageProps> = ({
  onNavigate,
}) => {
  const { user } = useAuth();
  const { t } = useLanguage();

  const [workspace, setWorkspace] = useState<PartnerWorkspaceOverview | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Profile Registration Form
  const [displayName, setDisplayName] = useState('');
  const [legalBusinessName, setLegalBusinessName] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [licenseAuthority, setLicenseAuthority] = useState('Rajasthan Medical Council');
  const [licenseExpiryDate, setLicenseExpiryDate] = useState('2029-12-31');
  const [qualificationSummary, setQualificationSummary] = useState('');
  const [yearsOfExperience, setYearsOfExperience] = useState(5);
  const [serviceCity, setServiceCity] = useState('Todabhim');
  const [servicePincode, setServicePincode] = useState('321611');
  const [serviceRadiusKm, setServiceRadiusKm] = useState(15);
  const [clinicAddress, setClinicAddress] = useState('');

  // Payout Account Form (F-07)
  const [beneficiaryName, setBeneficiaryName] = useState('');
  const [upiId, setUpiId] = useState('');

  // Service Catalog Form (INR input converted to exact integer paise)
  const [serviceCode, setServiceCode] = useState('GEN_CONSULT_01');
  const [serviceTitle, setServiceTitle] = useState('');
  const [serviceTitleHi, setServiceTitleHi] = useState('');
  const [serviceDesc, setServiceDesc] = useState('');
  const [deliveryMode, setDeliveryMode] = useState<ServiceDeliveryMode>('CLINIC_OR_FACILITY');
  const [basePriceRupees, setBasePriceRupees] = useState('300');
  const [homeVisitFeeRupees, setHomeVisitFeeRupees] = useState('0');
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [preparationInstructions, setPreparationInstructions] = useState('');
  const [slotServiceCatalogId, setSlotServiceCatalogId] = useState('');

  // Availability Slot Form
  const defaultStart = new Date(Date.now() + 24 * 60 * 60 * 1000);
  defaultStart.setMinutes(0, 0, 0);
  const defaultEnd = new Date(defaultStart.getTime() + 60 * 60 * 1000);

  const [slotStartIso, setSlotStartIso] = useState(defaultStart.toISOString().slice(0, 16));
  const [slotEndIso, setSlotEndIso] = useState(defaultEnd.toISOString().slice(0, 16));
  const [maxCapacity, setMaxCapacity] = useState(1);

  // Partner Booking Action State (F-07)
  const [busyBookingId, setBusyBookingId] = useState<string | null>(null);
  const [partnerOtpInputs, setPartnerOtpInputs] = useState<Record<string, string>>({});
  const [isSavingAvailability, setIsSavingAvailability] = useState(false);
  const [busyCatalogId, setBusyCatalogId] = useState<string | null>(null);
  const [busySlotId, setBusySlotId] = useState<string | null>(null);
  const [isRequestingPayout, setIsRequestingPayout] = useState(false);

  const isEligiblePartner = Boolean(user && PARTNER_ROLES.has(user.role));

  const loadWorkspace = useCallback(async () => {
    if (!isEligiblePartner) return;
    setIsLoading(true);
    setErrorMsg(null);
    try {
      // Profile status is readable while pending; operational workspace is Owner-gated.
      let profile;
      try {
        profile = await partnerApi.getOwnProfile();
      } catch (profileErr) {
        if (profileErr instanceof ApiClientError && profileErr.statusCode === 404) {
          setWorkspace(null);
          return;
        }
        throw profileErr;
      }

      if (profile.verificationStatus !== 'VERIFIED_APPROVED') {
        setWorkspace({
          profile,
          payoutAccounts: [],
          services: [],
          availabilitySlots: [],
          bookings: [],
          settlements: [],
          payoutRequests: [],
          recoveries: [],
        });
        return;
      }

      const data = await partnerApi.getWorkspace();
      setWorkspace(data);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      }
    } finally {
      setIsLoading(false);
    }
  }, [isEligiblePartner]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const handleRegisterProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await partnerApi.registerProfile({
        displayName: displayName.trim(),
        legalBusinessName: legalBusinessName.trim() || undefined,
        registrationNumber: registrationNumber.trim(),
        licenseAuthority: licenseAuthority.trim(),
        licenseExpiryDate: new Date(licenseExpiryDate).toISOString(),
        qualificationSummary: qualificationSummary.trim(),
        yearsOfExperience: Number(yearsOfExperience),
        serviceCity: serviceCity.trim(),
        servicePincode: servicePincode.trim(),
        serviceRadiusKm: Number(serviceRadiusKm),
        clinicAddress: clinicAddress.trim() || undefined,
        submitForVerification: true,
      });
      setSuccessMsg(
        t(
          'पार्टनर KYC प्रोफ़ाइल सफलतापूर्वक जमा हो गई है! प्रशासन सत्यापन (VERIFIED_APPROVED) के बाद यह कैटलॉग में लाइव होगी।',
          'Partner KYC profile submitted for Admin verification (PENDING_ADMIN_REVIEW -> VERIFIED_APPROVED).'
        )
      );
      await loadWorkspace();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      }
    }
  };

  const handleCreatePayoutAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (beneficiaryName.trim().length < 2) {
      setErrorMsg(
        t(
          'कृपया लाभार्थी का नाम (कम से कम 2 अक्षर) दर्ज करें।',
          'Please enter the beneficiary name (at least 2 characters).'
        )
      );
      return;
    }

    const cleanUpiId = upiId.trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{1,127}@[A-Za-z0-9][A-Za-z0-9.-]{1,63}$/.test(cleanUpiId)) {
      setErrorMsg(
        t(
          'कृपया सही UPI ID (VPA) दर्ज करें, जैसे clinic@bank। UPI PIN या OTP कभी न दें।',
          'Please enter a valid UPI ID (VPA), e.g. clinic@bank. Never share a UPI PIN or OTP.'
        )
      );
      return;
    }

    try {
      await partnerApi.createPayoutAccount({
        payoutMethod: 'UPI_VPA',
        beneficiaryName: beneficiaryName.trim(),
        upiId: cleanUpiId,
      });
      setSuccessMsg(
        t(
          'पेआउट खाता सफलतापूर्वक पंजीकृत हो गया है (वित्त प्रशासन सत्यापन हेतु PENDING_VERIFICATION)।',
          'Payout account registered (status: PENDING_VERIFICATION until approved by Finance Admin).'
        )
      );
      setUpiId('');
      await loadWorkspace();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      }
    }
  };

  const handleCreateService = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const basePaise = Math.round(Number(basePriceRupees) * 100);
    const homePaise = Math.round(Number(homeVisitFeeRupees || '0') * 100);
    if (!Number.isInteger(basePaise) || basePaise < 100) {
      setErrorMsg(
        t(
          'मूल सेवा शुल्क कम से कम ₹1 (100 पैसे) होना चाहिए।',
          'Base service fee must be at least ₹1 (100 paise).'
        )
      );
      return;
    }

    try {
      await partnerApi.createServiceCatalogItem({
        serviceCode: serviceCode.trim().toUpperCase(),
        title: serviceTitle.trim(),
        titleHindi: serviceTitleHi.trim() || undefined,
        description: serviceDesc.trim(),
        deliveryMode,
        basePricePaise: basePaise,
        homeVisitFeePaise: homePaise,
        durationMinutes: Number(durationMinutes),
        preparationInstructions: preparationInstructions.trim() || undefined,
      });
      setSuccessMsg(
        t(
          'नई सेवा सफलतापूर्वक जोड़ी गई है (प्रशासन अनुमोदन हेतु PENDING_APPROVAL)।',
          'Service listing created (status: PENDING_APPROVAL until verified by Admin).'
        )
      );
      await loadWorkspace();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      }
    }
  };

  const handleCreateSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      if (!slotServiceCatalogId) {
        setErrorMsg(t('समय स्लॉट बनाने से पहले स्वीकृत सेवा चुनें।', 'Select an approved service before publishing an availability slot.'));
        return;
      }
      if (new Date(slotEndIso).getTime() <= new Date(slotStartIso).getTime()) {
        setErrorMsg(t('समाप्ति समय, प्रारंभ समय के बाद होना चाहिए।', 'End time must be later than start time.'));
        return;
      }
      await partnerApi.createAvailabilitySlot({
        serviceCatalogId: slotServiceCatalogId,
        slotStartTime: new Date(slotStartIso).toISOString(),
        slotEndTime: new Date(slotEndIso).toISOString(),
        maxConcurrentCapacity: Number(maxCapacity),
      });
      setSuccessMsg(
        t(
          'नया उपलब्धता समय स्लॉट जोड़ दिया गया है!',
          'Availability slot added successfully!'
        )
      );
      await loadWorkspace();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      }
    }
  };

  const handleToggleServiceActive = async (serviceId: string, isActive: boolean) => {
    setBusyCatalogId(serviceId);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await partnerApi.updateServiceCatalogItem(serviceId, { isActive: !isActive });
      setSuccessMsg(t(!isActive ? 'सेवा फिर से सक्रिय कर दी गई।' : 'सेवा निष्क्रिय कर दी गई।', !isActive ? 'Service reactivated.' : 'Service deactivated.'));
      await loadWorkspace();
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : t('सेवा अपडेट नहीं हो सकी।', 'Could not update service.'));
    } finally {
      setBusyCatalogId(null);
    }
  };

  const handleToggleSlotBlocked = async (slotId: string, isBlocked: boolean) => {
    setBusySlotId(slotId);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await partnerApi.updateAvailabilitySlot(slotId, { isBlocked: !isBlocked });
      setSuccessMsg(t(!isBlocked ? 'समय स्लॉट ब्लॉक कर दिया गया।' : 'समय स्लॉट फिर से खोल दिया गया।', !isBlocked ? 'Availability slot blocked.' : 'Availability slot reopened.'));
      await loadWorkspace();
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : t('स्लॉट अपडेट नहीं हो सका।', 'Could not update slot.'));
    } finally {
      setBusySlotId(null);
    }
  };

  const handleCreatePayoutRequest = async (accountId: string) => {
    setIsRequestingPayout(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await partnerApi.createPayoutRequest({
        idempotencyKey: `partner-payout-${crypto.randomUUID()}`,
        payoutAccountId: accountId,
      });
      setSuccessMsg(t('पेआउट अनुरोध जमा हो गया है। भुगतान केवल Owner द्वारा मैन्युअल सत्यापन के बाद होगा।', 'Payout request submitted. Transfer remains manual and subject to Owner verification.'));
      await loadWorkspace();
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : t('पेआउट अनुरोध जमा नहीं हो सका।', 'Could not submit payout request.'));
    } finally {
      setIsRequestingPayout(false);
    }
  };

  const handleToggleDoctorAvailability = async () => {
    const profile = workspace?.profile;
    if (
      !profile ||
      profile.partnerCategory !== 'DOCTOR' ||
      profile.verificationStatus !== 'VERIFIED_APPROVED' ||
      isSavingAvailability
    ) {
      return;
    }

    setIsSavingAvailability(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const updated = await partnerApi.updateOwnProfile({
        isAcceptingBookings: !profile.isAcceptingBookings,
      });
      setWorkspace((current) => current ? { ...current, profile: updated } : current);
      setSuccessMsg(
        updated.isAcceptingBookings
          ? t('आप अब नई ऑनलाइन कंसल्टेशन बुकिंग स्वीकार कर रहे हैं।', 'You are now accepting new consultation bookings.')
          : t('आपने नई बुकिंग रोक दी हैं। पहले से पुष्टि की गई अपॉइंटमेंट बनी रहेंगी।', 'New bookings are paused. Already confirmed appointments remain unchanged.')
      );
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg(t('उपलब्धता बदलना संभव नहीं हुआ। कृपया फिर कोशिश करें।', 'Could not update availability. Please try again.'));
      }
    } finally {
      setIsSavingAvailability(false);
    }
  };

  const handlePartnerRespond = async (
    bookingId: string,
    decision: 'ACCEPT' | 'REJECT'
  ) => {
    setBusyBookingId(bookingId);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await partnerApi.respondToBooking(bookingId, {
        decision,
        ...(decision === 'REJECT'
          ? { rejectionReason: 'Slot unavailable — declined by partner from web workspace' }
          : {}),
      });
      setSuccessMsg(
        decision === 'ACCEPT'
          ? t('बुकिंग स्वीकार कर ली गई है (PARTNER_ACCEPTED)।', 'Booking accepted (PARTNER_ACCEPTED).')
          : t('बुकिंग अस्वीकार कर दी गई है (PARTNER_REJECTED)।', 'Booking rejected (PARTNER_REJECTED).')
      );
      await loadWorkspace();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      }
    } finally {
      setBusyBookingId(null);
    }
  };

  const handlePartnerStart = async (bookingId: string) => {
    setBusyBookingId(bookingId);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await partnerApi.startService(bookingId);
      setSuccessMsg(
        t('सेवा प्रारंभ कर दी गई है (IN_PROGRESS)।', 'Service marked as started (IN_PROGRESS).')
      );
      await loadWorkspace();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      }
    } finally {
      setBusyBookingId(null);
    }
  };

  const handlePartnerComplete = async (bookingId: string) => {
    setBusyBookingId(bookingId);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await partnerApi.completeService(bookingId);
      setSuccessMsg(
        t(
          'सेवा पूर्ण चिह्नित हो गई है! रोगी के खाते में 6-अंकीय पूर्णता OTP जारी कर दिया गया है।',
          'Service marked completed (SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION). A 6-digit completion OTP is now visible to the patient.'
        )
      );
      await loadWorkspace();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      }
    } finally {
      setBusyBookingId(null);
    }
  };

  const handlePartnerConfirmOtp = async (booking: MarketplaceBookingRecord) => {
    const rawOtp = (partnerOtpInputs[booking.id] || '').trim();
    if (!/^[0-9]{6}$/.test(rawOtp)) {
      setErrorMsg(
        t(
          'कृपया रोगी द्वारा दिया गया 6-अंकीय पूर्णता OTP दर्ज करें।',
          'Please enter the 6-digit completion OTP provided by the patient.'
        )
      );
      return;
    }

    setBusyBookingId(booking.id);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await partnerApi.confirmCompletionWithOtp(booking.id, rawOtp);
      setSuccessMsg(
        t(
          '6-अंकीय OTP सत्यापित! बुकिंग COMPLETED स्थिति में पहुँच गई है।',
          '6-digit OTP verified! Booking is now COMPLETED.'
        )
      );
      await loadWorkspace();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      }
    } finally {
      setBusyBookingId(null);
    }
  };

  if (workspace?.profile && (workspace.profile.partnerCategory === 'LABORATORY' || user?.role === 'LAB') && workspace.profile.verificationStatus === 'VERIFIED_APPROVED') {
    return (
      <Suspense fallback={<div className="card">Laboratory portal loading…</div>}>
        <LabPartnerDashboard profile={workspace.profile} workspace={workspace} onRefresh={loadWorkspace} />
      </Suspense>
    );
  }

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
              {t('आयुव्द्वार पार्टनर ऑनबोर्डिंग एवं वर्कस्पेस', 'AYUVDWAR Healthcare Partner Onboarding & Workspace')}
            </h1>
            <span style={{ fontSize: '0.88rem', color: 'var(--nitya-text-secondary)' }}>
              {t(
                'डॉक्टर, लैब, फार्मेसी, नर्सिंग, अस्पताल और डिलीवरी पार्टनर के लिए KYC, पेआउट व बुकिंग प्रबंधन',
                'KYC, payouts, service catalogs, slots and booking operations for doctors, labs, pharmacies, nursing, hospitals and delivery partners'
              )}
            </span>
          </div>
        </div>
        {isEligiblePartner && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void loadWorkspace()}
            disabled={isLoading}
          >
            {t('ताज़ा करें (Refresh)', 'Refresh Workspace')}
          </button>
        )}
      </div>

      {!user ? (
        <div className="card" style={{ textAlign: 'center', padding: '2.5rem 1.5rem' }}>
          <h2 style={{ fontSize: '1.3rem' }}>
            {t(
              'पार्टनर खाते केवल AYUVDWAR Super Admin द्वारा बनाए जाते हैं',
              'Partner accounts are created only by the AYUVDWAR Super Admin'
            )}
          </h2>
          <p style={{ color: 'var(--nitya-text-secondary)', maxWidth: 620, margin: '0 auto 1.25rem' }}>
            {t(
              'यदि आप पहले से अधिकृत पार्टनर हैं, तो AYUVDWAR टीम द्वारा दिए गए लॉगिन विवरण से प्रवेश करें। नए पार्टनर खाते मालिक द्वारा पहचान और योग्यता सत्यापन के बाद ही बनाए जाते हैं।',
              'If you are already an authorized partner, sign in with the credentials provided by the AYUVDWAR team. New provider accounts are created by the owner only after identity and credential verification.'
            )}
          </p>
          <div style={{ display: 'flex', justifyContent: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => onNavigate({ page: 'AUTH', initialMode: 'LOGIN' })}
            >
              {t('मौजूदा पार्टनर लॉगिन', 'Existing Partner Sign In')}
            </button>
          </div>
        </div>
      ) : !isEligiblePartner ? (
        <div className="card" style={{ textAlign: 'center', padding: '2rem' }}>
          <h2>
            {t(
              `वर्तमान खाता भूमिका: ${user.role}`,
              `Current Account Role: ${user.role}`
            )}
          </h2>
          <p style={{ color: 'var(--nitya-text-secondary)' }}>
            {t(
              'पार्टनर पोर्टल केवल अधिकृत DOCTOR, LAB, PHLEBOTOMIST, PHARMACY, STAFF_NURSE, CRITICAL_CARE_NURSE, ICU_NURSE, GDA, PHYSIOTHERAPIST, DELIVERY और HOSPITAL खातों के लिए है।',
              'The partner portal is restricted to authorized DOCTOR, LAB, PHLEBOTOMIST, PHARMACY, STAFF_NURSE, CRITICAL_CARE_NURSE, ICU_NURSE, GDA, PHYSIOTHERAPIST, DELIVERY and HOSPITAL accounts.'
            )}
          </p>
        </div>
      ) : (
        <>
          {errorMsg && (
            <div className="alert alert-error" role="alert">
              {errorMsg}
            </div>
          )}
          {successMsg && (
            <div className="alert alert-success" role="status">
              {successMsg}
            </div>
          )}

          {user && ['STAFF_NURSE', 'CRITICAL_CARE_NURSE', 'ICU_NURSE'].includes(user.role) && <NursingCredentialCard />}

          {isLoading ? (
            <div className="card">
              <p style={{ margin: 0 }}>{t('पार्टनर वर्कस्पेस लोड हो रहा है...', 'Loading partner workspace...')}</p>
            </div>
          ) : !workspace?.profile ? (
            <div className="card">
              <h2 style={{ fontSize: '1.3rem', marginBottom: '0.75rem' }}>
                {t('चरण 1: पार्टनर KYC और लाइसेंस प्रोफ़ाइल पंजीकृत करें', 'Step 1: Register Partner KYC & License Profile')}
              </h2>
              <form onSubmit={handleRegisterProfile}>
                <div className="grid-2">
                  <div className="form-group">
                    <label htmlFor="p-display" className="form-label">
                      {t('प्रदर्शित नाम / क्लिनिक नाम (Display Name) *', 'Display Name / Clinic Name *')}
                    </label>
                    <input
                      id="p-display"
                      type="text"
                      className="form-input"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder={t('उदा. डॉ. राजेश शर्मा क्लिनिक', 'e.g. Dr. Rajesh Sharma Clinic')}
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label htmlFor="p-legal" className="form-label">
                      {t('कानूनी व्यवसाय नाम (Legal Business Name)', 'Legal Business Name')}
                    </label>
                    <input
                      id="p-legal"
                      type="text"
                      className="form-input"
                      value={legalBusinessName}
                      onChange={(e) => setLegalBusinessName(e.target.value)}
                    />
                  </div>
                </div>

                <div className="grid-3">
                  <div className="form-group">
                    <label htmlFor="p-reg" className="form-label">
                      {t('पंजीकरण / लाइसेंस संख्या (Registration Number) *', 'License / Registration No. *')}
                    </label>
                    <input
                      id="p-reg"
                      type="text"
                      className="form-input"
                      value={registrationNumber}
                      onChange={(e) => setRegistrationNumber(e.target.value)}
                      placeholder="RMC-2026-10482"
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label htmlFor="p-auth" className="form-label">
                      {t('लाइसेंस प्राधिकरण (Licensing Authority) *', 'Licensing Authority *')}
                    </label>
                    <input
                      id="p-auth"
                      type="text"
                      className="form-input"
                      value={licenseAuthority}
                      onChange={(e) => setLicenseAuthority(e.target.value)}
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label htmlFor="p-exp" className="form-label">
                      {t('लाइसेंस समाप्ति तिथि (License Expiry Date) *', 'License Expiry Date *')}
                    </label>
                    <input
                      id="p-exp"
                      type="date"
                      className="form-input"
                      value={licenseExpiryDate}
                      onChange={(e) => setLicenseExpiryDate(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div className="grid-2">
                  <div className="form-group">
                    <label htmlFor="p-qual" className="form-label">
                      {t('योग्यता विवरण (Qualifications Summary) *', 'Qualifications Summary *')}
                    </label>
                    <input
                      id="p-qual"
                      type="text"
                      className="form-input"
                      value={qualificationSummary}
                      onChange={(e) => setQualificationSummary(e.target.value)}
                      placeholder="MBBS, MD (General Medicine)"
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label htmlFor="p-years" className="form-label">
                      {t('अनुभव (वर्षों में / Years of Experience) *', 'Years of Experience *')}
                    </label>
                    <input
                      id="p-years"
                      type="number"
                      min={0}
                      max={80}
                      className="form-input"
                      value={yearsOfExperience}
                      onChange={(e) => setYearsOfExperience(Number(e.target.value))}
                      required
                    />
                  </div>
                </div>

                <div className="grid-3">
                  <div className="form-group">
                    <label htmlFor="p-city" className="form-label">
                      {t('सेवा शहर / कस्बा (Service City) *', 'Service City *')}
                    </label>
                    <input
                      id="p-city"
                      type="text"
                      className="form-input"
                      value={serviceCity}
                      onChange={(e) => setServiceCity(e.target.value)}
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label htmlFor="p-pin" className="form-label">
                      {t('पिनकोड (Service Pincode) *', 'Service Pincode *')}
                    </label>
                    <input
                      id="p-pin"
                      type="text"
                      maxLength={6}
                      className="form-input"
                      value={servicePincode}
                      onChange={(e) => setServicePincode(e.target.value.replace(/[^0-9]/g, ''))}
                      required
                    />
                  </div>

                  <div className="form-group">
                    <label htmlFor="p-rad" className="form-label">
                      {t('सेवा दायरा (Radius km) *', 'Service Radius (km) *')}
                    </label>
                    <input
                      id="p-rad"
                      type="number"
                      min={1}
                      max={100}
                      className="form-input"
                      value={serviceRadiusKm}
                      onChange={(e) => setServiceRadiusKm(Number(e.target.value))}
                      required
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label htmlFor="p-addr" className="form-label">
                    {t('क्लिनिक / लैब का पता (Clinic / Facility Address)', 'Clinic / Facility Address')}
                  </label>
                  <input
                    id="p-addr"
                    type="text"
                    className="form-input"
                    value={clinicAddress}
                    onChange={(e) => setClinicAddress(e.target.value)}
                    placeholder={t('मुख्य बाजार, टोडाभीम, राजस्थान - 321611', 'Main Market, Todabhim, Rajasthan - 321611')}
                  />
                  <GpsLocationDetectorButton
                    buttonLabelHi="क्लिनिक / लैब की वर्तमान GPS लोकेशन चुनें"
                    buttonLabelEn="Detect Clinic / Lab GPS Location"
                    onLocationResolved={(loc) => {
                      setClinicAddress(loc.formattedAddress);
                      if (loc.city) setServiceCity(loc.city);
                      if (loc.pincode) setServicePincode(loc.pincode);
                    }}
                  />
                  <GoogleMapEmbedCard
                    query={
                      clinicAddress.trim()
                        ? `${clinicAddress.trim()}, ${serviceCity.trim()} ${servicePincode.trim()}`
                        : `${displayName.trim() || 'Clinic'}, ${serviceCity.trim() || 'Todabhim'}, Rajasthan ${servicePincode.trim() || '321611'}`
                    }
                    titleHi="क्लिनिक / लैब लोकेशन प्रिव्यू (Google Maps)"
                    titleEn="Clinic / Facility Location Preview (Google Maps)"
                    height={210}
                    collapsible={true}
                    defaultExpanded={true}
                  />
                </div>

                <button type="submit" className="btn btn-primary">
                  {t('KYC सत्यापन के लिए प्रोफ़ाइल जमा करें', 'Submit Partner Profile for KYC Verification')}
                </button>
              </form>
            </div>
          ) : (
            <div style={{ display: 'grid', gap: '1.5rem' }}>
              {/* Partner Verification Status Banner */}
              <div className="card" style={{ backgroundColor: 'var(--nitya-soft-sage)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
                  <div>
                    <h2 style={{ fontSize: '1.3rem', margin: '0 0 0.25rem' }}>
                      {workspace.profile.displayName} ({workspace.profile.partnerCategory})
                    </h2>
                    <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--nitya-text-secondary)' }}>
                      {workspace.profile.qualificationSummary} • {workspace.profile.serviceCity} ({workspace.profile.servicePincode})
                      {(workspace.profile.licenseNumberMasked || workspace.profile.registrationNumberMasked)
                        ? ` • ${workspace.profile.licenseAuthority} (${workspace.profile.licenseNumberMasked || workspace.profile.registrationNumberMasked})`
                        : ''}
                    </p>
                  </div>
                  <span
                    className={`badge ${
                      workspace.profile.verificationStatus === 'VERIFIED_APPROVED'
                        ? 'badge-verified'
                        : 'badge-warning'
                    }`}
                  >
                    KYC Status: {workspace.profile.verificationStatus}
                  </span>
                  {workspace.profile.partnerCategory === 'DOCTOR' &&
                    workspace.profile.verificationStatus === 'VERIFIED_APPROVED' && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
                        <span className={`badge ${workspace.profile.isAcceptingBookings ? 'badge-verified' : 'badge-warning'}`}>
                          {workspace.profile.isAcceptingBookings
                            ? t('ऑनलाइन • नई बुकिंग चालू', 'ONLINE • Accepting bookings')
                            : t('ऑफलाइन • नई बुकिंग बंद', 'OFFLINE • Bookings paused')}
                        </span>
                        <button
                          type="button"
                          className={`btn ${workspace.profile.isAcceptingBookings ? 'btn-outline' : 'btn-primary'}`}
                          onClick={() => void handleToggleDoctorAvailability()}
                          disabled={isSavingAvailability}
                          aria-pressed={workspace.profile.isAcceptingBookings}
                        >
                          {isSavingAvailability
                            ? t('बदल रहा है…', 'Updating…')
                            : workspace.profile.isAcceptingBookings
                              ? t('ऑफलाइन जाएँ', 'Go Offline')
                              : t('ऑनलाइन जाएँ', 'Go Online')}
                        </button>
                        <span style={{ width: '100%', fontSize: '0.82rem', color: 'var(--nitya-text-secondary)' }}>
                          {t('ऑनलाइन का अर्थ है नई कंसल्टेशन बुकिंग स्वीकार करना; पहले से तय अपॉइंटमेंट रद्द नहीं होंगी।', 'Online means accepting new consultation bookings; existing confirmed appointments are not cancelled.')}
                        </span>
                      </div>
                    )}
                </div>
              </div>

              {(user.role === 'LAB' ||
                workspace.profile.partnerCategory === 'LABORATORY' ||
                workspace.profile.partnerCategory === 'HOSPITAL_PARTNER') && (
                <Suspense
                  fallback={
                    <div className="card" style={{ padding: '1rem' }}>
                      {t('केंद्रीय लैब मास्टर टेस्ट लाइब्रेरी लोड हो रही है…', 'Loading Central Lab Master Test Library…')}
                    </div>
                  }
                >
                  <LabMasterTestLibrarySection
                    isVerifiedApproved={
                      workspace.profile.verificationStatus === 'VERIFIED_APPROVED'
                    }
                    onCatalogChanged={() => void loadWorkspace()}
                  />
                </Suspense>
              )}

              {workspace.profile.verificationStatus !== 'VERIFIED_APPROVED' ? (
                <div className="card" role="status" aria-live="polite">
                  <h3 style={{ fontSize: '1.12rem', marginTop: 0 }}>
                    {workspace.profile.verificationStatus === 'PENDING_ADMIN_REVIEW'
                      ? t('आपकी प्रोफ़ाइल Owner की जाँच में है', 'Your profile is awaiting AYUVDWAR Owner review')
                      : workspace.profile.verificationStatus === 'CHANGES_REQUESTED'
                        ? t('प्रोफ़ाइल में सुधार आवश्यक है', 'Changes are requested on your profile')
                        : workspace.profile.verificationStatus === 'REJECTED'
                          ? t('प्रोफ़ाइल स्वीकृत नहीं हुई', 'Your profile was not approved')
                          : workspace.profile.verificationStatus === 'SUSPENDED'
                            ? t('पार्टनर खाता अस्थायी रूप से निलंबित है', 'Partner account is currently suspended')
                            : t('प्रोफ़ाइल सत्यापन लंबित है', 'Partner verification is pending')}
                  </h3>
                  <p style={{ color: 'var(--nitya-text-secondary)', marginBottom: '0.5rem' }}>
                    {t(
                      'आपकी KYC जानकारी सुरक्षित रूप से जमा है। AYUVDWAR Owner की मंज़ूरी मिलने तक सेवा, स्लॉट, बुकिंग और पेआउट सुविधाएँ बंद रहेंगी।',
                      'Your KYC profile has been received. Service listings, availability, bookings, and payout actions remain disabled until the AYUVDWAR Owner approves your profile.'
                    )}
                  </p>
                  {workspace.profile.rejectionReason && (
                    <p style={{ marginBottom: 0 }}>
                      <strong>{t('Owner की टिप्पणी:', 'Owner note:')}</strong> {workspace.profile.rejectionReason}
                    </p>
                  )}
                  <button
                    type="button"
                    className="btn btn-outline"
                    style={{ marginTop: '1rem' }}
                    onClick={() => void loadWorkspace()}
                    disabled={isLoading}
                  >
                    {t('स्थिति फिर से जाँचें', 'Refresh approval status')}
                  </button>
                </div>
              ) : (
                <>
              <div className="grid-3">
                {/* 1. Create Service Catalog Item */}
                <div className="card">
                  <h3 style={{ fontSize: '1.12rem', marginBottom: '0.85rem' }}>
                    {t('1. नई सेवा और शुल्क जोड़ें', '1. Add Service to Catalog')}
                  </h3>
                  <form onSubmit={handleCreateService}>
                    <div className="form-group">
                      <label htmlFor="svc-code" className="form-label">
                        {t('सेवा कोड (Service Code) *', 'Service Code *')}
                      </label>
                      <input
                        id="svc-code"
                        type="text"
                        className="form-input"
                        value={serviceCode}
                        onChange={(e) => setServiceCode(e.target.value)}
                        required
                      />
                    </div>

                    <div className="form-group">
                      <label htmlFor="svc-mode" className="form-label">
                        {t('सेवा माध्यम (Delivery Mode) *', 'Delivery Mode *')}
                      </label>
                      <select
                        id="svc-mode"
                        className="form-select"
                        value={deliveryMode}
                        onChange={(e) => setDeliveryMode(e.target.value as ServiceDeliveryMode)}
                      >
                        <option value="CLINIC_OR_FACILITY">CLINIC_OR_FACILITY ({t('क्लिनिक / केंद्र', 'Clinic / Facility')})</option>
                        <option value="HOME_VISIT">HOME_VISIT ({t('घर पर विज़िट', 'Home Visit')})</option>
                        <option value="SAMPLE_PICKUP">SAMPLE_PICKUP ({t('घर से सैंपल संग्रह', 'Home Sample Pickup')})</option>
                        {(workspace.profile.partnerCategory === 'DOCTOR' ||
                          workspace.profile.partnerCategory === 'PHYSIOTHERAPIST' ||
                          workspace.profile.partnerCategory === 'HOSPITAL_PARTNER') && (
                          <option value="TELECONSULTATION">TELECONSULTATION ({t('वीडियो कॉल परामर्श', 'Video Consultation')})</option>
                        )}
                        {(workspace.profile.partnerCategory === 'PHARMACY' ||
                          workspace.profile.partnerCategory === 'DELIVERY_PARTNER' ||
                          workspace.profile.partnerCategory === 'HOSPITAL_PARTNER') && (
                          <option value="MEDICINE_DELIVERY">MEDICINE_DELIVERY ({t('दवा होम डिलीवरी', 'Medicine Delivery')})</option>
                        )}
                      </select>
                    </div>

                    <div className="form-group">
                      <label htmlFor="svc-title-en" className="form-label">
                        {t('सेवा का नाम (English Title) *', 'Service Title (English) *')}
                      </label>
                      <input
                        id="svc-title-en"
                        type="text"
                        className="form-input"
                        value={serviceTitle}
                        onChange={(e) => setServiceTitle(e.target.value)}
                        placeholder="General Physician Consultation"
                        required
                      />
                    </div>

                    <div className="form-group">
                      <label htmlFor="svc-title-hi" className="form-label">
                        {t('सेवा का नाम (हिन्दी नाम)', 'Service Title (Hindi)')}
                      </label>
                      <input
                        id="svc-title-hi"
                        type="text"
                        className="form-input"
                        value={serviceTitleHi}
                        onChange={(e) => setServiceTitleHi(e.target.value)}
                        placeholder="सामान्य चिकित्सक परामर्श"
                      />
                    </div>

                    <div className="form-group">
                      <label htmlFor="svc-desc" className="form-label">
                        {t('विवरण (Description) *', 'Service Description *')}
                      </label>
                      <input
                        id="svc-desc"
                        type="text"
                        className="form-input"
                        value={serviceDesc}
                        onChange={(e) => setServiceDesc(e.target.value)}
                        placeholder="Complete physical checkup and prescription"
                        required
                      />
                    </div>

                    <div className="form-group">
                      <label htmlFor="svc-preparation" className="form-label">
                        {t('जाँच से पहले तैयारी / निर्देश', 'Preparation Instructions')}
                      </label>
                      <textarea
                        id="svc-preparation"
                        className="form-input"
                        rows={3}
                        value={preparationInstructions}
                        onChange={(e) => setPreparationInstructions(e.target.value)}
                        placeholder={t('जैसे: 8–10 घंटे उपवास, यदि लागू हो', 'e.g. 8–10 hours fasting, if applicable')}
                      />
                    </div>

                    <div className="grid-2">
                      <div className="form-group">
                        <label htmlFor="svc-base" className="form-label">
                          {t('मूल शुल्क (₹ INR) *', 'Base Fee (₹ INR) *')}
                        </label>
                        <input
                          id="svc-base"
                          type="number"
                          min={1}
                          className="form-input"
                          value={basePriceRupees}
                          onChange={(e) => setBasePriceRupees(e.target.value)}
                          required
                        />
                      </div>

                      <div className="form-group">
                        <label htmlFor="svc-home" className="form-label">
                          {t('गृह विज़िट (₹ INR)', 'Home Visit Fee (₹)')}
                        </label>
                        <input
                          id="svc-home"
                          type="number"
                          min={0}
                          className="form-input"
                          value={homeVisitFeeRupees}
                          onChange={(e) => setHomeVisitFeeRupees(e.target.value)}
                        />
                      </div>
                    </div>

                    <div className="form-group">
                      <label htmlFor="svc-dur" className="form-label">
                        {t('अवधि (मिनट / Duration mins) *', 'Duration (mins) *')}
                      </label>
                      <input
                        id="svc-dur"
                        type="number"
                        min={10}
                        max={720}
                        className="form-input"
                        value={durationMinutes}
                        onChange={(e) => setDurationMinutes(Number(e.target.value))}
                        required
                      />
                    </div>

                    <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>
                      {t('सेवा जोड़ें (Submit Service)', 'Add Service to Catalog')}
                    </button>
                  </form>
                </div>

                {/* 2. Create Availability Slot */}
                <div className="card">
                  <div>
                    <h3 style={{ fontSize: '1.12rem', marginBottom: '0.85rem' }}>
                      {t('2. समय स्लॉट जोड़ें', '2. Publish Availability Slot')}
                    </h3>
                    <form onSubmit={handleCreateSlot}>
                      <div className="form-group">
                        <label htmlFor="slot-service" className="form-label">
                          {t('किस सेवा के लिए स्लॉट? *', 'Service for this slot *')}
                        </label>
                        <select
                          id="slot-service"
                          className="form-select"
                          value={slotServiceCatalogId}
                          onChange={(e) => setSlotServiceCatalogId(e.target.value)}
                          required
                        >
                          <option value="">{t('स्वीकृत सेवा चुनें', 'Select approved service')}</option>
                          {workspace.services.filter((svc) => svc.approvalStatus === 'APPROVED' && svc.isActive).map((svc) => (
                            <option key={svc.id} value={svc.id}>{svc.titleHindi || svc.title || svc.serviceNameEn || svc.serviceCode}</option>
                          ))}
                        </select>
                        {workspace.services.filter((svc) => svc.approvalStatus === 'APPROVED' && svc.isActive).length === 0 && (
                          <small className="form-help">{t('अभी कोई स्वीकृत सेवा नहीं है। पहले सेवा जोड़ें और Admin approval मिलने के बाद स्लॉट बनाएँ।', 'No approved services yet. Add a service first, then publish slots after Admin approval.')}</small>
                        )}
                      </div>
                      <div className="form-group">
                        <label htmlFor="slot-start" className="form-label">
                          {t('प्रारंभ समय (Slot Start Time) *', 'Slot Start Date & Time *')}
                        </label>
                        <input
                          id="slot-start"
                          type="datetime-local"
                          className="form-input"
                          value={slotStartIso}
                          onChange={(e) => setSlotStartIso(e.target.value)}
                          required
                        />
                      </div>

                      <div className="form-group">
                        <label htmlFor="slot-end" className="form-label">
                          {t('समाप्ति समय (Slot End Time) *', 'Slot End Date & Time *')}
                        </label>
                        <input
                          id="slot-end"
                          type="datetime-local"
                          className="form-input"
                          value={slotEndIso}
                          onChange={(e) => setSlotEndIso(e.target.value)}
                          required
                        />
                      </div>

                      <div className="form-group">
                        <label htmlFor="slot-cap" className="form-label">
                          {t('क्षमता (Max Concurrent Capacity) *', 'Max Concurrent Capacity *')}
                        </label>
                        <input
                          id="slot-cap"
                          type="number"
                          min={1}
                          max={50}
                          className="form-input"
                          value={maxCapacity}
                          onChange={(e) => setMaxCapacity(Number(e.target.value))}
                          required
                        />
                      </div>

                      <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={!workspace.services.some((svc) => svc.approvalStatus === 'APPROVED' && svc.isActive)}>
                        {t('समय स्लॉट प्रकाशित करें', 'Publish Time Slot')}
                      </button>
                    </form>
                  </div>

                  {workspace.payoutAccounts.some((acc) => acc.payoutMethod !== 'UPI_VPA') && (
                    <div className="alert alert-warning" role="status" style={{ marginTop: '0.8rem' }}>
                      {t(
                        'पुराने बैंक खाते से नया पेआउट अनुरोध समर्थित नहीं है। ऊपर UPI ID जोड़ें। सत्यापन के बाद मालिक उससे जुड़े बैंक खाते में मैन्युअल भुगतान करेंगे। UPI PIN या OTP कभी न दें।',
                        'New payout requests cannot use legacy bank-account details. Add a UPI ID above. After verification, the owner will manually transfer earnings to the linked bank account. Never share a UPI PIN or OTP.'
                      )}
                    </div>
                  )}
                  <div style={{ marginTop: '1.5rem' }}>
                    <h4 style={{ fontSize: '0.98rem', marginBottom: '0.5rem' }}>
                      {t(
                        `पंजीकृत सेवाएं (${workspace.services.length})`,
                        `Registered Services (${workspace.services.length})`
                      )}
                    </h4>
                    {workspace.services.map((svc) => (
                      <div key={svc.id} style={{ padding: '0.65rem 0.8rem', backgroundColor: 'var(--nitya-soft-sage)', borderRadius: 'var(--radius-sm)', marginBottom: '0.5rem', fontSize: '0.86rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
                          <span><strong>{svc.title || svc.serviceNameEn || svc.serviceCode}</strong> — {formatPaiseToInr(svc.basePricePaise)} ({svc.approvalStatus}) • {svc.isActive ? t('सक्रिय', 'Active') : t('निष्क्रिय', 'Inactive')}</span>
                          <button type="button" className="btn btn-outline" disabled={busyCatalogId === svc.id || svc.approvalStatus !== 'APPROVED'} onClick={() => void handleToggleServiceActive(svc.id, svc.isActive)}>{busyCatalogId === svc.id ? t('अपडेट…', 'Updating…') : svc.isActive ? t('सेवा बंद करें', 'Deactivate') : t('सेवा चालू करें', 'Reactivate')}</button>
                        </div>
                        {svc.preparationInstructions && <small>{t('तैयारी:', 'Preparation:')} {svc.preparationInstructions}</small>}
                      </div>
                    ))}
                    <h4 style={{ fontSize: '0.98rem', margin: '1rem 0 0.5rem' }}>{t(`उपलब्धता स्लॉट (${workspace.availabilitySlots.length})`, `Availability Slots (${workspace.availabilitySlots.length})`)}</h4>
                    {workspace.availabilitySlots.map((slot) => (
                      <div key={slot.id} style={{ padding: '0.6rem 0.8rem', border: '1px solid var(--nitya-border)', borderRadius: 'var(--radius-sm)', marginBottom: '0.45rem', fontSize: '0.84rem' }}>
                        <div>{new Date(slot.slotStartTime).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })} – {new Date(slot.slotEndTime).toLocaleTimeString('en-IN', { timeStyle: 'short' })}</div>
                        <small>{t('क्षमता:', 'Capacity:')} {slot.bookedCount}/{slot.maxConcurrentCapacity} • {slot.isBlocked ? t('ब्लॉक', 'Blocked') : t('खुला', 'Open')}</small>
                        <div style={{ marginTop: '0.35rem' }}><button type="button" className="btn btn-outline" disabled={busySlotId === slot.id || slot.bookedCount > 0} onClick={() => void handleToggleSlotBlocked(slot.id, slot.isBlocked)}>{busySlotId === slot.id ? t('अपडेट…', 'Updating…') : slot.isBlocked ? t('फिर खोलें', 'Reopen') : t('ब्लॉक करें', 'Block slot')}</button></div>
                        {slot.bookedCount > 0 && <small>{t('बुकिंग होने पर स्लॉट ब्लॉक/बदलना बंद है।', 'Booked slots cannot be blocked or changed here.')}</small>}
                      </div>
                    ))}
                  </div>
                </div>

                {/* 3. Partner Payout Account Form (F-07) */}
                <div className="card">
                  <div>
                    <h3 style={{ fontSize: '1.12rem', marginBottom: '0.85rem' }}>
                      {t('3. UPI पेआउट विवरण', '3. UPI Payout Details')}
                    </h3>
                    <form onSubmit={handleCreatePayoutAccount}>
                      <div className="form-group">
                        <label htmlFor="pay-beneficiary" className="form-label">
                          {t('लाभार्थी का नाम (Beneficiary Name) *', 'Beneficiary Name *')}
                        </label>
                        <input
                          id="pay-beneficiary"
                          type="text"
                          className="form-input"
                          value={beneficiaryName}
                          onChange={(e) => setBeneficiaryName(e.target.value)}
                          placeholder={workspace.profile.displayName}
                          required
                        />
                      </div>

                      <div className="form-group">
                        <label htmlFor="pay-upi" className="form-label">
                          {t('UPI ID (VPA) *', 'UPI ID (VPA) *')}
                        </label>
                        <input
                          id="pay-upi"
                          type="text"
                          autoComplete="off"
                          className="form-input"
                          value={upiId}
                          onChange={(e) => setUpiId(e.target.value)}
                          placeholder="clinic@bank"
                          required
                        />
                        <p className="form-help">
                          {t(
                            'सुरक्षा नीति (UPI VPA Only): आपकी कमाई का भुगतान केवल इस UPI ID से जुड़े खाते में मैन्युअल रूप से किया जाएगा। यहाँ कभी भी Bank Account Number, IFSC, UPI PIN या OTP न दर्ज करें।',
                            'Security Policy (UPI VPA Only): Your earnings are transferred manually to the verified UPI VPA. Never enter a Bank Account Number, IFSC, UPI PIN, or OTP.'
                          )}
                        </p>
                      </div>

                      <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>
                        {t('पेआउट खाता सहेजें', 'Save Payout Account')}
                      </button>
                    </form>
                  </div>

                  <div style={{ marginTop: '1.5rem' }}>
                    <h4 style={{ fontSize: '0.98rem', marginBottom: '0.5rem' }}>
                      {t(
                        `पंजीकृत पेआउट खाते (${workspace.payoutAccounts.length})`,
                        `Registered Payout Accounts (${workspace.payoutAccounts.length})`
                      )}
                    </h4>
                    {workspace.payoutAccounts.map((acc) => (
                      <div
                        key={acc.id}
                        style={{
                          padding: '0.6rem 0.8rem',
                          backgroundColor: 'var(--nitya-soft-sage)',
                          borderRadius: 'var(--radius-sm)',
                          marginBottom: '0.5rem',
                          fontSize: '0.86rem',
                        }}
                      >
                        <strong>{acc.beneficiaryName}</strong> ({acc.payoutMethod}) —{' '}
                        {acc.maskedDestination} • <span>{acc.verificationStatus}</span>
                      </div>
                    ))}
                    {workspace.payoutAccounts.filter((acc) => acc.payoutMethod === 'UPI_VPA' && acc.verificationStatus === 'VERIFIED' && acc.isActive).map((acc) => (
                      <button key={`request-${acc.id}`} type="button" className="btn btn-primary" style={{ width: '100%', marginTop: '0.5rem' }} disabled={isRequestingPayout || workspace.settlements.length === 0} onClick={() => void handleCreatePayoutRequest(acc.id)}>
                        {isRequestingPayout ? t('अनुरोध भेज रहे हैं…', 'Submitting…') : t('उपलब्ध कमाई का पेआउट माँगें', 'Request payout for available earnings')}
                      </button>
                    ))}
                    {workspace.payoutRequests.length > 0 && (
                      <div style={{ marginTop: '1rem' }}>
                        <h4>{t('पेआउट अनुरोध इतिहास', 'Payout Request History')}</h4>
                        {workspace.payoutRequests.map((request, index) => {
                          const amountPaise =
                            request.totalNetPayablePaise ??
                            request.grossEligiblePayablePaise ??
                            request.amountPaise;
                          return (
                            <div
                              key={String(request.id ?? index)}
                              style={{
                                padding: '0.5rem',
                                borderBottom: '1px solid var(--nitya-border)',
                                fontSize: '0.84rem',
                              }}
                            >
                              {String(request.status ?? request.payoutStatus ?? 'REQUESTED')}{' '}
                              {amountPaise != null
                                ? `• ${formatPaiseToInr(Number(amountPaise))}`
                                : ''}{' '}
                              {request.bankReferenceUtr
                                ? `• UTR: ${String(request.bankReferenceUtr)}`
                                : ''}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* 4. Partner Assigned Bookings Lifecycle Workspace (F-07) */}
              <section className="card">
                <h3 style={{ fontSize: '1.2rem', marginBottom: '0.85rem' }}>
                  {t(
                    `4. पार्टनर बुकिंग कार्यप्रवाह और सेवा निष्पादन (${workspace.bookings.length})`,
                    `4. Assigned Patient Bookings & Service Lifecycle (${workspace.bookings.length})`
                  )}
                </h3>

                {workspace.bookings.length === 0 ? (
                  <p style={{ color: 'var(--nitya-text-secondary)', margin: 0 }}>
                    {t(
                      'अभी आपके पास कोई रोगी बुकिंग नहीं है।',
                      'No patient bookings assigned to your partner profile yet.'
                    )}
                  </p>
                ) : (
                  <div className="grid-2">
                    {workspace.bookings.map((b) => {
                      const canRespond = b.bookingStatus === 'CONFIRMED';
                      const canStart =
                        b.bookingStatus === 'PARTNER_ACCEPTED' || b.bookingStatus === 'CONFIRMED';
                      const canComplete = b.bookingStatus === 'IN_PROGRESS';
                      const canVerifyOtp =
                        b.bookingStatus === 'SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION';

                      return (
                        <article
                          key={b.id}
                          style={{
                            border: '1px solid var(--nitya-border)',
                            borderRadius: 'var(--radius-sm)',
                            padding: '1rem',
                            backgroundColor: 'var(--nitya-ivory)',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.4rem', marginBottom: '0.6rem' }}>
                            <span className="badge badge-gold">{b.bookingStatus}</span>
                            <span className="badge badge-verified">
                              {t('नेट देय:', 'Partner Share:')}{' '}
                              {formatPaiseToInr(b.partnerNetPayablePaise)}
                            </span>
                          </div>

                          <h4 style={{ fontSize: '1.05rem', marginBottom: '0.35rem' }}>
                            {b.serviceSummary?.serviceNameHi ||
                              b.serviceSummary?.titleHindi ||
                              b.serviceSummary?.serviceNameEn ||
                              b.serviceSummary?.title ||
                              b.deliveryMode}
                          </h4>

                          <p style={{ fontSize: '0.88rem', color: 'var(--nitya-text-secondary)', marginBottom: '0.75rem' }}>
                            <strong>{t('समय:', 'Scheduled:')}</strong>{' '}
                            {new Date(b.startDateTime).toLocaleString('en-IN', {
                              dateStyle: 'medium',
                              timeStyle: 'short',
                            })}
                            <br />
                            <strong>{t('कुल शुल्क:', 'Gross Total:')}</strong>{' '}
                            {formatPaiseToInr(b.grossTotalAmountPaise)}
                            {b.patientAddress ? (
                              <>
                                <br />
                                <strong>{t('सेवा पता:', 'Patient Address:')}</strong> {b.patientAddress}
                              </>
                            ) : null}
                            {b.clinicalNotes ? (
                              <>
                                <br />
                                <strong>{t('रोगी नोट्स:', 'Clinical Notes:')}</strong> {b.clinicalNotes}
                              </>
                            ) : null}
                          </p>

                          {b.patientAddress && (
                            <div style={{ marginBottom: '0.75rem' }}>
                              <GoogleMapEmbedCard
                                query={b.patientAddress}
                                titleHi="रोगी के पते पर नेविगेट करें (Google Maps)"
                                titleEn="Navigate to Patient Address (Google Maps)"
                                height={175}
                                collapsible={true}
                                defaultExpanded={false}
                              />
                            </div>
                          )}

                          {b.deliveryMode === 'TELECONSULTATION' &&
                            typeof b.teleconsultJoinUrl === 'string' &&
                            b.teleconsultJoinUrl.startsWith('https://') && (
                              <div
                                className="alert alert-success"
                                style={{
                                  padding: '0.75rem 0.9rem',
                                  marginBottom: '0.75rem',
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  flexWrap: 'wrap',
                                  gap: '0.5rem',
                                }}
                              >
                                <strong>📹 {t('वीडियो कॉल परामर्श रूम तैयार है', 'Video Consultation Room Ready')}</strong>
                                <a
                                  href={b.teleconsultJoinUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="btn btn-primary"
                                >
                                  📹 {t('वीडियो कॉल शुरू करें (Join Video Call)', 'Join Video Consultation')}
                                </a>
                              </div>
                            )}

                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                            {canRespond && (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-primary"
                                  disabled={busyBookingId === b.id}
                                  onClick={() => void handlePartnerRespond(b.id, 'ACCEPT')}
                                >
                                  {t('स्वीकार करें (Accept)', 'Accept')}
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-outline"
                                  disabled={busyBookingId === b.id}
                                  onClick={() => void handlePartnerRespond(b.id, 'REJECT')}
                                >
                                  {t('अस्वीकार करें (Reject)', 'Reject')}
                                </button>
                              </>
                            )}

                            {canStart && (
                              <button
                                type="button"
                                className="btn btn-primary"
                                disabled={busyBookingId === b.id}
                                onClick={() => void handlePartnerStart(b.id)}
                              >
                                {t('सेवा प्रारंभ करें (Start Service)', 'Start Service')}
                              </button>
                            )}

                            {canComplete && (
                              <button
                                type="button"
                                className="btn btn-gold"
                                disabled={busyBookingId === b.id}
                                onClick={() => void handlePartnerComplete(b.id)}
                              >
                                {t('सेवा पूर्ण चिह्नित करें (Mark Completed)', 'Mark Service Completed')}
                              </button>
                            )}
                          </div>

                          {canVerifyOtp && (
                            <div style={{ marginTop: '0.75rem', display: 'flex', gap: '0.5rem' }}>
                              <input
                                type="text"
                                maxLength={6}
                                className="form-input"
                                value={partnerOtpInputs[b.id] || ''}
                                onChange={(e) =>
                                  setPartnerOtpInputs((prev) => ({
                                    ...prev,
                                    [b.id]: e.target.value.replace(/[^0-9]/g, ''),
                                  }))
                                }
                                placeholder={t('रोगी का 6-अंकीय OTP', 'Patient 6-digit OTP')}
                              />
                              <button
                                type="button"
                                className="btn btn-primary"
                                disabled={busyBookingId === b.id}
                                onClick={() => void handlePartnerConfirmOtp(b)}
                              >
                                {t('OTP सत्यापित करें', 'Verify OTP')}
                              </button>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>

              {import.meta.env.VITE_ENABLE_MEDICAL_RECORDS !== 'false' ? (
                <Suspense
                  fallback={
                    <div className="card" style={{ textAlign: 'center', padding: '1.5rem' }}>
                      {t('लैब और क्लिनिकल रिपोर्ट पैनल लोड हो रहा है…', 'Loading clinical report workspace…')}
                    </div>
                  }
                >
                  <PartnerMedicalRecordsSection
                    partnerCategory={workspace.profile.partnerCategory}
                    isVerifiedApproved={
                      workspace.profile.verificationStatus === 'VERIFIED_APPROVED'
                    }
                  />
                </Suspense>
              ) : (
                <section className="card" role="status">
                  <h3 style={{ marginTop: 0 }}>
                    {t('मेडिकल रिपोर्ट अपलोड अभी सक्रिय नहीं है', 'Medical report upload is not enabled yet')}
                  </h3>
                  <p style={{ marginBottom: 0 }}>
                    {t(
                      'इस Staging वातावरण में निजी मेडिकल स्टोरेज और मरीज-प्रदाता शेयरिंग बैकएंड अभी जुड़ा नहीं है। कृपया मरीज की रिपोर्ट यहाँ अपलोड न करें।',
                      'Private medical storage and patient-provider sharing are not connected in this staging environment yet. Please do not upload patient reports here.'
                    )}
                  </p>
                </section>
              )}
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};
