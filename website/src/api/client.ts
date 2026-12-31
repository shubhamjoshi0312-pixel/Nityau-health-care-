import { classifyRefreshResponse } from './refresh-result.js';
import { createSingleFlight } from './refresh-single-flight.js';
import { isRefreshExcludedPath, retryOnceAfterRefresh } from './refresh-retry.js';

/**
 * NityaAyu / AYUVDWAR Healthcare Website — Secure API Client
 *
 * Security & Performance Rules Enforced:
 * 1. Access tokens are stored ONLY in volatile JavaScript memory (inMemoryAccessToken).
 * 2. Access tokens and clinical/booking/admin responses are NEVER persisted in localStorage,
 *    sessionStorage, IndexedDB, or shared browser caches.
 * 3. Patient Medical Records, Lab Reports, Bookings, and Admin Data are NEVER stored in any
 *    response cache (strictly bypassed via isSensitiveUncacheablePath).
 * 4. Identical concurrent in-flight GET requests are deduplicated so rapid tab switches or
 *    parallel component mounts share the same active network promise.
 * 5. Non-PHI catalog discovery GET requests (/patient/marketplace/catalog) use a short-lived
 *    (12s) volatile in-memory cache that is immediately wiped on any mutation or session change.
 */

const RAW_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api/v1';
export const API_BASE_URL = RAW_BASE_URL.endsWith('/')
  ? RAW_BASE_URL.slice(0, -1)
  : RAW_BASE_URL;

export const ADMIN_CONSOLE_URL = import.meta.env.VITE_ADMIN_CONSOLE_URL || '/admin';

let inMemoryAccessToken: string | null = null;
let inMemoryCsrfToken: string | null = null;
let csrfBootstrapPromise: Promise<string> | null = null;
let onUnauthorizedListener: (() => void) | null = null;

// In-flight GET request deduplication map (keyed by token fingerprint + URL)
const inFlightGetRequests = new Map<string, Promise<unknown>>();

// Short-lived volatile memory cache ONLY for non-PHI catalog discovery
const NON_PHI_CATALOG_TTL_MS = 12_000;
const volatileCatalogCache = new Map<string, { expiresAt: number; data: unknown }>();

let healthPrewarmTriggered = false;

function isSensitiveUncacheablePath(normalizedPath: string): boolean {
  // Strictly prohibit caching Patient Medical Records, Lab Reports, Bookings, Auth, or Admin data
  if (
    normalizedPath.includes('/medical-records') ||
    normalizedPath.includes('/lab-reports') ||
    normalizedPath.includes('/bookings') ||
    normalizedPath.includes('/admin') ||
    normalizedPath.includes('/auth') ||
    normalizedPath.includes('/privacy') ||
    normalizedPath.includes('/workspace')
  ) {
    return true;
  }
  // Only allow short-lived volatile memory caching on non-PHI service catalog discovery
  return !normalizedPath.startsWith('/patient/marketplace/catalog');
}

export function clearVolatileApiCaches(): void {
  inFlightGetRequests.clear();
  volatileCatalogCache.clear();
}

export function setInMemoryAccessToken(token: string | null): void {
  if (inMemoryAccessToken !== token) {
    clearVolatileApiCaches();
  }
  inMemoryAccessToken = token;
}

export function getInMemoryAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function clearInMemorySession(): void {
  inMemoryAccessToken = null;
  inMemoryCsrfToken = null;
  csrfBootstrapPromise = null;
  clearVolatileApiCaches();
}

export function setOnUnauthorizedListener(listener: (() => void) | null): void {
  onUnauthorizedListener = listener;
}

/**
 * Sends a lightweight background GET /api/v1/health ping once on app load
 * to wake up cold serverless/container instances before the user submits login.
 */
export function prewarmBackendHealth(): void {
  if (healthPrewarmTriggered || typeof fetch === 'undefined') {
    return;
  }
  healthPrewarmTriggered = true;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 15_000);
  void fetch(`${API_BASE_URL}/health`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    credentials: 'omit',
    signal: controller.signal,
  })
    .catch(() => {
      // Ignore background pre-warm errors silently
    })
    .finally(() => {
      window.clearTimeout(timer);
    });
}

type BrowserRefreshResult =
  | { status: 'refreshed'; csrfToken: string }
  | { status: 'invalid' }
  | { status: 'rejected'; error: ApiClientError }
  | { status: 'transient'; error: ApiClientError };

/**
 * Uses only the HttpOnly refresh cookie; no refresh credential is exposed to JavaScript.
 * A definitive 401 means the refresh credential is no longer usable. Network, 5xx,
 * malformed responses, and CSRF/origin rejections must not silently log the user out.
 */
async function getCsrfToken(): Promise<string> {
  if (inMemoryCsrfToken) return inMemoryCsrfToken;
  if (!csrfBootstrapPromise) {
    csrfBootstrapPromise = fetch(`${API_BASE_URL}/auth/csrf`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      credentials: 'include',
      cache: 'no-store',
    }).then(async (response) => {
      if (!response.ok) throw new Error(`CSRF bootstrap failed: HTTP ${response.status}`);
      const payload = await response.json() as ApiEnvelope<{ csrfToken?: string }>;
      const token = payload?.data?.csrfToken;
      if (!payload?.success || typeof token !== 'string' || token.length < 32) {
        throw new Error('CSRF bootstrap response was invalid');
      }
      inMemoryCsrfToken = token;
      return token;
    }).finally(() => { csrfBootstrapPromise = null; });
  }
  return csrfBootstrapPromise;
}

const refreshBrowserAccessToken = createSingleFlight(async (): Promise<BrowserRefreshResult> => {
  let csrfToken: string;
  try {
    csrfToken = await getCsrfToken();
  } catch {
    return {
      status: 'rejected',
      error: new ApiClientError({
        message: 'सुरक्षा सत्यापन उपलब्ध नहीं है। पेज रीफ्रेश करके पुनः प्रयास करें। (Security verification is unavailable. Refresh the page and try again.)',
        statusCode: 403,
        errorCode: 'REFRESH_CSRF_MISSING',
      }),
    };
  }

  try {
    const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'X-CSRF-Token': csrfToken },
      credentials: 'include',
      cache: 'no-store',
    });
    let payload: unknown = null;
    if (response.status >= 200 && response.status < 300) {
      try { payload = await response.json(); } catch { payload = null; }
    }
    const classification = classifyRefreshResponse(response.status, payload);
    if (classification.status === 'invalid') return { status: 'invalid' };
    if (classification.status === 'rejected') {
      return { status: 'rejected', error: new ApiClientError({
        message: 'सुरक्षा सत्यापन असफल हुआ। कृपया पेज रीफ्रेश करके पुनः प्रयास करें। (Refresh was blocked by a security check.)',
        statusCode: 403, errorCode: 'REFRESH_SECURITY_REJECTED',
      }) };
    }
    if (classification.status === 'transient') {
      return { status: 'transient', error: new ApiClientError({
        message: 'सत्र सत्यापित करने वाला सर्वर अभी उपलब्ध नहीं है। आपका सत्र सुरक्षित रखा गया है; कृपया पुनः प्रयास करें।',
        statusCode: response.status >= 500 ? response.status : 502,
        errorCode: `REFRESH_HTTP_${response.status}`,
      }) };
    }
    const rotatedCsrfToken = (classification as { status: 'refreshed'; csrfToken: string }).csrfToken;
    inMemoryCsrfToken = rotatedCsrfToken;
    return { status: 'refreshed', csrfToken: rotatedCsrfToken };
  } catch {
    return { status: 'transient', error: new ApiClientError({
      message: 'इंटरनेट या सर्वर की अस्थायी समस्या के कारण सत्र सत्यापित नहीं हो सका। आपका सत्र सुरक्षित रखा गया है; कृपया पुनः प्रयास करें।',
      statusCode: 0, errorCode: 'REFRESH_NETWORK_ERROR', isNetworkError: true,
    }) };
  }
});

export class ApiClientError extends Error {
  public readonly statusCode: number;
  public readonly errorCode: string;
  public readonly isNetworkError: boolean;
  public readonly details?: unknown;

  constructor(params: {
    message: string;
    statusCode: number;
    errorCode: string;
    isNetworkError?: boolean;
    details?: unknown;
  }) {
    super(params.message);
    this.name = 'ApiClientError';
    this.statusCode = params.statusCode;
    this.errorCode = params.errorCode;
    this.isNetworkError = Boolean(params.isNetworkError);
    this.details = params.details;
  }
}

export interface ApiEnvelope<T> {
  success: boolean;
  data: T;
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
  };
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: unknown;
    query?: Record<string, string | undefined>;
    suppressUnauthorizedHook?: boolean;
  } = {}
): Promise<T> {
  const method = options.method || 'GET';
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;

  // Any state-changing mutation immediately invalidates volatile catalog caches
  if (method !== 'GET') {
    volatileCatalogCache.clear();
  }

  let url = `${API_BASE_URL}${normalizedPath}`;
  if (options.query) {
    const searchParams = new URLSearchParams();
    for (const [key, value] of Object.entries(options.query)) {
      if (value !== undefined && value.trim() !== '') {
        searchParams.set(key, value.trim());
      }
    }
    const qs = searchParams.toString();
    if (qs) {
      url += `?${qs}`;
    }
  }

  const tokenScopeKey = inMemoryAccessToken ? inMemoryAccessToken.slice(-16) : 'anon';
  const dedupeKey = `${tokenScopeKey}:${url}`;
  const canUseCatalogCache = method === 'GET' && !isSensitiveUncacheablePath(normalizedPath);

  if (canUseCatalogCache) {
    const cached = volatileCatalogCache.get(dedupeKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data as T;
    }
  }

  if (method === 'GET') {
    const existingInFlight = inFlightGetRequests.get(dedupeKey);
    if (existingInFlight) {
      return existingInFlight as Promise<T>;
    }
  }

  const executeFetch = async (): Promise<T> => {
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };

    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    if (inMemoryAccessToken) {
      headers['Authorization'] = `Bearer ${inMemoryAccessToken}`;
    }

    const csrfToken = method !== 'GET' && !['/auth/login', '/auth/register'].includes(normalizedPath)
      ? await getCsrfToken()
      : null;
    if (csrfToken) headers['X-CSRF-Token'] = csrfToken;

    let response: Response;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 75000);
    try {
      response = await fetch(url, {
        method,
        headers,
        credentials: 'include', // Required for the separately hosted API's host-only HttpOnly session cookies.
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });
    } catch (error) {
      const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
      const timedOut = error instanceof Error && error.name === 'AbortError';
      throw new ApiClientError({
        message: timedOut
          ? 'बैकएंड सर्वर शुरू होने में अधिक समय ले रहा है। कृपया 1 मिनट बाद पुनः प्रयास करें (The backend is taking too long to wake up. Please retry in a minute).'
          : isOffline
            ? 'इंटरनेट कनेक्शन उपलब्ध नहीं है (You appear to be offline. Please check your internet connection).'
            : 'AYUVDWAR सर्वर से सुरक्षित कनेक्शन नहीं हो सका। कृपया इंटरनेट कनेक्शन जाँचें और थोड़ी देर बाद पुनः प्रयास करें (Unable to connect to the AYUVDWAR server. Check your connection and try again).',
        statusCode: 0,
        errorCode: timedOut ? 'API_TIMEOUT' : isOffline ? 'OFFLINE' : 'BACKEND_UNREACHABLE',
        isNetworkError: true,
      });
    } finally {
      window.clearTimeout(timeoutId);
    }

    const refreshOutcome = await retryOnceAfterRefresh(
      response,
      (candidate) => candidate.status === 401,
      isRefreshExcludedPath(normalizedPath),
      refreshBrowserAccessToken,
      async () => {
        if (inMemoryAccessToken) {
          headers.Authorization = `Bearer ${inMemoryAccessToken}`;
        }
        const retryCsrfToken = inMemoryCsrfToken || csrfToken;
        if (method !== 'GET' && retryCsrfToken) headers['X-CSRF-Token'] = retryCsrfToken;
        const retryController = new AbortController();
        const retryTimer = window.setTimeout(() => retryController.abort(), 75000);
        try {
          return await fetch(url, {
            method,
            headers,
            credentials: 'include',
            body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
            signal: retryController.signal,
          });
        } catch {
          throw new ApiClientError({
            message: 'AYUVDWAR सर्वर से सुरक्षित कनेक्शन नहीं हो सका। कृपया पुनः प्रयास करें।',
            statusCode: 0,
            errorCode: 'BACKEND_UNREACHABLE',
            isNetworkError: true,
          });
        } finally {
          window.clearTimeout(retryTimer);
        }
      }
    );
    response = refreshOutcome.response;

    const refreshResult = refreshOutcome.refreshResult as BrowserRefreshResult | null;
    if (refreshResult?.status === 'transient' || refreshResult?.status === 'rejected') {
      // Preserve the current in-memory session for retryable outages and security
      // rejections. Only a definitive invalid refresh credential may reach 401 logout handling.
      throw refreshResult.error;
    }

    let payload: ApiEnvelope<T> | null = null;
    try {
      payload = (await response.json()) as ApiEnvelope<T>;
    } catch {
      payload = null;
    }

    if (payload?.success && payload.data && typeof payload.data === 'object') {
      const returnedCsrf = (payload.data as { csrfToken?: unknown }).csrfToken;
      if (typeof returnedCsrf === 'string' && returnedCsrf.length >= 32) {
        inMemoryCsrfToken = returnedCsrf;
      }
    }

    if (!response.ok || !payload || payload.success === false) {
      if (response.status === 401) {
        clearInMemorySession();
        if (!options.suppressUnauthorizedHook && onUnauthorizedListener) {
          onUnauthorizedListener();
        }
      }
      const serverMessage =
        payload?.error?.message ||
        (response.status === 401
          ? 'सत्र समाप्त हो गया है या लॉगिन आवश्यक है (Authentication required — please sign in).'
          : response.status === 403
            ? 'इस कार्य के लिए अनुमति या रोगी सहमति आवश्यक है (Permission or patient consent required).'
            : `Request failed with HTTP ${response.status}`);
      throw new ApiClientError({
        message: serverMessage,
        statusCode: response.status,
        errorCode: payload?.error?.code || `HTTP_${response.status}`,
        details: payload?.error?.details,
      });
    }

    if (canUseCatalogCache) {
      volatileCatalogCache.set(dedupeKey, {
        expiresAt: Date.now() + NON_PHI_CATALOG_TTL_MS,
        data: payload.data,
      });
    }

    return payload.data;
  };

  if (method === 'GET') {
    const requestPromise = executeFetch().finally(() => {
      inFlightGetRequests.delete(dedupeKey);
    });
    inFlightGetRequests.set(dedupeKey, requestPromise);
    return requestPromise;
  }

  return executeFetch();
}

export function generateIdempotencyKey(prefix: string): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
  return `${prefix}-${randomPart}`;
}
