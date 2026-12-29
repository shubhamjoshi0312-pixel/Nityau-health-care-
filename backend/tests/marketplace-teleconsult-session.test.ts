import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveTeleconsultSession } from '../src/common/utils/crypto.util.ts';

test('generic marketplace teleconsultation fails closed until LiveKit credentials are integrated', () => {
  const session = deriveTeleconsultSession({
    bookingId: 'booking-test-1',
    patientId: 'patient-test-1',
    partnerProfileId: 'doctor-test-1',
  });

  assert.equal(session.roomCode, '');
  assert.equal(session.joinUrl, '');
  assert.equal(session.provider, 'LIVEKIT_INTEGRATION_REQUIRED');
  assert.doesNotMatch(session.joinUrl, /^https:\/\//);
});
