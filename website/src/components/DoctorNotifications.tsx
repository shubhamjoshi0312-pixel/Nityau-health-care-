import React, { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api/client';
import { useLanguage } from '../context/LanguageContext';

type DoctorNotification = {
  id: string;
  type: string;
  titleHi: string;
  titleEn: string;
  bodyHi: string;
  bodyEn: string;
  createdAt: string;
  readAt: string | null;
};

type DoctorNotificationsResponse = {
  items: DoctorNotification[];
  unreadCount: number;
};

export const DoctorNotifications: React.FC = () => {
  const { t, language } = useLanguage();
  const [items, setItems] = useState<DoctorNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const result = await apiRequest<DoctorNotificationsResponse>('/doctors/me/notifications');
      setItems(Array.isArray(result.items) ? result.items : []);
      setUnreadCount(Number.isFinite(result.unreadCount) ? Math.max(0, result.unreadCount) : 0);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('सूचनाएँ लोड नहीं हो सकीं।', 'Could not load notifications.'));
    } finally {
      setLoading(false);
    }
  }, [language]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => { void refresh(); }, 30_000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const markRead = async (id: string) => {
    setBusyId(id);
    setError(null);
    setNotice(null);
    try {
      const result = await apiRequest<{ updated: boolean }>(
        `/doctors/me/notifications/${encodeURIComponent(id)}/read`,
        { method: 'PATCH', body: {} }
      );
      if (result.updated) await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('सूचना अपडेट नहीं हुई।', 'Could not update notification.'));
    } finally {
      setBusyId(null);
    }
  };

  const markAllRead = async () => {
    setBusyId('all');
    setError(null);
    setNotice(null);
    try {
      const result = await apiRequest<{ updatedCount: number }>(
        '/doctors/me/notifications/read-all',
        { method: 'POST', body: {} }
      );
      setNotice(t(`${result.updatedCount} सूचनाएँ पढ़ी गईं।`, `${result.updatedCount} notifications marked as read.`));
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('सूचनाएँ अपडेट नहीं हो सकीं।', 'Could not update notifications.'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="card" aria-labelledby="doctor-notifications-title">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '.75rem', flexWrap: 'wrap' }}>
        <div>
          <h3 id="doctor-notifications-title" style={{ margin: 0, color: 'var(--nitya-deep-emerald)' }}>{t('डॉक्टर सूचनाएँ', 'Doctor notifications')}</h3>
          <p style={{ margin: '.25rem 0 0', color: 'var(--nitya-text-secondary)' }}>{t(`अपठित: ${unreadCount}`, `Unread: ${unreadCount}`)}</p>
        </div>
        <button type="button" className="btn btn-outline" onClick={() => void refresh()} disabled={busyId !== null}>{t('रीफ्रेश', 'Refresh')}</button>
      </div>
      {error && <div className="alert alert-error" role="alert" style={{ marginTop: '.75rem' }}>{error}</div>}
      {notice && <div className="alert" role="status" style={{ marginTop: '.75rem' }}>{notice}</div>}
      {unreadCount > 0 && (
        <div style={{ marginTop: '.75rem' }}>
          <button type="button" className="btn btn-secondary" onClick={() => void markAllRead()} disabled={busyId !== null}>{t('सभी पढ़ें', 'Mark all read')}</button>
        </div>
      )}
      {loading ? <p role="status">{t('सूचनाएँ लोड हो रही हैं…', 'Loading notifications…')}</p> : items.length === 0 ? (
        <p role="status" style={{ marginBottom: 0 }}>{t('अभी कोई सूचना नहीं है।', 'No notifications yet.')}</p>
      ) : (
        <div style={{ display: 'grid', gap: '.75rem', marginTop: '1rem' }}>
          {items.map((item) => (
            <article key={item.id} style={{ border: '1px solid var(--nitya-border)', borderRadius: 12, padding: '1rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '.5rem', flexWrap: 'wrap' }}>
                <strong>{language === 'HI' ? item.titleHi : item.titleEn}</strong>
                {item.readAt === null && <span className="badge badge-warning">{t('नई', 'New')}</span>}
              </div>
              <p style={{ margin: '.5rem 0', color: 'var(--nitya-text-secondary)' }}>{language === 'HI' ? item.bodyHi : item.bodyEn}</p>
              <small>{Number.isNaN(Date.parse(item.createdAt)) ? '' : new Date(item.createdAt).toLocaleString(language === 'HI' ? 'hi-IN' : 'en-IN')}</small>
              {item.readAt === null && (
                <div style={{ marginTop: '.5rem' }}>
                  <button type="button" className="btn btn-outline" onClick={() => void markRead(item.id)} disabled={busyId !== null}>{t('पढ़ लिया', 'Mark read')}</button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
      <p style={{ marginBottom: 0, fontSize: '.8rem', color: 'var(--nitya-text-secondary)' }}>{t('सूचनाएँ सुरक्षित सर्वर से आती हैं और हर 30 सेकंड में अपडेट जाँचा जाता है।', 'Notifications are loaded from the secure server and checked every 30 seconds.')}</p>
    </section>
  );
};
