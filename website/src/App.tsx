import React, { Suspense, lazy, useEffect, useState } from 'react';
import { Footer } from './components/Footer';
import { type AppPageRoute, Navbar } from './components/Navbar';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LanguageProvider } from './context/LanguageContext';
import { HomePage } from './pages/HomePage';
import { NityaAyuCrest } from './components/NityaAyuCrest';
import { useLanguage } from './context/LanguageContext';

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

const AppContent: React.FC = () => {
  const { user, isInitializing } = useAuth();
  const { t, language, setLanguage } = useLanguage();
  const [route, setRoute] = useState<AppPageRoute>({ page: 'AUTH', initialMode: 'LOGIN' });

  const handleNavigate = (nextRoute: AppPageRoute) => {
    setRoute(nextRoute);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  useEffect(() => {
    if (user && route.page === 'AUTH') setRoute({ page: 'HOME' });
    if (!user && !isInitializing) setRoute({ page: 'AUTH', initialMode: 'LOGIN' });
  }, [user, isInitializing, route.page]);

  useEffect(() => {
    const handlePopState = () => {
      setRoute(user ? { page: 'HOME' } : { page: 'AUTH', initialMode: 'LOGIN' });
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [user]);

  if (isInitializing) {
    return (
      <main className="main-container" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}>
        <div className="card" style={{ maxWidth: 440, width: '100%', textAlign: 'center', padding: '2rem' }}>
          <p style={{ color: 'var(--nitya-deep-emerald)', fontWeight: 700, margin: 0 }}>
            NityaAyu Healthcare • सुरक्षित सत्र जाँचा जा रहा है…
          </p>
        </div>
      </main>
    );
  }

  // Public visitors see only Login / Sign Up. All portal routes remain behind authentication.
  if (!user) {
    return (
      <div className="public-site">
        <header className="public-header">
          <div className="public-header-inner">
            <div className="public-brand"><NityaAyuCrest size={52} /><span><strong>NityaAyu Healthcare</strong><small>नित्यायु • CARE WITH TRUST</small></span></div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
              <span className="public-location">{t('टोडाभीम, राजस्थान','Todabhim, Rajasthan')}</span>
              <button type="button" className="lang-toggle-btn" onClick={() => setLanguage(language === 'HI' ? 'EN' : 'HI')} aria-label={t('भाषा बदलें','Change language')}>
                {language === 'HI' ? 'English' : 'हिन्दी'}
              </button>
            </div>
          </div>
        </header>
        <main className="public-main">
          <section className="public-hero">
            <div className="public-intro">
              <span className="public-eyebrow">{t('आपके परिवार की सेहत के लिए','FOR YOUR FAMILY’S HEALTH')}</span>
              <h1>{t('स्वास्थ्य सेवाएँ, अब और आसान।','Healthcare, made simpler.')}</h1>
              <p>{t('डॉक्टर परामर्श, लैब टेस्ट और घर पर देखभाल से जुड़ी सेवाओं तक पहुँच को सरल और भरोसेमंद बनाना हमारा उद्देश्य है।','Our aim is to make access to doctor consultations, lab tests and home-care services simpler and more reliable.')}</p>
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
              <article><b>🩺</b><h3>{t('डॉक्टर परामर्श','Doctor consultation')}</h3><p>{t('डॉक्टर से सलाह और उपलब्ध होने पर वीडियो परामर्श।','Doctor advice and video consultation where available.')}</p></article>
              <article><b>🧪</b><h3>{t('लैब टेस्ट','Lab tests')}</h3><p>{t('जाँच की जानकारी और उपलब्धता के अनुसार सैंपल कलेक्शन।','Test information and sample collection subject to availability.')}</p></article>
              <article><b>💊</b><h3>{t('दवाइयाँ','Medicines')}</h3><p>{t('लाइसेंस प्राप्त फार्मेसी पार्टनर के माध्यम से।','Through licensed pharmacy partners.')}</p></article>
              <article><b>🧑‍⚕️</b><h3>{t('होम नर्सिंग','Home nursing')}</h3><p>{t('उपलब्धता के अनुसार घर पर नर्सिंग सहायता।','Home nursing support subject to availability.')}</p></article>
              <article><b>🏥</b><h3>{t('अस्पताल सहायता','Hospital support')}</h3><p>{t('अस्पताल और नर्सिंग होम समन्वय।','Hospital and nursing-home coordination.')}</p></article>
              <article><b>🫁</b><h3>{t('मेडिकल उपकरण','Medical equipment')}</h3><p>{t('ऑक्सीजन और अन्य उपकरणों की उपलब्धता की जानकारी।','Availability information for oxygen and other equipment.')}</p></article>
            </div>
          </section>
          <div className="public-emergency">{t('आपातकाल में बुकिंग का इंतज़ार न करें। भारत में 112 या उपलब्ध एम्बुलेंस सहायता 108 पर कॉल करें।','In an emergency, do not wait for a booking. Call 112 or ambulance assistance 108 where available in India.')}</div>
          <section className="card" aria-labelledby="public-legal-heading" style={{ marginTop: '1.5rem' }}>
            <h2 id="public-legal-heading">{t('वेबसाइट और संचालक की जानकारी','Website and operator information')}</h2>
            <p><strong>NityaAyu Healthcare</strong> • {t('टोडाभीम, राजस्थान, भारत','Todabhim, Rajasthan, India')}</p>
            <p>{t('कानूनी इकाई/फर्म का पंजीकृत नाम, CIN, पंजीकृत कार्यालय का पता और शिकायत अधिकारी का आधिकारिक संपर्क अभी पुष्टि और प्रकाशन के लिए लंबित है।','The registered legal entity/firm name, CIN, registered office address and official grievance contact are pending confirmation and publication.')}</p>
            <p>{t('यह प्रारंभिक सेवा परिचय है। कृपया फिलहाल वेबसाइट पर संवेदनशील स्वास्थ्य जानकारी या भुगतान साझा न करें। सेवाएँ स्थानीय पार्टनर की वास्तविक उपलब्धता और सत्यापन पर निर्भर हैं।','This is an introductory service listing. Please do not submit sensitive health information or payments through this website at this stage. Services depend on actual local partner availability and verification.')}</p>
          </section>
        </main>
        <footer className="public-footer">NityaAyu Healthcare <span>नित्यायु • CARE WITH TRUST</span></footer>
      </div>
    );
  }

  const activeRoute = (route.page === 'AUTH' ? { page: 'HOME' } : route) as Exclude<AppPageRoute, { page: 'AUTH' }>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
      <Navbar currentRoute={activeRoute} onNavigate={handleNavigate} />
      <main className="main-container" style={{ flex: 1, width: '100%' }}>
        <Suspense
          fallback={
            <div className="card" style={{ textAlign: 'center', padding: '2.5rem' }}>
              <p style={{ fontWeight: 600, margin: 0 }}>
                पृष्ठ लोड हो रहा है... (Loading NityaAyu Healthcare portal...)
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
