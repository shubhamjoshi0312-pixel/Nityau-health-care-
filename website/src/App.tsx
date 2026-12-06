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

const AppContent: React.FC = () => {
  const { user, isInitializing } = useAuth();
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
      <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
        <main className="main-container" style={{ flex: 1, width: '100%', display: 'grid', alignItems: 'center' }}>
          <Suspense fallback={<div className="card">NityaAyu सुरक्षित लॉगिन लोड हो रहा है…</div>}>
            <AuthPage initialMode="LOGIN" onNavigate={handleNavigate} />
          </Suspense>
        </main>
      </div>
    );
  }

  const activeRoute: AppPageRoute = route.page === 'AUTH' ? { page: 'HOME' } : route;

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
          {activeRoute.page === 'AUTH' && <AuthPage initialMode={activeRoute.initialMode} onNavigate={handleNavigate} />}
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
