import React, { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api/client';
import { useLanguage } from '../context/LanguageContext';

type IncomingConsultation = {
  id: string;
  mode: 'VIDEO' | 'AUDIO';
  feePaise: number;
  currency: string;
  createdAt: string;
  expiresAt: string;
};

const formatFee = (paise: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(paise / 100);

export const DoctorIncomingConsultations: React.FC = () => {
  const { t, language } = useLanguage();
  const [items, setItems] = useState<IncomingConsultation[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  const refresh = useCallback(async () => {
    try {
      const result = await apiRequest<IncomingConsultation[]>('/doctors/me/consultations/incoming');
      setItems(Array.isArray(result) ? result : []);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('आने वाले अनुरोध लोड नहीं हुए।', 'Could not load incoming requests.'));
    } finally {
      setLoading(false);
    }
  }, [language]);

  useEffect(() => {
    void refresh();
    const poll = window.setInterval(() => { void refresh(); }, 10_000);
    const clock = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => {
      window.clearInterval(poll);
      window.clearInterval(clock);
    };
  }, [refresh]);

  const respond = async (id: string, decision: 'accept' | 'decline') => {
    setBusyId(id);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/doctors/me/consultations/${id}/${decision}`, { method: 'POST', body: {} });
      setNotice(decision === 'accept'
        ? t('अनुरोध स्वीकार हुआ। सुरक्षित कॉल स्क्रीन अभी अलग से लागू की जा रही है; मरीज को कॉल शुरू होने का संदेश न दें।', 'Request accepted. The secure call screen is still being implemented; do not tell the patient the call has started.')
        : t('परामर्श अनुरोध अस्वीकार कर दिया गया।', 'Consultation request declined.'));
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('अनुरोध पर कार्रवाई नहीं हो सकी।', 'Could not process this request.'));
      await refresh();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="card" aria-labelledby="doctor-incoming-consultations-title">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <div>
          <h3 id="doctor-incoming-consultations-title" style={{ margin: 0, color: 'var(--nitya-deep-emerald)' }}>
            {t('आने वाले लाइव अनुरोध', 'Incoming live requests')}
          </h3>
          <p style={{ margin: '.35rem 0 0', color: 'var(--nitya-text-secondary)' }}>
            {t('नए अनुरोध अपने आप हर 10 सेकंड में जाँचे जाते हैं। मरीज की निजी जानकारी स्वीकार करने से पहले नहीं दिखाई जाती।', 'New requests refresh every 10 seconds. Patient private details are not shown before acceptance.')}
          </p>
        </div>
        <button type="button" className="btn btn-outline" onClick={() => void refresh()} disabled={busyId !== null}>
          {t('रीफ्रेश', 'Refresh')}
        </button>
      </div>
      {error && <div className="alert alert-error" role="alert" style={{ marginTop: '.75rem' }}>{error}</div>}
      {notice && <div className="alert" role="status" style={{ marginTop: '.75rem' }}>{notice}</div>}
      {loading ? (
        <p role="status">{t('अनुरोध जाँचे जा रहे हैं…', 'Checking requests…')}</p>
      ) : items.length === 0 ? (
        <p role="status" style={{ marginBottom: 0 }}>{t('अभी कोई भुगतान-सत्यापित लाइव अनुरोध नहीं है।', 'There are no payment-verified live requests right now.')}</p>
      ) : (
        <div style={{ display: 'grid', gap: '.75rem', marginTop: '1rem' }}>
          {items.map((item) => {
            const seconds = Math.max(0, Math.ceil((new Date(item.expiresAt).getTime() - now) / 1000));
            return (
              <article key={item.id} style={{ border: '1px solid var(--nitya-border)', borderRadius: 12, padding: '1rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '.5rem', flexWrap: 'wrap' }}>
                  <strong>{item.mode === 'VIDEO' ? t('वीडियो परामर्श', 'Video consultation') : t('ऑडियो परामर्श', 'Audio consultation')}</strong>
                  <span className="badge badge-warning">{t('उत्तर दें:', 'Respond in:')} {seconds}{t(' सेकंड', 's')}</span>
                </div>
                <p style={{ margin: '.5rem 0' }}>{formatFee(item.feePaise)} • {new Date(item.createdAt).toLocaleTimeString(language === 'HI' ? 'hi-IN' : 'en-IN')}</p>
                <p style={{ margin: '0 0 .5rem', color: 'var(--nitya-text-secondary)', fontSize: '.85rem' }}>
                  {t('अभी अनुरोध अस्वीकार किया जा सकता है। स्वीकार करने का विकल्प कॉल स्क्रीन, माइक्रोफोन/कैमरा अनुमति और सुरक्षित कनेक्शन तैयार होने के बाद खुलेगा।', 'You may decline a request now. Accept will be enabled only after the call screen, microphone/camera permissions and secure connection are ready.')}
                </p>
                <div style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap' }}>
                  <button type="button" className="btn btn-primary" disabled title={t('सुरक्षित कॉल स्क्रीन तैयार होने पर उपलब्ध होगा।', 'Available when the secure call screen is ready.')}>
                    {t('कॉल स्क्रीन तैयार होने पर उपलब्ध होगा', 'Available when call screen is ready')}
                  </button>
                  <button type="button" className="btn btn-outline" disabled={busyId !== null} onClick={() => void respond(item.id, 'decline')}>
                    {t('अस्वीकार करें', 'Decline')}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
