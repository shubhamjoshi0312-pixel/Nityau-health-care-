import React from 'react';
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
            <NityaAyuCrest size={42} variant="dark" />
            <div>
              <strong style={{ fontSize: '1.15rem', color: '#ffffff', display: 'block' }}>
                AYUVDWAR • आयुव्द्वार
              </strong>
              <span style={{ color: 'var(--nitya-gold)', fontSize: '0.88rem', fontWeight: 700 }}>
                स्वास्थ्य सेवा, आपके द्वार • NityaAyu.co.in
              </span>
            </div>
          </div>
          <p style={{ fontSize: '0.9rem', color: 'rgba(255,255,255,0.85)' }}>
            {t(
              'भारतभर के परिवारों को सत्यापित डॉक्टर, डायग्नोस्टिक लैब, घर से सैंपल कलेक्शन, फार्मेसी और होम-केयर सेवाओं से जोड़ना—सेवा उपलब्धता PIN code और पार्टनर सत्यापन पर निर्भर है।',
              'Connecting families across India with verified doctors, diagnostic labs, home sample collection, pharmacies, and home-care services—availability depends on PIN code and partner verification.'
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
                onClick={() => onNavigate({ page: 'SERVICE_BOOKING', serviceKey: 'DOCTOR' })}
              >
                {t('डॉक्टर परामर्श', 'Doctor Consultation')}
              </button>
            </li>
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
            <li>
              <button
                type="button"
                className="footer-link-btn"
                onClick={() => onNavigate({ page: 'SERVICE_BOOKING', serviceKey: 'PHARMACY' })}
              >
                {t('दवा एवं फार्मेसी ऑर्डर', 'Pharmacy & Medicines')}
              </button>
            </li>
            <li>
              <button
                type="button"
                className="footer-link-btn"
                onClick={() => onNavigate({ page: 'HOME_CARE' })}
              >
                {t('होम-केयर नर्सिंग एवं GDA', 'Home-Care Nursing & GDA')}
              </button>
            </li>
            <li>
              <button
                type="button"
                className="footer-link-btn"
                onClick={() => onNavigate({ page: 'SERVICE_BOOKING', serviceKey: 'PHYSIOTHERAPIST' })}
              >
                {t('फिजियोथेरेपी सेवा', 'Physiotherapy')}
              </button>
            </li>
            <li>
              <button
                type="button"
                className="footer-link-btn"
                onClick={() => onNavigate({ page: 'SERVICE_BOOKING', serviceKey: 'HOSPITAL' })}
              >
                {t('अस्पताल एवं नर्सिंग होम', 'Hospitals & Nursing Homes')}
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
                {t('पार्टनर पोर्टल (केवल अधिकृत खाते)', 'Partner Portal (authorized accounts only)')}
              </button>
            </li>
          </ul>
          <p style={{ fontSize: '0.8rem', color: 'rgba(255,255,255,0.72)', marginTop: '0.9rem' }}>
            {t(
              'सुरक्षा सूचना: एक्सेस टोकन कभी भी ब्राउज़र के localStorage या sessionStorage में संग्रहीत नहीं किए जाते हैं।',
              'Security Notice: Access tokens are held exclusively in volatile memory and never persisted in localStorage or sessionStorage.'
            )}
          </p>
        </div>
      </div>
    </footer>
  );
};
