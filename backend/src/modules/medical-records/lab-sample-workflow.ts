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
  PROCESSING: ['REPORT_READY', 'RECOLLECTION_REQUIRED', 'REJECTED'],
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
