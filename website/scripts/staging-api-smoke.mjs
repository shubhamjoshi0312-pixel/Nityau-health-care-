const API_BASE_URL = 'https://nityaayu-backend-staging.onrender.com/api/v1';
const WEBSITE_ORIGIN = 'https://nityaayu-website-staging.onrender.com';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function getReadyResponse() {
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetch(`${API_BASE_URL}/health/ready`, {
        headers: { Origin: WEBSITE_ORIGIN, Accept: 'application/json' },
        signal: AbortSignal.timeout(90_000),
      });
      if (response.ok) return response;
      const body = await response.text();
      lastError = new Error(`Readiness endpoint returned HTTP ${response.status}: ${body.slice(0, 300)}`);
      if (response.status !== 503 && response.status !== 502) throw lastError;
    } catch (error) {
      lastError = error;
    }
    if (attempt < 3) await sleep(5_000);
  }
  throw lastError ?? new Error('Staging API readiness check failed.');
}

const health = await getReadyResponse();
const healthOrigin = health.headers.get('access-control-allow-origin');
if (healthOrigin !== WEBSITE_ORIGIN) {
  throw new Error(`Unexpected CORS origin on health response: ${healthOrigin || '(missing)'}`);
}
const healthBody = await health.json();
if (healthBody?.success !== true || healthBody?.data?.status !== 'ready' || healthBody?.data?.database !== 'connected') {
  throw new Error('Staging API did not report database-ready status.');
}

const preflight = await fetch(`${API_BASE_URL}/health/ready`, {
  method: 'OPTIONS',
  headers: {
    Origin: WEBSITE_ORIGIN,
    'Access-Control-Request-Method': 'POST',
    'Access-Control-Request-Headers': 'content-type,authorization,x-csrf-token',
  },
  signal: AbortSignal.timeout(30_000),
});
if (preflight.status !== 204) {
  throw new Error(`Expected CORS preflight HTTP 204, received ${preflight.status}.`);
}
if (preflight.headers.get('access-control-allow-origin') !== WEBSITE_ORIGIN) {
  throw new Error('Staging API did not allow the exact AYUVDWAR staging website origin.');
}
const allowedHeaders = (preflight.headers.get('access-control-allow-headers') || '').toLowerCase();
if (!allowedHeaders.includes('content-type') || !allowedHeaders.includes('authorization') || !allowedHeaders.includes('x-csrf-token')) {
  throw new Error(`Required browser headers are not allowed by CORS: ${allowedHeaders || '(missing)'}`);
}

const blockedOrigin = await fetch(`${API_BASE_URL}/health/ready`, {
  method: 'OPTIONS',
  headers: {
    Origin: 'https://untrusted-origin.invalid',
    'Access-Control-Request-Method': 'POST',
    'Access-Control-Request-Headers': 'content-type,authorization,x-csrf-token',
  },
  signal: AbortSignal.timeout(30_000),
});
if (blockedOrigin.status !== 403 || blockedOrigin.headers.has('access-control-allow-origin')) {
  throw new Error('Staging API did not reject an untrusted browser origin.');
}

const adminPage = await fetch('https://nityaayu-backend-staging.onrender.com/admin', {
  headers: { Accept: 'text/html' },
  signal: AbortSignal.timeout(30_000),
});
if (!adminPage.ok || !(adminPage.headers.get('content-type') || '').includes('text/html')) {
  throw new Error(`Staging Admin login page did not load as HTML (HTTP ${adminPage.status}).`);
}
const adminHtml = await adminPage.text();
if (!adminHtml.toLowerCase().includes('admin') || !adminHtml.toLowerCase().includes('login')) {
  throw new Error('Staging Admin login page did not contain the expected login interface.');
}

process.stdout.write('PASS: staging API/database readiness, exact website CORS, untrusted-origin rejection, and Admin login page.\\n');
