import React, { createContext, useCallback, useContext, useLayoutEffect, useState } from 'react';
import { authApi } from '../api/auth.api';
import type { PreferredLocale } from '../api/types';
import { type BilingualText, formatBilingual, type LanguageMode } from '../i18n/translations';

interface LanguageContextValue {
  language: LanguageMode;
  setLanguage: (mode: LanguageMode) => void;
  t: (hi: string, en: string) => string;
  tb: (text: BilingualText) => string;
}

const STORAGE_KEY = 'ayuvdwar.language-mode';
const LANGUAGE_TO_LOCALE: Record<LanguageMode, PreferredLocale> = {
  HI: 'hi-IN',
  EN: 'en-IN',
  BILINGUAL: 'hi-IN',
};

function readSavedLanguage(): LanguageMode {
  if (typeof window === 'undefined') return 'HI';
  const saved = window.localStorage.getItem(STORAGE_KEY);
  return saved === 'EN' || saved === 'BILINGUAL' || saved === 'HI' ? saved : 'HI';
}

const LanguageContext = createContext<LanguageContextValue | undefined>(undefined);

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<LanguageMode>(readSavedLanguage);

  const setLanguage = useCallback((mode: LanguageMode) => {
    setLanguageState(mode);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(STORAGE_KEY, mode);
    }
    // Guests retain the preference locally. Authenticated users also sync it to
    // their account; an expired session must never block changing the UI language.
    void authApi.updatePreferredLocale(LANGUAGE_TO_LOCALE[mode]).catch(() => undefined);
  }, []);

  // Register before AuthProvider's passive session-refresh effect can publish the account locale.
  useLayoutEffect(() => {
    const onAccountLocale = (event: Event) => {
      const detail = (event as CustomEvent<{ preferredLocale?: PreferredLocale }>).detail;
      const locale = detail?.preferredLocale;
      if (!locale) return;
      const mode: LanguageMode = locale === 'en-IN' ? 'EN' : locale === 'hi-IN' ? 'HI' : 'BILINGUAL';
      setLanguageState(mode);
      window.localStorage.setItem(STORAGE_KEY, mode);
    };
    window.addEventListener('ayuvdwar:account-locale', onAccountLocale);
    return () => window.removeEventListener('ayuvdwar:account-locale', onAccountLocale);
  }, []);

  const t = (hi: string, en: string): string => {
    if (language === 'HI') return hi;
    if (language === 'EN') return en;
    return `${hi} (${en})`;
  };

  const tb = (text: BilingualText): string => formatBilingual(text, language);

  return (
    <LanguageContext.Provider value={{ language, setLanguage, t, tb }}>
      {children}
    </LanguageContext.Provider>
  );
};

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return ctx;
}
