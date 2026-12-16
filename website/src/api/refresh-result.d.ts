export type RefreshResponseClassification =
  | { status: 'refreshed'; accessToken: string }
  | { status: 'invalid' }
  | { status: 'rejected' }
  | { status: 'transient' };

export function classifyRefreshResponse(
  status: number,
  payload: unknown
): RefreshResponseClassification;
