import React, { useState } from 'react';
import { ApiClientError } from '../api/client';
import type { UserRole } from '../api/types';
import type { AppPageRoute } from '../components/Navbar';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';

interface AuthPageProps {
  initialMode?: 'LOGIN' | 'REGISTER';
  onNavigate: (route: AppPageRoute) => void;
}

const INDIAN_MOBILE_REGEX = /^[6-9][0-9]{9}$/;

export const AuthPage: React.FC<AuthPageProps> = ({
  initialMode = 'LOGIN',
  onNavigate,
}) => {
  const { login, register, user, logout } = useAuth();
  const { t } = useLanguage();

  const [mode, setMode] = useState<'LOGIN' | 'REGISTER'>(initialMode);
  const [fullName, setFullName] = useState('');
  const [mobile, setMobile] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('PATIENT');
  const [acceptedPrivacyNotice, setAcceptedPrivacyNotice] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const validateForm = (): string | null => {
    const cleanMobile = mobile.trim();
    if (!INDIAN_MOBILE_REGEX.test(cleanMobile)) {
      return t(
        'कृपया 6, 7, 8 या 9 से शुरू होने वाला वैध 10-अंकीय भारतीय मोबाइल नंबर दर्ज करें।',
        'Please enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.'
      );
    }
    if (mode === 'REGISTER') {
      if (role === 'PATIENT' && postalCode.trim() !== '321611') {
        return t(
          'फिलहाल नित्यायु केवल Todabhim क्षेत्र में उपलब्ध है। सही पिन कोड 321611 दर्ज करें।',
          'NityaAyu is currently available only in Todabhim. Enter the valid PIN code 321611.'
        );
      }
      if (fullName.trim().length < 2) {
        return t(
          'कृपया अपना पूरा नाम दर्ज करें (कम से कम 2 अक्षर)।',
          'Please enter your full name (at least 2 characters).'
        );
      }
      if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
        return t(
          'पासवर्ड कम से कम 8 अक्षरों का होना चाहिए और उसमें कम से कम एक अक्षर और एक अंक होना चाहिए।',
          'Password must be at least 8 characters long and contain at least one letter and one number.'
        );
      }
      if (!acceptedPrivacyNotice) {
        return t(
          'पंजीकरण के लिए DPDP 2023 गोपनीयता सूचना स्वीकार करना आवश्यक है।',
          'Please acknowledge the DPDP 2023 privacy notice to register.'
        );
      }
    } else if (password.length < 1) {
      return t('कृपया अपना पासवर्ड दर्ज करें।', 'Please enter your password.');
    }
    return null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const validationError = validateForm();
    if (validationError) {
      setErrorMsg(validationError);
      return;
    }

    setIsSubmitting(true);
    try {
      if (mode === 'LOGIN') {
        const loggedInUser = await login(mobile.trim(), password);
        setSuccessMsg(
          t(
            `स्वागत है, ${loggedInUser.fullName}! आपका सुरक्षित सत्र सक्रिय हो गया है।`,
            `Welcome back, ${loggedInUser.fullName}! Your secure session is active.`
          )
        );
        if (loggedInUser.role === 'PATIENT') {
          onNavigate({ page: 'HOME' });
        } else {
          onNavigate({ page: 'PARTNER_ONBOARDING' });
        }
      } else {
        const registeredUser = await register({
          fullName: fullName.trim(),
          mobile: mobile.trim(),
          password,
          role,
          postalCode: role === 'PATIENT' ? postalCode.trim() : undefined,
        });
        setSuccessMsg(
          t(
            `पंजीकरण सफल! स्वागत है, ${registeredUser.fullName}।`,
            `Registration successful! Welcome, ${registeredUser.fullName}.`
          )
        );
        if (registeredUser.role === 'PATIENT') {
          onNavigate({ page: 'HOME' });
        } else {
          onNavigate({ page: 'PARTNER_ONBOARDING' });
        }
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg(
          t(
            'प्रमाणीकरण के दौरान त्रुटि हुई। कृपया पुनः प्रयास करें।',
            'An error occurred during authentication. Please try again.'
          )
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  if (user) {
    return (
      <div className="card" style={{ maxWidth: 620, margin: '0 auto' }}>
        <span className="badge badge-verified" style={{ alignSelf: 'flex-start', marginBottom: '0.75rem' }}>
          ✓ {t('सक्रिय सुरक्षित सत्र (In-Memory Authenticated Session)', 'Active Secure Session')}
        </span>
        <h2>{t('आप पहले से लॉगिन हैं', 'You Are Signed In')}</h2>
        <p style={{ color: 'var(--nitya-text-secondary)' }}>
          <strong>{t('नाम / Name:', 'Name:')}</strong> {user.fullName}
          <br />
          <strong>{t('मोबाइल / Mobile:', 'Mobile:')}</strong> {user.mobile}
          <br />
          <strong>{t('भूमिका / Role:', 'Role:')}</strong> {user.role}
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', marginTop: '1rem' }}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onNavigate({ page: 'MY_BOOKINGS' })}
          >
            {t('मेरी बुकिंग देखें', 'View My Bookings')}
          </button>
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => onNavigate({ page: 'HOME' })}
          >
            {t('मुखपृष्ठ पर जाएं', 'Go to Homepage')}
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => void logout()}
          >
            {t('लॉगआउट करें', 'Sign Out')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 560, margin: '0 auto' }}>
      <div className="page-toolbar">
        <button
          type="button"
          className="btn btn-outline"
          onClick={() => onNavigate({ page: 'HOME' })}
        >
          ← {t('मुखपृष्ठ पर वापस जाएं', 'Back to Home')}
        </button>
        <span className="badge badge-gold">
          {t('सुरक्षित मेमोरी सत्र (Zero localStorage)', 'Volatile Memory Auth')}
        </span>
      </div>

      <div className="card">
        <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1.5rem' }}>
          <button
            type="button"
            className={`btn ${mode === 'LOGIN' ? 'btn-primary' : 'btn-outline'}`}
            style={{ flex: 1 }}
            onClick={() => {
              setMode('LOGIN');
              setErrorMsg(null);
            }}
          >
            {t('लॉगिन (Sign In)', 'Sign In')}
          </button>
          <button
            type="button"
            className={`btn ${mode === 'REGISTER' ? 'btn-primary' : 'btn-outline'}`}
            style={{ flex: 1 }}
            onClick={() => {
              setMode('REGISTER');
              setErrorMsg(null);
            }}
          >
            {t('नया पंजीकरण (Register)', 'Register')}
          </button>
        </div>

        <h1 style={{ fontSize: '1.45rem', marginBottom: '0.35rem' }}>
          {mode === 'LOGIN'
            ? t('अपने आयुव्द्वार खाते में लॉगिन करें', 'Sign In to Your AYUVDWAR Account')
            : t('नया रोगी या पार्टनर खाता बनाएं', 'Create a Patient or Partner Account')}
        </h1>
        <p style={{ color: 'var(--nitya-text-secondary)', fontSize: '0.92rem', marginBottom: '1.25rem' }}>
          {t(
            'आपका Access Token केवल अस्थायी सुरक्षित मेमोरी में रहता है। इसे localStorage, sessionStorage या IndexedDB में सहेजा नहीं जाता।',
            'Your access token stays only in temporary in-memory session state. It is never saved in localStorage, sessionStorage, or IndexedDB.'
          )}
        </p>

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

        <form onSubmit={handleSubmit} noValidate>
          {mode === 'REGISTER' && (
            <>
              <div className="form-group">
                <label htmlFor="auth-fullname" className="form-label">
                  {t('पूरा नाम (Full Name) *', 'Full Name *')}
                </label>
                <input
                  id="auth-fullname"
                  type="text"
                  className="form-input"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder={t('उदा. रामेश्वर मीणा / डॉ. कविता शर्मा', 'e.g. Rameshwar Meena / Dr. Kavita Sharma')}
                  required
                />
              </div>

              {role === 'PATIENT' && (
                <div className="form-group">
                  <label htmlFor="auth-postal-code" className="form-label">
                    {t('पोस्टल कोड / पिन कोड *', 'Postal Code / PIN Code *')}
                  </label>
                  <input
                    id="auth-postal-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="postal-code"
                    maxLength={6}
                    className="form-input"
                    value={postalCode}
                    onChange={(e) => setPostalCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
                    placeholder="321611"
                    required
                  />
                  <small>{t('फिलहाल केवल Todabhim का पिन कोड 321611 स्वीकार है।', 'Only Todabhim PIN code 321611 is currently accepted.')}</small>
                </div>
              )}

              <div className="form-group">
                <label htmlFor="auth-role" className="form-label">
                  {t('खाता प्रकार (Account Type) *', 'Account Role *')}
                </label>
                <select
                  id="auth-role"
                  className="form-select"
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                >
                  <option value="PATIENT">
                    {t('रोगी / परिवार सदस्य (PATIENT)', 'Patient / Family Member (PATIENT)')}
                  </option>
                  <option value="DOCTOR">
                    {t('पंजीकृत चिकित्सक (DOCTOR Partner)', 'Registered Doctor (DOCTOR Partner)')}
                  </option>
                  <option value="LAB">
                    {t('पैथोलॉजी लैब (LAB Partner)', 'Diagnostic Laboratory (LAB Partner)')}
                  </option>
                  <option value="PHLEBOTOMIST">
                    {t('सैंपल कलेक्शन फ्लेबोटोमिस्ट (PHLEBOTOMIST)', 'Phlebotomist (Sample Collection)')}
                  </option>
                  <option value="PHARMACY">
                    {t('लाइसेंस प्राप्त फार्मेसी (PHARMACY)', 'Licensed Pharmacy (PHARMACY)')}
                  </option>
                  <option value="STAFF_NURSE">
                    {t('स्टाफ नर्स (STAFF_NURSE)', 'Registered Staff Nurse (STAFF_NURSE)')}
                  </option>
                  <option value="GDA">
                    {t('GDA केयरगिवर (GDA)', 'General Duty Assistant (GDA)')}
                  </option>
                  <option value="CRITICAL_CARE_NURSE">
                    {t('क्रिटिकल केयर नर्स (CRITICAL_CARE_NURSE)', 'Critical Care Nurse')}
                  </option>
                  <option value="ICU_NURSE">
                    {t('आईसीयू नर्स (ICU_NURSE)', 'ICU Nurse')}
                  </option>
                  <option value="PHYSIOTHERAPIST">
                    {t('फिजियोथेरेपिस्ट (PHYSIOTHERAPIST)', 'Physiotherapist')}
                  </option>
                  <option value="DELIVERY">
                    {t('डिलीवरी पार्टनर (DELIVERY)', 'Delivery Partner')}
                  </option>
                  <option value="HOSPITAL">
                    {t('अस्पताल / नर्सिंग होम (HOSPITAL)', 'Hospital / Nursing Home')}
                  </option>
                </select>
              </div>
            </>
          )}

          <div className="form-group">
            <label htmlFor="auth-mobile" className="form-label">
              {t('10-अंकीय मोबाइल नंबर (Mobile Number) *', '10-Digit Indian Mobile Number *')}
            </label>
            <input
              id="auth-mobile"
              type="tel"
              inputMode="numeric"
              maxLength={10}
              className="form-input"
              value={mobile}
              onChange={(e) => setMobile(e.target.value.replace(/[^0-9]/g, ''))}
              placeholder="9876543210"
              required
            />
          </div>

          <div className="form-group">
            <label htmlFor="auth-password" className="form-label">
              {t('पासवर्ड (Password) *', 'Password *')}
            </label>
            <input
              id="auth-password"
              type="password"
              className="form-input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={
                mode === 'REGISTER'
                  ? t('कम से कम 8 अक्षर (अक्षर + अंक)', 'Min 8 chars (letter + number)')
                  : '••••••••'
              }
              required
            />
          </div>

          {mode === 'REGISTER' && (
            <div className="form-group" style={{ display: 'flex', alignItems: 'flex-start', gap: '0.6rem' }}>
              <input
                id="auth-dpdp-consent"
                type="checkbox"
                checked={acceptedPrivacyNotice}
                onChange={(e) => setAcceptedPrivacyNotice(e.target.checked)}
                style={{ width: 20, height: 20, marginTop: 4 }}
              />
              <label htmlFor="auth-dpdp-consent" style={{ fontSize: '0.88rem', color: 'var(--nitya-text-secondary)' }}>
                {t(
                  'मैं डिजिटल व्यक्तिगत डेटा संरक्षण अधिनियम (DPDP Act 2023) के अंतर्गत स्वास्थ्य सेवा प्रसंस्करण हेतु आयुव्द्वार की गोपनीयता नीति से सहमत हूँ।',
                  'I acknowledge AYUVDWAR’s Privacy Policy under the Digital Personal Data Protection Act (DPDP 2023) for clinical service delivery.'
                )}
              </label>
            </div>
          )}

          <button
            type="submit"
            className="btn btn-primary"
            style={{ width: '100%', marginTop: '0.5rem' }}
            disabled={isSubmitting}
          >
            {isSubmitting
              ? t('कृपया प्रतीक्षा करें...', 'Processing...')
              : mode === 'LOGIN'
                ? t('सुरक्षित लॉगिन करें', 'Sign In Securely')
                : t('खाता पंजीकृत करें', 'Create Account')}
          </button>
        </form>
      </div>
    </div>
  );
};
