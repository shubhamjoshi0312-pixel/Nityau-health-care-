export function classifyRefreshResponse(status, payload) {
  if (status === 401) return { status: 'invalid' };
  if (status === 403) return { status: 'rejected' };
  if (status < 200 || status >= 300) return { status: 'transient' };

  if (
    payload &&
    typeof payload === 'object' &&
    payload.success === true &&
    payload.data &&
    typeof payload.data === 'object' &&
    typeof payload.data.accessToken === 'string' &&
    payload.data.accessToken.length > 0
  ) {
    return { status: 'refreshed', accessToken: payload.data.accessToken };
  }

  return { status: 'transient' };
}
