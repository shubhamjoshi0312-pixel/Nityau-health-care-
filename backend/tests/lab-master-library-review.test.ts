import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  LAB_MASTER_CATEGORIES,
  LAB_MASTER_TEST_LIBRARY,
  searchLabMasterTestLibrary,
  toPatientSafeLabMasterTest,
} from '../src/modules/marketplace/lab-master-library.js';
import { saveLabClinicalReviewSchema, selectLabMasterTestSchema } from '../src/modules/marketplace/marketplace.schemas.js';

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

  it('reveals patient preparation only after a verified review and never exposes lab-only tube fields', () => {
    const base = searchLabMasterTestLibrary().items[0];
    const safe = toPatientSafeLabMasterTest({
      ...base,
      clinicalReviewStatus: 'VERIFIED',
      specimenGuide: {
        status: 'VERIFIED',
        specimenType: 'Validated specimen',
        vacutainerOrContainer: 'Lab-specific tube',
        additive: 'Lab-specific additive',
        requiredVolume: 'Method-specific amount',
        collectionMethod: 'Follow the verified collection SOP.',
        patientPreparation: 'Follow the verified patient preparation steps.',
        precautions: 'Follow the verified precautions.',
        storageAndTransport: 'Follow the validated transport conditions.',
        rejectionCriteria: 'Reject samples meeting the documented rejection rules.',
        contraindications: 'Follow documented clinical precautions.',
        reviewedBy: 'clinical-admin-id',
        reviewedAt: new Date().toISOString(),
      },
    });
    assert.equal(safe.patientPreparation, 'Follow the verified patient preparation steps.');
    assert.equal(safe.patientPrecautions, 'Follow the verified precautions.');
    assert.equal('vacutainerOrContainer' in safe, false);
    assert.equal('requiredVolume' in safe, false);
  });

  it('keeps home sample collection opt-in for each newly configured lab test', () => {
    const defaults = selectLabMasterTestSchema.parse({
      testCode: 'LAB-HEM-CBC',
      basePricePaise: 10000,
    });
    assert.equal(defaults.homeCollectionAvailable, false);
    assert.equal(defaults.centerVisitAvailable, true);
  });

  it('requires every critical SOP field before a clinical review can be saved', () => {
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
    const missingTube = { ...valid, tubeOrContainer: '' };
    assert.equal(saveLabClinicalReviewSchema.safeParse(missingTube).success, false);
  });

  it('supports Hindi/English search across the expanded library', () => {
    assert.ok(searchLabMasterTestLibrary({ search: 'Reticulocyte' }).totalCount >= 1);
    assert.ok(searchLabMasterTestLibrary({ search: 'छाती का एक्स-रे' }).totalCount >= 1);
  });
});
