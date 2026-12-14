import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { ApiClientError } from '../api/client';
import { partnerApi } from '../api/partner.api';
import { LabMasterTestLibrarySection } from '../components/LabMasterTestLibrarySection';
import type {
  MarketplaceBookingRecord,
  PartnerWorkspaceOverview,
  ServiceDeliveryMode,
} from '../api/types';
import type { AppPageRoute } from '../components/Navbar';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { formatPaiseToInr } from '../i18n/translations';

const PartnerMedicalRecordsSection = lazy(() =>
  import('../components/PartnerMedicalRecordsSection').then((m) => ({
    default: m.PartnerMedicalRecordsSection,
  }))
);


// datetime-local inputs represent the browser's local wall-clock time, not UTC.
const toLocalDateTimeInputValue = (date: Date): string => {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const partnerVerificationLabel = (value: string, translate: (hi: string, en: string) => string) => {
  const labels: Record<string, [string, string]> = {
    DRAFT: ['प्रोफ़ाइल अधूरी', 'Profile draft'],
    PENDING_ADMIN_REVIEW: ['एडमिन सत्यापन लंबित', 'Awaiting administrator review'],
    VERIFIED_APPROVED: ['सत्यापित और स्वीकृत', 'Verified and approved'],
    CHANGES_REQUESTED: ['सुधार आवश्यक', 'Changes requested'],
    REJECTED: ['अस्वीकृत', 'Rejected'],
    SUSPENDED: ['अस्थायी रूप से रोका गया', 'Suspended'],
  };
  const label = labels[value];
  return label ? translate(label[0], label[1]) : translate('स्थिति अपडेट आवश्यक', 'Status update required');
};

const partnerPayoutVerificationLabel = (value: string, translate: (hi: string, en: string) => string) => {
  const labels: Record<string, [string, string]> = {
    PENDING_VERIFICATION: ['सत्यापन लंबित', 'Verification pending'],
    VERIFIED: ['सत्यापित', 'Verified'],
    REJECTED: ['अस्वीकृत', 'Rejected'],
  };
  const label = labels[value];
  return label ? translate(label[0], label[1]) : translate('स्थिति अपडेट आवश्यक', 'Status update required');
};

const partnerServiceApprovalLabel = (value: string, translate: (hi: string, en: string) => string) => {
  const labels: Record<string, [string, string]> = {
    APPROVED: ['स्वीकृत', 'Approved'], PENDING_APPROVAL: ['मंजूरी लंबित', 'Awaiting approval'], REJECTED: ['अस्वीकृत', 'Rejected'], SUSPENDED: ['अस्थायी रूप से रोका गया', 'Suspended'],
  };
  const label = labels[value];
  return label ? translate(label[0], label[1]) : translate('स्थिति अपडेट आवश्यक', 'Status update required');
};

const partnerPayoutMethodLabel = (value: string, translate: (hi: string, en: string) => string) => {
  if (value === 'UPI_VPA') return translate('UPI ID', 'UPI ID');
  if (value === 'BANK_IMPS_NEFT') return translate('बैंक ट्रांसफर', 'Bank transfer');
  return translate('भुगतान तरीका', 'Payout method');
};

const partnerBookingStatusLabel = (value: string, translate: (hi: string, en: string) => string) => {
  const labels: Record<string, [string, string]> = {
    PENDING_PAYMENT: ['भुगतान बाकी', 'Payment pending'],
    PAYMENT_SUBMITTED_AWAITING_VERIFICATION: ['भुगतान सत्यापन बाकी', 'Payment awaiting verification'],
    CONFIRMED: ['नई बुकिंग', 'New booking'],
    PARTNER_ACCEPTED: ['स्वीकृत', 'Accepted'],
    PARTNER_REJECTED: ['अस्वीकृत', 'Declined'],
    IN_PROGRESS: ['सेवा जारी', 'In progress'],
    SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION: ['मरीज की पुष्टि बाकी', 'Awaiting patient confirmation'],
    UNRESPONSIVE_ESCALATED_ADMIN_REVIEW: ['एडमिन समीक्षा में', 'Under administrator review'],
    COMPLETED: ['पूर्ण', 'Completed'],
    CANCELLED_BY_PATIENT: ['मरीज ने रद्द की', 'Cancelled by patient'],
    CANCELLED_BY_PARTNER: ['पार्टनर ने रद्द की', 'Cancelled by provider'],
    CANCELLED_BY_ADMIN: ['एडमिन ने रद्द की', 'Cancelled by administrator'],
    EXPIRED_UNPAID: ['भुगतान न होने से समाप्त', 'Expired — payment not received'],
    DISPUTED: ['विवाद समीक्षा में', 'Under dispute review'],
  };
  const label = labels[value];
  return label ? translate(label[0], label[1]) : translate('स्थिति अपडेट आवश्यक', 'Status update required');
};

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
  const [deliveryMode, setDeliveryMode] = useState<ServiceDeliveryMode>('CLINIC_VISIT');
  const [basePriceRupees, setBasePriceRupees] = useState('300');
  const [homeVisitFeeRupees, setHomeVisitFeeRupees] = useState('0');
  const [durationMinutes, setDurationMinutes] = useState(30);

  // Availability Slot Form
  const defaultStart = new Date(Date.now() + 24 * 60 * 60 * 1000);
  defaultStart.setMinutes(0, 0, 0);
  const defaultEnd = new Date(defaultStart.getTime() + 60 * 60 * 1000);

  const [slotStartIso, setSlotStartIso] = useState(toLocalDateTimeInputValue(defaultStart));
  const [slotEndIso, setSlotEndIso] = useState(toLocalDateTimeInputValue(defaultEnd));
  const [maxCapacity, setMaxCapacity] = useState(1);
  const [selectedSlotServiceId, setSelectedSlotServiceId] = useState('');

  // Partner Booking Action State (F-07)
  const [busyBookingId, setBusyBookingId] = useState<string | null>(null);
  const [partnerOtpInputs, setPartnerOtpInputs] = useState<Record<string, string>>({});

  const [activeLabTab, setActiveLabTab] = useState<'BOOKINGS' | 'SERVICES' | 'SLOTS' | 'EARNINGS'>('BOOKINGS');
  const [isLabMenuOpen, setIsLabMenuOpen] = useState(false);
  const [isUpdatingBookingAvailability, setIsUpdatingBookingAvailability] = useState(false);
  const [busyPayoutAccountId, setBusyPayoutAccountId] = useState<string | null>(null);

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
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : t('अनुरोध पूरा नहीं हुआ। इंटरनेट कनेक्शन जाँचकर दोबारा प्रयास करें।', 'The request could not be completed. Check your connection and try again.')
      );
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
          'पार्टनर KYC प्रोफ़ाइल जमा हो गई है। प्रशासन की जाँच और स्वीकृति के बाद यह कैटलॉग में दिखाई देगी।',
          'Partner KYC profile submitted for administrator review.'
        )
      );
      await loadWorkspace();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : t('अनुरोध पूरा नहीं हुआ। इंटरनेट कनेक्शन जाँचकर दोबारा प्रयास करें।', 'The request could not be completed. Check your connection and try again.')
      );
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

    try {
      await partnerApi.createPayoutAccount({
        payoutMethod: 'UPI_VPA',
        beneficiaryName: beneficiaryName.trim(),
        upiId: upiId.trim(),
      });
      setSuccessMsg(
        t(
          'पेआउट खाता पंजीकृत हो गया है। भुगतान से पहले वित्त प्रशासन इसका सत्यापन करेगा।',
          'Payout account registered. Finance Admin verification is required before payout.'
        )
      );
      setUpiId('');
      await loadWorkspace();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : t('अनुरोध पूरा नहीं हुआ। इंटरनेट कनेक्शन जाँचकर दोबारा प्रयास करें।', 'The request could not be completed. Check your connection and try again.')
      );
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
      });
      setSuccessMsg(
        t(
          'नई सेवा जमा कर दी गई है। प्रशासन की मंजूरी के बाद यह बुकिंग के लिए उपलब्ध होगी।',
          'Service listing submitted. It will become available for booking after administrator approval.'
        )
      );
      await loadWorkspace();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : t('अनुरोध पूरा नहीं हुआ। इंटरनेट कनेक्शन जाँचकर दोबारा प्रयास करें।', 'The request could not be completed. Check your connection and try again.')
      );
    }
  };

  const handleCreateSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    const selectedService = workspace?.services.find(
      (service) => service.id === selectedSlotServiceId && service.isActive && service.approvalStatus === 'APPROVED'
    );
    if (!selectedService) {
      setErrorMsg(t('कृपया सक्रिय और Admin-अनुमोदित सेवा चुनें।', 'Please select an active, Admin-approved service.'));
      return;
    }
    try {
      await partnerApi.createAvailabilitySlot({
        serviceCatalogId: selectedService.id,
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
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : t('समय स्लॉट नहीं बन सका। इंटरनेट कनेक्शन जाँचकर दोबारा प्रयास करें।', 'The time slot could not be created. Check your connection and try again.')
      );
    }
  };


  const handleToggleAcceptingBookings = async (enabled: boolean) => {
    setIsUpdatingBookingAvailability(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await partnerApi.updateOwnProfile({ isAcceptingBookings: enabled });
      setSuccessMsg(
        enabled
          ? t('नई बुकिंग चालू कर दी गई हैं।', 'New patient bookings are now enabled.')
          : t('नई बुकिंग रोक दी गई हैं।', 'New patient bookings are now paused.')
      );
      await loadWorkspace();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : t('बुकिंग उपलब्धता अपडेट नहीं हुई। इंटरनेट कनेक्शन जाँचकर दोबारा प्रयास करें।', 'Booking availability could not be updated. Check your connection and try again.')
      );
    } finally {
      setIsUpdatingBookingAvailability(false);
    }
  };

  const handleCreatePayoutRequest = async (payoutAccountId: string) => {
    setBusyPayoutAccountId(payoutAccountId);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await partnerApi.createPayoutRequest({
        idempotencyKey: window.crypto.randomUUID(),
        payoutAccountId,
      });
      setSuccessMsg(t('पेआउट अनुरोध भेज दिया गया है।', 'Payout request submitted successfully.'));
      await loadWorkspace();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : t('पेआउट अनुरोध नहीं भेजा जा सका। इंटरनेट कनेक्शन जाँचकर दोबारा प्रयास करें।', 'Payout request could not be submitted. Check your connection and try again.')
      );
    } finally {
      setBusyPayoutAccountId(null);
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
          ? t('बुकिंग स्वीकार कर ली गई है।', 'Booking accepted.')
          : t('बुकिंग अस्वीकार कर दी गई है।', 'Booking rejected.')
      );
      await loadWorkspace();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : t('अनुरोध पूरा नहीं हुआ। इंटरनेट कनेक्शन जाँचकर दोबारा प्रयास करें।', 'The request could not be completed. Check your connection and try again.')
      );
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
        t('सेवा प्रारंभ कर दी गई है।', 'Service marked as started.')
      );
      await loadWorkspace();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : t('अनुरोध पूरा नहीं हुआ। इंटरनेट कनेक्शन जाँचकर दोबारा प्रयास करें।', 'The request could not be completed. Check your connection and try again.')
      );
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
          'Service marked completed. A 6-digit completion OTP is now visible to the patient.'
        )
      );
      await loadWorkspace();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : t('अनुरोध पूरा नहीं हुआ। इंटरनेट कनेक्शन जाँचकर दोबारा प्रयास करें।', 'The request could not be completed. Check your connection and try again.')
      );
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
          '6-अंकीय OTP सत्यापित! बुकिंग पूर्ण हो गई है।',
          '6-digit OTP verified! Booking is now complete.'
        )
      );
      await loadWorkspace();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : t('अनुरोध पूरा नहीं हुआ। इंटरनेट कनेक्शन जाँचकर दोबारा प्रयास करें।', 'The request could not be completed. Check your connection and try again.')
      );
    } finally {
      setBusyBookingId(null);
    }
  };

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
              {t('आयुव्द्वार पार्टनर कार्यक्षेत्र', 'AYUVDWAR Healthcare Partner Workspace')}
            </h1>
            <span style={{ fontSize: '0.88rem', color: 'var(--nitya-text-secondary)' }}>
              {t(
                'डॉक्टर, पैथोलॉजी लैब, फ्लेबोटोमिस्ट, फार्मेसी और नर्सिंग पार्टनर KYC, पेआउट व बुकिंग प्रबंधन',
                'KYC onboarding, payout accounts, service catalog pricing, time slots, and booking execution'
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
                    KYC स्थिति: {partnerVerificationLabel(workspace.profile.verificationStatus, t)}
                  </span>
                </div>
              </div>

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

              {user?.role === 'LAB' && (
                <>
                  <section className="card" aria-label={t('बुकिंग उपलब्धता', 'Booking availability')}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
                      <div>
                        <h3 style={{ margin: '0 0 0.25rem', fontSize: '1.05rem' }}>
                          {t('मरीजों से नई बुकिंग लें', 'Accept patient bookings')}
                        </h3>
                        <p style={{ margin: 0, color: 'var(--nitya-text-secondary)', fontSize: '0.88rem' }}>
                          {workspace.profile.isAcceptingBookings
                            ? t('चालू — मरीज आपकी उपलब्ध जाँच बुक कर सकते हैं।', 'ON — patients can book your available tests.')
                            : t('बंद — नई बुकिंग नहीं आएँगी।', 'OFF — new bookings are paused.')}
                        </p>
                      </div>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontWeight: 600 }}>
                        <input
                          type="checkbox"
                          checked={workspace.profile.isAcceptingBookings}
                          disabled={isUpdatingBookingAvailability || workspace.profile.verificationStatus !== 'VERIFIED_APPROVED'}
                          onChange={(event) => void handleToggleAcceptingBookings(event.target.checked)}
                          aria-label={t('नई बुकिंग चालू या बंद करें', 'Toggle accepting new bookings')}
                        />
                        {workspace.profile.isAcceptingBookings ? t('चालू', 'ON') : t('बंद', 'OFF')}
                      </label>
                    </div>
                  </section>
                  <nav className="lab-partner-nav" aria-label={t('लैब पार्टनर मेनू', 'Lab partner workspace tabs')}>
                    <button
                      type="button"
                      className="btn btn-outline lab-partner-menu-toggle"
                      aria-expanded={isLabMenuOpen}
                      aria-controls="lab-partner-nav-items"
                      onClick={() => setIsLabMenuOpen((open) => !open)}
                    >
                      <span aria-hidden="true">☰</span>
                      {t('मेन्यू', 'Menu')} · {activeLabTab === 'BOOKINGS'
                        ? t('बुकिंग', 'Bookings')
                        : activeLabTab === 'SERVICES'
                          ? t('जाँच और कीमत', 'Tests & Prices')
                          : activeLabTab === 'SLOTS'
                            ? t('समय स्लॉट', 'Time Slots')
                            : t('कमाई / पेआउट', 'Earnings / Payout')}
                    </button>
                    <div id="lab-partner-nav-items" className={`lab-partner-nav-items ${isLabMenuOpen ? 'is-open' : ''}`}>
                      {([
                        ['BOOKINGS', t('बुकिंग', 'Bookings')],
                        ['SERVICES', t('जाँच और कीमत', 'Tests & Prices')],
                        ['SLOTS', t('समय स्लॉट', 'Time Slots')],
                        ['EARNINGS', t('कमाई / पेआउट', 'Earnings / Payout')],
                      ] as const).map(([tab, label]) => (
                        <button
                          key={tab}
                          type="button"
                          className={activeLabTab === tab ? 'btn btn-primary' : 'btn btn-outline'}
                          aria-pressed={activeLabTab === tab}
                          onClick={() => {
                            setActiveLabTab(tab);
                            setIsLabMenuOpen(false);
                          }}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </nav>
                </>
              )}
              {user?.role === 'LAB' && activeLabTab === 'SERVICES' && (
                <LabMasterTestLibrarySection
                  isVerifiedApproved={workspace.profile.verificationStatus === 'VERIFIED_APPROVED'}
                  onCatalogChanged={loadWorkspace}
                />
              )}
              <div className="grid-3">
                {/* 1. Create Service Catalog Item */}
                {user?.role === 'LAB' ? null : <div className="card">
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
                        <option value="CLINIC_VISIT">CLINIC_VISIT</option>
                        <option value="HOME_VISIT">HOME_VISIT</option>
                        <option value="TELECONSULTATION">TELECONSULTATION</option>
                        <option value="SAMPLE_COLLECTION">SAMPLE_COLLECTION</option>
                        <option value="MEDICINE_DELIVERY">MEDICINE_DELIVERY</option>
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
                </div>}

                {/* 2. Create Availability Slot */}
                {(user?.role !== 'LAB' || activeLabTab === 'SLOTS') && <div className="card">
                  <div>
                    <h3 style={{ fontSize: '1.12rem', marginBottom: '0.85rem' }}>
                      {t('2. समय स्लॉट जोड़ें', '2. Publish Availability Slot')}
                    </h3>
                    <form onSubmit={handleCreateSlot}>
                      <div className="form-group">
                        <label htmlFor="slot-service" className="form-label">
                          {t('किस सेवा के लिए स्लॉट है? *', 'Which approved service is this slot for? *')}
                        </label>
                        <select
                          id="slot-service"
                          className="form-select"
                          value={selectedSlotServiceId}
                          onChange={(event) => setSelectedSlotServiceId(event.target.value)}
                          required
                        >
                          <option value="">{t('सेवा चुनें', 'Select a service')}</option>
                          {workspace.services
                            .filter((service) => service.isActive && service.approvalStatus === 'APPROVED')
                            .map((service) => (
                              <option key={service.id} value={service.id}>
                                {service.serviceNameHi || service.serviceNameEn || service.title || service.serviceCode}
                              </option>
                            ))}
                        </select>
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
                        {formatPaiseToInr(svc.basePricePaise)} ({partnerServiceApprovalLabel(svc.approvalStatus, t)})
                      </div>
                    ))}
                  </div>
                  <div style={{ marginTop: '1.5rem' }}>
                    <h4 style={{ fontSize: '0.98rem', marginBottom: '0.5rem' }}>
                      {t(`प्रकाशित समय स्लॉट (${workspace.availabilitySlots.length})`, `Published Time Slots (${workspace.availabilitySlots.length})`)}
                    </h4>
                    {workspace.availabilitySlots.length === 0 ? (
                      <p style={{ margin: 0, color: 'var(--nitya-text-secondary)' }}>
                        {t('अभी कोई समय स्लॉट प्रकाशित नहीं है।', 'No time slots have been published yet.')}
                      </p>
                    ) : workspace.availabilitySlots.map((slot) => (
                      <div key={slot.id} style={{ padding: '0.65rem 0.8rem', border: '1px solid var(--nitya-border)', borderRadius: 'var(--radius-sm)', marginBottom: '0.5rem' }}>
                        <strong>{new Date(slot.slotStartTime).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</strong>
                        {' – '}
                        {new Date(slot.slotEndTime).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                        <div style={{ fontSize: '0.84rem', color: 'var(--nitya-text-secondary)' }}>
                          {t('बुकिंग क्षमता:', 'Capacity:')} {slot.bookedCount}/{slot.maxConcurrentCapacity}
                          {' • '}
                          {slot.isBlocked ? t('रोक दिया गया', 'Blocked') : t('उपलब्ध', 'Available')}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>}

                {/* 3. Partner Payout Account Form (F-07) */}
                {(user?.role !== 'LAB' || activeLabTab === 'EARNINGS') && <div className="card">
                  <div>
                    <h3 style={{ fontSize: '1.12rem', marginBottom: '0.85rem' }}>
                      {t('3. पेआउट खाता पंजीकरण (UPI VPA)', '3. Register UPI Payout Account')}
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
                          className="form-input"
                          value={upiId}
                          onChange={(e) => setUpiId(e.target.value)}
                          placeholder="clinic@sbi"
                          required
                        />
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
                        <strong>{acc.beneficiaryName}</strong> ({partnerPayoutMethodLabel(acc.payoutMethod, t)}) —{' '}
                        {acc.maskedDestination} • <span>{partnerPayoutVerificationLabel(acc.verificationStatus, t)}</span>
                      </div>
                    ))}
                  </div>
                  <div style={{ marginTop: '1.5rem' }}>
                    <h4 style={{ fontSize: '0.98rem', marginBottom: '0.5rem' }}>
                      {t('पेआउट अनुरोध', 'Payout requests')}
                    </h4>
                    {workspace.payoutAccounts.map((acc) => (
                      acc.isActive && acc.verificationStatus === 'VERIFIED' && (
                        <button
                          key={acc.id}
                          type="button"
                          className="btn btn-primary"
                          disabled={busyPayoutAccountId !== null || !workspace.settlements.some((entry) => entry.settlementStatus === 'ELIGIBLE_FOR_PAYOUT')}
                          onClick={() => void handleCreatePayoutRequest(acc.id)}
                          style={{ width: '100%', marginBottom: '0.5rem' }}
                        >
                          {busyPayoutAccountId === acc.id
                            ? t('अनुरोध भेज रहे हैं…', 'Submitting request…')
                            : t('उपलब्ध कमाई का पेआउट माँगें', 'Request payout of eligible earnings')}
                        </button>
                      )
                    ))}
                    {!workspace.payoutAccounts.some((acc) => acc.isActive && acc.verificationStatus === 'VERIFIED') && (
                      <p style={{ margin: 0, color: 'var(--nitya-text-secondary)', fontSize: '0.86rem' }}>
                        {t('पेआउट माँगने से पहले UPI खाते का Admin सत्यापन जरूरी है।', 'A verified and active UPI payout account is required before requesting a payout.')}
                      </p>
                    )}
                    {workspace.payoutRequests.length === 0 ? (
                      <p style={{ margin: '0.5rem 0 0', color: 'var(--nitya-text-secondary)' }}>
                        {t('अभी कोई पेआउट अनुरोध नहीं है।', 'No payout requests yet.')}
                      </p>
                    ) : workspace.payoutRequests.map((request, index) => (
                      <div key={String(request.id ?? index)} style={{ padding: '0.65rem 0.8rem', border: '1px solid var(--nitya-border)', borderRadius: 'var(--radius-sm)', marginTop: '0.5rem' }}>
                        <strong>{String(request.payoutStatus ?? '—')}</strong>
                        {' • '}
                        {formatPaiseToInr(Number(request.totalNetPayablePaise ?? 0))}
                        <div style={{ fontSize: '0.82rem', color: 'var(--nitya-text-secondary)' }}>
                          {request.createdAt ? new Date(String(request.createdAt)).toLocaleString('en-IN') : ''}
                          {request.bankReferenceUtr ? ` • UTR: ${String(request.bankReferenceUtr)}` : ''}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div style={{ marginTop: '1.5rem' }}>
                    <h4 style={{ fontSize: '0.98rem', marginBottom: '0.5rem' }}>
                      {t('कमाई और सेटलमेंट', 'Earnings and settlements')}
                    </h4>
                    {workspace.settlements.length === 0 ? (
                      <p style={{ margin: 0, color: 'var(--nitya-text-secondary)' }}>
                        {t('अभी कोई सेटलमेंट दर्ज नहीं है।', 'No settlements have been recorded yet.')}
                      </p>
                    ) : workspace.settlements.map((settlement, index) => (
                      <div key={String(settlement.id ?? index)} style={{ padding: '0.65rem 0.8rem', border: '1px solid var(--nitya-border)', borderRadius: 'var(--radius-sm)', marginTop: '0.5rem' }}>
                        <strong>{formatPaiseToInr(Number(settlement.finalPartnerPayablePaise ?? 0))}</strong>
                        {' • '}
                        {String(settlement.settlementStatus ?? '—')}
                        <div style={{ fontSize: '0.82rem', color: 'var(--nitya-text-secondary)' }}>
                          {settlement.createdAt ? new Date(String(settlement.createdAt)).toLocaleString('en-IN') : ''}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>}
              </div>

              {/* 4. Partner Assigned Bookings Lifecycle Workspace (F-07) */}
              {(user?.role !== 'LAB' || activeLabTab === 'BOOKINGS') && <section className="card">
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
                            <span className="badge badge-gold">{partnerBookingStatusLabel(b.bookingStatus, t)}</span>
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
              </section>}
              {(user?.role !== 'LAB' || activeLabTab === 'BOOKINGS') && (
                <Suspense fallback={<div className="card">{t('मेडिकल रिकॉर्ड और लैब रिपोर्ट पैनल लोड हो रहा है…', 'Loading medical records and lab reports…')}</div>}>
                  <PartnerMedicalRecordsSection
                    partnerCategory={workspace.profile.partnerCategory}
                    isVerifiedApproved={workspace.profile.verificationStatus === 'VERIFIED_APPROVED'}
                  />
                </Suspense>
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
