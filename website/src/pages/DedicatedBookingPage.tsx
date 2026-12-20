import React, { useCallback, useEffect, useState } from 'react';
import { ApiClientError } from '../api/client';
import { marketplaceApi } from '../api/marketplace.api';
import { patientApi } from '../api/patient.api';
import { labCollectorApi, type LabCollectionAvailability } from '../api/labCollector.api';
import type {
  MarketplaceBookingRecord,
  PartnerCategory,
  PublicCatalogItem,
  ServiceDeliveryMode,
} from '../api/types';
import type { AppPageRoute } from '../components/Navbar';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import {
  DEDICATED_SERVICES,
  formatPaiseToInr,
  type ServiceRouteKey,
} from '../i18n/translations';

const getTomorrowIndiaDate = () => {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(tomorrow);
};

interface DedicatedBookingPageProps {
  serviceKey: ServiceRouteKey;
  onNavigate: (route: AppPageRoute) => void;
}

export const DedicatedBookingPage: React.FC<DedicatedBookingPageProps> = ({
  serviceKey,
  onNavigate,
}) => {
  const { user } = useAuth();
  const { t, tb } = useLanguage();
  const meta = DEDICATED_SERVICES[serviceKey];

  const bookingStatusLabel = (status: string) => {
    const labels: Record<string, [string, string]> = {
      PENDING_PAYMENT: ['भुगतान बाकी है', 'Payment required'],
      PAYMENT_SUBMITTED_AWAITING_VERIFICATION: ['भुगतान की जाँच हो रही है', 'Payment is being checked'],
      CONFIRMED: ['बुकिंग पक्की हो गई है', 'Booking confirmed'],
      PARTNER_ACCEPTED: ['सेवा प्रदाता ने बुकिंग स्वीकार कर ली है', 'Provider accepted the booking'],
      IN_PROGRESS: ['सेवा जारी है', 'Service in progress'],
      SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION: ['सेवा पूरी — आपकी पुष्टि बाकी है', 'Service completed — your confirmation is needed'],
      COMPLETED: ['सेवा पूरी हो गई है', 'Service completed'],
      CANCELLED_BY_PATIENT: ['बुकिंग रद्द कर दी गई है', 'Booking cancelled'],
      CANCELLED_BY_PARTNER: ['सेवा प्रदाता ने बुकिंग रद्द की है', 'Provider cancelled the booking'],
      EXPIRED_UNPAID: ['भुगतान का समय समाप्त हो गया', 'Payment window expired'],
      REFUND_PENDING: ['रिफंड की प्रक्रिया जारी है', 'Refund in progress'],
      REFUNDED: ['रिफंड पूरा हो गया है', 'Refund completed'],
    };
    const pair = labels[status];
    return pair ? t(pair[0], pair[1]) : t('स्थिति अपडेट हो रही है', 'Status is being updated');
  };
  const paymentStatusLabel = (status: string) => {
    const labels: Record<string, [string, string]> = {
      UNPAID: ['भुगतान बाकी है', 'Payment due'],
      PAYMENT_PENDING_VERIFICATION: ['भुगतान की जाँच हो रही है', 'Payment is being checked'],
      PAID_VERIFIED: ['भुगतान की पुष्टि हो गई है', 'Payment verified'],
      CAPTURED_VERIFIED: ['भुगतान की पुष्टि हो गई है', 'Payment verified'],
      PAYMENT_FAILED: ['भुगतान सफल नहीं हुआ', 'Payment unsuccessful'],
      PAYMENT_REJECTED: ['भुगतान की पुष्टि नहीं हो सकी', 'Payment could not be verified'],
      REFUND_PENDING: ['रिफंड की प्रक्रिया जारी है', 'Refund in progress'],
      REFUNDED: ['रिफंड पूरा हो गया है', 'Refund completed'],
    };
    const pair = labels[status];
    return pair ? t(pair[0], pair[1]) : t('भुगतान की स्थिति अपडेट हो रही है', 'Payment status is being updated');
  };


  const [pincodeFilter, setPincodeFilter] = useState('321611');
  const [deliveryModeFilter, setDeliveryModeFilter] = useState<ServiceDeliveryMode | ''>('');
  const [keywordFilter, setKeywordFilter] = useState('');

  const [catalogItems, setCatalogItems] = useState<PublicCatalogItem[]>([]);
  const [liveAvailabilityByPartner, setLiveAvailabilityByPartner] = useState<Record<string, LabCollectionAvailability>>({});
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Active booking modal/form state
  const [selectedItem, setSelectedItem] = useState<PublicCatalogItem | null>(null);
  const [selectedSlotId, setSelectedSlotId] = useState<string>('');
  const [selectedBookingMode, setSelectedBookingMode] = useState<'INSTANT' | 'SCHEDULED'>('SCHEDULED');
  const [selectedSchedulePeriod, setSelectedSchedulePeriod] = useState<'MORNING' | 'AFTERNOON' | 'EVENING'>('MORNING');
  const [scheduledDate, setScheduledDate] = useState(getTomorrowIndiaDate);
  const [patientAddress, setPatientAddress] = useState('');
  const [liveLocation, setLiveLocation] = useState<{ latitude: number; longitude: number } | null>(null);
  const [isLocating, setIsLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [shareLiveLocation, setShareLiveLocation] = useState(false);
  const [clinicalNotes, setClinicalNotes] = useState('');
  const [consentChecked, setConsentChecked] = useState(false);
  const [careRecordConsentChecked, setCareRecordConsentChecked] = useState(false);
  const requiresCareRecordConsent = serviceKey === 'LABORATORY' || serviceKey === 'PHLEBOTOMIST';
  const [isBookingSubmitting, setIsBookingSubmitting] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [createdBooking, setCreatedBooking] = useState<MarketplaceBookingRecord | null>(null);
  const [showCreatedBookingPaymentDialog, setShowCreatedBookingPaymentDialog] = useState(false);
  const [createdBookingUtr, setCreatedBookingUtr] = useState('');
  const [isSubmittingCreatedBookingUtr, setIsSubmittingCreatedBookingUtr] = useState(false);
  const [createdBookingPaymentError, setCreatedBookingPaymentError] = useState<string | null>(null);

  const loadCatalog = useCallback(async () => {
    if (!user) {
      setCatalogItems([]);
      return;
    }
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const cleanPin = pincodeFilter.trim();
      if (cleanPin && !/^[1-9][0-9]{5}$/.test(cleanPin)) {
        setErrorMsg(
          t(
            'कृपया वैध 6-अंकीय भारतीय पिनकोड दर्ज करें (जैसे 321611) या सभी देखने के लिए खाली छोड़ें।',
            'Please enter a valid 6-digit Indian pincode (e.g., 321611) or leave blank to view all.'
          )
        );
        setIsLoading(false);
        return;
      }

      const items = await marketplaceApi.listCatalog({
        category: meta.partnerCategory as PartnerCategory,
        pincode: cleanPin || undefined,
        deliveryMode: deliveryModeFilter || undefined,
      });
      setCatalogItems(items);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg(
          t(
            'कैटलॉग लोड करने में असमर्थ। कृपया अपना कनेक्शन जांचें।',
            'Unable to load marketplace catalog. Please check your connection.'
          )
        );
      }
    } finally {
      setIsLoading(false);
    }
  }, [user, meta.partnerCategory, pincodeFilter, deliveryModeFilter, t]);

  useEffect(() => {
    setSelectedItem(null);
    setCreatedBooking(null);
    setBookingError(null);
    setConsentChecked(false);
    setCareRecordConsentChecked(false);
    void loadCatalog();
  }, [serviceKey, loadCatalog]);

  useEffect(() => {
    if (!['LABORATORY', 'PHLEBOTOMIST'].includes(serviceKey) || !/^[1-9][0-9]{5}$/.test(pincodeFilter.trim())) {
      setLiveAvailabilityByPartner({});
      return;
    }
    let active = true;
    labCollectorApi.getLiveAvailability(pincodeFilter.trim()).then((rows) => {
      if (active) setLiveAvailabilityByPartner(Object.fromEntries(rows.map((row) => [row.partnerProfileId, row])));
    }).catch(() => {
      if (active) setLiveAvailabilityByPartner({});
    });
    return () => { active = false; };
  }, [serviceKey, pincodeFilter]);

  const filteredItems = catalogItems.filter((item) => {
    if (!keywordFilter.trim()) return true;
    const q = keywordFilter.trim().toLowerCase();
    const titleEn = (item.service.title || item.service.serviceNameEn || '').toLowerCase();
    const titleHi = (item.service.titleHindi || item.service.serviceNameHi || '').toLowerCase();
    const partnerName = (item.partner.displayName || '').toLowerCase();
    const qual = (item.partner.qualificationSummary || '').toLowerCase();
    return (
      titleEn.includes(q) ||
      titleHi.includes(q) ||
      partnerName.includes(q) ||
      qual.includes(q)
    );
  });

  const getSlotsForItem = (item: PublicCatalogItem) => item.availableSlots.filter((slot) =>
    !slot.serviceCatalogId || slot.serviceCatalogId === item.service.id
  );

  const handleSelectListing = (item: PublicCatalogItem) => {
    const serviceSlots = getSlotsForItem(item);
    setSelectedItem(item);
    setSelectedSlotId(serviceSlots[0]?.id || '');
    setSelectedBookingMode('SCHEDULED');
    setSelectedSchedulePeriod('MORNING');
    setScheduledDate(getTomorrowIndiaDate());
    setConsentChecked(false);
    setCareRecordConsentChecked(false);
    setBookingError(null);
    setCreatedBooking(null);
    setLiveLocation(null);
    setLocationError(null);
    setShareLiveLocation(false);
    setPatientAddress('');
  };

  const handleUseLiveLocation = () => {
    setLocationError(null);
    if (!navigator.geolocation) {
      setLocationError(t('इस फोन/ब्राउज़र में लोकेशन सुविधा उपलब्ध नहीं है। पता मैन्युअल लिखें।', 'Location is not supported by this browser. Please enter your address manually.'));
      return;
    }
    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLiveLocation({
          latitude: Number(position.coords.latitude.toFixed(6)),
          longitude: Number(position.coords.longitude.toFixed(6)),
        });
        setShareLiveLocation(false);
        setIsLocating(false);
      },
      (error) => {
        const message = error.code === error.PERMISSION_DENIED
          ? t('लोकेशन अनुमति नहीं मिली। फोन की Location permission चालू करें या पता मैन्युअल लिखें।', 'Location permission was denied. Enable location permission or enter your address manually.')
          : t('वर्तमान लोकेशन नहीं मिल सकी। दोबारा कोशिश करें या पता मैन्युअल लिखें।', 'Could not get your current location. Try again or enter your address manually.');
        setLocationError(message);
        setIsLocating(false);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 }
    );
  };

  const handleConfirmBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItem) return;
    setBookingError(null);

    const isHybridLabCollection =
      (serviceKey === 'LABORATORY' || serviceKey === 'PHLEBOTOMIST') &&
      selectedItem.service.deliveryMode === 'SAMPLE_PICKUP';
    const liveStatus = liveAvailabilityByPartner[selectedItem.partner.id];

    if (isHybridLabCollection && selectedBookingMode === 'INSTANT' && !liveStatus?.canInstant) {
      setBookingError(t('अभी कोई सत्यापित स्टाफ ऑनलाइन नहीं है। कृपया बाद का समय चुनें।', 'No verified collector is online now. Please choose a later period.'));
      return;
    }
    if (isHybridLabCollection && selectedBookingMode === 'SCHEDULED' && (!selectedSchedulePeriod || !scheduledDate)) {
      setBookingError(t('कृपया तारीख और समय अवधि चुनें।', 'Please choose a date and collection period.'));
      return;
    }
    if (!isHybridLabCollection && !selectedSlotId) {
      setBookingError(t('कृपया उपलब्ध समय स्लॉट चुनें।', 'Please select an available time slot.'));
      return;
    }

    if (!consentChecked) {
      setBookingError(
        t(
          'बुकिंग से पहले MARKETPLACE_SERVICE_DELIVERY सहमति देना अनिवार्य है।',
          'You must grant MARKETPLACE_SERVICE_DELIVERY consent before booking.'
        )
      );
      return;
    }

    if (requiresCareRecordConsent && !careRecordConsentChecked) {
      setBookingError(
        t(
          'लैब रिपोर्ट को आपके निजी मेडिकल रिकॉर्ड में सुरक्षित रखने के लिए CARE_RECORD_PROCESSING सहमति जरूरी है।',
          'CARE_RECORD_PROCESSING consent is required to store your lab report in your private medical record.'
        )
      );
      return;
    }

    const requiresAddress =
      selectedItem.service.deliveryMode === 'HOME_VISIT' ||
      selectedItem.service.deliveryMode === 'SAMPLE_PICKUP' ||
      selectedItem.service.deliveryMode === 'MEDICINE_DELIVERY';

    if (requiresAddress && patientAddress.trim().length < 5) {
      setBookingError(
        t(
          'गृह विज़िट / सैंपल कलेक्शन / डिलीवरी के लिए पूरा पता (कम से कम 5 अक्षर) आवश्यक है।',
          'A complete patient address (at least 5 characters) is required for home delivery or sample collection.'
        )
      );
      return;
    }

    setIsBookingSubmitting(true);
    try {
      if (requiresCareRecordConsent) {
        await patientApi.updateConsent({
          purpose: 'CARE_RECORD_PROCESSING',
          isGranted: true,
          consentVersion: '1.0',
        });
      }
      await marketplaceApi.grantMarketplaceConsent();
      const locationMapLink = liveLocation && shareLiveLocation
        ? `GPS Map: https://www.google.com/maps?q=${liveLocation.latitude},${liveLocation.longitude}`
        : '';
      const bookingAddress = [patientAddress.trim(), locationMapLink].filter(Boolean).join(' | ');
      const booking = await marketplaceApi.createBooking({
        partnerProfileId: selectedItem.partner.id,
        serviceCatalogId: selectedItem.service.id,
        ...(isHybridLabCollection
          ? {
              bookingMode: selectedBookingMode,
              servicePinCode: pincodeFilter.trim(),
              ...(selectedBookingMode === 'SCHEDULED'
                ? { schedulePeriod: selectedSchedulePeriod, scheduledDate }
                : {}),
            }
          : { availabilitySlotId: selectedSlotId }),
        patientAddress: bookingAddress || undefined,
        clinicalNotes: clinicalNotes.trim() || undefined,
      });
      setCreatedBooking(booking);
      setConsentChecked(false);
      // Keep the patient on the booking confirmation screen. They explicitly
      // choose when to open the phone's UPI app picker using the payment button.
      // UPI app return is not proof of payment: UTR submission and Finance Admin
      // verification are still required before the booking is confirmed.
      await loadCatalog();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setBookingError(err.message);
      } else {
        setBookingError(
          t(
            'बुकिंग बनाने में त्रुटि हुई। कृपया पुनः प्रयास करें।',
            'Failed to create booking. Please try again.'
          )
        );
      }
    } finally {
      setIsBookingSubmitting(false);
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
            ← {t('मुखपृष्ठ पर वापस जाएँ', 'Back to Home')}
          </button>
          <div>
            <h1 style={{ fontSize: '1.35rem', margin: 0 }}>{tb(meta.title)}</h1>
            <span style={{ fontSize: '0.88rem', color: 'var(--nitya-text-secondary)' }}>
              {tb(meta.subtitle)}
            </span>
          </div>
        </div>
        <span className="badge badge-verified">✓ {tb(meta.badge)}</span>
      </div>

      {serviceKey !== 'DOCTOR' && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '1.5rem' }}>
          {(['DOCTOR', 'LABORATORY', 'PHLEBOTOMIST', 'PHARMACY'] as ServiceRouteKey[]).filter((key) => key !== 'DOCTOR').map((key) => (
            <button
              key={key}
              type="button"
              className={`btn ${serviceKey === key ? 'btn-primary' : 'btn-outline'}`}
              onClick={() => onNavigate({ page: 'SERVICE_BOOKING', serviceKey: key })}
            >
              {tb(DEDICATED_SERVICES[key].title)}
            </button>
          ))}
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => onNavigate({ page: 'HOME_CARE' })}
          >
            {tb(DEDICATED_SERVICES.HOME_CARE.title)}
          </button>
        </div>
      )}

      {!user ? (
        <div className="card" style={{ textAlign: 'center', padding: '2.5rem 1.5rem' }}>
          <span className="badge badge-gold" style={{ alignSelf: 'center', marginBottom: '0.75rem' }}>
            {t('प्रमाणीकरण आवश्यक (Authentication Required)', 'Authentication Required')}
          </span>
          <h2 style={{ fontSize: '1.35rem' }}>
            {t(
              'सत्यापित प्रदाताओं और लाइव स्लॉट देखने के लिए कृपया लॉगिन करें',
              'Please Sign In to Browse Verified Providers & Live Slots'
            )}
          </h2>
          <p style={{ color: 'var(--nitya-text-secondary)', maxWidth: 600, margin: '0 auto 1.5rem' }}>
            {t(
              'आयुव्द्वार बैकएंड सुरक्षा नीति के अनुसार, लाइव मार्केटप्लेस कैटलॉग (/api/v1/patient/marketplace/catalog) केवल प्रमाणित उपयोगकर्ताओं के लिए उपलब्ध है। हम कभी भी नकली डॉक्टर या डमी डेटा नहीं दिखाते।',
              'Per AYUVDWAR backend security policy, the live marketplace catalog (/api/v1/patient/marketplace/catalog) requires an authenticated session. We never display fake doctors or placeholder listings.'
            )}
          </p>
          <div style={{ display: 'flex', justifyContent: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onNavigate({ page: 'AUTH', initialMode: 'LOGIN' })}
            >
              {t('लॉगिन करें (Sign In)', 'Sign In')}
            </button>
            <button
              type="button"
              className="btn btn-gold"
              onClick={() => onNavigate({ page: 'AUTH', initialMode: 'REGISTER' })}
            >
              {t('नया रोगी खाता बनाएं (Register)', 'Create Patient Account')}
            </button>
          </div>
        </div>
      ) : (
        <>
          {serviceKey === 'DOCTOR' && (
            <div className="card" style={{ marginBottom: '1rem', background: 'var(--nitya-soft-sage)' }}>
              <h2 style={{ fontSize: '1.1rem', margin: '0 0 0.4rem' }}>{t('अपनी सुविधा के अनुसार डॉक्टर चुनें', 'Choose a doctor consultation that suits you')}</h2>
              <p style={{ margin: 0, color: 'var(--nitya-text-secondary)', fontSize: '0.92rem' }}>{t('क्लिनिक, वीडियो या घर पर विज़िट में से चुनें। बुकिंग से पहले डॉक्टर की फीस, उपलब्ध समय और पता देख लें।', 'Choose clinic, video, or home visit. Review the doctor’s fee, available time, and address before booking.')}</p>
            </div>
          )}

          {/* Filter Bar */}
          <div className="card" style={{ marginBottom: '1.5rem' }}>
            <div className="grid-3" style={{ alignItems: 'end' }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label htmlFor="filter-pincode" className="form-label">
                  {t('पिनकोड (Pincode — उदा. 321611 टोडाभीम)', 'Service Pincode (e.g. 321611)')}
                </label>
                <input
                  id="filter-pincode"
                  type="text"
                  maxLength={6}
                  className="form-input"
                  value={pincodeFilter}
                  onChange={(e) => setPincodeFilter(e.target.value.replace(/[^0-9]/g, ''))}
                  placeholder={t('321611 (सभी पिनकोड देखने के लिए खाली छोड़ें)', '321611 (Leave blank to search all pincodes)')}
                />
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label htmlFor="filter-delivery" className="form-label">
                  {t('सेवा माध्यम (Delivery Mode)', 'Service Delivery Mode')}
                </label>
                <select
                  id="filter-delivery"
                  className="form-select"
                  value={deliveryModeFilter}
                  onChange={(e) => setDeliveryModeFilter(e.target.value as ServiceDeliveryMode | '')}
                >
                  <option value="">{t('सभी माध्यम', 'All modes')}</option>
                  {serviceKey === 'DOCTOR' ? (
                    <>
                      <option value="CLINIC_OR_FACILITY">{t('क्लिनिक में परामर्श', 'Clinic consultation')}</option>
                      <option value="HOME_VISIT">{t('घर पर डॉक्टर विज़िट', 'Doctor home visit')}</option>
                      <option value="TELECONSULTATION" disabled>{t('वीडियो परामर्श अभी उपलब्ध नहीं है', 'Video consultation is not available yet')}</option>
                    </>
                  ) : (
                    <>
                      <option value="CLINIC_OR_FACILITY">{t('क्लिनिक / केंद्र विज़िट', 'Clinic / center visit')}</option>
                      <option value="HOME_VISIT">{t('घर पर सेवा', 'Home visit')}</option>
                      <option value="TELECONSULTATION" disabled>{t('वीडियो परामर्श अभी उपलब्ध नहीं है', 'Video consultation is not available yet')}</option>
                      <option value="SAMPLE_PICKUP">{t('घर से सैंपल संग्रह', 'Home sample collection')}</option>
                      <option value="MEDICINE_DELIVERY">{t('दवा की होम डिलीवरी', 'Medicine delivery')}</option>
                    </>
                  )}
                </select>
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label htmlFor="filter-keyword" className="form-label">
                  {t('खोजें (नाम या सेवा)', 'Filter by Name or Service')}
                </label>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <input
                    id="filter-keyword"
                    type="text"
                    className="form-input"
                    value={keywordFilter}
                    onChange={(e) => setKeywordFilter(e.target.value)}
                    placeholder={serviceKey === 'DOCTOR' ? t('डॉक्टर का नाम या विशेषज्ञता लिखें...', 'Search doctor or speciality...') : t('सेवा का नाम लिखें...', 'Search service...')}
                  />
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void loadCatalog()}
                    disabled={isLoading}
                  >
                    {t('खोजें', 'Search')}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {errorMsg && (
            <div className="alert alert-error" role="alert">
              {errorMsg}
            </div>
          )}

          {createdBooking && (
            <div className="alert alert-success" role="status">
              <h3 style={{ margin: '0 0 0.4rem', color: 'var(--nitya-success-green)' }}>
                ✓ {t('बुकिंग सफलतापूर्वक दर्ज हो गई है!', 'Booking Created Successfully!')}
              </h3>
              <p style={{ margin: '0 0 0.5rem' }}>
                <strong>{t('स्थिति (Status):', 'Booking Status:')}</strong> {bookingStatusLabel(createdBooking.bookingStatus)}
                <br />
                <strong>{t('भुगतान स्थिति (Payment Status):', 'Payment Status:')}</strong>{' '}
                {paymentStatusLabel(createdBooking.paymentStatus)}
                <br />
                <strong>{t('कुल शुल्क (Total Amount):', 'Gross Total:')}</strong>{' '}
                {formatPaiseToInr(createdBooking.grossTotalAmountPaise)}
              </p>
              {serviceKey === 'LABORATORY' && createdBooking.deliveryMode === 'CLINIC_OR_FACILITY' ? (
                <div className="alert alert-info" role="status" style={{ marginTop: '0.75rem' }}>
                  {t('लैब विज़िट चुनी गई है। कृपया चुने गए समय पर लैब पहुँचें और शुल्क लैब काउंटर पर दें। इस बुकिंग के लिए ऑनलाइन UPI भुगतान आवश्यक नहीं है।', 'Lab visit selected. Please arrive at the lab at your chosen time and pay at the lab counter. Online UPI payment is not required for this booking.')}
                </div>
              ) : (
                <div className="card" style={{ marginTop: '0.75rem', padding: '1rem', border: '1px solid var(--nitya-border)' }}>

                <h4 style={{ margin: '0 0 0.5rem' }}>{t('UPI से भुगतान करें', 'Pay using UPI')}</h4>
                <p style={{ margin: '0 0 0.5rem' }}>
                  <strong>{t('UPI ID:', 'UPI ID:')}</strong> 9314410801-2@ybl
                  <br />
                  <strong>{t('राशि:', 'Amount:')}</strong> {formatPaiseToInr(createdBooking.grossTotalAmountPaise)}
                </p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    setCreatedBookingUtr('');
                    setCreatedBookingPaymentError(null);
                    setShowCreatedBookingPaymentDialog(true);
                  }}
                >
                  {t('भुगतान करें और संदर्भ नंबर दर्ज करें', 'Pay and enter payment reference')}
                </button>
              </div>
              )}
            </div>
          )}

          {showCreatedBookingPaymentDialog && createdBooking && (
            <div
              role="presentation"
              onClick={() => { if (!isSubmittingCreatedBookingUtr) setShowCreatedBookingPaymentDialog(false); }}
              style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(0,0,0,.58)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}
            >
              <section
                role="dialog"
                aria-modal="true"
                aria-labelledby="new-booking-payment-title"
                className="card"
                onClick={(event) => event.stopPropagation()}
                style={{ width: 'min(100%, 480px)', maxHeight: '90vh', overflowY: 'auto', background: 'var(--nitya-surface, #fff)', boxShadow: '0 18px 55px rgba(0,0,0,.28)' }}
              >
                <h3 id="new-booking-payment-title">{t('भुगतान पूरा करें', 'Complete payment')}</h3>
                <p><strong>{t('देय राशि:', 'Amount due:')} {formatPaiseToInr(createdBooking.grossTotalAmountPaise)}</strong></p>
                <p>{t('UPI ID:', 'UPI ID:')} <strong>9314410801-2@ybl</strong></p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    const params = new URLSearchParams({
                      pa: '9314410801-2@ybl',
                      pn: 'AYUVDWAR',
                      am: (createdBooking.grossTotalAmountPaise / 100).toFixed(2),
                      cu: 'INR',
                      tn: `AYUVDWAR booking ${createdBooking.id}`,
                      tr: createdBooking.id,
                    });
                    window.location.href = `upi://pay?${params.toString()}`;
                  }}
                >
                  {t('UPI ऐप खोलें', 'Open UPI app')}
                </button>
                <label htmlFor="new-booking-payment-utr" className="form-label" style={{ display: 'block', marginTop: '1rem' }}>
                  {t('UPI भुगतान के बाद संदर्भ नंबर दर्ज करें', 'After paying, enter the UPI reference number')}
                </label>
                <input
                  id="new-booking-payment-utr"
                  type="text"
                  className="form-input"
                  value={createdBookingUtr}
                  onChange={(event) => setCreatedBookingUtr(event.target.value)}
                  placeholder={t('उदाहरण: 123456789012', 'Example: 123456789012')}
                  autoComplete="off"
                  maxLength={64}
                />
                {createdBookingPaymentError && <div className="alert alert-error" role="alert">{createdBookingPaymentError}</div>}
                <p style={{ fontSize: '0.86rem', color: 'var(--nitya-text-secondary)' }}>
                  {t('संदर्भ नंबर जमा करने के बाद एडमिन बैंक में भुगतान जाँचेंगे। केवल UPI ऐप खुलना भुगतान की पुष्टि नहीं है।', 'After submission, an admin will verify the bank credit. Opening the UPI app alone does not confirm payment.')}
                </p>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '.6rem', flexWrap: 'wrap' }}>
                  <button type="button" className="btn btn-outline" disabled={isSubmittingCreatedBookingUtr} onClick={() => setShowCreatedBookingPaymentDialog(false)}>{t('बंद करें', 'Close')}</button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={isSubmittingCreatedBookingUtr || !createdBookingUtr.trim()}
                    onClick={async () => {
                      const utr = createdBookingUtr.trim().toUpperCase();
                      if (!/^[A-Z0-9_-]{6,64}$/.test(utr)) {
                        setCreatedBookingPaymentError(t('कृपया सही भुगतान संदर्भ नंबर दर्ज करें।', 'Enter a valid payment reference number.'));
                        return;
                      }
                      setIsSubmittingCreatedBookingUtr(true);
                      setCreatedBookingPaymentError(null);
                      try {
                        await marketplaceApi.submitManualUtrPayment(createdBooking.id, {
                          amountPaise: createdBooking.grossTotalAmountPaise,
                          externalReferenceUtr: utr,
                        });
                        setCreatedBooking((current) => current ? { ...current, paymentStatus: 'PAYMENT_SUBMITTED_AWAITING_VERIFICATION' } : current);
                        setShowCreatedBookingPaymentDialog(false);
                        setCreatedBookingUtr('');
                      } catch (error) {
                        setCreatedBookingPaymentError(error instanceof ApiClientError ? error.message : t('भुगतान संदर्भ जमा नहीं हो सका। फिर प्रयास करें।', 'Could not submit the payment reference. Please try again.'));
                      } finally {
                        setIsSubmittingCreatedBookingUtr(false);
                      }
                    }}
                  >
                    {isSubmittingCreatedBookingUtr ? t('जमा हो रहा है…', 'Submitting…') : t('भुगतान संदर्भ जमा करें', 'Submit payment reference')}
                  </button>
                </div>
              </section>
            </div>
          )}

          {isLoading ? (
            <div className="card" style={{ textAlign: 'center', padding: '2.5rem' }}>
              <p style={{ fontWeight: 600, margin: 0 }}>
                {t(
                  'सत्यापित सेवा प्रदाताओं और उपलब्ध समय की जानकारी लोड हो रही है...',
                  'Loading verified providers and available appointment times...'
                )}
              </p>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="card" style={{ textAlign: 'center', padding: '2.5rem 1.5rem' }}>
              <span className="badge badge-warning" style={{ alignSelf: 'center', marginBottom: '0.75rem' }}>
                {catalogItems.length > 0
                  ? t('खोज से कोई मेल नहीं मिला', 'No Matching Results')
                  : (serviceKey === 'DOCTOR' ? t('अभी कोई सत्यापित डॉक्टर उपलब्ध नहीं है', 'No verified doctors available yet') : t('अभी कोई बुकिंग उपलब्ध नहीं', 'No bookable services available yet'))}
              </span>
              <h2 style={{ fontSize: '1.25rem' }}>
                {catalogItems.length > 0
                  ? t('दूसरा नाम या खोज शब्द लिखें', 'Try another name or search term')
                  : serviceKey === 'DOCTOR' ? t('इस पिनकोड में अभी कोई बुकिंग योग्य डॉक्टर परामर्श सेवा उपलब्ध नहीं है।', 'No bookable doctor consultation service is currently available for this pincode.') : t('इस पिनकोड में अभी बुकिंग योग्य सेवा उपलब्ध नहीं है।', 'No bookable services are currently available for this pincode.')}
              </h2>
              <p style={{ color: 'var(--nitya-text-secondary)', maxWidth: 640, margin: '0 auto 1.25rem' }}>
                {catalogItems.length > 0
                  ? t(
                      'आपकी खोज के शब्द से कोई सेवा या प्रदाता मेल नहीं खाता। खोज का शब्द हटाकर फिर देखें।',
                      'No service or provider matched your search. Clear the search term and try again.'
                    )
                  : (serviceKey === 'LABORATORY' || serviceKey === 'PHLEBOTOMIST')
                    ? t(
                        'लैब तभी दिखती है जब सत्यापन, जाँच की स्वीकृति और बुकिंग चालू हो। स्टाफ ऑनलाइन होने पर तुरंत कलेक्शन और ऑफलाइन होने पर सुबह, दोपहर या शाम चुनें।',
                        'A lab appears when verified, its test is approved and bookings are enabled. Choose live collection when staff are online, or morning, afternoon or evening when offline.'
                      )
                    : serviceKey === 'DOCTOR' ? t('डॉक्टर तभी दिखाई देते हैं जब उनका सत्यापन पूरा हो, परामर्श सेवा स्वीकृत हो और आगे की तारीख का खुला स्लॉट उपलब्ध हो।', 'Doctors appear only after verification, approval of a consultation service, and publication of a future open slot.') : t('AYUVDWAR केवल सत्यापित प्रदाताओं और स्वीकृत सक्रिय सेवाओं को दिखाता है। कृपया पिनकोड हटाकर दोबारा देखें या बाद में प्रयास करें।', 'AYUVDWAR shows only verified providers and approved active services. Clear the pincode filter or try again later.')}
              </p>
              <div style={{ display: 'flex', justifyContent: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                {catalogItems.length > 0 && keywordFilter.trim() && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => setKeywordFilter('')}
                  >
                    {t('खोज साफ़ करें', 'Clear Search')}
                  </button>
                )}
                {catalogItems.length === 0 && pincodeFilter && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => setPincodeFilter('')}
                  >
                    {t('पिनकोड फ़िल्टर हटाएं', 'Clear Pincode Filter')}
                  </button>
                )}

              </div>
            </div>
          ) : (
            <div className="grid-2">
              {filteredItems.map((item) => {
                const serviceTitleEn = item.service.title || item.service.serviceNameEn || item.service.serviceCode;
                const serviceTitleHi = item.service.titleHindi || item.service.serviceNameHi;
                const totalPaise =
                  (item.service.basePricePaise || 0) + (item.service.homeVisitFeePaise || 0);
                const serviceSlots = getSlotsForItem(item);
                const isHybridLab = (serviceKey === 'LABORATORY' || serviceKey === 'PHLEBOTOMIST') && item.service.deliveryMode === 'SAMPLE_PICKUP';
                const live = liveAvailabilityByPartner[item.partner.id];
                const canOpenBooking = isHybridLab ? Boolean(live?.canInstant || live?.canSchedule) : serviceSlots.length > 0;

                return (
                  <article key={item.service.id} className="card">
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.75rem' }}>
                        <span className="badge badge-verified">
                          ✓ {t('सत्यापित प्रदाता (VERIFIED_APPROVED)', 'VERIFIED_APPROVED')}
                        </span>
                        <span className="badge badge-gold">{({
                          CLINIC_OR_FACILITY: t('क्लिनिक में परामर्श', 'Clinic consultation'),
                          HOME_VISIT: serviceKey === 'DOCTOR' ? t('घर पर डॉक्टर विज़िट', 'Doctor home visit') : t('घर पर सेवा', 'Home visit'),
                          TELECONSULTATION: t('वीडियो परामर्श', 'Video consultation'),
                          SAMPLE_PICKUP: t('घर से सैंपल संग्रह', 'Home sample collection'),
                          MEDICINE_DELIVERY: t('दवा की होम डिलीवरी', 'Medicine delivery'),
                        } as Record<string, string>)[item.service.deliveryMode] || t('सेवा माध्यम', 'Service mode')}</span>
                      </div>

                      <h2 style={{ fontSize: '1.25rem', marginBottom: '0.25rem' }}>
                        {serviceTitleHi ? `${serviceTitleHi} (${serviceTitleEn})` : serviceTitleEn}
                      </h2>

                      <p style={{ fontWeight: 700, color: 'var(--nitya-deep-emerald)', marginBottom: '0.4rem' }}>
                        {item.partner.displayName} • {item.partner.serviceCity} ({item.partner.servicePincode})
                        {item.partner.clinicAddress ? <><br /><span style={{ fontWeight: 400, color: 'var(--nitya-text-secondary)' }}>{item.partner.clinicAddress}</span></> : null}
                      </p>
                      {isHybridLab && (() => {
                        const live = liveAvailabilityByPartner[item.partner.id];
                        const status = live?.status ?? 'OFFLINE';
                        return (
                          <div className="alert alert-info" style={{ margin: '0.55rem 0', padding: '0.65rem', borderRadius: '10px' }}>
                            <strong>{status === 'ONLINE' ? t('🟢 अभी उपलब्ध', '🟢 Online now') : status === 'BUSY' ? t('🟡 अभी व्यस्त', '🟡 Busy') : t('⚪ अभी ऑफलाइन', '⚪ Offline')}</strong>
                            <span style={{ display: 'block', fontSize: '0.86rem' }}>
                              {status === 'ONLINE' && live?.etaMinutes != null ? t(`लगभग ${live.etaMinutes} मिनट में पहुँच सकते हैं।`, `Estimated arrival about ${live.etaMinutes} minutes.`)
                                : status === 'BUSY' && live?.freeInMinutes != null ? t(`लगभग ${live.freeInMinutes} मिनट बाद उपलब्ध।`, `May be free in about ${live.freeInMinutes} minutes.`)
                                : t('बाद के लिए बुकिंग उपलब्धता जाँचें।', 'Check availability for a later booking.')}
                            </span>
                          </div>
                        );
                      })()}

                      <p style={{ fontSize: '0.88rem', color: 'var(--nitya-text-secondary)', marginBottom: '0.6rem' }}>
                        <strong>{t('योग्यता:', 'Qualifications:')}</strong> {item.partner.qualificationSummary} ({item.partner.yearsOfExperience} {t('वर्ष अनुभव', 'yrs exp')})
                        <br />
                        <strong>{t('पंजीकरण / लाइसेंस:', 'License Authority:')}</strong> {item.partner.licenseAuthority}{' '}
                        {(item.partner.licenseNumberMasked || item.partner.registrationNumberMasked)
                          ? `(${item.partner.licenseNumberMasked || item.partner.registrationNumberMasked})`
                          : ''}
                      </p>

                      <p style={{ fontSize: '0.92rem', marginBottom: '0.45rem' }}>
                        {item.service.description}
                      </p>
                      <p style={{ fontSize: '0.86rem', color: 'var(--nitya-text-secondary)', marginBottom: '0.9rem' }}>
                        <strong>{serviceKey === 'DOCTOR' ? t('परामर्श अवधि:', 'Consultation Duration:') : t('सेवा अवधि:', 'Service Duration:')}</strong>{' '}
                        {item.service.durationMinutes} {t('मिनट', 'minutes')}
                      </p>

                      <div
                        style={{
                          backgroundColor: 'var(--nitya-soft-sage)',
                          padding: '0.85rem 1rem',
                          borderRadius: 'var(--radius-sm)',
                          marginBottom: '1rem',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem' }}>
                          <span>{serviceKey === 'DOCTOR' ? t('परामर्श फीस:', 'Consultation Fee:') : t('मूल सेवा शुल्क:', 'Base Service Fee:')}</span>
                          <strong>{formatPaiseToInr(item.service.basePricePaise)}</strong>
                        </div>
                        {item.service.homeVisitFeePaise > 0 && (
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem' }}>
                            <span>{t('गृह विज़िट शुल्क (Home Visit Fee):', 'Home Visit Fee:')}</span>
                            <strong>{formatPaiseToInr(item.service.homeVisitFeePaise)}</strong>
                          </div>
                        )}
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            fontSize: '1.05rem',
                            marginTop: '0.35rem',
                            paddingTop: '0.35rem',
                            borderTop: '1px solid var(--nitya-border)',
                            color: 'var(--nitya-deep-emerald)',
                          }}
                        >
                          <strong>{t('कुल देय राशि (Total INR):', 'Total Payable:')}</strong>
                          <strong>{formatPaiseToInr(totalPaise)}</strong>
                        </div>
                      </div>
                    </div>

                    <div>
                      {isHybridLab ? (
                        <p style={{ fontSize: '0.85rem', color: 'var(--nitya-text-secondary)', marginBottom: '0.6rem' }}>
                          {live?.status === 'ONLINE'
                            ? t('स्टाफ ऑनलाइन है — तुरंत कलेक्शन या बाद का समय चुनें।', 'Staff is online — choose live collection or schedule for later.')
                            : live?.status === 'BUSY'
                              ? t('स्टाफ व्यस्त है — बाद का समय बुक करें।', 'Staff is busy — schedule for later.')
                              : t('अभी स्टाफ ऑफलाइन है — सुबह, दोपहर या शाम बुक करें।', 'Staff is offline — book morning, afternoon or evening.')}
                        </p>
                      ) : (
                        <p style={{ fontSize: '0.85rem', color: 'var(--nitya-text-secondary)', marginBottom: '0.6rem' }}>
                          {t(`उपलब्ध समय स्लॉट: ${serviceSlots.length}`, `Available Time Slots: ${serviceSlots.length}`)}
                        </p>
                      )}
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ width: '100%' }}
                        disabled={!canOpenBooking}
                        onClick={() => handleSelectListing(item)}
                      >
                        {isHybridLab ? t('कलेक्शन विकल्प चुनें', 'Choose collection option') : serviceSlots.length > 0 ? t('समय चुनें और बुक करें', 'Choose Time & Book') : t('कोई खुला स्लॉट उपलब्ध नहीं', 'No Open Slots Available')}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* Selected Service Booking Drawer / Panel */}
          {selectedItem && (
            <section
              className="card"
              style={{
                marginTop: '2rem',
                border: '2px solid var(--nitya-deep-emerald)',
                backgroundColor: '#ffffff',
              }}
              aria-labelledby="booking-form-heading"
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                <h2 id="booking-form-heading" style={{ fontSize: '1.3rem', margin: 0 }}>
                  {t('बुकिंग और कलेक्शन की पुष्टि करें', 'Confirm Collection Details')}
                </h2>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setSelectedItem(null)}
                >
                  ✕ {t('बंद करें', 'Close')}
                </button>
              </div>

              <p style={{ color: 'var(--nitya-text-secondary)', marginBottom: '1rem' }}>
                <strong>{selectedItem.partner.displayName}</strong> —{' '}
                {selectedItem.service.title || selectedItem.service.serviceNameEn} (
                {formatPaiseToInr(
                  (selectedItem.service.basePricePaise || 0) +
                    (selectedItem.service.homeVisitFeePaise || 0)
                )}
                )
              </p>

              {bookingError && (
                <div className="alert alert-error" role="alert">
                  {bookingError}
                </div>
              )}

              <form onSubmit={handleConfirmBooking}>
                {(serviceKey === 'LABORATORY' || serviceKey === 'PHLEBOTOMIST') && selectedItem.service.deliveryMode === 'SAMPLE_PICKUP' ? (
                  <div className="form-group">
                    <label className="form-label">{t('सैंपल कब लेना है?', 'When should we collect your sample?')}</label>
                    {liveAvailabilityByPartner[selectedItem.partner.id]?.canInstant && (
                      <button
                        type="button"
                        className={selectedBookingMode === 'INSTANT' ? 'btn btn-primary' : 'btn btn-outline'}
                        style={{ width: '100%', marginBottom: '0.65rem', textAlign: 'left' }}
                        onClick={() => setSelectedBookingMode('INSTANT')}
                      >
                        🟢 {t('अभी बुलाएँ (Live Now)', 'Call now (Live Now)')}
                        <small style={{ display: 'block' }}>
                          {t(
                            `अनुमानित पहुँचने का समय लगभग ${liveAvailabilityByPartner[selectedItem.partner.id].etaMinutes ?? 30} मिनट।`,
                            `Estimated arrival about ${liveAvailabilityByPartner[selectedItem.partner.id].etaMinutes ?? 30} minutes.`
                          )}
                        </small>
                      </button>
                    )}
                    <button
                      type="button"
                      className={selectedBookingMode === 'SCHEDULED' ? 'btn btn-primary' : 'btn btn-outline'}
                      style={{ width: '100%', textAlign: 'left' }}
                      disabled={liveAvailabilityByPartner[selectedItem.partner.id] ? !liveAvailabilityByPartner[selectedItem.partner.id].canSchedule : getSlotsForItem(selectedItem).length === 0}
                      onClick={() => setSelectedBookingMode('SCHEDULED')}
                    >
                      🟡 {t('कल सुबह / बाद में बुक करें', 'Tomorrow morning / schedule for later')}
                    </button>
                    {selectedBookingMode === 'SCHEDULED' && (
                      <div style={{ marginTop: '0.8rem' }}>
                        <label htmlFor="scheduled-date" className="form-label">{t('तारीख चुनें', 'Choose date')}</label>
                        <input id="scheduled-date" type="date" className="form-input" min={getTomorrowIndiaDate()} value={scheduledDate} onChange={(event) => setScheduledDate(event.target.value)} />
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '0.5rem', marginTop: '0.65rem' }}>
                          {([
                            ['MORNING', t('सुबह (खाली पेट)', 'Morning (fasting)')],
                            ['AFTERNOON', t('दोपहर', 'Afternoon')],
                            ['EVENING', t('शाम', 'Evening')],
                          ] as const).map(([period, label]) => (
                            <button key={period} type="button" className={selectedSchedulePeriod === period ? 'btn btn-primary' : 'btn btn-outline'} onClick={() => setSelectedSchedulePeriod(period)}>{label}</button>
                          ))}
                        </div>
                        <small style={{ display: 'block', marginTop: '0.45rem', color: 'var(--nitya-text-secondary)' }}>
                          {t('सुबह का विकल्प खाली पेट वाली जाँचों के लिए चुनें। तैयारी के निर्देश जाँच के अनुसार दिखेंगे।', 'Choose morning for fasting tests. Preparation instructions depend on the selected test.')}
                        </small>
                      </div>
                    )}
                    {selectedBookingMode === 'INSTANT' && (
                      <p style={{ marginTop: '0.6rem', color: 'var(--nitya-text-secondary)' }}>
                        {t('लैब और स्टाफ की लाइव उपलब्धता के अनुसार बुकिंग स्वीकार होगी।', 'Instant booking is subject to live lab and collector availability.')}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="form-group">
                    <label htmlFor="booking-slot" className="form-label">
                      {t('उपलब्ध समय स्लॉट चुनें', 'Select available time slot')}
                    </label>
                    <select id="booking-slot" className="form-select" value={selectedSlotId} onChange={(e) => setSelectedSlotId(e.target.value)} required>
                      {getSlotsForItem(selectedItem).map((slot) => {
                        const start = new Date(slot.slotStartTime).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
                        const end = new Date(slot.slotEndTime).toLocaleTimeString('en-IN', { timeStyle: 'short' });
                        const remaining = slot.maxConcurrentCapacity - slot.bookedCount;
                        return <option key={slot.id} value={slot.id}>{start} – {end} ({remaining} {t('सीट उपलब्ध', 'open')})</option>;
                      })}
                    </select>
                  </div>
                )}

                <div className="form-group">
                  <label className="form-label">{t('1. लाइव लोकेशन पिन जोड़ें (या पूरा पता लिखें)', '1. Add Live Location Pin (or enter full address)')}</label>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={handleUseLiveLocation}
                    disabled={isLocating}
                  >
                    {isLocating
                      ? t('लोकेशन प्राप्त हो रही है...', 'Getting location...')
                      : t('मेरा Live Location जोड़ें', 'Add My Live Location')}
                  </button>
                  {locationError && <p role="alert" style={{ color: 'var(--nitya-emergency-coral)', fontSize: '0.88rem', margin: '0.5rem 0' }}>{locationError}</p>}
                  {liveLocation && (
                    <div style={{ marginTop: '0.65rem', padding: '0.75rem', borderRadius: 'var(--radius-sm)', backgroundColor: 'var(--nitya-soft-sage)' }}>
                      <p style={{ margin: '0 0 0.5rem', fontSize: '0.88rem' }}>
                        ✓ {t('लोकेशन मिल गई:', 'Location captured:')} {liveLocation.latitude}, {liveLocation.longitude}
                      </p>
                      <a href={`https://www.google.com/maps?q=${liveLocation.latitude},${liveLocation.longitude}`} target="_blank" rel="noreferrer">
                        {t('मैप पर देखें', 'View on Map')}
                      </a>
                      <div className="form-group" style={{ display: 'flex', alignItems: 'flex-start', gap: '0.6rem', margin: '0.65rem 0 0' }}>
                        <input
                          id="share-live-location"
                          type="checkbox"
                          checked={shareLiveLocation}
                          onChange={(e) => setShareLiveLocation(e.target.checked)}
                          style={{ width: 20, height: 20, marginTop: 4 }}
                        />
                        <label htmlFor="share-live-location" style={{ fontSize: '0.88rem', color: 'var(--nitya-text-secondary)' }}>
                          {t('मैं सहमति देता/देती हूँ कि यह लोकेशन इस बुकिंग के लिए संबंधित सेवा प्रदाता के साथ साझा की जाए।', 'I agree to share this location with the service provider for this booking.')}
                        </label>
                      </div>
                    </div>
                  )}
                </div>

                <div className="form-group">
                  <label htmlFor="booking-address" className="form-label">
                    {selectedItem.service.deliveryMode === 'HOME_VISIT' || selectedItem.service.deliveryMode === 'SAMPLE_PICKUP' || selectedItem.service.deliveryMode === 'MEDICINE_DELIVERY'
                      ? t('2. पूरा सेवा पता लिखें *', '2. Enter Full Service Address *')
                      : t('2. पता (वैकल्पिक)', '2. Address (Optional)')}
                  </label>
                  <input
                    id="booking-address"
                    type="text"
                    className="form-input"
                    value={patientAddress}
                    onChange={(e) => setPatientAddress(e.target.value)}
                    placeholder={selectedItem.service.deliveryMode === 'HOME_VISIT' ? t('मकान नंबर, गली/मोहल्ला, गांव और नजदीकी पहचान लिखें', 'House number, street, village and nearby landmark') : t('पता केवल जरूरत होने पर लिखें', 'Enter address only if needed')}
                    required={selectedItem.service.deliveryMode === 'HOME_VISIT' || selectedItem.service.deliveryMode === 'SAMPLE_PICKUP' || selectedItem.service.deliveryMode === 'MEDICINE_DELIVERY'}
                  />
                  <small style={{ color: 'var(--nitya-text-secondary)' }}>
                    {t('क्लिनिक और वीडियो परामर्श के लिए पता जरूरी नहीं है। घर पर विज़िट के लिए सही पता दें। Live Location साझा करना पूरी तरह आपकी अनुमति पर है।', 'An address is not required for clinic or video consultations. Enter an accurate address for home visits. Sharing live location is optional and requires your consent.')}
                  </small>
                </div>

                <div className="form-group">
                  <label htmlFor="booking-notes" className="form-label">
                    {tb(meta.clinicalNotePrompt)}
                  </label>
                  <textarea
                    id="booking-notes"
                    className="form-textarea"
                    value={clinicalNotes}
                    onChange={(e) => setClinicalNotes(e.target.value)}
                    placeholder={tb(meta.clinicalNotePrompt)}
                  />
                </div>

                <div className="form-group" style={{ display: 'flex', alignItems: 'flex-start', gap: '0.6rem' }}>
                  <input
                    id="marketplace-consent-checkbox"
                    type="checkbox"
                    checked={consentChecked}
                    onChange={(e) => setConsentChecked(e.target.checked)}
                    style={{ width: 20, height: 20, marginTop: 4 }}
                  />
                  <label htmlFor="marketplace-consent-checkbox" style={{ fontSize: '0.88rem', color: 'var(--nitya-text-secondary)' }}>
                    {t(
                      'मैं इस बुकिंग के निष्पादन हेतु सत्यापित स्वास्थ्य प्रदाता के साथ अपना बुकिंग विवरण साझा करने की सहमति (MARKETPLACE_SERVICE_DELIVERY) प्रदान करता/करती हूँ।',
                      'I grant explicit MARKETPLACE_SERVICE_DELIVERY consent under DPDP 2023 to share my booking details with this verified healthcare provider.'
                    )}
                  </label>
                </div>

                {requiresCareRecordConsent && (
                  <div className="form-group" style={{ display: 'flex', alignItems: 'flex-start', gap: '0.6rem' }}>
                    <input
                      id="care-record-consent-checkbox"
                      type="checkbox"
                      checked={careRecordConsentChecked}
                      onChange={(e) => setCareRecordConsentChecked(e.target.checked)}
                      style={{ width: 20, height: 20, marginTop: 4 }}
                    />
                    <label htmlFor="care-record-consent-checkbox" style={{ fontSize: '0.88rem', color: 'var(--nitya-text-secondary)' }}>
                      {t(
                        'मैं सहमति देता/देती हूँ कि इस लैब जाँच की रिपोर्ट मेरी देखभाल के लिए मेरे निजी मेडिकल रिकॉर्ड में सुरक्षित रूप से प्रोसेस और स्टोर की जाए (CARE_RECORD_PROCESSING)।',
                        'I consent to this lab report being securely processed and stored in my private medical record for my care (CARE_RECORD_PROCESSING).'
                      )}
                    </label>
                  </div>
                )}

                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={isBookingSubmitting}
                >
                  {isBookingSubmitting
                    ? t('बुकिंग सुरक्षित की जा रही है...', 'Confirming Booking...')
                    : t('बुकिंग की पुष्टि करें (Confirm Booking)', 'Confirm Booking')}
                </button>
              </form>
            </section>
          )}
        </>
      )}
    </div>
  );
};
