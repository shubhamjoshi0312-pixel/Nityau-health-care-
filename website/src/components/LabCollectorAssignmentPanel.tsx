import React, { useCallback, useEffect, useState } from 'react';
import { ApiClientError } from '../api/client';
import { labCollectorApi, type LabCollectorAssignment } from '../api/labCollector.api';
import { useLanguage } from '../context/LanguageContext';

interface Booking {
  bookingId: string;
  deliveryMode: string;
  patientFullName?: string;
  serviceTitle?: string;
}

interface Props {
  bookings: Booking[];
  onRefresh: () => void;
}

export const LabCollectorAssignmentPanel: React.FC<Props> = ({ bookings, onRefresh }) => {
  const { t } = useLanguage();
  const [roster, setRoster] = useState<Array<{ id: string; fullName: string; approvedAt: string | null }>>([]);
  const [assignments, setAssignments] = useState<LabCollectorAssignment[]>([]);
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [staffMobile, setStaffMobile] = useState('');
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const refresh = useCallback(async () => {
    try {
      const [staff, rows] = await Promise.all([labCollectorApi.listLabRoster(), labCollectorApi.listLabAssignments()]);
      setRoster(staff);
      setAssignments(rows);
      setError('');
    } catch (err) {
      setError(err instanceof ApiClientError && err.statusCode === 401
        ? t('कृपया दोबारा लॉगिन करें।', 'Please sign in again.')
        : t('कलेक्टर की जानकारी लोड नहीं हुई।', 'Could not load collector information.'));
    }
  }, [t]);

  useEffect(() => { void refresh(); }, [refresh]);

  const registerCollector = async () => {
    const mobile = staffMobile.trim();
    if (!/^[6-9]\d{9}$/.test(mobile)) {
      setError(t('कलेक्टर का 10 अंकों वाला पंजीकृत मोबाइल नंबर दर्ज करें।', 'Enter the collector registered 10-digit mobile number.'));
      return;
    }
    setBusyId('enroll');
    setError('');
    setNotice('');
    try {
      await labCollectorApi.registerLabCollector(mobile);
      setStaffMobile('');
      setNotice(t('कलेक्टर का अनुरोध भेज दिया गया है। मंजूरी के बाद वह नियुक्ति के लिए उपलब्ध होगा।', 'Collector request submitted. The collector will be available for assignments after approval.'));
      await refresh();
    } catch (err) {
      setError(err instanceof ApiClientError && err.statusCode === 409
        ? t('यह कलेक्टर पहले से किसी लैब से जुड़ा है।', 'This collector is already registered with a laboratory.')
        : t('कलेक्टर अनुरोध भेजा नहीं जा सका। मोबाइल नंबर और खाता जाँचें।', 'Could not submit collector request. Check the mobile number and account.'));
    } finally {
      setBusyId('');
    }
  };

  const assign = async (bookingId: string) => {
    const staffMembershipId = selected[bookingId];
    if (!staffMembershipId) {
      setError(t('पहले कलेक्टर चुनें।', 'Choose a collector first.'));
      return;
    }
    setBusyId(bookingId);
    setError('');
    try {
      await labCollectorApi.assignCollector(bookingId, staffMembershipId);
      setNotice(t('कलेक्टर नियुक्त हो गया। मरीज को सूचना भेज दी गई है।', 'Collector assigned. The patient has been notified.'));
      await refresh();
      onRefresh();
    } catch (err) {
      setError(err instanceof ApiClientError && err.statusCode === 409
        ? t('इस बुकिंग पर पहले से कलेक्टर नियुक्त है। सूची ताज़ा करें।', 'A collector is already assigned to this booking. Refresh the list.')
        : t('कलेक्टर नियुक्त नहीं हो सका। कृपया फिर प्रयास करें।', 'Could not assign the collector. Please try again.'));
    } finally {
      setBusyId('');
    }
  };

  const homeBookings = bookings.filter((booking) => booking.deliveryMode === 'SAMPLE_PICKUP');
  return (
    <section className="card">
      <h3>{t('होम कलेक्शन कलेक्टर', 'Home Collection Collectors')}</h3>
      <p style={{ color: 'var(--nitya-text-secondary)' }}>
        {t('केवल मंजूर कलेक्टर ही नियुक्त किए जा सकते हैं। कलेक्टर को मरीज की लोकेशन तभी मिलेगी जब मरीज अनुमति देगा।', 'Only approved collectors can be assigned. The collector can see the patient location only after the patient gives permission.')}
      </p>
      {error && <p role="alert" className="alert alert-error">{error}</p>}
      {notice && <p role="status" className="alert alert-success">{notice}</p>}
      <div style={{ display: 'flex', gap: '.6rem', flexWrap: 'wrap', margin: '.75rem 0' }}>
        <input inputMode="numeric" maxLength={10} value={staffMobile} onChange={(event) => setStaffMobile(event.target.value.replace(/\D/g, '').slice(0, 10))} placeholder={t('कलेक्टर का पंजीकृत मोबाइल नंबर', 'Collector registered mobile number')} aria-label={t('कलेक्टर का मोबाइल नंबर', 'Collector mobile number')} />
        <button type="button" className="btn btn-outline" disabled={busyId === 'enroll' || staffMobile.length !== 10} onClick={() => void registerCollector()}>
          {busyId === 'enroll' ? t('अनुरोध भेज रहे हैं...', 'Submitting...') : t('कलेक्टर जोड़ें', 'Add collector')}
        </button>
      </div>
      {roster.some((person) => !person.approvedAt) && <p>{t('कुछ कलेक्टर अनुरोध मंजूरी की प्रतीक्षा में हैं। मंजूरी के बाद वे नियुक्ति के लिए दिखेंगे।', 'Some collector requests are awaiting approval. They will be available for assignment after approval.')}</p>}
      {roster.filter((person) => Boolean(person.approvedAt)).length === 0 ? (
        <p>{t('अभी कोई मंजूर कलेक्टर उपलब्ध नहीं है।', 'No approved collectors are available yet.')}</p>
      ) : homeBookings.length === 0 ? (
        <p>{t('अभी कोई होम कलेक्शन बुकिंग नहीं है।', 'No home collection bookings yet.')}</p>
      ) : (
        <div style={{ display: 'grid', gap: '.75rem' }}>
          {homeBookings.map((booking) => {
            const assignment = assignments.find((item) => item.bookingId === booking.bookingId);
            return (
              <article key={booking.bookingId} style={{ border: '1px solid var(--nitya-border)', borderRadius: '.75rem', padding: '.85rem' }}>
                <strong>{booking.patientFullName || t('मरीज', 'Patient')}</strong>
                <div style={{ color: 'var(--nitya-text-secondary)', fontSize: '.9rem' }}>{booking.serviceTitle || booking.bookingId.slice(0, 8)}</div>
                {assignment ? (
                  <p style={{ marginBottom: 0 }}>{t('कलेक्टर की स्थिति:', 'Collector status:')} {({ ASSIGNED: t('नियुक्त', 'Assigned'), ACCEPTED: t('स्वीकार किया', 'Accepted'), EN_ROUTE: t('रास्ते में', 'On the way'), ARRIVED: t('पहुँच गया', 'Arrived'), SAMPLE_COLLECTED: t('सैंपल ले लिया', 'Sample collected') } as Record<string, string>)[assignment.status] ?? t('अपडेट हो रही है', 'Updating')}</p>
                ) : (
                  <div style={{ display: 'flex', gap: '.6rem', flexWrap: 'wrap', marginTop: '.6rem' }}>
                    <select aria-label={t('कलेक्टर चुनें', 'Choose collector')} value={selected[booking.bookingId] ?? ''} onChange={(event) => setSelected((old) => ({ ...old, [booking.bookingId]: event.target.value }))}>
                      <option value="">{t('कलेक्टर चुनें', 'Choose collector')}</option>
                      {roster.filter((person) => Boolean(person.approvedAt)).map((person) => <option key={person.id} value={person.id}>{person.fullName}</option>)}
                    </select>
                    <button type="button" className="btn btn-primary" disabled={busyId === booking.bookingId} onClick={() => void assign(booking.bookingId)}>
                      {busyId === booking.bookingId ? t('नियुक्त हो रहा है...', 'Assigning...') : t('कलेक्टर नियुक्त करें', 'Assign collector')}
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
