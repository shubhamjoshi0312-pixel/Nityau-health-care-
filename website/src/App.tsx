import React, { Suspense, lazy, useEffect, useState } from 'react';
import { Footer } from './components/Footer';
import { type AppPageRoute, Navbar } from './components/Navbar';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LanguageProvider } from './context/LanguageContext';
import { NityaAyuCrest } from './components/NityaAyuCrest';
import { useLanguage } from './context/LanguageContext';

const HomePage = lazy(() =>
  import('./pages/HomePage').then((m) => ({ default: m.HomePage }))
);
const AuthPage = lazy(() =>
  import('./pages/AuthPage').then((m) => ({ default: m.AuthPage }))
);
const DedicatedBookingPage = lazy(() =>
  import('./pages/DedicatedBookingPage').then((m) => ({ default: m.DedicatedBookingPage }))
);
const HomeCarePage = lazy(() =>
  import('./pages/HomeCarePage').then((m) => ({ default: m.HomeCarePage }))
);
const MyBookingsPage = lazy(() =>
  import('./pages/MyBookingsPage').then((m) => ({ default: m.MyBookingsPage }))
);
const PartnerOnboardingPage = lazy(() =>
  import('./pages/PartnerOnboardingPage').then((m) => ({ default: m.PartnerOnboardingPage }))
);
const PrivacyPage = lazy(() =>
  import('./pages/PrivacyPage').then((m) => ({ default: m.PrivacyPage }))
);
const PatientProfilePage = lazy(() =>
  import('./pages/PatientProfilePage').then((m) => ({ default: m.PatientProfilePage }))
);
const MedicalRecordsPage = lazy(() =>
  import('./pages/MedicalRecordsPage').then((m) => ({ default: m.MedicalRecordsPage }))
);
const ClinicalPrescriptionsPage = lazy(() =>
  import('./pages/ClinicalPrescriptionsPage').then((m) => ({ default: m.ClinicalPrescriptionsPage }))
);

function isAppPageRoute(value: unknown): value is AppPageRoute {
  if (!value || typeof value !== 'object' || !('page' in value)) return false;
  const route = value as Record<string, unknown>;
  switch (route.page) {
    case 'HOME':
    case 'HOME_CARE':
    case 'MY_BOOKINGS':
    case 'PARTNER_ONBOARDING':
    case 'PRIVACY':
    case 'PATIENT_PROFILE':
    case 'MEDICAL_RECORDS':
    case 'CLINICAL_PRESCRIPTIONS':
      return true;
    case 'AUTH':
      return route.initialMode === undefined || route.initialMode === 'LOGIN' || route.initialMode === 'REGISTER';
    case 'SERVICE_BOOKING':
      return [
        'DOCTOR',
        'LABORATORY',
        'PHLEBOTOMIST',
        'PHARMACY',
        'HOME_CARE',
        'PHYSIOTHERAPIST',
        'HOSPITAL',
        'DELIVERY',
      ].includes(String(route.serviceKey));
    default:
      return false;
  }
}

const PARTNER_PORTAL_ROLES = new Set([
  'DOCTOR',
  'LAB',
  'STAFF_NURSE',
  'CRITICAL_CARE_NURSE',
  'ICU_NURSE',
  'GDA',
  'PHYSIOTHERAPIST',
  'PHLEBOTOMIST',
  'PHARMACY',
  'DELIVERY',
  'HOSPITAL',
]);

const ADMIN_ROLES = new Set([
  'SUPER_ADMIN', 'OPERATIONS_ADMIN', 'FINANCE_ADMIN', 'CLINICAL_ADMIN', 'SUPPORT_ADMIN',
]);

function canRoleAccessRoute(role: string | undefined, route: AppPageRoute): boolean {
  if (route.page === 'HOME' || route.page === 'PRIVACY') return true;
  if (role === 'PATIENT') {
    return [
      'SERVICE_BOOKING', 'HOME_CARE', 'MY_BOOKINGS', 'PATIENT_PROFILE',
      'MEDICAL_RECORDS', 'CLINICAL_PRESCRIPTIONS',
    ].includes(route.page);
  }
  if (role && PARTNER_PORTAL_ROLES.has(role)) {
    return route.page === 'PARTNER_ONBOARDING' ||
      (role === 'DOCTOR' && route.page === 'CLINICAL_PRESCRIPTIONS');
  }
  if (role && ADMIN_ROLES.has(role)) return false;
  return false;
}

function defaultLandingRouteForRole(role?: string): Exclude<AppPageRoute, { page: 'AUTH' }> {
  if (role && PARTNER_PORTAL_ROLES.has(role)) {
    return { page: 'PARTNER_ONBOARDING' };
  }
  return { page: 'HOME' };
}

function readHistoryRoute(): AppPageRoute | null {
  if (typeof window === 'undefined') return null;
  const state = window.history.state as { ayuvdwarRoute?: unknown } | null;
  return isAppPageRoute(state?.ayuvdwarRoute) ? state.ayuvdwarRoute : null;
}

function writeHistoryRoute(route: AppPageRoute, replace = false): void {
  if (typeof window === 'undefined') return;
  const method = replace ? 'replaceState' : 'pushState';
  window.history[method]({ ayuvdwarRoute: route }, '', window.location.href);
}

const AppContent: React.FC = () => {
  const { user, isInitializing, initializationError, retryInitialization } = useAuth();
  const { t, language, setLanguage } = useLanguage();
  const medicalRecordsEnabled = import.meta.env.VITE_ENABLE_MEDICAL_RECORDS !== 'false';
  const [route, setRoute] = useState<AppPageRoute>({ page: 'AUTH', initialMode: 'LOGIN' });

  const canAccessPartnerPortal = Boolean(user && PARTNER_PORTAL_ROLES.has(user.role));

  const handleNavigate = (requestedRoute: AppPageRoute) => {
    // Keep patient, partner and admin workspaces separated even for stale UI callbacks.
    const nextRoute = user && canRoleAccessRoute(user.role, requestedRoute)
      ? requestedRoute
      : { page: 'HOME' as const };
    if (JSON.stringify(route) === JSON.stringify(nextRoute)) return;
    writeHistoryRoute(nextRoute);
    setRoute(nextRoute);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  useEffect(() => {
    writeHistoryRoute(route, true);
  }, []);

  useEffect(() => {
    if (user && route.page === 'AUTH') {
      const landingRoute = defaultLandingRouteForRole(user.role);
      setRoute(landingRoute);
      writeHistoryRoute(landingRoute, true);
    }
    if (!user && !isInitializing) {
      const authRoute: AppPageRoute = { page: 'AUTH', initialMode: 'LOGIN' };
      setRoute(authRoute);
      writeHistoryRoute(authRoute, true);
    }
  }, [user, isInitializing, route.page]);

  useEffect(() => {
    const handlePopState = () => {
      const historyRoute = readHistoryRoute();
      if (!user) {
        const authRoute: AppPageRoute = { page: 'AUTH', initialMode: 'LOGIN' };
        setRoute(authRoute);
        writeHistoryRoute(authRoute, true);
        return;
      }

      const fallbackRoute = defaultLandingRouteForRole(user.role);
      const nextRoute =
        historyRoute &&
        historyRoute.page !== 'AUTH' &&
        canRoleAccessRoute(user.role, historyRoute)
          ? historyRoute
          : fallbackRoute;
      setRoute(nextRoute);
      if (!historyRoute || historyRoute.page === 'AUTH') {
        writeHistoryRoute(nextRoute, true);
      }
      window.scrollTo({ top: 0, behavior: 'auto' });
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [user]);

  const isStagingEnvironment = import.meta.env.VITE_APP_ENV === 'staging';

  if (isInitializing) {
    return (
      <main className="main-container" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}>
        <div className="card" style={{ maxWidth: 440, width: '100%', textAlign: 'center', padding: '2rem' }}>
          <p style={{ color: 'var(--nitya-deep-emerald)', fontWeight: 700, margin: 0 }}>
            AYUVDWAR Healthcare • सुरक्षित सत्र जाँचा जा रहा है…
          </p>
        </div>
      </main>
    );
  }

  // Public visitors see only Login / Sign Up. All portal routes remain behind authentication.
  if (!user) {
    return (
      <div className="public-site">
        {isStagingEnvironment && (
          <div role="status" aria-live="polite" style={{ padding: '8px 16px', textAlign: 'center', background: '#fff4d6', color: '#684d00', borderBottom: '1px solid #ead7a3', fontSize: '0.85rem', fontWeight: 600 }}>
            AYUVDWAR STAGING • परीक्षण संस्करण — वास्तविक मरीजों का डेटा न डालें / Do not enter real patient data.
          </div>
        )}
        <header className="public-header">
          <div className="public-header-inner">
            <div className="public-brand"><NityaAyuCrest size={52} /><span><strong>AYUVDWAR • आयुव्द्वार</strong><small>स्वास्थ्य सेवा, आपके द्वार • NITYAAYU.CO.IN</small></span></div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
              <span className="public-location">{t('टोडाभीम, राजस्थान','Todabhim, Rajasthan')}</span>
              <button type="button" className="lang-toggle-btn" onClick={() => setLanguage(language === 'HI' ? 'EN' : 'HI')} aria-label={t('भाषा बदलें','Change language')}>
                {language === 'HI' ? 'English' : 'हिन्दी'}
              </button>
            </div>
          </div>
        </header>
        {initializationError && (
          <div className="card" role="alert" style={{ maxWidth: 960, margin: '1rem auto', borderColor: 'var(--nitya-gold)' }}>
            <p style={{ marginTop: 0 }}>{t('सर्वर शुरू होने में समय लग रहा है या कनेक्शन उपलब्ध नहीं है।', 'The server is taking time to wake up or is temporarily unavailable.')}</p>
            <p>{initializationError}</p>
            <button type="button" className="btn btn-primary" onClick={() => void retryInitialization()}>
              {t('दोबारा जाँचें', 'Retry connection')}
            </button>
          </div>
        )}
        <main className="public-main">
          <section className="public-hero">
            <div className="public-intro">
              <span className="public-eyebrow">{t('आयुव्द्वार (AYUVDWAR) • NITYAAYU.CO.IN','AYUVDWAR • आयुव्द्वार • NITYAAYU.CO.IN')}</span>
              <h1>{t('स्वास्थ्य सेवा, आपके द्वार','स्वास्थ्य सेवा, आपके द्वार — Healthcare at Your Doorstep')}</h1>
              <p>{t('डॉक्टर परामर्श, लैब टेस्ट, मेडिकल रिकॉर्ड और घर पर देखभाल से जुड़ी सेवाओं तक पहुँच को सरल और भरोसेमंद बनाना आयुव्द्वार (AYUVDWAR) का उद्देश्य है।','AYUVDWAR makes access to doctor consultations, diagnostic lab tests, medical records, and home-care services simpler and more dependable.')}</p>
              <div className="public-trust"><span>{t('मरीज-केंद्रित सोच','Patient-centred care')}</span><span>{t('सरल और सुरक्षित पहुँच','Simple, secure access')}</span></div>
            </div>
            <div className="public-auth-card">
              <Suspense fallback={<div className="card">{t('सुरक्षित लॉगिन लोड हो रहा है…','Loading secure sign-in…')}</div>}>
                <AuthPage initialMode="LOGIN" onNavigate={handleNavigate} />
              </Suspense>
            </div>
          </section>
          <section className="public-services">
            <div className="public-section-heading"><span>{t('हमारी सेवाएँ','OUR SERVICES')}</span><h2>{t('देखभाल की ज़रूरतों के लिए एक जगह','One place for your care needs')}</h2></div>
            <div className="public-service-grid">
              <article><b>🩺</b><h3>{t('डॉक्टर परामर्श','Doctor consultation')}</h3><p>{t('सत्यापित डॉक्टरों से क्लिनिक, घर पर या सुरक्षित वीडियो कॉल परामर्श।','Verified doctors for clinic visits, home visits, or secure video teleconsultation.')}</p></article>
              <article><b>🧪</b><h3>{t('लैब टेस्ट','Lab tests')}</h3><p>{t('जाँच की जानकारी और उपलब्धता के अनुसार सैंपल कलेक्शन।','Test information and sample collection subject to availability.')}</p></article>
              <article><b>💊</b><h3>{t('दवाइयाँ व फार्मेसी','Medicines & Pharmacy')}</h3><p>{t('लाइसेंस प्राप्त फार्मेसी से स्टोर पिकअप या घर पर दवा डिलीवरी बुकिंग।','Book prescription pickup or home medicine delivery from verified licensed pharmacies.')}</p></article>
              <article><b>🧑‍⚕️</b><h3>{t('होम नर्सिंग','Home nursing')}</h3><p>{t('उपलब्धता के अनुसार घर पर नर्सिंग सहायता।','Home nursing support subject to availability.')}</p></article>
              <article><b>🏥</b><h3>{t('अस्पताल सहायता','Hospital support')}</h3><p>{t('सत्यापित अस्पताल और नर्सिंग होम में OPD व विशेषज्ञ बुकिंग।','Verified hospital and nursing-home appointments subject to availability.')}</p></article>
              <article><b>🦴</b><h3>{t('फिजियोथेरेपी','Physiotherapy')}</h3><p>{t('घर, क्लिनिक या वीडियो पर सत्यापित फिजियोथेरेपी सत्र।','Certified home, clinic, and video physiotherapy sessions.')}</p></article>
            </div>
          </section>
          <div className="public-emergency">{t('आपातकाल में बुकिंग का इंतज़ार न करें। भारत में 112 या उपलब्ध एम्बुलेंस सहायता 108 पर कॉल करें।','In an emergency, do not wait for a booking. Call 112 or ambulance assistance 108 where available in India.')}</div>
        </main>
        <footer className="public-footer">AYUVDWAR (आयुव्द्वार) <span>स्वास्थ्य सेवा, आपके द्वार • NityaAyu.co.in</span></footer>
      </div>
    );
  }

  const activeRoute = (
    route.page === 'AUTH' || !canRoleAccessRoute(user.role, route)
      ? defaultLandingRouteForRole(user.role)
      : route
  ) as Exclude<AppPageRoute, { page: 'AUTH' }>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
      {isStagingEnvironment && (
        <div role="status" aria-live="polite" style={{ padding: '8px 16px', textAlign: 'center', background: '#fff4d6', color: '#684d00', borderBottom: '1px solid #ead7a3', fontSize: '0.85rem', fontWeight: 600 }}>
          AYUVDWAR STAGING • परीक्षण संस्करण — वास्तविक मरीजों का डेटा न डालें / Do not enter real patient data.
        </div>
      )}
      <Navbar currentRoute={activeRoute} onNavigate={handleNavigate} />
      <main className="main-container" style={{ flex: 1, width: '100%' }}>
        <Suspense
          fallback={
            <div className="card" style={{ textAlign: 'center', padding: '2.5rem' }}>
              <p style={{ fontWeight: 600, margin: 0 }}>
                पृष्ठ लोड हो रहा है... (Loading AYUVDWAR Healthcare portal...)
              </p>
            </div>
          }
        >
          {activeRoute.page === 'HOME' && <HomePage onNavigate={handleNavigate} />}
          {activeRoute.page === 'SERVICE_BOOKING' && (
            <DedicatedBookingPage serviceKey={activeRoute.serviceKey} onNavigate={handleNavigate} />
          )}
          {activeRoute.page === 'HOME_CARE' && <HomeCarePage onNavigate={handleNavigate} />}
          {activeRoute.page === 'MY_BOOKINGS' && <MyBookingsPage onNavigate={handleNavigate} />}
          {activeRoute.page === 'PARTNER_ONBOARDING' && <PartnerOnboardingPage onNavigate={handleNavigate} />}
          {activeRoute.page === 'PRIVACY' && <PrivacyPage onNavigate={handleNavigate} />}
          {activeRoute.page === 'PATIENT_PROFILE' && <PatientProfilePage onNavigate={handleNavigate} />}
          {activeRoute.page === 'CLINICAL_PRESCRIPTIONS' && <ClinicalPrescriptionsPage />}
          {activeRoute.page === 'MEDICAL_RECORDS' && (medicalRecordsEnabled ? (
            <MedicalRecordsPage onNavigate={handleNavigate} />
          ) : (
            <section className="card" role="status" style={{ maxWidth: 760, margin: '2rem auto' }}>
              <h2 style={{ marginTop: 0, color: 'var(--nitya-deep-emerald)' }}>
                {t('मेडिकल रिकॉर्ड सुविधा अभी इस वातावरण में उपलब्ध नहीं है', 'Medical records are not enabled in this environment yet')}
              </h2>
              <p>
                {t(
                  'मरीजों की रिपोर्ट और निजी स्वास्थ्य दस्तावेज़ सुरक्षित रखने वाला बैकएंड स्टोरेज अभी इस वेबसाइट के Staging सर्वर से जुड़ा नहीं है। कृपया अभी यहाँ कोई मेडिकल रिपोर्ट अपलोड न करें। सुविधा की सुरक्षा जाँच पूरी होने पर इसे सक्रिय किया जाएगा।',
                  'The private medical-document storage backend is not connected to this staging website yet. Please do not upload medical reports here. This feature will be enabled after its storage and access-control checks are complete.'
                )}
              </p>
              <button type="button" className="btn btn-primary" onClick={() => handleNavigate({ page: 'HOME' })}>
                {t('मुखपृष्ठ पर जाएँ', 'Return to Home')}
              </button>
            </section>
          ))}
        </Suspense>
      </main>
      <Footer onNavigate={handleNavigate} />
    </div>
  );
};

export const App: React.FC = () => (
  <LanguageProvider>
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  </LanguageProvider>
);

export default App;
