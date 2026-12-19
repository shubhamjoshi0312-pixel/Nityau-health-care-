import React, { useCallback, useEffect, useRef, useState } from 'react';
import { labCollectorApi } from '../api/labCollector.api';
import { useLanguage } from '../context/LanguageContext';

interface Props { onNavigateHome: () => void; }

function collectorStatusLabel(status: string, t: (hi: string, en: string) => string): string {
  const labels: Record<string, [string, string]> = {
    ASSIGNED: ['नई नियुक्ति', 'New assignment'], ACCEPTED: ['स्वीकार की गई', 'Accepted'],
    EN_ROUTE: ['रास्ते में', 'On the way'], ARRIVED: ['पहुँच गया', 'Arrived'],
    SAMPLE_COLLECTED: ['सैंपल ले लिया', 'Sample collected'], DECLINED: ['अस्वीकार की गई', 'Declined'],
  };
  const label = labels[status];
  return label ? t(label[0], label[1]) : t('स्थिति अपडेट हो रही है', 'Status updating');
}

export const LabCollectorDashboard: React.FC<Props> = ({ onNavigateHome }) => {
  const { t } = useLanguage();
  const [assignments, setAssignments] = useState<Awaited<ReturnType<typeof labCollectorApi.listMyAssignments>>>([]);
  const [pickupLocations, setPickupLocations] = useState<Record<string, Awaited<ReturnType<typeof labCollectorApi.getPatientPickupLocation>>>>({});
  const [sharingAssignmentId, setSharingAssignmentId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pickupOtpInputs, setPickupOtpInputs] = useState<Record<string, string>>({});
  const [specimenBarcodeInputs, setSpecimenBarcodeInputs] = useState<Record<string, string>>({});
  const [specimenTypeInputs, setSpecimenTypeInputs] = useState<Record<string, 'EDTA' | 'SERUM' | 'FLUORIDE' | 'URINE' | 'OTHER'>>({});
  const [availability, setAvailability] = useState<Awaited<ReturnType<typeof labCollectorApi.getMyAvailability>> | null>(null);
  const [servicePinCodesText, setServicePinCodesText] = useState('');
  const [etaMinutesText, setEtaMinutesText] = useState('25');
  const lastSentAt = useRef(0);

  const refresh = useCallback(async () => {
    try {
      const rows = await labCollectorApi.listMyAssignments();
      setAssignments(rows);
      try {
        const live = await labCollectorApi.getMyAvailability();
        setAvailability(live);
      } catch {
        // Keep the last known status; assignment refresh must remain available.
      }

      const activeRows = rows.filter((row) => ['ACCEPTED', 'EN_ROUTE', 'ARRIVED'].includes(row.status));
      const locations = await Promise.all(activeRows.map(async (row) => {
        try { return [row.id, await labCollectorApi.getPatientPickupLocation(row.id)] as const; }
        catch { return [row.id, null] as const; }
      }));
      setPickupLocations(Object.fromEntries(locations.filter((entry) => entry[1] !== null) as Array<[string, NonNullable<typeof locations[number][1]>]>));
    } catch (err) {
      setError(t('कलेक्टर की बुकिंग लोड नहीं हुई। कृपया फिर प्रयास करें।', 'Could not load collector assignments. Please try again.'));
    }
  }, [t]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 15_000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    let active = true;
    void labCollectorApi.getMyAvailability().then((live) => {
      if (!active) return;
      setAvailability(live);
      setServicePinCodesText(live.servicePinCodes.join(', '));
      if (live.etaMinutes != null) setEtaMinutesText(String(live.etaMinutes));
    }).catch(() => {
      if (active) setError(t('लाइव उपलब्धता अभी लोड नहीं हुई।', 'Live availability could not be loaded.'));
    });
    return () => { active = false; };
  }, [t]);

  useEffect(() => {
    if (!availability || !['ONLINE', 'BUSY'].includes(availability.status)) return;
    const timer = window.setInterval(() => {
      void labCollectorApi.heartbeatAvailability().catch(() => {
        setError(t('लाइव उपलब्धता कनेक्शन टूट गया। ऐप खुला रखें और इंटरनेट जाँचें।', 'Live availability heartbeat failed. Keep the app open and check internet.'));
      });
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [availability?.status, t]);

  const updateAvailability = async (status: 'ONLINE' | 'BUSY' | 'OFFLINE') => {
    const servicePinCodes = [...new Set(servicePinCodesText.split(',').map((pin) => pin.trim()).filter(Boolean))];
    if (!servicePinCodes.length || servicePinCodes.some((pin) => !/^[1-9]\d{5}$/.test(pin))) {
      setError(t('सेवा क्षेत्र के सही 6-अंकीय PIN Code दर्ज करें।', 'Enter one or more valid 6-digit service PIN codes.'));
      return;
    }
    const etaMinutes = Number(etaMinutesText);
    if (status !== 'OFFLINE' && (!Number.isInteger(etaMinutes) || etaMinutes < 1 || etaMinutes > 240)) {
      setError(t('सही ETA मिनट दर्ज करें।', 'Enter a valid ETA in minutes.'));
      return;
    }
    setBusyId('availability'); setError(''); setNotice('');
    try {
      const updated = await labCollectorApi.updateMyAvailability({
        status,
        servicePinCodes,
        serviceRadiusKm: availability?.serviceRadiusKm ?? 10,
        ...(status === 'OFFLINE' ? {} : { etaMinutes }),
      });
      setAvailability(updated);
      setNotice(status === 'ONLINE' ? t('आप अब ऑनलाइन हैं और तुरंत कलेक्शन ले सकते हैं।', 'You are online and can accept instant collections.')
        : status === 'BUSY' ? t('आप व्यस्त हैं। नई Instant Booking अस्थायी रूप से रुकी है।', 'You are busy. New instant bookings are temporarily paused.')
        : t('आप ऑफलाइन हैं। मरीज केवल बाद की बुकिंग कर सकेंगे।', 'You are offline. Patients can only schedule for later.'));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('लाइव उपलब्धता सेव नहीं हुई।', 'Could not save live availability.'));
    } finally { setBusyId(null); }
  };

  const sendLocation = useCallback((position: GeolocationPosition) => {
    if (!sharingAssignmentId) return;
    const now = Date.now();
    if (now - lastSentAt.current < 10_000) return;
    lastSentAt.current = now;
    void labCollectorApi.updateCollectorLocation(sharingAssignmentId, {
      latitude: position.coords.latitude,
      longitude: position.coords.longitude,
      ...(Number.isFinite(position.coords.accuracy) ? { accuracyM: Math.round(position.coords.accuracy) } : {}),
      consentConfirmed: true,
    }).catch(() => setError(t('GPS अपडेट नहीं हो सका। अनुमति और इंटरनेट जाँचें।', 'Could not update GPS. Check permission and internet.')));
  }, [sharingAssignmentId, t]);

  useEffect(() => {
    if (!sharingAssignmentId || !navigator.geolocation) return;
    const watchId = navigator.geolocation.watchPosition(
      sendLocation,
      () => setError(t('GPS अनुमति नहीं मिली। Browser location permission चालू करें।', 'GPS permission was denied. Enable location permission in your browser.')),
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 15_000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [sharingAssignmentId, sendLocation, t]);

  const respond = async (assignmentId: string, accept: boolean) => {
    setBusyId(assignmentId); setError(''); setNotice('');
    try {
      await labCollectorApi.respond(assignmentId, accept);
      setNotice(accept ? t('काम स्वीकार हो गया।', 'Assignment accepted.') : t('काम अस्वीकार कर दिया गया।', 'Assignment declined.'));
      await refresh();
    } catch (err) { setError(t('जवाब सेव नहीं हुआ। कृपया फिर प्रयास करें।', 'Could not save your response. Please try again.')); }
    finally { setBusyId(null); }
  };

  const scanSpecimen = async (assignmentId: string) => {
    const barcode = (specimenBarcodeInputs[assignmentId] ?? '').trim();
    const specimenType = specimenTypeInputs[assignmentId] ?? 'EDTA';
    if (!/^[A-Za-z0-9_-]{6,64}$/.test(barcode)) {
      setError(t('बारकोड कम से कम 6 अक्षरों का होना चाहिए।', 'Barcode must be at least 6 characters.'));
      return;
    }
    setBusyId(assignmentId); setError(''); setNotice('');
    try {
      await labCollectorApi.scanSpecimenBarcode(assignmentId, barcode, specimenType);
      setSpecimenBarcodeInputs((current) => ({ ...current, [assignmentId]: '' }));
      setNotice(t('वायल बारकोड बुकिंग से लिंक हो गया। अगला वायल स्कैन करें।', 'Vial barcode linked to booking. Scan the next vial.'));
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('बारकोड लिंक नहीं हुआ।', 'Could not link barcode.'));
    } finally { setBusyId(null); }
  };

  const updateStatus = async (assignmentId: string, status: 'EN_ROUTE' | 'ARRIVED') => {
    setBusyId(assignmentId); setError(''); setNotice('');
    try {
      await labCollectorApi.updateStatus(assignmentId, status);
      setNotice(status === 'EN_ROUTE' ? t('आप रास्ते में हैं।', 'You are now en route.') : t('मरीज के स्थान पर पहुँचने की स्थिति अपडेट हो गई।', 'Arrival status updated.'));
      await refresh();
    } catch (err) { setError(t('स्थिति अपडेट नहीं हुई। कृपया फिर प्रयास करें।', 'Could not update assignment status. Please try again.')); }
    finally { setBusyId(null); }
  };

  const verifyPickup = async (assignmentId: string) => {
    const otp = (pickupOtpInputs[assignmentId] ?? '').trim();
    if (!/^\d{4}$/.test(otp)) {
      setError(t('मरीज के ऐप में दिख रहा 4-अंकीय कोड दर्ज करें।', 'Enter the 4-digit code shown in the patient app.'));
      return;
    }
    setBusyId(assignmentId); setError(''); setNotice('');
    try {
      await labCollectorApi.verifyPickupOtp(assignmentId, otp);
      setPickupOtpInputs((current) => ({ ...current, [assignmentId]: '' }));
      if (sharingAssignmentId === assignmentId) setSharingAssignmentId(null);
      setNotice(t('कोड सही है। सैंपल कलेक्शन सत्यापित हुआ और GPS बंद कर दी गई।', 'Code verified. Sample collection confirmed and GPS tracking stopped.'));
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('कोड सत्यापित नहीं हुआ।', 'Pickup code could not be verified.'));
    } finally { setBusyId(null); }
  };

  const enableLocation = async (assignmentId: string) => {
    if (!navigator.geolocation) { setError(t('इस डिवाइस में GPS उपलब्ध नहीं है।', 'GPS is not available on this device.')); return; }
    setBusyId(assignmentId); setError(''); setNotice('');
    try {
      await labCollectorApi.setCollectorLocationConsent(assignmentId, true);
      setSharingAssignmentId(assignmentId);
      setNotice(t('आपकी अनुमति सेव हो गई। GPS केवल इस बुकिंग के मरीज को दिखाई जाएगी।', 'Consent saved. GPS is visible only to the patient for this booking.'));
    } catch (err) { setError(t('लोकेशन अनुमति सेव नहीं हुई। कृपया फिर प्रयास करें।', 'Could not save location permission. Please try again.')); }
    finally { setBusyId(null); }
  };

  const disableLocation = async (assignmentId: string) => {
    setBusyId(assignmentId); setError(''); setNotice('');
    try {
      await labCollectorApi.setCollectorLocationConsent(assignmentId, false);
      setSharingAssignmentId(null);
      setNotice(t('लोकेशन साझा करना बंद कर दिया गया और पुरानी GPS लोकेशन मिटा दी गई।', 'Location sharing stopped and previous GPS points were cleared.'));
    } catch (err) { setError(t('लोकेशन साझा करना बंद नहीं हुआ। कृपया फिर प्रयास करें।', 'Could not stop location sharing. Please try again.')); }
    finally { setBusyId(null); }
  };

  return (
    <main className="page-container" style={{ maxWidth: '900px', margin: '0 auto', padding: '1rem' }}>
      <header className="page-toolbar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
        <div><h1 style={{ margin: 0 }}>{t('लैब कलेक्टर कार्य', 'Lab Collector Work')}</h1><p style={{ margin: '0.3rem 0 0' }}>{t('अपनी नियुक्तियाँ स्वीकार करें और सैंपल कलेक्शन की स्थिति अपडेट करें।', 'Accept assigned jobs and update sample collection progress.')}</p></div>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button type="button" className="btn btn-outline" onClick={() => void refresh()}>{t('रीफ्रेश', 'Refresh')}</button>
          <button type="button" className="btn btn-outline" onClick={onNavigateHome}>{t('मुखपृष्ठ', 'Home')}</button>
        </div>
      </header>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {notice && <div className="alert alert-success" role="status">{notice}</div>}
      <section className="card" style={{ marginBottom: '0.85rem' }} aria-live="polite">
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <strong>{t('मेरी लाइव उपलब्धता', 'My Live Availability')}</strong>
          <span className={availability?.status === 'ONLINE' ? 'badge badge-verified' : 'badge badge-gold'}>{availability?.status ?? 'OFFLINE'}</span>
        </div>
        <label style={{ display: 'block', marginTop: '0.65rem' }}>
          {t('सेवा क्षेत्र के PIN Code (कॉमा लगाकर)', 'Service area PIN codes (comma separated)')}
          <input value={servicePinCodesText} onChange={(event) => setServicePinCodesText(event.target.value.replace(/[^0-9,\s]/g, '').slice(0, 240))} placeholder="जैसे 321611, 321612" />
        </label>
        <label style={{ display: 'block', marginTop: '0.5rem' }}>
          {t('अनुमानित समय (मिनट)', 'Estimated arrival (minutes)')}
          <input type="number" min={1} max={240} value={etaMinutesText} onChange={(event) => setEtaMinutesText(event.target.value)} />
        </label>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.75rem' }}>
          <button type="button" className="btn btn-primary" disabled={busyId === 'availability'} onClick={() => void updateAvailability('ONLINE')}>{t('🟢 ऑनलाइन', '🟢 Online')}</button>
          <button type="button" className="btn btn-outline" disabled={busyId === 'availability'} onClick={() => void updateAvailability('BUSY')}>{t('🟡 व्यस्त', '🟡 Busy')}</button>
          <button type="button" className="btn btn-outline" disabled={busyId === 'availability'} onClick={() => void updateAvailability('OFFLINE')}>{t('⚪ ऑफलाइन', '⚪ Offline')}</button>
        </div>
        <small style={{ display: 'block', marginTop: '0.5rem' }}>{t('ऑनलाइन स्थिति 90 सेकंड के heartbeat से सत्यापित होती है। लैब का अपना Accepting ON/OFF नियंत्रण भी लागू रहेगा।', 'Online status is heartbeat-verified every 90 seconds. The lab’s own Accepting ON/OFF control also applies.')}</small>
      </section>
      {assignments.length === 0 ? <section className="card"><p>{t('अभी कोई कलेक्शन नियुक्ति नहीं है। नई नियुक्ति मिलने पर यहाँ दिखाई देगी।', 'No collection assignments yet. New assignments will appear here.')}</p></section> : (
        <div style={{ display: 'grid', gap: '0.85rem' }}>
          {assignments.map((assignment) => {
            const pickup = pickupLocations[assignment.id];
            const active = ['ACCEPTED', 'EN_ROUTE', 'ARRIVED'].includes(assignment.status);
            return (
              <article className="card" key={assignment.id}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <strong>{t('बुकिंग:', 'Booking:')} {assignment.bookingId.slice(0, 8).toUpperCase()}</strong>
                  <span className="badge badge-gold">{collectorStatusLabel(assignment.status, t)}</span>
                </div>
                {assignment.status === 'ASSIGNED' && <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.75rem' }}>
                  <button type="button" className="btn btn-primary" disabled={busyId === assignment.id} onClick={() => void respond(assignment.id, true)}>{t('काम स्वीकार करें', 'Accept job')}</button>
                  <button type="button" className="btn btn-outline" disabled={busyId === assignment.id} onClick={() => void respond(assignment.id, false)}>{t('अस्वीकार करें', 'Decline')}</button>
                </div>}
                {active && <>
                  {pickup?.location?.latitude != null && pickup.location.longitude != null ? (
                    <p style={{ margin: '0.7rem 0' }}>
                      <strong>{t('मरीज की साझा की गई लोकेशन:', 'Patient-shared pickup location:')}</strong>{' '}
                      <a href={`https://www.google.com/maps?q=${pickup.location.latitude},${pickup.location.longitude}`} target="_blank" rel="noopener noreferrer">{t('मैप पर खोलें', 'Open map')}</a>
                      <small style={{ display: 'block' }}>{t('अपडेट:', 'Updated:')} {new Date(pickup.location.recordedAt).toLocaleTimeString('en-IN')}</small>
                    </p>
                  ) : <p style={{ margin: '0.6rem 0' }}>{t('मरीज ने अभी GPS लोकेशन साझा नहीं की है।', 'The patient has not shared GPS pickup location.')}</p>}
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    {assignment.status === 'ACCEPTED' && <button type="button" className="btn btn-primary" disabled={busyId === assignment.id} onClick={() => void updateStatus(assignment.id, 'EN_ROUTE')}>{t('रास्ते में हूँ', 'Start route')}</button>}
                    {assignment.status === 'EN_ROUTE' && <button type="button" className="btn btn-primary" disabled={busyId === assignment.id} onClick={() => void updateStatus(assignment.id, 'ARRIVED')}>{t('पहुँच गया', 'Arrived')}</button>}
                    {assignment.status === 'ARRIVED' && (
                      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', width: '100%', marginTop: '0.5rem' }}>
                        <input aria-label={t('मरीज का 4-अंकीय पिकअप कोड', 'Patient 4-digit pickup code')} inputMode="numeric" autoComplete="one-time-code" maxLength={4} value={pickupOtpInputs[assignment.id] ?? ''} onChange={(event) => setPickupOtpInputs((current) => ({ ...current, [assignment.id]: event.target.value.replace(/\D/g, '').slice(0, 4) }))} placeholder={t('4-अंकीय कोड', '4-digit code')} />
                        <button type="button" className="btn btn-primary" disabled={busyId === assignment.id || (pickupOtpInputs[assignment.id] ?? '').length !== 4} onClick={() => void verifyPickup(assignment.id)}>{t('कोड सत्यापित करें', 'Verify code')}</button>
                      </div>
                    )}
                    {!sharingAssignmentId || sharingAssignmentId !== assignment.id ? (
                      <button type="button" className="btn btn-outline" disabled={busyId === assignment.id} onClick={() => void enableLocation(assignment.id)}>{t('अपनी GPS लोकेशन साझा करें', 'Share my GPS location')}</button>
                    ) : (
                      <button type="button" className="btn btn-outline" disabled={busyId === assignment.id} onClick={() => void disableLocation(assignment.id)}>{t('GPS साझा करना बंद करें', 'Stop GPS sharing')}</button>
                    )}
                  </div>
                  <small style={{ display: 'block', marginTop: '0.5rem' }}>{t('GPS साझा करना वैकल्पिक है। यह केवल सक्रिय नियुक्ति के दौरान मरीज को दिखेगा।', 'GPS sharing is optional and visible to the patient only during this active assignment.')}</small>
                </>}
                {assignment.status === 'SAMPLE_COLLECTED' && (
                  <div style={{ marginTop: '0.8rem', padding: '0.75rem', border: '1px solid var(--nitya-border-muted)', borderRadius: '10px' }}>
                    <strong>{t('वायल बारकोड लिंक करें', 'Link specimen vial barcode')}</strong>
                    <input
                      value={specimenBarcodeInputs[assignment.id] ?? ''}
                      onChange={(event) => setSpecimenBarcodeInputs((current) => ({ ...current, [assignment.id]: event.target.value.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) }))}
                      placeholder={t('स्कैनर से बारकोड पढ़ें या दर्ज करें', 'Scan or enter barcode')}
                      aria-label={t('वायल बारकोड', 'Vial barcode')}
                      autoComplete="off"
                    />
                    <select
                      value={specimenTypeInputs[assignment.id] ?? 'EDTA'}
                      onChange={(event) => setSpecimenTypeInputs((current) => ({ ...current, [assignment.id]: event.target.value as 'EDTA' | 'SERUM' | 'FLUORIDE' | 'URINE' | 'OTHER' }))}
                    >
                      <option value="EDTA">EDTA</option>
                      <option value="SERUM">SERUM</option>
                      <option value="FLUORIDE">FLUORIDE</option>
                      <option value="URINE">URINE</option>
                      <option value="OTHER">OTHER</option>
                    </select>
                    <button type="button" className="btn btn-primary" disabled={busyId === assignment.id || (specimenBarcodeInputs[assignment.id] ?? '').trim().length < 6} onClick={() => void scanSpecimen(assignment.id)}>{t('बारकोड लिंक करें', 'Link barcode')}</button>
                    <small style={{ display: 'block', marginTop: '0.4rem' }}>{t('हर वायल को अलग स्कैन करें। ब्लूटूथ बारकोड स्कैनर भी टेक्स्ट इनपुट की तरह काम करेगा।', 'Scan each vial separately. A Bluetooth barcode scanner can type directly into this field.')}</small>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
};
