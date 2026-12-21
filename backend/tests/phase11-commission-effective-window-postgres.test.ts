import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { randomUUID } from 'node:crypto';
import { PrismaClient, CommissionScopeType } from '@prisma/client';
import { evaluateDisposablePostgresTestGate } from './helpers/postgres-test-gate.js';
import { MarketplaceService } from '../src/modules/marketplace/marketplace.service.js';
import type { DatabaseClient } from '../src/database/prisma.js';

describe('Phase 11 — Commission effective windows on disposable PostgreSQL', () => {
  const gateDecision = evaluateDisposablePostgresTestGate(process.env);
  const skipReason = gateDecision.status === 'SKIP' ? gateDecision.reason : false;
  const prisma = gateDecision.status === 'ALLOW'
    ? new PrismaClient({ datasources: { db: { url: gateDecision.connectionUrl } } })
    : null;
  const service = new MarketplaceService();
  const createdUserIds: string[] = [];
  const createdProfileIds: string[] = [];
  const createdServiceIds: string[] = [];
  const createdConfigIds: string[] = [];

  after(async () => {
    if (!prisma) return;
    if (createdConfigIds.length) {
      await prisma.platformCommissionConfig.deleteMany({
        where: { id: { in: createdConfigIds } },
      });
    }
    if (createdServiceIds.length) {
      await prisma.partnerServiceCatalog.deleteMany({ where: { id: { in: createdServiceIds } } });
    }
    if (createdProfileIds.length) {
      await prisma.partnerProfile.deleteMany({ where: { id: { in: createdProfileIds } } });
    }
    if (createdUserIds.length) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await prisma.$disconnect();
  });

  it(
    'selects current global rate by effective window and creates a bounded 5% fallback before a future rate',
    { skip: skipReason },
    async () => {
      assert.equal(gateDecision.status, 'ALLOW');
      assert.ok(prisma);
      await prisma.$connect();

      const databaseRows = await prisma.$queryRaw<Array<{ database_name: string }>>`
        SELECT current_database() AS database_name
      `;
      const expectedDatabase = decodeURIComponent(
        new URL(gateDecision.connectionUrl).pathname.slice(1),
      );
      assert.equal(
        databaseRows[0]?.database_name,
        expectedDatabase,
        'Commission PostgreSQL test must use the explicitly selected disposable database',
      );

      const userId = randomUUID();
      createdUserIds.push(userId);
      await prisma.user.create({
        data: {
          id: userId,
          mobile: `9${Date.now().toString().slice(-9)}`,
          passwordHash: 'disposable-commission-integration-test',
          passwordSalt: 'disposable-commission-integration-test',
          role: 'FINANCE_ADMIN',
          fullName: 'Disposable Commission Test',
        },
      });

      const now = new Date();
      const futureStart = new Date(now.getTime() + 60 * 60 * 1000);
      const futureConfig = await prisma.platformCommissionConfig.create({
        data: {
          scopeType: CommissionScopeType.GLOBAL_DEFAULT,
          commissionBasisPoints: 800,
          homeVisitFeeCommissionBps: 800,
          isActive: true,
          effectiveFrom: futureStart,
          configuredByAdminUserId: userId,
          reason: 'Disposable PostgreSQL future effective-date integration test',
        },
      });
      createdConfigIds.push(futureConfig.id);

      const resolverDb = prisma as unknown as DatabaseClient;
      const beforeStart = await service.resolveEffectiveCommissionConfig(resolverDb, {
        serviceCatalogId: randomUUID(),
        partnerProfileId: randomUUID(),
        partnerCategory: 'DOCTOR' as any,
        adminFallbackUserId: userId,
      });

      assert.equal(beforeStart.commissionBasisPoints, 500);
      assert.equal(beforeStart.homeVisitFeeCommissionBps, 500);
      assert.equal(beforeStart.isActive, false);
      assert.equal(
        new Date(beforeStart.effectiveTo).getTime(),
        futureStart.getTime(),
      );
      createdConfigIds.push(beforeStart.id);

      const pastStart = new Date(Date.now() - 60 * 1000);
      await prisma.platformCommissionConfig.update({
        where: { id: futureConfig.id },
        data: { effectiveFrom: pastStart },
      });
      await prisma.platformCommissionConfig.update({
        where: { id: beforeStart.id },
        data: { effectiveTo: pastStart },
      });

      const afterStart = await service.resolveEffectiveCommissionConfig(resolverDb, {
        serviceCatalogId: randomUUID(),
        partnerProfileId: randomUUID(),
        partnerCategory: 'DOCTOR' as any,
        adminFallbackUserId: userId,
      });
      assert.equal(afterStart.id, futureConfig.id);
      assert.equal(afterStart.commissionBasisPoints, 800);
      assert.equal(afterStart.homeVisitFeeCommissionBps, 800);
    },
  );

  it(
    'enforces PostgreSQL Service > Partner > Category > Global precedence for effective rows',
    { skip: skipReason },
    async () => {
      assert.equal(gateDecision.status, 'ALLOW');
      assert.ok(prisma);
      await prisma.$connect();

      const databaseRows = await prisma.$queryRaw<Array<{ database_name: string }>>`
        SELECT current_database() AS database_name
      `;
      const expectedDatabase = decodeURIComponent(new URL(gateDecision.connectionUrl).pathname.slice(1));
      assert.equal(databaseRows[0]?.database_name, expectedDatabase);

      const adminId = randomUUID();
      const partnerUserId = randomUUID();
      createdUserIds.push(adminId, partnerUserId);
      await prisma.user.create({ data: {
        id: adminId, mobile: `8${Date.now().toString().slice(-9)}`,
        passwordHash: 'disposable-test', passwordSalt: 'disposable-test',
        role: 'FINANCE_ADMIN', fullName: 'Commission PG Admin',
      }});
      await prisma.user.create({ data: {
        id: partnerUserId, mobile: `7${Date.now().toString().slice(-9)}`,
        passwordHash: 'disposable-test', passwordSalt: 'disposable-test',
        role: 'DOCTOR', fullName: 'Commission PG Partner',
      }});

      const profileId = randomUUID();
      createdProfileIds.push(profileId);
      await prisma.partnerProfile.create({ data: {
        id: profileId, userId: partnerUserId, partnerCategory: 'DOCTOR',
        displayName: 'Disposable Commission Partner',
        registrationNumberEncrypted: 'test-registration',
        licenseNumberHash: randomUUID().replace(/-/g, ''),
        licenseNumberMasked: 'TEST-***', licenseAuthority: 'Disposable Test Authority',
        licenseExpiryDate: new Date(Date.now() + 365 * 86400000),
        qualificationSummary: 'Disposable integration fixture',
        serviceCity: 'Jaipur', servicePincode: '302001',
      }});

      const serviceId = randomUUID();
      createdServiceIds.push(serviceId);
      await prisma.partnerServiceCatalog.create({ data: {
        id: serviceId, partnerProfileId: profileId, serviceCode: 'PG-COMMISSION-TEST',
        title: 'Disposable Commission Service', description: 'Integration fixture',
        deliveryMode: 'CLINIC_OR_FACILITY', basePricePaise: 10000, durationMinutes: 30,
      }});

      const now = new Date(Date.now() - 5000);
      const future = new Date(Date.now() + 3600000);
      const createConfig = async (scopeType: CommissionScopeType, bps: number, extra: Record<string, unknown> = {}) => {
        const row = await prisma.platformCommissionConfig.create({ data: {
          scopeType, commissionBasisPoints: bps, homeVisitFeeCommissionBps: bps,
          isActive: false, effectiveFrom: now, configuredByAdminUserId: adminId,
          reason: 'Disposable PostgreSQL commission precedence test',
          ...extra,
        } as any });
        createdConfigIds.push(row.id);
        return row;
      };

      const resolverDb = prisma as unknown as DatabaseClient;
      const params = { serviceCatalogId: serviceId, partnerProfileId: profileId, partnerCategory: 'DOCTOR' as any, adminFallbackUserId: adminId };
      const global = await createConfig(CommissionScopeType.GLOBAL_DEFAULT, 500);
      const category = await createConfig(CommissionScopeType.CATEGORY_OVERRIDE, 600, { partnerCategory: 'DOCTOR' });
      const partner = await createConfig(CommissionScopeType.PARTNER_OVERRIDE, 700, { partnerProfileId: profileId });
      const serviceRow = await createConfig(CommissionScopeType.SERVICE_OVERRIDE, 900, { serviceCatalogId: serviceId });

      await prisma.platformCommissionConfig.update({ where: { id: serviceRow.id }, data: { effectiveFrom: future } });
      let selected = await service.resolveEffectiveCommissionConfig(resolverDb, params);
      assert.equal(selected.id, partner.id, 'Partner override must beat Category and Global');

      await prisma.platformCommissionConfig.update({ where: { id: partner.id }, data: { effectiveFrom: future } });
      selected = await service.resolveEffectiveCommissionConfig(resolverDb, params);
      assert.equal(selected.id, category.id, 'Category override must beat Global');

      await prisma.platformCommissionConfig.update({ where: { id: category.id }, data: { effectiveFrom: future } });
      selected = await service.resolveEffectiveCommissionConfig(resolverDb, params);
      assert.equal(selected.id, global.id, 'Global Default must be selected when higher tiers are not effective');

      await prisma.platformCommissionConfig.update({ where: { id: category.id }, data: { effectiveFrom: now } });
      await prisma.platformCommissionConfig.update({ where: { id: partner.id }, data: { effectiveFrom: now } });
      selected = await service.resolveEffectiveCommissionConfig(resolverDb, params);
      assert.equal(selected.id, partner.id, 'Partner must take precedence over Category');

      await prisma.platformCommissionConfig.update({ where: { id: serviceRow.id }, data: { effectiveFrom: now } });
      selected = await service.resolveEffectiveCommissionConfig(resolverDb, params);
      assert.equal(selected.id, serviceRow.id, 'Service must take precedence over Partner');
    },
  );

});
