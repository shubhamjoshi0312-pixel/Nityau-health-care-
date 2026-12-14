import jwt from 'jsonwebtoken';
import { ConsentPurpose, ConsultationEncounterMode, ConsultationEncounterStatus } from '@prisma/client';
import { prisma } from '../../database/prisma.js';
import { env } from '../../config/env.js';

const POLL_INTERVAL_MS = 15_000;
const REQUEST_TIMEOUT_MS = 8_000;
const PARTICIPANT_TOKEN_TTL_MS = 10 * 60 * 1000;
const REVOCATION_FALLBACK_GRACE_MS = 60_000;

type LiveKitConfig = { serverUrl: string; apiKey: string; apiSecret: string };

function getLiveKitConfig(): LiveKitConfig {
  const serverUrl = env.LIVEKIT_URL;
  const apiKey = env.LIVEKIT_API_KEY;
  const apiSecret = env.LIVEKIT_API_SECRET;
  let parsed: URL | null = null;
  try { parsed = new URL(serverUrl); } catch { parsed = null; }
  if (!parsed || parsed.protocol !== 'wss:' || !parsed.hostname || !apiKey || !apiSecret) {
    throw new Error('LIVEKIT_NOT_CONFIGURED');
  }
  return { serverUrl, apiKey, apiSecret };
}

function createRoomAdminToken(config: LiveKitConfig, roomName: string): string {
  return jwt.sign(
    { video: { room: roomName, roomAdmin: true } },
    config.apiSecret,
    { algorithm: 'HS256', issuer: config.apiKey, subject: 'ayu-video-call-revocation-worker', expiresIn: '1m' }
  );
}

export async function removeLiveKitParticipant(
  roomName: string,
  identity: string,
  fetchImpl: typeof fetch = fetch
): Promise<void> {
  const config = getLiveKitConfig();
  const endpoint = new URL(config.serverUrl);
  endpoint.protocol = endpoint.protocol === 'wss:' ? 'https:' : 'http:';
  endpoint.pathname = `${endpoint.pathname.replace(/\/$/, '')}/twirp/livekit.RoomService/RemoveParticipant`;
  endpoint.search = '';

  const token = createRoomAdminToken(config, roomName);
  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      room: roomName,
      identity,
      // LiveKit Cloud accepts an explicit cutoff only within 60 seconds of server time.
      revoke_token_ts: Math.floor(Date.now() / 1000),
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!response.ok) throw new Error(`LIVEKIT_REMOVE_FAILED_${response.status}`);
}

export function canReleaseCallLockAfterTokenExpiry(updatedAt: Date, now = Date.now()): boolean {
  return now >= updatedAt.getTime() + PARTICIPANT_TOKEN_TTL_MS + REVOCATION_FALLBACK_GRACE_MS;
}

async function findInvalidAcceptedVideoCalls() {
  const encounters = await prisma.consultationEncounter.findMany({
    where: {
      mode: ConsultationEncounterMode.VIDEO,
      OR: [
        { videoCallStatus: 'ACCEPTED' },
        {
          videoCallStatus: { in: ['ENDED', 'CANCELLED', 'REJECTED'] },
          videoCallLock: { isNot: null },
        },
      ],
    },
    orderBy: { startedAt: 'asc' },
  });

  const invalid = [];
  for (const encounter of encounters) {
    const patient = await prisma.patient.findUnique({ where: { id: encounter.patientId } });
    const [consent, doctor, patientUser] = await Promise.all([
      patient ? prisma.patientConsent.findUnique({
        where: {
          patientUserId_purpose: {
            patientUserId: patient.userId,
            purpose: ConsentPurpose.CLINICAL_CONSULTATION,
          },
        },
      }) : Promise.resolve(null),
      prisma.user.findUnique({ where: { id: encounter.doctorUserId } }),
      patient ? prisma.user.findUnique({ where: { id: patient.userId } }) : Promise.resolve(null),
    ]);

    const consentSnapshotMatches = Boolean(
      consent &&
      consent.id === encounter.consentId &&
      consent.isGranted &&
      consent.grantedAt &&
      encounter.consentGrantedAtSnapshot &&
      consent.grantedAt.getTime() === encounter.consentGrantedAtSnapshot.getTime()
    );

    const terminalCallAwaitingRevocation = ['ENDED', 'CANCELLED', 'REJECTED'].includes(encounter.videoCallStatus);
    if (
      terminalCallAwaitingRevocation ||
      encounter.status !== ConsultationEncounterStatus.IN_PROGRESS ||
      !consentSnapshotMatches ||
      !doctor?.isActive ||
      !patientUser?.isActive
    ) {
      invalid.push({
        encounterId: encounter.id,
        patientUserId: patient?.userId ?? null,
        doctorUserId: encounter.doctorUserId,
        videoCallStatus: encounter.videoCallStatus,
        updatedAt: encounter.updatedAt,
      });
    }
  }
  return invalid;
}

export async function removeCallParticipants(
  roomName: string,
  patientUserId: string,
  doctorUserId: string,
  removeParticipant: typeof removeLiveKitParticipant = removeLiveKitParticipant
): Promise<void> {
  await removeParticipant(roomName, patientUserId);
  await removeParticipant(roomName, doctorUserId);
}

async function markCallEndedAwaitingRevocation(encounterId: string): Promise<void> {
  // Stop any new participant-token issuance immediately, but keep the lock as
  // a durable retry marker until remote removal succeeds or all tokens expire.
  await prisma.consultationEncounter.updateMany({
    where: { id: encounterId, videoCallStatus: 'ACCEPTED' },
    data: { videoCallStatus: 'ENDED' },
  });
}

async function closeCallAfterRemoteRemoval(encounterId: string): Promise<void> {
  await prisma.videoConsultationCallLock.deleteMany({ where: { encounterId } });
}

/**
 * Accepted invalid calls and terminal calls with a retained call lock are durable retry
 * sources. The lock is retained after hang-up until LiveKit confirms both participant
 * removals, or the 10-minute participant tokens have expired with a 60-second grace.
 */
export async function reconcileInvalidVideoCalls(): Promise<{ scanned: number; revoked: number; failed: number }> {
  const invalidCalls = await findInvalidAcceptedVideoCalls();
  let revoked = 0;
  let failed = 0;

  for (const call of invalidCalls) {
    if (!call.patientUserId) { failed += 1; continue; }
    try {
      if (call.videoCallStatus === 'ACCEPTED') {
        await markCallEndedAwaitingRevocation(call.encounterId);
      } else if (canReleaseCallLockAfterTokenExpiry(call.updatedAt)) {
        // If LiveKit has no room to remove, the lock must not block the doctor forever.
        // The API issues 10-minute tokens and ENDED prevents any further token issuance.
        await closeCallAfterRemoteRemoval(call.encounterId);
        revoked += 1;
        continue;
      }
      const roomName = `ayu-enc-${call.encounterId}`;
      await removeCallParticipants(roomName, call.patientUserId, call.doctorUserId);
      await closeCallAfterRemoteRemoval(call.encounterId);
      revoked += 1;
    } catch {
      // Keep the lock as a durable retry marker. Never expose upstream metadata.
      failed += 1;
    }
  }
  return { scanned: invalidCalls.length, revoked, failed };
}

export function startVideoCallRevocationReconciler(): () => void {
  let stopped = false;
  let running = false;
  const run = async () => {
    if (stopped || running) return;
    running = true;
    try {
      const result = await reconcileInvalidVideoCalls();
      if (result.scanned > 0) {
        console.info(JSON.stringify({ event: 'video_call_revocation_reconciled', ...result }));
      }
    } catch {
      // Transient database/configuration errors must not crash the HTTP server.
    } finally { running = false; }
  };
  void run();
  const timer = setInterval(() => void run(), POLL_INTERVAL_MS);
  timer.unref?.();
  return () => { stopped = true; clearInterval(timer); };
}
