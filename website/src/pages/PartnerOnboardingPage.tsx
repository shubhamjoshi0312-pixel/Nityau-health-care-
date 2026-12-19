import React, { useCallback, useEffect, useState } from 'react';
import { ApiClientError } from '../api/client';
import { partnerApi } from '../api/partner.api';
import { LabPartnerWorkspace } from '../components/LabPartnerWorkspace';
import { LabCollectorDashboard } from '../components/LabCollectorDashboard';
import { PartnerCredentialsPanel } from '../components/PartnerCredentialsPanel';
import type {
  MarketplaceBookingRecord,
  PartnerWorkspaceOverview,
  ServiceDeliveryMode,
} from '../api/types';
import type { AppPageRoute } from '../components/Navbar';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { formatPaiseToInr } from '../i18n/translations';

interface PartnerOnboardingPageProps {
  onNavigate: (route: AppPageRoute) => void;
  initialBookingId?: string;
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

function partnerFriendlyError(error: unknown, t: (hi: string, en: string) => string): string {
  if (error instanceof ApiClientError) {
    if (error.isNetworkError || error.statusCode === 0) return t('इंटरनेट कनेक्शन जाँचें और फिर प्रयास करें।', 'Check your internet connection and try again.');
    if (error.statusCode === 401) return t('आपका लॉगिन समाप्त हो गया है। कृपया दोबारा लॉगिन करें।', 'Your session expired. Please sign in again.');
    if (error.statusCode === 403) return t('इस काम की अनुमति उपलब्ध नहीं है।', 'You do not have permission to do this.');
    if (error.statusCode === 404) return t('मांगी गई जानकारी नहीं मिली। पेज ताज़ा करें।', 'The requested information was not found. Refresh the page.');
    if (error.statusCode === 409) return t('यह जानकारी पहले से बदल चुकी है। पेज ताज़ा करके फिर प्रयास करें।', 'This information has changed. Refresh and try again.');
    if (error.statusCode === 422) return t('दर्ज की गई जानकारी जाँचें और फिर जमा करें।', 'Please check the information and submit again.');
    if (error.statusCode === 429) return t('बहुत जल्दी कई प्रयास हुए हैं। थोड़ी देर बाद प्रयास करें।', 'Too many attempts. Please wait and try again.');
    if (error.statusCode >= 500) return t('सेवा अभी उपलब्ध नहीं है। थोड़ी देर बाद प्रयास करें।', 'The service is temporarily unavailable. Please try again shortly.');
  }
  return t('अभी यह काम पूरा नहीं हो सका। कृपया फिर प्रयास करें।', 'We could not complete that action. Please try again.');
}

function partnerVerificationLabel(status: string, t: (hi: string, en: string) => string): string {
  const labels: Record<string, [string, string]> = {
    PENDING_ADMIN_REVIEW: ['दस्तावेज़ों की जाँच जारी', 'Documents under review'],
    VERIFIED_APPROVED: ['सत्यापित और मंजूर', 'Verified and approved'],
    CHANGES_REQUESTED: ['सुधार आवश्यक', 'Changes requested'],
    REJECTED: ['मंजूर नहीं हुआ', 'Not approved'],
    SUSPENDED: ['अस्थायी रूप से रोका गया', 'Temporarily suspended'],
  };
  const label = labels[status];
  return label ? t(label[0], label[1]) : t('स्थिति उपलब्ध नहीं', 'Status unavailable');
}

export const PartnerOnboardingPage: React.FC<PartnerOnboardingPageProps> = ({
  onNavigate,
  initialBookingId,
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
  const [basePriceRupees, setBasePriceRupees] = useState('');
  const [homeVisitFeeRupees, setHomeVisitFeeRupees] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(30);

  // Availability Slot Form
  const defaultStart = new Date(Date.now() + 24 * 60 * 60 * 1000);
  defaultStart.setMinutes(0, 0, 0);
  const defaultEnd = new Date(defaultStart.getTime() + 60 * 60 * 1000);

  const [slotStartIso, setSlotStartIso] = useState(defaultStart.toISOString().slice(0, 16));
  const [slotEndIso, setSlotEndIso] = useState(defaultEnd.toISOString().slice(0, 16));
  const [maxCapacity, setMaxCapacity] = useState(1);
  const [slotServiceId, setSlotServiceId] = useState('');
  const [isUpdatingBookingAvailability, setIsUpdatingBookingAvailability] = useState(false);

  // Partner Booking Action State (F-07)
  const [busyBookingId, setBusyBookingId] = useState<string | null>(null);
  const [partnerOtpInputs, setPartnerOtpInputs] = useState<Record<string, string>>({});

  const isEligiblePartner = Boolean(user && PARTNER_ROLES.has(user.role));

  useEffect(() => {
    if (!initialBookingId || isLoading) return;
    const timer = window.setTimeout(() => document.getElementById(`partner-booking-${initialBookingId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 100);
    return () => window.clearTimeout(timer);
  }, [initialBookingId, isLoading, workspace]);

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
        setErrorMsg(partnerFriendlyError(err, t));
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
          'पार्टनर KYC प्रोफ़ाइल सफलतापूर्वक जमा हो गई है! जाँच पूरी होने के बाद यह मरीजों को दिखाई देगी।',
          'Your partner profile has been submitted for review. It will be visible to patients after approval.'
        )
      );
      await loadWorkspace();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(partnerFriendlyError(err, t));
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

    if (!/^[A-Za-z0-9._-]{2,256}@[A-Za-z0-9.-]{2,64}$/.test(upiId.trim())) {
      setErrorMsg(t('कृपया सही UPI ID दर्ज करें (जैसे name@upi)।', 'Please enter a valid UPI ID (e.g. name@upi).'));
      return;
    }

    try {
      await partnerApi.createPayoutAccount({ payoutMethod: 'UPI_VPA', beneficiaryName: beneficiaryName.trim(), upiId: upiId.trim() });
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
        setErrorMsg(partnerFriendlyError(err, t));
      }
    }
  };

  const handleCreateService = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const baseValue = Number(basePriceRupees);
    const homeValue = homeVisitFeeRupees.trim() === '' ? 0 : Number(homeVisitFeeRupees);
    const basePaise = Math.round(baseValue * 100);
    const homePaise = Math.round(homeValue * 100);
    if (!Number.isFinite(baseValue) || !Number.isInteger(basePaise) || basePaise < 100) {
      setErrorMsg(
        t(
          'मूल सेवा शुल्क कम से कम ₹1 (100 पैसे) होना चाहिए।',
          'Base service fee must be at least ₹1 (100 paise).'
        )
      );
      return;
    }
    if (!Number.isFinite(homeValue) || homePaise < 0) {
      setErrorMsg(t('कृपया सही अतिरिक्त गृह-विज़िट शुल्क दर्ज करें।', 'Please enter a valid additional home-visit fee.'));
      return;
    }

    try {
      const generatedServiceCode = user?.role === 'DOCTOR'
        ? `DOC_${deliveryMode}_${Date.now()}`
        : serviceCode.trim().toUpperCase();
      await partnerApi.createServiceCatalogItem({
        serviceCode: generatedServiceCode,
        title: serviceTitle.trim(),
        titleHindi: serviceTitleHi.trim() || undefined,
        description: serviceDesc.trim(),
        deliveryMode,
        basePricePaise: basePaise,
        homeVisitFeePaise: deliveryMode === 'HOME_VISIT' ? homePaise : 0,
        durationMinutes: Number(durationMinutes),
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
        setErrorMsg(partnerFriendlyError(err, t));
      }
    }
  };

  const handleCreateSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const start = new Date(slotStartIso);
      const end = new Date(slotEndIso);
      if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start || start <= new Date()) {
        setErrorMsg(t('कृपया भविष्य की सही शुरुआत और समाप्ति तारीख/समय चुनें।', 'Choose a valid future start and end time.'));
        return;
      }
      if (!slotServiceId) {
        setErrorMsg(t('पहले स्वीकृत सेवा चुनें, फिर उसका समय स्लॉट जोड़ें।', 'Select an approved service before publishing its time slot.'));
        return;
      }
      await partnerApi.createAvailabilitySlot({
        serviceCatalogId: slotServiceId,
        slotStartTime: start.toISOString(),
        slotEndTime: end.toISOString(),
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
        setErrorMsg(partnerFriendlyError(err, t));
      }
    }
  };

  const handleToggleBookingAvailability = async () => {
    if (!workspace?.profile) return;
    setIsUpdatingBookingAvailability(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await partnerApi.updateOwnProfile({ isAcceptingBookings: !workspace.profile.isAcceptingBookings });
      setSuccessMsg(!workspace.profile.isAcceptingBookings
        ? t('नई बुकिंग चालू कर दी गई हैं।', 'New bookings are now enabled.')
        : t('नई बुकिंग रोक दी गई हैं।', 'New bookings are now paused.'));
      await loadWorkspace();
    } catch (err) {
      if (err instanceof ApiClientError) setErrorMsg(partnerFriendlyError(err, t));
    } finally {
      setIsUpdatingBookingAvailability(false);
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
        setErrorMsg(partnerFriendlyError(err, t));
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
        setErrorMsg(partnerFriendlyError(err, t));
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
        setErrorMsg(partnerFriendlyError(err, t));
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
        setErrorMsg(partnerFriendlyError(err, t));
      }
    } finally {
      setBusyBookingId(null);
    }
  };

  if (user?.role === 'PHLEBOTOMIST') {
    return <LabCollectorDashboard onNavigateHome={() => onNavigate({ page: 'HOME' })} />;
  }

  if (user?.role === 'LAB' && workspace?.profile?.verificationStatus === 'VERIFIED_APPROVED') {
    return <><PartnerCredentialsPanel /><LabPartnerWorkspace /></>;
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
              {user?.role === 'DOCTOR'
                ? t('डॉक्टर पोर्टल', 'Doctor Portal')
                : user?.role === 'LAB'
                  ? t('लैब पार्टनर पोर्टल', 'Laboratory Partner Portal')
                  : user?.role === 'PHARMACY'
                      ? t('फार्मेसी पोर्टल', 'Pharmacy Portal')
                      : user?.role === 'DELIVERY'
                        ? t('डिलीवरी पार्टनर पोर्टल', 'Delivery Partner Portal')
                        : user?.role === 'HOSPITAL'
                          ? t('अस्पताल पोर्टल', 'Hospital Portal')
                          : t('होम-केयर पार्टनर पोर्टल', 'Home Care Partner Portal')}
            </h1>
            <span style={{ fontSize: '0.88rem', color: 'var(--nitya-text-secondary)' }}>
              {user?.role === 'DOCTOR'
                ? t('डॉक्टर प्रोफ़ाइल, परामर्श सेवाएँ, उपलब्ध समय और मरीजों की बुकिंग', 'Doctor profile, consultation services, availability, and patient appointments')
                : user?.role === 'LAB'
                  ? t('लैब टेस्ट, टेस्ट की कीमतें, सैंपल बुकिंग, रिपोर्ट और पेआउट', 'Lab tests, test pricing, sample bookings, reports, and payouts')
                  : user?.role === 'PHARMACY'
                      ? t('दवाइयों की सूची, ऑर्डर और डिलीवरी', 'Medicine listings, orders, and delivery')
                      : user?.role === 'DELIVERY'
                        ? t('डिलीवरी कार्य और सौंपे गए ऑर्डर', 'Delivery tasks and assigned orders')
                        : user?.role === 'HOSPITAL'
                          ? t('अस्पताल सेवाएँ, उपलब्धता और मरीजों की बुकिंग', 'Hospital services, availability, and patient bookings')
                          : t('होम-केयर सेवाएँ, उपलब्ध समय और मरीजों की बुकिंग', 'Home-care services, availability, and patient bookings')}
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
              'पार्टनर ऑनबोर्डिंग के लिए पार्टनर खाते से पंजीकरण या लॉगिन करें',
              'Register or Sign In with a Healthcare Partner Account'
            )}
          </h2>
          <p style={{ color: 'var(--nitya-text-secondary)', maxWidth: 620, margin: '0 auto 1.25rem' }}>
            {t(
              'पंजीकरण पृष्ठ पर अपनी भूमिका (DOCTOR, LAB, PHLEBOTOMIST, PHARMACY, STAFF_NURSE, या GDA) चुनें और अपना लाइसेंस विवरण जमा करें।',
              'Choose your partner role (DOCTOR, LAB, PHLEBOTOMIST, PHARMACY, STAFF_NURSE, or GDA) on the Registration page to submit your professional credentials.'
            )}
          </p>
          <div style={{ display: 'flex', justifyContent: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onNavigate({ page: 'AUTH', initialMode: 'REGISTER' })}
            >
              {t('नया पार्टनर खाता पंजीकृत करें', 'Register Partner Account')}
            </button>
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
              'पार्टनर ऑनबोर्डिंग केवल DOCTOR, LAB, PHLEBOTOMIST, PHARMACY, STAFF_NURSE या GDA खातों के लिए है।',
              'Partner onboarding is restricted to DOCTOR, LAB, PHLEBOTOMIST, PHARMACY, STAFF_NURSE, or GDA accounts.'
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
                    {t('स्थिति:', 'Status:')} {partnerVerificationLabel(workspace.profile.verificationStatus, t)}
                  </span>
                </div>
              </div>

              {user?.role === 'DOCTOR' && workspace.profile.verificationStatus === 'VERIFIED_APPROVED' && (
                <div className="card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
                  <div>
                    <strong>{t('मरीजों से नई बुकिंग', 'Accepting Patient Bookings')}</strong>
                    <p style={{ margin: '0.25rem 0 0', color: 'var(--nitya-text-secondary)', fontSize: '0.9rem' }}>
                      {workspace.profile.isAcceptingBookings ? t('बुकिंग चालू है। स्वीकृत सेवाएँ मरीजों को दिखाई जा सकती हैं।', 'Bookings are on. Approved services can appear to patients.') : t('बुकिंग बंद है। मरीज नई अपॉइंटमेंट नहीं बना पाएँगे।', 'Bookings are paused. Patients cannot create new appointments.')}
                    </p>
                  </div>
                  <button type="button" className={`btn ${workspace.profile.isAcceptingBookings ? 'btn-outline' : 'btn-primary'}`} onClick={() => void handleToggleBookingAvailability()} disabled={isUpdatingBookingAvailability}>
                    {isUpdatingBookingAvailability ? t('अपडेट हो रहा है...', 'Updating...') : workspace.profile.isAcceptingBookings ? t('बुकिंग बंद करें', 'Pause Bookings') : t('बुकिंग चालू करें', 'Accept Bookings')}
                  </button>
                </div>
              )}

              <PartnerCredentialsPanel />

              {workspace.profile.verificationStatus !== 'VERIFIED_APPROVED' ? (
                <div className="card" role="status" aria-live="polite">
                  <h3 style={{ fontSize: '1.12rem', marginTop: 0 }}>
                    {workspace.profile.verificationStatus === 'PENDING_ADMIN_REVIEW'
                      ? t('आपकी प्रोफ़ाइल आयुव्द्वार टीम की जाँच में है', 'Your profile is being reviewed by the AYUVDWAR team')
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
                      'आपकी KYC जानकारी सुरक्षित रूप से जमा है। AYUVDWAR Admin की मंज़ूरी मिलने तक सेवा, स्लॉट, बुकिंग और पेआउट सुविधाएँ बंद रहेंगी।',
                      'Your KYC profile has been received. Service listings, availability, bookings, and payout actions remain disabled until the AYUVDWAR Admin approves your profile.'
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
                    {user?.role !== 'DOCTOR' && (
                      <div className="form-group">
                        <label htmlFor="svc-code" className="form-label">
                          {t('सेवा पहचान कोड *', 'Service Reference Code *')}
                        </label>
                        <input id="svc-code" type="text" className="form-input" value={serviceCode} onChange={(e) => setServiceCode(e.target.value)} required />
                      </div>
                    )}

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
                        {user?.role === 'DOCTOR' ? (
                          <>
                            <option value="CLINIC_OR_FACILITY">{t('क्लिनिक में परामर्श', 'Clinic consultation')}</option>
                            <option value="TELECONSULTATION">{t('वीडियो परामर्श', 'Video consultation')}</option>
                            <option value="HOME_VISIT">{t('घर पर डॉक्टर विज़िट', 'Doctor home visit')}</option>
                          </>
                        ) : (
                          <>
                            <option value="CLINIC_OR_FACILITY">{t('क्लिनिक / केंद्र पर सेवा', 'Clinic / facility visit')}</option>
                            <option value="HOME_VISIT">{t('घर पर सेवा', 'Home visit')}</option>
                            <option value="SAMPLE_PICKUP">{t('घर से सैंपल कलेक्शन', 'Home sample pickup')}</option>
                          </>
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
                        placeholder={user?.role === 'DOCTOR' ? (deliveryMode === 'TELECONSULTATION' ? 'Video Consultation' : deliveryMode === 'HOME_VISIT' ? 'Doctor Home Visit Consultation' : 'General Physician Consultation') : 'Enter your service name'}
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
                        placeholder={user?.role === 'DOCTOR' ? t('परामर्श में क्या शामिल है, संक्षेप में लिखें', 'Briefly describe what the consultation includes') : t('सेवा का संक्षिप्त विवरण लिखें', 'Briefly describe the service')}
                        required
                      />
                    </div>

                    <div className="grid-2">
                      <div className="form-group">
                        <label htmlFor="svc-base" className="form-label">
                          {user?.role === 'DOCTOR' ? t('डॉक्टर की परामर्श फीस (₹) *', 'Consultation Fee (₹) *') : t('मूल शुल्क (₹ INR) *', 'Base Fee (₹ INR) *')}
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

                      {deliveryMode === 'HOME_VISIT' && (
                        <div className="form-group">
                          <label htmlFor="svc-home" className="form-label">
                            {t('अतिरिक्त घर-विज़िट / यात्रा शुल्क (₹)', 'Additional Home Visit / Travel Fee (₹)')}
                          </label>
                          <input id="svc-home" type="number" min={0} step="0.01" className="form-input" value={homeVisitFeeRupees} onChange={(e) => setHomeVisitFeeRupees(e.target.value)} placeholder="0" />
                        </div>
                      )}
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
                        <label htmlFor="slot-service" className="form-label">{t('किस सेवा के लिए समय उपलब्ध है? *', 'Which service is this time slot for? *')}</label>
                        <select id="slot-service" className="form-select" value={slotServiceId} onChange={(e) => setSlotServiceId(e.target.value)} required>
                          <option value="">{t('स्वीकृत सेवा चुनें', 'Select an approved service')}</option>
                          {workspace.services.filter((svc) => svc.approvalStatus === 'APPROVED' && svc.isActive).map((svc) => (
                            <option key={svc.id} value={svc.id}>{svc.title || svc.serviceNameEn || svc.serviceCode} — {formatPaiseToInr(svc.basePricePaise)}</option>
                          ))}
                        </select>
                        {workspace.services.filter((svc) => svc.approvalStatus === 'APPROVED' && svc.isActive).length === 0 && (
                          <small style={{ color: 'var(--nitya-text-secondary)' }}>{t('पहले अपनी सेवा जोड़ें और प्रशासन की मंजूरी की प्रतीक्षा करें। मंजूरी के बाद स्लॉट प्रकाशित करें।', 'Add your service and wait for admin approval. Publish slots after approval.')}</small>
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

                      <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>
                        {t('समय स्लॉट प्रकाशित करें', 'Publish Time Slot')}
                      </button>
                    </form>
                  </div>

                  <div style={{ marginTop: '1.5rem' }}>
                    <h4 style={{ fontSize: '0.98rem', marginBottom: '0.5rem' }}>
                      {t(
                        `पंजीकृत सेवाएं (${workspace.services.length})`,
                        `Registered Services (${workspace.services.length})`
                      )}
                    </h4>
                    {workspace.services.map((svc) => (
                      <div
                        key={svc.id}
                        style={{
                          padding: '0.6rem 0.8rem',
                          backgroundColor: 'var(--nitya-soft-sage)',
                          borderRadius: 'var(--radius-sm)',
                          marginBottom: '0.5rem',
                          fontSize: '0.86rem',
                        }}
                      >
                        <strong>{svc.title || svc.serviceNameEn || svc.serviceCode}</strong> —{' '}
                        {formatPaiseToInr(svc.basePricePaise)} ({svc.approvalStatus})
                      </div>
                    ))}
                  </div>
                </div>

                {/* 3. Partner Payout Account Form (F-07) */}
                <div className="card">
                  <div>
                    <h3 style={{ fontSize: '1.12rem', marginBottom: '0.85rem' }}>
                      {t('3. पेआउट खाता पंजीकरण (केवल UPI)', '3. Register Payout Account (UPI only)')}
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
                          onChange={(e) => setUpiId(e.target.value.trim())}
                          placeholder="clinic@upi"
                          required
                        />
                        <small style={{ color: 'var(--nitya-text-secondary)' }}>
                          {t('भुगतान आपके UPI से जुड़े खाते में मैन्युअल रूप से भेजा जाएगा। बैंक खाता संख्या या IFSC यहाँ न दें।', 'Payouts are sent manually to the account linked to this UPI ID. Do not enter bank account or IFSC details here.')}
                        </small>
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
                          id={`partner-booking-${b.id}`}
                          key={b.id}
                          style={{
                            outline: initialBookingId === b.id ? '3px solid var(--nitya-emerald, #0e8b70)' : undefined,
                            outlineOffset: initialBookingId === b.id ? 3 : undefined,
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
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};
