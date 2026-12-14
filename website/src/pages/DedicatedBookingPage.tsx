import React, { useCallback, useEffect, useState } from 'react';
import { ApiClientError } from '../api/client';
import { marketplaceApi } from '../api/marketplace.api';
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

  const [pincodeFilter, setPincodeFilter] = useState('321611');
  const [deliveryModeFilter, setDeliveryModeFilter] = useState<ServiceDeliveryMode | ''>('');
  const [keywordFilter, setKeywordFilter] = useState('');

  const [catalogItems, setCatalogItems] = useState<PublicCatalogItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Active booking modal/form state
  const [selectedItem, setSelectedItem] = useState<PublicCatalogItem | null>(null);
  const [selectedSlotId, setSelectedSlotId] = useState<string>('');
  const [selectedLabFulfillmentMode, setSelectedLabFulfillmentMode] =
    useState<'HOME_SAMPLE_COLLECTION' | 'CENTER_VISIT'>('HOME_SAMPLE_COLLECTION');
  const [patientAddress, setPatientAddress] = useState('Todabhim, District Karauli, Rajasthan - 321611');
  const [clinicalNotes, setClinicalNotes] = useState('');
  const [consentChecked, setConsentChecked] = useState(true);
  const [isBookingSubmitting, setIsBookingSubmitting] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [createdBooking, setCreatedBooking] = useState<MarketplaceBookingRecord | null>(null);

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
    void loadCatalog();
  }, [serviceKey, loadCatalog]);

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

  const selectedIsLab = selectedItem?.partner.partnerCategory === 'LABORATORY';
  const selectedLabHomeAvailable = Boolean(
    selectedItem?.service.homeCollectionAvailable ??
      selectedItem?.service.deliveryMode === 'SAMPLE_COLLECTION'
  );
  const selectedLabCenterAvailable = Boolean(
    selectedItem?.service.centerVisitAvailable ??
      selectedItem?.service.deliveryMode === 'CLINIC_VISIT'
  );
  const selectedBookingRequiresAddress = selectedItem
    ? selectedIsLab
      ? selectedLabFulfillmentMode === 'HOME_SAMPLE_COLLECTION'
      : selectedItem.service.deliveryMode === 'HOME_VISIT' ||
        selectedItem.service.deliveryMode === 'SAMPLE_COLLECTION' ||
        selectedItem.service.deliveryMode === 'MEDICINE_DELIVERY'
    : false;

  const handleSelectListing = (item: PublicCatalogItem) => {
    setSelectedItem(item);
    setSelectedSlotId(item.availableSlots[0]?.id || '');
    const homeAvailable = Boolean(
      item.service.homeCollectionAvailable ??
        item.service.deliveryMode === 'SAMPLE_COLLECTION'
    );
    const centerAvailable = Boolean(
      item.service.centerVisitAvailable ??
        item.service.deliveryMode === 'CLINIC_VISIT'
    );
    setSelectedLabFulfillmentMode(
      homeAvailable || !centerAvailable ? 'HOME_SAMPLE_COLLECTION' : 'CENTER_VISIT'
    );
    setBookingError(null);
    setCreatedBooking(null);
  };

  const handleConfirmBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItem) return;
    setBookingError(null);

    if (!selectedSlotId) {
      setBookingError(
        t(
          'कृपया उपलब्ध समय स्लॉट चुनें।',
          'Please select an available time slot.'
        )
      );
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

    const isLabBooking = selectedIsLab;
    const requiresAddress = selectedBookingRequiresAddress;

    if (
      isLabBooking &&
      (!selectedLabHomeAvailable && !selectedLabCenterAvailable ||
        selectedLabFulfillmentMode === 'HOME_SAMPLE_COLLECTION' && !selectedLabHomeAvailable ||
        selectedLabFulfillmentMode === 'CENTER_VISIT' && !selectedLabCenterAvailable)
    ) {
      setBookingError(
        t(
          'इस लैब सेवा के लिए कोई मान्य सैंपल देने का विकल्प उपलब्ध नहीं है। कृपया दूसरी सेवा चुनें।',
          'This laboratory service has no valid sample fulfillment option. Please choose another service.'
        )
      );
      return;
    }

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
      await marketplaceApi.grantMarketplaceConsent();
      const booking = await marketplaceApi.createBooking({
        partnerProfileId: selectedItem.partner.id,
        serviceCatalogId: selectedItem.service.id,
        availabilitySlotId: selectedSlotId,
        ...(isLabBooking ? { fulfillmentMode: selectedLabFulfillmentMode } : {}),
        patientAddress: requiresAddress ? patientAddress.trim() : undefined,
        clinicalNotes: clinicalNotes.trim() || undefined,
      });
      setCreatedBooking(booking);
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
            ← {t('मुखपृष्ठ पर वापस (Back to Home)', 'Back to Home')}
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

      {/* Category Switcher Tabs for quick dedicated full-page navigation */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '1.5rem' }}>
        {(['DOCTOR', 'LABORATORY', 'PHLEBOTOMIST', 'PHARMACY'] as ServiceRouteKey[]).map((key) => (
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
              'नित्यायु बैकएंड सुरक्षा नीति के अनुसार, लाइव मार्केटप्लेस कैटलॉग (/api/v1/patient/marketplace/catalog) केवल प्रमाणित उपयोगकर्ताओं के लिए उपलब्ध है। हम कभी भी नकली डॉक्टर या डमी डेटा नहीं दिखाते।',
              'Per NityaAyu backend security policy, the live marketplace catalog (/api/v1/patient/marketplace/catalog) requires an authenticated session. We never display fake doctors or placeholder listings.'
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
                  placeholder={t('321611 (सभी के लिए खाली छोड़ें)', '321611 (Leave empty for all)')}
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
                  <option value="">{t('सभी माध्यम (All Modes)', 'All Delivery Modes')}</option>
                  <option value="CLINIC_VISIT">{t('क्लिनिक विज़िट (CLINIC_VISIT)', 'Clinic Visit')}</option>
                  <option value="HOME_VISIT">{t('गृह विज़िट (HOME_VISIT)', 'Home Visit')}</option>
                  <option value="TELECONSULTATION">{t('टेली-परामर्श (TELECONSULTATION)', 'Teleconsultation')}</option>
                  <option value="SAMPLE_COLLECTION">{t('घर से सैंपल (SAMPLE_COLLECTION)', 'Home Sample Collection')}</option>
                  <option value="MEDICINE_DELIVERY">{t('दवा डिलीवरी (MEDICINE_DELIVERY)', 'Medicine Delivery')}</option>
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
                    placeholder={t('डॉक्टर, जांच या दवा खोजें...', 'Search provider or test...')}
                  />
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void loadCatalog()}
                    disabled={isLoading}
                  >
                    {t('खोजें', 'Refresh')}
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
                <strong>{t('बुकिंग आईडी:', 'Booking ID:')}</strong> {createdBooking.id}
                <br />
                <strong>{t('स्थिति (Status):', 'Booking Status:')}</strong> {createdBooking.bookingStatus}
                <br />
                <strong>{t('भुगतान स्थिति (Payment Status):', 'Payment Status:')}</strong>{' '}
                {createdBooking.paymentStatus}
                <br />
                <strong>{t('कुल शुल्क (Total Amount):', 'Gross Total:')}</strong>{' '}
                {formatPaiseToInr(createdBooking.grossTotalAmountPaise)}
              </p>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onNavigate({ page: 'MY_BOOKINGS' })}
              >
                {t('मेरी बुकिंग और UTR भुगतान पृष्ठ पर जाएं →', 'Go to My Bookings & Submit UTR Payment →')}
              </button>
            </div>
          )}

          {isLoading ? (
            <div className="card" style={{ textAlign: 'center', padding: '2.5rem' }}>
              <p style={{ fontWeight: 600, margin: 0 }}>
                {t(
                  'सत्यापित प्रदाताओं और लाइव स्लॉट की जानकारी लोड हो रही है...',
                  'Loading verified healthcare providers and live availability slots from PostgreSQL...'
                )}
              </p>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="card" style={{ textAlign: 'center', padding: '2.5rem 1.5rem' }}>
              <span className="badge badge-warning" style={{ alignSelf: 'center', marginBottom: '0.75rem' }}>
                {t('कोई सत्यापित सूची उपलब्ध नहीं (Zero Verified Listings Found)', 'No Verified Listings Found')}
              </span>
              <h2 style={{ fontSize: '1.25rem' }}>
                {t(
                  'चयनित श्रेणी या पिनकोड में अभी कोई सत्यापित प्रदाता उपलब्ध नहीं है',
                  'No Verified Providers Found for the Selected Category or Pincode'
                )}
              </h2>
              <p style={{ color: 'var(--nitya-text-secondary)', maxWidth: 640, margin: '0 auto 1.25rem' }}>
                {t(
                  'नित्यायु कभी भी काल्पनिक डॉक्टर या नकली लैब प्रदर्शित नहीं करता। जब कोई पार्टनर पंजीकृत होता है और प्रशासन द्वारा उसका लाइसेंस VERIFIED_APPROVED किया जाता है, तभी वह यहाँ दिखाई देता है।',
                  'NityaAyu never displays fake doctors or mock laboratories. Listings appear here only after a partner registers and an Administrator approves their license (VERIFIED_APPROVED) and service catalog.'
                )}
              </p>
              <div style={{ display: 'flex', justifyContent: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                {pincodeFilter && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => setPincodeFilter('')}
                  >
                    {t('पिनकोड फ़िल्टर हटाएं (Show All Pincodes)', 'Clear Pincode Filter')}
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-gold"
                  onClick={() => onNavigate({ page: 'PARTNER_ONBOARDING' })}
                >
                  {t('पार्टनर के रूप में पंजीकरण करें', 'Register as a Healthcare Partner')}
                </button>
              </div>
            </div>
          ) : (
            <div className="grid-2">
              {filteredItems.map((item) => {
                const serviceTitleEn = item.service.title || item.service.serviceNameEn || item.service.serviceCode;
                const serviceTitleHi = item.service.titleHindi || item.service.serviceNameHi;
                const totalPaise =
                  (item.service.basePricePaise || 0) + (item.service.homeVisitFeePaise || 0);

                return (
                  <article key={item.service.id} className="card">
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.75rem' }}>
                        <span className="badge badge-verified">
                          ✓ {t('सत्यापित प्रदाता (VERIFIED_APPROVED)', 'VERIFIED_APPROVED')}
                        </span>
                        <span className="badge badge-gold">{item.service.deliveryMode}</span>
                      </div>

                      <h2 style={{ fontSize: '1.25rem', marginBottom: '0.25rem' }}>
                        {serviceTitleHi ? `${serviceTitleHi} (${serviceTitleEn})` : serviceTitleEn}
                      </h2>

                      <p style={{ fontWeight: 700, color: 'var(--nitya-deep-emerald)', marginBottom: '0.4rem' }}>
                        {item.partner.displayName} • {item.partner.serviceCity} ({item.partner.servicePincode})
                      </p>

                      <p style={{ fontSize: '0.88rem', color: 'var(--nitya-text-secondary)', marginBottom: '0.6rem' }}>
                        <strong>{t('योग्यता:', 'Qualifications:')}</strong> {item.partner.qualificationSummary} ({item.partner.yearsOfExperience} {t('वर्ष अनुभव', 'yrs exp')})
                        <br />
                        <strong>{t('पंजीकरण / लाइसेंस:', 'License Authority:')}</strong> {item.partner.licenseAuthority}{' '}
                        {(item.partner.licenseNumberMasked || item.partner.registrationNumberMasked)
                          ? `(${item.partner.licenseNumberMasked || item.partner.registrationNumberMasked})`
                          : ''}
                      </p>

                      <p style={{ fontSize: '0.92rem', marginBottom: '0.9rem' }}>
                        {item.service.description}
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
                          <span>{t('मूल सेवा शुल्क (Base Fee):', 'Base Service Fee:')}</span>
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
                          <strong>{t(
                            item.partner.partnerCategory === 'LABORATORY' && item.service.homeCollectionAvailable
                              ? 'घर से सैंपल कलेक्शन सहित कुल शुल्क:'
                              : 'कुल देय राशि (Total INR):',
                            item.partner.partnerCategory === 'LABORATORY' && item.service.homeCollectionAvailable
                              ? 'Total with home sample collection:'
                              : 'Total Payable:'
                          )}</strong>
                          <strong>{formatPaiseToInr(totalPaise)}</strong>
                        </div>
                      </div>
                    </div>

                    <div>
                      <p style={{ fontSize: '0.85rem', color: 'var(--nitya-text-secondary)', marginBottom: '0.6rem' }}>
                        {t(
                          `उपलब्ध समय स्लॉट: ${item.availableSlots.length}`,
                          `Available Time Slots: ${item.availableSlots.length}`
                        )}
                      </p>
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ width: '100%' }}
                        disabled={item.availableSlots.length === 0}
                        onClick={() => handleSelectListing(item)}
                      >
                        {item.availableSlots.length > 0
                          ? t('स्लॉट चुनें और बुक करें', 'Select Slot & Book Now')
                          : t('कोई खुला स्लॉट उपलब्ध नहीं', 'No Open Slots Available')}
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
                  {t('बुकिंग विवरण और समय स्लॉट की पुष्टि करें', 'Confirm Time Slot & Booking Details')}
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
                    (selectedIsLab && selectedLabFulfillmentMode === 'CENTER_VISIT'
                      ? 0
                      : selectedItem.service.homeVisitFeePaise || 0)
                )}
                )
              </p>

              {bookingError && (
                <div className="alert alert-error" role="alert">
                  {bookingError}
                </div>
              )}

              <form onSubmit={handleConfirmBooking}>
                {selectedIsLab && (selectedLabHomeAvailable || selectedLabCenterAvailable) && (
                  <fieldset className="form-group" style={{ border: '1px solid var(--nitya-border)', borderRadius: 10, padding: '0.85rem' }}>
                    <legend className="form-label">
                      {t('सैंपल कहाँ से लिया जाएगा? *', 'How would you like to provide the sample? *')}
                    </legend>
                    {selectedLabHomeAvailable && (
                      <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.55rem', marginBottom: '0.6rem' }}>
                        <input
                          type="radio"
                          name="lab-fulfillment-mode"
                          checked={selectedLabFulfillmentMode === 'HOME_SAMPLE_COLLECTION'}
                          onChange={() => setSelectedLabFulfillmentMode('HOME_SAMPLE_COLLECTION')}
                        />
                        <span>
                          <strong>{t('घर से सैंपल कलेक्शन', 'Home sample collection')}</strong>
                          <span style={{ display: 'block', color: 'var(--nitya-text-secondary)', fontSize: '0.85rem' }}>
                            {t('लैब प्रतिनिधि आपके दिए पते पर आएगा।', 'A lab representative will visit your address.')}
                          </span>
                        </span>
                      </label>
                    )}
                    {selectedLabCenterAvailable && (
                      <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.55rem' }}>
                        <input
                          type="radio"
                          name="lab-fulfillment-mode"
                          checked={selectedLabFulfillmentMode === 'CENTER_VISIT'}
                          onChange={() => setSelectedLabFulfillmentMode('CENTER_VISIT')}
                        />
                        <span>
                          <strong>{t('लैब सेंटर पर जाकर', 'Visit the laboratory centre')}</strong>
                          <span style={{ display: 'block', color: 'var(--nitya-text-secondary)', fontSize: '0.85rem' }}>
                            {t('आप स्वयं लैब में सैंपल देंगे।', 'You will provide the sample at the lab.')}
                          </span>
                        </span>
                      </label>
                    )}
                  </fieldset>
                )}
                <div className="form-group">
                  <label htmlFor="booking-slot" className="form-label">
                    {t('उपलब्ध समय स्लॉट चुनें (Select Available Time Slot) *', 'Select Available Time Slot *')}
                  </label>
                  <select
                    id="booking-slot"
                    className="form-select"
                    value={selectedSlotId}
                    onChange={(e) => setSelectedSlotId(e.target.value)}
                    required
                  >
                    {selectedItem.availableSlots.map((slot) => {
                      const start = new Date(slot.slotStartTime).toLocaleString('en-IN', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      });
                      const end = new Date(slot.slotEndTime).toLocaleTimeString('en-IN', {
                        timeStyle: 'short',
                      });
                      const remaining = slot.maxConcurrentCapacity - slot.bookedCount;
                      return (
                        <option key={slot.id} value={slot.id}>
                          {start} – {end} ({remaining} {t('सीट उपलब्ध', 'open')})
                        </option>
                      );
                    })}
                  </select>
                </div>

                {selectedBookingRequiresAddress && (
                  <div className="form-group">
                    <label htmlFor="booking-address" className="form-label">
                      {t('रोगी का पता (Patient Address — टोडाभीम / ग्राम / वार्ड) *', 'Patient Service Address *')}
                    </label>
                    <input
                      id="booking-address"
                      type="text"
                      className="form-input"
                      value={patientAddress}
                      onChange={(e) => setPatientAddress(e.target.value)}
                      placeholder={t('मकान/वार्ड, टोडाभीम, करौली, राजस्थान - 321611', 'House/Ward, Todabhim, Karauli, Rajasthan - 321611')}
                      required
                    />
                  </div>
                )}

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
