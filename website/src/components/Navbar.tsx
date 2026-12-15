import React, { useState } from 'react';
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
  | { page: 'MEDICAL_MEMORY' };

interface NavbarProps {
  currentRoute: AppPageRoute;
  onNavigate: (route: AppPageRoute) => void;
}

export const Navbar: React.FC<NavbarProps> = ({ currentRoute, onNavigate }) => {
  const { user, logout } = useAuth();
  const { language, setLanguage, t } = useLanguage();
  const [menuOpen, setMenuOpen] = useState(false);
  const [logoutError, setLogoutError] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const cycleLanguage = () => {
    const order: LanguageMode[] = ['BILINGUAL', 'HI', 'EN'];
    setLanguage(order[(order.indexOf(language) + 1) % order.length]);
  };
  const languageLabel = language === 'BILINGUAL' ? 'हिन्दी + EN' : language === 'HI' ? 'हिन्दी' : 'English';
  const handleLogout = async () => {
    setLogoutError(false);
    setIsLoggingOut(true);
    try {
      await logout();
      setMenuOpen(false);
    } catch {
      // Keep the visible session when the server could not confirm logout.
      setLogoutError(true);
    } finally {
      setIsLoggingOut(false);
    }
  };
  const navigate = (route: AppPageRoute) => {
    setMenuOpen(false);
    onNavigate(route);
  };
  const active = (page: AppPageRoute['page']) => currentRoute.page === page ? 'active' : '';
  const partnerRoles = new Set(['DOCTOR', 'LAB', 'PHLEBOTOMIST', 'PHARMACY', 'DELIVERY', 'STAFF_NURSE', 'CRITICAL_CARE_NURSE', 'ICU_NURSE', 'GDA', 'PHYSIOTHERAPIST', 'HOSPITAL']);
  const isPartner = Boolean(user && partnerRoles.has(user.role));
  const adminRoles = new Set(['SUPER_ADMIN', 'OPERATIONS_ADMIN', 'FINANCE_ADMIN', 'CLINICAL_ADMIN', 'SUPPORT_ADMIN']);
  const isAdmin = Boolean(user && adminRoles.has(user.role));
  const partnerPortalLabel = user?.role === 'DOCTOR'
    ? t('डॉक्टर पोर्टल', 'Doctor Portal')
    : user?.role === 'LAB'
      ? t('लैब पोर्टल', 'Lab Portal')
      : user?.role === 'PHLEBOTOMIST'
        ? t('सैंपल कलेक्शन', 'Sample Collection')
        : user?.role === 'PHARMACY'
          ? t('फार्मेसी पोर्टल', 'Pharmacy Portal')
          : user?.role === 'DELIVERY'
            ? t('डिलीवरी पोर्टल', 'Delivery Portal')
            : user?.role === 'HOSPITAL'
              ? t('अस्पताल पोर्टल', 'Hospital Portal')
              : t('होम-केयर पोर्टल', 'Home Care Portal');

  return (
    <>
      <div className="emergency-strip" role="region" aria-label="Emergency Helpline Banner">
        <div className="emergency-strip-inner">
          <span>{t('आपातकालीन सहायता: एम्बुलेंस 108 या आपातकाल 112 पर कॉल करें', 'Medical Emergency: Call Ambulance 108 or Emergency 112')}</span>
          <div className="emergency-links">
            <a href="tel:108">108 एम्बुलेंस</a>
            <a href="tel:112">112 आपातकाल</a>
          </div>
        </div>
      </div>
      <header className="navbar">
        <div className="navbar-inner">
          <button type="button" className="brand-button" onClick={() => navigate({ page: 'HOME' })} aria-label="AYUVDWAR Healthcare Home">
            <NityaAyuCrest size={46} />
            <span className="brand-copy">
              <span className="brand-title"><span>AYUVDWAR</span><span className="brand-hindi">• आयुव्द्वार</span></span>
              <span className="brand-subtitle">CARE WITH TRUST</span>
            </span>
          </button>
          <button type="button" className="menu-toggle" aria-label={menuOpen ? 'मेन्यू बंद करें' : 'मेन्यू खोलें'} aria-expanded={menuOpen} aria-controls="primary-navigation" onClick={() => setMenuOpen(v => !v)}>
            <span></span><span></span><span></span>
            <span className="menu-toggle-label">{menuOpen ? 'बंद करें' : 'मेन्यू'}</span>
          </button>
          <nav id="primary-navigation" className={`nav-links ${menuOpen ? 'nav-links-open' : ''}`} aria-label="Primary Navigation">
            <button type="button" className={`nav-link-btn ${active('HOME')}`} onClick={() => navigate({ page: 'HOME' })}>{t('मुखपृष्ठ', 'Home')}</button>
            {!isPartner && !isAdmin && (
              <>
                <button type="button" className={`nav-link-btn ${currentRoute.page === 'SERVICE_BOOKING' && currentRoute.serviceKey === 'DOCTOR' ? 'active' : ''}`} onClick={() => navigate({ page: 'SERVICE_BOOKING', serviceKey: 'DOCTOR' })}>{t('डॉक्टर', 'Doctors')}</button>
                <button type="button" className={`nav-link-btn ${currentRoute.page === 'SERVICE_BOOKING' && currentRoute.serviceKey === 'LABORATORY' ? 'active' : ''}`} onClick={() => navigate({ page: 'SERVICE_BOOKING', serviceKey: 'LABORATORY' })}>{t('लैब जांच', 'Lab Tests')}</button>
                <button type="button" className={`nav-link-btn ${active('HOME_CARE')}`} onClick={() => navigate({ page: 'HOME_CARE' })}>{t('होम-केयर', 'Home Care')}</button>
                <button type="button" className={`nav-link-btn ${active('MY_BOOKINGS')}`} onClick={() => navigate({ page: 'MY_BOOKINGS' })}>{t('मेरी बुकिंग', 'My Bookings')}</button>
              </>
            )}
            {user?.role === 'PATIENT' && <button type="button" className={`nav-link-btn ${active('PATIENT_PROFILE')}`} onClick={() => navigate({ page: 'PATIENT_PROFILE' })}>{t('मेरी प्रोफ़ाइल', 'My Profile')}</button>}
            {user?.role === 'PATIENT' && <button type="button" className={`nav-link-btn ${active('MEDICAL_MEMORY')}`} onClick={() => navigate({ page: 'MEDICAL_MEMORY' })}>{t('मेडिकल हिस्ट्री', 'Medical History')}</button>}
            {isPartner && <button type="button" className={`nav-link-btn ${active('PARTNER_ONBOARDING')}`} onClick={() => navigate({ page: 'PARTNER_ONBOARDING' })}>{partnerPortalLabel}</button>}
            {isAdmin && <a className="nav-link-btn" href={ADMIN_CONSOLE_URL}>{t('एडमिन कंसोल', 'Admin Console')}</a>}
            <button type="button" className={`nav-link-btn ${active('PRIVACY')}`} onClick={() => navigate({ page: 'PRIVACY' })}>{t('गोपनीयता', 'Privacy')}</button>
            <button type="button" className="lang-toggle-btn" onClick={cycleLanguage} title="Switch language">{languageLabel}</button>
            {logoutError && <div className="alert alert-error" role="alert">{t('लॉगआउट पूरा नहीं हो सका। इंटरनेट जाँचकर पुनः प्रयास करें।', 'Could not confirm sign out. Check your connection and try again.')}</div>}
            {user ? <div className="nav-user-actions"><span className="badge badge-gold nav-user-badge">{user.fullName} ({user.role})</span><button type="button" className="nav-link-btn" onClick={() => void handleLogout()} disabled={isLoggingOut}>{isLoggingOut ? t('कृपया प्रतीक्षा करें…', 'Please wait…') : t('लॉगआउट', 'Logout')}</button></div> :
              <button type="button" className={`nav-link-btn nav-login ${active('AUTH')}`} onClick={() => navigate({ page: 'AUTH', initialMode: 'LOGIN' })}>{t('लॉगिन / पंजीकरण', 'Login / Register')}</button>}
          </nav>
        </div>
      </header>
    </>
  );
};
