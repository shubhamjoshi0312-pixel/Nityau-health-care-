import React from 'react';
import { ADMIN_CONSOLE_URL } from '../api/client';
import { useLanguage } from '../context/LanguageContext';
import type { AppPageRoute } from './Navbar';
import { NityaAyuCrest } from './NityaAyuCrest';

interface FooterProps {
  onNavigate: (route: AppPageRoute) => void;
}

export const Footer: React.FC<FooterProps> = ({ onNavigate }) => {
  const { t } = useLanguage();

  return (
    <footer className="footer">
      <div className="footer-inner">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.75rem' }}>
            <NityaAyuCrest size={40} />
            <div>
              <strong style={{ fontSize: '1.1rem', color: '#ffffff', display: 'block' }}>
                AYUVDWAR Healthcare (आयुव्द्वार)
              </strong>
              <span style={{ color: 'var(--nitya-gold)', fontSize: '0.85rem' }}>
                आयुव्द्वार • CARE WITH TRUST
              </span>
            </div>
          </div>
          <p style={{ fontSize: '0.9rem', color: 'rgba(255,255,255,0.85)' }}>
            {t(
              'टोडाभीम और आसपास के परिवारों के लिए सत्यापित लैब जांच, घर से सैंपल कलेक्शन और सुरक्षित मेडिकल रिपोर्ट सुविधा।',
              'Connecting families in Todabhim with verified diagnostic labs, home sample collection, and secure medical reports.'
            )}
          </p>
        </div>

        <div>
          <h3 style={{ color: 'var(--nitya-gold)', fontSize: '1rem', marginBottom: '0.75rem' }}>
            {t('स्वास्थ्य सेवाएं (Healthcare Services)', 'Healthcare Services')}
          </h3>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '0.45rem' }}>
            
            <li>
              <button
                type="button"
                className="footer-link-btn"
                onClick={() => onNavigate({ page: 'SERVICE_BOOKING', serviceKey: 'LABORATORY' })}
              >
                {t('पैथोलॉजी लैब जांच', 'Diagnostic Lab Testing')}
              </button>
            </li>
            <li>
              <button
                type="button"
                className="footer-link-btn"
                onClick={() => onNavigate({ page: 'SERVICE_BOOKING', serviceKey: 'PHLEBOTOMIST' })}
              >
                {t('घर से सैंपल कलेक्शन', 'Home Sample Collection')}
              </button>
            </li>
            
            
          </ul>
        </div>

        <div>
          <h3 style={{ color: 'var(--nitya-gold)', fontSize: '1rem', marginBottom: '0.75rem' }}>
            {t('गोपनीयता एवं प्रशासन (Governance & Privacy)', 'Governance & Privacy')}
          </h3>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: '0.45rem' }}>
            <li>
              <button
                type="button"
                className="footer-link-btn"
                onClick={() => onNavigate({ page: 'PRIVACY' })}
              >
                {t('DPDP 2023 गोपनीयता एवं सहमति केंद्र', 'DPDP 2023 Privacy & Consent Center')}
              </button>
            </li>
            <li>
              <button
                type="button"
                className="footer-link-btn"
                onClick={() => onNavigate({ page: 'PARTNER_ONBOARDING' })}
              >
                {t('लैब पार्टनर पोर्टल', 'Laboratory Partner Portal')}
              </button>
            </li>
            <li>
              <a href={ADMIN_CONSOLE_URL}>
                {t('प्रशासनिक कंसोल (/admin)', 'Operations & Admin Console (/admin)')}
              </a>
            </li>
          </ul>
          <p style={{ fontSize: '0.8rem', color: 'rgba(255,255,255,0.72)', marginTop: '0.9rem' }}>
            {t(
              'आपकी मेडिकल रिपोर्ट निजी रहती हैं और केवल आपकी अनुमति से साझा की जाती हैं।',
              'Your medical reports remain private and are shared only with your permission.'
            )}
          </p>
        </div>
      </div>
    </footer>
  );
};
