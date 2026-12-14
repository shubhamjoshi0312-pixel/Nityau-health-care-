export type VideoCallStatus = 'REQUESTED' | 'ACCEPTED' | 'ENDED' | 'CANCELLED' | 'REJECTED';
export type VideoCallParticipantRole = 'PATIENT' | 'DOCTOR';

/**
 * Ending a pending invitation means cancel (patient) or reject (doctor).
 * Ending an accepted room means hang up. Clinical encounter completion is
 * deliberately handled by the clinical workflow, not this state transition.
 */
export function getVideoCallTerminalStatus(
  status: VideoCallStatus,
  role: VideoCallParticipantRole
): Extract<VideoCallStatus, 'ENDED' | 'CANCELLED' | 'REJECTED'> {
  if (status === 'ENDED' || status === 'CANCELLED' || status === 'REJECTED') return status;
  if (status === 'REQUESTED') return role === 'PATIENT' ? 'CANCELLED' : 'REJECTED';
  return 'ENDED';
}

/** An accepted room may have issued participant tokens; retain its lock until LiveKit
 * confirms both participants have been removed and the tokens are revoked. */
export function shouldRetainVideoCallLockForRevocation(status: VideoCallStatus): boolean {
  return status === 'ACCEPTED';
}
