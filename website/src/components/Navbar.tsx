import React from 'react';
import { ADMIN_CONSOLE_URL } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import type { LanguageMode, ServiceRouteKey } from '../i18n/translations';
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
  | { page: 'MEDICAL_MEMORY' }
  | { page: 'MEDICAL_RECORDS' };

interface NavbarProps {
  currentRoute: AppPageRoute;
  onNavigate: (route: AppPageRoute) => void;
}

export const Navbar: React.FC<NavbarProps> = ({ currentRoute, onNavigate }) => {
  const { user, logout } = useAuth();
  const { language, setLanguage, t } = useLanguage();

  const cycleLanguage = () => {
    const order: LanguageMode[] = ['BILINGUAL', 'HI', 'EN'];
    const next = order[(order.indexOf(language) + 1) % order.length];
    setLanguage(next);
  };

  const languageLabel =
    language === 'BILINGUAL'
      ? 'द्विभाषी (हिन्दी + EN)'
      : language === 'HI'
        ? 'हिन्दी (Hindi)'
        : 'English (EN)';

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
              108 एम्बुलेंस (Ambulance)
            </a>
            <a href="tel:112" aria-label="Call 112 Emergency">
              112 आपातकाल (Emergency)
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
            aria-label="NityaAyu Healthcare Home"
          >
            <NityaAyuCrest size={46} />
            <div>
              <div className="brand-title">
                <span>NityaAyu Healthcare</span>
                <span style={{ color: 'var(--nitya-gold)' }}>• नित्यायु</span>
              </div>
              <div className="brand-subtitle">
                {t(
                  'टोडाभीम, राजस्थान (321611) • सत्यापित ग्रामीण स्वास्थ्य नेटवर्क',
                  'Todabhim, Rajasthan (321611) • Verified Healthcare Network'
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

            <button
              type="button"
              className={`nav-link-btn ${currentRoute.page === 'MY_BOOKINGS' ? 'active' : ''}`}
              onClick={() => onNavigate({ page: 'MY_BOOKINGS' })}
            >
              {t('मेरी बुकिंग', 'My Bookings')}
            </button>

            {user?.role === 'PATIENT' && (
              <button
                type="button"
                className={`nav-link-btn ${currentRoute.page === 'PATIENT_PROFILE' ? 'active' : ''}`}
                onClick={() => onNavigate({ page: 'PATIENT_PROFILE' })}
              >
                {t('मेरी प्रोफ़ाइल', 'My Profile')}
              </button>
            )}

            {user?.role === 'PATIENT' && (
              <button
                type="button"
                className={`nav-link-btn ${currentRoute.page === 'MEDICAL_MEMORY' ? 'active' : ''}`}
                onClick={() => onNavigate({ page: 'MEDICAL_MEMORY' })}
              >
                {t('मेडिकल हिस्ट्री', 'Medical History')}
              </button>
            )}

            {user?.role === 'PATIENT' && (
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
              className={`nav-link-btn ${currentRoute.page === 'PARTNER_ONBOARDING' ? 'active' : ''}`}
              onClick={() => onNavigate({ page: 'PARTNER_ONBOARDING' })}
            >
              {t('पार्टनर पोर्टल', 'Partners')}
            </button>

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
              title="Switch Language Mode (Bilingual / Hindi / English)"
            >
              {languageLabel}
            </button>

            {user ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <span
                  className="badge badge-gold"
                  style={{ padding: '0.35rem 0.75rem', fontSize: '0.8rem' }}
                >
                  {user.fullName} ({user.role})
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

            <a
              href={ADMIN_CONSOLE_URL}
              className="nav-link-btn"
              style={{ textDecoration: 'none', fontSize: '0.82rem' }}
              title="Existing Express Admin Console (/admin)"
            >
              Admin
            </a>
          </nav>
        </div>
      </header>
    </>
  );
};
