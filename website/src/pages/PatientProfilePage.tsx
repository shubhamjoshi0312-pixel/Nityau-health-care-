import React, { useCallback, useEffect, useState } from 'react';
import { ApiClientError } from '../api/client';
import { patientApi } from '../api/patient.api';
import type { PatientProfile } from '../api/types';
import type { AppPageRoute } from '../components/Navbar';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';

interface PatientProfilePageProps {
  onNavigate: (route: AppPageRoute) => void;
}

type ProfileForm = {
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  gender: '' | 'MALE' | 'FEMALE' | 'OTHER' | 'PREFER_NOT_TO_SAY';
  bloodGroup: string;
  addressLine1: string;
  city: string;
  state: string;
  pincode: string;
};

const EMPTY_FORM: ProfileForm = {
  firstName: '',
  lastName: '',
  dateOfBirth: '',
  gender: '',
  bloodGroup: '',
  addressLine1: '',
  city: '',
  state: '',
  pincode: '',
};

function toForm(profile: PatientProfile): ProfileForm {
  const nameParts = (profile.fullName || '').trim().split(/\s+/).filter(Boolean);
  return {
    firstName: profile.firstName || nameParts[0] || '',
    lastName: profile.lastName || nameParts.slice(1).join(' '),
    dateOfBirth: profile.dateOfBirth ? profile.dateOfBirth.slice(0, 10) : '',
    gender:
      profile.gender === 'MALE' ||
      profile.gender === 'FEMALE' ||
      profile.gender === 'OTHER' ||
      profile.gender === 'PREFER_NOT_TO_SAY'
        ? profile.gender
        : '',
    bloodGroup: profile.bloodGroupDisplay || profile.bloodGroup || '',
    addressLine1: profile.address?.line1 || '',
    city: profile.address?.city || '',
    state: profile.address?.state || '',
    pincode: profile.address?.pincode || '',
  };
}

export const PatientProfilePage: React.FC<PatientProfilePageProps> = ({ onNavigate }) => {
  const { user, isInitializing } = useAuth();
  const { t } = useLanguage();
  const [profile, setProfile] = useState<PatientProfile | null>(null);
  const [form, setForm] = useState<ProfileForm>(EMPTY_FORM);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadProfile = useCallback(async () => {
    if (!user || user.role !== 'PATIENT') {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const result = await patientApi.getProfile();
      setProfile(result);
      setForm(toForm(result));
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : t('प्रोफ़ाइल लोड नहीं हो सकी।', 'Could not load your profile.')
      );
    } finally {
      setIsLoading(false);
    }
  }, [user, t]);

  useEffect(() => {
    if (!isInitializing) void loadProfile();
  }, [isInitializing, loadProfile]);

  const updateField = (key: keyof ProfileForm, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
    setSuccessMsg(null);
  };

  const handleSave = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSaving(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const updated = await patientApi.updateProfile({
        ...(form.firstName.trim() ? { firstName: form.firstName.trim() } : {}),
        ...(form.lastName.trim() ? { lastName: form.lastName.trim() } : {}),
        ...(form.dateOfBirth ? { dateOfBirth: form.dateOfBirth } : {}),
        ...(form.gender ? { gender: form.gender } : {}),
        ...(form.bloodGroup ? { bloodGroup: form.bloodGroup } : {}),
        ...(form.addressLine1.trim() ? { addressLine1: form.addressLine1.trim() } : {}),
        ...(form.city.trim() ? { city: form.city.trim() } : {}),
        ...(form.state.trim() ? { state: form.state.trim() } : {}),
        ...(form.pincode.trim() ? { pincode: form.pincode.trim() } : {}),
      });
      setProfile(updated);
      setForm(toForm(updated));
      setSuccessMsg(t('आपकी प्रोफ़ाइल सुरक्षित रूप से अपडेट हो गई है।', 'Your profile was saved successfully.'));
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : t('प्रोफ़ाइल सेव नहीं हो सकी। कृपया दोबारा प्रयास करें।', 'Could not save your profile. Please try again.')
      );
    } finally {
      setIsSaving(false);
    }
  };

  const fieldStyle: React.CSSProperties = {
    width: '100%',
    boxSizing: 'border-box',
    padding: '0.75rem',
    border: '1px solid var(--nitya-border)',
    borderRadius: 'var(--radius-sm)',
    background: 'var(--nitya-surface, #fff)',
    color: 'var(--nitya-text-primary)',
    font: 'inherit',
  };

  if (isInitializing || isLoading) {
    return <section className="card" aria-live="polite">{t('प्रोफ़ाइल लोड हो रही है…', 'Loading your profile…')}</section>;
  }

  if (!user) {
    return (
      <section className="card">
        <h1>{t('मरीज़ प्रोफ़ाइल', 'Patient Profile')}</h1>
        <p>{t('अपनी प्रोफ़ाइल देखने के लिए पहले लॉगिन करें।', 'Please sign in to view your profile.')}</p>
        <button className="btn btn-primary" onClick={() => onNavigate({ page: 'AUTH', initialMode: 'LOGIN' })}>
          {t('लॉगिन करें', 'Sign in')}
        </button>
      </section>
    );
  }

  if (user.role !== 'PATIENT') {
    return (
      <section className="card">
        <h1>{t('मरीज़ प्रोफ़ाइल', 'Patient Profile')}</h1>
        <p>{t('यह पृष्ठ केवल मरीज़ खातों के लिए है।', 'This page is available to patient accounts only.')}</p>
      </section>
    );
  }

  return (
    <section style={{ maxWidth: 860, margin: '0 auto' }}>
      <div className="card" style={{ marginBottom: '1rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
          <div>
            <h1 style={{ margin: '0 0 0.35rem' }}>{t('मेरी मरीज़ प्रोफ़ाइल', 'My Patient Profile')}</h1>
            <p style={{ margin: 0, color: 'var(--nitya-text-secondary)' }}>{t('अपनी जानकारी देखें और ज़रूरत पड़ने पर अपडेट करें।', 'View and update your personal details.')}</p>
          </div>
          <span className="badge badge-verified">{profile?.patientId || 'Patient'}</span>
        </div>
        <div style={{ marginTop: '1.2rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.4rem', fontSize: '0.9rem' }}>
            <strong>{t('प्रोफ़ाइल पूरी', 'Profile completion')}</strong>
            <strong>{Math.max(0, Math.min(100, profile?.profileCompletionPercentage || 0))}%</strong>
          </div>
          <div style={{ height: 9, background: 'var(--nitya-soft-sage)', borderRadius: 99, overflow: 'hidden' }}>
            <div style={{ width: `${Math.max(0, Math.min(100, profile?.profileCompletionPercentage || 0))}%`, height: '100%', background: 'var(--nitya-deep-emerald)', borderRadius: 99 }} />
          </div>
        </div>
      </div>

      <form className="card" onSubmit={handleSave}>
        <h2 style={{ marginTop: 0 }}>{t('व्यक्तिगत जानकारी', 'Personal information')}</h2>
        <div className="grid-2">
          <label>{t('पहला नाम', 'First name')}<input required maxLength={80} autoComplete="given-name" style={fieldStyle} value={form.firstName} onChange={(e) => updateField('firstName', e.target.value)} /></label>
          <label>{t('अंतिम नाम', 'Last name')}<input maxLength={80} autoComplete="family-name" style={fieldStyle} value={form.lastName} onChange={(e) => updateField('lastName', e.target.value)} /></label>
          <label>{t('जन्म तिथि', 'Date of birth')}<input type="date" style={fieldStyle} value={form.dateOfBirth} onChange={(e) => updateField('dateOfBirth', e.target.value)} /></label>
          <label>{t('लिंग', 'Gender')}<select style={fieldStyle} value={form.gender} onChange={(e) => updateField('gender', e.target.value)}><option value="">{t('चुनें', 'Select')}</option><option value="MALE">{t('पुरुष', 'Male')}</option><option value="FEMALE">{t('महिला', 'Female')}</option><option value="OTHER">{t('अन्य', 'Other')}</option><option value="PREFER_NOT_TO_SAY">{t('बताना नहीं चाहते', 'Prefer not to say')}</option></select></label>
          <label>{t('ब्लड ग्रुप', 'Blood group')}<select style={fieldStyle} value={form.bloodGroup} onChange={(e) => updateField('bloodGroup', e.target.value)}><option value="">{t('चुनें', 'Select')}</option>{['A+','A-','B+','B-','AB+','AB-','O+','O-','UNKNOWN'].map((v) => <option key={v} value={v}>{v}</option>)}</select></label>
        </div>
        <h2>{t('पता', 'Address')}</h2>
        <div style={{ display: 'grid', gap: '0.9rem' }}>
          <label>{t('घर / सड़क का पता', 'Address line')}<input maxLength={200} autoComplete="street-address" style={fieldStyle} value={form.addressLine1} onChange={(e) => updateField('addressLine1', e.target.value)} /></label>
          <div className="grid-2">
            <label>{t('शहर / गाँव', 'City / Village')}<input maxLength={100} autoComplete="address-level2" style={fieldStyle} value={form.city} onChange={(e) => updateField('city', e.target.value)} /></label>
            <label>{t('राज्य', 'State')}<input maxLength={100} autoComplete="address-level1" style={fieldStyle} value={form.state} onChange={(e) => updateField('state', e.target.value)} /></label>
            <label>{t('पिन कोड', 'PIN code')}<input inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} autoComplete="postal-code" style={fieldStyle} value={form.pincode} onChange={(e) => updateField('pincode', e.target.value.replace(/\D/g, '').slice(0, 6))} /></label>
          </div>
        </div>
        {errorMsg && <div className="alert alert-error" role="alert" style={{ marginTop: '1rem' }}>{errorMsg}</div>}
        {successMsg && <div className="alert alert-success" role="status" style={{ marginTop: '1rem' }}>{successMsg}</div>}
        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', marginTop: '1.25rem' }}>
          <button className="btn btn-primary" type="submit" disabled={isSaving}>{isSaving ? t('सेव हो रहा है…', 'Saving…') : t('प्रोफ़ाइल सेव करें', 'Save profile')}</button>
          <button className="btn btn-outline" type="button" disabled={isSaving} onClick={() => profile && setForm(toForm(profile))}>{t('बदलाव रीसेट करें', 'Reset changes')}</button>
        </div>
        <p style={{ color: 'var(--nitya-text-secondary)', fontSize: '0.82rem', marginBottom: 0, marginTop: '1rem' }}>
          {t('केवल वही जानकारी भरें जिसे आप साझा करना चाहते हैं। वास्तविक स्वास्थ्य विवरण केवल आवश्यक होने पर जोड़ें।', 'Only enter information you intend to share. Add sensitive health details only when necessary.')}
        </p>
      </form>
    </section>
  );
};
