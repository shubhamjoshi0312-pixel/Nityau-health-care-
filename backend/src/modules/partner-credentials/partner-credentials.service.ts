import crypto from 'node:crypto';
import { AuditAction } from '@prisma/client';
import { AppError as BaseAppError } from '../../common/errors/app-error.js';
import { type ErrorCode, ErrorCodes } from '../../common/errors/error-codes.js';
import { auditService } from '../../common/services/audit.service.js';
import { UserRole } from '../../common/types/roles.enum.js';
import { prisma } from '../../database/prisma.js';
import { googleDrivePartnerCredentialStorageProvider } from './google-drive-partner-credential-storage.provider.js';
import type { IPrivatePartnerCredentialStorageProvider } from './storage-provider.interface.js';
import {
  decodeAndVerifyPartnerCredential,
  parsePartnerCredentialUpload,
  sanitizePartnerCredentialFileName,
} from './partner-credentials.schemas.js';

class AppError extends BaseAppError {
  constructor(code: ErrorCode, message: string, statusCode = 500, details?: unknown) {
    super(message, statusCode, code, details);
  }
}

const CREDENTIAL_STATUS = {
  PENDING_REVIEW: 'PENDING_REVIEW',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  SUPERSEDED: 'SUPERSEDED',
  EXPIRED: 'EXPIRED',
} as const;
const REVIEW_DECISIONS = ['APPROVED', 'REJECTED', 'CHANGES_REQUESTED'] as const;

const ROLE_CATEGORY: Partial<Record<UserRole, string>> = {
  [UserRole.LAB]: 'LABORATORY',
  [UserRole.DOCTOR]: 'DOCTOR',
  [UserRole.STAFF_NURSE]: 'STAFF_NURSE',
  [UserRole.GDA]: 'GDA_CAREGIVER',
  [UserRole.CRITICAL_CARE_NURSE]: 'CRITICAL_CARE_NURSE',
  [UserRole.ICU_NURSE]: 'ICU_NURSE',
  [UserRole.PHYSIOTHERAPIST]: 'PHYSIOTHERAPIST',
  [UserRole.PHLEBOTOMIST]: 'PHLEBOTOMIST',
  [UserRole.PHARMACY]: 'PHARMACY',
  [UserRole.DELIVERY]: 'DELIVERY_PARTNER',
  [UserRole.HOSPITAL]: 'HOSPITAL_PARTNER',
};

const PHARMACY_CREDENTIALS = new Set<string>([
  'PHARMACY_RETAIL_DRUG_LICENSE',
  'PHARMACIST_REGISTRATION_CERTIFICATE',
  'PHARMACIST_DECLARATION',
  'PHARMACY_PREMISES_PROOF',
  'OTHER',
]);
const DELIVERY_CREDENTIALS = new Set<string>([
  'DELIVERY_IDENTITY_PROOF',
  'DELIVERY_ADDRESS_PROOF',
  'OTHER',
]);

export interface CredentialRequestTrace {
  ipAddress?: string;
  userAgent?: string;
}

export class PartnerCredentialsService {
  private storage: IPrivatePartnerCredentialStorageProvider =
    googleDrivePartnerCredentialStorageProvider;

  setStorageProviderForTesting(provider: IPrivatePartnerCredentialStorageProvider | null): void {
    this.storage = provider ?? googleDrivePartnerCredentialStorageProvider;
  }

  private assertSuperAdmin(role: UserRole): void {
    if (role !== UserRole.SUPER_ADMIN) {
      throw new AppError(
        ErrorCodes.INSUFFICIENT_PERMISSIONS,
        'Only Super Admin can review or download partner credential evidence.',
        403
      );
    }
  }

  private async resolveOwnedPartnerProfile(userId: string, role: UserRole) {
    const expectedCategory = ROLE_CATEGORY[role];
    if (!expectedCategory) {
      throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'This account cannot upload partner credentials.', 403);
    }
    const profile = await prisma.partnerProfile.findUnique({ where: { userId } });
    if (!profile || profile.partnerCategory !== expectedCategory) {
      await auditService.record({
        actorId: userId,
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
        resourceType: 'PartnerCredentialDocument',
        resourceId: profile?.id ?? 'unknown',
        details: { reason: 'Partner credential upload blocked by role/category ownership check' },
      });
      throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Partner profile does not match this account role.', 403);
    }
    return profile;
  }

  private assertCredentialCategory(category: string, credentialType: string): void {
    const allowed = category === 'PHARMACY'
      ? PHARMACY_CREDENTIALS
      : category === 'DELIVERY_PARTNER'
        ? DELIVERY_CREDENTIALS
        : new Set(['OTHER']);
    if (!allowed.has(credentialType)) {
      throw new AppError(
        ErrorCodes.VALIDATION_ERROR,
        'This document type is not valid for the partner category.',
        422
      );
    }
  }

  private publicDocument<T extends Record<string, any>>(doc: T) {
    const {
      storageObjectKeyEncrypted: _privateStorageReference,
      ...safe
    } = doc;
    return safe;
  }

  async uploadOwnCredential(userId: string, role: UserRole, rawBody: unknown, trace?: CredentialRequestTrace) {
    const profile = await this.resolveOwnedPartnerProfile(userId, role);
    const input = parsePartnerCredentialUpload(rawBody);
    this.assertCredentialCategory(profile.partnerCategory, input.credentialType);

    const safeFileName = sanitizePartnerCredentialFileName(input.fileName, input.mimeType);
    const { fileBuffer, fileSizeBytes, checksumSha256 } =
      decodeAndVerifyPartnerCredential(input.fileContentBase64, input.mimeType);
    const documentId = crypto.randomUUID();

    const stored = await this.storage.uploadPartnerCredential({
      opaquePartnerUuid: profile.id,
      credentialDocumentId: documentId,
      safeFileName,
      mimeType: input.mimeType,
      fileBuffer,
      checksumSha256,
    });

    try {
      const created = await prisma.$transaction(async (tx) => {
        await tx.partnerCredentialDocument.updateMany({
          where: {
            partnerProfileId: profile.id,
            credentialType: input.credentialType as any,
            status: {
              in: [
                CREDENTIAL_STATUS.PENDING_REVIEW,
                CREDENTIAL_STATUS.APPROVED,
                CREDENTIAL_STATUS.REJECTED,
              ],
            },
          },
          data: {
            status: CREDENTIAL_STATUS.SUPERSEDED,
            supersededAt: new Date(),
          },
        });

        const document = await tx.partnerCredentialDocument.create({
          data: {
            id: documentId,
            partnerProfileId: profile.id,
            credentialType: input.credentialType as any,
            status: CREDENTIAL_STATUS.PENDING_REVIEW,
            safeFileName,
            mimeType: input.mimeType,
            fileSizeBytes,
            checksumSha256,
            storageProvider: stored.storageProvider,
            storageObjectKeyEncrypted: stored.storageObjectKeyEncrypted,
            expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
            uploadedByUserId: userId,
          },
        });

        await auditService.record({
          actorId: userId,
          action: AuditAction.PARTNER_CREDENTIAL_UPLOADED,
          resourceType: 'PartnerCredentialDocument',
          resourceId: document.id,
          ipAddress: trace?.ipAddress,
          userAgent: trace?.userAgent,
          details: {
            partnerProfileId: profile.id,
            credentialType: input.credentialType,
            mimeType: input.mimeType,
            fileSizeBytes,
            checksumSha256,
          },
        }, tx);
        return document;
      });
      return this.publicDocument(created);
    } catch (error) {
      try {
        await this.storage.deletePartnerCredential({
          storageObjectKeyEncrypted: stored.storageObjectKeyEncrypted,
        });
      } catch {
        // Keep the original database error; storage cleanup can be reconciled by audit tooling.
      }
      throw error;
    }
  }

  async listOwnCredentials(userId: string, role: UserRole) {
    const profile = await this.resolveOwnedPartnerProfile(userId, role);
    const now = new Date();
    await prisma.partnerCredentialDocument.updateMany({
      where: {
        partnerProfileId: profile.id,
        status: { in: [CREDENTIAL_STATUS.PENDING_REVIEW, CREDENTIAL_STATUS.APPROVED] },
        expiresAt: { lte: now },
      },
      data: { status: CREDENTIAL_STATUS.EXPIRED },
    });
    const documents = await prisma.partnerCredentialDocument.findMany({
      where: { partnerProfileId: profile.id },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: {
        id: true, credentialType: true, status: true, safeFileName: true,
        mimeType: true, fileSizeBytes: true, expiresAt: true, reviewedAt: true,
        rejectionReason: true, supersededAt: true, createdAt: true, updatedAt: true,
      },
    });
    return { partnerProfileId: profile.id, totalCount: documents.length, items: documents };
  }

  async listAdminQueue(adminUserId: string, role: UserRole, status?: string) {
    this.assertSuperAdmin(role);
    const allowedStatuses = new Set<string>(Object.values(CREDENTIAL_STATUS));
    if (status && !allowedStatuses.has(status as any)) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, 'Invalid credential status filter.', 422);
    }
    await prisma.partnerCredentialDocument.updateMany({
      where: {
        status: { in: [CREDENTIAL_STATUS.PENDING_REVIEW, CREDENTIAL_STATUS.APPROVED] },
        expiresAt: { lte: new Date() },
      },
      data: { status: CREDENTIAL_STATUS.EXPIRED },
    });
    const documents = await prisma.partnerCredentialDocument.findMany({
      where: status ? { status: status as any } : {},
      orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
      take: 100,
      include: {
        partnerProfile: {
          select: {
            id: true, userId: true, partnerCategory: true, displayName: true,
            serviceCity: true, servicePincode: true, verificationStatus: true,
          },
        },
        reviewHistory: {
          orderBy: { createdAt: 'desc' },
          take: 5,
          select: { id: true, decision: true, reason: true, reviewerUserId: true, createdAt: true },
        },
      },
    });
    return { totalCount: documents.length, items: documents.map((doc) => this.publicDocument(doc)) };
  }

  async downloadCredentialAsAdmin(adminUserId: string, role: UserRole, documentId: string, trace?: CredentialRequestTrace) {
    this.assertSuperAdmin(role);
    const document = await prisma.partnerCredentialDocument.findUnique({ where: { id: documentId } });
    if (!document) {
      throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, 'Partner credential document not found.', 404);
    }
    if (document.status === CREDENTIAL_STATUS.SUPERSEDED) {
      throw new AppError(ErrorCodes.CONFLICT, 'Superseded credential evidence cannot be downloaded from the review queue.', 409);
    }
    const downloaded = await this.storage.downloadPartnerCredential({
      storageObjectKeyEncrypted: document.storageObjectKeyEncrypted,
    });
    await auditService.record({
      actorId: adminUserId,
      action: AuditAction.PARTNER_CREDENTIAL_DOWNLOADED,
      resourceType: 'PartnerCredentialDocument',
      resourceId: document.id,
      ipAddress: trace?.ipAddress,
      userAgent: trace?.userAgent,
      details: { partnerProfileId: document.partnerProfileId, credentialType: document.credentialType },
    });
    return {
      fileBuffer: downloaded.fileBuffer,
      mimeType: document.mimeType,
      safeFileName: document.safeFileName,
      checksumSha256: document.checksumSha256,
      fileSizeBytes: document.fileSizeBytes,
    };
  }

  async reviewCredential(adminUserId: string, role: UserRole, documentId: string, rawBody: unknown, trace?: CredentialRequestTrace) {
    this.assertSuperAdmin(role);
    const decision = (rawBody as any)?.decision;
    const reason = typeof (rawBody as any)?.reason === 'string' ? (rawBody as any).reason.trim().slice(0, 500) : '';
    if (!REVIEW_DECISIONS.includes(decision as any)) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, 'Choose approve, reject, or request changes.', 422);
    }
    if (decision !== 'APPROVED' && reason.length < 5) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, 'A clear reason is required when rejecting or requesting changes.', 422);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const document = await tx.partnerCredentialDocument.findUnique({ where: { id: documentId } });
      if (!document) {
        throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, 'Partner credential document not found.', 404);
      }
      if (document.status !== CREDENTIAL_STATUS.PENDING_REVIEW) {
        throw new AppError(ErrorCodes.CONFLICT, 'Only pending credential documents can be reviewed.', 409);
      }
      if (document.expiresAt && document.expiresAt <= new Date() && decision === 'APPROVED') {
        throw new AppError(ErrorCodes.CONFLICT, 'Expired evidence cannot be approved. Ask the partner to upload a current document.', 409);
      }

      const status = decision === 'APPROVED'
        ? CREDENTIAL_STATUS.APPROVED
        : CREDENTIAL_STATUS.REJECTED;
      const saved = await tx.partnerCredentialDocument.update({
        where: { id: document.id },
        data: {
          status,
          reviewedByAdminUserId: adminUserId,
          reviewedAt: new Date(),
          rejectionReason: decision === 'APPROVED' ? null : reason,
        },
      });
      await tx.partnerCredentialReview.create({
        data: {
          credentialDocumentId: document.id,
          reviewerUserId: adminUserId,
          decision,
          reason: reason || null,
        },
      });
      await auditService.record({
        actorId: adminUserId,
        action: AuditAction.PARTNER_CREDENTIAL_REVIEWED,
        resourceType: 'PartnerCredentialDocument',
        resourceId: document.id,
        ipAddress: trace?.ipAddress,
        userAgent: trace?.userAgent,
        details: {
          partnerProfileId: document.partnerProfileId,
          credentialType: document.credentialType,
          decision,
          status,
        },
      }, tx);
      return saved;
    });
    return this.publicDocument(updated);
  }
}

export const partnerCredentialsService = new PartnerCredentialsService();import { AuditAction } from '@prisma/client';
import { AppError as BaseAppError } from '../../common/errors/app-error.js';
import { type ErrorCode, ErrorCodes } from '../../common/errors/error-codes.js';
import { auditService } from '../../common/services/audit.service.js';
import { UserRole } from '../../common/types/roles.enum.js';
import { prisma } from '../../database/prisma.js';
import { googleDrivePartnerCredentialStorageProvider } from './google-drive-partner-credential-storage.provider.js';
import type { IPrivatePartnerCredentialStorageProvider } from './storage-provider.interface.js';
import {
  decodeAndVerifyPartnerCredential,
  parsePartnerCredentialUpload,
  sanitizePartnerCredentialFileName,
} from './partner-credentials.schemas.js';

class AppError extends BaseAppError {
  constructor(code: ErrorCode, message: string, statusCode = 500, details?: unknown) {
    super(message, statusCode, code, details);
  }
}

const CREDENTIAL_STATUS = {
  PENDING_REVIEW: 'PENDING_REVIEW',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  SUPERSEDED: 'SUPERSEDED',
  EXPIRED: 'EXPIRED',
} as const;
const REVIEW_DECISIONS = ['APPROVED', 'REJECTED', 'CHANGES_REQUESTED'] as const;

const ROLE_CATEGORY: Partial<Record<UserRole, string>> = {
  [UserRole.LAB]: 'LABORATORY',
  [UserRole.DOCTOR]: 'DOCTOR',
  [UserRole.STAFF_NURSE]: 'STAFF_NURSE',
  [UserRole.GDA]: 'GDA_CAREGIVER',
  [UserRole.CRITICAL_CARE_NURSE]: 'CRITICAL_CARE_NURSE',
  [UserRole.ICU_NURSE]: 'ICU_NURSE',
  [UserRole.PHYSIOTHERAPIST]: 'PHYSIOTHERAPIST',
  [UserRole.PHLEBOTOMIST]: 'PHLEBOTOMIST',
  [UserRole.PHARMACY]: 'PHARMACY',
  [UserRole.DELIVERY]: 'DELIVERY_PARTNER',
  [UserRole.HOSPITAL]: 'HOSPITAL_PARTNER',
};

const PHARMACY_CREDENTIALS = new Set<string>([
  'PHARMACY_RETAIL_DRUG_LICENSE',
  'PHARMACIST_REGISTRATION_CERTIFICATE',
  'PHARMACIST_DECLARATION',
  'PHARMACY_PREMISES_PROOF',
  'OTHER',
]);
const DELIVERY_CREDENTIALS = new Set<string>([
  'DELIVERY_IDENTITY_PROOF',
  'DELIVERY_ADDRESS_PROOF',
  'OTHER',
]);

export interface CredentialRequestTrace {
  ipAddress?: string;
  userAgent?: string;
}

export class PartnerCredentialsService {
  private storage: IPrivatePartnerCredentialStorageProvider =
    googleDrivePartnerCredentialStorageProvider;

  setStorageProviderForTesting(provider: IPrivatePartnerCredentialStorageProvider | null): void {
    this.storage = provider ?? googleDrivePartnerCredentialStorageProvider;
  }

  private assertSuperAdmin(role: UserRole): void {
    if (role !== UserRole.SUPER_ADMIN) {
      throw new AppError(
        ErrorCodes.INSUFFICIENT_PERMISSIONS,
        'Only Super Admin can review or download partner credential evidence.',
        403
      );
    }
  }

  private async resolveOwnedPartnerProfile(userId: string, role: UserRole) {
    const expectedCategory = ROLE_CATEGORY[role];
    if (!expectedCategory) {
      throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'This account cannot upload partner credentials.', 403);
    }
    const profile = await prisma.partnerProfile.findUnique({ where: { userId } });
    if (!profile || profile.partnerCategory !== expectedCategory) {
      await auditService.record({
        actorId: userId,
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
        resourceType: 'PartnerCredentialDocument',
        resourceId: profile?.id ?? 'unknown',
        details: { reason: 'Partner credential upload blocked by role/category ownership check' },
      });
      throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Partner profile does not match this account role.', 403);
    }
    return profile;
  }

  private assertCredentialCategory(category: string, credentialType: string): void {
    const allowed = category === 'PHARMACY'
      ? PHARMACY_CREDENTIALS
      : category === 'DELIVERY_PARTNER'
        ? DELIVERY_CREDENTIALS
        : new Set(['OTHER']);
    if (!allowed.has(credentialType)) {
      throw new AppError(
        ErrorCodes.VALIDATION_ERROR,
        'This document type is not valid for the partner category.',
        422
      );
    }
  }

  private publicDocument<T extends Record<string, any>>(doc: T) {
    const {
      storageObjectKeyEncrypted: _privateStorageReference,
      ...safe
    } = doc;
    return safe;
  }

  async uploadOwnCredential(userId: string, role: UserRole, rawBody: unknown, trace?: CredentialRequestTrace) {
    const profile = await this.resolveOwnedPartnerProfile(userId, role);
    const input = parsePartnerCredentialUpload(rawBody);
    this.assertCredentialCategory(profile.partnerCategory, input.credentialType);

    const safeFileName = sanitizePartnerCredentialFileName(input.fileName, input.mimeType);
    const { fileBuffer, fileSizeBytes, checksumSha256 } =
      decodeAndVerifyPartnerCredential(input.fileContentBase64, input.mimeType);
    const documentId = crypto.randomUUID();

    const stored = await this.storage.uploadPartnerCredential({
      opaquePartnerUuid: profile.id,
      credentialDocumentId: documentId,
      safeFileName,
      mimeType: input.mimeType,
      fileBuffer,
      checksumSha256,
    });

    try {
      const created = await prisma.$transaction(async (tx) => {
        await tx.partnerCredentialDocument.updateMany({
          where: {
            partnerProfileId: profile.id,
            credentialType: input.credentialType as any,
            status: {
              in: [
                CREDENTIAL_STATUS.PENDING_REVIEW,
                CREDENTIAL_STATUS.APPROVED,
                CREDENTIAL_STATUS.REJECTED,
              ],
            },
          },
          data: {
            status: CREDENTIAL_STATUS.SUPERSEDED,
            supersededAt: new Date(),
          },
        });

        const document = await tx.partnerCredentialDocument.create({
          data: {
            id: documentId,
            partnerProfileId: profile.id,
            credentialType: input.credentialType as any,
            status: CREDENTIAL_STATUS.PENDING_REVIEW,
            safeFileName,
            mimeType: input.mimeType,
            fileSizeBytes,
            checksumSha256,
            storageProvider: stored.storageProvider,
            storageObjectKeyEncrypted: stored.storageObjectKeyEncrypted,
            expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
            uploadedByUserId: userId,
          },
        });

        await auditService.record({
          actorId: userId,
          action: AuditAction.PARTNER_CREDENTIAL_UPLOADED,
          resourceType: 'PartnerCredentialDocument',
          resourceId: document.id,
          ipAddress: trace?.ipAddress,
          userAgent: trace?.userAgent,
          details: {
            partnerProfileId: profile.id,
            credentialType: input.credentialType,
            mimeType: input.mimeType,
            fileSizeBytes,
            checksumSha256,
          },
        }, tx);
        return document;
      });
      return this.publicDocument(created);
    } catch (error) {
      try {
        await this.storage.deletePartnerCredential({
          storageObjectKeyEncrypted: stored.storageObjectKeyEncrypted,
        });
      } catch {
        // Keep the original database error; storage cleanup can be reconciled by audit tooling.
      }
      throw error;
    }
  }

  async listOwnCredentials(userId: string, role: UserRole) {
    const profile = await this.resolveOwnedPartnerProfile(userId, role);
    const now = new Date();
    await prisma.partnerCredentialDocument.updateMany({
      where: {
        partnerProfileId: profile.id,
        status: { in: [CREDENTIAL_STATUS.PENDING_REVIEW, CREDENTIAL_STATUS.APPROVED] },
        expiresAt: { lte: now },
      },
      data: { status: CREDENTIAL_STATUS.EXPIRED },
    });
    const documents = await prisma.partnerCredentialDocument.findMany({
      where: { partnerProfileId: profile.id },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: {
        id: true, credentialType: true, status: true, safeFileName: true,
        mimeType: true, fileSizeBytes: true, expiresAt: true, reviewedAt: true,
        rejectionReason: true, supersededAt: true, createdAt: true, updatedAt: true,
      },
    });
    return { partnerProfileId: profile.id, totalCount: documents.length, items: documents };
  }

  async listAdminQueue(adminUserId: string, role: UserRole, status?: string) {
    this.assertSuperAdmin(role);
    const allowedStatuses = new Set<string>(Object.values(CREDENTIAL_STATUS));
    if (status && !allowedStatuses.has(status as any)) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, 'Invalid credential status filter.', 422);
    }
    await prisma.partnerCredentialDocument.updateMany({
      where: {
        status: { in: [CREDENTIAL_STATUS.PENDING_REVIEW, CREDENTIAL_STATUS.APPROVED] },
        expiresAt: { lte: new Date() },
      },
      data: { status: CREDENTIAL_STATUS.EXPIRED },
    });
    const documents = await prisma.partnerCredentialDocument.findMany({
      where: status ? { status: status as any } : {},
      orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
      take: 100,
      include: {
        partnerProfile: {
          select: {
            id: true, userId: true, partnerCategory: true, displayName: true,
            serviceCity: true, servicePincode: true, verificationStatus: true,
          },
        },
        reviewHistory: {
          orderBy: { createdAt: 'desc' },
          take: 5,
          select: { id: true, decision: true, reason: true, reviewerUserId: true, createdAt: true },
        },
      },
    });
    return { totalCount: documents.length, items: documents.map((doc) => this.publicDocument(doc)) };
  }

  async downloadCredentialAsAdmin(adminUserId: string, role: UserRole, documentId: string, trace?: CredentialRequestTrace) {
    this.assertSuperAdmin(role);
    const document = await prisma.partnerCredentialDocument.findUnique({ where: { id: documentId } });
    if (!document) {
      throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, 'Partner credential document not found.', 404);
    }
    if (document.status === CREDENTIAL_STATUS.SUPERSEDED) {
      throw new AppError(ErrorCodes.CONFLICT, 'Superseded credential evidence cannot be downloaded from the review queue.', 409);
    }
    const downloaded = await this.storage.downloadPartnerCredential({
      storageObjectKeyEncrypted: document.storageObjectKeyEncrypted,
    });
    await auditService.record({
      actorId: adminUserId,
      action: AuditAction.PARTNER_CREDENTIAL_DOWNLOADED,
      resourceType: 'PartnerCredentialDocument',
      resourceId: document.id,
      ipAddress: trace?.ipAddress,
      userAgent: trace?.userAgent,
      details: { partnerProfileId: document.partnerProfileId, credentialType: document.credentialType },
    });
    return {
      fileBuffer: downloaded.fileBuffer,
      mimeType: document.mimeType,
      safeFileName: document.safeFileName,
      checksumSha256: document.checksumSha256,
      fileSizeBytes: document.fileSizeBytes,
    };
  }

  async reviewCredential(adminUserId: string, role: UserRole, documentId: string, rawBody: unknown, trace?: CredentialRequestTrace) {
    this.assertSuperAdmin(role);
    const decision = (rawBody as any)?.decision;
    const reason = typeof (rawBody as any)?.reason === 'string' ? (rawBody as any).reason.trim().slice(0, 500) : '';
    if (!REVIEW_DECISIONS.includes(decision as any)) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, 'Choose approve, reject, or request changes.', 422);
    }
    if (decision !== 'APPROVED' && reason.length < 5) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, 'A clear reason is required when rejecting or requesting changes.', 422);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const document = await tx.partnerCredentialDocument.findUnique({ where: { id: documentId } });
      if (!document) {
        throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, 'Partner credential document not found.', 404);
      }
      if (document.status !== CREDENTIAL_STATUS.PENDING_REVIEW) {
        throw new AppError(ErrorCodes.CONFLICT, 'Only pending credential documents can be reviewed.', 409);
      }
      if (document.expiresAt && document.expiresAt <= new Date() && decision === 'APPROVED') {
        throw new AppError(ErrorCodes.CONFLICT, 'Expired evidence cannot be approved. Ask the partner to upload a current document.', 409);
      }

      const status = decision === 'APPROVED'
        ? CREDENTIAL_STATUS.APPROVED
        : CREDENTIAL_STATUS.REJECTED;
      const saved = await tx.partnerCredentialDocument.update({
        where: { id: document.id },
        data: {
          status,
          reviewedByAdminUserId: adminUserId,
          reviewedAt: new Date(),
          rejectionReason: decision === 'APPROVED' ? null : reason,
        },
      });
      await tx.partnerCredentialReview.create({
        data: {
          credentialDocumentId: document.id,
          reviewerUserId: adminUserId,
          decision,
          reason: reason || null,
        },
      });
      await auditService.record({
        actorId: adminUserId,
        action: AuditAction.PARTNER_CREDENTIAL_REVIEWED,
        resourceType: 'PartnerCredentialDocument',
        resourceId: document.id,
        ipAddress: trace?.ipAddress,
        userAgent: trace?.userAgent,
        details: {
          partnerProfileId: document.partnerProfileId,
          credentialType: document.credentialType,
          decision,
          status,
        },
      }, tx);
      return saved;
    });
    return this.publicDocument(updated);
  }
}

export const partnerCredentialsService = new PartnerCredentialsService();
