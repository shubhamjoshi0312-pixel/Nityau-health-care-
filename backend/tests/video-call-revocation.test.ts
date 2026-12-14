import assert from 'node:assert/strict';
import { test } from 'node:test';
import jwt from 'jsonwebtoken';
import { removeLiveKitParticipant } from '../src/modules/video-consultations/video-call-revocation.worker.js';

test('LiveKit participant removal uses a room-scoped roomAdmin token and explicit revocation cutoff', async () => {
  process.env.LIVEKIT_URL = 'wss://example.livekit.cloud';
  process.env.LIVEKIT_API_KEY = 'test-api-key';
  process.env.LIVEKIT_API_SECRET = 'test-api-secret';
  let requestUrl: URL | null = null;
  let requestInit: RequestInit | undefined;

  await removeLiveKitParticipant('ayu-enc-123', 'patient-user-123', async (input, init) => {
    requestUrl = new URL(String(input));
    requestInit = init;
    return new Response('{}', { status: 200 });
  });

  assert.equal(requestUrl?.protocol, 'https:');
  assert.equal(requestUrl?.pathname, '/twirp/livekit.RoomService/RemoveParticipant');
  assert.equal(requestInit?.method, 'POST');
  const body = JSON.parse(String(requestInit?.body));
  assert.equal(body.room, 'ayu-enc-123');
  assert.equal(body.identity, 'patient-user-123');
  assert.ok(Number.isInteger(body.revoke_token_ts));
  const authorization = new Headers(requestInit?.headers).get('Authorization');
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
