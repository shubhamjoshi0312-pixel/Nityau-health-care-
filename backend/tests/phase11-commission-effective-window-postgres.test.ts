import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { randomUUID } from 'node:crypto';
import { PrismaClient, CommissionScopeType } from '@prisma/client';
import { evaluateDisposablePostgresTestGate } from './helpers/postgres-test-gate.js';
import { MarketplaceService } from '../src/modules/marketplace/marketplace.service.js';
import type { DatabaseClient } from '../src/database/prisma.js';
import { UserRole } from '../src/common/types/roles.enum.js';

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
          isActive: false,
          effectiveFrom: futureStart,
          configuredByAdminUserId: userId,
          reason: 'Disposable PostgreSQL future effective-date integration test',
        },
      });
      createdConfigIds.push(futureConfig.id);

      const resolverDb = prisma as unknown as DatabaseClient;
      const fallbackParams = {
        serviceCatalogId: randomUUID(),
        partnerProfileId: randomUUID(),
        partnerCategory: 'DOCTOR' as any,
        adminFallbackUserId: userId,
      };
      const resolveFallbackSerializable = async () => {
        let retries = 0;
        while (true) {
          try {
            return await prisma.$transaction(
              (tx) => service.resolveEffectiveCommissionConfig(
                tx as unknown as DatabaseClient,
                fallbackParams,
              ),
              { isolationLevel: 'Serializable' },
            );
          } catch (error) {
            if (['P2034', 'P2002'].includes((error as { code?: string })?.code ?? '') && retries < 3) {
              retries += 1;
              continue;
            }
            throw error;
          }
        }
      };
      const [beforeStart, concurrentFallback] = await Promise.all([
        resolveFallbackSerializable(),
        resolveFallbackSerializable(),
      ]);

      assert.equal(
        beforeStart.id,
        concurrentFallback.id,
        'Concurrent booking transactions must converge on one committed fallback row',
      );
      assert.equal(
        await prisma.platformCommissionConfig.count({
          where: {
            scopeType: CommissionScopeType.GLOBAL_DEFAULT,
            commissionBasisPoints: 500,
            configuredByAdminUserId: userId,
            reason: 'Bootstrap approved 5% platform default commission (500 bps)',
          },
        }),
        1,
        'Concurrent fallback bootstrap must not create duplicate 5% rows',
      );
      assert.equal(beforeStart.commissionBasisPoints, 500);
      assert.equal(beforeStart.homeVisitFeeCommissionBps, 500);
      assert.equal(beforeStart.isActive, true,
        'the temporary 5% fallback is the currently effective global rate');
      assert.equal(futureConfig.isActive, false,
        'a future-dated global rate must remain inactive until its effectiveFrom');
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

      // Also exercise the no-future-global case where the fallback is active
      // and the partial unique index is the final concurrency guard.
      await prisma.platformCommissionConfig.deleteMany({
        where: { id: { in: [futureConfig.id, beforeStart.id] } },
      });
      const [activeFallbackA, activeFallbackB] = await Promise.all([
        resolveFallbackSerializable(),
        resolveFallbackSerializable(),
      ]);
      assert.equal(activeFallbackA.id, activeFallbackB.id);
      assert.equal(activeFallbackA.isActive, true);
      assert.equal(
        await prisma.platformCommissionConfig.count({
          where: {
            scopeType: CommissionScopeType.GLOBAL_DEFAULT,
            commissionBasisPoints: 500,
            configuredByAdminUserId: userId,
            reason: 'Bootstrap approved 5% platform default commission (500 bps)',
          },
        }),
        1,
        'Concurrent active fallback bootstrap must converge to one row under the partial unique index',
      );
      createdConfigIds.push(activeFallbackA.id);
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

      // Concurrent distinct future schedules on one scope must serialize into
      // non-overlapping windows; same-instant duplicates must resolve as one 409.
      const firstStart = new Date(Date.now() + 60 * 60 * 1000);
      const secondStart = new Date(Date.now() + 2 * 60 * 60 * 1000);
      const adminActor = { userId: adminId, role: UserRole.FINANCE_ADMIN };
      const schedule = (bps: number, effectiveFrom: Date) =>
        service.adminUpsertCommissionConfig(
          adminActor,
          {
            scopeType: CommissionScopeType.SERVICE_OVERRIDE,
            serviceCatalogId: serviceId,
            commissionBasisPoints: bps,
            homeVisitFeeCommissionBps: bps,
            effectiveFrom: effectiveFrom.toISOString(),
            reason: 'Concurrent PostgreSQL commission schedule test',
          },
          resolverDb,
        );
      const [firstScheduled, secondScheduled] = await Promise.all([
        schedule(650, firstStart),
        schedule(750, secondStart),
      ]);
      createdConfigIds.push(firstScheduled.id, secondScheduled.id);
      const scheduledRows = await prisma.platformCommissionConfig.findMany({
        where: { serviceCatalogId: serviceId },
        orderBy: { effectiveFrom: 'asc' },
      });
      const firstRow = scheduledRows.find((row) => row.id === firstScheduled.id);
      const secondRow = scheduledRows.find((row) => row.id === secondScheduled.id);
      assert.ok(firstRow && secondRow);
      assert.equal(new Date(firstRow.effectiveTo).getTime(), secondStart.getTime());
      assert.equal(secondRow.effectiveTo, null);

      const duplicateStart = new Date(Date.now() + 3 * 60 * 60 * 1000);
      const duplicateAttempts = await Promise.allSettled([
        schedule(820, duplicateStart),
        schedule(830, duplicateStart),
      ]);
      const duplicateSuccesses = duplicateAttempts.filter((result) => result.status === 'fulfilled');
      const duplicateFailures = duplicateAttempts.filter((result) => result.status === 'rejected');
      assert.equal(duplicateSuccesses.length, 1, 'Exactly one same-instant commission schedule may succeed');
      assert.equal(duplicateFailures.length, 1, 'Concurrent duplicate effectiveFrom must be rejected');
      if (duplicateFailures[0].status === 'rejected') {
        assert.match(String(duplicateFailures[0].reason?.message), /already exists for this scope and effective date/i);
      }
      if (duplicateSuccesses[0].status === 'fulfilled') createdConfigIds.push(duplicateSuccesses[0].value.id);
    },
  );

  it(
    'uses half-open effective windows at the exact effectiveFrom and effectiveTo instants',
    { skip: skipReason },
    async () => {
      assert.equal(gateDecision.status, 'ALLOW');
      assert.ok(prisma);
      await prisma.$connect();

      const adminId = randomUUID();
      createdUserIds.push(adminId);
      await prisma.user.create({ data: {
        id: adminId,
        mobile: `6${randomUUID().replace(/-/g, '').slice(0, 9)}`,
        passwordHash: 'disposable-commission-boundary-test',
        passwordSalt: 'disposable-commission-boundary-test',
        role: 'FINANCE_ADMIN',
        fullName: 'Commission Boundary Test',
      }});

      const fixedNow = new Date('2030-06-15T12:00:00.000Z');
      const fixedNowMs = fixedNow.getTime();

      // Earlier tests in this file share the disposable database and may leave
      // active scope fixtures until suite teardown. Clear those fixture markers.
      await prisma.platformCommissionConfig.updateMany({
        where: { scopeType: CommissionScopeType.GLOBAL_DEFAULT },
        data: { isActive: false, effectiveTo: fixedNow },
      });
      await prisma.platformCommissionConfig.updateMany({
        where: {
          scopeType: CommissionScopeType.CATEGORY_OVERRIDE,
          partnerCategory: 'DOCTOR',
        },
        data: { isActive: false, effectiveTo: fixedNow },
      });

      const global = await prisma.platformCommissionConfig.create({ data: {
        scopeType: CommissionScopeType.GLOBAL_DEFAULT,
        commissionBasisPoints: 500,
        homeVisitFeeCommissionBps: 500,
        isActive: true,
        effectiveFrom: new Date(fixedNowMs - 60_000),
        effectiveTo: null,
        configuredByAdminUserId: adminId,
        reason: 'Disposable PostgreSQL exact-boundary global fixture',
      }});
      createdConfigIds.push(global.id);

      const category = await prisma.platformCommissionConfig.create({ data: {
        scopeType: CommissionScopeType.CATEGORY_OVERRIDE,
        partnerCategory: 'DOCTOR',
        commissionBasisPoints: 700,
        homeVisitFeeCommissionBps: 700,
        isActive: true,
        effectiveFrom: fixedNow,
        effectiveTo: new Date(fixedNowMs + 60_000),
        configuredByAdminUserId: adminId,
        reason: 'Disposable PostgreSQL exact-boundary category fixture',
      }});
      createdConfigIds.push(category.id);

      const resolverDb = prisma as unknown as DatabaseClient;
      const boundaryParams = {
        serviceCatalogId: randomUUID(),
        partnerProfileId: randomUUID(),
        partnerCategory: 'DOCTOR' as any,
        adminFallbackUserId: adminId,
        asOf: fixedNow,
      };
      const atEffectiveFrom = await service.resolveEffectiveCommissionConfig(resolverDb, boundaryParams);
      assert.equal(atEffectiveFrom.id, category.id,
        'production resolver must include a row when effectiveFrom equals the comparison instant');

      await prisma.platformCommissionConfig.update({
        where: { id: category.id },
        data: { effectiveFrom: new Date(fixedNowMs - 60_000), effectiveTo: fixedNow },
      });
      const atEffectiveTo = await service.resolveEffectiveCommissionConfig(resolverDb, boundaryParams);
      assert.equal(atEffectiveTo.id, global.id,
        'production resolver must exclude a row when effectiveTo equals the comparison instant and fall back to global');
    },
  );


  it(
    'projects commission history isActive from effective windows and restricts finance visibility',
    { skip: skipReason },
    async () => {
      assert.equal(gateDecision.status, 'ALLOW');
      assert.ok(prisma);
      await prisma.$connect();

      const adminId = randomUUID();
      createdUserIds.push(adminId);
      await prisma.user.create({ data: {
        id: adminId,
        mobile: `7${randomUUID().replace(/-/g, '').slice(0, 9)}`,
        passwordHash: 'disposable-commission-list-test',
        passwordSalt: 'disposable-commission-list-test',
        role: 'FINANCE_ADMIN',
        fullName: 'Commission Listing Test',
      }});

      const asOf = new Date('2030-06-15T12:00:00.000Z');
      const expired = await prisma.platformCommissionConfig.create({ data: {
        scopeType: CommissionScopeType.CATEGORY_OVERRIDE,
        partnerCategory: 'DELIVERY_PARTNER',
        commissionBasisPoints: 400,
        homeVisitFeeCommissionBps: 400,
        isActive: false,
        effectiveFrom: new Date('2030-05-01T00:00:00.000Z'),
        effectiveTo: new Date('2030-06-01T00:00:00.000Z'),
        configuredByAdminUserId: adminId,
        reason: 'Disposable expired commission listing fixture',
      }});
      const current = await prisma.platformCommissionConfig.create({ data: {
        scopeType: CommissionScopeType.CATEGORY_OVERRIDE,
        partnerCategory: 'DELIVERY_PARTNER',
        commissionBasisPoints: 500,
        homeVisitFeeCommissionBps: 500,
        isActive: true,
        effectiveFrom: new Date('2030-06-01T00:00:00.000Z'),
        effectiveTo: new Date('2030-07-01T00:00:00.000Z'),
        configuredByAdminUserId: adminId,
        reason: 'Disposable current commission listing fixture',
      }});
      const scheduled = await prisma.platformCommissionConfig.create({ data: {
        scopeType: CommissionScopeType.CATEGORY_OVERRIDE,
        partnerCategory: 'DELIVERY_PARTNER',
        commissionBasisPoints: 700,
        homeVisitFeeCommissionBps: 700,
        isActive: false,
        effectiveFrom: new Date('2030-07-01T00:00:00.000Z'),
        effectiveTo: null,
        configuredByAdminUserId: adminId,
        reason: 'Disposable scheduled commission listing fixture',
      }});
      createdConfigIds.push(expired.id, current.id, scheduled.id);

      const listing = await service.adminListCommissionConfigs(
        { userId: adminId, role: UserRole.FINANCE_ADMIN },
        asOf,
        prisma as unknown as DatabaseClient
      );
      const byId = new Map(listing.items.map((item) => [item.id, item]));
      assert.equal(byId.get(expired.id)?.isActive, false);
      assert.equal(byId.get(expired.id)?.status, 'EXPIRED');
      assert.equal(byId.get(current.id)?.isActive, true);
      assert.equal(byId.get(current.id)?.status, 'CURRENT');
      assert.equal(byId.get(scheduled.id)?.isActive, false);
      assert.equal(byId.get(scheduled.id)?.status, 'SCHEDULED');
      assert.equal(byId.get(scheduled.id)?.storedIsActive, false);

      await assert.rejects(
        service.adminListCommissionConfigs(
          { userId: adminId, role: UserRole.OPERATIONS_ADMIN },
          asOf,
          prisma as unknown as DatabaseClient
        ),
        /Only SUPER_ADMIN or FINANCE_ADMIN/
      );
    },
  );


});
