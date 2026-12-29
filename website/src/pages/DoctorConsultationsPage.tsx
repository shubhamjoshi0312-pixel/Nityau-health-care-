import React, { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest } from '../api/client';
import { useLanguage } from '../context/LanguageContext';

type Doctor = {
  id: string;
  displayName: string;
  qualification?: string | null;
  registrationNumberMasked?: string | null;
  registrationAuthority?: string | null;
  yearsOfExperience?: number | null;
  city?: string | null;
  videoFeePaise: number;
  audioFeePaise: number;
  availability: 'ONLINE' | 'BUSY' | 'OFFLINE';
  canAcceptLiveCalls: boolean;
};

type DoctorListResponse = { items: Doctor[] };

const formatFee = (paise: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(paise / 100);

export const DoctorConsultationsPage: React.FC = () => {
  const { t, language } = useLanguage();
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [availabilityFilter, setAvailabilityFilter] = useState<'ALL' | 'ONLINE' | 'BUSY' | 'OFFLINE'>('ALL');
  const hasLoadedDoctors = useRef(false);

  const filteredDoctors = doctors
    .filter((doctor) => {
      const query = search.trim().toLocaleLowerCase();
      const matchesSearch = !query || [doctor.displayName, doctor.qualification, doctor.registrationAuthority, doctor.city]
        .some((value) => value?.toLocaleLowerCase().includes(query));
      return matchesSearch && (availabilityFilter === 'ALL' || doctor.availability === availabilityFilter);
    })
    .sort((a, b) => {
      const rank = (status: Doctor['availability']) => status === 'ONLINE' ? 0 : status === 'BUSY' ? 1 : 2;
      return rank(a.availability) - rank(b.availability) || a.displayName.localeCompare(b.displayName);
    });

  const loadDoctors = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const response = await apiRequest<DoctorListResponse>('/doctors', { method: 'GET' });
      setDoctors(Array.isArray(response.items) ? response.items : []);
      hasLoadedDoctors.current = true;
      setError(null);
    } catch (cause) {
      // A background refresh must not hide the last known-good doctor directory
      // or replace it with a transient network error.
      if (!silent || !hasLoadedDoctors.current) {
        setError(cause instanceof Error ? cause.message : t('डॉक्टरों की सूची अभी उपलब्ध नहीं है।', 'The doctor list is not available right now.'));
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [language]);

  useEffect(() => {
    void loadDoctors();
    // Availability is time-sensitive: refresh quietly so ONLINE/BUSY/OFFLINE
    // labels do not remain stale while the patient keeps this page open.
    const refreshId = window.setInterval(() => { void loadDoctors(true); }, 30_000);
    return () => window.clearInterval(refreshId);
  }, [loadDoctors]);

  return (
    <section style={{ maxWidth: 1040, margin: '0 auto', padding: '1.25rem 0' }}>
      <header className="card" style={{ marginBottom: '1rem' }}>
        <p style={{ color: 'var(--nitya-deep-emerald)', fontWeight: 700, marginTop: 0 }}>
          {t('सत्यापित डॉक्टर', 'VERIFIED DOCTORS')}
        </p>
        <h1 style={{ margin: '0 0 .5rem', color: 'var(--nitya-deep-emerald)' }}>
          {t('डॉक्टर से ऑनलाइन परामर्श', 'Online doctor consultation')}
        </h1>
        <p style={{ marginBottom: 0 }}>
          {t('यहाँ केवल प्रशासन द्वारा सत्यापित और सार्वजनिक रूप से स्वीकृत डॉक्टर दिखाए जाते हैं।', 'Only doctors verified and publicly approved by AYUVDWAR administration are shown here.')}
        </p>
      </header>

      <div className="card" role="status" style={{ borderColor: 'var(--nitya-gold)', marginBottom: '1rem' }}>
        <strong>{t('ऑनलाइन भुगतान अभी सक्रिय नहीं है।', 'Online consultation payments are not enabled yet.')}</strong>
        <p style={{ margin: '.4rem 0 0' }}>
          {t('इसलिए अभी कॉल बुक या डॉक्टर को रिंग नहीं किया जा सकता। भुगतान और रिफंड की सुरक्षित व्यवस्था पूरी होने के बाद ही बुकिंग शुरू होगी।', 'Calls cannot be booked and doctors will not be rung yet. Booking will open only after secure payment and refund handling is implemented.')}
        </p>
      </div>

      {!loading && !error && doctors.length > 0 && (
        <div className="card" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: '.75rem', marginBottom: '1rem' }}>
          <label style={{ display: 'grid', gap: '.35rem' }}>
            <span>{t('डॉक्टर खोजें', 'Search doctors')}</span>
            <input value={search} onChange={(event) => setSearch(event.target.value)} type="search" placeholder={t('नाम, योग्यता या शहर', 'Name, qualification or city')} />
          </label>
          <label style={{ display: 'grid', gap: '.35rem' }}>
            <span>{t('उपलब्धता', 'Availability')}</span>
            <select value={availabilityFilter} onChange={(event) => setAvailabilityFilter(event.target.value as typeof availabilityFilter)}>
              <option value="ALL">{t('सभी डॉक्टर', 'All doctors')}</option>
              <option value="ONLINE">{t('अभी ऑनलाइन', 'Online now')}</option>
              <option value="BUSY">{t('व्यस्त', 'Busy')}</option>
              <option value="OFFLINE">{t('ऑफलाइन', 'Offline')}</option>
            </select>
          </label>
        </div>
      )}
      {loading && <div className="card" role="status">{t('डॉक्टरों की सूची लोड हो रही है…', 'Loading doctors…')}</div>}
      {error && (
        <div className="card" role="alert">
          <p>{error}</p>
          <button type="button" className="btn btn-primary" onClick={() => void loadDoctors()}>
            {t('दोबारा प्रयास करें', 'Try again')}
          </button>
        </div>
      )}
      {!loading && !error && doctors.length === 0 && (
        <div className="card" role="status">
          {t('अभी कोई सत्यापित डॉक्टर ऑनलाइन परामर्श के लिए सूचीबद्ध नहीं है। कृपया बाद में देखें।', 'No verified doctors are currently listed for online consultation. Please check again later.')}
        </div>
      )}
      {!loading && !error && doctors.length > 0 && filteredDoctors.length === 0 && (
        <div className="card" role="status">{t('आपकी खोज से मेल खाते डॉक्टर नहीं मिले। फ़िल्टर बदलकर देखें।', 'No doctors match your search. Try changing the filters.')}</div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: '1rem' }}>
        {filteredDoctors.map((doctor) => (
          <article className="card" key={doctor.id} style={{ display: 'flex', flexDirection: 'column', gap: '.55rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '.5rem' }}>
              <h2 style={{ margin: 0, fontSize: '1.15rem', color: 'var(--nitya-deep-emerald)' }}>{doctor.displayName}</h2>
              <span className="badge badge-gold">{t('सत्यापित', 'Verified')}</span>
            </div>
            <p style={{ margin: 0 }}>{doctor.qualification || t('योग्यता विवरण उपलब्ध नहीं', 'Qualification not listed')}</p>
            {doctor.registrationNumberMasked && (
              <small>{t('पंजीकरण', 'Registration')}: {doctor.registrationNumberMasked}</small>
            )}
            {doctor.registrationAuthority && <small>{doctor.registrationAuthority}</small>}
            <small>{doctor.yearsOfExperience ? t(`${doctor.yearsOfExperience} वर्ष अनुभव`, `${doctor.yearsOfExperience} years experience`) : ''} {doctor.city ? `• ${doctor.city}` : ''}</small>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '.5rem', marginTop: '.25rem' }}>
              <span className="badge">{t('वीडियो', 'Video')}: {formatFee(doctor.videoFeePaise)}</span>
              <span className="badge">{t('ऑडियो', 'Audio')}: {formatFee(doctor.audioFeePaise)}</span>
            </div>
            <p style={{ margin: '.25rem 0 0', fontWeight: 700 }}>
              {doctor.availability === 'ONLINE'
                ? t('अभी ऑनलाइन', 'Online now')
                : doctor.availability === 'BUSY'
                  ? t('अभी परामर्श में व्यस्त', 'Currently in consultation')
                  : t('अभी ऑफलाइन', 'Offline')}
            </p>
            <button type="button" className="btn btn-secondary" disabled title={t('भुगतान सुविधा सक्रिय होने पर उपलब्ध होगा', 'Available after payment is enabled')}>
              {t('परामर्श बुकिंग जल्द उपलब्ध', 'Consultation booking coming soon')}
            </button>
          </article>
        ))}
      </div>
    </section>
  );
};
