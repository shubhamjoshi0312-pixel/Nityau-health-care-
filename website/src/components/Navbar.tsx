import React, { useCallback, useEffect, useState } from 'react';
import { patientNotificationsApi, type PatientNotificationRecord } from '../api/patientNotifications.api';
import { partnerApi } from '../api/partner.api';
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
  | { page: 'MY_BOOKINGS'; bookingId?: string }
  | { page: 'PARTNER_ONBOARDING'; bookingId?: string }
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
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState<PatientNotificationRecord[]>([]);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const canReceiveNotifications = Boolean(user && (user.role === 'PATIENT' || ['DOCTOR', 'LAB', 'PHLEBOTOMIST', 'PHARMACY', 'DELIVERY', 'STAFF_NURSE', 'CRITICAL_CARE_NURSE', 'ICU_NURSE', 'GDA', 'PHYSIOTHERAPIST', 'HOSPITAL'].includes(user.role)));
  const loadNotifications = useCallback(async () => {
    if (!user || !canReceiveNotifications) return;
    setNotificationsLoading(true);
    try {
      const inbox = user.role === 'PATIENT' ? await patientNotificationsApi.list(20) : await partnerApi.listNotifications(20);
      setNotifications(inbox.items);
      setUnreadNotifications(inbox.unreadCount);
    } catch { /* Keep the portal usable if alerts are temporarily unavailable. */ }
    finally { setNotificationsLoading(false); }
  }, [user, canReceiveNotifications]);
  useEffect(() => {
    void loadNotifications();
    if (!canReceiveNotifications) return;
    const refreshTimer = window.setInterval(() => { void loadNotifications(); }, 60_000);
    return () => window.clearInterval(refreshTimer);
  }, [loadNotifications, canReceiveNotifications]);
  const markNotificationRead = async (item: PatientNotificationRecord) => {
    if (!user) return;
    try {
      if (user.role === 'PATIENT') await patientNotificationsApi.markRead(item.id);
      else await partnerApi.markNotificationRead(item.id);
      setNotifications((current) => current.map((notification) => notification.id === item.id ? { ...notification, readAt: new Date().toISOString() } : notification));
      setUnreadNotifications((count) => Math.max(0, count - (item.readAt ? 0 : 1)));
    } catch { /* Keep unread until server confirms. */ }
  };

  const markAllNotificationsRead = async () => {
    if (!user || unreadNotifications === 0) return;
    try {
      if (user.role === 'PATIENT') await patientNotificationsApi.markAllRead();
      else await partnerApi.markAllNotificationsRead();
      const readAt = new Date().toISOString();
      setNotifications((current) => current.map((item) => ({ ...item, readAt: item.readAt || readAt })));
      setUnreadNotifications(0);
    } catch { /* Keep unread state until the server confirms. */ }
  };

  const openNotification = async (item: PatientNotificationRecord) => {
    await markNotificationRead(item);
    setNotificationsOpen(false);
    if (user?.role === 'PATIENT') navigate({ page: 'MY_BOOKINGS', bookingId: item.targetType === 'MARKETPLACE_BOOKING' ? item.targetId || undefined : undefined });
    else if (user && partnerRoles.has(user.role)) navigate({ page: 'PARTNER_ONBOARDING', bookingId: item.targetType === 'MARKETPLACE_BOOKING' ? item.targetId || undefined : undefined });
  };

  const cycleLanguage = () => {
    const order: LanguageMode[] = ['BILINGUAL', 'HI', 'EN'];
    setLanguage(order[(order.indexOf(language) + 1) % order.length]);
  };
  const languageLabel = language === 'BILINGUAL' ? 'हिन्दी + EN' : language === 'HI' ? 'हिन्दी' : 'English';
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
          {user && canReceiveNotifications && (
            <div style={{ position: 'relative', marginLeft: 'auto' }}>
              <button type="button" className="nav-link-btn" aria-label={t('सूचनाएँ', 'Notifications')} aria-expanded={notificationsOpen} onClick={() => { const next = !notificationsOpen; setNotificationsOpen(next); if (next) void loadNotifications(); }} style={{ position: 'relative', minWidth: 44 }}>
                <span aria-hidden="true">🔔</span> {t('सूचनाएँ', 'Alerts')}
                {unreadNotifications > 0 && <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: 18, height: 18, padding: '0 4px', borderRadius: 999, background: '#c93b3b', color: '#fff', fontSize: 11, fontWeight: 700 }}>{unreadNotifications > 99 ? '99+' : unreadNotifications}</span>}
              </button>
              {notificationsOpen && <div role="region" aria-label={t('आपकी सूचनाएँ', 'Your notifications')} style={{ position: 'absolute', right: 0, top: 'calc(100% + 8px)', zIndex: 1000, width: 'min(92vw, 360px)', maxHeight: 420, overflowY: 'auto', background: '#fff', color: '#17352d', border: '1px solid var(--nitya-border)', borderRadius: 12, boxShadow: '0 12px 32px rgba(0,0,0,.16)', padding: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}><strong>{t('आपकी सूचनाएँ', 'Your notifications')}</strong><div style={{ display: 'flex', gap: 6 }}><button type="button" className="btn btn-outline" onClick={() => void markAllNotificationsRead()} disabled={notificationsLoading || unreadNotifications === 0}>{t('सभी पढ़ें', 'Mark all read')}</button><button type="button" className="btn btn-outline" onClick={() => void loadNotifications()} disabled={notificationsLoading}>{t('रीफ्रेश', 'Refresh')}</button></div></div>
                {notificationsLoading && <p>{t('सूचनाएँ लोड हो रही हैं…', 'Loading notifications…')}</p>}
                {!notificationsLoading && notifications.length === 0 && <p>{t('अभी कोई नई सूचना नहीं है।', 'No notifications yet.')}</p>}
                {notifications.map((item) => <div key={item.id} style={{ padding: '10px 4px', borderTop: '1px solid var(--nitya-border)', background: item.readAt ? 'transparent' : '#f0f7f2' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><strong>{language === 'EN' ? item.titleEn : item.titleHi}</strong>{!item.readAt && <span className="badge badge-gold">{t('नई', 'New')}</span>}</div>
                  <p style={{ margin: '4px 0', fontSize: '.9rem' }}>{language === 'EN' ? item.bodyEn : item.bodyHi}</p>
                  {item.targetType === 'MARKETPLACE_BOOKING' && <button type="button" className="nav-link-btn" onClick={() => void openNotification(item)}>{t('बुकिंग देखें', 'View booking')}</button>}
                  {!item.readAt && <button type="button" className="nav-link-btn" onClick={() => void markNotificationRead(item)}>{t('पढ़ लिया', 'Mark read')}</button>}
                </div>)}
              </div>}
            </div>
          )}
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
            {user ? <div className="nav-user-actions"><span className="badge badge-gold nav-user-badge">{user.fullName}</span><button type="button" className="nav-link-btn" onClick={() => { setMenuOpen(false); void logout(); }}>{t('लॉगआउट', 'Logout')}</button></div> :
              <button type="button" className={`nav-link-btn nav-login ${active('AUTH')}`} onClick={() => navigate({ page: 'AUTH', initialMode: 'LOGIN' })}>{t('लॉगिन / पंजीकरण', 'Login / Register')}</button>}
          </nav>
        </div>
      </header>
    </>
  );
};
