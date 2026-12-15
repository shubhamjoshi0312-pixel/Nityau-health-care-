import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getVideoCallTerminalStatus } from '../src/modules/video-consultations/video-call-lifecycle.js';

describe('video consultation terminal lifecycle', () => {
  it('cancels a pending invitation when the patient ends it', () => {
    assert.equal(getVideoCallTerminalStatus('REQUESTED', 'PATIENT'), 'CANCELLED');
  });

  it('rejects a pending invitation when the doctor ends it', () => {
    assert.equal(getVideoCallTerminalStatus('REQUESTED', 'DOCTOR'), 'REJECTED');
  });

  it('ends an accepted call without completing the clinical encounter', () => {
    assert.equal(getVideoCallTerminalStatus('ACCEPTED', 'PATIENT'), 'ENDED');
    assert.equal(getVideoCallTerminalStatus('ACCEPTED', 'DOCTOR'), 'ENDED');
  });

  it('keeps terminal states terminal on repeated requests', () => {
    assert.equal(getVideoCallTerminalStatus('ENDED', 'PATIENT'), 'ENDED');
    assert.equal(getVideoCallTerminalStatus('CANCELLED', 'DOCTOR'), 'CANCELLED');
    assert.equal(getVideoCallTerminalStatus('REJECTED', 'PATIENT'), 'REJECTED');
  });
});
