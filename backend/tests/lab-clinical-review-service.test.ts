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
});
