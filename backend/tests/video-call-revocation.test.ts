import assert from 'node:assert/strict';
import { test } from 'node:test';
import jwt from 'jsonwebtoken';
import { canReleaseCallLockAfterTokenExpiry, removeCallParticipants, removeLiveKitParticipant } from '../src/modules/video-consultations/video-call-revocation.worker.js';
import { shouldRetainVideoCallLockForRevocation } from '../src/modules/video-consultations/video-call-lifecycle.js';

test('LiveKit participant removal uses a room-scoped roomAdmin token and explicit revocation cutoff', async () => {
  process.env.LIVEKIT_URL = 'wss://example.livekit.cloud';
  process.env.LIVEKIT_API_KEY = 'test-api-key';
  process.env.LIVEKIT_API_SECRET = 'test-api-secret';
  const captured: { url?: URL; init?: RequestInit } = {};

  await removeLiveKitParticipant('ayu-enc-123', 'patient-user-123', async (input, init) => {
    captured.url = new URL(String(input));
    captured.init = init;
    return new Response('{}', { status: 200 });
  });

  assert.equal(captured.url?.protocol, 'https:');
  assert.equal(captured.url?.pathname, '/twirp/livekit.RoomService/RemoveParticipant');
  assert.equal(captured.init?.method, 'POST');
  const body = JSON.parse(String(captured.init?.body));
  assert.equal(body.room, 'ayu-enc-123');
  assert.equal(body.identity, 'patient-user-123');
  assert.ok(Number.isInteger(body.revoke_token_ts));
  const authorization = new Headers(captured.init?.headers).get('Authorization');
  assert.ok(authorization?.startsWith('Bearer '));
  const claims = jwt.verify(authorization!.slice(7), 'test-api-secret') as jwt.JwtPayload;
  assert.equal(claims.iss, 'test-api-key');
  assert.equal(claims.sub, 'ayu-video-call-revocation-worker');
  assert.deepEqual(claims.video, { room: 'ayu-enc-123', roomAdmin: true });
});

test('LiveKit participant removal surfaces upstream failures so the reconciler can retry', async () => {
  process.env.LIVEKIT_URL = 'wss://example.livekit.cloud';
  process.env.LIVEKIT_API_KEY = 'test-api-key';
  process.env.LIVEKIT_API_SECRET = 'test-api-secret';
  await assert.rejects(
    removeLiveKitParticipant('ayu-enc-456', 'doctor-user-456', async () => new Response('{}', { status: 503 })),
    /LIVEKIT_REMOVE_FAILED_503/
  );
});

test('revocation removes both patient and doctor identities independently', async () => {
  const removed: string[] = [];
  await removeCallParticipants('ayu-enc-call-1', 'patient-1', 'doctor-1', async (room, identity) => {
    assert.equal(room, 'ayu-enc-call-1');
    removed.push(identity);
  });
  assert.deepEqual(removed, ['patient-1', 'doctor-1']);
});

test('a failed second participant removal rejects so a later poll retries both safely', async () => {
  const attempts: string[] = [];
  await assert.rejects(removeCallParticipants('ayu-enc-call-2', 'patient-2', 'doctor-2', async (_room, identity) => {
    attempts.push(identity);
    if (identity === 'doctor-2') throw new Error('temporary upstream failure');
  }), /temporary upstream failure/);
  assert.deepEqual(attempts, ['patient-2', 'doctor-2']);
});

test('an accepted call retains its doctor lock until remote token revocation succeeds', () => {
  assert.equal(shouldRetainVideoCallLockForRevocation('ACCEPTED'), true);
  assert.equal(shouldRetainVideoCallLockForRevocation('REQUESTED'), false);
  assert.equal(shouldRetainVideoCallLockForRevocation('ENDED'), false);
  assert.equal(shouldRetainVideoCallLockForRevocation('CANCELLED'), false);
  assert.equal(shouldRetainVideoCallLockForRevocation('REJECTED'), false);
});

test('a retained call lock can be released after participant tokens expire with clock-skew grace', () => {
  const endedAt = new Date('2026-12-14T10:00:00.000Z');
  const beforeExpiry = endedAt.getTime() + (10 * 60 * 1000) + 59_999;
  const afterExpiry = endedAt.getTime() + (10 * 60 * 1000) + 60_000;
  assert.equal(canReleaseCallLockAfterTokenExpiry(endedAt, beforeExpiry), false);
  assert.equal(canReleaseCallLockAfterTokenExpiry(endedAt, afterExpiry), true);
});
