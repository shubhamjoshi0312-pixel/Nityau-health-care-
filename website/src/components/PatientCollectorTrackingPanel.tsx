import React, { useCallback, useEffect, useRef, useState } from 'react';
import { labCollectorApi } from '../api/labCollector.api';
import { useLanguage } from '../context/LanguageContext';

interface Props { bookingId: string; }

function collectorProgressLabel(status: string, t: (hi: string, en: string) => string): string {
  const labels: Record<string, [string, string]> = {
    ASSIGNED: ['कलेक्टर नियुक्त', 'Collector assigned'], ACCEPTED: ['कलेक्टर ने बुकिंग स्वीकार की', 'Collector accepted'],
    EN_ROUTE: ['कलेक्टर रास्ते में है', 'Collector is on the way'], ARRIVED: ['कलेक्टर पहुँच गया', 'Collector has arrived'],
    SAMPLE_COLLECTED: ['सैंपल ले लिया गया', 'Sample collected'], DECLINED: ['कलेक्टर उपलब्ध नहीं', 'Collector unavailable'],
  };
  const label = labels[status];
  return label ? t(label[0], label[1]) : t('स्थिति अपडेट हो रही है', 'Status updating');
}

export const PatientCollectorTrackingPanel: React.FC<Props> = ({ bookingId }) => {
  const { t } = useLanguage();
  const [tracking, setTracking] = useState<Awaited<ReturnType<typeof labCollectorApi.getPatientTracking>> | null>(null);
  const [sharingPickup, setSharingPickup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const lastSentAt = useRef(0);

  const refresh = useCallback(async () => {
    try {
      const result = await labCollectorApi.getPatientTracking(bookingId);
      setTracking(result);
      // Restore the server-recorded consent state after refresh/navigation so the
      // patient can still see and revoke an existing location-sharing permission.
      setSharingPickup(result.patientLocationConsent === true);
    } catch {
      // A 404 means the laboratory has not assigned a collector yet. Poll again.
      setTracking(null);
    }
  }, [bookingId]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 15_000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const sendPickupLocation = useCallback((position: GeolocationPosition) => {
    const now = Date.now();
    if (now - lastSentAt.current < 10_000) return;
    lastSentAt.current = now;
    void labCollectorApi.updatePatientPickupLocation(bookingId, {
      latitude: position.coords.latitude,
      longitude: position.coords.longitude,
      ...(Number.isFinite(position.coords.accuracy) ? { accuracyM: Math.round(position.coords.accuracy) } : {}),
      consentConfirmed: true,
    }).then(() => setMessage(t('आपकी पिकअप लोकेशन assigned collector के साथ साझा हो रही है।', 'Your pickup location is being shared with the assigned collector.')))
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : t('लोकेशन साझा नहीं हो सकी।', 'Could not share pickup location.'));
      });
  }, [bookingId, t]);

  useEffect(() => {
    if (!sharingPickup || !navigator.geolocation) return;
    const watchId = navigator.geolocation.watchPosition(
      sendPickupLocation,
      () => setError(t('GPS अनुमति या लोकेशन उपलब्ध नहीं है। Browser location permission जाँचें।', 'GPS is unavailable or permission was denied. Check browser location permission.')),
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 15_000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [sharingPickup, sendPickupLocation, t]);

  const enablePickupSharing = async () => {
    if (!navigator.geolocation) {
      setError(t('इस डिवाइस में GPS उपलब्ध नहीं है।', 'GPS is not available on this device.'));
      return;
    }
    setBusy(true); setError(''); setMessage('');
    try {
      await labCollectorApi.setPatientLocationConsent(bookingId, true);
      setSharingPickup(true);
      setMessage(t('आपकी अनुमति मिल गई। GPS location अब केवल assigned collector को दिखाई जाएगी।', 'Consent saved. GPS will be visible only to the assigned collector.'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('लोकेशन अनुमति सेव नहीं हुई।', 'Could not save location consent.'));
    } finally { setBusy(false); }
  };

  const revokePickupSharing = async () => {
    setBusy(true); setError(''); setMessage('');
    try {
      await labCollectorApi.setPatientLocationConsent(bookingId, false);
      setSharingPickup(false);
      setMessage(t('लोकेशन साझा करना बंद कर दिया गया और सेव की गई pickup location मिटा दी गई।', 'Location sharing stopped and the stored pickup location was cleared.'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('अनुमति वापस नहीं ली जा सकी।', 'Could not revoke location consent.'));
    } finally { setBusy(false); }
  };

  return (
    <section className="alert alert-info" style={{ margin: '0.75rem 0', padding: '0.85rem', borderRadius: '12px' }} aria-live="polite">
      <strong>{t('🧭 सैंपल कलेक्टर की स्थिति', '🧭 Sample Collector Tracking')}</strong>
      {!tracking ? (
        <p style={{ margin: '0.45rem 0 0' }}>{t('लैब द्वारा कलेक्टर नियुक्त होने की प्रतीक्षा है। यह हिस्सा अपने आप हर 15 सेकंड में अपडेट होता है।', 'Waiting for the lab to assign a collector. This panel refreshes every 15 seconds.')}</p>
      ) : (
        <>
          <p style={{ margin: '0.45rem 0' }}>
            <strong>{t('कलेक्टर:', 'Collector:')}</strong> {tracking.collectorName} · {collectorProgressLabel(tracking.status, t)}
          </p>
          {tracking.location?.latitude != null && tracking.location?.longitude != null ? (
            <div>
              <p style={{ margin: '0.35rem 0' }}>
                <strong>{t('लाइव लोकेशन:', 'Live location:')}</strong> {t('अपडेट:', 'Updated:')} {new Date(tracking.location.recordedAt).toLocaleTimeString('en-IN')}
              </p>
              <a className="btn btn-outline" href={`https://www.google.com/maps?q=${tracking.location.latitude},${tracking.location.longitude}`} target="_blank" rel="noopener noreferrer">
                {t('कलेक्टर की लोकेशन मैप पर देखें', 'View collector location on map')}
              </a>
            </div>
          ) : (
            <p style={{ margin: '0.35rem 0' }}>{tracking.locationSharing === 'STALE'
              ? t('कलेक्टर की पिछली लोकेशन पुरानी है। नई GPS अपडेट की प्रतीक्षा करें।', 'Collector location is stale. Waiting for a fresh GPS update.')
              : t('कलेक्टर ने अभी लाइव लोकेशन साझा नहीं की है।', 'Collector has not shared a live location yet.')}</p>
          )}
          {tracking.etaMinutes == null && <small>{t('ETA अभी उपलब्ध नहीं है; गलत समय नहीं दिखाया जा रहा।', 'ETA is not available yet; no estimated time is being guessed.')}</small>}
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.65rem' }}>
            {!sharingPickup ? (
              <button type="button" className="btn btn-primary" disabled={busy || !['ACCEPTED', 'EN_ROUTE', 'ARRIVED'].includes(tracking.status)} onClick={() => void enablePickupSharing()}>
                {t('अपनी पिकअप लोकेशन साझा करें', 'Share my pickup location')}
              </button>
            ) : (
              <button type="button" className="btn btn-outline" disabled={busy} onClick={() => void revokePickupSharing()}>
                {t('लोकेशन साझा करना बंद करें', 'Stop sharing my location')}
              </button>
            )}
          </div>
          <small style={{ display: 'block', marginTop: '0.4rem' }}>{t('आपकी लोकेशन साझा करना वैकल्पिक है। केवल इस बुकिंग के assigned collector को दिखाई जाएगी और अनुमति वापस लेने पर मिटा दी जाएगी।', 'Sharing your location is optional. Only this booking’s assigned collector can see it; revoking consent clears it.')}</small>
        </>
      )}
      {message && <p role="status" style={{ margin: '0.45rem 0 0' }}>{message}</p>}
      {error && <p role="alert" style={{ margin: '0.45rem 0 0' }}>{error}</p>}
    </section>
  );
};
