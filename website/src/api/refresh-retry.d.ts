export const REFRESH_EXCLUDED_PATHS: Set<string>;
export function isRefreshExcludedPath(path: string): boolean;

export type RefreshRetryResult<TResponse, TRefreshResult> = {
  response: TResponse;
  refreshResult: TRefreshResult | null;
};

export function retryOnceAfterRefresh<TResponse, TRefreshResult extends { status: string }>(
  initialResponse: TResponse,
  isUnauthorized: (response: TResponse) => boolean,
  refreshExcluded: boolean,
  refresh: () => Promise<TRefreshResult>,
  retryOriginalRequest: () => Promise<TResponse>
): Promise<RefreshRetryResult<TResponse, TRefreshResult>>;
