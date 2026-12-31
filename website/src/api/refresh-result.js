export function classifyRefreshResponse(status, payload) {
  if (status === 401) return { status: 'invalid' };
  if (status === 403) return { status: 'rejected' };
  if (status < 200 || status >= 300) return { status: 'transient' };

  // Browser refresh is cookie-only: the rotated HttpOnly cookies carry the session.
  // The access token must never be returned in browser JSON.
  if (
    payload &&
    typeof payload === 'object' &&
    payload.success === true &&
    payload.data &&
    typeof payload.data === 'object' &&
    !Object.prototype.hasOwnProperty.call(payload.data, 'accessToken') &&
    !Object.prototype.hasOwnProperty.call(payload.data, 'refreshToken') &&
    payload.data.user &&
    typeof payload.data.user === 'object' &&
    typeof payload.data.csrfToken === 'string' &&
    payload.data.csrfToken.length >= 32
  ) return { status: 'refreshed', csrfToken: payload.data.csrfToken };

  return { status: 'transient' };
}
