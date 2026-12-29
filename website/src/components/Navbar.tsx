import React, { useRef, useState } from 'react';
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
  | { page: 'MEDICAL_RECORDS' };

interface NavbarProps {
  currentRoute: AppPageRoute;
  onNavigate: (route: AppPageRoute) => void;
}

export const Navbar: React.FC<NavbarProps> = ({ currentRoute, onNavigate }) => {
  const { user, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuToggleRef = useRef<HTMLButtonElement>(null);
  const { language, setLanguage, t } = useLanguage();

  const cycleLanguage = () => setLanguage(language === 'HI' ? 'EN' : 'HI');

  const languageLabel = language === 'HI' ? 'English' : 'हिन्दी';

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

      <style>{`
        .ayuvdwar-menu-toggle { display: none; }
        .ayuvdwar-nav-panel { min-width: 0; }
        @media (max-width: 900px) {
          .navbar-inner { position: relative; flex-wrap: wrap; }
          .ayuvdwar-menu-toggle { display: inline-flex; align-items: center; justify-content: center; gap: .5rem; min-height: 44px; padding: .55rem .9rem; border: 1px solid #087A55; border-radius: 999px; background: #E9F3ED; color: #064B38; font: inherit; font-weight: 750; cursor: pointer; }
          .ayuvdwar-nav-panel { display: none; flex: 1 0 100%; width: 100%; max-height: min(70vh, 560px); overflow-y: auto; padding: .75rem; border: 1px solid #d4e4dc; border-radius: 16px; background: linear-gradient(135deg, #064B38 0%, #096B56 100%); box-shadow: 0 12px 28px rgba(6,75,56,.24); }
          .ayuvdwar-nav-panel.is-open { display: block; }
          .nav-links { display: flex; flex-direction: column; align-items: stretch; gap: .55rem; }
          .nav-links > button, .nav-links > div { width: 100%; }
          .nav-links .nav-link-btn, .nav-links .lang-toggle-btn { width: 100%; justify-content: flex-start; min-height: 46px; }
          .nav-links > div > .badge { max-width: 100%; white-space: normal; }
          .nav-links > div { flex-wrap: wrap; }
        }
        @media (max-width: 520px) {
          .brand-button { max-width: calc(100% - 112px); gap: .55rem; }
          .brand-button svg { flex: 0 0 auto; }
          .brand-title { flex-wrap: wrap; gap: .25rem .4rem; font-size: 1rem; }
          .brand-subtitle { font-size: .7rem; }
          .emergency-strip-inner { align-items: flex-start; }
          .emergency-strip-inner > div { flex-wrap: wrap; gap: .5rem !important; }
        }
        .ayuvdwar-menu-toggle:focus-visible, .nav-links button:focus-visible, .emergency-strip a:focus-visible, .brand-button:focus-visible { outline: 3px solid #D7B66D; outline-offset: 3px; }
        @media (prefers-reduced-motion: reduce) { .ayuvdwar-nav-panel, .nav-links button { transition: none !important; } }
      `}</style>
      <header className="navbar">
        <div className="navbar-inner">
          <button
            type="button"
            className="brand-button"
            onClick={() => { setMenuOpen(false); onNavigate({ page: 'HOME' }); }}
            aria-label="AYUVDWAR (आयुव्द्वार) — स्वास्थ्य सेवा, आपके द्वार"
          >
            <NityaAyuCrest size={46} />
            <div>
              <div className="brand-title">
                <span>AYUVDWAR</span>
                <span style={{ color: 'var(--nitya-gold)' }}>• आयुव्द्वार</span>
              </div>
              <div className="brand-subtitle">
                {t(
                  'स्वास्थ्य सेवा, आपके द्वार',
                  'स्वास्थ्य सेवा, आपके द्वार • Healthcare at Your Doorstep'
                )}
              </div>
            </div>
          </button>

          <button ref={menuToggleRef} type="button" className="ayuvdwar-menu-toggle" aria-expanded={menuOpen} aria-controls="ayuvdwar-primary-navigation" aria-label={menuOpen ? t('मेन्यू बंद करें', 'Close menu') : t('मेन्यू खोलें', 'Open menu')} onClick={() => setMenuOpen((open) => !open)}><span aria-hidden="true">{menuOpen ? '✕' : '☰'}</span>{menuOpen ? t('बंद करें', 'Close') : t('मेन्यू', 'Menu')}</button>
          <div id="ayuvdwar-primary-navigation" className={`ayuvdwar-nav-panel ${menuOpen ? 'is-open' : ''}`} onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); setMenuOpen(false); menuToggleRef.current?.focus(); } }}>
          <nav className="nav-links" aria-label="Primary Navigation" onClick={() => { if (menuOpen) menuToggleRef.current?.focus(); setMenuOpen(false); }}>
            <button
              type="button"
              className={`nav-link-btn ${currentRoute.page === 'HOME' ? 'active' : ''}`}
              aria-current={currentRoute.page === 'HOME' ? 'page' : undefined}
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
              aria-current={currentRoute.page === 'SERVICE_BOOKING' && currentRoute.serviceKey === 'DOCTOR' ? 'page' : undefined}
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
              aria-current={currentRoute.page === 'SERVICE_BOOKING' && currentRoute.serviceKey === 'LABORATORY' ? 'page' : undefined}
              onClick={() => onNavigate({ page: 'SERVICE_BOOKING', serviceKey: 'LABORATORY' })}
            >
              {t('लैब जांच', 'Lab Tests')}
            </button>

            <button
              type="button"
              className={`nav-link-btn ${currentRoute.page === 'HOME_CARE' ? 'active' : ''}`}
              aria-current={currentRoute.page === 'HOME_CARE' ? 'page' : undefined}
              onClick={() => onNavigate({ page: 'HOME_CARE' })}
            >
              {t('होम-केयर', 'Home Care')}
            </button>

            <button
              type="button"
              className={`nav-link-btn ${currentRoute.page === 'MY_BOOKINGS' ? 'active' : ''}`}
              aria-current={currentRoute.page === 'MY_BOOKINGS' ? 'page' : undefined}
              onClick={() => onNavigate({ page: 'MY_BOOKINGS' })}
            >
              {t('मेरी बुकिंग', 'My Bookings')}
            </button>

            {user?.role === 'PATIENT' && (
              <>
                {import.meta.env.VITE_ENABLE_MEDICAL_RECORDS !== 'false' && (
                  <button
                    type="button"
                    className={`nav-link-btn ${currentRoute.page === 'MEDICAL_RECORDS' ? 'active' : ''}`}
                    aria-current={currentRoute.page === 'MEDICAL_RECORDS' ? 'page' : undefined}
                    onClick={() => onNavigate({ page: 'MEDICAL_RECORDS' })}
                  >
                    {t('मेडिकल रिकॉर्ड', 'Medical Records')}
                  </button>
                )}
                <button
                  type="button"
                  className={`nav-link-btn ${currentRoute.page === 'PATIENT_PROFILE' ? 'active' : ''}`}
                  aria-current={currentRoute.page === 'PATIENT_PROFILE' ? 'page' : undefined}
                  onClick={() => onNavigate({ page: 'PATIENT_PROFILE' })}
                >
                  {t('मेरी प्रोफ़ाइल', 'My Profile')}
                </button>
              </>
            )}

            {(!user || !['PATIENT', 'SUPER_ADMIN', 'OPERATIONS_ADMIN', 'FINANCE_ADMIN', 'CLINICAL_ADMIN', 'SUPPORT_ADMIN'].includes(user.role)) && (
              <button
                type="button"
                className={`nav-link-btn ${currentRoute.page === 'PARTNER_ONBOARDING' ? 'active' : ''}`}
                aria-current={currentRoute.page === 'PARTNER_ONBOARDING' ? 'page' : undefined}
                onClick={() => onNavigate({ page: 'PARTNER_ONBOARDING' })}
              >
                {t('पार्टनर पोर्टल', 'Partner Portal')}
              </button>
            )}

            <button
              type="button"
              className={`nav-link-btn ${currentRoute.page === 'PRIVACY' ? 'active' : ''}`}
              aria-current={currentRoute.page === 'PRIVACY' ? 'page' : undefined}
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
                aria-current={currentRoute.page === 'AUTH' ? 'page' : undefined}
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
        </div>
      </header>
    </>
  );
};
