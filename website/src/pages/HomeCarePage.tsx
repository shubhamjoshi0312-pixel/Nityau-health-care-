import React, { useState } from 'react';
import { ApiClientError } from '../api/client';
import { patientApi } from '../api/patient.api';
import type {
  HomeCareBookingRecord,
  HomeCareServiceType,
  HomeCareShiftType,
} from '../api/types';
import {
  GoogleMapEmbedCard,
  GpsLocationDetectorButton,
} from '../components/GoogleMapLocationWidget';
import type { AppPageRoute } from '../components/Navbar';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';

interface HomeCarePageProps {
  onNavigate: (route: AppPageRoute) => void;
}

export const HomeCarePage: React.FC<HomeCarePageProps> = ({ onNavigate }) => {
  const { user } = useAuth();
  const { t } = useLanguage();

  const tomorrowDate = (() => {
    const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
    const istTomorrow = new Date(Date.now() + IST_OFFSET_MS + 24 * 60 * 60 * 1000);
    const yyyy = istTomorrow.getUTCFullYear();
    const mm = String(istTomorrow.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(istTomorrow.getUTCDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  })();

  const [serviceType, setServiceType] = useState<HomeCareServiceType>('STAFF_NURSE');
  const [shiftType, setShiftType] = useState<HomeCareShiftType>('MORNING');
  const [genderPreference, setGenderPreference] = useState<'ANY' | 'FEMALE' | 'MALE'>('ANY');
  const [familyMemberPresentAtNight, setFamilyMemberPresentAtNight] = useState(false);
  const [serviceDate, setServiceDate] = useState<string>(tomorrowDate);
  const [address, setAddress] = useState<string>('');
  const [landmark, setLandmark] = useState<string>('');
  const [city, setCity] = useState<string>('Todabhim');
  const [stateName, setStateName] = useState<string>('Rajasthan');
  const [pincode, setPincode] = useState<string>('321611');
  const [patientNotes, setPatientNotes] = useState<string>('');
  const [careRequirements, setCareRequirements] = useState<string>('');
  const [consentChecked, setConsentChecked] = useState<boolean>(true);

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [createdBooking, setCreatedBooking] = useState<HomeCareBookingRecord | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setCreatedBooking(null);

    if (address.trim().length < 5) {
      setErrorMsg(
        t(
          'कृपया घर का पूरा पता दर्ज करें (कम से कम 5 अक्षर)।',
          'Please enter a complete home address (at least 5 characters).'
        )
      );
      return;
    }

    if (!/^[1-9][0-9]{5}$/.test(pincode.trim())) {
      setErrorMsg(
        t(
          'कृपया वैध 6-अंकीय पिनकोड दर्ज करें (जैसे 321611)।',
          'Please enter a valid 6-digit Indian pincode (e.g., 321611).'
        )
      );
      return;
    }

    if (shiftType === 'NIGHT' && !familyMemberPresentAtNight) {
      setErrorMsg(
        t(
          'रात्रि शिफ्ट के लिए वयस्क परिवार सदस्य की मौजूदगी की पुष्टि आवश्यक है।',
          'An adult family member must be confirmed present for a night shift.'
        )
      );
      return;
    }

    if (!consentChecked) {
      setErrorMsg(
        t(
          'होम-केयर क्लिनिकल सेवा के लिए HOME_CARE_CLINICAL_DELIVERY सहमति आवश्यक है।',
          'HOME_CARE_CLINICAL_DELIVERY consent is required before booking home-care shifts.'
        )
      );
      return;
    }

    setIsSubmitting(true);
    try {
      // Ensure required DPDP consent is recorded on the backend before creating booking
      await patientApi.updateConsent({
        purpose: 'HOME_CARE_CLINICAL_DELIVERY',
        isGranted: true,
        consentVersion: '1.0',
      });

      const booking = await patientApi.createHomeCareBooking({
        serviceType,
        shiftType,
        genderPreference,
        ...(shiftType === 'NIGHT' ? { familyMemberPresentAtNight } : {}),
        serviceDate,
        address: address.trim(),
        landmark: landmark.trim() || undefined,
        city: city.trim(),
        state: stateName.trim(),
        pincode: pincode.trim(),
        patientNotes: patientNotes.trim() || undefined,
        careRequirements: careRequirements.trim() || undefined,
      });

      setCreatedBooking(booking);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg(
          t(
            'होम-केयर शिफ्ट बुकिंग दर्ज करने में त्रुटि हुई।',
            'Failed to submit home-care shift booking.'
          )
        );
      }
    } finally {
      setIsSubmitting(false);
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
            <h1 style={{ fontSize: '1.35rem', margin: 0 }}>
              {t('होम-केयर नर्सिंग, ICU एवं GDA शिफ्ट अनुरोध', 'Clinical Home-Care Nursing, ICU & GDA Shift Request')}
            </h1>
            <span style={{ fontSize: '0.88rem', color: 'var(--nitya-text-secondary)' }}>
              {t(
                'घर पर नर्सिंग, ICU, GDA या फिजियोथेरेपी सेवा के लिए अनुरोध भेजें। पुष्टि सत्यापित स्टाफ की उपलब्धता और आवंटन के बाद होगी।',
                'Request home-care nursing, ICU, GDA, or physiotherapy. Confirmation follows verified staff availability and assignment.'
              )}
            </span>
          </div>
        </div>
        <span className="badge badge-verified">
          ✓ {t('सुबह / दोपहर / रात्रि शिफ्ट (IST)', 'Morning / Afternoon / Night Shifts')}
        </span>
      </div>

      {!user ? (
        <div className="card" style={{ textAlign: 'center', padding: '2.5rem 1.5rem' }}>
          <h2 style={{ fontSize: '1.3rem' }}>
            {t(
              'होम-केयर शिफ्ट अनुरोध भेजने के लिए कृपया रोगी खाते से लॉगिन करें',
              'Please Sign In with a Patient Account to Request Home-Care Shifts'
            )}
          </h2>
          <p style={{ color: 'var(--nitya-text-secondary)', maxWidth: 580, margin: '0 auto 1.25rem' }}>
            {t(
              'रोगी सुरक्षा और क्लिनिकल ऑडिट के लिए होम-केयर बुकिंग (/api/v1/patient/home-care/bookings) केवल प्रमाणित रोगियों के लिए उपलब्ध है।',
              'For patient safety and clinical auditability, home-care shift booking (/api/v1/patient/home-care/bookings) requires an authenticated PATIENT session.'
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
        <div className="grid-2">
          <div className="card">
            <h2 style={{ fontSize: '1.25rem', marginBottom: '1rem' }}>
              {t('होम-केयर शिफ्ट विवरण भरें', 'Enter Home-Care Shift Details')}
            </h2>

            {errorMsg && (
              <div className="alert alert-error" role="alert">
                {errorMsg}
              </div>
            )}

            {createdBooking && (
              <div className="alert alert-success" role="status">
                <h3 style={{ margin: '0 0 0.4rem', color: 'var(--nitya-success-green)' }}>
                  ✓ {t('होम-केयर अनुरोध दर्ज हो गया है!', 'Home-Care Shift Request Recorded!')}
                </h3>
                <p style={{ margin: '0 0 0.5rem' }}>
                  <strong>{t('बुकिंग संदर्भ (Reference):', 'Reference:')}</strong>{' '}
                  {createdBooking.bookingReference}
                  <br />
                  <strong>{t('सेवा:', 'Service:')}</strong> {createdBooking.serviceTypeLabel}
                  <br />
                  <strong>{t('शिफ्ट:', 'Shift:')}</strong> {createdBooking.shiftTypeLabel} (
                  {createdBooking.shiftDisplay.startTime} – {createdBooking.shiftDisplay.endTime})
                  <br />
                  <strong>{t('स्थिति:', 'Status:')}</strong> {createdBooking.statusLabel}
                </p>
                <p style={{ margin: '0 0 0.6rem', fontSize: '0.88rem', color: 'var(--nitya-text-secondary)' }}>
                  {t(
                    'यह अनुरोध दर्ज होने की पुष्टि है, सेवा की अंतिम पुष्टि नहीं। सेवा तभी निश्चित होगी जब सत्यापित स्टाफ आवंटित हो और उपलब्धता की पुष्टि मिले।',
                    'This confirms that your request was recorded, not that the service is finally confirmed. The service is confirmed only after verified staff are assigned and availability is confirmed.'
                  )}
                </p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => onNavigate({ page: 'MY_BOOKINGS' })}
                >
                  {t('मेरी सभी बुकिंग देखें →', 'View All My Bookings →')}
                </button>
              </div>
            )}

            <form onSubmit={handleSubmit}>
              <div className="form-group">
                <label htmlFor="hc-service-type" className="form-label">
                  {t('होम-केयर सेवा प्रकार (Clinical Service Type) *', 'Home-Care Service Type *')}
                </label>
                <select
                  id="hc-service-type"
                  className="form-select"
                  value={serviceType}
                  onChange={(e) => setServiceType(e.target.value as HomeCareServiceType)}
                >
                  <option value="STAFF_NURSE">
                    {t('स्टाफ नर्स — इंजेक्शन, IV, ड्रेसिंग व वाइटल्स (STAFF_NURSE)', 'Registered Staff Nurse (STAFF_NURSE)')}
                  </option>
                  <option value="GDA">
                    {t('GDA केयरगिवर — बुजुर्ग एवं दैनिक रोगी सहायता (GDA)', 'General Duty Assistant / Elderly Care (GDA)')}
                  </option>
                  <option value="CRITICAL_CARE_NURSE">
                    {t('क्रिटिकल केयर नर्स — गंभीर रोगी निगरानी (CRITICAL_CARE_NURSE)', 'Critical Care Nurse (CRITICAL_CARE_NURSE)')}
                  </option>
                  <option value="ICU_NURSE">
                    {t('ICU प्रशिक्षित नर्स — होम ICU / वेंटिलेटर/ऑक्सीजन (ICU_NURSE)', 'ICU Specialized Nurse (ICU_NURSE)')}
                  </option>
                  <option value="PHYSIOTHERAPY">
                    {t('फिजियोथेरेपी — लकवा, जोड़ एवं ऑपरेशन पश्चात व्यायाम (PHYSIOTHERAPY)', 'Home Physiotherapy (PHYSIOTHERAPY)')}
                  </option>
                </select>
              </div>

              <div className="form-group">
                <label htmlFor="hc-gender-preference" className="form-label">
                  {t('नर्स की पसंद (Nurse Gender Preference)', 'Nurse Gender Preference')}
                </label>
                <select
                  id="hc-gender-preference"
                  className="form-select"
                  value={genderPreference}
                  onChange={(e) => setGenderPreference(e.target.value as 'ANY' | 'FEMALE' | 'MALE')}
                >
                  <option value="ANY">{t('कोई भी (Any)', 'Any')}</option>
                  <option value="FEMALE">{t('केवल महिला (Only Female)', 'Only Female')}</option>
                  <option value="MALE">{t('केवल पुरुष (Only Male)', 'Only Male')}</option>
                </select>
              </div>
              {shiftType === 'NIGHT' && (
                <div className="form-group" style={{ display: 'flex', alignItems: 'flex-start', gap: '0.6rem' }}>
                  <input
                    id="hc-family-present-night"
                    type="checkbox"
                    checked={familyMemberPresentAtNight}
                    onChange={(e) => setFamilyMemberPresentAtNight(e.target.checked)}
                    style={{ width: 20, height: 20, marginTop: 4 }}
                  />
                  <label htmlFor="hc-family-present-night" className="form-label">
                    {t(
                      'मैं पुष्टि करता/करती हूँ कि रात्रि सेवा के दौरान एक वयस्क परिवार सदस्य घर पर मौजूद रहेगा।',
                      'I confirm an adult family member will be present at home during the night shift.'
                    )}
                  </label>
                </div>
              )}

              <div className="grid-2">
                <div className="form-group">
                  <label htmlFor="hc-shift-type" className="form-label">
                    {t('शिफ्ट समय (Shift Window — IST) *', 'Shift Window (IST) *')}
                  </label>
                  <select
                    id="hc-shift-type"
                    className="form-select"
                    value={shiftType}
                    onChange={(e) => setShiftType(e.target.value as HomeCareShiftType)}
                  >
                    <option value="MORNING">
                      {t('सुबह की शिफ्ट (MORNING • 08:00 – 14:00)', 'Morning Shift (08:00 – 14:00 IST)')}
                    </option>
                    <option value="AFTERNOON">
                      {t('दोपहर की शिफ्ट (AFTERNOON • 14:00 – 20:00)', 'Afternoon Shift (14:00 – 20:00 IST)')}
                    </option>
                    <option value="NIGHT">
                      {t('रात्रि शिफ्ट (NIGHT • 20:00 – 08:00)', 'Night Shift (20:00 – 08:00 IST)')}
                    </option>
                  </select>
                </div>

                <div className="form-group">
                  <label htmlFor="hc-date" className="form-label">
                    {t('सेवा तिथि (Service Date) *', 'Service Date *')}
                  </label>
                  <input
                    id="hc-date"
                    type="date"
                    className="form-input"
                    value={serviceDate}
                    onChange={(e) => setServiceDate(e.target.value)}
                    min={tomorrowDate}
                    required
                  />
                </div>
              </div>

              <div className="form-group">
                <label htmlFor="hc-address" className="form-label">
                  {t('घर का पूरा पता (Full Home Address) *', 'Full Home Address *')}
                </label>
                <input
                  id="hc-address"
                  type="text"
                  className="form-input"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder={t('मकान/गली/वार्ड, टोडाभीम', 'House No., Ward/Village, Todabhim')}
                  required
                />
                <GpsLocationDetectorButton
                  buttonLabelHi="मेरी वर्तमान GPS लोकेशन चुनें (पता व पिनकोड भरें)"
                  buttonLabelEn="Detect Home Address & Pincode via GPS"
                  onLocationResolved={(loc) => {
                    setAddress(loc.formattedAddress);
                    if (loc.city) setCity(loc.city);
                    if (loc.state) setStateName(loc.state);
                    if (loc.pincode) setPincode(loc.pincode);
                  }}
                />
              </div>

              <div className="grid-3">
                <div className="form-group">
                  <label htmlFor="hc-city" className="form-label">
                    {t('शहर / कस्बा (City) *', 'City / Town *')}
                  </label>
                  <input
                    id="hc-city"
                    type="text"
                    className="form-input"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    required
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="hc-state" className="form-label">
                    {t('राज्य (State) *', 'State *')}
                  </label>
                  <input
                    id="hc-state"
                    type="text"
                    className="form-input"
                    value={stateName}
                    onChange={(e) => setStateName(e.target.value)}
                    required
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="hc-pincode" className="form-label">
                    {t('पिनकोड (Pincode) *', 'Pincode *')}
                  </label>
                  <input
                    id="hc-pincode"
                    type="text"
                    maxLength={6}
                    className="form-input"
                    value={pincode}
                    onChange={(e) => setPincode(e.target.value.replace(/[^0-9]/g, ''))}
                    required
                  />
                </div>
              </div>

              <div className="form-group">
                <label htmlFor="hc-landmark" className="form-label">
                  {t('नजदीकी पहचान चिन्ह (Landmark)', 'Nearby Landmark')}
                </label>
                <input
                  id="hc-landmark"
                  type="text"
                  className="form-input"
                  value={landmark}
                  onChange={(e) => setLandmark(e.target.value)}
                  placeholder={t('उदा. सरकारी अस्पताल या बस स्टैंड के पास', 'e.g. Near CHC Hospital or Bus Stand')}
                />
              </div>

              <div className="form-group">
                <label htmlFor="hc-care-req" className="form-label">
                  {t('क्लिनिकल देखभाल आवश्यकताएं (Care Requirements)', 'Clinical Care Requirements')}
                </label>
                <textarea
                  id="hc-care-req"
                  className="form-textarea"
                  value={careRequirements}
                  onChange={(e) => setCareRequirements(e.target.value)}
                  placeholder={t(
                    'रोगी की स्थिति, डॉक्टर के निर्देश, घाव ड्रेसिंग, कैथेटर, बीपी/शुगर मॉनिटरिंग आदि का विवरण लिखें',
                    'Describe patient condition, doctor instructions, wound dressing, vitals monitoring, or mobility assistance needed'
                  )}
                />
              </div>

              <div className="form-group">
                <label htmlFor="hc-patient-notes" className="form-label">
                  {t('अतिरिक्त रोगी टिप्पणी (Additional Patient Notes)', 'Additional Patient Notes')}
                </label>
                <input
                  id="hc-patient-notes"
                  type="text"
                  className="form-input"
                  value={patientNotes}
                  onChange={(e) => setPatientNotes(e.target.value)}
                  placeholder={t('परिवार संपर्क या विशेष निर्देश (वैकल्पिक)', 'Family contact or special instructions (optional)')}
                />
              </div>

              <div className="form-group" style={{ display: 'flex', alignItems: 'flex-start', gap: '0.6rem' }}>
                <input
                  id="hc-consent"
                  type="checkbox"
                  checked={consentChecked}
                  onChange={(e) => setConsentChecked(e.target.checked)}
                  style={{ width: 20, height: 20, marginTop: 4 }}
                />
                <label htmlFor="hc-consent" style={{ fontSize: '0.88rem', color: 'var(--nitya-text-secondary)' }}>
                  {t(
                    'मैं घर पर नर्सिंग/देखभाल प्रदान करने हेतु नियुक्त क्लिनिकल स्टाफ के साथ रोगी का पता और देखभाल विवरण साझा करने की सहमति (HOME_CARE_CLINICAL_DELIVERY) देता/देती हूँ।',
                    'I grant HOME_CARE_CLINICAL_DELIVERY consent under DPDP 2023 to share patient care details with assigned clinical home-care staff.'
                  )}
                </label>
              </div>

              <button
                type="submit"
                className="btn btn-primary"
                style={{ width: '100%' }}
                disabled={isSubmitting}
              >
                {isSubmitting
                  ? t('शिफ्ट अनुरोध दर्ज हो रहा है...', 'Submitting Home-Care Request...')
                  : t('होम-केयर शिफ्ट अनुरोध भेजें', 'Request Home-Care Shift')}
              </button>
            </form>
          </div>

          <div className="card" style={{ backgroundColor: 'var(--nitya-soft-sage)' }}>
            <h2 style={{ fontSize: '1.2rem', marginBottom: '0.75rem' }}>
              {t('आयुव्द्वार होम-केयर प्रोटोकॉल (Home-Care Clinical Safeguards)', 'AYUVDWAR Home-Care Safety Protocol')}
            </h2>
            <ul style={{ paddingLeft: '1.2rem', color: 'var(--nitya-text-secondary)', display: 'grid', gap: '0.75rem' }}>
              <li>
                <strong>{t('प्रशासनिक स्टाफ आवंटन:', 'Clinical Admin Dispatch:')}</strong>{' '}
                {t(
                  'आपका अनुरोध पहले क्लिनिकल एडमिन की कतार में जाता है। सत्यापित नर्स या GDA तभी आवंटित होंगे जब उनकी उपलब्धता की पुष्टि हो जाएगी।',
                  'Your request first enters the Clinical Administration queue. A verified nurse or GDA is assigned only after availability is confirmed.'
                )}
              </li>
              <li>
                <strong>{t('शिफ्ट प्रारंभ और समाप्ति OTP:', 'Shift Start & End OTP Verification:')}</strong>{' '}
                {t(
                  'स्टाफ आपके घर पहुंचने पर Start OTP और सेवा पूर्ण होने पर End OTP द्वारा उपस्थिति प्रमाणित करता है।',
                  'Assigned staff verify arrival and shift completion using cryptographic Start and End OTP handshakes.'
                )}
              </li>
              <li>
                <strong>{t('समर्पित मार्केटप्लेस नर्सिंग विकल्प:', 'Marketplace Partner Nursing:')}</strong>{' '}
                {t(
                  'यदि आप व्यक्तिगत रूप से सूचीबद्ध नर्स या फिजियोथेरेपिस्ट स्लॉट देखना चाहते हैं, तो मेरी बुकिंग पृष्ठ से दोनों ट्रैक कर सकते हैं।',
                  'Track both shift-based Home-Care bookings and Marketplace appointments from the My Bookings page.'
                )}
              </li>
            </ul>

            <div style={{ marginTop: '1.25rem' }}>
              <GoogleMapEmbedCard
                query={
                  address.trim()
                    ? `${address.trim()}, ${city.trim()}, ${stateName.trim()} ${pincode.trim()}`
                    : `${city.trim() || 'Todabhim'}, ${stateName.trim() || 'Rajasthan'} ${pincode.trim() || '321611'}`
                }
                titleHi="होम-केयर सेवा पते का Google Map प्रिव्यू"
                titleEn="Home-Care Service Location Map Preview"
                height={250}
                zoom={14}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
