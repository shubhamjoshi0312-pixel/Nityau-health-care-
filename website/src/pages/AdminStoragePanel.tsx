import React, { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api/client';

type GoogleDriveStatus = {
  provider: string;
  status: string;
  isConfiguredInEnv: boolean;
  hasEncryptionKeyConfigured: boolean;
  isReadyForUploads: boolean;
  scope: string;
  rootFolderName: string;
  connectedAccountEmail?: string | null;
  connectedAt?: string | null;
  lastHealthCheckAt?: string | null;
  lastHealthCheckStatus?: string | null;
  lastErrorCode?: string | null;
  lastErrorMessage?: string | null;
};

const button: React.CSSProperties = {
  border: 0, borderRadius: 9, padding: '.65rem .9rem',
  fontWeight: 700, cursor: 'pointer', margin: '4px',
};

export default function AdminStoragePanel() {
  const [status, setStatus] = useState<GoogleDriveStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      setStatus(await apiRequest<GoogleDriveStatus>('/admin/storage/google-drive/status'));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Storage status लोड नहीं हुआ।');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const checkHealth = async () => {
    setBusy(true); setError(''); setNotice('');
    try {
      setStatus(await apiRequest<GoogleDriveStatus>('/admin/storage/google-drive/health-check', { method: 'POST', body: {} }));
      setNotice('Google Drive connection health check सफल रहा।');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Health check विफल हुआ।');
      await load();
    } finally {
      setBusy(false);
    }
  };

  const connect = async () => {
    setBusy(true); setError(''); setNotice('');
    // Open a tab immediately so browser popup protection does not discard the OAuth redirect.
    const popup = window.open('about:blank', '_blank');
    try {
      const auth = await apiRequest<{ authorizationUrl: string }>('/admin/storage/google-drive/auth-url', { method: 'POST', body: {} });
      if (!auth.authorizationUrl || !/^https:\/\/accounts\.google\.com\//.test(auth.authorizationUrl)) {
        throw new Error('Server ने सुरक्षित Google authorization URL नहीं दिया।');
      }
      if (popup) {
        popup.opener = null;
        popup.location.href = auth.authorizationUrl;
        setNotice('Google authorization नई टैब में खुल गया है। अनुमति पूरी होने के बाद यहाँ Refresh करें।');
      } else {
        window.location.assign(auth.authorizationUrl);
      }
    } catch (e) {
      if (popup) popup.close();
      setError(e instanceof Error ? e.message : 'Google Drive connect शुरू नहीं हो सका।');
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    const reason = window.prompt('Google Drive access revoke करने का कारण लिखें (कम से कम 3 अक्षर):');
    if (!reason || reason.trim().length < 3) return;
    if (!window.confirm('Google Drive credentials revoke होंगे। इसके बाद नए medical files upload/download नहीं होंगे। जारी रखें?')) return;
    setBusy(true); setError(''); setNotice('');
    try {
      setStatus(await apiRequest<GoogleDriveStatus>('/admin/storage/google-drive/revoke', {
        method: 'POST', body: { reason: reason.trim() },
      }));
      setNotice('Google Drive credentials revoke कर दिए गए।');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Credentials revoke नहीं हुए।');
    } finally {
      setBusy(false);
    }
  };

  const ready = Boolean(status?.isReadyForUploads);
  return (
    <section style={{ background: '#fff', border: '1px solid #dce9e3', borderRadius: 16, padding: 16, marginTop: 12 }}>
      <h2>Private Medical Storage · Google Drive</h2>
      <p>यह नियंत्रण केवल Super Admin के लिए है। मरीजों की फाइलें निजी Google Drive folder में रखी जाती हैं; इस स्क्रीन पर कोई medical document या OAuth token नहीं दिखाया जाता।</p>
      {error && <p role="alert" style={{ color: '#a22' }}>{error}</p>}
      {notice && <p role="status" style={{ color: '#17633f' }}>{notice}</p>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: 10 }}>
        <div style={{ background: '#f5faf7', borderRadius: 10, padding: 12 }}>
          <small>Connection</small><div><strong>{status?.status || 'लोड हो रहा है…'}</strong></div>
        </div>
        <div style={{ background: '#f5faf7', borderRadius: 10, padding: 12 }}>
          <small>Upload readiness</small><div><strong>{status ? (ready ? 'Ready' : 'Not ready') : '—'}</strong></div>
        </div>
        <div style={{ background: '#f5faf7', borderRadius: 10, padding: 12 }}>
          <small>Google account</small><div><strong>{status?.connectedAccountEmail || 'Not connected'}</strong></div>
        </div>
      </div>
      <p><strong>Private folder:</strong> {status?.rootFolderName || 'AYUVDWAR Medical Reports'}</p>
      <p><strong>OAuth environment:</strong> {status ? (status.isConfiguredInEnv ? 'Configured' : 'Missing server credentials') : '—'} · <strong>Encryption key:</strong> {status ? (status.hasEncryptionKeyConfigured ? 'Configured' : 'Missing') : '—'}</p>
      <p><strong>Least-privilege scope:</strong> <code>{status?.scope || 'https://www.googleapis.com/auth/drive.file'}</code></p>
      {status?.lastHealthCheckAt && <p><strong>Last health check:</strong> {new Date(status.lastHealthCheckAt).toLocaleString('en-IN')} · {status.lastHealthCheckStatus || '—'}</p>}
      {status?.lastErrorMessage && <p role="alert" style={{ color: '#9a421f' }}>Last storage error: {status.lastErrorMessage}</p>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 12 }}>
        <button type="button" style={{ ...button, background: '#e8f2ed', color: '#164c3b' }} disabled={busy} onClick={() => void load()}>Refresh status</button>
        <button type="button" style={{ ...button, background: '#08765b', color: '#fff' }} disabled={busy || !status?.isConfiguredInEnv || !status?.hasEncryptionKeyConfigured} onClick={() => void connect()}>Connect Google Drive</button>
        <button type="button" style={{ ...button, background: '#e8f2ed', color: '#164c3b' }} disabled={busy || !status?.isReadyForUploads} onClick={() => void checkHealth()}>Run health check</button>
        <button type="button" style={{ ...button, background: '#fff0e9', color: '#9a421f' }} disabled={busy || status?.status !== 'CONNECTED'} onClick={() => void revoke()}>Revoke access</button>
      </div>
      {busy && <p aria-live="polite">कृपया प्रतीक्षा करें…</p>}
    </section>
  );
}
