export type LabCollectionMode = 'HOME_COLLECTION' | 'LAB_WALK_IN';

/** Resolve the patient-selected lab fulfilment mode from the persisted booking mode. */
export function resolveLabCollectionMode(deliveryMode: string): LabCollectionMode | null {
  switch (deliveryMode) {
    case 'SAMPLE_PICKUP':
      return 'HOME_COLLECTION';
    case 'CLINIC_OR_FACILITY':
      return 'LAB_WALK_IN';
    default:
      return null;
  }
}

export type LabSampleWorkflowStatus =
  | 'SAMPLE_COLLECTED'
  | 'RECEIVED_AT_LAB'
  | 'PROCESSING'
  | 'REPORT_READY'
  | 'RECOLLECTION_REQUIRED'
  | 'REJECTED';

const ALLOWED_NEXT_SAMPLE_STATUSES: Record<string, readonly LabSampleWorkflowStatus[]> = {
  SAMPLE_COLLECTED: ['RECEIVED_AT_LAB', 'RECOLLECTION_REQUIRED', 'REJECTED'],
  RECEIVED_AT_LAB: ['PROCESSING', 'RECOLLECTION_REQUIRED', 'REJECTED'],
  PROCESSING: ['RECOLLECTION_REQUIRED', 'REJECTED'],
  RECOLLECTION_REQUIRED: ['SAMPLE_COLLECTED', 'REJECTED'],
  REPORT_READY: [],
  REJECTED: [],
};

export function isAllowedLabSampleTransition(
  currentStatus: string | null | undefined,
  nextStatus: string
): nextStatus is LabSampleWorkflowStatus {
  if (!currentStatus) return nextStatus === 'SAMPLE_COLLECTED';
  return ALLOWED_NEXT_SAMPLE_STATUSES[currentStatus]?.includes(
    nextStatus as LabSampleWorkflowStatus
  ) ?? false;
}

export function hasCompletedLabSampleProcessingCycle(
  statuses: readonly string[]
): boolean {
  // Report upload is allowed only while the current sample is actively in
  // processing. Earlier processing events must not authorize an upload after
  // the sample was rejected, sent for recollection, or already marked ready.
  if (statuses.at(-1) !== 'PROCESSING') return false;

  const lastRecollectionIndex = statuses.lastIndexOf('RECOLLECTION_REQUIRED');
  const currentSampleCycle = statuses.slice(lastRecollectionIndex + 1);
  const collectedIndex = currentSampleCycle.indexOf('SAMPLE_COLLECTED');
  if (collectedIndex < 0) return false;
  const receivedIndex = currentSampleCycle.indexOf('RECEIVED_AT_LAB', collectedIndex + 1);
  if (receivedIndex < 0) return false;
  const processingIndex = currentSampleCycle.indexOf('PROCESSING', receivedIndex + 1);
  return processingIndex > receivedIndex;
}
