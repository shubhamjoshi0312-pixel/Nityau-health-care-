import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  hasCompletedLabSampleProcessingCycle,
  isAllowedLabSampleTransition,
  resolveLabCollectionMode,
} from '../src/modules/medical-records/lab-sample-workflow.js';

describe('lab sample workflow transitions', () => {
  it('requires collection as the first recorded sample event', () => {
    assert.equal(isAllowedLabSampleTransition(null, 'SAMPLE_COLLECTED'), true);
    assert.equal(isAllowedLabSampleTransition(null, 'PROCESSING'), false);
    assert.equal(isAllowedLabSampleTransition(undefined, 'REPORT_READY'), false);
  });

  it('allows only the next operational stage', () => {
    assert.equal(isAllowedLabSampleTransition('SAMPLE_COLLECTED', 'RECEIVED_AT_LAB'), true);
    assert.equal(isAllowedLabSampleTransition('RECEIVED_AT_LAB', 'PROCESSING'), true);
    assert.equal(isAllowedLabSampleTransition('PROCESSING', 'REPORT_READY'), false);
    assert.equal(isAllowedLabSampleTransition('SAMPLE_COLLECTED', 'REPORT_READY'), false);
    assert.equal(isAllowedLabSampleTransition('RECEIVED_AT_LAB', 'REPORT_READY'), false);
  });

  it('supports recollection as a controlled restart and keeps terminal states closed', () => {
    assert.equal(isAllowedLabSampleTransition('PROCESSING', 'RECOLLECTION_REQUIRED'), true);
    assert.equal(isAllowedLabSampleTransition('RECOLLECTION_REQUIRED', 'SAMPLE_COLLECTED'), true);
    assert.equal(isAllowedLabSampleTransition('REPORT_READY', 'PROCESSING'), false);
    assert.equal(isAllowedLabSampleTransition('REJECTED', 'SAMPLE_COLLECTED'), false);
  });
});

describe('lab sample processing evidence', () => {
  it('requires collection, lab receipt and processing in the current sample cycle', () => {
    assert.equal(hasCompletedLabSampleProcessingCycle([
      'SAMPLE_COLLECTED', 'RECEIVED_AT_LAB', 'PROCESSING',
    ]), true);
    assert.equal(hasCompletedLabSampleProcessingCycle([
      'SAMPLE_COLLECTED', 'PROCESSING',
    ]), false);
    assert.equal(hasCompletedLabSampleProcessingCycle([
      'SAMPLE_COLLECTED', 'RECEIVED_AT_LAB', 'RECOLLECTION_REQUIRED',
      'SAMPLE_COLLECTED', 'RECEIVED_AT_LAB',
    ]), false);
    assert.equal(hasCompletedLabSampleProcessingCycle([
      'SAMPLE_COLLECTED', 'RECEIVED_AT_LAB', 'PROCESSING',
      'RECOLLECTION_REQUIRED', 'SAMPLE_COLLECTED', 'RECEIVED_AT_LAB', 'PROCESSING',
    ]), true);
    assert.equal(hasCompletedLabSampleProcessingCycle([
      'SAMPLE_COLLECTED', 'RECEIVED_AT_LAB', 'PROCESSING', 'REJECTED',
    ]), false);
    assert.equal(hasCompletedLabSampleProcessingCycle([
      'SAMPLE_COLLECTED', 'RECEIVED_AT_LAB', 'PROCESSING', 'REPORT_READY',
    ]), false);
  });
});


describe('lab collection mode resolution', () => {
  it('derives HOME_COLLECTION from SAMPLE_PICKUP and LAB_WALK_IN from CLINIC_OR_FACILITY', () => {
    assert.equal(resolveLabCollectionMode('SAMPLE_PICKUP'), 'HOME_COLLECTION');
    assert.equal(resolveLabCollectionMode('CLINIC_OR_FACILITY'), 'LAB_WALK_IN');
  });

  it('fails closed for unsupported delivery modes instead of treating them as home collection', () => {
    assert.equal(resolveLabCollectionMode('HOME_VISIT'), null);
    assert.equal(resolveLabCollectionMode('TELECONSULTATION'), null);
    assert.equal(resolveLabCollectionMode('UNKNOWN'), null);
  });
});
