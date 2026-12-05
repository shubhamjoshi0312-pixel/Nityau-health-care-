import React, { createContext, useContext, useState } from 'react';
import { type BilingualText, formatBilingual, type LanguageMode } from '../i18n/translations';

interface LanguageContextValue {
  language: LanguageMode;
  setLanguage: (mode: LanguageMode) => void;
  t: (hi: string, en: string) => string;
  tb: (text: BilingualText) => string;
}

const LanguageContext = createContext<LanguageContextValue | undefined>(undefined);

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [language, setLanguage] = useState<LanguageMode>('BILINGUAL');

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
