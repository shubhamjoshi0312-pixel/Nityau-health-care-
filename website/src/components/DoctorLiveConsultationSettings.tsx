import React, { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api/client';
import { useLanguage } from '../context/LanguageContext';

type LiveStatus = 'ONLINE' | 'BUSY' | 'OFFLINE';
type DoctorConsultationSettings = {
  videoFeePaise: number;
  audioFeePaise: number;
  isLiveConsultationOn: boolean;
  isConfigured: boolean;
};
type DoctorAvailability = {
  status: LiveStatus;
  acceptingCalls: boolean;
  lastHeartbeatAt: string | null;
};

const inr = (paise: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(paise / 100);

export const DoctorLiveConsultationSettings: React.FC<{ doctorProfileId: string }> = ({ doctorProfileId }) => {
  const { t, language } = useLanguage();
  const [status, setStatus] = useState<LiveStatus>('OFFLINE');
  const [videoFee, setVideoFee] = useState('300');
  const [audioFee, setAudioFee] = useState('150');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [heartbeatAt, setHeartbeatAt] = useState<string | null>(null);
  const [feesConfigured, setFeesConfigured] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [profile, availability] = await Promise.all([
        apiRequest<DoctorConsultationSettings>('/doctors/me/settings'),
        apiRequest<DoctorAvailability>('/doctors/me/availability'),
      ]);
      setVideoFee(String(profile.videoFeePaise / 100));
      setAudioFee(String(profile.audioFeePaise / 100));
      setFeesConfigured(profile.isConfigured);
      setStatus(availability.status);
      setHeartbeatAt(availability.lastHeartbeatAt);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('लाइव परामर्श सेटिंग लोड नहीं हुई।', 'Could not load live consultation settings.'));
    } finally {
      setLoading(false);
    }
  }, [doctorProfileId, language]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (status === 'OFFLINE') return;
    let active = true;
    const sendHeartbeat = async () => {
      try {
        const result = await apiRequest<{ heartbeatAccepted: boolean }>('/doctors/me/heartbeat', { method: 'POST' });
        if (!active) return;
        if (result.heartbeatAccepted) {
          setHeartbeatAt(new Date().toISOString());
          setError(null);
        } else {
          setNotice(t('सर्वर ने ऑनलाइन उपस्थिति स्वीकार नहीं की। उपलब्धता की दोबारा जाँच करें।', 'The server did not accept the online heartbeat. Please recheck availability.'));
        }
      } catch (cause) {
        if (active) setNotice(cause instanceof Error ? cause.message : t('ऑनलाइन उपस्थिति अपडेट नहीं हो सकी।', 'Could not refresh online presence.'));
      }
    };
    void sendHeartbeat();
    const timer = window.setInterval(() => { void sendHeartbeat(); }, 25_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [status, language]);

  const saveFees = async (event: React.FormEvent) => {
    event.preventDefault();
    const videoPaise = Math.round(Number(videoFee) * 100);
    const audioPaise = Math.round(Number(audioFee) * 100);
    if (!Number.isFinite(videoPaise) || !Number.isFinite(audioPaise) ||
        !Number.isInteger(videoPaise) || !Number.isInteger(audioPaise) ||
        videoPaise < 0 || audioPaise < 0 || videoPaise > 100000000 || audioPaise > 100000000) {
      setError(t('कृपया दोनों शुल्क सही रुपये में दर्ज करें।', 'Enter valid video and audio fees in rupees.'));
      return;
    }
    setBusy(true); setError(null); setNotice(null);
    try {
      await apiRequest('/doctors/me/fees', {
        method: 'PUT',
        body: { videoFeePaise: videoPaise, audioFeePaise: audioPaise },
      });
      setFeesConfigured(true);
      setNotice(t('वीडियो और ऑडियो शुल्क सुरक्षित रूप से सहेज दिए गए।', 'Video and audio consultation fees saved.'));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('शुल्क सहेजे नहीं जा सके।', 'Could not save fees.'));
    } finally { setBusy(false); }
  };

  const changeStatus = async (next: LiveStatus) => {
    if (next === 'ONLINE' && (!feesConfigured || (Number(videoFee) <= 0 && Number(audioFee) <= 0))) {
      setError(t('ऑनलाइन होने से पहले कम से कम एक सकारात्मक शुल्क सहेजें।', 'Save at least one positive fee before going online.'));
      return;
    }
    setBusy(true); setError(null); setNotice(null);
    try {
      const result = await apiRequest<DoctorAvailability>('/doctors/me/availability', {
        method: 'PATCH', body: { status: next },
      });
      setStatus(result.status);
      setHeartbeatAt(result.lastHeartbeatAt);
      setNotice(next === 'ONLINE'
        ? t('आपकी ऑनलाइन उपस्थिति सहेज दी गई है। लाइव बुकिंग और कॉल अभी भुगतान तथा सुरक्षित कॉल सुविधा पूरी होने तक बंद हैं।', 'Your online presence is saved. Live booking and calls remain disabled until payment and secure calling are ready.')
        : next === 'BUSY'
          ? t('आप व्यस्त हैं। नए लाइव अनुरोध नहीं आएँगे।', 'You are busy. New live requests will not be offered.')
          : t('आप ऑफलाइन हैं। नए लाइव अनुरोध नहीं आएँगे।', 'You are offline. New live requests will not be offered.'));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('उपलब्धता बदली नहीं जा सकी।', 'Could not change availability.'));
    } finally { setBusy(false); }
  };

  return (
    <section className="card" aria-labelledby="doctor-live-settings-title">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <div>
          <h3 id="doctor-live-settings-title" style={{ margin: 0, color: 'var(--nitya-deep-emerald)' }}>
            {t('लाइव वीडियो / ऑडियो परामर्श', 'Live Video / Audio Consultation')}
          </h3>
          <p style={{ margin: '.35rem 0 0', color: 'var(--nitya-text-secondary)' }}>
            {t('यह सेटिंग केवल सत्यापित डॉक्टर के लिए है। BUSY स्थिति कॉल सिस्टम अपने आप नियंत्रित करता है।', 'For verified doctors only. The call system controls BUSY status automatically.')}
          </p>
        </div>
        <span className={`badge ${status === 'ONLINE' ? 'badge-verified' : status === 'BUSY' ? 'badge-warning' : ''}`}>
          {status === 'ONLINE' ? t('ऑनलाइन', 'ONLINE') : status === 'BUSY' ? t('परामर्श में व्यस्त', 'BUSY') : t('ऑफलाइन', 'OFFLINE')}
        </span>
      </div>

      {error && <div className="alert alert-error" role="alert" style={{ marginTop: '.8rem' }}>{error}</div>}
      {notice && <div className="alert alert-success" role="status" style={{ marginTop: '.8rem' }}>{notice}</div>}

      {loading ? (
        <p role="status">{t('सेटिंग लोड हो रही है…', 'Loading settings…')}</p>
      ) : (
        <>
          <div style={{ display: 'flex', gap: '.65rem', flexWrap: 'wrap', margin: '1rem 0' }}>
            <button type="button" className="btn btn-primary" disabled={busy || status === 'ONLINE'} onClick={() => void changeStatus('ONLINE')}>
              {t('ऑनलाइन', 'Online')}
            </button>
            <button type="button" className="btn btn-outline" disabled={busy || status === 'BUSY'} onClick={() => void changeStatus('BUSY')}>
              {t('व्यस्त', 'Busy')}
            </button>
            <button type="button" className="btn btn-outline" disabled={busy || status === 'OFFLINE'} onClick={() => void changeStatus('OFFLINE')}>
              {t('ऑफलाइन', 'Offline')}
            </button>
            <button type="button" className="btn btn-outline" disabled={busy} onClick={() => void load()}>
              {t('स्थिति जाँचें', 'Refresh Status')}
            </button>
          </div>
          {status === 'BUSY' && <p role="status">{t('आप व्यस्त हैं। मरीज आपको ऑनलाइन उपलब्ध नहीं देखेंगे। सक्रिय कॉल होने पर यह स्थिति अपने आप सुरक्षित रहेगी।', 'You are busy and patients will not see you as available. An active call keeps this status protected.')}</p>}
          {status === 'ONLINE' && (
            <small>{t('अंतिम उपस्थिति अपडेट:', 'Last presence update:')} {heartbeatAt ? new Date(heartbeatAt).toLocaleTimeString() : t('प्रतीक्षा में', 'pending')}</small>
          )}

          <form onSubmit={saveFees} style={{ marginTop: '1rem', borderTop: '1px solid var(--nitya-border)', paddingTop: '1rem' }}>
            <h4 style={{ margin: '0 0 .75rem' }}>{t('परामर्श शुल्क निर्धारित करें', 'Set consultation fees')}</h4>
            <div className="grid-2">
              <div className="form-group">
                <label htmlFor="doctor-video-fee" className="form-label">{t('वीडियो कॉल शुल्क (₹)', 'Video call fee (₹)')}</label>
                <input id="doctor-video-fee" className="form-input" type="number" min="0" step="0.01" max="1000000" value={videoFee} onChange={(e) => setVideoFee(e.target.value)} required />
                <small>{inr(Math.round(Number(videoFee || 0) * 100))} {Number(videoFee) === 0 ? t('यह विकल्प बंद रहेगा', 'This option will be unavailable') : ''}</small>
              </div>
              <div className="form-group">
                <label htmlFor="doctor-audio-fee" className="form-label">{t('ऑडियो कॉल शुल्क (₹)', 'Audio call fee (₹)')}</label>
                <input id="doctor-audio-fee" className="form-input" type="number" min="0" step="0.01" max="1000000" value={audioFee} onChange={(e) => setAudioFee(e.target.value)} required />
                <small>{inr(Math.round(Number(audioFee || 0) * 100))} {Number(audioFee) === 0 ? t('यह विकल्प बंद रहेगा', 'This option will be unavailable') : ''}</small>
              </div>
            </div>
            <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? t('सहेज रहे हैं…', 'Saving…') : t('शुल्क सहेजें', 'Save Fees')}</button>
          </form>
          <p className="form-help" style={{ marginBottom: 0 }}>
            {t('ध्यान दें: भुगतान और रिफंड एकीकरण अभी सक्रिय नहीं है। यह सेटिंग डॉक्टर की फीस और उपस्थिति सहेजती है; इससे मरीज से भुगतान नहीं लिया जाएगा और कॉल अपने आप शुरू नहीं होगी।', 'Note: Payment and refund integration is not active yet. These settings save fees and presence only; patients are not charged and calls do not start automatically.')}
          </p>
        </>
      )}
    </section>
  );
};
