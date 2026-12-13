import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  LAB_MASTER_CATEGORIES,
  LAB_MASTER_TEST_LIBRARY,
  searchLabMasterTestLibrary,
  toPatientSafeLabMasterTest,
} from '../src/modules/marketplace/lab-master-library.js';

describe('AYUVDWAR diagnostic master library safety and coverage', () => {
  it('contains a broad searchable catalogue with unique stable test codes', () => {
    assert.ok(LAB_MASTER_CATEGORIES.length >= 20);
    assert.ok(LAB_MASTER_TEST_LIBRARY.length >= 110);
    const codes = LAB_MASTER_TEST_LIBRARY.map((item) => item.testCode);
    assert.equal(new Set(codes).size, codes.length);
  });

  it('marks collection instructions as pending until qualified clinical review', () => {
    const result = searchLabMasterTestLibrary();
    assert.equal(result.totalCount, LAB_MASTER_TEST_LIBRARY.length);
    for (const item of result.items) {
      assert.equal(item.clinicalReviewStatus, 'PENDING_CLINICAL_REVIEW');
      assert.equal(item.specimenGuide.status, 'PENDING_CLINICAL_REVIEW');
      assert.equal(item.specimenGuide.vacutainerOrContainer, null);
      assert.equal(item.specimenGuide.additive, null);
      assert.equal(item.specimenGuide.requiredVolume, null);
      assert.equal(item.specimenGuide.storageAndTransport, null);
      assert.equal(item.specimenGuide.rejectionCriteria, null);
      assert.equal(item.specimenGuide.contraindications, null);
    }
  });

  it('keeps X-ray, CT, MRI and ultrasound services center-only by default', () => {
    const imaging = searchLabMasterTestLibrary({ category: 'RADIOLOGY_AND_IMAGING' });
    const centerOnly = imaging.items.filter((item) =>
      /X-Ray|Ultrasound|CT |MRI |Mammography|DEXA|Echocardiography/i.test(item.englishName)
    );
    assert.ok(centerOnly.length >= 15);
    assert.ok(centerOnly.every((item) => item.homeCollectionSupported === false));
  });

  it('never exposes unreviewed tube, volume, preparation or reference-range details to patients', () => {
    const result = searchLabMasterTestLibrary();
    const safe = toPatientSafeLabMasterTest(result.items[0]);
    assert.equal(safe.clinicalReviewStatus, 'PENDING_CLINICAL_REVIEW');
    assert.equal('sampleType' in safe, false);
    assert.equal('preparationInstructions' in safe, false);
    assert.equal('referenceRangeSummary' in safe, false);
    assert.equal('specimenGuide' in safe, false);
    assert.ok(safe.patientInstructionNotice.includes('qualified review'));
  });

  it('supports Hindi/English search across the expanded library', () => {
    assert.ok(searchLabMasterTestLibrary({ search: 'Reticulocyte' }).totalCount >= 1);
    assert.ok(searchLabMasterTestLibrary({ search: 'छाती का एक्स-रे' }).totalCount >= 1);
  });
});
