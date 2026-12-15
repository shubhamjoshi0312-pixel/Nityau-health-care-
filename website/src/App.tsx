import React, { Suspense, lazy, useEffect, useState } from 'react';
import { Footer } from './components/Footer';
import { type AppPageRoute, Navbar } from './components/Navbar';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LanguageProvider } from './context/LanguageContext';
import { HomePage } from './pages/HomePage';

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
const MedicalMemoryPage = lazy(() =>
  import('./pages/MedicalMemoryPage').then((m) => ({ default: m.MedicalMemoryPage }))
);

const AppContent: React.FC = () => {
  const { user, isInitializing, initializationError, retryInitialization } = useAuth();
  const [route, setRoute] = useState<AppPageRoute>(() => {
    if (typeof window !== 'undefined' && window.history.state?.ayuvdwarRoute) {
      return window.history.state.ayuvdwarRoute as AppPageRoute;
    }
    return { page: 'AUTH', initialMode: 'LOGIN' };
  });

  const handleNavigate = (nextRoute: AppPageRoute) => {
    setRoute(nextRoute);
    if (typeof window !== 'undefined') {
      window.history.pushState({ ayuvdwarRoute: nextRoute }, '', window.location.href);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  useEffect(() => {
    if (isInitializing || !user || route.page !== 'AUTH') return;
    const adminRoles = new Set(['SUPER_ADMIN', 'OPERATIONS_ADMIN', 'FINANCE_ADMIN', 'CLINICAL_ADMIN', 'SUPPORT_ADMIN']);
    if (adminRoles.has(user.role)) {
      handleNavigate({ page: 'HOME' });
      return;
    }
    handleNavigate(user.role === 'PATIENT' ? { page: 'HOME' } : { page: 'PARTNER_ONBOARDING' });
  }, [isInitializing, user, route.page]);

  useEffect(() => {
    const handlePopState = () => {
      const previousRoute = window.history.state?.ayuvdwarRoute as AppPageRoute | undefined;
      setRoute(previousRoute || { page: 'HOME' });
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  return (
        <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
          <Navbar currentRoute={route} onNavigate={handleNavigate} />

          <main className="main-container" style={{ flex: 1, width: '100%' }}>
            {initializationError && !user && (
              <section
                className="card"
                role="alert"
                style={{ marginBottom: '1rem', padding: '1rem' }}
              >
                <p style={{ marginTop: 0 }}>
                  आपका पिछला लॉगिन अभी सत्यापित नहीं हो सका। इसका अर्थ यह नहीं है कि आपको लॉगआउट कर दिया गया है।
                  कृपया इंटरनेट/सर्वर उपलब्ध होने पर पुनः प्रयास करें।
                </p>
                <p style={{ overflowWrap: 'anywhere' }}>{initializationError}</p>
                <button
                  type="button"
                  onClick={() => void retryInitialization()}
                  disabled={isInitializing}
                >
                  {isInitializing ? 'जाँच जारी है…' : 'पुनः प्रयास करें'}
                </button>
              </section>
            )}
            <Suspense
              fallback={
                <div className="card" style={{ textAlign: 'center', padding: '2.5rem' }}>
                  <p style={{ fontWeight: 600, margin: 0 }}>
                    पृष्ठ लोड हो रहा है... (Loading AYUVDWAR Healthcare portal...)
                  </p>
                </div>
              }
            >
              {route.page === 'HOME' && <HomePage onNavigate={handleNavigate} />}
              {route.page === 'AUTH' && (
                <AuthPage initialMode={route.initialMode} onNavigate={handleNavigate} />
              )}
              {route.page === 'SERVICE_BOOKING' && (
                <DedicatedBookingPage
                  serviceKey={route.serviceKey}
                  onNavigate={handleNavigate}
                />
              )}
              {route.page === 'HOME_CARE' && <HomeCarePage onNavigate={handleNavigate} />}
              {route.page === 'MY_BOOKINGS' && <MyBookingsPage onNavigate={handleNavigate} />}
              {route.page === 'PARTNER_ONBOARDING' && (
                <PartnerOnboardingPage onNavigate={handleNavigate} />
              )}
              {route.page === 'PRIVACY' && <PrivacyPage onNavigate={handleNavigate} />}
              {route.page === 'PATIENT_PROFILE' && (
                <PatientProfilePage onNavigate={handleNavigate} />
              )}
              {route.page === 'MEDICAL_MEMORY' && (
                <MedicalMemoryPage onNavigate={handleNavigate} />
              )}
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
