const FORBIDDEN_AUDIT_KEYS = new Set([
  'password', 'newpassword', 'currentpassword', 'passwordhash', 'passwordsalt',
  'token', 'accesstoken', 'refreshtoken', 'otp', 'testotp', 'pendingstartotp',
  'pendingendotp', 'startotphash', 'endotphash', 'secret', 'bootstraptoken',
  'accountnumber', 'ifsccode', 'upiid', 'accountdetailsencrypted', 'accountdestination',
  'registrationnumber', 'registrationnumberencrypted', 'clinicaddress',
  'clinicaddressencrypted', 'patientaddress', 'patientaddressencrypted',
  'clinicalnotes', 'clinicalnotesencrypted', 'completionotp',
  'completionotpciphertext', 'completionotphmac', 'collectionotp',
  'collectionotpciphertext', 'collectionotphmac', 'documentnumber',
  'documentnumberencrypted', 'reportsummary', 'reportsummaryencrypted',
  'reportcontent', 'reportcontentencrypted', 'reportbase64',
  'reportpayloadencrypted', 'webhooksignature',
]);

/** Removes forbidden keys recursively from objects and arrays. */
export function sanitizeAuditPayload<T = unknown>(value: T): T | undefined {
  const ancestors = new WeakSet<object>();
  const visit = (current: unknown, depth: number): unknown => {
    if (current === null || typeof current !== 'object') return current;
    if (depth > 32) return undefined;
    if (current instanceof Date) return Number.isNaN(current.getTime()) ? undefined : current.toISOString();
    if (ancestors.has(current)) return undefined;
    ancestors.add(current);
    try {
      if (Array.isArray(current)) return current.map((item) => visit(item, depth + 1));
      const clean: Record<string, unknown> = {};
      for (const [key, nested] of Object.entries(current)) {
        if (FORBIDDEN_AUDIT_KEYS.has(key.toLowerCase())) continue;
        const safeValue = visit(nested, depth + 1);
        if (safeValue !== undefined) clean[key] = safeValue;
      }
      return clean;
    } finally {
      ancestors.delete(current);
    }
  };
  return visit(value, 0) as T | undefined;
}

export function sanitizeAuditDetailsObject(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const sanitized = sanitizeAuditPayload(raw);
  return sanitized && typeof sanitized === 'object' && !Array.isArray(sanitized)
    ? sanitized as Record<string, unknown>
    : null;
}
