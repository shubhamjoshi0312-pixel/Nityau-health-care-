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
