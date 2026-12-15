import React from 'react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import type { ServiceRouteKey } from '../i18n/translations';
import { NityaAyuCrest } from './NityaAyuCrest';

export type AppPageRoute =
  | { page: 'HOME' }
  | { page: 'AUTH'; initialMode?: 'LOGIN' | 'REGISTER' }
  | { page: 'SERVICE_BOOKING'; serviceKey: ServiceRouteKey }
  | { page: 'HOME_CARE' }
  | { page: 'MY_BOOKINGS' }
  | { page: 'PARTNER_ONBOARDING' }
  | { page: 'PRIVACY' }
  | { page: 'PATIENT_PROFILE' }
  | { page: 'MEDICAL_RECORDS' }
  | { page: 'CLINICAL_PRESCRIPTIONS' };

interface NavbarProps {
  currentRoute: AppPageRoute;
  onNavigate: (route: AppPageRoute) => void;
}

export const Navbar: React.FC<NavbarProps> = ({ currentRoute, onNavigate }) => {
  const { user, logout } = useAuth();
  const { language, setLanguage, t } = useLanguage();

  const cycleLanguage = () => setLanguage(language === 'HI' ? 'EN' : 'HI');

  const languageLabel = language === 'HI' ? 'English' : 'हिन्दी';
  const partnerRoles = new Set([
    'DOCTOR', 'LAB', 'STAFF_NURSE', 'CRITICAL_CARE_NURSE', 'ICU_NURSE',
    'GDA', 'PHYSIOTHERAPIST', 'PHLEBOTOMIST', 'PHARMACY', 'DELIVERY', 'HOSPITAL',
  ]);
  const isPatient = user?.role === 'PATIENT';
  const isPartner = Boolean(user && partnerRoles.has(user.role));
  const showPatientNavigation = !user || isPatient;

  return (
    <>
      <div className="emergency-strip" role="region" aria-label="Emergency Helpline Banner">
        <div className="emergency-strip-inner">
          <span>
            {t(
              'आपातकालीन चिकित्सा सहायता (टोडाभीम / राजस्थान): तुरंत 108 एम्बुलेंस या 112 पर कॉल करें',
              'Medical Emergency (Todabhim / Rajasthan): Call 108 Ambulance or 112 Immediately'
            )}
          </span>
          <div style={{ display: 'flex', gap: '1rem' }}>
            <a href="tel:108" aria-label="Call 108 Ambulance">
              {t('108 एम्बुलेंस', '108 Ambulance')}
            </a>
            <a href="tel:112" aria-label="Call 112 Emergency">
              {t('112 आपातकाल', '112 Emergency')}
            </a>
          </div>
        </div>
      </div>

      <header className="navbar">
        <div className="navbar-inner">
          <button
            type="button"
            className="brand-button"
            onClick={() => onNavigate({ page: 'HOME' })}
            aria-label="AYUVDWAR (आयुव्द्वार) — स्वास्थ्य सेवा, आपके द्वार"
          >
            <NityaAyuCrest size={46} />
            <div>
              <div className="brand-title">
                <span>AYUVDWAR</span>
                <span style={{ color: 'var(--ayuvdwar-primary)' }}>• आयुव्द्वार</span>
              </div>
              <div className="brand-subtitle">
                {t(
                  'स्वास्थ्य सेवा, आपके द्वार • NityaAyu.co.in',
                  'स्वास्थ्य सेवा, आपके द्वार • Healthcare at Your Doorstep'
                )}
              </div>
            </div>
          </button>

          <nav className="nav-links" aria-label="Primary Navigation">
            <button
              type="button"
              className={`nav-link-btn ${currentRoute.page === 'HOME' ? 'active' : ''}`}
              onClick={() => onNavigate({ page: 'HOME' })}
            >
              {t('मुखपृष्ठ', 'Home')}
            </button>

            {showPatientNavigation && (
              <>
                <button
                  type="button"
                  className={`nav-link-btn ${
                    currentRoute.page === 'SERVICE_BOOKING' && currentRoute.serviceKey === 'DOCTOR'
                      ? 'active'
                      : ''
                  }`}
                  onClick={() => onNavigate({ page: 'SERVICE_BOOKING', serviceKey: 'DOCTOR' })}
                >
                  {t('डॉक्टर', 'Doctors')}
                </button>
                <button
                  type="button"
                  className={`nav-link-btn ${
                    currentRoute.page === 'SERVICE_BOOKING' && currentRoute.serviceKey === 'LABORATORY'
                      ? 'active'
                      : ''
                  }`}
                  onClick={() => onNavigate({ page: 'SERVICE_BOOKING', serviceKey: 'LABORATORY' })}
                >
                  {t('लैब जांच', 'Lab Tests')}
                </button>
                <button
                  type="button"
                  className={`nav-link-btn ${currentRoute.page === 'HOME_CARE' ? 'active' : ''}`}
                  onClick={() => onNavigate({ page: 'HOME_CARE' })}
                >
                  {t('होम-केयर', 'Home Care')}
                </button>
                {isPatient && (
                  <button
                    type="button"
                    className={`nav-link-btn ${currentRoute.page === 'MY_BOOKINGS' ? 'active' : ''}`}
                    onClick={() => onNavigate({ page: 'MY_BOOKINGS' })}
                  >
                    {t('मेरी बुकिंग', 'My Bookings')}
                  </button>
                )}
              </>
            )}

            {(user?.role === 'PATIENT' || user?.role === 'DOCTOR') && (
              <button
                type="button"
                className={`nav-link-btn ${currentRoute.page === 'CLINICAL_PRESCRIPTIONS' ? 'active' : ''}`}
                onClick={() => onNavigate({ page: 'CLINICAL_PRESCRIPTIONS' })}
              >
                {t('डिजिटल पर्चियाँ', 'Digital prescriptions')}
              </button>
            )}

            {user?.role === 'PATIENT' && (
              <>
                {import.meta.env.VITE_ENABLE_MEDICAL_RECORDS !== 'false' && (
                  <button
                    type="button"
                    className={`nav-link-btn ${currentRoute.page === 'MEDICAL_RECORDS' ? 'active' : ''}`}
                    onClick={() => onNavigate({ page: 'MEDICAL_RECORDS' })}
                  >
                    {t('मेडिकल रिकॉर्ड', 'Medical Records')}
                  </button>
                )}
                <button
                  type="button"
                  className={`nav-link-btn ${currentRoute.page === 'PATIENT_PROFILE' ? 'active' : ''}`}
                  onClick={() => onNavigate({ page: 'PATIENT_PROFILE' })}
                >
                  {t('मेरी प्रोफ़ाइल', 'My Profile')}
                </button>
              </>
            )}

            {isPartner && (
              <button
                type="button"
                className={`nav-link-btn ${currentRoute.page === 'PARTNER_ONBOARDING' ? 'active' : ''}`}
                onClick={() => onNavigate({ page: 'PARTNER_ONBOARDING' })}
              >
                {t('पार्टनर पोर्टल', 'Partner Portal')}
              </button>
            )}

            <button
              type="button"
              className={`nav-link-btn ${currentRoute.page === 'PRIVACY' ? 'active' : ''}`}
              onClick={() => onNavigate({ page: 'PRIVACY' })}
            >
              {t('गोपनीयता', 'Privacy')}
            </button>

            <button
              type="button"
              className="lang-toggle-btn"
              onClick={cycleLanguage}
              title={t("भाषा बदलें", "Change language")}
            >
              {languageLabel}
            </button>

            {user ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <span
                  className="badge badge-gold"
                  style={{ padding: '0.35rem 0.75rem', fontSize: '0.8rem' }}
                >
                  {user.fullName} ({user.role === 'PATIENT' ? t('मरीज', 'Patient') : user.role})
                </span>
                <button
                  type="button"
                  className="nav-link-btn"
                  onClick={() => void logout()}
                  style={{ borderColor: 'rgba(255,255,255,0.4)' }}
                >
                  {t('लॉगआउट', 'Logout')}
                </button>
              </div>
            ) : (
              <button
                type="button"
                className={`nav-link-btn ${currentRoute.page === 'AUTH' ? 'active' : ''}`}
                onClick={() => onNavigate({ page: 'AUTH', initialMode: 'LOGIN' })}
                style={{
                  background: 'var(--nitya-gold)',
                  color: 'var(--nitya-text-primary)',
                  borderColor: 'var(--nitya-gold)',
                  fontWeight: 700,
                }}
              >
                {t('लॉगिन / पंजीकरण', 'Login / Register')}
              </button>
            )}

          </nav>
        </div>
      </header>
    </>
  );
};
