import crypto from 'node:crypto';
import { AuditAction, StorageConnectionStatus } from '@prisma/client';
import { AppError as BaseAppError } from '../../common/errors/app-error.js';
import { type ErrorCode, ErrorCodes } from '../../common/errors/error-codes.js';

class AppError extends BaseAppError {
  constructor(code: ErrorCode, message: string, statusCode = 500, details?: unknown) {
    super(message, statusCode, code, details);
  }
}
import { auditService } from '../../common/services/audit.service.js';
import { env, isStagingOrProductionEnv } from '../../config/env.js';
import { prisma } from '../../database/prisma.js';
import type {
  DownloadPrivateDocumentResult,
  IPrivateMedicalStorageProvider,
  StorageProviderStatusSummary,
  UploadPrivateDocumentInput,
  UploadPrivateDocumentResult,
} from './storage-provider.interface.js';

export const GOOGLE_DRIVE_LEAST_PRIVILEGE_SCOPE =
  'https://www.googleapis.com/auth/drive.file';
export const GOOGLE_DRIVE_ROOT_FOLDER_NAME = 'AYUVDWAR Medical Reports';
export const GOOGLE_DRIVE_PARTNER_CREDENTIALS_ROOT_FOLDER_NAME = 'AYUVDWAR Partner Credentials';
const PRIMARY_CONFIG_KEY = 'PRIMARY_GOOGLE_DRIVE';
const GOOGLE_OAUTH_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_OAUTH_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const GOOGLE_OAUTH_REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke';
const GOOGLE_DRIVE_FILES_ENDPOINT = 'https://www.googleapis.com/drive/v3/files';
const GOOGLE_DRIVE_UPLOAD_ENDPOINT =
  'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,parents';
const GOOGLE_DRIVE_ABOUT_ENDPOINT =
  'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName)';

const OAUTH_STATE_TTL_MS = 15 * 60 * 1000;

export interface GoogleHttpResponse {
  status: number;
  headers?: Record<string, string>;
  json?: () => Promise<any>;
  arrayBuffer?: () => Promise<ArrayBuffer>;
  text?: () => Promise<string>;
}
export const GoogleHttpResponse = {};

export type GoogleHttpTransport = (
  url: string,
  init: {
    method: string;
    headers?: Record<string, string>;
    body?: string | Buffer;
  }
) => Promise<GoogleHttpResponse>;

function resolveTokenEncryptionKeyBuffer(): Buffer {
  const configured = env.GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY;
  if (!configured) {
    if (isStagingOrProductionEnv(env.NODE_ENV)) {
      throw new AppError(
        ErrorCodes.SERVICE_UNAVAILABLE,
        'Google Drive token encryption key (GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY) is not configured on the server.',
        503
      );
    }
    // Deterministic test/dev fallback key only outside staging/production
    return crypto
      .createHash('sha256')
      .update(`nityaayu-dev-gdrive-key:${env.JWT_ACCESS_SECRET}`)
      .digest();
  }

  if (/^[0-9a-fA-F]{64}$/.test(configured)) {
    return Buffer.from(configured, 'hex');
  }

  if (Buffer.byteLength(configured, 'utf8') < 32) {
    throw new AppError(
      ErrorCodes.SERVICE_UNAVAILABLE,
      'GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY must be at least 32 bytes (or 64 hex characters).',
      503
    );
  }

  return crypto.createHash('sha256').update(configured, 'utf8').digest();
}

export function encryptOAuthTokenAtRest(plainToken: string): string {
  const key = resolveTokenEncryptionKeyBuffer();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plainToken, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptOAuthTokenAtRest(cipherPayload: string): string {
  const parts = cipherPayload.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Malformed encrypted OAuth token payload.');
  }
  const [, ivHex, tagHex, dataHex] = parts;
  const key = resolveTokenEncryptionKeyBuffer();
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(tagHex, 'hex');
  const encrypted = Buffer.from(dataHex, 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([
    decipher.update(encrypted),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}


/** Purpose-separated encryption for partner Drive object references. */
function resolvePartnerStorageObjectKeyEncryptionKey(): Buffer {
  return crypto.createHmac('sha256', resolveTokenEncryptionKeyBuffer())
    .update('ayuvdwar:partner-credential-storage-object-key:v1', 'utf8')
    .digest();
}

export function encryptPartnerStorageObjectKeyAtRest(plainObjectId: string): string {
  if (!plainObjectId || plainObjectId.length > 1024) {
    throw new Error('Invalid partner storage object reference.');
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', resolvePartnerStorageObjectKeyEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plainObjectId, 'utf8'), cipher.final()]);
  return `pck1:${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptPartnerStorageObjectKeyAtRest(payload: string): string {
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== 'pck1' ||
      !/^[0-9a-f]{24}$/i.test(parts[1]) ||
      !/^[0-9a-f]{32}$/i.test(parts[2]) ||
      !/^(?:[0-9a-f]{2})+$/i.test(parts[3])) {
    throw new Error('Malformed encrypted partner storage reference.');
  }
  const [, ivHex, tagHex, dataHex] = parts;
  const decipher = crypto.createDecipheriv('aes-256-gcm', resolvePartnerStorageObjectKeyEncryptionKey(), Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]).toString('utf8');
}

function sanitizeGoogleErrorMessage(rawMessage: unknown): string {
  const text = typeof rawMessage === 'string' ? rawMessage : 'Google Drive storage error';
  // Redact any accidental bearer or token strings
  return text
    .replace(/ya29\.[A-Za-z0-9\-_]+/g, '[REDACTED_TOKEN]')
    .replace(/1\/\/[A-Za-z0-9\-_]+/g, '[REDACTED_REFRESH_TOKEN]')
    .slice(0, 240);
}

const defaultFetchTransport: GoogleHttpTransport = async (url, init) => {
  const res = await fetch(url, {
    method: init.method,
    headers: init.headers,
    body: init.body ? (init.body as any) : undefined,
  });
  const headersObj: Record<string, string> = {};
  res.headers.forEach((value, key) => {
    headersObj[key.toLowerCase()] = value;
  });
  return {
    status: res.status,
    headers: headersObj,
    json: () => res.json(),
    arrayBuffer: () => res.arrayBuffer(),
    text: () => res.text(),
  };
};

export class GoogleDrivePrivateStorageProvider
  implements IPrivateMedicalStorageProvider
{
  readonly providerType = 'GOOGLE_DRIVE' as const;
  private httpTransport: GoogleHttpTransport = defaultFetchTransport;
  private ownerFolderCache = new Map<string, string>();

  setCustomHttpTransportForTesting(transport: GoogleHttpTransport | null): void {
    this.httpTransport = transport ?? defaultFetchTransport;
    this.ownerFolderCache.clear();
  }

  private isOAuthEnvConfigured(): boolean {
    return Boolean(
      env.GOOGLE_DRIVE_CLIENT_ID &&
        env.GOOGLE_DRIVE_CLIENT_SECRET &&
        env.GOOGLE_DRIVE_REDIRECT_URI
    );
  }

  private hasEncryptionKeyConfigured(): boolean {
    if (!isStagingOrProductionEnv(env.NODE_ENV)) {
      // Development and test use a derived fallback key; staging/production require an explicit key.
      return true;
    }
    const key = env.GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY;
    return (
      /^[0-9a-fA-F]{64}$/.test(key) || Buffer.byteLength(key, 'utf8') >= 32
    );
  }

  private async getOrInitPartnerCredentialRootRow(): Promise<Record<string, any>> {
    const configKey = 'PARTNER_CREDENTIALS_GOOGLE_DRIVE';
    const existing = await prisma.googleDriveStorageConfig.findUnique({ where: { configKey } });
    if (existing) return existing;
    return prisma.googleDriveStorageConfig.create({
      data: {
        configKey,
        status: StorageConnectionStatus.DISCONNECTED,
        rootFolderName: GOOGLE_DRIVE_PARTNER_CREDENTIALS_ROOT_FOLDER_NAME,
        uploadFailureCount: 0,
      },
    });
  }

  private async getOrInitConfigRow(): Promise<Record<string, any>> {
    const existing = await prisma.googleDriveStorageConfig.findUnique({
      where: { configKey: PRIMARY_CONFIG_KEY },
    });
    if (existing) {
      return existing;
    }
    return prisma.googleDriveStorageConfig.create({
      data: {
        configKey: PRIMARY_CONFIG_KEY,
        status: StorageConnectionStatus.DISCONNECTED,
        rootFolderName: GOOGLE_DRIVE_ROOT_FOLDER_NAME,
        uploadFailureCount: 0,
      },
    });
  }

  private formatStatusSummary(row: Record<string, any>): StorageProviderStatusSummary {
    const isConfiguredInEnv = this.isOAuthEnvConfigured();
    const hasEncryptionKey = this.hasEncryptionKeyConfigured();
    const isConnected =
      row.status === StorageConnectionStatus.CONNECTED &&
      Boolean(row.encryptedRefreshToken);

    return {
      provider: 'GOOGLE_DRIVE',
      status: (row.status as StorageProviderStatusSummary['status']) || 'DISCONNECTED',
      isConfiguredInEnv,
      hasEncryptionKeyConfigured: hasEncryptionKey,
      isReadyForUploads: isConfiguredInEnv && hasEncryptionKey && isConnected,
      scope: GOOGLE_DRIVE_LEAST_PRIVILEGE_SCOPE,
      rootFolderName: row.rootFolderName || GOOGLE_DRIVE_ROOT_FOLDER_NAME,
      rootFolderId: row.rootFolderId ?? null,
      connectedAccountEmail: row.connectedAccountEmail ?? null,
      connectedByAdminUserId: row.connectedByAdminUserId ?? null,
      connectedAt:
        row.connectedAt instanceof Date
          ? row.connectedAt.toISOString()
          : row.connectedAt ?? null,
      revokedByAdminUserId: row.revokedByAdminUserId ?? null,
      revokedAt:
        row.revokedAt instanceof Date
          ? row.revokedAt.toISOString()
          : row.revokedAt ?? null,
      uploadFailureCount: Number(row.uploadFailureCount ?? 0),
      lastErrorCode: row.lastErrorCode ?? null,
      lastErrorMessage: row.lastErrorMessage ?? null,
      lastErrorAt:
        row.lastErrorAt instanceof Date
          ? row.lastErrorAt.toISOString()
          : row.lastErrorAt ?? null,
      redirectUriConfigured: env.GOOGLE_DRIVE_REDIRECT_URI || null,
    };
  }

  async getConnectionStatus(): Promise<StorageProviderStatusSummary> {
    const row = await this.getOrInitConfigRow();
    return this.formatStatusSummary(row);
  }

  async createSignedState(adminUserId: string): Promise<string> {
    const nonce = crypto.randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + OAUTH_STATE_TTL_MS);
    const nonceHash = crypto.createHash('sha256').update(nonce).digest('hex');

    // Keep only short-lived state records; the raw nonce is never persisted.
    await prisma.googleDriveOAuthStateNonce.deleteMany({
      where: { expiresAt: { lte: new Date() } },
    });
    await prisma.googleDriveOAuthStateNonce.create({
      data: { nonceHash, adminUserId, expiresAt },
    });

    const payload = JSON.stringify({
      adminUserId,
      nonce,
      exp: expiresAt.getTime(),
    });
    const payloadB64 = Buffer.from(payload, 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', resolveTokenEncryptionKeyBuffer())
      .update(payloadB64)
      .digest('base64url');
    return `${payloadB64}.${sig}`;
  }

  async verifySignedState(stateToken: string): Promise<{ adminUserId: string }> {
    const parts = stateToken.split('.');
    if (parts.length !== 2) {
      throw new AppError(
        ErrorCodes.VALIDATION_ERROR,
        'Invalid or tampered Google OAuth state parameter.',
        422
      );
    }
    const [payloadB64, providedSig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', resolveTokenEncryptionKeyBuffer())
      .update(payloadB64)
      .digest('base64url');

    const a = Buffer.from(providedSig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      throw new AppError(
        ErrorCodes.VALIDATION_ERROR,
        'Invalid Google OAuth state signature.',
        422
      );
    }

    let parsed: { adminUserId?: string; nonce?: string; exp?: number };
    try {
      parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    } catch {
      throw new AppError(
        ErrorCodes.VALIDATION_ERROR,
        'Malformed Google OAuth state payload.',
        422
      );
    }

    const now = new Date();
    if (
      !parsed.adminUserId ||
      typeof parsed.nonce !== 'string' ||
      parsed.nonce.length < 32 ||
      typeof parsed.exp !== 'number' ||
      !Number.isFinite(parsed.exp) ||
      parsed.exp <= now.getTime()
    ) {
      throw new AppError(
        ErrorCodes.VALIDATION_ERROR,
        'Google OAuth authorization session has expired. Please initiate connection again.',
        422
      );
    }

    // Atomic delete is a one-time consume: only one concurrent callback can win.
    const nonceHash = crypto.createHash('sha256').update(parsed.nonce).digest('hex');
    const consumed = await prisma.googleDriveOAuthStateNonce.deleteMany({
      where: {
        nonceHash,
        adminUserId: parsed.adminUserId,
        expiresAt: { gt: now },
      },
    });
    if (consumed.count !== 1) {
      throw new AppError(
        ErrorCodes.VALIDATION_ERROR,
        'Google OAuth state is invalid, expired, or has already been used. Please reconnect.',
        422
      );
    }

    return { adminUserId: parsed.adminUserId };
  }

  async createAuthorizationUrl(adminUserId: string): Promise<{
    authorizationUrl: string;
    state: string;
    redirectUri: string;
    scope: string;
  }> {
    if (!this.isOAuthEnvConfigured()) {
      throw new AppError(
        ErrorCodes.SERVICE_UNAVAILABLE,
        'Google Drive OAuth credentials (GOOGLE_DRIVE_CLIENT_ID, GOOGLE_DRIVE_CLIENT_SECRET, GOOGLE_DRIVE_REDIRECT_URI) are not configured on the backend.',
        503
      );
    }

    const state = await this.createSignedState(adminUserId);
    const url = new URL(GOOGLE_OAUTH_AUTH_ENDPOINT);
    url.searchParams.set('client_id', env.GOOGLE_DRIVE_CLIENT_ID);
    url.searchParams.set('redirect_uri', env.GOOGLE_DRIVE_REDIRECT_URI);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', GOOGLE_DRIVE_LEAST_PRIVILEGE_SCOPE);
    url.searchParams.set('access_type', 'offline');
    url.searchParams.set('prompt', 'consent');
    url.searchParams.set('include_granted_scopes', 'true');
    url.searchParams.set('state', state);

    return {
      authorizationUrl: url.toString(),
      state,
      redirectUri: env.GOOGLE_DRIVE_REDIRECT_URI,
      scope: GOOGLE_DRIVE_LEAST_PRIVILEGE_SCOPE,
    };
  }

  async handleOAuthCallback(input: {
    code: string;
    state: string;
    adminUserId?: string;
  }): Promise<StorageProviderStatusSummary> {
    if (!this.isOAuthEnvConfigured()) {
      throw new AppError(
        ErrorCodes.SERVICE_UNAVAILABLE,
        'Google Drive OAuth credentials are not configured on the server.',
        503
      );
    }

    const verifiedState = await this.verifySignedState(input.state);
    if (input.adminUserId && input.adminUserId !== verifiedState.adminUserId) {
      throw new AppError(
        ErrorCodes.INSUFFICIENT_PERMISSIONS,
        'OAuth state admin identity mismatch.',
        403
      );
    }

    const actingAdminId = input.adminUserId || verifiedState.adminUserId;
    const activeAdmin = await prisma.user.findUnique({
      where: { id: actingAdminId },
    });
    if (!activeAdmin || !activeAdmin.isActive || activeAdmin.role !== 'SUPER_ADMIN') {
      throw new AppError(
        ErrorCodes.INSUFFICIENT_PERMISSIONS,
        'The administrator who started Google Drive authorization is no longer an active Super Admin.',
        403
      );
    }

    const row = await this.getOrInitConfigRow();

    const bodyParams = new URLSearchParams({
      code: input.code,
      client_id: env.GOOGLE_DRIVE_CLIENT_ID,
      client_secret: env.GOOGLE_DRIVE_CLIENT_SECRET,
      redirect_uri: env.GOOGLE_DRIVE_REDIRECT_URI,
      grant_type: 'authorization_code',
    });

    const tokenRes = await this.httpTransport(GOOGLE_OAUTH_TOKEN_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: bodyParams.toString(),
    });

    const tokenJson = tokenRes.json ? await tokenRes.json() : {};
    if (tokenRes.status < 200 || tokenRes.status >= 300 || !tokenJson.access_token) {
      const safeErr = sanitizeGoogleErrorMessage(
        tokenJson.error_description || tokenJson.error || `HTTP ${tokenRes.status}`
      );
      await this.recordStorageError(
        row.id,
        'OAUTH_TOKEN_EXCHANGE_FAILED',
        `Google OAuth token exchange failed: ${safeErr}`,
        actingAdminId
      );
      throw new AppError(
        ErrorCodes.BAD_REQUEST,
        `Google OAuth token exchange failed: ${safeErr}`,
        400
      );
    }

    const accessToken = String(tokenJson.access_token);
    const refreshToken = tokenJson.refresh_token
      ? String(tokenJson.refresh_token)
      : row.encryptedRefreshToken
        ? decryptOAuthTokenAtRest(row.encryptedRefreshToken)
        : null;

    if (!refreshToken) {
      await this.recordStorageError(
        row.id,
        'MISSING_REFRESH_TOKEN',
        'Google OAuth response did not include an offline refresh_token. Please reconnect with prompt=consent.',
        actingAdminId
      );
      throw new AppError(
        ErrorCodes.BAD_REQUEST,
        'Google OAuth did not return an offline refresh token. Please reconnect and approve offline access.',
        400
      );
    }

    const expiresInSec = Number(tokenJson.expires_in || 3600);
    const accessTokenExpiresAt = new Date(Date.now() + Math.max(expiresInSec - 60, 60) * 1000);

    // Fetch connected Google account email (optional best-effort via Drive about endpoint)
    let connectedEmail: string | null = null;
    try {
      const aboutRes = await this.httpTransport(GOOGLE_DRIVE_ABOUT_ENDPOINT, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/json',
        },
      });
      if (aboutRes.status >= 200 && aboutRes.status < 300 && aboutRes.json) {
        const aboutData = await aboutRes.json();
        connectedEmail = aboutData?.user?.emailAddress ?? null;
      }
    } catch {
      // Do not fail OAuth handshake if about lookup is skipped
    }

    // Ensure private root folder "AYUVDWAR Medical Reports" exists
    const rootFolderId = await this.ensureRootFolderWithToken(accessToken, row.rootFolderId);

    const updated = await prisma.googleDriveStorageConfig.update({
      where: { id: row.id },
      data: {
        status: StorageConnectionStatus.CONNECTED,
        encryptedRefreshToken: encryptOAuthTokenAtRest(refreshToken),
        encryptedAccessToken: encryptOAuthTokenAtRest(accessToken),
        accessTokenExpiresAt,
        rootFolderId,
        rootFolderName: GOOGLE_DRIVE_ROOT_FOLDER_NAME,
        connectedAccountEmail: connectedEmail,
        connectedByAdminUserId: actingAdminId,
        connectedAt: new Date(),
        revokedByAdminUserId: null,
        revokedAt: null,
        lastErrorCode: null,
        lastErrorMessage: null,
        lastErrorAt: null,
      },
    });

    this.ownerFolderCache.clear();

    await auditService.record({
      actorId: actingAdminId,
      action: AuditAction.STORAGE_INTEGRATION_CONNECTED,
      resourceType: 'GoogleDriveStorageConfig',
      resourceId: updated.id,
      details: {
        provider: 'GOOGLE_DRIVE',
        rootFolderId,
        rootFolderName: GOOGLE_DRIVE_ROOT_FOLDER_NAME,
        scope: GOOGLE_DRIVE_LEAST_PRIVILEGE_SCOPE,
      },
    });

    return this.formatStatusSummary(updated);
  }

  async revokeIntegration(input: {
    adminUserId: string;
    reason: string;
  }): Promise<StorageProviderStatusSummary> {
    const row = await this.getOrInitConfigRow();

    if (row.encryptedRefreshToken) {
      try {
        const refreshToken = decryptOAuthTokenAtRest(row.encryptedRefreshToken);
        await this.httpTransport(
          `${GOOGLE_OAUTH_REVOKE_ENDPOINT}?token=${encodeURIComponent(refreshToken)}`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded',
            },
          }
        );
      } catch {
        // Proceed with local credential wiping even if remote revocation endpoint is unreachable
      }
    }

    this.ownerFolderCache.clear();

    const updated = await prisma.googleDriveStorageConfig.update({
      where: { id: row.id },
      data: {
        status: StorageConnectionStatus.REVOKED,
        encryptedRefreshToken: null,
        encryptedAccessToken: null,
        accessTokenExpiresAt: null,
        revokedByAdminUserId: input.adminUserId,
        revokedAt: new Date(),
        lastErrorCode: 'CREDENTIALS_REVOKED_BY_ADMIN',
        lastErrorMessage: `Revoked by Super Admin: ${input.reason.slice(0, 160)}`,
        lastErrorAt: new Date(),
      },
    });

    await auditService.record({
      actorId: input.adminUserId,
      action: AuditAction.STORAGE_INTEGRATION_REVOKED,
      resourceType: 'GoogleDriveStorageConfig',
      resourceId: updated.id,
      details: {
        reason: input.reason,
      },
    });

    return this.formatStatusSummary(updated);
  }

  private async recordStorageError(
    configId: string,
    errorCode: string,
    errorMessage: string,
    actorId: string = 'SYSTEM'
  ): Promise<void> {
    const safeMsg = sanitizeGoogleErrorMessage(errorMessage);
    await prisma.googleDriveStorageConfig.update({
      where: { id: configId },
      data: {
        status: StorageConnectionStatus.ERROR,
        uploadFailureCount: { increment: 1 },
        lastErrorCode: errorCode,
        lastErrorMessage: safeMsg,
        lastErrorAt: new Date(),
      },
    });
    await auditService.record({
      actorId,
      action: AuditAction.STORAGE_INTEGRATION_ERROR,
      resourceType: 'GoogleDriveStorageConfig',
      resourceId: configId,
      details: {
        errorCode,
        message: safeMsg,
      },
    });
  }

  private async getValidAccessToken(): Promise<{
    accessToken: string;
    configRow: Record<string, any>;
  }> {
    const row = await this.getOrInitConfigRow();
    const now = Date.now();
    const expiresAtMs =
      row.accessTokenExpiresAt instanceof Date
        ? row.accessTokenExpiresAt.getTime()
        : row.accessTokenExpiresAt
          ? new Date(row.accessTokenExpiresAt).getTime()
          : 0;

    if (!this.isOAuthEnvConfigured() && !(row.status === StorageConnectionStatus.CONNECTED && row.encryptedAccessToken && expiresAtMs > now + 30_000)) {
      throw new AppError(
        ErrorCodes.SERVICE_UNAVAILABLE,
        'Private medical storage (Google Drive OAuth) is not configured on this server. Uploads and downloads are unavailable until a Super Admin connects Google Drive.',
        503
      );
    }

    if (
      row.status !== StorageConnectionStatus.CONNECTED ||
      (!row.encryptedRefreshToken && !row.encryptedAccessToken)
    ) {
      throw new AppError(
        ErrorCodes.SERVICE_UNAVAILABLE,
        `Private medical storage is currently ${row.status || 'DISCONNECTED'}. A Super Admin must connect or reconnect Google Drive before medical files can be stored or retrieved.`,
        503
      );
    }

    if (row.encryptedAccessToken && expiresAtMs > now + 30_000) {
      return {
        accessToken: decryptOAuthTokenAtRest(row.encryptedAccessToken),
        configRow: row,
      };
    }

    // Refresh the access token using the AES-256-GCM encrypted refresh token
    const refreshToken = decryptOAuthTokenAtRest(row.encryptedRefreshToken);
    const params = new URLSearchParams({
      client_id: env.GOOGLE_DRIVE_CLIENT_ID,
      client_secret: env.GOOGLE_DRIVE_CLIENT_SECRET,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    });

    const tokenRes = await this.httpTransport(GOOGLE_OAUTH_TOKEN_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: params.toString(),
    });

    const tokenJson = tokenRes.json ? await tokenRes.json() : {};
    if (tokenRes.status < 200 || tokenRes.status >= 300 || !tokenJson.access_token) {
      const safeErr = sanitizeGoogleErrorMessage(
        tokenJson.error_description || tokenJson.error || `HTTP ${tokenRes.status}`
      );
      await this.recordStorageError(
        row.id,
        'TOKEN_REFRESH_FAILED',
        `Google Drive OAuth token refresh failed: ${safeErr}`
      );
      throw new AppError(
        ErrorCodes.SERVICE_UNAVAILABLE,
        'Private medical storage authentication expired or failed to refresh. Please ask a Super Admin to check Google Drive integration status.',
        503
      );
    }

    const newAccessToken = String(tokenJson.access_token);
    const expiresInSec = Number(tokenJson.expires_in || 3600);
    const newExpiresAt = new Date(Date.now() + Math.max(expiresInSec - 60, 60) * 1000);

    const updated = await prisma.googleDriveStorageConfig.update({
      where: { id: row.id },
      data: {
        encryptedAccessToken: encryptOAuthTokenAtRest(newAccessToken),
        accessTokenExpiresAt: newExpiresAt,
      },
    });

    return {
      accessToken: newAccessToken,
      configRow: updated,
    };
  }

  private async ensureRootFolderWithToken(
    accessToken: string,
    existingRootFolderId?: string | null,
    rootFolderName: string = GOOGLE_DRIVE_ROOT_FOLDER_NAME
  ): Promise<string> {
    if (existingRootFolderId) {
      const checkRes = await this.httpTransport(
        `${GOOGLE_DRIVE_FILES_ENDPOINT}/${encodeURIComponent(existingRootFolderId)}?fields=id,name,trashed`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: 'application/json',
          },
        }
      );
      if (checkRes.status >= 200 && checkRes.status < 300 && checkRes.json) {
        const folderMeta = await checkRes.json();
        if (folderMeta?.id && folderMeta.name === rootFolderName && !folderMeta.trashed) {
          return String(folderMeta.id);
        }
      }
    }

    const query = `mimeType='application/vnd.google-apps.folder' and name='${rootFolderName}' and trashed=false`;
    const searchUrl = `${GOOGLE_DRIVE_FILES_ENDPOINT}?q=${encodeURIComponent(query)}&fields=files(id,name)&spaces=drive`;
    const searchRes = await this.httpTransport(searchUrl, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
    });

    if (searchRes.status >= 200 && searchRes.status < 300 && searchRes.json) {
      const searchJson = await searchRes.json();
      if (Array.isArray(searchJson?.files) && searchJson.files.length > 0) {
        return String(searchJson.files[0].id);
      }
    }

    const createRes = await this.httpTransport(
      `${GOOGLE_DRIVE_FILES_ENDPOINT}?fields=id,name`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          name: rootFolderName,
          mimeType: 'application/vnd.google-apps.folder',
          description:
            rootFolderName === GOOGLE_DRIVE_PARTNER_CREDENTIALS_ROOT_FOLDER_NAME
              ? 'AYUVDWAR private partner credential evidence vault (no public links)'
              : 'AYUVDWAR private clinical medical records vault (no public links)',
        }),
      }
    );

    const createJson = createRes.json ? await createRes.json() : {};
    if (createRes.status < 200 || createRes.status >= 300 || !createJson?.id) {
      throw new AppError(
        ErrorCodes.SERVICE_UNAVAILABLE,
        'Failed to initialize the requested private AYUVDWAR Drive vault.',
        503
      );
    }

    return String(createJson.id);
  }

  /**
   * Resolves or creates a private owner-scoped folder using an opaque ID and
   * explicit namespace prefix (patient_ or partner_); never a name or mobile.
   */
  private async ensureOpaqueOwnerFolder(
    accessToken: string,
    rootFolderId: string,
    opaquePatientUuid: string,
    folderPrefix = 'patient'
  ): Promise<string> {
    const safeOpaqueId = opaquePatientUuid.replace(/[^a-zA-Z0-9_-]/g, '');
    const folderName = `${folderPrefix}_${safeOpaqueId}`;

    const cacheKey = `${rootFolderId}:${folderName}`;
    const cached = this.ownerFolderCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const query = `mimeType='application/vnd.google-apps.folder' and name='${folderName}' and '${rootFolderId}' in parents and trashed=false`;
    const searchUrl = `${GOOGLE_DRIVE_FILES_ENDPOINT}?q=${encodeURIComponent(query)}&fields=files(id,name)&spaces=drive`;
    const searchRes = await this.httpTransport(searchUrl, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
    });

    if (searchRes.status >= 200 && searchRes.status < 300 && searchRes.json) {
      const searchJson = await searchRes.json();
      if (Array.isArray(searchJson?.files) && searchJson.files.length > 0) {
        const foundId = String(searchJson.files[0].id);
        this.ownerFolderCache.set(cacheKey, foundId);
        return foundId;
      }
    }

    const createRes = await this.httpTransport(
      `${GOOGLE_DRIVE_FILES_ENDPOINT}?fields=id,name`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          name: folderName,
          mimeType: 'application/vnd.google-apps.folder',
          parents: [rootFolderId],
        }),
      }
    );

    const createJson = createRes.json ? await createRes.json() : {};
    if (createRes.status < 200 || createRes.status >= 300 || !createJson?.id) {
      throw new AppError(
        ErrorCodes.SERVICE_UNAVAILABLE,
        'Failed to provision private patient storage folder in Google Drive.',
        503
      );
    }

    const createdId = String(createJson.id);
    this.ownerFolderCache.set(cacheKey, createdId);
    return createdId;
  }

  async uploadPatientDocument(
    input: UploadPrivateDocumentInput
  ): Promise<UploadPrivateDocumentResult> {
    const { accessToken, configRow } = await this.getValidAccessToken();

    try {
      const rootFolderId = await this.ensureRootFolderWithToken(
        accessToken,
        configRow.rootFolderId
      );
      if (rootFolderId !== configRow.rootFolderId) {
        await prisma.googleDriveStorageConfig.update({
          where: { id: configRow.id },
          data: { rootFolderId },
        });
      }

      const patientFolderId = await this.ensureOpaqueOwnerFolder(
        accessToken,
        rootFolderId,
        input.opaquePatientUuid
      );

      const boundary = `nityaayu_gdrive_boundary_${crypto.randomBytes(12).toString('hex')}`;
      const metadataPart = JSON.stringify({
        name: `${input.documentId}_${input.safeFileName}`,
        parents: [patientFolderId],
        mimeType: input.mimeType,
        appProperties: {
          nityaayuDocumentId: input.documentId,
          opaquePatientId: input.opaquePatientUuid,
          checksumSha256: input.checksumSha256,
        },
      });

      const preamble = Buffer.from(
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadataPart}\r\n--${boundary}\r\nContent-Type: ${input.mimeType}\r\n\r\n`,
        'utf8'
      );
      const epilogue = Buffer.from(`\r\n--${boundary}--`, 'utf8');
      const multipartBody = Buffer.concat([
        preamble,
        input.fileBuffer,
        epilogue,
      ]);

      const uploadRes = await this.httpTransport(GOOGLE_DRIVE_UPLOAD_ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
          'Content-Length': String(multipartBody.byteLength),
          Accept: 'application/json',
        },
        body: multipartBody,
      });

      const uploadJson = uploadRes.json ? await uploadRes.json() : {};
      if (uploadRes.status < 200 || uploadRes.status >= 300 || !uploadJson?.id) {
        const safeErr = sanitizeGoogleErrorMessage(
          uploadJson?.error?.message || `HTTP ${uploadRes.status}`
        );
        await this.recordStorageError(
          configRow.id,
          'DRIVE_UPLOAD_FAILED',
          `Google Drive file upload failed: ${safeErr}`
        );
        throw new AppError(
          ErrorCodes.SERVICE_UNAVAILABLE,
          'Medical report upload failed because private cloud storage returned an error. Please try again shortly.',
          503
        );
      }

      return {
        storageProvider: 'GOOGLE_DRIVE',
        driveFileId: String(uploadJson.id),
        driveFolderId: patientFolderId,
      };
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }
      await this.recordStorageError(
        configRow.id,
        'DRIVE_NETWORK_ERROR',
        err instanceof Error ? err.message : 'Unexpected Google Drive network error'
      );
      throw new AppError(
        ErrorCodes.SERVICE_UNAVAILABLE,
        'Unable to reach private medical document storage. No record was saved.',
        503
      );
    }
  }

  /** Upload partner evidence into a physically separate private Drive root. */
  async uploadPartnerCredential(input: {
    opaquePartnerUuid: string;
    credentialDocumentId: string;
    safeFileName: string;
    mimeType: string;
    fileBuffer: Buffer;
    checksumSha256: string;
  }): Promise<{ storageProvider: 'GOOGLE_DRIVE'; storageObjectKeyEncrypted: string }> {
    const { accessToken, configRow: authConfigRow } = await this.getValidAccessToken();
    const partnerRootRow = await this.getOrInitPartnerCredentialRootRow();

    try {
      const rootFolderId = await this.ensureRootFolderWithToken(
        accessToken,
        partnerRootRow.rootFolderId,
        GOOGLE_DRIVE_PARTNER_CREDENTIALS_ROOT_FOLDER_NAME
      );
      if (rootFolderId !== partnerRootRow.rootFolderId) {
        await prisma.googleDriveStorageConfig.update({
          where: { id: partnerRootRow.id },
          data: { rootFolderId, rootFolderName: GOOGLE_DRIVE_PARTNER_CREDENTIALS_ROOT_FOLDER_NAME },
        });
      }
      const partnerFolderId = await this.ensureOpaqueOwnerFolder(
        accessToken,
        rootFolderId,
        input.opaquePartnerUuid,
        'partner'
      );
      const boundary = `ayuvdwar_partner_credential_${crypto.randomBytes(12).toString('hex')}`;
      const metadataPart = JSON.stringify({
        name: `${input.credentialDocumentId}_${input.safeFileName}`,
        parents: [partnerFolderId],
        mimeType: input.mimeType,
        appProperties: {
          ayuvdwarCredentialDocumentId: input.credentialDocumentId,
          opaquePartnerId: input.opaquePartnerUuid,
          checksumSha256: input.checksumSha256,
          storagePurpose: 'PARTNER_CREDENTIAL_EVIDENCE',
        },
      });
      const preamble = Buffer.from(
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadataPart}\r\n--${boundary}\r\nContent-Type: ${input.mimeType}\r\n\r\n`,
        'utf8'
      );
      const epilogue = Buffer.from(`\r\n--${boundary}--`, 'utf8');
      const multipartBody = Buffer.concat([preamble, input.fileBuffer, epilogue]);
      const uploadRes = await this.httpTransport(GOOGLE_DRIVE_UPLOAD_ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
          'Content-Length': String(multipartBody.byteLength),
          Accept: 'application/json',
        },
        body: multipartBody,
      });
      const uploadJson = uploadRes.json ? await uploadRes.json() : {};
      if (uploadRes.status < 200 || uploadRes.status >= 300 || !uploadJson?.id) {
        const safeErr = sanitizeGoogleErrorMessage(uploadJson?.error?.message || `HTTP ${uploadRes.status}`);
        await this.recordStorageError(authConfigRow.id, 'PARTNER_CREDENTIAL_UPLOAD_FAILED', safeErr);
        throw new AppError(
          ErrorCodes.SERVICE_UNAVAILABLE,
          'Partner credential upload failed because private cloud storage returned an error.',
          503
        );
      }
      return {
        storageProvider: 'GOOGLE_DRIVE',
        storageObjectKeyEncrypted: encryptPartnerStorageObjectKeyAtRest(String(uploadJson.id)),
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      await this.recordStorageError(
        authConfigRow.id,
        'PARTNER_CREDENTIAL_DRIVE_NETWORK_ERROR',
        err instanceof Error ? err.message : 'Unexpected partner credential storage error'
      );
      throw new AppError(
        ErrorCodes.SERVICE_UNAVAILABLE,
        'Unable to reach the private partner credential vault. No credential was saved.',
        503
      );
    }
  }

  async downloadPartnerCredential(input: { storageObjectKeyEncrypted: string }): Promise<DownloadPrivateDocumentResult> {
    const driveFileId = decryptPartnerStorageObjectKeyAtRest(input.storageObjectKeyEncrypted);
    return this.downloadPatientDocument({ driveFileId });
  }

  async deletePartnerCredential(input: { storageObjectKeyEncrypted: string }): Promise<void> {
    const driveFileId = decryptPartnerStorageObjectKeyAtRest(input.storageObjectKeyEncrypted);
    return this.deletePatientDocument({ driveFileId });
  }

  async downloadPatientDocument(input: {
    driveFileId: string;
  }): Promise<DownloadPrivateDocumentResult> {
    const { accessToken, configRow } = await this.getValidAccessToken();

    const downloadUrl = `${GOOGLE_DRIVE_FILES_ENDPOINT}/${encodeURIComponent(input.driveFileId)}?alt=media`;
    const res = await this.httpTransport(downloadUrl, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });

    if (res.status === 404) {
      throw new AppError(
        ErrorCodes.RESOURCE_NOT_FOUND,
        'The requested medical document file could not be found in private storage.',
        404
      );
    }

    if (res.status < 200 || res.status >= 300) {
      await this.recordStorageError(
        configRow.id,
        'DRIVE_DOWNLOAD_FAILED',
        `Google Drive file download failed with HTTP ${res.status}`
      );
      throw new AppError(
        ErrorCodes.SERVICE_UNAVAILABLE,
        'Unable to retrieve medical document from private storage at this time.',
        503
      );
    }

    let fileBuffer: Buffer;
    if (res.arrayBuffer) {
      const ab = await res.arrayBuffer();
      fileBuffer = Buffer.from(ab);
    } else if (res.text) {
      fileBuffer = Buffer.from(await res.text(), 'utf8');
    } else {
      fileBuffer = Buffer.alloc(0);
    }

    return {
      fileBuffer,
      mimeType: res.headers?.['content-type'],
    };
  }

  async deletePatientDocument(input: { driveFileId: string }): Promise<void> {
    const { accessToken, configRow } = await this.getValidAccessToken();
    const deleteUrl = `${GOOGLE_DRIVE_FILES_ENDPOINT}/${encodeURIComponent(input.driveFileId)}`;
    const res = await this.httpTransport(deleteUrl, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });

    if (res.status !== 204 && res.status !== 200 && res.status !== 404) {
      await this.recordStorageError(
        configRow.id,
        'DRIVE_DELETE_FAILED',
        `Google Drive file deletion failed with HTTP ${res.status}`
      );
      throw new AppError(
        ErrorCodes.SERVICE_UNAVAILABLE,
        'Unable to remove medical document from private storage at this time.',
        503
      );
    }
  }
}

export const googleDriveStorageProvider = new GoogleDrivePrivateStorageProvider();
