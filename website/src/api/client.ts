/**
 * NityaAyu Healthcare Website — Secure API Client
 *
 * Security Rules Enforced:
 * 1. Access tokens are stored ONLY in volatile JavaScript memory (inMemoryAccessToken).
 * 2. Access tokens are NEVER persisted in localStorage, sessionStorage, or IndexedDB.
 * 3. Uses configurable VITE_API_BASE_URL defaulting to relative '/api/v1' (same-origin proxy).
 * 4. Supports same-origin HttpOnly cookie sessions + double-submit X-CSRF-Token header.
 * 5. Notifies AuthContext immediately on HTTP 401 so expired sessions never leave stale UI state.
 */

const RAW_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api/v1';
export const API_BASE_URL = RAW_BASE_URL.endsWith('/')
  ? RAW_BASE_URL.slice(0, -1)
  : RAW_BASE_URL;

export const ADMIN_CONSOLE_URL = import.meta.env.VITE_ADMIN_CONSOLE_URL || '/admin';

let inMemoryAccessToken: string | null = null;
let onUnauthorizedListener: (() => void) | null = null;

export function setInMemoryAccessToken(token: string | null): void {
  inMemoryAccessToken = token;
}

export function getInMemoryAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function clearInMemorySession(): void {
  inMemoryAccessToken = null;
}

export function setOnUnauthorizedListener(listener: (() => void) | null): void {
  onUnauthorizedListener = listener;
}

function readCsrfCookie(): string | null {
  if (typeof document === 'undefined' || !document.cookie) {
    return null;
  }
  const match = document.cookie
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith('nityaayu_csrf='));
  if (!match) {
    return null;
  }
  return decodeURIComponent(match.substring('nityaayu_csrf='.length));
}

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

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (inMemoryAccessToken) {
    headers['Authorization'] = `Bearer ${inMemoryAccessToken}`;
  }

  const csrfToken = readCsrfCookie();
  if (csrfToken && method !== 'GET') {
    headers['X-CSRF-Token'] = csrfToken;
  }

  let response: Response;
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 75000);
  try {
    response = await fetch(url, {
      method,
      headers,
      credentials: 'omit', // Web auth uses the short-lived in-memory Bearer token; do not depend on cross-origin cookies.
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

  let payload: ApiEnvelope<T> | null = null;
  try {
    payload = (await response.json()) as ApiEnvelope<T>;
  } catch {
    payload = null;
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

  return payload.data;
}

export function generateIdempotencyKey(prefix: string): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
  return `${prefix}-${randomPart}`;
}
