import React, { useMemo, useState } from 'react';
import {
  confirmHridUStep,
  createHridUProgress,
  getHridUGuide,
  getHridUStepText,
  goBackHridUStep,
  type HridURole,
  type HridUTask,
} from '../hridu/guidedNavigation';
import type { LanguageMode } from '../i18n/translations';
import type { AppPageRoute } from './Navbar';

interface Props {
  role: string;
  language: LanguageMode;
  onNavigate: (route: AppPageRoute) => void;
}

export const HridUGuidePanel: React.FC<Props> = ({ role, language, onNavigate }) => {
  const guideRole: HridURole | null = role === 'PATIENT' ? 'PATIENT' : role === 'LAB' ? 'LAB_PARTNER' : null;
  const task: HridUTask | null = guideRole === 'PATIENT' ? 'BOOK_LAB_TEST' : guideRole === 'LAB_PARTNER' ? 'MANAGE_LAB_BOOKING' : null;
  const [open, setOpen] = useState(false);
  const [progress, setProgress] = useState(() => guideRole && task ? createHridUProgress(guideRole, task) : null);
  const steps = useMemo(() => guideRole && task ? getHridUGuide(guideRole, task) : [], [guideRole, task]);
  if (!guideRole || !task || !progress) return null;

  const current = steps[progress.stepIndex];
  const hi = language !== 'EN';
  const bilingual = language === 'BILINGUAL';
  const say = (hindi: string, english: string) => bilingual ? `${hindi} • ${english}` : hi ? hindi : english;
  const copy = say('HridU सहायता', 'HridU Guide');
  const navigateToStep = () => {
    if (guideRole === 'PATIENT') {
      onNavigate(current?.route === 'MY_BOOKINGS' ? { page: 'MY_BOOKINGS' } : { page: 'SERVICE_BOOKING', serviceKey: 'LABORATORY' });
    } else {
      onNavigate({ page: 'PARTNER_ONBOARDING' });
    }
  };

  return (
    <aside aria-label={copy} style={{ position: 'fixed', right: 16, bottom: 16, zIndex: 900, width: 'min(360px, calc(100vw - 32px))' }}>
      {!open ? (
        <button type="button" className="btn btn-primary" onClick={() => setOpen(true)} aria-expanded="false" style={{ boxShadow: '0 4px 18px rgba(0,0,0,.2)' }}>
          {say('🤝 HridU से मदद लें', '🤝 Ask HridU')}
        </button>
      ) : (
        <section className="card" style={{ boxShadow: '0 8px 30px rgba(0,0,0,.22)', maxHeight: '70vh', overflowY: 'auto', border: '1px solid var(--nitya-primary)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <strong>{copy}</strong>
            <button type="button" className="btn btn-outline" onClick={() => setOpen(false)} aria-label={say('बंद करें', 'Close')}>×</button>
          </div>
          <p style={{ fontSize: '.88rem', color: 'var(--nitya-text-secondary)' }}>
            {say('यह ऐप चलाने की सहायता है, चिकित्सा सलाह नहीं।', 'This is app navigation help, not medical advice.')}
          </p>
          <div style={{ height: 6, background: 'var(--nitya-border)', borderRadius: 8, overflow: 'hidden' }}>
            <div style={{ height: '100%', width: ((progress.stepIndex / steps.length) * 100) + '%', background: 'var(--nitya-primary)' }} />
          </div>
          {current ? (
            <>
              <p style={{ fontSize: '.8rem', marginBottom: 4 }}>{say('चरण', 'Step')} {progress.stepIndex + 1} / {steps.length}</p>
              <h3 style={{ margin: '8px 0' }}>{say(getHridUStepText(current, 'hi').title, getHridUStepText(current, 'en').title)}</h3>
              <p>{say(getHridUStepText(current, 'hi').explanation, getHridUStepText(current, 'en').explanation)}</p>
              <button type="button" className="btn btn-outline" onClick={navigateToStep} style={{ width: '100%', marginBottom: 8 }}>
                {say('संबंधित स्क्रीन खोलें', 'Open relevant screen')}
              </button>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn btn-outline" disabled={progress.stepIndex === 0} onClick={() => setProgress(goBackHridUStep(progress))}>
                  {say('पीछे', 'Back')}
                </button>
                <button type="button" className="btn btn-primary" onClick={() => setProgress(confirmHridUStep(progress, true))}>
                  {say('स्क्रीन देख ली — आगे बढ़ें', 'I have viewed this step — Continue')}
                </button>
              </div>
              <p style={{ fontSize: '.78rem', color: 'var(--nitya-text-secondary)' }}>
                {say('यह पुष्टि केवल HridU मार्गदर्शन आगे बढ़ाती है; यह बुकिंग, भुगतान या सैंपल की वास्तविक स्थिति सत्यापित नहीं करती।', 'This only advances HridU guidance; it does not verify booking, payment, or sample status.')}
              </p>
            </>
          ) : (
            <>
              <h3>{say('मार्गदर्शन पूरा हुआ', 'Guide completed')}</h3>
              <p>{say('अब वास्तविक स्थिति संबंधित स्क्रीन पर जाँचें।', 'Check the actual status in the relevant screen.')}</p>
              <button type="button" className="btn btn-outline" onClick={() => setProgress(createHridUProgress(guideRole, task))}>
                {say('फिर से शुरू करें', 'Start again')}
              </button>
            </>
          )}
          <p style={{ fontSize: '.78rem', marginBottom: 0, color: 'var(--nitya-text-secondary)' }}>
            {say('HridU आपकी ओर से बुकिंग, भुगतान, OTP या रिपोर्ट में बदलाव नहीं करता।', 'HridU cannot book, pay, enter OTPs, or change reports for you.')}
          </p>
        </section>
      )}
    </aside>
  );
};
