export type RefreshResponseClassification =
  | { status: 'refreshed'; csrfToken: string }
  | { status: 'invalid' }
  | { status: 'rejected' }
  | { status: 'transient' };

export function classifyRefreshResponse(
  status: number,
  payload: unknown
): RefreshResponseClassification;
