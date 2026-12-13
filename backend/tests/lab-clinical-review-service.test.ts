import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { UserRole } from '../src/common/types/roles.enum.js';
import { injectTestDatabaseAdapter } from '../src/database/prisma.js';
import { marketplaceService } from '../src/modules/marketplace/marketplace.service.js';
import { InMemoryPrismaAdapter } from './helpers/in-memory-prisma-adapter.js';

const adapter = new InMemoryPrismaAdapter();
const adminActor = { userId: 'clinical-admin-test-id', role: UserRole.CLINICAL_ADMIN };

const verifiedReview = {
  status: 'VERIFIED',
  specimenType: 'Serum per validated method',
  tubeOrContainer: 'SST tube per analyzer SOP',
  additive: 'As specified by validated tube manufacturer',
  requiredVolume: 'As specified by validated assay method',
  collectionMethod: 'Qualified staff follow the current laboratory SOP.',
  patientPreparation: 'Follow the preparation instructions confirmed by your laboratory.',
  precautions: 'Apply patient-specific precautions and collection safety checks.',
  storageAndTransport: 'Follow validated time and temperature limits from the method.',
  rejectionCriteria: 'Reject clotted, leaking, mislabeled or unsuitable specimens per SOP.',
  contraindications: 'Document test-specific contraindications; do not infer none.',
  reviewNotes: 'Reviewed against current approved laboratory SOP and assay insert.',
};

describe('Lab clinical review service', () => {
  beforeEach(() => {
    adapter.reset();
    adapter.seedTestUser({
      id: adminActor.userId,
      mobile: '9000000001',
      role: UserRole.CLINICAL_ADMIN,
      fullName: 'Clinical Reviewer',
    });
    injectTestDatabaseAdapter(adapter);
  });

  afterEach(() => {
    injectTestDatabaseAdapter(null);
  });

  it('restricts clinical review queue access to clinical and super admins', async () => {
    await assert.rejects(
      marketplaceService.listLabClinicalReviewQueue({ userId: 'ops-user', role: UserRole.OPERATIONS_ADMIN }),
      /Only SUPER_ADMIN or CLINICAL_ADMIN/
    );
  });

  it('saves an audited review, increments its version, and only publishes patient-safe instructions', async () => {
    const first = await marketplaceService.saveLabClinicalReview(
      adminActor,
      'LAB-HEM-CBC',
      verifiedReview
    );
    assert.equal(first.status, 'VERIFIED');
    assert.equal(first.reviewVersion, 1);
    assert.equal(first.reviewerUserId, adminActor.userId);

    const second = await marketplaceService.saveLabClinicalReview(
      adminActor,
      'LAB-HEM-CBC',
      { ...verifiedReview, reviewNotes: 'Rechecked against the current approved laboratory SOP.' }
    );
    assert.equal(second.reviewVersion, 2);

    const queue = await marketplaceService.listLabClinicalReviewQueue(adminActor);
    assert.equal(queue.verifiedCount, 1);
    assert.equal(queue.items.find((item) => item.testCode === 'LAB-HEM-CBC')?.clinicalReviewStatus, 'VERIFIED');

    const patientLibrary = await marketplaceService.listPatientSafeLabMasterTestLibrary({ search: 'CBC' });
    const patientItem = patientLibrary.items.find((item) => item.testCode === 'LAB-HEM-CBC');
    assert.equal(patientItem?.patientPreparation, verifiedReview.patientPreparation);
    assert.equal(patientItem?.patientPrecautions, verifiedReview.precautions);
    assert.equal('specimenGuide' in (patientItem ?? {}), false);
    assert.equal('tubeOrContainer' in (patientItem ?? {}), false);
    assert.equal('requiredVolume' in (patientItem ?? {}), false);
  });

  it('does not allow operational admins to save a clinical SOP', async () => {
    await assert.rejects(
      marketplaceService.saveLabClinicalReview(
        { userId: 'ops-user', role: UserRole.OPERATIONS_ADMIN },
        'LAB-HEM-CBC',
        verifiedReview
      ),
      /Only SUPER_ADMIN or CLINICAL_ADMIN/
    );
  });
  it('lets an approved lab configure priced tests, but blocks home collection for imaging', async () => {
    const labActor = { userId: 'lab-partner-test-id', role: UserRole.LAB };
    adapter.seedTestUser({
      id: labActor.userId,
      mobile: '9000000002',
      role: UserRole.LAB,
      fullName: 'Test Laboratory',
    });
    await adapter.partnerProfile.create({
      data: {
        id: 'lab-profile-test-id',
        userId: labActor.userId,
        partnerCategory: 'LABORATORY',
        verificationStatus: 'VERIFIED_APPROVED',
        displayName: 'Test Laboratory',
        serviceCity: 'Todabhim',
        servicePincode: '321611',
        licenseExpiryDate: new Date('2035-01-01T00:00:00.000Z'),
      },
    });

    const created = await marketplaceService.selectLabMasterTestForPartner(labActor, {
      testCode: 'LAB-HEM-CBC',
      basePricePaise: 25000,
      homeCollectionAvailable: true,
      centerVisitAvailable: true,
      homeVisitFeePaise: 5000,
    });
    assert.equal(created.serviceCode, 'LAB-HEM-CBC');
    assert.equal(created.homeCollectionAvailable, true);
    assert.equal(created.centerVisitAvailable, true);
    assert.equal(created.approvalStatus, 'PENDING_APPROVAL');

    const updated = await marketplaceService.updateLabMasterTestForPartner(
      labActor,
      'LAB-HEM-CBC',
      {
        basePricePaise: 30000,
        homeCollectionAvailable: false,
        centerVisitAvailable: true,
        homeVisitFeePaise: 0,
        priceChangeReason: 'Updated test price',
      }
    );
    assert.equal(updated.homeCollectionAvailable, false);
    assert.equal(updated.centerVisitAvailable, true);
    assert.equal(updated.basePricePaise, 30000);

    await assert.rejects(
      marketplaceService.selectLabMasterTestForPartner(labActor, {
        testCode: 'LAB-RAD-XRAY-CHEST',
        basePricePaise: 50000,
        homeCollectionAvailable: true,
        centerVisitAvailable: true,
        homeVisitFeePaise: 0,
      }),
      /requires clinical facility collection/
    );

    const library = await marketplaceService.getPartnerLabMasterLibrary(labActor, { search: 'CBC' });
    const configured = library.items.find((item) => item.testCode === 'LAB-HEM-CBC');
    assert.equal(configured?.labConfiguration?.basePricePaise, 30000);
    assert.equal(configured?.labConfiguration?.homeCollectionAvailable, false);
    assert.equal(configured?.labConfiguration?.centerVisitAvailable, true);
  });

  it('clears previously verified specimen instructions when a test is rejected', async () => {
    await marketplaceService.saveLabClinicalReview(adminActor, 'LAB-HEM-CBC', verifiedReview);
    const rejected = await marketplaceService.saveLabClinicalReview(adminActor, 'LAB-HEM-CBC', {
      status: 'REJECTED',
      reviewNotes: 'The current specimen method is no longer approved; do not use the previous guide.',
    });
    assert.equal(rejected.status, 'REJECTED');
    assert.equal(rejected.tubeOrContainer, null);
    assert.equal(rejected.requiredVolume, null);

    const patientLibrary = await marketplaceService.listPatientSafeLabMasterTestLibrary({ search: 'CBC' });
    const patientItem = patientLibrary.items.find((item) => item.testCode === 'LAB-HEM-CBC');
    assert.equal(patientItem?.clinicalReviewStatus, 'REJECTED');
    assert.equal(patientItem?.patientPreparation, null);
    assert.equal(patientItem?.patientPrecautions, null);
  });

  it('publishes lab services under each enabled fulfillment mode, independent of the legacy deliveryMode', async () => {
    const labActor = { userId: 'catalog-lab-test-id', role: UserRole.LAB };
    adapter.seedTestUser({
      id: labActor.userId,
      mobile: '9000000003',
      role: UserRole.LAB,
      fullName: 'Catalog Laboratory',
    });
    await adapter.partnerProfile.create({
      data: {
        id: 'catalog-lab-profile-id',
        userId: labActor.userId,
        partnerCategory: 'LABORATORY',
        verificationStatus: 'VERIFIED_APPROVED',
        displayName: 'Catalog Laboratory',
        serviceCity: 'Todabhim',
        servicePincode: '321611',
        isPubliclyListed: true,
        isAcceptingBookings: true,
        licenseExpiryDate: new Date('2035-01-01T00:00:00.000Z'),
      },
    });
    const service = await adapter.partnerServiceCatalog.create({
      data: {
        id: 'catalog-lab-service-id',
        partnerProfileId: 'catalog-lab-profile-id',
        serviceCode: 'LAB-HEM-CBC',
        title: 'Complete Blood Count',
        titleHindi: 'सीबीसी',
        description: 'Complete blood count test',
        deliveryMode: 'SAMPLE_PICKUP',
        homeCollectionAvailable: true,
        centerVisitAvailable: true,
        basePricePaise: 20000,
        homeVisitFeePaise: 5000,
        durationMinutes: 30,
        preparationInstructions: 'Follow the laboratory instructions.',
        approvalStatus: 'APPROVED',
        isActive: true,
      },
    });
    const starts = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const ends = new Date(starts.getTime() + 30 * 60 * 1000);
    await adapter.partnerAvailabilitySlot.create({
      data: {
        id: 'catalog-lab-slot-id',
        partnerProfileId: 'catalog-lab-profile-id',
        serviceCatalogId: service.id,
        slotStartTime: starts,
        slotEndTime: ends,
        maxConcurrentCapacity: 1,
        bookedCount: 0,
        isBlocked: false,
      },
    });

    const homeResults = await marketplaceService.listPublicMarketplaceCatalog({
      category: 'LABORATORY',
      deliveryMode: 'SAMPLE_PICKUP',
    });
    const centerResults = await marketplaceService.listPublicMarketplaceCatalog({
      category: 'LABORATORY',
      deliveryMode: 'CLINIC_OR_FACILITY',
    });
    assert.equal(homeResults.length, 1);
    assert.equal(centerResults.length, 1);
    assert.equal(centerResults[0].service.centerVisitAvailable, true);
    assert.match(centerResults[0].service.preparationInstructions, /published only after qualified review/i);
  });


  it('allows a verified lab to turn bookings ON after a master-library test is approved and a future slot exists', async () => {
    const labActor = { userId: 'booking-toggle-lab-id', role: UserRole.LAB };
    adapter.seedTestUser({
      id: labActor.userId,
      mobile: '9000000004',
      role: UserRole.LAB,
      fullName: 'Booking Toggle Laboratory',
    });
    await adapter.partnerProfile.create({
      data: {
        id: 'booking-toggle-profile-id',
        userId: labActor.userId,
        partnerCategory: 'LABORATORY',
        verificationStatus: 'VERIFIED_APPROVED',
        displayName: 'Booking Toggle Laboratory',
        serviceCity: 'Todabhim',
        servicePincode: '321611',
        isPubliclyListed: false,
        isAcceptingBookings: false,
        licenseExpiryDate: new Date('2035-01-01T00:00:00.000Z'),
      },
    });
    const service = await adapter.partnerServiceCatalog.create({
      data: {
        id: 'booking-toggle-service-id',
        partnerProfileId: 'booking-toggle-profile-id',
        serviceCode: 'LAB-HEM-CBC',
        title: 'Complete Blood Count',
        titleHindi: 'सीबीसी',
        description: 'Complete blood count test',
        deliveryMode: 'SAMPLE_PICKUP',
        homeCollectionAvailable: true,
        centerVisitAvailable: true,
        basePricePaise: 25000,
        homeVisitFeePaise: 5000,
        durationMinutes: 30,
        preparationInstructions: 'Follow the laboratory instructions.',
        approvalStatus: 'APPROVED',
        isActive: true,
      },
    });
    const starts = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await adapter.partnerAvailabilitySlot.create({
      data: {
        id: 'booking-toggle-slot-id',
        partnerProfileId: 'booking-toggle-profile-id',
        serviceCatalogId: service.id,
        slotStartTime: starts,
        slotEndTime: new Date(starts.getTime() + 30 * 60 * 1000),
        maxConcurrentCapacity: 1,
        bookedCount: 0,
        isBlocked: false,
      },
    });

    const updated = await marketplaceService.updateOwnPartnerProfile(labActor, {
      isAcceptingBookings: true,
    });
    assert.equal(updated.isAcceptingBookings, true);
    assert.equal(updated.isPubliclyListed, true);
  });

});
