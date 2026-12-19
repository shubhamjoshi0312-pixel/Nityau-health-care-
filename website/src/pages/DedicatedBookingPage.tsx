import React, { useCallback, useEffect, useState } from 'react';
import { ApiClientError } from '../api/client';
import { marketplaceApi } from '../api/marketplace.api';
import type {
  MarketplaceBookingRecord,
  PartnerCategory,
  PublicCatalogItem,
  ServiceDeliveryMode,
} from '../api/types';
import {
  GoogleMapEmbedCard,
  GpsLocationDetectorButton,
} from '../components/GoogleMapLocationWidget';
import type { AppPageRoute } from '../components/Navbar';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import {
  DEDICATED_SERVICES,
  formatPaiseToInr,
  type ServiceRouteKey,
} from '../i18n/translations';
import { useDebouncedValue } from '../hooks/useDebouncedValue';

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
  const debouncedPincodeFilter = useDebouncedValue(pincodeFilter, 300);
  const debouncedKeywordFilter = useDebouncedValue(keywordFilter, 200);

  const [catalogItems, setCatalogItems] = useState<PublicCatalogItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Active booking modal/form state
  const [selectedItem, setSelectedItem] = useState<PublicCatalogItem | null>(null);
  const [selectedSlotId, setSelectedSlotId] = useState<string>('');
  const [fulfillmentMode, setFulfillmentMode] = useState<'HOME_SAMPLE_COLLECTION' | 'CENTER_VISIT'>('HOME_SAMPLE_COLLECTION');
  const [patientAddress, setPatientAddress] = useState('Todabhim, District Karauli, Rajasthan - 321611');
  const [clinicalNotes, setClinicalNotes] = useState('');
  const [consentChecked, setConsentChecked] = useState(false);
  const [isBookingSubmitting, setIsBookingSubmitting] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [createdBooking, setCreatedBooking] = useState<MarketplaceBookingRecord | null>(null);
  const [isPaymentDialogOpen, setIsPaymentDialogOpen] = useState(false);
  const [paymentUtr, setPaymentUtr] = useState('');
  const [isPaymentSubmitting, setIsPaymentSubmitting] = useState(false);
  const [paymentSubmitError, setPaymentSubmitError] = useState<string | null>(null);
  const [paymentSubmitted, setPaymentSubmitted] = useState(false);

  const loadCatalog = useCallback(async () => {
    if (!user) {
      setCatalogItems([]);
      return;
    }
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const cleanPin = debouncedPincodeFilter.trim();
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
  }, [user, meta.partnerCategory, debouncedPincodeFilter, deliveryModeFilter, t]);

  useEffect(() => {
    setSelectedItem(null);
    setCreatedBooking(null);
    setBookingError(null);
    void loadCatalog();
  }, [serviceKey, loadCatalog]);

  const filteredItems = catalogItems.filter((item) => {
    if (!debouncedKeywordFilter.trim()) return true;
    const q = debouncedKeywordFilter.trim().toLowerCase();
    const titleEn = (item.service.title || item.service.serviceNameEn || '').toLowerCase();
    const titleHi = (item.service.titleHindi || item.service.serviceNameHi || '').toLowerCase();
    const code = (item.service.serviceCode || '').toLowerCase();
    const desc = (item.service.description || '').toLowerCase();
    const prep = (item.service.preparationInstructions || '').toLowerCase();
    const partnerName = (item.partner.displayName || '').toLowerCase();
    const qual = (item.partner.qualificationSummary || '').toLowerCase();
    return (
      titleEn.includes(q) ||
      titleHi.includes(q) ||
      code.includes(q) ||
      desc.includes(q) ||
      prep.includes(q) ||
      partnerName.includes(q) ||
      qual.includes(q)
    );
  });

  const handleSelectListing = (item: PublicCatalogItem) => {
    setSelectedItem(item);
    setFulfillmentMode(item.service.homeCollectionAvailable ? 'HOME_SAMPLE_COLLECTION' : 'CENTER_VISIT');
    setSelectedSlotId(item.availableSlots[0]?.id || '');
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

    const isLabBooking = selectedItem.partner.partnerCategory === 'LABORATORY';
    const requiresAddress = isLabBooking
      ? fulfillmentMode === 'HOME_SAMPLE_COLLECTION'
      : selectedItem.service.deliveryMode === 'HOME_VISIT' ||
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
      await marketplaceApi.grantMarketplaceConsent();
      const booking = await marketplaceApi.createBooking({
        partnerProfileId: selectedItem.partner.id,
        serviceCatalogId: selectedItem.service.id,
        availabilitySlotId: selectedSlotId,
        ...(isLabBooking ? { fulfillmentMode } : {}),
        patientAddress: patientAddress.trim() || undefined,
        clinicalNotes: clinicalNotes.trim() || undefined,
      });
      setCreatedBooking(booking);
      setPaymentUtr('');
      setPaymentSubmitError(null);
      setPaymentSubmitted(false);
      setIsPaymentDialogOpen(true);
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

      {!user ? (
        <div className="card" style={{ textAlign: 'center', padding: '2.5rem 1.5rem' }}>
          <span className="badge badge-gold" style={{ alignSelf: 'center', marginBottom: '0.75rem' }}>
            {t('लॉगिन आवश्यक है', 'Authentication Required')}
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
              {t('लॉगिन करें', 'Sign In')}
            </button>
            <button
              type="button"
              className="btn btn-gold"
              onClick={() => onNavigate({ page: 'AUTH', initialMode: 'REGISTER' })}
            >
              {t('नया मरीज खाता बनाएँ', 'Create Patient Account')}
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
                  {t('पिनकोड (उदाहरण: 321611)', 'Service Pincode (e.g. 321611)')}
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
                <GpsLocationDetectorButton
                  buttonLabelHi="GPS से पिनकोड व पता पहचानें"
                  buttonLabelEn="Detect Pincode & Address via GPS"
                  onLocationResolved={(loc) => {
                    if (loc.pincode) {
                      setPincodeFilter(loc.pincode);
                    }
                    if (loc.formattedAddress) {
                      setPatientAddress(loc.formattedAddress);
                    }
                  }}
                />
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label htmlFor="filter-delivery" className="form-label">
                  {t('सेवा का माध्यम', 'Service Delivery Mode')}
                </label>
                <select
                  id="filter-delivery"
                  className="form-select"
                  value={deliveryModeFilter}
                  onChange={(e) => setDeliveryModeFilter(e.target.value as ServiceDeliveryMode | '')}
                >
                  <option value="">{t('सभी माध्यम', 'All consultation modes')}</option>
                  {serviceKey === 'DOCTOR' ? (
                    <>
                      <option value="CLINIC_OR_FACILITY">{t('क्लिनिक में परामर्श', 'Clinic consultation')}</option>
                      <option value="HOME_VISIT">{t('घर पर डॉक्टर विज़िट', 'Doctor home visit')}</option>
                      <option value="TELECONSULTATION">{t('वीडियो परामर्श', 'Video consultation')}</option>
                    </>
                  ) : (
                    <>
                      <option value="CLINIC_OR_FACILITY">{t('केंद्र / क्लिनिक विज़िट', 'Center / clinic visit')}</option>
                      <option value="HOME_VISIT">{t('घर पर सेवा', 'Home visit')}</option>
                      <option value="TELECONSULTATION">{t('वीडियो परामर्श', 'Video consultation')}</option>
                      <option value="SAMPLE_PICKUP">{t('घर से नमूना संग्रह', 'Home sample collection')}</option>
                      <option value="MEDICINE_DELIVERY">{t('दवा की होम डिलीवरी', 'Medicine delivery')}</option>
                    </>
                  )}
                </select>
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label htmlFor="filter-keyword" className="form-label">
                  {t('नाम या सेवा खोजें', 'Filter by Name or Service')}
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
                <strong>{t('बुकिंग आईडी:', 'Booking ID:')}</strong> {createdBooking.id}
                <br />
                <strong>{t('भुगतान की स्थिति:', 'Payment Status:')}</strong> {createdBooking.paymentStatus}
                <br />
                <strong>{t('कुल शुल्क:', 'Gross Total:')}</strong> {formatPaiseToInr(createdBooking.grossTotalAmountPaise)}
              </p>
              <button type="button" className="btn btn-primary" onClick={() => setIsPaymentDialogOpen(true)}>
                {t('भुगतान विंडो खोलें', 'Open Payment Window')}
              </button>
            </div>
          )}

          {isPaymentDialogOpen && createdBooking && (
            <div
              role="presentation"
              onClick={(event) => {
                if (event.target === event.currentTarget && !isPaymentSubmitting) setIsPaymentDialogOpen(false);
              }}
              style={{
                position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(0,0,0,0.55)',
                display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem',
              }}
            >
              <section
                role="dialog"
                aria-modal="true"
                aria-labelledby="booking-payment-dialog-title"
                className="card"
                style={{ width: 'min(100%, 32rem)', maxHeight: '90vh', overflowY: 'auto', padding: '1.25rem' }}
              >
                <h2 id="booking-payment-dialog-title" style={{ marginTop: 0 }}>
                  {t('बुकिंग का भुगतान', 'Booking Payment')}
                </h2>
                <p><strong>{t('बुकिंग आईडी:', 'Booking ID:')}</strong> {createdBooking.id}</p>
                <p style={{ fontSize: '1.2rem', fontWeight: 800 }}>
                  {t('कुल देय राशि:', 'Total Payable:')} {formatPaiseToInr(createdBooking.grossTotalAmountPaise)}
                </p>
                {!paymentSubmitted ? (
                  <>
                    <div style={{ textAlign: 'center', padding: '0.75rem', border: '1px solid var(--nitya-border, #d8e4df)', borderRadius: '0.75rem' }}>
                      <p style={{ fontWeight: 700, marginTop: 0 }}>{t('PhonePe से भुगतान करें', 'Pay using PhonePe')}</p>
                      <img src="/ayuvdwar-payment-qr.png" alt="AYUVDWAR PhonePe payment QR" style={{ display: 'block', width: 'min(100%, 240px)', height: 'auto', margin: '0 auto', imageRendering: 'auto' }} />
                      <p style={{ marginBottom: '0.25rem', fontWeight: 700 }}>{t('UPI ID', 'UPI ID')}: <span style={{ userSelect: 'all' }}>9314410801-2@ybl</span></p>
                      <a className="btn btn-outline" href={`upi://pay?pa=9314410801-2@ybl&pn=AYUVDWAR&am=${(createdBooking.grossTotalAmountPaise / 100).toFixed(2)}&cu=INR&tn=${encodeURIComponent(`AYUVDWAR Booking ${createdBooking.id}`)}`}>{t('UPI ऐप से भुगतान खोलें', 'Open UPI app to pay')}</a>
                    </div>
                    <p className="alert alert-warning" role="note">
                      {t('भुगतान के बाद नीचे UTR / Transaction ID दर्ज करें। भुगतान एडमिन सत्यापन के बाद ही Verified होगा।', 'After paying, enter the UTR / Transaction ID below. Payment is verified only after administrator review.')}
                    </p>
                    <label htmlFor="booking-payment-utr" className="form-label">
                      {t('भुगतान के बाद UTR / बैंक ट्रांजैक्शन ID', 'UTR / Bank Transaction ID after payment')}
                    </label>
                    <input
                      id="booking-payment-utr"
                      type="text"
                      className="form-input"
                      value={paymentUtr}
                      maxLength={64}
                      onChange={(event) => setPaymentUtr(event.target.value)}
                      placeholder="UTR1234567890"
                    />
                    {paymentSubmitError && <div className="alert alert-error" role="alert">{paymentSubmitError}</div>}
                    <p style={{ fontSize: '0.82rem', color: 'var(--nitya-text-secondary)' }}>
                      {t(
                        'कृपया भुगतान करने से पहले आयुव्द्वार के आधिकारिक भुगतान निर्देशों की प्रतीक्षा करें।',
                        'Please wait for official AYUVDWAR payment instructions before making any payment.'
                      )}
                    </p>
                    <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                      <button type="button" className="btn btn-outline" disabled={isPaymentSubmitting} onClick={() => setIsPaymentDialogOpen(false)}>
                        {t('बाद में करें', 'Pay Later')}
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => {
                          setIsPaymentSubmitting(true);
                          setPaymentSubmitError(null);
                          void marketplaceApi.submitManualUtrPayment(createdBooking.id, {
                            amountPaise: createdBooking.grossTotalAmountPaise,
                            externalReferenceUtr: paymentUtr.trim(),
                          }).then(() => {
                            setPaymentSubmitted(true);
                            setCreatedBooking((current) => current
                              ? { ...current, paymentStatus: 'PAYMENT_SUBMITTED_AWAITING_VERIFICATION' }
                              : current);
                          }).catch((err: unknown) => {
                            setPaymentSubmitError(
                              err instanceof ApiClientError ? err.message :
                                t('UTR जमा नहीं हो सका। कृपया पुनः प्रयास करें।', 'Could not submit UTR. Please try again.')
                            );
                          }).finally(() => setIsPaymentSubmitting(false));
                        }}
                      >
                        {isPaymentSubmitting ? t('जमा हो रहा है...', 'Submitting...') : t('UTR जमा करें', 'Submit UTR')}
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="alert alert-success" role="status">
                      {t(
                        'UTR जमा हो गया है। भुगतान वित्त एडमिन के सत्यापन की प्रतीक्षा में है।',
                        'UTR submitted. Payment is awaiting Finance Admin verification.'
                      )}
                    </div>
                    <button type="button" className="btn btn-primary" onClick={() => setIsPaymentDialogOpen(false)}>
                      {t('ठीक है', 'Done')}
                    </button>
                  </>
                )}
              </section>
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
                {serviceKey === 'DOCTOR' ? t('अभी कोई सत्यापित डॉक्टर उपलब्ध नहीं है', 'No verified doctors available yet') : t('अभी कोई सत्यापित सेवा उपलब्ध नहीं है', 'No verified services available yet')}
              </span>
              <h2 style={{ fontSize: '1.25rem' }}>
                {t(
                  serviceKey === 'DOCTOR' ? 'चयनित पिनकोड में अभी कोई सत्यापित और बुकिंग योग्य डॉक्टर उपलब्ध नहीं है।' : 'चयनित पिनकोड में अभी कोई सत्यापित और बुकिंग योग्य सेवा उपलब्ध नहीं है।',
                  serviceKey === 'DOCTOR' ? 'No verified, bookable doctors are currently available for this pincode.' : 'No verified, bookable services are currently available for this pincode.'
                )}
              </h2>
              <p style={{ color: 'var(--nitya-text-secondary)', maxWidth: 640, margin: '0 auto 1.25rem' }}>
                {t(
                  'आयुव्द्वार कभी भी काल्पनिक डॉक्टर या नकली लैब प्रदर्शित नहीं करता। जब कोई पार्टनर पंजीकृत होता है और प्रशासन द्वारा उसका लाइसेंस VERIFIED_APPROVED किया जाता है, तभी वह यहाँ दिखाई देता है।',
                  'AYUVDWAR never displays fake doctors or mock laboratories. Listings appear here only after a partner registers and an Administrator approves their license (VERIFIED_APPROVED) and service catalog.'
                )}
              </p>
              <div style={{ display: 'flex', justifyContent: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                {pincodeFilter && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => setPincodeFilter('')}
                  >
                    {t('सभी पिनकोड की सूची देखें', 'Clear Pincode Filter')}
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

                return (
                  <article key={item.service.id} className="card">
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.75rem' }}>
                        <span className="badge badge-verified">
                          ✓ {t('सत्यापित प्रदाता', 'VERIFIED_APPROVED')}
                        </span>
                        <span className="badge badge-gold">{({
                          CLINIC_OR_FACILITY: t('क्लिनिक में परामर्श', 'Clinic visit'),
                          HOME_VISIT: t('घर पर परामर्श', 'Home visit'),
                          TELECONSULTATION: t('वीडियो या फोन पर परामर्श', 'Video or phone consultation'),
                          SAMPLE_PICKUP: t('घर से नमूना संग्रह', 'Home sample collection'),
                          MEDICINE_DELIVERY: t('दवा की घर पर डिलीवरी', 'Medicine delivery'),
                        } as Record<string, string>)[item.service.deliveryMode] || t('सेवा उपलब्धता पूछें', 'Ask about service mode')}</span>
                      </div>

                      <h2 style={{ fontSize: '1.25rem', marginBottom: '0.25rem' }}>
                        {t(serviceTitleHi || serviceTitleEn, serviceTitleEn)}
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
                          <span>{t('सेवा शुल्क:', 'Base Service Fee:')}</span>
                          <strong>{formatPaiseToInr(item.service.basePricePaise)}</strong>
                        </div>
                        {item.service.homeVisitFeePaise > 0 && (
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.9rem' }}>
                            <span>{t('घर आने का शुल्क:', 'Home Visit Fee:')}</span>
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
                          <strong>{t('कुल देय राशि:', 'Total Payable:')}</strong>
                          <strong>{formatPaiseToInr(totalPaise)}</strong>
                        </div>
                      </div>

                      <div style={{ marginBottom: '0.9rem' }}>
                        <GoogleMapEmbedCard
                          query={`${item.partner.displayName}, ${item.partner.serviceCity}, Rajasthan ${item.partner.servicePincode}`}
                          titleHi={`${item.partner.displayName} — लोकेशन और रास्ता`}
                          titleEn={`${item.partner.displayName} — Location & Directions`}
                          subtitleHi={`${item.partner.serviceCity} (PIN ${item.partner.servicePincode})`}
                          subtitleEn={`${item.partner.serviceCity} (PIN ${item.partner.servicePincode})`}
                          height={190}
                          collapsible={true}
                          defaultExpanded={false}
                        />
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
                    ((selectedItem.partner.partnerCategory !== 'LABORATORY' || fulfillmentMode === 'HOME_SAMPLE_COLLECTION') ? (selectedItem.service.homeVisitFeePaise || 0) : 0)
                )}
                )
              </p>

              {selectedItem.partner.partnerCategory === 'LABORATORY' && (
                <div className="form-group" style={{ padding: '0.75rem', border: '1px solid var(--nitya-border)', borderRadius: '8px', background: 'var(--nitya-ivory)' }}>
                  {selectedItem.service.masterTestMetadata?.clinicalReviewStatus === 'VERIFIED' ? (
                    <>
                      <strong>{t('सत्यापित जाँच तैयारी निर्देश', 'Verified test preparation')}</strong>
                      <p>{selectedItem.service.masterTestMetadata.patientPreparation}</p>
                      {selectedItem.service.masterTestMetadata.patientPrecautions && (
                        <p><strong>{t('सावधानियाँ:', 'Precautions:')}</strong> {selectedItem.service.masterTestMetadata.patientPrecautions}</p>
                      )}
                    </>
                  ) : (
                    <>
                      <strong>{t('जाँच की तैयारी लैब से पुष्टि करें', 'Confirm test preparation with the laboratory')}</strong>
                      <p>{selectedItem.service.masterTestMetadata?.patientInstructionNotice || t('जाँच की तैयारी और सैंपल निर्देश लैब से पूछें।', 'Please confirm preparation and sample instructions with the laboratory.')}</p>
                    </>
                  )}
                  <small>{t('अपनी दवा डॉक्टर की सलाह के बिना बंद या बदलें नहीं।', 'Do not stop or change medicines unless your treating clinician instructs you.')}</small>
                </div>
              )}

              {bookingError && (
                <div className="alert alert-error" role="alert">
                  {bookingError}
                </div>
              )}

              <form onSubmit={handleConfirmBooking}>
                <div className="form-group">
                  <label htmlFor="booking-slot" className="form-label">
                    {t('उपलब्ध समय चुनें *', 'Select Available Time Slot *')}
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

                {selectedItem.partner.partnerCategory === 'LABORATORY' && (
                  <div className="form-group">
                    <span className="form-label">{t('जाँच कहाँ करवानी है?', 'Where would you like the test?')}</span>
                    <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
                      {selectedItem.service.homeCollectionAvailable && (
                        <label><input type="radio" name="lab-fulfillment" checked={fulfillmentMode === 'HOME_SAMPLE_COLLECTION'} onChange={() => setFulfillmentMode('HOME_SAMPLE_COLLECTION')} /> {t('घर से सैंपल लें', 'Collect sample at home')}</label>
                      )}
                      {selectedItem.service.centerVisitAvailable && (
                        <label><input type="radio" name="lab-fulfillment" checked={fulfillmentMode === 'CENTER_VISIT'} onChange={() => setFulfillmentMode('CENTER_VISIT')} /> {t('लैब सेंटर पर जाँच', 'Visit lab center')}</label>
                      )}
                    </div>
                    <small>{t('घर से सैंपल लेने पर लागू कलेक्शन शुल्क अलग से दिखेगा।', 'Home collection fee applies only when home collection is selected.')}</small>
                  </div>
                )}
                {((selectedItem.partner.partnerCategory === 'LABORATORY' && fulfillmentMode === 'HOME_SAMPLE_COLLECTION') || (selectedItem.partner.partnerCategory !== 'LABORATORY' && (selectedItem.service.deliveryMode === 'HOME_VISIT' || selectedItem.service.deliveryMode === 'SAMPLE_PICKUP' || selectedItem.service.deliveryMode === 'MEDICINE_DELIVERY'))) && (
  <div className="form-group">
                    <label htmlFor="booking-address" className="form-label">
                      {t('मरीज का पूरा पता *', 'Patient Service Address *')}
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
                    <GpsLocationDetectorButton
                      buttonLabelHi="मेरी वर्तमान GPS लोकेशन से पता भरें"
                      buttonLabelEn="Auto-Fill Address from Current GPS Location"
                      onLocationResolved={(loc) => {
                        setPatientAddress(loc.formattedAddress);
                      }}
                    />
                    <GoogleMapEmbedCard
                      query={
                        (selectedItem.partner.partnerCategory === 'LABORATORY' ? fulfillmentMode === 'CENTER_VISIT' : selectedItem.service.deliveryMode === 'CLINIC_OR_FACILITY')
                          ? `${selectedItem.partner.displayName}, ${selectedItem.partner.serviceCity}, Rajasthan ${selectedItem.partner.servicePincode}`
                          : patientAddress
                      }
                      titleHi={
                        (selectedItem.partner.partnerCategory === 'LABORATORY' ? fulfillmentMode === 'CENTER_VISIT' : selectedItem.service.deliveryMode === 'CLINIC_OR_FACILITY')
                          ? 'क्लिनिक / लैब जाने का रास्ता (Google Maps)'
                          : 'मरीज के घर की सेवा लोकेशन (Google Maps)'
                      }
                      titleEn={
                        selectedItem.service.deliveryMode === 'CLINIC_OR_FACILITY'
                          ? 'Clinic / Lab Visit Directions (Google Maps)'
                          : 'Patient Doorstep Service Location (Google Maps)'
                      }
                      height={210}
                      collapsible={true}
                      defaultExpanded={true}
                    />
                  </div>
                )}
                {selectedItem.partner.partnerCategory === 'LABORATORY' && fulfillmentMode === 'CENTER_VISIT' && (
                  <div className="form-group">
                    <GoogleMapEmbedCard
                      query={`${selectedItem.partner.displayName}, ${selectedItem.partner.serviceCity}, Rajasthan ${selectedItem.partner.servicePincode}`}
                      titleHi="लैब सेंटर का रास्ता (Google Maps)"
                      titleEn="Directions to Laboratory Center (Google Maps)"
                      height={210}
                      collapsible={true}
                      defaultExpanded={true}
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
                    : t('बुकिंग की पुष्टि करें', 'Confirm Booking')}
                </button>
              </form>
            </section>
          )}
        </>
      )}
    </div>
  );
};
