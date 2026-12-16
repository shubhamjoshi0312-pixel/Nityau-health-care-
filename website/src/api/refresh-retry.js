export const REFRESH_EXCLUDED_PATHS = new Set([
  '/auth/login',
  '/auth/register',
  '/auth/logout',
  '/auth/logout/refresh-session',
  '/auth/refresh',
  '/auth/change-password',
]);

export function isRefreshExcludedPath(path) {
  return REFRESH_EXCLUDED_PATHS.has(path);
}

export async function retryOnceAfterRefresh(
  initialResponse,
  isUnauthorized,
  refreshExcluded,
  refresh,
  retryOriginalRequest
) {
  if (!isUnauthorized(initialResponse) || refreshExcluded) {
    return { response: initialResponse, refreshResult: null };
  }

  const refreshResult = await refresh();
  if (refreshResult.status !== 'refreshed') {
    return { response: initialResponse, refreshResult };
  }

  // Deliberately perform exactly one retry. The returned response is never
  // passed back into this helper, so a second 401 cannot trigger recursion.
  const response = await retryOriginalRequest();
  return { response, refreshResult };
}
