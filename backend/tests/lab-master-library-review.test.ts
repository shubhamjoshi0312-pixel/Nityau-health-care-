import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  LAB_MASTER_CATEGORIES,
  LAB_MASTER_TEST_LIBRARY,
  searchLabMasterTestLibrary,
  toPatientSafeLabMasterTest,
} from '../src/modules/marketplace/lab-master-library.js';
import { saveLabClinicalReviewSchema } from '../src/modules/marketplace/marketplace.schemas.js';

describe('AYUVDWAR diagnostic master library and clinical review safety', () => {
  it('contains 20 categories and at least 110 uniquely coded diagnostic services', () => {
    assert.ok(LAB_MASTER_CATEGORIES.length >= 20);
    assert.ok(LAB_MASTER_TEST_LIBRARY.length >= 110);
    const codes = LAB_MASTER_TEST_LIBRARY.map((item) => item.testCode);
    assert.equal(new Set(codes).size, codes.length);
  });

  it('keeps every specimen guide pending until an authorized review is saved', () => {
    const result = searchLabMasterTestLibrary();
    assert.equal(result.totalCount, LAB_MASTER_TEST_LIBRARY.length);
    for (const item of result.items) {
      assert.equal(item.clinicalReviewStatus, 'PENDING_CLINICAL_REVIEW');
      assert.equal(item.specimenGuide.status, 'PENDING_CLINICAL_REVIEW');
      assert.equal(item.specimenGuide.vacutainerOrContainer, null);
      assert.equal(item.specimenGuide.additive, null);
      assert.equal(item.specimenGuide.requiredVolume, null);
      assert.equal(item.specimenGuide.storageAndTransport, null);
    }
  });

  it('keeps imaging tests center-only by default', () => {
    const imaging = searchLabMasterTestLibrary({ category: 'RADIOLOGY_AND_IMAGING' });
    const centerOnly = imaging.items.filter((item) =>
      /X-Ray|Ultrasound|CT |MRI |Mammography|DEXA|Echocardiography/i.test(item.englishName)
    );
    assert.ok(centerOnly.length >= 15);
    assert.ok(centerOnly.every((item) => item.homeCollectionSupported === false));
  });

  it('does not expose unreviewed tube, volume, preparation or reference range details to patients', () => {
    const item = searchLabMasterTestLibrary().items[0];
    const safe = toPatientSafeLabMasterTest(item);
    assert.equal(safe.clinicalReviewStatus, 'PENDING_CLINICAL_REVIEW');
    assert.equal('sampleType' in safe, false);
    assert.equal('preparationInstructions' in safe, false);
    assert.equal('referenceRangeSummary' in safe, false);
    assert.equal('specimenGuide' in safe, false);
  });

  it('requires all critical SOP fields before a clinical review can be saved', () => {
    const valid = {
      status: 'VERIFIED',
      specimenType: 'Serum per validated method',
      tubeOrContainer: 'SST tube per analyzer SOP',
      additive: 'As specified by validated tube manufacturer',
      requiredVolume: 'As specified by validated assay method',
      collectionMethod: 'Qualified staff follow the current laboratory SOP.',
      patientPreparation: 'Preparation is confirmed with the ordering clinician and laboratory.',
      precautions: 'Apply patient-specific precautions and collection safety checks.',
      storageAndTransport: 'Follow validated time and temperature limits from the method.',
      rejectionCriteria: 'Reject clotted, leaking, mislabeled or unsuitable specimens per SOP.',
      contraindications: 'Document test-specific contraindications; do not infer none.',
      reviewNotes: 'Reviewed against current approved laboratory SOP and assay insert.',
    };
    assert.equal(saveLabClinicalReviewSchema.safeParse(valid).success, true);
    assert.equal(saveLabClinicalReviewSchema.safeParse({ ...valid, tubeOrContainer: '' }).success, false);
    assert.equal(
      saveLabClinicalReviewSchema.safeParse({
        status: 'REJECTED',
        reviewNotes: 'The current method insert and specimen SOP are not validated.'
      }).success,
      true
    );
  });

  it('supports Hindi and English search', () => {
    assert.ok(searchLabMasterTestLibrary({ search: 'Reticulocyte' }).totalCount >= 1);
    assert.ok(searchLabMasterTestLibrary({ search: 'छाती का एक्स-रे' }).totalCount >= 1);
  });
});
