import crypto from 'crypto';
import type { Request, Response } from 'express';
import { env, isStagingOrProductionEnv } from '../../config/env.js';

export const NITYAAYU_SESSION_COOKIE = 'nityaayu_session';
export const NITYAAYU_CSRF_COOKIE = 'nityaayu_csrf';
export const NITYAAYU_REFRESH_COOKIE = 'nityaayu_refresh';
export const CSRF_HEADER_NAME = 'X-CSRF-Token';

const STATE_CHANGING_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

/**
 * Parses JWT expiry strings (e.g., "15m", "1h", "900s") into integer seconds for Cookie Max-Age.
 */
export function parseExpiryToSeconds(expiresIn: string = env.JWT_ACCESS_EXPIRES_IN): number {
  const trimmed = expiresIn.trim();
  const match = /^(\d+)\s*([smhd]?)$/i.exec(trimmed);
  if (!match) {
    return 15 * 60;
  }
  const value = Number(match[1]);
  const unit = (match[2] || 's').toLowerCase();
  if (!Number.isFinite(value) || value <= 0) {
    return 15 * 60;
  }
  switch (unit) {
    case 'm':
      return value * 60;
    case 'h':
      return value * 60 * 60;
    case 'd':
      return value * 24 * 60 * 60;
    default:
      return value;
  }
}

/**
 * Determines whether cookies must include the `Secure` attribute.
 * In staging and production environments, `Secure` is ALWAYS enforced and cannot be disabled.
 */
export function shouldUseSecureCookies(
  req?: Request,
  nodeEnv: string = env.NODE_ENV,
  trustProxyHops: number = env.TRUST_PROXY_HOPS
): boolean {
  if (isStagingOrProductionEnv(nodeEnv)) {
    return true;
  }
  if (!req) {
    return false;
  }
  if (req.secure) {
    return true;
  }
  if (trustProxyHops > 0) {
    const forwardedProto = req.header('x-forwarded-proto');
    if (forwardedProto && forwardedProto.split(',')[0].trim().toLowerCase() === 'https') {
      return true;
    }
  }
  return false;
}

/**
 * Generates a cryptographically random 32-byte (64 hex character) CSRF token.
 */
export function generateCsrfToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * Parses a raw `Cookie` HTTP header into a key-value map safely without throwing on malformed input.
 */
export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') {
    return result;
  }
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const eqIdx = pair.indexOf('=');
    if (eqIdx <= 0) {
      continue;
    }
    const rawKey = pair.slice(0, eqIdx).trim();
    const rawVal = pair.slice(eqIdx + 1).trim();
    if (!rawKey) {
      continue;
    }
    try {
      result[rawKey] = decodeURIComponent(rawVal);
    } catch {
      result[rawKey] = rawVal;
    }
  }
  return result;
}

/**
 * Builds Set-Cookie header values for establishing an HttpOnly session cookie and a SameSite=Strict CSRF cookie.
 */
export function buildAuthSessionCookies(
  accessToken: string,
  csrfToken: string,
  req?: Request
): [string, string] {
  const maxAge = parseExpiryToSeconds(env.JWT_ACCESS_EXPIRES_IN);
  const csrfMaxAge = parseExpiryToSeconds(env.JWT_REFRESH_EXPIRES_IN);
  const secureFlag = shouldUseSecureCookies(req) ? '; Secure' : '';

  const sessionCookie = `${NITYAAYU_SESSION_COOKIE}=${encodeURIComponent(
    accessToken
  )}; Path=/api/v1; Max-Age=${maxAge}; HttpOnly; SameSite=Strict${secureFlag}`;

  const csrfCookie = `${NITYAAYU_CSRF_COOKIE}=${encodeURIComponent(
    csrfToken
  )}; Path=/; Max-Age=${csrfMaxAge}; SameSite=Strict${secureFlag}`;

  return [sessionCookie, csrfCookie];
}

/**
 * Builds Set-Cookie header values that immediately expire and clear both session and CSRF cookies.
 */
export function buildClearSessionCookies(req?: Request): [string, string] {
  const secureFlag = shouldUseSecureCookies(req) ? '; Secure' : '';
  const epoch = 'Thu, 01 Jan 1970 00:00:00 GMT';

  const clearSession = `${NITYAAYU_SESSION_COOKIE}=; Path=/api/v1; Max-Age=0; Expires=${epoch}; HttpOnly; SameSite=Strict${secureFlag}`;
  const clearCsrf = `${NITYAAYU_CSRF_COOKIE}=; Path=/; Max-Age=0; Expires=${epoch}; SameSite=Strict${secureFlag}`;

  return [clearSession, clearCsrf];
}

/**
 * Builds a narrowly scoped HttpOnly refresh cookie. It is never exposed to browser JS.
 */
export function buildRefreshSessionCookie(rawToken: string, expiresAt: Date, req?: Request): string {
  const maxAge = Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000));
  const secureFlag = shouldUseSecureCookies(req) ? '; Secure' : '';
  return `${NITYAAYU_REFRESH_COOKIE}=${encodeURIComponent(rawToken)}; Path=/api/v1/auth; Max-Age=${maxAge}; HttpOnly; SameSite=Strict${secureFlag}`;
}

export function buildClearRefreshSessionCookie(req?: Request): string {
  const secureFlag = shouldUseSecureCookies(req) ? '; Secure' : '';
  const epoch = 'Thu, 01 Jan 1970 00:00:00 GMT';
  return `${NITYAAYU_REFRESH_COOKIE}=; Path=/api/v1/auth; Max-Age=0; Expires=${epoch}; HttpOnly; SameSite=Strict${secureFlag}`;
}

export function setRefreshSessionCookie(
  res: Response,
  rawToken: string,
  expiresAt: Date,
  req?: Request
): void {
  const existing = res.getHeader('Set-Cookie');
  const cookies = Array.isArray(existing) ? existing.map(String) : existing ? [String(existing)] : [];
  cookies.push(buildRefreshSessionCookie(rawToken, expiresAt, req));
  res.setHeader('Set-Cookie', cookies);
}

export function clearRefreshSessionCookie(res: Response, req?: Request): void {
  const existing = res.getHeader('Set-Cookie');
  const cookies = Array.isArray(existing) ? existing.map(String) : existing ? [String(existing)] : [];
  cookies.push(buildClearRefreshSessionCookie(req));
  res.setHeader('Set-Cookie', cookies);
}

/**
 * Sets both authentication session and CSRF cookies on the Express response.
 */
/** Sets a readable, host-only CSRF cookie for cross-origin website bootstrap. */
export function setCsrfCookie(res: Response, csrfToken: string, req?: Request): void {
  const maxAge = parseExpiryToSeconds(env.JWT_REFRESH_EXPIRES_IN);
  const secureFlag = shouldUseSecureCookies(req) ? '; Secure' : '';
  res.append('Set-Cookie', `${NITYAAYU_CSRF_COOKIE}=${encodeURIComponent(csrfToken)}; Path=/; Max-Age=${maxAge}; SameSite=Strict${secureFlag}`);
}

export function setAuthSessionCookies(
  res: Response,
  accessToken: string,
  req?: Request
): string {
  const csrfToken = generateCsrfToken();
  const cookies = buildAuthSessionCookies(accessToken, csrfToken, req);
  res.setHeader('Set-Cookie', cookies);
  return csrfToken;
}

/** Clears only the expired access cookie, preserving the CSRF cookie needed by refresh. */
export function clearExpiredAccessSessionCookie(res: Response, req?: Request): void {
  const secureFlag = shouldUseSecureCookies(req) ? '; Secure' : '';
  const epoch = 'Thu, 01 Jan 1970 00:00:00 GMT';
  res.setHeader('Set-Cookie', [
    `${NITYAAYU_SESSION_COOKIE}=; Path=/api/v1; Max-Age=0; Expires=${epoch}; HttpOnly; SameSite=Strict${secureFlag}`,
  ]);
}

/**
 * Clears both authentication session and CSRF cookies on the Express response.
 */
export function clearAuthSessionCookies(res: Response, req?: Request): void {
  const cookies = buildClearSessionCookies(req);
  res.setHeader('Set-Cookie', cookies);
}

/**
 * Returns true if the HTTP method mutates state and therefore requires CSRF + Origin verification
 * when authenticated via cookies.
 */
export function isStateChangingMethod(method: string): boolean {
  return STATE_CHANGING_METHODS.has(method.toUpperCase());
}

/**
 * Verifies in constant time that the X-CSRF-Token header matches the nityaayu_csrf cookie.
 */
export function verifyCsrfDoubleSubmit(
  csrfCookieValue: string | undefined,
  csrfHeaderValue: string | undefined
): boolean {
  if (!csrfCookieValue || !csrfHeaderValue) {
    return false;
  }
  const cleanCookie = csrfCookieValue.trim();
  const cleanHeader = csrfHeaderValue.trim();
  if (cleanCookie.length < 32 || cleanCookie.length !== cleanHeader.length) {
    return false;
  }
  const hashA = crypto.createHash('sha256').update(cleanCookie, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(cleanHeader, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

/**
 * Validates browser Origin/Referer against the request Host or the explicitly configured
 * WEB_APP_ORIGIN allowlist. Never trust the raw X-Forwarded-Host header here: it can be
 * supplied by a direct client unless every proxy in front is proven to overwrite it.
 */
export function verifySameOriginHeader(req: Request): boolean {
  const expectedOrigins = new Set<string>();
  for (const value of env.WEB_APP_ORIGIN.split(',').map((item) => item.trim()).filter(Boolean)) {
    try { const parsed = new URL(value); if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && parsed.origin === value) expectedOrigins.add(parsed.origin); } catch { /* fail closed */ }
  }
  try { const direct = new URL(`${req.protocol}://${req.get('host')}`); if (direct.protocol === 'https:' || direct.protocol === 'http:') expectedOrigins.add(direct.origin); } catch { /* fail closed */ }
  const origin = req.get('origin')?.trim();
  if (origin) { if (origin === 'null') return false; try { const parsed = new URL(origin); return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && parsed.origin === origin && expectedOrigins.has(parsed.origin); } catch { return false; } }
  const referer = req.get('referer')?.trim();
  if (referer) { try { const parsed = new URL(referer); return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && expectedOrigins.has(parsed.origin); } catch { return false; } }
  return false;
}
