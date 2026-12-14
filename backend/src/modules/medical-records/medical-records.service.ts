import crypto from 'node:crypto';
import {
  AuditAction,
  ConsentPurpose,
  MarketplaceBookingStatus,
  MedicalDocumentCategory,
  MedicalDocumentSourceType,
  MedicalDocumentStatus,
  PartnerCategory,
  PartnerVerificationStatus,
} from '@prisma/client';
import { AppError as BaseAppError } from '../../common/errors/app-error.js';
import { type ErrorCode, ErrorCodes } from '../../common/errors/error-codes.js';

class AppError extends BaseAppError {
  constructor(code: ErrorCode, message: string, statusCode = 500, details?: unknown) {
    super(message, statusCode, code, details);
  }
}
import { auditService } from '../../common/services/audit.service.js';
import { UserRole } from '../../common/types/roles.enum.js';
import { prisma, runSerializableTransaction } from '../../database/prisma.js';
import { patientService } from '../patient/patient.service.js';
import { decryptFieldAes256Gcm, encryptFieldAes256Gcm } from '../../common/utils/crypto.util.js';
import { googleDriveStorageProvider } from './google-drive-storage.provider.js';
import {
  createMedicalDocumentShareSchema,
  decodeAndVerifyMedicalFileBytes,
  listPatientMedicalRecordsQuerySchema,
  listLabPartnerDashboardQuerySchema,
  updateLabSampleStatusSchema,
  parseOrThrowMedicalValidation,
  revokeGoogleDriveStorageSchema,
  sanitizeMedicalFileName,
  uploadLabPartnerReportSchema,
  uploadPatientMedicalRecordSchema,
} from './medical-records.schemas.js';
import type { IPrivateMedicalStorageProvider } from './storage-provider.interface.js';

const ELIGIBLE_MEDICAL_RECORD_SHARE_CATEGORIES = new Set<PartnerCategory>([
  PartnerCategory.DOCTOR,
  PartnerCategory.HOSPITAL_PARTNER,
  PartnerCategory.PHYSIOTHERAPIST,
  PartnerCategory.STAFF_NURSE,
  PartnerCategory.CRITICAL_CARE_NURSE,
  PartnerCategory.ICU_NURSE,
  PartnerCategory.LABORATORY,
]);

const ELIGIBLE_LAB_REPORT_BOOKING_STATUSES = new Set<string>([
  MarketplaceBookingStatus.CONFIRMED,
  MarketplaceBookingStatus.PARTNER_ACCEPTED,
  MarketplaceBookingStatus.IN_PROGRESS,
  MarketplaceBookingStatus.SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION,
  MarketplaceBookingStatus.COMPLETED,
]);

export interface RequestTraceContext {
  ipAddress?: string;
  userAgent?: string;
}

export class MedicalRecordsService {
  private storageProvider: IPrivateMedicalStorageProvider =
    googleDriveStorageProvider;

  setStorageProviderForTesting(
    provider: IPrivateMedicalStorageProvider | null
  ): void {
    this.storageProvider = provider ?? googleDriveStorageProvider;
  }

  private assertNotFinanceAdmin(role: UserRole): void {
    if (role === UserRole.FINANCE_ADMIN) {
      throw new AppError(
        ErrorCodes.INSUFFICIENT_PERMISSIONS,
        'Finance Admin is strictly prohibited from accessing clinical medical records or lab reports.',
        403
      );
    }
  }

  private assertSuperAdminOnly(role: UserRole): void {
    if (role !== UserRole.SUPER_ADMIN) {
      throw new AppError(
        ErrorCodes.INSUFFICIENT_PERMISSIONS,
        'Only SUPER_ADMIN can manage private medical storage credentials and view clinical storage audit status.',
        403
      );
    }
  }

  private async resolvePatientRecordForUser(userId: string) {
    const patient = await prisma.patient.findUnique({
      where: { userId },
    });
    if (!patient) {
      throw new AppError(
        ErrorCodes.RESOURCE_NOT_FOUND,
        'Patient profile not found. Please complete your patient profile before managing medical records.',
        404
      );
    }
    return patient;
  }

  private async ensureCareRecordConsent(
    patientUserId: string,
    patientProfileId: string,
    grantIfMissing?: boolean,
    trace?: RequestTraceContext
  ) {
    if (grantIfMissing) {
      return patientService.upsertConsent(
        patientUserId,
        {
          purpose: ConsentPurpose.CARE_RECORD_PROCESSING,
          isGranted: true,
          consentVersion: '1.0',
        },
        {
          ip: trace?.ipAddress,
          userAgent: trace?.userAgent,
        }
      );
    }

    const existing = await prisma.patientConsent.findUnique({
      where: {
        patientUserId_purpose: {
          patientUserId,
          purpose: ConsentPurpose.CARE_RECORD_PROCESSING,
        },
      },
    });

    if (!existing || !existing.isGranted) {
      throw new AppError(
        ErrorCodes.INSUFFICIENT_PERMISSIONS,
        'Active DPDP consent for Care Record Processing (CARE_RECORD_PROCESSING) is required before uploading or sharing medical documents.',
        403
      );
    }

    return existing;
  }

  private parseSampleEventHistory(rawJson: unknown): Array<Record<string, any>> {
    if (typeof rawJson !== 'string' || !rawJson.trim()) return [];
    try {
      const parsed = JSON.parse(rawJson);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private decryptSampleField(value: unknown): string | null {
    if (typeof value !== 'string' || !value) return null;
    if (!/^(v1|v2):/.test(value)) return value;
    try {
      return decryptFieldAes256Gcm(value);
    } catch {
      return null;
    }
  }

  private encryptSampleField(value: string | null | undefined): string | null {
    const normalized = value?.trim();
    return normalized ? encryptFieldAes256Gcm(normalized) : null;
  }

  private formatSampleTrackingResponse(row: Record<string, any> | null | undefined) {
    if (!row) return null;
    const toIso = (value: unknown) =>
      value instanceof Date
        ? value.toISOString()
        : typeof value === 'string' && value.trim()
          ? value
          : null;
    const eventHistory = this.parseSampleEventHistory(row.eventHistoryJson).map((event) => ({
      id: String(event.id ?? ''),
      status: event.status,
      sampleBarcode: event.sampleBarcode,
      sampleType: event.sampleType,
      reason: this.decryptSampleField(event.reasonEncrypted ?? event.reason),
      notes: this.decryptSampleField(event.notesEncrypted ?? event.notes),
      collectorName: this.decryptSampleField(event.collectorNameEncrypted ?? event.collectorName),
      actorUserId: String(event.actorUserId ?? ''),
      actorName: String(event.actorName ?? ''),
      timestamp: String(event.timestamp ?? ''),
    }));
    return {
      id: row.id,
      bookingId: row.marketplaceBookingId,
      marketplaceBookingId: row.marketplaceBookingId,
      partnerProfileId: row.partnerProfileId,
      labPartnerProfileId: row.partnerProfileId,
      labId: row.partnerProfileId,
      patientId: row.patientId,
      patientUserId: row.patientUserId,
      sampleType: row.sampleType ?? 'BLOOD',
      sampleBarcode: row.sampleBarcode,
      collectionMode: row.collectionMode ?? 'HOME_COLLECTION',
      collectorName: this.decryptSampleField(row.collectorNameEncrypted ?? row.collectorName),
      collectorMobile: this.decryptSampleField(row.collectorMobileEncrypted ?? row.collectorMobile),
      collectorPhone: this.decryptSampleField(row.collectorMobileEncrypted ?? row.collectorMobile),
      collectionAddress: this.decryptSampleField(row.collectionAddressEncrypted ?? row.collectionAddress),
      collectionNotes: this.decryptSampleField(row.collectionNotesEncrypted ?? row.collectionNotes),
      notes: this.decryptSampleField(row.collectionNotesEncrypted ?? row.collectionNotes),
      status: row.status,
      statusReason: this.decryptSampleField(row.statusReasonEncrypted ?? row.statusReason),
      collectedAt: toIso(row.collectedAt),
      receivedAtLabAt: toIso(row.receivedAtLabAt),
      processingStartedAt: toIso(row.processingStartedAt),
      reportReadyAt: toIso(row.reportReadyAt),
      recollectionRequiredAt: toIso(row.recollectionRequiredAt),
      recollectionRequestedAt: toIso(row.recollectionRequiredAt),
      rejectedAt: toIso(row.rejectedAt),
      eventHistory,
      updatedAt: toIso(row.updatedAt),
    };
  }

  private formatDocumentResponse(
    doc: Record<string, any>,
    shares?: Record<string, any>[],
    accessLogs?: Record<string, any>[],
    sampleTracking?: Record<string, any> | null
  ) {
    const nowMs = Date.now();
    const formattedSample = this.formatSampleTrackingResponse(sampleTracking);
    const formattedShares = (shares ?? []).map((s) => {
      const expMs =
        s.expiresAt instanceof Date
          ? s.expiresAt.getTime()
          : new Date(s.expiresAt).getTime();
      const isRevoked = Boolean(s.revokedAt);
      const isExpired = !isRevoked && expMs <= nowMs;
      return {
        id: s.id,
        documentId: s.documentId,
        recipientUserId: s.recipientUserId,
        recipientPartnerProfileId: s.recipientPartnerProfileId,
        recipientDisplayName: s.recipientDisplayName,
        recipientCategory: s.recipientCategory,
        purpose: s.purpose,
        consentVersion: s.consentVersion,
        status: isRevoked ? 'REVOKED' : isExpired ? 'EXPIRED' : 'ACTIVE',
        expiresAt:
          s.expiresAt instanceof Date
            ? s.expiresAt.toISOString()
            : String(s.expiresAt),
        revokedAt:
          s.revokedAt instanceof Date
            ? s.revokedAt.toISOString()
            : s.revokedAt ?? null,
        accessCount: Number(s.accessCount ?? 0),
        lastAccessedAt:
          s.lastAccessedAt instanceof Date
            ? s.lastAccessedAt.toISOString()
            : s.lastAccessedAt ?? null,
        createdAt:
          s.createdAt instanceof Date
            ? s.createdAt.toISOString()
            : String(s.createdAt),
      };
    });

    return {
      id: doc.id,
      patientId: doc.patientId,
      patientUserId: doc.patientUserId,
      sourceType: doc.sourceType,
      marketplaceBookingId: doc.marketplaceBookingId ?? null,
      partnerProfileId: doc.partnerProfileId ?? null,
      partnerDisplayName: doc.partnerDisplayName ?? null,
      title: doc.title,
      category: doc.category,
      hospitalOrLabName: doc.hospitalOrLabName ?? null,
      doctorName: doc.doctorName ?? null,
      reportDate:
        doc.reportDate instanceof Date
          ? doc.reportDate.toISOString().slice(0, 10)
          : String(doc.reportDate).slice(0, 10),
      notes: doc.notes ?? null,
      originalFileName: doc.originalFileName,
      safeFileName: doc.safeFileName,
      mimeType: doc.mimeType,
      fileSizeBytes: Number(doc.fileSizeBytes),
      checksumSha256: doc.checksumSha256,
      storageProvider: doc.storageProvider,
      status: doc.status,
      isLabVerifiedReport:
        doc.sourceType === MedicalDocumentSourceType.LAB_PARTNER_UPLOADED,
      sampleStatus:
        formattedSample?.status ??
        (doc.sourceType === MedicalDocumentSourceType.LAB_PARTNER_UPLOADED ? 'REPORT_READY' : null),
      sampleBarcode: formattedSample?.sampleBarcode ?? null,
      sampleType: formattedSample?.sampleType ?? null,
      sampleTracking: formattedSample,
      canPatientDelete:
        doc.sourceType === MedicalDocumentSourceType.PATIENT_UPLOADED &&
        doc.status === MedicalDocumentStatus.ACTIVE,
      activeShareCount: formattedShares.filter((s) => s.status === 'ACTIVE').length,
      shares: formattedShares,
      accessLogs: (accessLogs ?? []).map((log) => ({
        id: log.id,
        documentId: log.documentId,
        shareId: log.shareId ?? null,
        accessorUserId: log.accessorUserId,
        accessorRole: log.accessorRole,
        accessorName: log.accessorName ?? null,
        actionType: log.actionType,
        createdAt:
          log.createdAt instanceof Date
            ? log.createdAt.toISOString()
            : String(log.createdAt),
      })),
      createdAt:
        doc.createdAt instanceof Date
          ? doc.createdAt.toISOString()
          : String(doc.createdAt),
      updatedAt:
        doc.updatedAt instanceof Date
          ? doc.updatedAt.toISOString()
          : String(doc.updatedAt),
    };
  }

  // ==========================================================================
  // 1. PATIENT MEDICAL RECORDS & LAB REPORTS
  // ==========================================================================

  async listPatientMedicalRecords(
    patientUserId: string,
    role: UserRole,
    rawQuery: unknown
  ) {
    this.assertNotFinanceAdmin(role);
    const patient = await this.resolvePatientRecordForUser(patientUserId);
    const query = parseOrThrowMedicalValidation(
      listPatientMedicalRecordsQuerySchema,
      rawQuery ?? {}
    );

    const [allDocs, patientSampleRows] = await Promise.all([
      prisma.medicalDocument.findMany({
        where: {
          patientUserId,
          status: MedicalDocumentStatus.ACTIVE,
          ...(query.category ? { category: query.category } : {}),
          ...(query.sourceType ? { sourceType: query.sourceType } : {}),
        },
        orderBy: { reportDate: 'desc' },
      }),
      prisma.labSampleTracking.findMany({
        where: { patientUserId },
        orderBy: { updatedAt: 'desc' },
      }),
    ]);
    const sampleByBookingId = new Map<string, Record<string, any>>();
    for (const sample of patientSampleRows) {
      sampleByBookingId.set(sample.marketplaceBookingId, sample);
    }

    const filteredDocs = allDocs.filter((doc) => {
      const reportDateStr =
        doc.reportDate instanceof Date
          ? doc.reportDate.toISOString().slice(0, 10)
          : String(doc.reportDate).slice(0, 10);

      if (query.fromDate && reportDateStr < query.fromDate) {
        return false;
      }
      if (query.toDate && reportDateStr > query.toDate) {
        return false;
      }
      if (query.search) {
        const needle = query.search.toLowerCase();
        const haystack = [
          doc.title,
          doc.hospitalOrLabName,
          doc.doctorName,
          doc.notes,
          doc.partnerDisplayName,
          doc.category,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(needle)) {
          return false;
        }
      }
      return true;
    });

    const allShares = await prisma.medicalDocumentShare.findMany({
      where: { patientUserId },
      orderBy: { createdAt: 'desc' },
    });

    const sharesByDocId = new Map<string, Record<string, any>[]>();
    for (const share of allShares) {
      const list = sharesByDocId.get(share.documentId) ?? [];
      list.push(share);
      sharesByDocId.set(share.documentId, list);
    }

    const storageStatus = await this.storageProvider.getConnectionStatus();

    const items = filteredDocs.map((doc) =>
      this.formatDocumentResponse(
        doc,
        sharesByDocId.get(doc.id) ?? [],
        [],
        doc.marketplaceBookingId
          ? sampleByBookingId.get(doc.marketplaceBookingId) ?? null
          : null
      )
    );

    return {
      patientId: patient.patientId,
      storageReady: storageStatus.isReadyForUploads,
      storageStatus: storageStatus.status,
      totalCount: items.length,
      patientUploadedCount: items.filter(
        (d) => d.sourceType === MedicalDocumentSourceType.PATIENT_UPLOADED
      ).length,
      labReportCount: items.filter(
        (d) => d.sourceType === MedicalDocumentSourceType.LAB_PARTNER_UPLOADED
      ).length,
      sampleTrackings: patientSampleRows
        .map((sample) => this.formatSampleTrackingResponse(sample))
        .filter(Boolean),
      items,
    };
  }

  async uploadPatientMedicalRecord(
    patientUserId: string,
    role: UserRole,
    rawBody: unknown,
    trace?: RequestTraceContext
  ) {
    this.assertNotFinanceAdmin(role);
    const patient = await this.resolvePatientRecordForUser(patientUserId);
    const input = parseOrThrowMedicalValidation(
      uploadPatientMedicalRecordSchema,
      rawBody
    );

    await this.ensureCareRecordConsent(
      patientUserId,
      patient.id,
      input.grantCareRecordConsent,
      trace
    );

    const safeFileName = sanitizeMedicalFileName(input.fileName, input.mimeType);
    const { fileBuffer, fileSizeBytes, checksumSha256 } =
      decodeAndVerifyMedicalFileBytes(input.fileContentBase64, input.mimeType);

    const parsedReportDate = new Date(input.reportDate);
    if (Number.isNaN(parsedReportDate.getTime())) {
      throw new AppError(
        ErrorCodes.VALIDATION_ERROR,
        'Invalid reportDate value.',
        422
      );
    }

    const documentId = crypto.randomUUID();

    // Upload to Private Google Drive folder using strictly opaque patient.id (UUID)
    const uploadResult = await this.storageProvider.uploadPatientDocument({
      opaquePatientUuid: patient.id,
      documentId,
      safeFileName,
      mimeType: input.mimeType,
      fileBuffer,
      checksumSha256,
    });

    const createdDoc = await prisma.medicalDocument.create({
      data: {
        id: documentId,
        patientId: patient.id,
        patientUserId,
        uploadedByUserId: patientUserId,
        uploadedByRole: role,
        sourceType: MedicalDocumentSourceType.PATIENT_UPLOADED,
        marketplaceBookingId: null,
        partnerProfileId: null,
        partnerDisplayName: null,
        title: input.title,
        category: input.category,
        hospitalOrLabName: input.hospitalOrLabName ?? null,
        doctorName: input.doctorName ?? null,
        reportDate: parsedReportDate,
        notes: input.notes ?? null,
        originalFileName: input.fileName.slice(0, 200),
        safeFileName,
        mimeType: input.mimeType,
        fileSizeBytes,
        checksumSha256,
        storageProvider: uploadResult.storageProvider,
        driveFileId: uploadResult.driveFileId,
        driveFolderId: uploadResult.driveFolderId,
        status: MedicalDocumentStatus.ACTIVE,
      },
    });

    await prisma.medicalDocumentAccessLog.create({
      data: {
        documentId: createdDoc.id,
        shareId: null,
        accessorUserId: patientUserId,
        accessorRole: role,
        accessorName: patient.fullName,
        actionType: 'PATIENT_UPLOADED',
        ipAddress: trace?.ipAddress ?? null,
        userAgent: trace?.userAgent ?? null,
      },
    });

    await auditService.record({
      actorId: patientUserId,
      action: AuditAction.MEDICAL_RECORD_UPLOADED,
      resourceType: 'MedicalDocument',
      resourceId: createdDoc.id,
      ipAddress: trace?.ipAddress,
      userAgent: trace?.userAgent,
      details: {
        category: createdDoc.category,
        sourceType: createdDoc.sourceType,
        mimeType: createdDoc.mimeType,
        fileSizeBytes: createdDoc.fileSizeBytes,
        checksumSha256: createdDoc.checksumSha256,
      },
    });

    return this.formatDocumentResponse(createdDoc, [], []);
  }

  async getPatientMedicalRecordDetail(
    patientUserId: string,
    role: UserRole,
    documentId: string,
    trace?: RequestTraceContext
  ) {
    this.assertNotFinanceAdmin(role);
    const doc = await prisma.medicalDocument.findUnique({
      where: { id: documentId },
    });

    if (!doc || doc.status !== MedicalDocumentStatus.ACTIVE) {
      throw new AppError(
        ErrorCodes.RESOURCE_NOT_FOUND,
        'Medical document not found.',
        404
      );
    }

    if (doc.patientUserId !== patientUserId) {
      await auditService.record({
        actorId: patientUserId,
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
        resourceType: 'MedicalDocument',
        resourceId: documentId,
        ipAddress: trace?.ipAddress,
        userAgent: trace?.userAgent,
        details: {
          reason: 'Cross-patient medical record detail access blocked',
        },
      });
      throw new AppError(
        ErrorCodes.INSUFFICIENT_PERMISSIONS,
        'You are not authorized to access another patient’s medical record.',
        403
      );
    }

    const shares = await prisma.medicalDocumentShare.findMany({
      where: { documentId: doc.id },
      orderBy: { createdAt: 'desc' },
    });

    const accessLogs = await prisma.medicalDocumentAccessLog.findMany({
      where: { documentId: doc.id },
      orderBy: { createdAt: 'desc' },
    });

    return this.formatDocumentResponse(doc, shares, accessLogs);
  }

  async downloadPatientMedicalRecord(
    patientUserId: string,
    role: UserRole,
    documentId: string,
    trace?: RequestTraceContext
  ): Promise<{
    document: Record<string, any>;
    fileBuffer: Buffer;
    safeFileName: string;
    mimeType: string;
    checksumSha256: string;
  }> {
    this.assertNotFinanceAdmin(role);
    const doc = await prisma.medicalDocument.findUnique({
      where: { id: documentId },
    });

    if (!doc || doc.status !== MedicalDocumentStatus.ACTIVE) {
      throw new AppError(
        ErrorCodes.RESOURCE_NOT_FOUND,
        'Medical document not found.',
        404
      );
    }

    if (doc.patientUserId !== patientUserId) {
      await auditService.record({
        actorId: patientUserId,
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
        resourceType: 'MedicalDocument',
        resourceId: documentId,
        ipAddress: trace?.ipAddress,
        userAgent: trace?.userAgent,
        details: {
          reason: 'Cross-patient medical record download blocked',
        },
      });
      throw new AppError(
        ErrorCodes.INSUFFICIENT_PERMISSIONS,
        'You are not authorized to download another patient’s medical record.',
        403
      );
    }

    const downloaded = await this.storageProvider.downloadPatientDocument({
      driveFileId: doc.driveFileId,
    });

    await prisma.medicalDocumentAccessLog.create({
      data: {
        documentId: doc.id,
        shareId: null,
        accessorUserId: patientUserId,
        accessorRole: role,
        accessorName: 'Patient Owner',
        actionType: 'PATIENT_DOWNLOADED',
        ipAddress: trace?.ipAddress ?? null,
        userAgent: trace?.userAgent ?? null,
      },
    });

    await auditService.record({
      actorId: patientUserId,
      action: AuditAction.MEDICAL_RECORD_DOWNLOADED,
      resourceType: 'MedicalDocument',
      resourceId: doc.id,
      ipAddress: trace?.ipAddress,
      userAgent: trace?.userAgent,
      details: {
        accessorRole: role,
        sourceType: doc.sourceType,
      },
    });

    return {
      document: this.formatDocumentResponse(doc),
      fileBuffer: downloaded.fileBuffer,
      safeFileName: doc.safeFileName,
      mimeType: doc.mimeType,
      checksumSha256: doc.checksumSha256,
    };
  }

  async deletePatientMedicalRecord(
    patientUserId: string,
    role: UserRole,
    documentId: string,
    trace?: RequestTraceContext
  ) {
    this.assertNotFinanceAdmin(role);
    const doc = await prisma.medicalDocument.findUnique({
      where: { id: documentId },
    });

    if (!doc || doc.status !== MedicalDocumentStatus.ACTIVE) {
      throw new AppError(
        ErrorCodes.RESOURCE_NOT_FOUND,
        'Medical document not found.',
        404
      );
    }

    if (doc.patientUserId !== patientUserId) {
      await auditService.record({
        actorId: patientUserId,
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
        resourceType: 'MedicalDocument',
        resourceId: documentId,
        ipAddress: trace?.ipAddress,
        userAgent: trace?.userAgent,
        details: {
          reason: 'Cross-patient medical record deletion blocked',
        },
      });
      throw new AppError(
        ErrorCodes.INSUFFICIENT_PERMISSIONS,
        'You are not authorized to delete another patient’s medical record.',
        403
      );
    }

    if (doc.sourceType !== MedicalDocumentSourceType.PATIENT_UPLOADED) {
      throw new AppError(
        ErrorCodes.INSUFFICIENT_PERMISSIONS,
        'Verified laboratory clinical reports are part of your permanent clinical audit record and cannot be deleted directly. You may revoke any doctor sharing permissions at any time.',
        403
      );
    }

    // Delete file from private Google Drive storage
    await this.storageProvider.deletePatientDocument({
      driveFileId: doc.driveFileId,
    });

    const now = new Date();

    // Immediately revoke any active shares for this document
    await prisma.medicalDocumentShare.updateMany({
      where: {
        documentId: doc.id,
        revokedAt: null,
      },
      data: {
        revokedAt: now,
        revokedByUserId: patientUserId,
      },
    });

    const updated = await prisma.medicalDocument.update({
      where: { id: doc.id },
      data: {
        status: MedicalDocumentStatus.DELETED,
        deletedAt: now,
        deletedByUserId: patientUserId,
      },
    });

    await prisma.medicalDocumentAccessLog.create({
      data: {
        documentId: doc.id,
        shareId: null,
        accessorUserId: patientUserId,
        accessorRole: role,
        accessorName: 'Patient Owner',
        actionType: 'PATIENT_DELETED',
        ipAddress: trace?.ipAddress ?? null,
        userAgent: trace?.userAgent ?? null,
      },
    });

    await auditService.record({
      actorId: patientUserId,
      action: AuditAction.MEDICAL_RECORD_DELETED,
      resourceType: 'MedicalDocument',
      resourceId: doc.id,
      ipAddress: trace?.ipAddress,
      userAgent: trace?.userAgent,
      details: {
        category: doc.category,
        safeFileName: doc.safeFileName,
      },
    });

    return {
      id: updated.id,
      status: updated.status,
      deletedAt: now.toISOString(),
    };
  }

  // ==========================================================================
  // 2. PATIENT-CONSENTED SHARING & REVOCATION
  // ==========================================================================

  async listVerifiedHealthcareProvidersForSharing(
    patientUserId: string,
    role: UserRole
  ) {
    this.assertNotFinanceAdmin(role);
    await this.resolvePatientRecordForUser(patientUserId);

    const verifiedPartners = await prisma.partnerProfile.findMany({
      where: {
        verificationStatus: PartnerVerificationStatus.VERIFIED_APPROVED,
      },
      orderBy: { displayName: 'asc' },
    });

    return {
      items: verifiedPartners
        .filter((p) => ELIGIBLE_MEDICAL_RECORD_SHARE_CATEGORIES.has(p.partnerCategory))
        .map((p) => ({
          partnerProfileId: p.id,
          userId: p.userId,
          displayName: p.displayName,
          partnerCategory: p.partnerCategory,
          qualificationSummary: p.qualificationSummary,
          serviceCity: p.serviceCity,
          licenseAuthority: p.licenseAuthority,
          licenseNumberMasked: p.licenseNumberMasked,
        })),
    };
  }

  async shareMedicalDocumentWithProvider(
    patientUserId: string,
    role: UserRole,
    documentId: string,
    rawBody: unknown,
    trace?: RequestTraceContext
  ) {
    this.assertNotFinanceAdmin(role);
    const patient = await this.resolvePatientRecordForUser(patientUserId);
    const input = parseOrThrowMedicalValidation(
      createMedicalDocumentShareSchema,
      rawBody
    );

    const consent = await this.ensureCareRecordConsent(
      patientUserId,
      patient.id,
      false,
      trace
    );

    const doc = await prisma.medicalDocument.findUnique({
      where: { id: documentId },
    });

    if (!doc || doc.status !== MedicalDocumentStatus.ACTIVE) {
      throw new AppError(
        ErrorCodes.RESOURCE_NOT_FOUND,
        'Medical document not found.',
        404
      );
    }

    if (doc.patientUserId !== patientUserId) {
      await auditService.record({
        actorId: patientUserId,
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
        resourceType: 'MedicalDocument',
        resourceId: documentId,
        ipAddress: trace?.ipAddress,
        userAgent: trace?.userAgent,
        details: {
          reason: 'Cross-patient medical record sharing blocked',
        },
      });
      throw new AppError(
        ErrorCodes.INSUFFICIENT_PERMISSIONS,
        'You can only share medical documents belonging to your own account.',
        403
      );
    }

    const recipientPartner = await prisma.partnerProfile.findUnique({
      where: { id: input.recipientPartnerProfileId },
    });

    if (
      !recipientPartner ||
      recipientPartner.verificationStatus !==
        PartnerVerificationStatus.VERIFIED_APPROVED
    ) {
      throw new AppError(
        ErrorCodes.VALIDATION_ERROR,
        'Selected recipient must be an active VERIFIED_APPROVED AYUVDWAR healthcare provider.',
        422
      );
    }

    if (!ELIGIBLE_MEDICAL_RECORD_SHARE_CATEGORIES.has(recipientPartner.partnerCategory)) {
      throw new AppError(
        ErrorCodes.VALIDATION_ERROR,
        'Selected recipient is not an eligible healthcare provider for medical-record sharing.',
        422
      );
    }

    const expiresAt = new Date(
      Date.now() + (input.expiresInHours ?? 72) * 60 * 60 * 1000
    );

    const share = await prisma.medicalDocumentShare.create({
      data: {
        documentId: doc.id,
        patientId: patient.id,
        patientUserId,
        recipientUserId: recipientPartner.userId,
        recipientPartnerProfileId: recipientPartner.id,
        recipientDisplayName: recipientPartner.displayName,
        recipientCategory: recipientPartner.partnerCategory,
        purpose: input.purpose,
        consentId: consent.id,
        consentVersion: consent.consentVersion || '1.0',
        expiresAt,
        revokedAt: null,
        revokedByUserId: null,
        accessCount: 0,
      },
    });

    await prisma.medicalDocumentAccessLog.create({
      data: {
        documentId: doc.id,
        shareId: share.id,
        accessorUserId: patientUserId,
        accessorRole: role,
        accessorName: patient.fullName,
        actionType: `SHARED_WITH_${recipientPartner.displayName}`,
        ipAddress: trace?.ipAddress ?? null,
        userAgent: trace?.userAgent ?? null,
      },
    });

    await auditService.record({
      actorId: patientUserId,
      action: AuditAction.MEDICAL_RECORD_SHARED,
      resourceType: 'MedicalDocumentShare',
      resourceId: share.id,
      ipAddress: trace?.ipAddress,
      userAgent: trace?.userAgent,
      details: {
        documentId: doc.id,
        recipientPartnerProfileId: recipientPartner.id,
        recipientUserId: recipientPartner.userId,
        purpose: input.purpose,
        expiresAt: expiresAt.toISOString(),
      },
    });

    return {
      id: share.id,
      documentId: share.documentId,
      recipientPartnerProfileId: share.recipientPartnerProfileId,
      recipientDisplayName: share.recipientDisplayName,
      recipientCategory: share.recipientCategory,
      purpose: share.purpose,
      status: 'ACTIVE',
      expiresAt: expiresAt.toISOString(),
      createdAt:
        share.createdAt instanceof Date
          ? share.createdAt.toISOString()
          : String(share.createdAt),
    };
  }

  async listPatientSharesAndAccessHistory(
    patientUserId: string,
    role: UserRole
  ) {
    this.assertNotFinanceAdmin(role);
    await this.resolvePatientRecordForUser(patientUserId);

    const shares = await prisma.medicalDocumentShare.findMany({
      where: { patientUserId },
      orderBy: { createdAt: 'desc' },
    });

    const docs = await prisma.medicalDocument.findMany({
      where: { patientUserId },
    });
    const docById = new Map(docs.map((d) => [d.id, d]));

    const accessLogs = await prisma.medicalDocumentAccessLog.findMany({
      where: {
        documentId: { in: docs.map((doc) => doc.id) },
      },
      orderBy: { createdAt: 'desc' },
    });

    const nowMs = Date.now();
    return {
      shares: shares.map((s) => {
        const doc = docById.get(s.documentId);
        const expMs =
          s.expiresAt instanceof Date
            ? s.expiresAt.getTime()
            : new Date(s.expiresAt).getTime();
        const isRevoked = Boolean(s.revokedAt);
        const isExpired = !isRevoked && expMs <= nowMs;
        return {
          id: s.id,
          documentId: s.documentId,
          documentTitle: doc?.title ?? 'Medical Document',
          documentCategory: doc?.category ?? 'OTHER',
          recipientPartnerProfileId: s.recipientPartnerProfileId,
          recipientDisplayName: s.recipientDisplayName,
          recipientCategory: s.recipientCategory,
          purpose: s.purpose,
          status: isRevoked ? 'REVOKED' : isExpired ? 'EXPIRED' : 'ACTIVE',
          expiresAt:
            s.expiresAt instanceof Date
              ? s.expiresAt.toISOString()
              : String(s.expiresAt),
          revokedAt:
            s.revokedAt instanceof Date
              ? s.revokedAt.toISOString()
              : s.revokedAt ?? null,
          accessCount: Number(s.accessCount ?? 0),
          lastAccessedAt:
            s.lastAccessedAt instanceof Date
              ? s.lastAccessedAt.toISOString()
              : s.lastAccessedAt ?? null,
          createdAt:
            s.createdAt instanceof Date
              ? s.createdAt.toISOString()
              : String(s.createdAt),
        };
      }),
      accessLogs: accessLogs.map((log) => {
        const doc = docById.get(log.documentId);
        return {
          id: log.id,
          documentId: log.documentId,
          documentTitle: doc?.title ?? 'Medical Document',
          shareId: log.shareId ?? null,
          accessorUserId: log.accessorUserId,
          accessorRole: log.accessorRole,
          accessorName: log.accessorName ?? null,
          actionType: log.actionType,
          createdAt:
            log.createdAt instanceof Date
              ? log.createdAt.toISOString()
              : String(log.createdAt),
        };
      }),
    };
  }

  async revokeMedicalDocumentShare(
    patientUserId: string,
    role: UserRole,
    shareId: string,
    trace?: RequestTraceContext
  ) {
    this.assertNotFinanceAdmin(role);
    const share = await prisma.medicalDocumentShare.findUnique({
      where: { id: shareId },
    });

    if (!share) {
      throw new AppError(
        ErrorCodes.RESOURCE_NOT_FOUND,
        'Medical document share permission not found.',
        404
      );
    }

    if (share.patientUserId !== patientUserId) {
      await auditService.record({
        actorId: patientUserId,
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
        resourceType: 'MedicalDocumentShare',
        resourceId: shareId,
        ipAddress: trace?.ipAddress,
        userAgent: trace?.userAgent,
        details: {
          reason: 'Cross-patient share revocation attempt blocked',
        },
      });
      throw new AppError(
        ErrorCodes.INSUFFICIENT_PERMISSIONS,
        'You are not authorized to revoke another patient’s shared document permission.',
        403
      );
    }

    if (share.revokedAt) {
      return {
        id: share.id,
        status: 'REVOKED',
        revokedAt:
          share.revokedAt instanceof Date
            ? share.revokedAt.toISOString()
            : String(share.revokedAt),
      };
    }

    const now = new Date();
    const updated = await prisma.medicalDocumentShare.update({
      where: { id: share.id },
      data: {
        revokedAt: now,
        revokedByUserId: patientUserId,
      },
    });

    await prisma.medicalDocumentAccessLog.create({
      data: {
        documentId: share.documentId,
        shareId: share.id,
        accessorUserId: patientUserId,
        accessorRole: role,
        accessorName: 'Patient Owner',
        actionType: `SHARE_REVOKED_FOR_${share.recipientDisplayName}`,
        ipAddress: trace?.ipAddress ?? null,
        userAgent: trace?.userAgent ?? null,
      },
    });

    await auditService.record({
      actorId: patientUserId,
      action: AuditAction.MEDICAL_RECORD_SHARE_REVOKED,
      resourceType: 'MedicalDocumentShare',
      resourceId: share.id,
      ipAddress: trace?.ipAddress,
      userAgent: trace?.userAgent,
      details: {
        documentId: share.documentId,
        recipientPartnerProfileId: share.recipientPartnerProfileId,
      },
    });

    return {
      id: updated.id,
      documentId: updated.documentId,
      status: 'REVOKED',
      revokedAt: now.toISOString(),
    };
  }

  // ==========================================================================
  // 3. AUTHORIZED LABORATORY PARTNER REPORT WORKFLOW
  // ==========================================================================

  private async resolveVerifiedLabPartnerProfile(userId: string) {
    const profile = await prisma.partnerProfile.findUnique({
      where: { userId },
    });

    if (!profile) {
      throw new AppError(
        ErrorCodes.INSUFFICIENT_PERMISSIONS,
        'Only registered and verified laboratory partners can access laboratory report upload workflows.',
        403
      );
    }

    if (profile.partnerCategory !== PartnerCategory.LABORATORY) {
      throw new AppError(
        ErrorCodes.INSUFFICIENT_PERMISSIONS,
        `Partner category ${profile.partnerCategory} is not authorized to upload pathology lab reports. Only LABORATORY partners are permitted.`,
        403
      );
    }

    if (
      profile.verificationStatus !== PartnerVerificationStatus.VERIFIED_APPROVED
    ) {
      throw new AppError(
        ErrorCodes.INSUFFICIENT_PERMISSIONS,
        `Laboratory partner profile status is ${profile.verificationStatus}. Admin KYC approval (VERIFIED_APPROVED) is required before uploading patient lab reports.`,
        403
      );
    }

    return profile;
  }

  async listLabPartnerEligibleBookings(
    userId: string,
    role: UserRole,
    rawQuery?: unknown
  ) {
    this.assertNotFinanceAdmin(role);
    const labProfile = await this.resolveVerifiedLabPartnerProfile(userId);
    const query = parseOrThrowMedicalValidation(
      listLabPartnerDashboardQuerySchema,
      rawQuery ?? {}
    );

    // Wave 1 (max 3 concurrent DB queries)
    const [bookings, uploadedReports, sampleRows] = await Promise.all([
      prisma.marketplaceBooking.findMany({
        where: {
          partnerProfileId: labProfile.id,
        },
        orderBy: { startDateTime: 'desc' },
      }),
      prisma.medicalDocument.findMany({
        where: {
          partnerProfileId: labProfile.id,
          status: MedicalDocumentStatus.ACTIVE,
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.labSampleTracking.findMany({
        where: {
          partnerProfileId: labProfile.id,
        },
        orderBy: { updatedAt: 'desc' },
      }),
    ]);

    const eligibleBookings = bookings.filter((b) =>
      ELIGIBLE_LAB_REPORT_BOOKING_STATUSES.has(b.bookingStatus)
    );

    const uniquePatientIds = Array.from(
      new Set(eligibleBookings.map((b) => String(b.patientId)).filter(Boolean))
    );
    const uniqueServiceIds = Array.from(
      new Set(eligibleBookings.map((b) => String(b.serviceCatalogId)).filter(Boolean))
    );

    // Wave 2: Batch-fetch linked patients & service catalog items (zero N+1 inside loop)
    const patientsList: Array<Record<string, any>> = [];
    for (let offset = 0; offset < uniquePatientIds.length; offset += 25) {
      const batch = uniquePatientIds.slice(offset, offset + 25);
      const batchPatients = await Promise.all(batch.map((patientId) =>
        prisma.patient.findUnique({ where: { id: patientId }, include: { user: true } })
      ));
      patientsList.push(...batchPatients.filter(Boolean) as Array<Record<string, any>>);
    }
    const servicesList = uniqueServiceIds.length > 0
      ? await prisma.partnerServiceCatalog.findMany({ where: { id: { in: uniqueServiceIds } } })
      : [];

    const patientById = new Map<string, Record<string, any>>(
      patientsList.filter(Boolean).map((p: Record<string, any>) => [String(p.id), p])
    );
    const serviceById = new Map<string, Record<string, any>>(
      servicesList.map((s: Record<string, any>) => [String(s.id), s])
    );

    const sampleByBookingId = new Map<string, Record<string, any>>();
    for (const row of sampleRows) {
      sampleByBookingId.set(row.marketplaceBookingId, row);
    }

    const reportsByBookingId = new Map<string, Record<string, any>[]>();
    for (const rep of uploadedReports) {
      if (rep.marketplaceBookingId) {
        const list = reportsByBookingId.get(rep.marketplaceBookingId) ?? [];
        list.push(rep);
        reportsByBookingId.set(rep.marketplaceBookingId, list);
      }
    }

    const allItems = [];
    for (const booking of eligibleBookings) {
      const patient = patientById.get(String(booking.patientId));
      const service = serviceById.get(String(booking.serviceCatalogId));
      const bookingReports = reportsByBookingId.get(booking.id) ?? [];
      const sampleRow = sampleByBookingId.get(booking.id) ?? null;
      const formattedSample = this.formatSampleTrackingResponse(sampleRow);

      allItems.push({
        bookingId: booking.id,
        marketplaceBookingId: booking.id,
        bookingReference: `LAB-${booking.id.slice(0, 8).toUpperCase()}`,
        bookingStatus: booking.bookingStatus,
        deliveryMode: booking.deliveryMode,
        startDateTime:
          booking.startDateTime instanceof Date
            ? booking.startDateTime.toISOString()
            : String(booking.startDateTime),
        endDateTime:
          booking.endDateTime instanceof Date
            ? booking.endDateTime.toISOString()
            : booking.endDateTime
              ? String(booking.endDateTime)
              : null,
        patientId: booking.patientId,
        patientInternalId: booking.patientId,
        patientUserId: patient?.userId ?? booking.bookedByUserId,
        patientCode: patient?.patientId ?? 'PATIENT',
        patientFullName: patient?.fullName ?? 'Patient',
        patientMobile: patient?.user?.mobile ?? null,
        patientCity: booking.serviceCity ?? patient?.city ?? labProfile.serviceCity,
        patientPincode: booking.servicePincode ?? patient?.pincode ?? labProfile.servicePincode,
        serviceAddressLine: booking.serviceAddressLine ?? patient?.addressLine1 ?? null,
        partnerProfileId: labProfile.id,
        labPartnerProfileId: labProfile.id,
        labId: labProfile.id,
        serviceCatalogId: booking.serviceCatalogId,
        serviceTitle: service?.title ?? 'Laboratory Diagnostic Test',
        serviceCode: service?.serviceCode ?? 'LAB',
        testCode: service?.serviceCode ?? 'LAB',
        grossTotalAmountPaise: Number(booking.grossTotalAmountPaise ?? 0),
        partnerNetPayablePaise: Number(booking.partnerNetPayablePaise ?? 0),
        sampleTracking: formattedSample,
        sampleStatus:
          formattedSample?.status ??
          (bookingReports.length > 0 ? 'REPORT_READY' : 'PENDING_COLLECTION'),
        sampleBarcode: formattedSample?.sampleBarcode ?? null,
        sampleType: formattedSample?.sampleType ?? null,
        uploadedReportCount: bookingReports.length,
        uploadedReports: bookingReports.map((r) => ({
          id: r.id,
          patientId: r.patientId,
          patientUserId: r.patientUserId,
          bookingId: r.marketplaceBookingId,
          marketplaceBookingId: r.marketplaceBookingId,
          partnerProfileId: r.partnerProfileId,
          labPartnerProfileId: r.partnerProfileId,
          labId: r.partnerProfileId,
          serviceCatalogId: booking.serviceCatalogId,
          testCode: service?.serviceCode ?? null,
          title: r.title,
          category: r.category,
          doctorName: r.doctorName ?? null,
          safeFileName: r.safeFileName,
          mimeType: r.mimeType,
          fileSizeBytes: Number(r.fileSizeBytes ?? 0),
          checksumSha256: r.checksumSha256,
          reportDate:
            r.reportDate instanceof Date
              ? r.reportDate.toISOString().slice(0, 10)
              : String(r.reportDate).slice(0, 10),
          createdAt:
            r.createdAt instanceof Date
              ? r.createdAt.toISOString()
              : String(r.createdAt),
        })),
      });
    }

    // Apply optional filters (bookingStatus, sampleStatus, search)
    const filteredItems = allItems.filter((item) => {
      if (query.bookingStatus && query.bookingStatus !== 'ALL') {
        if (query.bookingStatus === 'COMPLETED_GROUP') {
          if (
            item.bookingStatus !==
              MarketplaceBookingStatus.SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION &&
            item.bookingStatus !== MarketplaceBookingStatus.COMPLETED
          ) {
            return false;
          }
        } else if (item.bookingStatus !== query.bookingStatus) {
          return false;
        }
      }
      if (query.sampleStatus) {
        if (item.sampleStatus !== query.sampleStatus) {
          return false;
        }
      }
      if (query.search) {
        const needle = query.search.toLowerCase();
        const haystack = [
          item.bookingId,
          item.bookingReference,
          item.patientCode,
          item.patientFullName,
          item.sampleBarcode,
          item.serviceTitle,
          item.serviceCode,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(needle)) {
          return false;
        }
      }
      return true;
    });

    // Compute operational dashboard statistics across all eligible lab bookings
    const newConfirmedCount = allItems.filter(
      (i) => i.bookingStatus === MarketplaceBookingStatus.CONFIRMED
    ).length;
    const acceptedCount = allItems.filter(
      (i) => i.bookingStatus === MarketplaceBookingStatus.PARTNER_ACCEPTED
    ).length;
    const inProgressCount = allItems.filter(
      (i) => i.bookingStatus === MarketplaceBookingStatus.IN_PROGRESS
    ).length;
    const completedCount = allItems.filter(
      (i) =>
        i.bookingStatus ===
          MarketplaceBookingStatus.SERVICE_COMPLETED_PENDING_PATIENT_CONFIRMATION ||
        i.bookingStatus === MarketplaceBookingStatus.COMPLETED
    ).length;

    const samplesInProcessingCount = allItems.filter(
      (i) =>
        i.sampleStatus === 'SAMPLE_COLLECTED' ||
        i.sampleStatus === 'RECEIVED_AT_LAB' ||
        i.sampleStatus === 'PROCESSING'
    ).length;
    const reportsReadyCount = allItems.filter(
      (i) => i.sampleStatus === 'REPORT_READY' || i.uploadedReportCount > 0
    ).length;
    const recollectionOrRejectedCount = allItems.filter(
      (i) =>
        i.sampleStatus === 'RECOLLECTION_REQUIRED' ||
        i.sampleStatus === 'REJECTED'
    ).length;

    // Wave 3: Fetch partner earnings & UPI VPA payout summary (3 concurrent DB queries)
    const [settlements, payoutAccounts, payoutRequests] = await Promise.all([
      prisma.partnerSettlementLedger.findMany({
        where: { partnerProfileId: labProfile.id },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.partnerPayoutAccount.findMany({
        where: { partnerProfileId: labProfile.id },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.partnerPayoutRequest.findMany({
        where: { partnerProfileId: labProfile.id },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const totalBookingNetPayablePaise = allItems.reduce(
      (acc, i) => acc + Number(i.partnerNetPayablePaise || 0),
      0
    );
    const settledPaidPaise = settlements
      .filter((s) => s.settlementStatus === 'SETTLED_PAID')
      .reduce((acc, s) => acc + Number(s.finalPayableAmountPaise ?? s.partnerNetPayablePaise ?? 0), 0);
    const eligibleForPayoutPaise = settlements
      .filter((s) => s.settlementStatus === 'ELIGIBLE_FOR_PAYOUT')
      .reduce((acc, s) => acc + Number(s.finalPayableAmountPaise ?? s.partnerNetPayablePaise ?? 0), 0);

    const upiPayoutAccounts = payoutAccounts
      .filter((a) => a.payoutMethod === 'UPI_VPA')
      .map((a) => ({
        id: a.id,
        beneficiaryName: a.beneficiaryName,
        payoutMethod: a.payoutMethod,
        upiVpaMasked:
          a.maskedDestination ?? a.upiVpaMasked ?? a.accountDestinationMasked ?? 'UPI-VPA',
        verificationStatus: a.verificationStatus,
        isPrimary: Boolean(a.isPrimary ?? a.isActive),
      }));

    return {
      labPartnerProfileId: labProfile.id,
      labDisplayName: labProfile.displayName,
      serviceCity: labProfile.serviceCity,
      verificationStatus: labProfile.verificationStatus,
      summary: {
        totalBookings: allItems.length,
        newConfirmedCount,
        newBookingsCount: newConfirmedCount,
        acceptedCount,
        acceptedBookingsCount: acceptedCount,
        inProgressCount,
        inProgressBookingsCount: inProgressCount,
        completedCount,
        completedBookingsCount: completedCount,
        samplesInProcessingCount,
        reportsReadyCount,
        recollectionOrRejectedCount,
        totalReportsUploaded: uploadedReports.length,
      },
      payoutSummary: {
        payoutMode: 'UPI_VPA_ONLY',
        payoutModePolicy: 'UPI_VPA_ONLY',
        verifiedUpiVpaMasked: upiPayoutAccounts[0]?.upiVpaMasked ?? null,
        hasVerifiedUpiAccount: upiPayoutAccounts.some(
          (a) => a.verificationStatus === 'VERIFIED'
        ),
        totalBookingNetPayablePaise,
        totalEarnedNetPaise: totalBookingNetPayablePaise,
        settledPaidPaise,
        totalPaidOutNetPaise: settledPaidPaise,
        eligibleForPayoutPaise,
        pendingPayoutNetPaise: eligibleForPayoutPaise,
        upiPayoutAccounts,
        recentPayoutRequests: payoutRequests.slice(0, 10).map((pr) => ({
          id: pr.id,
          requestedAmountPaise: Number(
            pr.totalNetPayablePaise ?? pr.grossEligiblePayablePaise ?? pr.requestedAmountPaise ?? 0
          ),
          payoutStatus: pr.payoutStatus,
          bankReferenceUtr: pr.bankReferenceUtr ?? null,
          createdAt:
            pr.createdAt instanceof Date
              ? pr.createdAt.toISOString()
              : String(pr.createdAt),
        })),
      },
      items: filteredItems,
    };
  }

  async updateLabSampleStatus(
    userId: string,
    role: UserRole,
    bookingId: string,
    rawBody: unknown,
    trace?: RequestTraceContext
  ) {
    this.assertNotFinanceAdmin(role);
    const labProfile = await this.resolveVerifiedLabPartnerProfile(userId);
    const input = parseOrThrowMedicalValidation(updateLabSampleStatusSchema, rawBody);

    const booking = await prisma.marketplaceBooking.findUnique({ where: { id: bookingId } });
    if (!booking) {
      throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, 'Referenced laboratory booking was not found.', 404);
    }
    if (booking.partnerProfileId !== labProfile.id) {
      await auditService.record({
        actorId: userId,
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
        resourceType: 'MarketplaceBooking',
        resourceId: bookingId,
        ipAddress: trace?.ipAddress,
        userAgent: trace?.userAgent,
        details: {
          reason: 'Cross-laboratory sample status update attempt blocked',
          attemptingPartnerProfileId: labProfile.id,
        },
      });
      throw new AppError(
        ErrorCodes.INSUFFICIENT_PERMISSIONS,
        'You can only update sample status for bookings assigned to your own verified laboratory.',
        403
      );
    }
    if (!ELIGIBLE_LAB_REPORT_BOOKING_STATUSES.has(booking.bookingStatus)) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, 'This booking is not eligible for sample tracking.', 422);
    }

    const patient = await prisma.patient.findUnique({ where: { id: booking.patientId } });
    if (!patient) {
      throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, 'Patient record associated with this booking was not found.', 404);
    }

    const normalizedBarcode = input.sampleBarcode.trim().toUpperCase();
    const [existingBarcodeRow, existingSample] = await Promise.all([
      prisma.labSampleTracking.findUnique({ where: { sampleBarcode: normalizedBarcode } }),
      prisma.labSampleTracking.findUnique({ where: { marketplaceBookingId: booking.id } }),
    ]);
    if (existingBarcodeRow && existingBarcodeRow.marketplaceBookingId !== booking.id) {
      throw new AppError(
        ErrorCodes.CONFLICT,
        'This sample barcode is already assigned to another booking. Every sample must have a unique barcode.',
        409
      );
    }

    const allowedNext: Record<string, string[]> = {
      SAMPLE_COLLECTED: ['RECEIVED_AT_LAB', 'RECOLLECTION_REQUIRED', 'REJECTED'],
      RECEIVED_AT_LAB: ['PROCESSING', 'RECOLLECTION_REQUIRED', 'REJECTED'],
      PROCESSING: ['REPORT_READY', 'RECOLLECTION_REQUIRED', 'REJECTED'],
      RECOLLECTION_REQUIRED: ['SAMPLE_COLLECTED', 'REJECTED'],
      REPORT_READY: [],
      REJECTED: [],
    };
    if (
      !existingSample &&
      !['SAMPLE_COLLECTED', 'RECOLLECTION_REQUIRED', 'REJECTED'].includes(input.status)
    ) {
      throw new AppError(
        ErrorCodes.CONFLICT,
        'A new sample must be recorded as collected, recollection-required, or rejected with a clinical reason.',
        409
      );
    }
    if (existingSample && !allowedNext[String(existingSample.status)]?.includes(input.status)) {
      throw new AppError(
        ErrorCodes.CONFLICT,
        `Invalid sample status transition from ${existingSample.status} to ${input.status}.`,
        409
      );
    }
    if (
      existingSample?.status === 'RECOLLECTION_REQUIRED' &&
      input.status === 'SAMPLE_COLLECTED' &&
      normalizedBarcode === existingSample.sampleBarcode
    ) {
      throw new AppError(
        ErrorCodes.CONFLICT,
        'A recollected sample must use a new barcode.',
        409
      );
    }
    if (input.status === 'REPORT_READY') {
      const activeReport = await prisma.medicalDocument.findFirst({
        where: {
          marketplaceBookingId: booking.id,
          partnerProfileId: labProfile.id,
          sourceType: MedicalDocumentSourceType.LAB_PARTNER_UPLOADED,
          status: MedicalDocumentStatus.ACTIVE,
        },
      });
      if (!activeReport) {
        throw new AppError(
          ErrorCodes.CONFLICT,
          'Upload and verify the lab report before marking the sample as REPORT_READY.',
          409
        );
      }
    }

    const now = new Date();
    const isRecollectionCycle =
      existingSample?.status === 'RECOLLECTION_REQUIRED' &&
      input.status === 'SAMPLE_COLLECTED';
    const previousEvents = this.parseSampleEventHistory(sampleAtCommit?.eventHistoryJson);
    const event = {
      id: crypto.randomUUID(),
      status: input.status,
      sampleBarcode: normalizedBarcode,
      sampleType: input.sampleType,
      reasonEncrypted: this.encryptSampleField(input.reason),
      notesEncrypted: this.encryptSampleField(input.notes),
      collectorNameEncrypted: this.encryptSampleField(input.collectorName),
      actorUserId: userId,
      actorName: labProfile.displayName,
      timestamp: now.toISOString(),
    };
    const eventHistoryJson = JSON.stringify([...previousEvents, event]);

    const encryptedCollectorName =
      input.collectorName !== undefined
        ? this.encryptSampleField(input.collectorName)
        : existingSample?.collectorNameEncrypted ??
          this.encryptSampleField(existingSample?.collectorName);
    const collectorMobileInput = input.collectorMobile ?? input.collectorPhone;
    const encryptedCollectorMobile =
      collectorMobileInput !== undefined
        ? this.encryptSampleField(collectorMobileInput)
        : existingSample?.collectorMobileEncrypted ??
          this.encryptSampleField(existingSample?.collectorMobile);
    const encryptedCollectionAddress =
      input.collectionAddress !== undefined
        ? this.encryptSampleField(input.collectionAddress)
        : existingSample?.collectionAddressEncrypted ??
          this.encryptSampleField(existingSample?.collectionAddress ?? booking.serviceAddressLine ?? null);
    const encryptedCollectionNotes =
      input.notes !== undefined
        ? this.encryptSampleField(input.notes)
        : existingSample?.collectionNotesEncrypted ??
          this.encryptSampleField(existingSample?.collectionNotes);

    const statusTimestamps = {
      collectedAt:
        input.status === 'SAMPLE_COLLECTED'
          ? now
          : existingSample?.collectedAt ?? null,
      receivedAtLabAt:
        isRecollectionCycle
          ? null
          : input.status === 'RECEIVED_AT_LAB'
            ? now
            : existingSample?.receivedAtLabAt ?? null,
      processingStartedAt:
        isRecollectionCycle
          ? null
          : input.status === 'PROCESSING'
            ? now
            : existingSample?.processingStartedAt ?? null,
      reportReadyAt:
        isRecollectionCycle
          ? null
          : input.status === 'REPORT_READY'
            ? now
            : existingSample?.reportReadyAt ?? null,
      recollectionRequiredAt:
        input.status === 'RECOLLECTION_REQUIRED'
          ? now
          : isRecollectionCycle
            ? null
            : existingSample?.recollectionRequiredAt ?? null,
      rejectedAt:
        input.status === 'REJECTED'
          ? now
          : isRecollectionCycle
            ? null
            : existingSample?.rejectedAt ?? null,
    };

    const data = {
      sampleType: input.sampleType,
      sampleBarcode: normalizedBarcode,
      collectionMode: input.collectionMode ?? existingSample?.collectionMode ?? 'HOME_COLLECTION',
      collectorNameEncrypted: encryptedCollectorName,
      collectorMobileEncrypted: encryptedCollectorMobile,
      collectionAddressEncrypted: encryptedCollectionAddress,
      collectionNotesEncrypted: encryptedCollectionNotes,
      status: input.status,
      statusReasonEncrypted:
        input.status === 'RECOLLECTION_REQUIRED' || input.status === 'REJECTED'
          ? this.encryptSampleField(input.reason)
          : null,
      collectorName: null,
      collectorMobile: null,
      collectionAddress: null,
      collectionNotes: null,
      statusReason: null,
      ...statusTimestamps,
      eventHistoryJson,
      updatedByUserId: userId,
    };

    const savedRow = existingSample
      ? await prisma.labSampleTracking.update({ where: { id: existingSample.id }, data })
      : await prisma.labSampleTracking.create({
          data: {
            marketplaceBookingId: booking.id,
            partnerProfileId: labProfile.id,
            patientId: patient.id,
            patientUserId: patient.userId,
            ...data,
          },
        });

    await auditService.record({
      actorId: userId,
      action: AuditAction.MARKETPLACE_BOOKING_STATUS_UPDATED,
      resourceType: 'LabSampleTracking',
      resourceId: savedRow.id,
      ipAddress: trace?.ipAddress,
      userAgent: trace?.userAgent,
      details: {
        bookingId: booking.id,
        partnerProfileId: labProfile.id,
        sampleBarcode: normalizedBarcode,
        sampleType: input.sampleType,
        status: input.status,
      },
    });

    return this.formatSampleTrackingResponse(savedRow);
  }

  async uploadLabReportForBooking(
    userId: string,
    role: UserRole,
    rawBody: unknown,
    trace?: RequestTraceContext
  ) {
    this.assertNotFinanceAdmin(role);
    const labProfile = await this.resolveVerifiedLabPartnerProfile(userId);
    const input = parseOrThrowMedicalValidation(uploadLabPartnerReportSchema, rawBody);

    const booking = await prisma.marketplaceBooking.findUnique({ where: { id: input.bookingId } });
    if (!booking) {
      throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, 'Referenced laboratory booking was not found.', 404);
    }
    if (booking.partnerProfileId !== labProfile.id) {
      await auditService.record({
        actorId: userId,
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
        resourceType: 'MarketplaceBooking',
        resourceId: input.bookingId,
        ipAddress: trace?.ipAddress,
        userAgent: trace?.userAgent,
        details: {
          reason: 'Cross-laboratory booking report upload attempt blocked',
          attemptingPartnerProfileId: labProfile.id,
        },
      });
      throw new AppError(
        ErrorCodes.INSUFFICIENT_PERMISSIONS,
        'You can only upload lab reports for bookings assigned to your own verified laboratory.',
        403
      );
    }
    if (!ELIGIBLE_LAB_REPORT_BOOKING_STATUSES.has(booking.bookingStatus)) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, 'This booking is not eligible for lab report upload.', 422);
    }

    const patient = await prisma.patient.findUnique({ where: { id: booking.patientId } });
    if (!patient) {
      throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, 'Patient record associated with this booking was not found.', 404);
    }
    if (
      input.patientId &&
      input.patientId !== patient.id &&
      input.patientId !== patient.patientId &&
      input.patientId !== patient.userId
    ) {
      await auditService.record({
        actorId: userId,
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
        resourceType: 'Patient',
        resourceId: input.patientId,
        ipAddress: trace?.ipAddress,
        userAgent: trace?.userAgent,
        details: {
          reason: 'Laboratory report upload patient identity mismatch against booking patient',
          bookingId: booking.id,
        },
      });
      throw new AppError(
        ErrorCodes.INSUFFICIENT_PERMISSIONS,
        'Patient identity does not match the patient linked to this laboratory booking.',
        403
      );
    }

    const [existingSample, existingActiveReport] = await Promise.all([
      prisma.labSampleTracking.findUnique({ where: { marketplaceBookingId: booking.id } }),
      prisma.medicalDocument.findFirst({
        where: {
          marketplaceBookingId: booking.id,
          partnerProfileId: labProfile.id,
          sourceType: MedicalDocumentSourceType.LAB_PARTNER_UPLOADED,
          status: MedicalDocumentStatus.ACTIVE,
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    if (existingActiveReport && !input.replaceExisting) {
      throw new AppError(
        ErrorCodes.CONFLICT,
        'An active lab report already exists for this booking. Confirm replacement before uploading another report.',
        409
      );
    }
    if (existingSample?.status === 'REJECTED' || existingSample?.status === 'RECOLLECTION_REQUIRED') {
      throw new AppError(
        ErrorCodes.CONFLICT,
        'A rejected or recollection-required sample cannot receive a report. Record a new collected sample first.',
        409
      );
    }

    const safeFileName = sanitizeMedicalFileName(input.fileName, input.mimeType);
    const { fileBuffer, fileSizeBytes, checksumSha256 } =
      decodeAndVerifyMedicalFileBytes(input.fileContentBase64, input.mimeType);
    const parsedReportDate = new Date(input.reportDate);
    if (Number.isNaN(parsedReportDate.getTime())) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, 'Invalid reportDate value.', 422);
    }

    const generatedBarcode = `AYU-LAB-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const resolvedBarcode = (input.sampleBarcode || existingSample?.sampleBarcode || generatedBarcode)
      .trim()
      .toUpperCase();
    const resolvedSampleType = input.sampleType || existingSample?.sampleType || 'BLOOD';
    const barcodeOwner = await prisma.labSampleTracking.findUnique({
      where: { sampleBarcode: resolvedBarcode },
    });
    if (barcodeOwner && barcodeOwner.marketplaceBookingId !== booking.id) {
      throw new AppError(ErrorCodes.CONFLICT, 'This sample barcode is already assigned to another booking.', 409);
    }

    const documentId = crypto.randomUUID();
    const uploadResult = await this.storageProvider.uploadPatientDocument({
      opaquePatientUuid: patient.id,
      documentId,
      safeFileName,
      mimeType: input.mimeType,
      fileBuffer,
      checksumSha256,
    });

    let transactionResult: {
      createdDoc: Awaited<ReturnType<typeof prisma.medicalDocument.create>>;
      updatedSampleRow:
        | Awaited<ReturnType<typeof prisma.labSampleTracking.create>>
        | Awaited<ReturnType<typeof prisma.labSampleTracking.update>>;
      replacedExisting: boolean;
      sampleBarcode: string;
    };
    try {
      transactionResult = await runSerializableTransaction(async (tx) => {
        // Re-read mutable state under Serializable isolation. Preflight reads only
        // provide fast feedback and cannot coordinate simultaneous uploads.
        const activeReportAtCommit = await tx.medicalDocument.findFirst({
          where: {
            marketplaceBookingId: booking.id,
            partnerProfileId: labProfile.id,
            sourceType: MedicalDocumentSourceType.LAB_PARTNER_UPLOADED,
            status: MedicalDocumentStatus.ACTIVE,
          },
          orderBy: { createdAt: 'desc' },
        });
        if (activeReportAtCommit && !input.replaceExisting) {
          throw new AppError(
            ErrorCodes.CONFLICT,
            'An active lab report already exists for this booking. Confirm replacement before uploading another report.',
            409
          );
        }
        const sampleAtCommit = await tx.labSampleTracking.findUnique({
          where: { marketplaceBookingId: booking.id },
        });
        if (sampleAtCommit?.status === 'REJECTED' || sampleAtCommit?.status === 'RECOLLECTION_REQUIRED') {
          throw new AppError(
            ErrorCodes.CONFLICT,
            'A rejected or recollection-required sample cannot receive a report. Record a new collected sample first.',
            409
          );
        }
        const barcodeAtCommit = (input.sampleBarcode || sampleAtCommit?.sampleBarcode || generatedBarcode)
          .trim()
          .toUpperCase();
        const barcodeOwnerAtCommit = await tx.labSampleTracking.findUnique({
          where: { sampleBarcode: barcodeAtCommit },
        });
        if (barcodeOwnerAtCommit && barcodeOwnerAtCommit.marketplaceBookingId !== booking.id) {
          throw new AppError(ErrorCodes.CONFLICT, 'This sample barcode is already assigned to another booking.', 409);
        }
        const sampleTypeAtCommit = input.sampleType || sampleAtCommit?.sampleType || 'BLOOD';
        const createdDoc = await tx.medicalDocument.create({
          data: {
            id: documentId,
            patientId: patient.id,
            patientUserId: patient.userId,
            uploadedByUserId: userId,
            uploadedByRole: role,
            sourceType: MedicalDocumentSourceType.LAB_PARTNER_UPLOADED,
            marketplaceBookingId: booking.id,
            partnerProfileId: labProfile.id,
            partnerDisplayName: labProfile.displayName,
            title: input.title,
            category: input.category ?? MedicalDocumentCategory.LAB_REPORT,
            hospitalOrLabName: labProfile.displayName,
            doctorName: input.doctorName ?? null,
            reportDate: parsedReportDate,
            notes: input.notes ?? null,
            originalFileName: input.fileName.slice(0, 200),
            safeFileName,
            mimeType: input.mimeType,
            fileSizeBytes,
            checksumSha256,
            storageProvider: uploadResult.storageProvider,
            driveFileId: uploadResult.driveFileId,
            driveFolderId: uploadResult.driveFolderId,
            status: MedicalDocumentStatus.ACTIVE,
          },
        });
    
        if (activeReportAtCommit && input.replaceExisting) {
          await tx.medicalDocument.update({
            where: { id: activeReportAtCommit.id },
            data: { status: MedicalDocumentStatus.DELETED },
          });
        }
    
        const now = new Date();
        const previousEvents = this.parseSampleEventHistory(existingSample?.eventHistoryJson);
        const reportReadyEvent = {
          id: crypto.randomUUID(),
          status: 'REPORT_READY',
          sampleBarcode: barcodeAtCommit,
          sampleType: sampleTypeAtCommit,
          notesEncrypted: this.encryptSampleField(input.title),
          actorUserId: userId,
          actorName: labProfile.displayName,
          timestamp: now.toISOString(),
        };
        const sampleData = {
          sampleBarcode: barcodeAtCommit,
          sampleType: sampleTypeAtCommit,
          status: 'REPORT_READY' as const,
          statusReasonEncrypted: null,
          collectorNameEncrypted:
            sampleAtCommit?.collectorNameEncrypted ?? this.encryptSampleField(sampleAtCommit?.collectorName),
          collectorMobileEncrypted:
            sampleAtCommit?.collectorMobileEncrypted ?? this.encryptSampleField(sampleAtCommit?.collectorMobile),
          collectionAddressEncrypted:
            sampleAtCommit?.collectionAddressEncrypted ??
            this.encryptSampleField(sampleAtCommit?.collectionAddress ?? booking.serviceAddressLine ?? null),
          collectionNotesEncrypted:
            sampleAtCommit?.collectionNotesEncrypted ?? this.encryptSampleField(sampleAtCommit?.collectionNotes),
          collectorName: null,
          collectorMobile: null,
          collectionAddress: null,
          collectionNotes: null,
          statusReason: null,
          collectedAt: sampleAtCommit?.collectedAt ?? now,
          reportReadyAt: now,
          eventHistoryJson: JSON.stringify([...previousEvents, reportReadyEvent]),
          updatedByUserId: userId,
        };
        const updatedSampleRow = sampleAtCommit
          ? await tx.labSampleTracking.update({
              where: { id: sampleAtCommit.id }, 
              data: sampleData,
            })
          : await tx.labSampleTracking.create({
              data: {
                marketplaceBookingId: booking.id,
                partnerProfileId: labProfile.id,
                patientId: patient.id,
                patientUserId: patient.userId,
                sampleType: sampleTypeAtCommit,
                sampleBarcode: barcodeAtCommit,
                collectionMode: booking.deliveryMode === 'CLINIC_OR_FACILITY' ? 'LAB_WALK_IN' : 'HOME_COLLECTION',
                collectionAddressEncrypted: this.encryptSampleField(booking.serviceAddressLine ?? null),
                status: 'REPORT_READY',
                collectedAt: now,
                reportReadyAt: now,
                eventHistoryJson: JSON.stringify([reportReadyEvent]),
                updatedByUserId: userId,
              },
            });
    
        await tx.medicalDocumentAccessLog.create({
          data: {
            documentId: createdDoc.id,
            shareId: null,
            accessorUserId: userId,
            accessorRole: role,
            accessorName: labProfile.displayName,
            actionType: 'LAB_PARTNER_UPLOADED_REPORT',
            ipAddress: trace?.ipAddress ?? null,
            userAgent: trace?.userAgent ?? null,
          },
        });
          return { createdDoc, updatedSampleRow, replacedExisting: Boolean(activeReportAtCommit && input.replaceExisting), sampleBarcode: barcodeAtCommit };
      });
    } catch (databaseError) {
      // The private file was uploaded before the DB transaction. Remove it if the
      // transaction fails so no orphaned patient report remains in Drive.
      try {
        await this.storageProvider.deletePatientDocument({
          driveFileId: uploadResult.driveFileId,
        });
      } catch (cleanupError) {
        console.error('Failed to clean up orphaned lab report upload', {
          documentId,
          driveFileId: uploadResult.driveFileId,
          cleanupError,
        });
      }
      throw databaseError;
    }

    const { createdDoc, updatedSampleRow, replacedExisting, sampleBarcode } = transactionResult;

    await auditService.record({
      actorId: userId,
      action: AuditAction.LAB_REPORT_UPLOADED,
      resourceType: 'MedicalDocument',
      resourceId: createdDoc.id,
      ipAddress: trace?.ipAddress,
      userAgent: trace?.userAgent,
      details: {
        bookingId: booking.id,
        partnerProfileId: labProfile.id,
        patientId: patient.id,
        mimeType: createdDoc.mimeType,
        fileSizeBytes: createdDoc.fileSizeBytes,
        checksumSha256: createdDoc.checksumSha256,
        sampleBarcode: resolvedBarcode,
        replacedExisting,
      },
    });

    return {
      ...this.formatDocumentResponse(createdDoc, [], [], updatedSampleRow),
      patientNotificationStatus: 'DELIVERED_TO_PATIENT_RECORDS',
      patientCode: patient.patientId,
      patientFullName: patient.fullName,
    };
  }

  async listLabPartnerUploadedReports(userId: string, role: UserRole) {
    this.assertNotFinanceAdmin(role);
    const labProfile = await this.resolveVerifiedLabPartnerProfile(userId);

    const [docs, sampleRows] = await Promise.all([
      prisma.medicalDocument.findMany({
        where: {
          partnerProfileId: labProfile.id,
          sourceType: MedicalDocumentSourceType.LAB_PARTNER_UPLOADED,
          status: MedicalDocumentStatus.ACTIVE,
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.labSampleTracking.findMany({
        where: { partnerProfileId: labProfile.id },
        orderBy: { updatedAt: 'desc' },
      }),
    ]);

    const patientIds = Array.from(new Set(docs.map((doc) => doc.patientId)));
    const patientRows: Array<Record<string, any>> = [];
    for (let offset = 0; offset < patientIds.length; offset += 25) {
      const batch = patientIds.slice(offset, offset + 25);
      const rows = await prisma.patient.findMany({ where: { id: { in: batch } } });
      patientRows.push(...rows as Array<Record<string, any>>);
    }
    const patientById = new Map(patientRows.map((patient) => [String(patient.id), patient]));
    const sampleByBookingId = new Map(sampleRows.map((sample) => [sample.marketplaceBookingId, sample]));

    const items = docs.map((doc) => ({
      ...this.formatDocumentResponse(
        doc,
        [],
        [],
        doc.marketplaceBookingId ? sampleByBookingId.get(doc.marketplaceBookingId) ?? null : null
      ),
      patientCode: patientById.get(doc.patientId)?.patientId ?? 'PATIENT',
      patientFullName: patientById.get(doc.patientId)?.fullName ?? 'Patient',
    }));

    return {
      labPartnerProfileId: labProfile.id,
      labDisplayName: labProfile.displayName,
      totalCount: items.length,
      items,
    };
  }

  // ==========================================================================
  // 4. DOCTOR / PROVIDER ACCESS TO SHARED PATIENT RECORDS
  // ==========================================================================

  async listRecordsSharedWithProvider(userId: string, role: UserRole) {
    this.assertNotFinanceAdmin(role);

    const shares = await prisma.medicalDocumentShare.findMany({
      where: {
        recipientUserId: userId,
      },
      orderBy: { createdAt: 'desc' },
    });

    const nowMs = Date.now();
    const activeItems = [];

    for (const share of shares) {
      if (share.revokedAt) continue;

      const patientConsent = await prisma.patientConsent.findUnique({
        where: {
          patientUserId_purpose: {
            patientUserId: share.patientUserId,
            purpose: ConsentPurpose.CARE_RECORD_PROCESSING,
          },
        },
      });
      if (!patientConsent?.isGranted) continue;

      const expMs =
        share.expiresAt instanceof Date
          ? share.expiresAt.getTime()
          : new Date(share.expiresAt).getTime();
      if (expMs <= nowMs) continue;

      const doc = await prisma.medicalDocument.findUnique({
        where: { id: share.documentId },
      });
      if (!doc || doc.status !== MedicalDocumentStatus.ACTIVE) continue;

      const patient = await prisma.patient.findUnique({
        where: { id: share.patientId },
      });

      activeItems.push({
        shareId: share.id,
        documentId: doc.id,
        patientCode: patient?.patientId ?? 'PATIENT',
        patientFullName: patient?.fullName ?? 'Patient',
        title: doc.title,
        category: doc.category,
        sourceType: doc.sourceType,
        hospitalOrLabName: doc.hospitalOrLabName ?? null,
        doctorName: doc.doctorName ?? null,
        reportDate:
          doc.reportDate instanceof Date
            ? doc.reportDate.toISOString().slice(0, 10)
            : String(doc.reportDate).slice(0, 10),
        safeFileName: doc.safeFileName,
        mimeType: doc.mimeType,
        fileSizeBytes: Number(doc.fileSizeBytes),
        purpose: share.purpose,
        expiresAt:
          share.expiresAt instanceof Date
            ? share.expiresAt.toISOString()
            : String(share.expiresAt),
        accessCount: Number(share.accessCount ?? 0),
        sharedAt:
          share.createdAt instanceof Date
            ? share.createdAt.toISOString()
            : String(share.createdAt),
      });
    }

    return {
      totalActiveCount: activeItems.length,
      items: activeItems,
    };
  }

  async downloadSharedRecordAsProvider(
    userId: string,
    role: UserRole,
    shareId: string,
    trace?: RequestTraceContext
  ): Promise<{
    share: Record<string, any>;
    document: Record<string, any>;
    fileBuffer: Buffer;
    safeFileName: string;
    mimeType: string;
    checksumSha256: string;
  }> {
    this.assertNotFinanceAdmin(role);

    const share = await prisma.medicalDocumentShare.findUnique({
      where: { id: shareId },
    });

    if (!share) {
      throw new AppError(
        ErrorCodes.RESOURCE_NOT_FOUND,
        'Shared medical record link not found.',
        404
      );
    }

    if (share.recipientUserId !== userId) {
      await auditService.record({
        actorId: userId,
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
        resourceType: 'MedicalDocumentShare',
        resourceId: shareId,
        ipAddress: trace?.ipAddress,
        userAgent: trace?.userAgent,
        details: {
          reason: 'Provider attempted to access a share granted to a different recipient',
        },
      });
      throw new AppError(
        ErrorCodes.INSUFFICIENT_PERMISSIONS,
        'Access denied: This medical record was not shared with your provider account.',
        403
      );
    }

    const patientConsent = await prisma.patientConsent.findUnique({
      where: {
        patientUserId_purpose: {
          patientUserId: share.patientUserId,
          purpose: ConsentPurpose.CARE_RECORD_PROCESSING,
        },
      },
    });
    if (!patientConsent?.isGranted) {
      await auditService.record({
        actorId: userId,
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
        resourceType: 'MedicalDocumentShare',
        resourceId: shareId,
        ipAddress: trace?.ipAddress,
        userAgent: trace?.userAgent,
        details: {
          reason: 'Provider access blocked because patient care-record consent is not active',
        },
      });
      throw new AppError(
        ErrorCodes.INSUFFICIENT_PERMISSIONS,
        'Access to this shared medical record is unavailable because the patient has withdrawn care-record consent.',
        403
      );
    }

    if (share.revokedAt) {
      await auditService.record({
        actorId: userId,
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
        resourceType: 'MedicalDocumentShare',
        resourceId: shareId,
        ipAddress: trace?.ipAddress,
        userAgent: trace?.userAgent,
        details: {
          reason: 'Attempted access to patient-revoked medical document share',
        },
      });
      throw new AppError(
        ErrorCodes.INSUFFICIENT_PERMISSIONS,
        'Access to this shared medical record has been revoked by the patient.',
        403
      );
    }

    const expMs =
      share.expiresAt instanceof Date
        ? share.expiresAt.getTime()
        : new Date(share.expiresAt).getTime();

    if (expMs <= Date.now()) {
      await auditService.record({
        actorId: userId,
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
        resourceType: 'MedicalDocumentShare',
        resourceId: shareId,
        ipAddress: trace?.ipAddress,
        userAgent: trace?.userAgent,
        details: {
          reason: 'Attempted access to expired medical document share',
        },
      });
      throw new AppError(
        ErrorCodes.INSUFFICIENT_PERMISSIONS,
        'This shared medical record permission has expired.',
        403
      );
    }

    const doc = await prisma.medicalDocument.findUnique({
      where: { id: share.documentId },
    });

    if (!doc || doc.status !== MedicalDocumentStatus.ACTIVE) {
      throw new AppError(
        ErrorCodes.RESOURCE_NOT_FOUND,
        'The underlying medical document is no longer available.',
        404
      );
    }

    const downloaded = await this.storageProvider.downloadPatientDocument({
      driveFileId: doc.driveFileId,
    });

    const now = new Date();
    const updatedShare = await prisma.medicalDocumentShare.update({
      where: { id: share.id },
      data: {
        accessCount: { increment: 1 },
        lastAccessedAt: now,
      },
    });

    await prisma.medicalDocumentAccessLog.create({
      data: {
        documentId: doc.id,
        shareId: share.id,
        accessorUserId: userId,
        accessorRole: role,
        accessorName: share.recipientDisplayName,
        actionType: 'PROVIDER_ACCESSED_SHARED_DOCUMENT',
        ipAddress: trace?.ipAddress ?? null,
        userAgent: trace?.userAgent ?? null,
      },
    });

    await auditService.record({
      actorId: userId,
      action: AuditAction.MEDICAL_RECORD_SHARE_ACCESSED,
      resourceType: 'MedicalDocumentShare',
      resourceId: share.id,
      ipAddress: trace?.ipAddress,
      userAgent: trace?.userAgent,
      details: {
        documentId: doc.id,
        recipientPartnerProfileId: share.recipientPartnerProfileId,
      },
    });

    return {
      share: updatedShare,
      document: this.formatDocumentResponse(doc),
      fileBuffer: downloaded.fileBuffer,
      safeFileName: doc.safeFileName,
      mimeType: doc.mimeType,
      checksumSha256: doc.checksumSha256,
    };
  }

  // ==========================================================================
  // 5. SUPER ADMIN GOOGLE DRIVE PRIVATE STORAGE & AUDIT CONSOLE
  // ==========================================================================

  async getSuperAdminStorageStatus(adminUserId: string, role: UserRole) {
    this.assertSuperAdminOnly(role);
    return this.storageProvider.getConnectionStatus();
  }

  async createSuperAdminGoogleDriveAuthUrl(adminUserId: string, role: UserRole) {
    this.assertSuperAdminOnly(role);
    return this.storageProvider.createAuthorizationUrl(adminUserId);
  }

  async handleSuperAdminGoogleDriveCallback(
    role: UserRole | null,
    input: { code: string; state: string; adminUserId?: string }
  ) {
    if (role !== null) {
      this.assertSuperAdminOnly(role);
    }
    if (!input.code || !input.state) {
      throw new AppError(
        ErrorCodes.VALIDATION_ERROR,
        'Both authorization code and state are required for Google Drive OAuth callback.',
        422
      );
    }
    return this.storageProvider.handleOAuthCallback({
      code: input.code,
      state: input.state,
      adminUserId: input.adminUserId,
    });
  }

  async checkSuperAdminGoogleDriveHealth(adminUserId: string, role: UserRole) {
    this.assertSuperAdminOnly(role);
    return this.storageProvider.checkConnectionHealth({ adminUserId });
  }

  async revokeSuperAdminGoogleDriveCredentials(
    adminUserId: string,
    role: UserRole,
    rawBody: unknown
  ) {
    this.assertSuperAdminOnly(role);
    const input = parseOrThrowMedicalValidation(
      revokeGoogleDriveStorageSchema,
      rawBody ?? { reason: 'Revoked by Super Admin' }
    );
    return this.storageProvider.revokeIntegration({
      adminUserId,
      reason: input.reason,
    });
  }

  async getSuperAdminMedicalRecordsAuditOverview(
    adminUserId: string,
    role: UserRole
  ) {
    this.assertSuperAdminOnly(role);

    const storageStatus = await this.storageProvider.getConnectionStatus();

    const totalActiveDocuments = await prisma.medicalDocument.count({
      where: { status: MedicalDocumentStatus.ACTIVE },
    });

    const totalPatientUploaded = await prisma.medicalDocument.count({
      where: {
        status: MedicalDocumentStatus.ACTIVE,
        sourceType: MedicalDocumentSourceType.PATIENT_UPLOADED,
      },
    });

    const totalLabPartnerUploaded = await prisma.medicalDocument.count({
      where: {
        status: MedicalDocumentStatus.ACTIVE,
        sourceType: MedicalDocumentSourceType.LAB_PARTNER_UPLOADED,
      },
    });

    const allShares = await prisma.medicalDocumentShare.findMany({
      where: {},
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    const nowMs = Date.now();
    const activeSharesCount = allShares.filter((s) => {
      if (s.revokedAt) return false;
      const expMs =
        s.expiresAt instanceof Date
          ? s.expiresAt.getTime()
          : new Date(s.expiresAt).getTime();
      return expMs > nowMs;
    }).length;

    const recentAuditLogs = await prisma.auditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    const relevantActions = new Set<string>([
      AuditAction.MEDICAL_RECORD_UPLOADED,
      AuditAction.LAB_REPORT_UPLOADED,
      AuditAction.MEDICAL_RECORD_DOWNLOADED,
      AuditAction.MEDICAL_RECORD_DELETED,
      AuditAction.MEDICAL_RECORD_SHARED,
      AuditAction.MEDICAL_RECORD_SHARE_REVOKED,
      AuditAction.MEDICAL_RECORD_SHARE_ACCESSED,
      AuditAction.STORAGE_INTEGRATION_CONNECTED,
      AuditAction.STORAGE_INTEGRATION_REVOKED,
      AuditAction.STORAGE_INTEGRATION_ERROR,
      AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
    ]);

    const filteredEvents = recentAuditLogs
      .filter((e) => relevantActions.has(e.action))
      .slice(0, 25)
      .map((e) => ({
        id: e.id,
        actorId: e.actorId,
        action: e.action,
        resourceType: e.resourceType,
        resourceId: e.resourceId,
        createdAt:
          e.createdAt instanceof Date
            ? e.createdAt.toISOString()
            : String(e.createdAt),
      }));

    return {
      storage: storageStatus,
      metrics: {
        totalActiveDocuments,
        totalPatientUploaded,
        totalLabPartnerUploaded,
        activeSharesCount,
        revokedSharesCount: allShares.filter((s) => Boolean(s.revokedAt)).length,
        uploadFailureCount: storageStatus.uploadFailureCount,
      },
      recentAuditEvents: filteredEvents,
    };
  }
}

export const medicalRecordsService = new MedicalRecordsService();
