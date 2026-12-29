import crypto from 'crypto';
import type { Request, Response } from 'express';
import { env, isStagingOrProductionEnv } from '../../config/env.js';

export const NITYAAYU_SESSION_COOKIE = 'nityaayu_session';
export const NITYAAYU_CSRF_COOKIE = 'nityaayu_csrf';
export const CSRF_HEADER_NAME = 'X-CSRF-Token';

const STATE_CHANGING_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

export function parseExpiryToSeconds(expiresIn: string = env.JWT_ACCESS_EXPIRES_IN): number {
  const trimmed = expiresIn.trim();
  const match = /^(\d+)\s*([smhd]?)$/i.exec(trimmed);
  if (!match) return 15 * 60;
  const value = Number(match[1]);
  const unit = (match[2] || 's').toLowerCase();
  if (!Number.isFinite(value) || value <= 0) return 15 * 60;
  switch (unit) {
    case 'm': return value * 60;
    case 'h': return value * 60 * 60;
    case 'd': return value * 24 * 60 * 60;
    default: return value;
  }
}

export function shouldUseSecureCookies(
  req?: Request,
  nodeEnv: string = env.NODE_ENV,
  trustProxyHops: number = env.TRUST_PROXY_HOPS
): boolean {
  if (isStagingOrProductionEnv(nodeEnv)) return true;
  if (!req) return false;
  if (req.secure) return true;
  if (trustProxyHops > 0) {
    const forwardedProto = req.header('x-forwarded-proto');
    if (forwardedProto && forwardedProto.split(',')[0].trim().toLowerCase() === 'https') return true;
  }
  return false;
}

export function generateCsrfToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return result;
  for (const pair of cookieHeader.split(';')) {
    const eqIdx = pair.indexOf('=');
    if (eqIdx <= 0) continue;
    const rawKey = pair.slice(0, eqIdx).trim();
    const rawVal = pair.slice(eqIdx + 1).trim();
    if (!rawKey) continue;
    try { result[rawKey] = decodeURIComponent(rawVal); }
    catch { result[rawKey] = rawVal; }
  }
  return result;
}

export function buildAuthSessionCookies(
  accessToken: string,
  csrfToken: string,
  req?: Request
): [string, string] {
  const maxAge = parseExpiryToSeconds(env.JWT_ACCESS_EXPIRES_IN);
  const secureFlag = shouldUseSecureCookies(req) ? '; Secure' : '';
  const sessionCookie = `${NITYAAYU_SESSION_COOKIE}=${encodeURIComponent(accessToken)}; Path=/api/v1; Max-Age=${maxAge}; HttpOnly; SameSite=Strict${secureFlag}`;
  const csrfCookie = `${NITYAAYU_CSRF_COOKIE}=${encodeURIComponent(csrfToken)}; Path=/; Max-Age=${maxAge}; SameSite=Strict${secureFlag}`;
  return [sessionCookie, csrfCookie];
}

export function buildClearSessionCookies(req?: Request): [string, string] {
  const secureFlag = shouldUseSecureCookies(req) ? '; Secure' : '';
  const epoch = 'Thu, 01 Jan 1970 00:00:00 GMT';
  const clearSession = `${NITYAAYU_SESSION_COOKIE}=; Path=/api/v1; Max-Age=0; Expires=${epoch}; HttpOnly; SameSite=Strict${secureFlag}`;
  const clearCsrf = `${NITYAAYU_CSRF_COOKIE}=; Path=/; Max-Age=0; Expires=${epoch}; SameSite=Strict${secureFlag}`;
  return [clearSession, clearCsrf];
}

export function setAuthSessionCookies(res: Response, accessToken: string, req?: Request): string {
  const csrfToken = generateCsrfToken();
  res.setHeader('Set-Cookie', buildAuthSessionCookies(accessToken, csrfToken, req));
  return csrfToken;
}

export function clearAuthSessionCookies(res: Response, req?: Request): void {
  res.setHeader('Set-Cookie', buildClearSessionCookies(req));
}

export function isStateChangingMethod(method: string): boolean {
  return STATE_CHANGING_METHODS.has(method.toUpperCase());
}

export function verifyCsrfDoubleSubmit(
  csrfCookieValue: string | undefined,
  csrfHeaderValue: string | undefined
): boolean {
  if (!csrfCookieValue || !csrfHeaderValue) return false;
  const cleanCookie = csrfCookieValue.trim();
  const cleanHeader = csrfHeaderValue.trim();
  if (cleanCookie.length < 32 || cleanCookie.length !== cleanHeader.length) return false;
  const hashA = crypto.createHash('sha256').update(cleanCookie, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(cleanHeader, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

/**
 * Cookie-authenticated mutations must originate from an exact configured website origin
 * or the exact origin serving this API. Host-only matching is intentionally avoided:
 * it would accept a different scheme/port on the same hostname.
 */
export function verifySameOriginHeader(
  req: Request,
  trustProxyHops: number = env.TRUST_PROXY_HOPS
): boolean {
  const directHost = req.get('host')?.trim().toLowerCase();
  const forwardedHost = trustProxyHops > 0
    ? req.get('x-forwarded-host')?.split(',')[0]?.trim().toLowerCase()
    : undefined;
  const expectedHost = forwardedHost || directHost;

  const configuredOrigins = env.WEB_APP_ORIGIN
    .split(',')
    .map((item) => {
      try { return new URL(item.trim()).origin; }
      catch { return ''; }
    })
    .filter(Boolean);

  const expectedOrigins = new Set(configuredOrigins);
  if (expectedHost && req.protocol) {
    try { expectedOrigins.add(new URL(`${req.protocol}://${expectedHost}`).origin); }
    catch { /* malformed host/protocol is rejected below */ }
  }

  const originHeader = req.get('origin')?.trim();
  if (originHeader) {
    if (originHeader === 'null') return false;
    try { return expectedOrigins.has(new URL(originHeader).origin); }
    catch { return false; }
  }

  const refererHeader = req.get('referer')?.trim();
  if (refererHeader) {
    try { return expectedOrigins.has(new URL(refererHeader).origin); }
    catch { return false; }
  }

  // Browser cookie mutations should provide Origin or Referer; do not silently accept
  // requests with neither header. Native clients use Bearer authentication instead.
  return false;
}
