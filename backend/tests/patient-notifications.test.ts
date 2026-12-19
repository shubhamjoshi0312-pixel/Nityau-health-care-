import { test, describe, before } from 'node:test';
import assert from 'node:assert';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { UserRole } from '../src/common/types/roles.enum.js';
import { cryptoUtil } from '../src/common/utils/crypto.util.js';
import { injectTestDatabaseAdapter } from '../src/database/prisma.js';
import { testPrismaAdapter } from './helpers/in-memory-prisma-adapter.ts';

describe('Patient notification inbox access control', () => {
  const app = createApp();

  before(() => {
    testPrismaAdapter.reset();
    injectTestDatabaseAdapter(testPrismaAdapter);
    testPrismaAdapter.seedTestUser({
      id: 'notification-patient-001',
      mobile: '9811100011',
      role: UserRole.PATIENT,
      fullName: 'Notification Patient',
    });
    testPrismaAdapter.seedTestUser({
      id: 'notification-patient-002',
      mobile: '9811100013',
      role: UserRole.PATIENT,
      fullName: 'Notification Patient Two',
    });
    testPrismaAdapter.seedTestUser({
      id: 'notification-finance-001',
      mobile: '9811100014',
      role: UserRole.FINANCE_ADMIN,
      fullName: 'Notification Finance Admin',
    });
    testPrismaAdapter.seedTestUser({
      id: 'notification-lab-001',
      mobile: '9811100015',
      role: UserRole.LAB,
      fullName: 'Notification Lab Partner',
    });
    testPrismaAdapter.seedTestUser({
      id: 'notification-staff-001',
      mobile: '9811100012',
      role: UserRole.STAFF_NURSE,
      fullName: 'Notification Staff',
    });
  });

  const patientToken = cryptoUtil.signAccessToken({
    userId: 'notification-patient-001',
    mobile: '9811100011',
    role: UserRole.PATIENT,
  });
  const patientTwoToken = cryptoUtil.signAccessToken({
    userId: 'notification-patient-002',
    mobile: '9811100013',
    role: UserRole.PATIENT,
  });
  const financeToken = cryptoUtil.signAccessToken({
    userId: 'notification-finance-001',
    mobile: '9811100014',
    role: UserRole.FINANCE_ADMIN,
  });
  const partnerToken = cryptoUtil.signAccessToken({
    userId: 'notification-lab-001',
    mobile: '9811100015',
    role: UserRole.LAB,
  });
  const staffToken = cryptoUtil.signAccessToken({
    userId: 'notification-staff-001',
    mobile: '9811100012',
    role: UserRole.STAFF_NURSE,
  });


  test('admin payment inbox is restricted to finance and super admin roles', async () => {
    const blocked = await request(app)
      .get('/api/v1/admin/notifications')
      .set('Authorization', `Bearer ${patientToken}`);
    assert.strictEqual(blocked.status, 403);

    const allowed = await request(app)
      .get('/api/v1/admin/notifications')
      .set('Authorization', `Bearer ${financeToken}`);
    assert.strictEqual(allowed.status, 200);
    assert.strictEqual(allowed.body.data.unreadCount, 0);
  });

  test('finance admin can read only their own admin alerts', async () => {
    await testPrismaAdapter.patientNotification.create({
      data: {
        userId: 'notification-finance-001',
        type: 'MARKETPLACE_PAYMENT_SUBMITTED',
        titleHi: 'नया भुगतान सत्यापन के लिए आया है',
        titleEn: 'New payment awaiting verification',
        bodyHi: 'भुगतान संदर्भ जाँच के लिए आया है।',
        bodyEn: 'A payment reference is ready for review.',
        targetType: 'PAYMENT_LEDGER_ENTRY',
        targetId: 'payment-ledger-001',
        dedupeKey: 'admin-payment-submitted:notification-finance-001:payment-ledger-001',
        readAt: null,
      },
    });

    const inbox = await request(app)
      .get('/api/v1/admin/notifications')
      .set('Authorization', `Bearer ${financeToken}`);
    assert.strictEqual(inbox.status, 200);
    assert.strictEqual(inbox.body.data.items.length, 1);
    assert.strictEqual(inbox.body.data.unreadCount, 1);

    const marked = await request(app)
      .patch(`/api/v1/admin/notifications/${inbox.body.data.items[0].id}/read`)
      .set('Authorization', `Bearer ${financeToken}`);
    assert.strictEqual(marked.status, 200);
    assert.strictEqual(marked.body.data.updated, true);
  });


  test('partner notification inbox is available only to partner roles and is account-scoped', async () => {
    await testPrismaAdapter.patientNotification.create({
      data: {
        userId: 'notification-lab-001',
        type: 'PARTNER_NEW_BOOKING',
        titleHi: 'नई बुकिंग मिली है',
        titleEn: 'New booking received',
        bodyHi: 'आपके पोर्टल पर नई बुकिंग आई है।',
        bodyEn: 'A new booking is available.',
        targetType: 'MARKETPLACE_BOOKING',
        targetId: 'partner-booking-001',
        dedupeKey: 'partner-notification-test:booking-001',
        readAt: null,
      },
    });

    const inbox = await request(app)
      .get('/api/v1/partner/marketplace/notifications')
      .set('Authorization', `Bearer ${partnerToken}`);
    assert.strictEqual(inbox.status, 200);
    assert.strictEqual(inbox.body.data.items.length, 1);
    assert.strictEqual(inbox.body.data.unreadCount, 1);

    const marked = await request(app)
      .patch(`/api/v1/partner/marketplace/notifications/${inbox.body.data.items[0].id}/read`)
      .set('Authorization', `Bearer ${partnerToken}`);
    assert.strictEqual(marked.status, 200);
    assert.strictEqual(marked.body.data.updated, true);

    const patientBlocked = await request(app)
      .get('/api/v1/partner/marketplace/notifications')
      .set('Authorization', `Bearer ${patientToken}`);
    assert.strictEqual(patientBlocked.status, 403);
  });

  test('notification inbox rejects unauthenticated requests', async () => {
    const response = await request(app).get('/api/v1/patient/notifications');
    assert.strictEqual(response.status, 401);
    assert.strictEqual(response.body.error.code, 'UNAUTHORIZED');
  });

  test('notification inbox is restricted to patient role', async () => {
    const response = await request(app)
      .get('/api/v1/patient/notifications')
      .set('Authorization', `Bearer ${staffToken}`);
    assert.strictEqual(response.status, 403);
    assert.strictEqual(response.body.error.code, 'INSUFFICIENT_PERMISSIONS');
  });

  test('mark-all-read endpoint is restricted to patient role', async () => {
    const response = await request(app)
      .post('/api/v1/patient/notifications/read-all')
      .set('Authorization', `Bearer ${staffToken}`);
    assert.strictEqual(response.status, 403);
    assert.strictEqual(response.body.error.code, 'INSUFFICIENT_PERMISSIONS');
  });

  test('patient can list notifications and receives an accurate unread count', async () => {
    await testPrismaAdapter.patientNotification.create({
      data: {
        userId: 'notification-patient-001',
        type: 'BOOKING_CREATED',
        titleHi: 'बुकिंग बन गई',
        titleEn: 'Booking created',
        bodyHi: 'बुकिंग दर्ज हो गई।',
        bodyEn: 'Your booking has been created.',
        targetType: 'MARKETPLACE_BOOKING',
        targetId: 'booking-001',
        dedupeKey: 'notification-test:booking-001',
        readAt: null,
      },
    });

    const response = await request(app)
      .get('/api/v1/patient/notifications?limit=10')
      .set('Authorization', `Bearer ${patientToken}`);

    assert.strictEqual(response.status, 200);
    assert.strictEqual(response.body.data.items.length, 1);
    assert.strictEqual(response.body.data.unreadCount, 1);
    assert.strictEqual(response.body.data.items[0].targetId, 'booking-001');
  });

  test('patient cannot mark another patient notification as read', async () => {
    const otherNotification = await testPrismaAdapter.patientNotification.create({
      data: {
        userId: 'notification-patient-002',
        type: 'PAYMENT_VERIFIED',
        titleHi: 'भुगतान सत्यापित',
        titleEn: 'Payment verified',
        bodyHi: 'भुगतान सत्यापित हो गया।',
        bodyEn: 'Payment verified.',
        dedupeKey: 'notification-test:patient-002-payment',
        readAt: null,
      },
    });

    const blocked = await request(app)
      .patch(`/api/v1/patient/notifications/${otherNotification.id}/read`)
      .set('Authorization', `Bearer ${patientToken}`);
    assert.strictEqual(blocked.status, 200);
    assert.strictEqual(blocked.body.data.updated, false);

    const ownerInbox = await request(app)
      .get('/api/v1/patient/notifications')
      .set('Authorization', `Bearer ${patientTwoToken}`);
    assert.strictEqual(ownerInbox.body.data.unreadCount, 1);
  });

  test('patient can mark one notification and all remaining notifications as read', async () => {
    const notification = await testPrismaAdapter.patientNotification.findFirst({
      where: { userId: 'notification-patient-001', dedupeKey: 'notification-test:booking-001' },
    });
    const marked = await request(app)
      .patch(`/api/v1/patient/notifications/${notification.id}/read`)
      .set('Authorization', `Bearer ${patientToken}`);
    assert.strictEqual(marked.status, 200);
    assert.strictEqual(marked.body.data.updated, true);

    await testPrismaAdapter.patientNotification.create({
      data: {
        userId: 'notification-patient-002',
        type: 'LAB_REPORT_READY',
        titleHi: 'रिपोर्ट तैयार',
        titleEn: 'Report ready',
        bodyHi: 'रिपोर्ट तैयार है।',
        bodyEn: 'Your report is ready.',
        dedupeKey: 'notification-test:patient-002-report',
        readAt: null,
      },
    });
    const allRead = await request(app)
      .post('/api/v1/patient/notifications/read-all')
      .set('Authorization', `Bearer ${patientTwoToken}`);
    assert.strictEqual(allRead.status, 200);
    assert.strictEqual(allRead.body.data.updatedCount, 2);
  });
});
