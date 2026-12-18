import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isAllowedLabSampleTransition } from '../src/modules/medical-records/lab-sample-workflow.js';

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
