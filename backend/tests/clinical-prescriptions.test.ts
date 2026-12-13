import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AppError } from '../src/common/errors/app-error.js';
import {
  createPrescriptionDraftSchema,
  parsePrescriptionInput,
} from '../src/modules/clinical-prescriptions/clinical-prescriptions.schemas.js';

const validContent = {
  investigations: [{ name: 'CBC', code: 'CBC' }],
  medicines: [{
    name: 'Example medicine',
    strength: '500 mg',
    dosageForm: 'tablet',
    dose: '1 tablet',
    route: 'oral',
    frequency: 'twice daily',
    duration: '5 days',
  }],
  injectables: [{
    name: 'Example injection',
    strength: '1 g',
    dose: '1 g',
    route: 'intravenous',
    frequency: 'once',
    duration: 'single dose',
    administrationBy: 'QUALIFIED_HEALTHCARE_PROFESSIONAL',
  }],
  followUp: {
    required: true,
    reason: 'Clinical reassessment requested',
    facilityName: 'Doctor clinic',
  },
  advice: 'Take rest and follow the written instructions.',
};

describe('Clinical prescription draft validation', () => {
  it('accepts a complete clinician-entered draft with all clinical sections', () => {
    const parsed = parsePrescriptionInput(createPrescriptionDraftSchema, {
      encounterId: '0f2b4e7a-0d8c-4c1b-9f73-2e2a4f8d0b11',
      content: validContent,
    });

    assert.equal(parsed.content.investigations[0].name, 'CBC');
    assert.equal(parsed.content.medicines[0].route, 'oral');
    assert.equal(parsed.content.injectables[0].administrationBy, 'QUALIFIED_HEALTHCARE_PROFESSIONAL');
    assert.equal(parsed.content.followUp.required, true);
  });

  it('rejects a medicine with missing dose/route/frequency/duration details', () => {
    assert.throws(
      () => parsePrescriptionInput(createPrescriptionDraftSchema, {
        encounterId: '0f2b4e7a-0d8c-4c1b-9f73-2e2a4f8d0b11',
        content: {
          ...validContent,
          medicines: [{ name: 'Unclear medicine', strength: 'unknown', dosageForm: 'tablet' }],
        },
      }),
      (error: unknown) => error instanceof AppError && error.statusCode === 422
    );
  });

  it('requires a clinician-entered reason when follow-up is marked required', () => {
    assert.throws(
      () => parsePrescriptionInput(createPrescriptionDraftSchema, {
        encounterId: '0f2b4e7a-0d8c-4c1b-9f73-2e2a4f8d0b11',
        content: {
          ...validContent,
          followUp: { required: true, facilityName: 'Doctor clinic' },
        },
      }),
      (error: unknown) => error instanceof AppError &&
        error.statusCode === 422 &&
        String(error.message).includes('reason')
    );
  });

  it('allows follow-up to be optional without inventing a reason or appointment', () => {
    const parsed = parsePrescriptionInput(createPrescriptionDraftSchema, {
      encounterId: '0f2b4e7a-0d8c-4c1b-9f73-2e2a4f8d0b11',
      content: {
        ...validContent,
        followUp: { required: false },
      },
    });
    assert.equal(parsed.content.followUp.required, false);
  });

  it('rejects an injectable without qualified-professional administration control', () => {
    const { administrationBy: _ignored, ...unsafeInjectable } = validContent.injectables[0];
    assert.throws(
      () => parsePrescriptionInput(createPrescriptionDraftSchema, {
        encounterId: '0f2b4e7a-0d8c-4c1b-9f73-2e2a4f8d0b11',
        content: {
          ...validContent,
          injectables: [unsafeInjectable],
        },
      }),
      (error: unknown) => error instanceof AppError && error.statusCode === 422
    );
  });

  it('rejects unexpected fields instead of silently accepting unreviewed data', () => {
    assert.throws(
      () => parsePrescriptionInput(createPrescriptionDraftSchema, {
        encounterId: '0f2b4e7a-0d8c-4c1b-9f73-2e2a4f8d0b11',
        content: { ...validContent, autoApproved: true },
      }),
      (error: unknown) => error instanceof AppError && error.statusCode === 422
    );
  });
});
