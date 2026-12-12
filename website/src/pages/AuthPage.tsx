import React, { useState } from 'react';
import { ApiClientError } from '../api/client';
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
  const [password, setPassword] = useState('');
  const [acceptedPrivacyNotice, setAcceptedPrivacyNotice] = useState(false);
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
          role: 'PATIENT',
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
          {user.role !== 'PATIENT' ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onNavigate({ page: 'PARTNER_ONBOARDING' })}
            >
              {t('पार्टनर डैशबोर्ड खोलें', 'Open Partner Dashboard')}
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onNavigate({ page: 'MY_BOOKINGS' })}
            >
              {t('मेरी बुकिंग देखें', 'View My Bookings')}
            </button>
          )}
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
            : t('नया रोगी खाता बनाएं', 'Create a Patient Account')}
        </h1>
        <p style={{ color: 'var(--nitya-text-secondary)', fontSize: '0.92rem', marginBottom: '1.25rem' }}>
          {t(
            'आपका Access Token केवल अस्थायी सुरक्षित मेमोरी में रहता है। इसे localStorage, sessionStorage या IndexedDB में सहेजा नहीं जाता।',
            'Your access token stays only in temporary in-memory session state. It is never saved in localStorage, sessionStorage, or IndexedDB.'
          )}
        </p>

        {mode === 'REGISTER' && (
          <p className="section-note" role="note">
            {t(
              'पार्टनर खाते सार्वजनिक रूप से नहीं बनाए जाते। डॉक्टर, लैब, नर्स, फार्मेसी और अन्य सेवा प्रदाताओं के खाते AYUVDWAR Super Admin द्वारा बनाए और सत्यापित किए जाते हैं।',
              'Partner accounts are not created through public sign-up. Doctor, lab, nursing, pharmacy and other provider accounts are created and verified by the AYUVDWAR Super Admin.'
            )}
          </p>
        )}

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
                  'मैंने आयुव्द्वार की सेवा की शर्तें पढ़ ली हैं और DPDP 2023 गोपनीयता सूचना को समझ लिया है। यह वैकल्पिक स्वास्थ्य-डेटा साझाकरण की सहमति नहीं है।',
                  'I confirm that I have read AYUVDWAR’s Terms & Conditions and acknowledge its DPDP 2023 Privacy Notice. This is not optional health-data sharing consent.'
                )}
              </label>
              <button
                type="button"
                className="btn btn-outline"
                style={{ marginTop: '0.5rem', fontSize: '0.82rem' }}
                onClick={() => onNavigate({ page: 'PRIVACY' })}
              >
                {t('सेवा की शर्तें और गोपनीयता नीति पढ़ें', 'Read Terms & Conditions and Privacy Policy')}
              </button>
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

          {mode === 'LOGIN' && (
            <details style={{ marginTop: '0.85rem', fontSize: '0.85rem', color: 'var(--nitya-text-secondary)' }}>
              <summary style={{ cursor: 'pointer', fontWeight: 600, color: 'var(--nitya-deep-emerald)' }}>
                {t('पासवर्ड भूल गए? (Forgot Password?)', 'Forgot Password?')}
              </summary>
              <p style={{ marginTop: '0.45rem', marginBottom: 0 }}>
                {t(
                  'खाते की सुरक्षा के लिए पासवर्ड रीसेट केवल AYUVDWAR एडमिन सत्यापन के बाद किया जाता है। अपने पंजीकृत 10-अंकीय मोबाइल नंबर के साथ AYUVDWAR सहायता टीम से संपर्क करें; नया अस्थायी पासवर्ड मिलने के बाद आप अपनी प्रोफ़ाइल से पासवर्ड बदल सकते हैं।',
                  'For account security, password resets are performed via audited AYUVDWAR Admin verification. Contact AYUVDWAR Support with your registered 10-digit mobile number; once reset, sign in and update your password in your profile.'
                )}
              </p>
            </details>
          )}
        </form>
      </div>
    </div>
  );
};
