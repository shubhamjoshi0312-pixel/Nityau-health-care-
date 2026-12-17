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
  ServiceDeliveryMode,
} from '@prisma/client';
import { AppError as BaseAppError } from '../../common/errors/app-error.js';
import { decryptFieldAes256Gcm, encryptFieldAes256Gcm } from '../../common/utils/crypto.util.js';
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
import { googleDriveStorageProvider } from './google-drive-storage.provider.js';
import {
  createMedicalDocumentShareSchema,
  createLabCollectionAssignmentSchema,
  labCollectionAssignmentDecisionSchema,
  decodeAndVerifyMedicalFileBytes,
  listPatientMedicalRecordsQuerySchema,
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

const ELIGIBLE_LAB_REPORT_UPLOAD_BOOKING_STATUSES = new Set<string>([
  // A report may be attached only after the partner has actually started the service
  // (sample collected / diagnostic work underway), or after service completion.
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
      patientId: row.patientId,
      patientUserId: row.patientUserId,
      sampleType: row.sampleType ?? 'BLOOD',
      sampleBarcode: row.sampleBarcode,
      collectionMode: row.collectionMode ?? 'HOME_COLLECTION',
      collectorName: this.decryptSampleField(row.collectorNameEncrypted ?? row.collectorName),
      collectorMobile: this.decryptSampleField(row.collectorMobileEncrypted ?? row.collectorMobile),
      collectionAddress: this.decryptSampleField(row.collectionAddressEncrypted ?? row.collectionAddress),
      collectionNotes: this.decryptSampleField(row.collectionNotesEncrypted ?? row.collectionNotes),
      status: row.status,
      statusReason: this.decryptSampleField(row.statusReasonEncrypted ?? row.statusReason),
      collectedAt: toIso(row.collectedAt),
      receivedAtLabAt: toIso(row.receivedAtLabAt),
      processingStartedAt: toIso(row.processingStartedAt),
      reportReadyAt: toIso(row.reportReadyAt),
      recollectionRequiredAt: toIso(row.recollectionRequiredAt),
      rejectedAt: toIso(row.rejectedAt),
      eventHistory,
      updatedAt: toIso(row.updatedAt),
    };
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

  private formatDocumentResponse(
    doc: Record<string, any>,
    shares?: Record<string, any>[],
    accessLogs?: Record<string, any>[]
  ) {
    const nowMs = Date.now();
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
    const sampleByBookingId = new Map(
      patientSampleRows.map((sample) => [sample.marketplaceBookingId, sample])
    );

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

    const items = filteredDocs.map((doc) => {
      const sampleRow = doc.marketplaceBookingId
        ? sampleByBookingId.get(doc.marketplaceBookingId)
        : null;
      const sampleTracking = this.formatSampleTrackingResponse(sampleRow);
      return {
        ...this.formatDocumentResponse(doc, sharesByDocId.get(doc.id) ?? []),
        sampleStatus:
          sampleTracking?.status ??
          (doc.sourceType === MedicalDocumentSourceType.LAB_PARTNER_UPLOADED ? 'REPORT_READY' : null),
        sampleBarcode: sampleTracking?.sampleBarcode ?? null,
        sampleType: sampleTracking?.sampleType ?? null,
        sampleTracking,
      };
    });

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
      sampleTrackings: patientSampleRows.map((sample) => this.formatSampleTrackingResponse(sample)).filter(Boolean),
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

  private async assertActiveLabCollector(userId: string, role: UserRole) {
    if (role !== UserRole.PHLEBOTOMIST) {
      throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Only an authenticated phlebotomist account can access collector assignments.', 403);
    }
    const collector = await prisma.user.findUnique({ where: { id: userId } });
    if (!collector || !collector.isActive || collector.role !== UserRole.PHLEBOTOMIST) {
      throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'The collector account is inactive or does not have the phlebotomist role.', 403);
    }
    return collector;
  }

  async createLabCollectionAssignment(labOwnerUserId: string, role: UserRole, bookingId: string, rawBody: unknown) {
    if (role !== UserRole.LAB) {
      throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Only the laboratory owner can assign a collector.', 403);
    }
    const labProfile = await this.resolveVerifiedLabPartnerProfile(labOwnerUserId);
    const input = parseOrThrowMedicalValidation(createLabCollectionAssignmentSchema, rawBody);
    const booking = await prisma.marketplaceBooking.findUnique({ where: { id: bookingId } });
    if (!booking || booking.partnerProfileId !== labProfile.id) {
      throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, 'The laboratory booking was not found.', 404);
    }
    if (booking.bookingStatus !== MarketplaceBookingStatus.IN_PROGRESS || booking.deliveryMode !== ServiceDeliveryMode.SAMPLE_PICKUP) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, 'Collector assignment is available only for an in-progress home sample pickup booking.', 422);
    }

    const membership = await prisma.labCollectorMembership.findFirst({
      where: { labPartnerProfileId: labProfile.id, collectorUserId: input.collectorUserId, status: 'ACTIVE' },
    });
    if (!membership || (membership.licenseExpiryDate && new Date(membership.licenseExpiryDate).getTime() <= Date.now())) {
      throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'This collector is not an active, currently eligible member of your laboratory.', 403);
    }
    const collector = await prisma.user.findUnique({ where: { id: input.collectorUserId } });
    if (!collector || !collector.isActive || collector.role !== UserRole.PHLEBOTOMIST) {
      throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'The selected collector account is not active.', 403);
    }

    return runSerializableTransaction(async (tx) => {
      const currentBooking = await tx.marketplaceBooking.findUnique({ where: { id: bookingId } });
      const currentMembership = await tx.labCollectorMembership.findUnique({ where: { id: membership.id } });
      const currentCollector = await tx.user.findUnique({ where: { id: input.collectorUserId } });
      if (!currentBooking || currentBooking.partnerProfileId !== labProfile.id ||
          currentBooking.bookingStatus !== MarketplaceBookingStatus.IN_PROGRESS ||
          currentBooking.deliveryMode !== ServiceDeliveryMode.SAMPLE_PICKUP) {
        throw new AppError(ErrorCodes.VALIDATION_ERROR, 'The booking is no longer eligible for collector assignment.', 409);
      }
      if (!currentMembership || currentMembership.labPartnerProfileId !== labProfile.id ||
          currentMembership.collectorUserId !== input.collectorUserId || currentMembership.status !== 'ACTIVE' ||
          (currentMembership.licenseExpiryDate && new Date(currentMembership.licenseExpiryDate).getTime() <= Date.now()) ||
          !currentCollector || !currentCollector.isActive || currentCollector.role !== UserRole.PHLEBOTOMIST) {
        throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'The collector membership is no longer active and eligible.', 403);
      }
      try {
        return await tx.labSampleCollectionAssignment.create({
          data: {
            marketplaceBookingId: bookingId,
            labPartnerProfileId: labProfile.id,
            membershipId: currentMembership.id,
            assignedByUserId: labOwnerUserId,
            status: 'OFFERED',
          },
        });
      } catch (error: any) {
        if (error?.code === 'P2002') {
          throw new AppError(ErrorCodes.VALIDATION_ERROR, 'This booking already has an active collector assignment. Cancel it before assigning another collector.', 409);
        }
        throw error;
      }
    });
  }

  async listLabCollectorAssignments(userId: string, role: UserRole) {
    await this.assertActiveLabCollector(userId, role);
    const memberships = await prisma.labCollectorMembership.findMany({ where: { collectorUserId: userId, status: 'ACTIVE' } });
    if (memberships.length === 0) return { items: [] };
    const assignments = await prisma.labSampleCollectionAssignment.findMany({
      where: {
        membershipId: { in: memberships.map((membership) => membership.id) },
        status: { in: ['OFFERED', 'ACCEPTED'] },
      },
      orderBy: { offeredAt: 'desc' },
    });
    if (assignments.length === 0) return { items: [] };
    const bookingIds = Array.from(new Set(assignments.map((assignment) => assignment.marketplaceBookingId)));
    const bookings = await prisma.marketplaceBooking.findMany({ where: { id: { in: bookingIds } } });
    const bookingById = new Map(bookings.map((booking) => [booking.id, booking]));
    const serviceIds = Array.from(new Set(bookings.map((booking) => booking.serviceCatalogId).filter(Boolean)));
    const services = serviceIds.length ? await prisma.partnerServiceCatalog.findMany({ where: { id: { in: serviceIds } } }) : [];
    const serviceById = new Map(services.map((service) => [service.id, service]));
    return {
      items: assignments.flatMap((assignment) => {
        const booking = bookingById.get(assignment.marketplaceBookingId);
        if (!booking) return [];
        const service = serviceById.get(booking.serviceCatalogId);
        return [{
          assignmentId: assignment.id,
          bookingId: booking.id,
          status: assignment.status,
          offeredAt: assignment.offeredAt,
          acceptedAt: assignment.acceptedAt,
          startDateTime: booking.startDateTime instanceof Date ? booking.startDateTime.toISOString() : String(booking.startDateTime),
          serviceTitle: service?.title ?? 'Laboratory sample collection',
          // Patient identity, phone, address and clinical notes are withheld until collection proof is verified.
        }];
      }),
    };
  }

  async respondToLabCollectionAssignment(userId: string, role: UserRole, assignmentId: string, rawBody: unknown) {
    await this.assertActiveLabCollector(userId, role);
    const input = parseOrThrowMedicalValidation(labCollectionAssignmentDecisionSchema, rawBody);
    return runSerializableTransaction(async (tx) => {
      const assignment = await tx.labSampleCollectionAssignment.findUnique({ where: { id: assignmentId } });
      if (!assignment) throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, 'The collector assignment was not found.', 404);
      const membership = await tx.labCollectorMembership.findUnique({ where: { id: assignment.membershipId } });
      const collector = await tx.user.findUnique({ where: { id: userId } });
      if (!membership || membership.collectorUserId !== userId ||
          membership.labPartnerProfileId !== assignment.labPartnerProfileId || membership.status !== 'ACTIVE' ||
          !collector || !collector.isActive || collector.role !== UserRole.PHLEBOTOMIST) {
        throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'This assignment does not belong to your active lab membership.', 403);
      }
      if (assignment.status !== 'OFFERED') {
        throw new AppError(ErrorCodes.VALIDATION_ERROR, 'Only a pending offer can be accepted or declined.', 409);
      }
      const now = new Date();
      return tx.labSampleCollectionAssignment.update({
        where: { id: assignment.id },
        data: input.decision === 'ACCEPT'
          ? { status: 'ACCEPTED', acceptedAt: now }
          : { status: 'REJECTED', rejectedAt: now, cancellationReason: input.reason ?? 'Declined by collector' },
      });
    });
  }

  async listLabPartnerEligibleBookings(userId: string, role: UserRole) {
    this.assertNotFinanceAdmin(role);
    const labProfile = await this.resolveVerifiedLabPartnerProfile(userId);

    const [bookings, sampleRows] = await Promise.all([
      prisma.marketplaceBooking.findMany({
        where: { partnerProfileId: labProfile.id },
        orderBy: { startDateTime: 'desc' },
      }),
      prisma.labSampleTracking.findMany({
        where: { partnerProfileId: labProfile.id },
        orderBy: { updatedAt: 'desc' },
      }),
    ]);
    const sampleByBookingId = new Map(
      sampleRows.map((sample) => [sample.marketplaceBookingId, sample])
    );

    const eligibleBookings = bookings.filter((b) =>
      ELIGIBLE_LAB_REPORT_BOOKING_STATUSES.has(b.bookingStatus)
    );

    // Batch-load related patient and service display fields without nested includes.
    const patientIds = Array.from(new Set(eligibleBookings.map((booking) => booking.patientId)));
    const serviceCatalogIds = Array.from(
      new Set(eligibleBookings.map((booking) => booking.serviceCatalogId).filter(Boolean))
    );
    const [patients, services] = await Promise.all([
      patientIds.length > 0
        ? prisma.patient.findMany({ where: { id: { in: patientIds } } })
        : Promise.resolve([]),
      serviceCatalogIds.length > 0
        ? prisma.partnerServiceCatalog.findMany({ where: { id: { in: serviceCatalogIds } } })
        : Promise.resolve([]),
    ]);
    const patientUserIds = Array.from(new Set(patients.map((patient) => patient.userId)));
    const patientUsers = await Promise.all(
      patientUserIds.map((id) => prisma.user.findUnique({ where: { id } }))
    );
    const patientMobileByUserId = new Map(
      patientUsers.filter((user): user is NonNullable<typeof user> => user !== null)
        .map((user) => [user.id, user.mobile])
    );
    const patientsById = new Map(patients.map((patient) => [patient.id, patient]));
    const servicesById = new Map(services.map((service) => [service.id, service]));

    const uploadedReports = await prisma.medicalDocument.findMany({
      where: {
        partnerProfileId: labProfile.id,
        status: MedicalDocumentStatus.ACTIVE,
      },
      orderBy: { createdAt: 'desc' },
    });

    const reportsByBookingId = new Map<string, Record<string, any>[]>();
    for (const rep of uploadedReports) {
      if (rep.marketplaceBookingId) {
        const list = reportsByBookingId.get(rep.marketplaceBookingId) ?? [];
        list.push(rep);
        reportsByBookingId.set(rep.marketplaceBookingId, list);
      }
    }

    const items = [];
    for (const booking of eligibleBookings) {
      const patient = patientsById.get(booking.patientId);
      const service = servicesById.get(booking.serviceCatalogId);
      const bookingReports = reportsByBookingId.get(booking.id) ?? [];
      const sampleRow = sampleByBookingId.get(booking.id) ?? null;
      const sampleTracking = this.formatSampleTrackingResponse(sampleRow);

      items.push({
        bookingId: booking.id,
        bookingStatus: booking.bookingStatus,
        deliveryMode: booking.deliveryMode,
        startDateTime:
          booking.startDateTime instanceof Date
            ? booking.startDateTime.toISOString()
            : String(booking.startDateTime),
        patientInternalId: booking.patientId,
        patientCode: patient?.patientId ?? 'PATIENT',
        patientFullName: patient?.fullName ?? 'Patient',
        patientMobile: patient ? patientMobileByUserId.get(patient.userId) ?? null : null,
        patientCity: booking.serviceCity ?? patient?.city ?? null,
        patientPincode: booking.servicePincode ?? patient?.pincode ?? null,
        serviceAddressLine: booking.serviceAddressLine ?? patient?.addressLine1 ?? null,
        serviceTitle: service?.title ?? 'Laboratory Diagnostic Test',
        serviceCode: service?.serviceCode ?? 'LAB',
        sampleTracking,
        sampleStatus: sampleTracking?.status ?? (bookingReports.length > 0 ? 'REPORT_READY' : 'PENDING_COLLECTION'),
        sampleBarcode: sampleTracking?.sampleBarcode ?? null,
        sampleType: sampleTracking?.sampleType ?? null,
        uploadedReportCount: bookingReports.length,
        uploadedReports: bookingReports.map((r) => ({
          id: r.id,
          title: r.title,
          safeFileName: r.safeFileName,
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

    return {
      labPartnerProfileId: labProfile.id,
      labDisplayName: labProfile.displayName,
      items,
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
        details: { reason: 'Cross-laboratory sample status update attempt blocked', attemptingPartnerProfileId: labProfile.id },
      });
      throw new AppError(
        ErrorCodes.INSUFFICIENT_PERMISSIONS,
        'You can only update sample status for bookings assigned to your own verified laboratory.',
        403
      );
    }
    if (booking.bookingStatus !== MarketplaceBookingStatus.IN_PROGRESS) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, 'Start the laboratory service before recording sample tracking.', 422);
    }

    const patient = await prisma.patient.findUnique({ where: { id: booking.patientId } });
    if (!patient) {
      throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, 'Patient record associated with this booking was not found.', 404);
    }

    const savedRow = await runSerializableTransaction(async (tx) => {
      const currentBooking = await tx.marketplaceBooking.findUnique({ where: { id: bookingId } });
      if (!currentBooking) {
        throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, 'Referenced laboratory booking was not found.', 404);
      }
      if (currentBooking.partnerProfileId !== labProfile.id) {
        throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'You can only update sample status for bookings assigned to your own verified laboratory.', 403);
      }
      if (currentBooking.bookingStatus !== MarketplaceBookingStatus.IN_PROGRESS) {
        throw new AppError(ErrorCodes.VALIDATION_ERROR, 'Start the laboratory service before recording sample tracking.', 422);
      }

      const existingSample = await tx.labSampleTracking.findUnique({
        where: { marketplaceBookingId: currentBooking.id },
      });
      if (existingSample && existingSample.status === input.status) {
        return existingSample;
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
      if (!existingSample && !input.sampleType) {
        throw new AppError(
          ErrorCodes.VALIDATION_ERROR,
          'Choose the sample type before recording the first collection.',
          422
        );
      }
      const resolvedSampleType = input.sampleType ?? existingSample?.sampleType;
      const resolvedCollectionMode =
        input.collectionMode ?? existingSample?.collectionMode ?? 'HOME_COLLECTION';
      if (!resolvedSampleType) {
        throw new AppError(ErrorCodes.VALIDATION_ERROR, 'Sample type is required.', 422);
      }

      if (existingSample && !allowedNext[String(existingSample.status)]?.includes(input.status)) {
        throw new AppError(
          ErrorCodes.CONFLICT,
          `Invalid sample status transition from ${existingSample.status} to ${input.status}.`,
          409
        );
      }
      if (existingSample && input.sampleType && input.sampleType !== existingSample.sampleType) {
        throw new AppError(ErrorCodes.CONFLICT, 'The sample type cannot be changed after collection has been recorded.', 409);
      }
      if (existingSample && input.collectionMode && input.collectionMode !== existingSample.collectionMode) {
        throw new AppError(ErrorCodes.CONFLICT, 'The collection mode cannot be changed after collection has been recorded.', 409);
      }

      const previousEvents = this.parseSampleEventHistory(existingSample?.eventHistoryJson);
      const isRecollectionCycle =
        existingSample?.status === 'RECOLLECTION_REQUIRED' && input.status === 'SAMPLE_COLLECTED';
      const generatedBarcode = isRecollectionCycle
        ? `AYU-${currentBooking.id.slice(0, 8).toUpperCase()}-R${previousEvents.length + 1}`
        : `AYU-${currentBooking.id.slice(0, 8).toUpperCase()}`;
      const normalizedBarcode = (input.sampleBarcode?.trim() ||
        (isRecollectionCycle ? generatedBarcode : existingSample?.sampleBarcode || generatedBarcode))
        .toUpperCase();

      if (existingSample && !isRecollectionCycle && input.sampleBarcode && normalizedBarcode !== existingSample.sampleBarcode) {
        throw new AppError(ErrorCodes.CONFLICT, 'The sample barcode cannot be changed after collection; a recollection creates a new barcode.', 409);
      }

      const existingBarcodeRow = await tx.labSampleTracking.findUnique({
        where: { sampleBarcode: normalizedBarcode },
      });
      if (existingBarcodeRow && existingBarcodeRow.marketplaceBookingId !== currentBooking.id) {
        throw new AppError(
          ErrorCodes.CONFLICT,
          'This sample barcode is already assigned to another booking. Every sample must have a unique barcode.',
          409
        );
      }
      if (
        isRecollectionCycle &&
        normalizedBarcode === existingSample?.sampleBarcode
      ) {
        throw new AppError(ErrorCodes.CONFLICT, 'A recollected sample must use a new barcode.', 409);
      }

      if (input.status === 'REPORT_READY') {
        const activeReport = await tx.medicalDocument.findFirst({
          where: {
            marketplaceBookingId: currentBooking.id,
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
      const event = {
        id: crypto.randomUUID(),
        status: input.status,
        sampleBarcode: normalizedBarcode,
        sampleType: resolvedSampleType,
        reasonEncrypted: this.encryptSampleField(input.reason),
        notesEncrypted: this.encryptSampleField(input.notes),
        collectorNameEncrypted: this.encryptSampleField(input.collectorName),
        actorUserId: userId,
        actorName: labProfile.displayName,
        timestamp: now.toISOString(),
      };
      const eventHistoryJson = JSON.stringify([...previousEvents, event]);

      const collectorMobileInput = input.collectorMobile ?? input.collectorPhone;
      const data = {
        sampleType: resolvedSampleType,
        sampleBarcode: normalizedBarcode,
        collectionMode: resolvedCollectionMode,
        collectorNameEncrypted:
          input.collectorName !== undefined
            ? this.encryptSampleField(input.collectorName)
            : existingSample?.collectorNameEncrypted ?? this.encryptSampleField(existingSample?.collectorName),
        collectorMobileEncrypted:
          collectorMobileInput !== undefined
            ? this.encryptSampleField(collectorMobileInput)
            : existingSample?.collectorMobileEncrypted ?? this.encryptSampleField(existingSample?.collectorMobile),
        collectionAddressEncrypted:
          input.collectionAddress !== undefined
            ? this.encryptSampleField(input.collectionAddress)
            : existingSample?.collectionAddressEncrypted ?? this.encryptSampleField(existingSample?.collectionAddress ?? currentBooking.serviceAddressLine ?? null),
        collectionNotesEncrypted:
          input.notes !== undefined
            ? this.encryptSampleField(input.notes)
            : existingSample?.collectionNotesEncrypted ?? this.encryptSampleField(existingSample?.collectionNotes),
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
        collectedAt: input.status === 'SAMPLE_COLLECTED' ? now : existingSample?.collectedAt ?? null,
        receivedAtLabAt: isRecollectionCycle ? null : input.status === 'RECEIVED_AT_LAB' ? now : existingSample?.receivedAtLabAt ?? null,
        processingStartedAt: isRecollectionCycle ? null : input.status === 'PROCESSING' ? now : existingSample?.processingStartedAt ?? null,
        reportReadyAt: isRecollectionCycle ? null : input.status === 'REPORT_READY' ? now : existingSample?.reportReadyAt ?? null,
        recollectionRequiredAt: input.status === 'RECOLLECTION_REQUIRED' ? now : isRecollectionCycle ? null : existingSample?.recollectionRequiredAt ?? null,
        rejectedAt: input.status === 'REJECTED' ? now : isRecollectionCycle ? null : existingSample?.rejectedAt ?? null,
        eventHistoryJson,
        updatedByUserId: userId,
      };

      const saved = existingSample
        ? await tx.labSampleTracking.update({ where: { id: existingSample.id }, data })
        : await tx.labSampleTracking.create({
            data: {
              marketplaceBookingId: currentBooking.id,
              partnerProfileId: labProfile.id,
              patientId: patient.id,
              patientUserId: patient.userId,
              ...data,
            },
          });

      // Keep normalized custody history atomic with the legacy status update.
      await tx.labSampleCustodyEvent.create({
        data: {
          labSampleTrackingId: saved.id,
          eventType: isRecollectionCycle ? 'RECOLLECTION_COLLECTED' : existingSample ? 'STATUS_TRANSITION' : 'SAMPLE_REGISTERED',
          fromStatus: existingSample?.status ?? null,
          toStatus: input.status,
          actorUserId: userId,
          actorRole: String(role),
          barcode: normalizedBarcode,
          scanMethod: null,
          specimenCondition: null,
          exceptionCode: input.status === 'REJECTED' || input.status === 'RECOLLECTION_REQUIRED'
            ? input.status
            : null,
          occurredAt: now,
        },
      });

      await auditService.record({
        actorId: userId,
        action: AuditAction.MARKETPLACE_BOOKING_STATUS_UPDATED,
        resourceType: 'LabSampleTracking',
        resourceId: saved.id,
        ipAddress: trace?.ipAddress,
        userAgent: trace?.userAgent,
        details: {
          bookingId: currentBooking.id,
          partnerProfileId: labProfile.id,
          sampleBarcode: normalizedBarcode,
          sampleType: input.sampleType,
          status: input.status,
        },
      }, tx);
      return saved;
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
    const input = parseOrThrowMedicalValidation(
      uploadLabPartnerReportSchema,
      rawBody
    );

    const booking = await prisma.marketplaceBooking.findUnique({
      where: { id: input.bookingId },
    });

    if (!booking) {
      throw new AppError(
        ErrorCodes.RESOURCE_NOT_FOUND,
        'Referenced laboratory booking was not found.',
        404
      );
    }

    // Strict Isolation Rule: Lab Partner A can NEVER upload or associate a report
    // with Lab Partner B's booking or an unrelated patient.
    if (booking.partnerProfileId !== labProfile.id) {
      await auditService.record({
        actorId: userId,
        action: AuditAction.UNAUTHORIZED_ACCESS_BLOCKED,
        resourceType: 'MarketplaceBooking',
        resourceId: input.bookingId,
        ipAddress: trace?.ipAddress,
        userAgent: trace?.userAgent,
        details: {
          reason:
            'Cross-laboratory booking report upload attempt blocked (booking belongs to another partner)',
          attemptingPartnerProfileId: labProfile.id,
        },
      });
      throw new AppError(
        ErrorCodes.INSUFFICIENT_PERMISSIONS,
        'Access denied: You can only upload lab reports for bookings assigned to your own verified laboratory.',
        403
      );
    }

    if (!ELIGIBLE_LAB_REPORT_UPLOAD_BOOKING_STATUSES.has(booking.bookingStatus)) {
      throw new AppError(
        ErrorCodes.VALIDATION_ERROR,
        `Booking status ${booking.bookingStatus} is not eligible for lab report upload. The partner must start the service before attaching a report.`,
        422
      );
    }

    const existingActiveReport = await prisma.medicalDocument.findFirst({
      where: {
        marketplaceBookingId: booking.id,
        partnerProfileId: labProfile.id,
        sourceType: MedicalDocumentSourceType.LAB_PARTNER_UPLOADED,
        status: MedicalDocumentStatus.ACTIVE,
      },
    });
    if (existingActiveReport) {
      throw new AppError(
        ErrorCodes.CONFLICT,
        'An active lab report already exists for this booking. Contact the admin before replacing it.',
        409
      );
    }

    const sampleTracking = await prisma.labSampleTracking.findUnique({
      where: { marketplaceBookingId: booking.id },
    });
    if (!sampleTracking || sampleTracking.status !== 'PROCESSING') {
      throw new AppError(
        ErrorCodes.VALIDATION_ERROR,
        'Record sample collection, receipt at the laboratory, and processing before uploading the report.',
        422
      );
    }
    if (input.sampleBarcode && input.sampleBarcode.trim().toUpperCase() !== sampleTracking.sampleBarcode) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, 'Report barcode does not match the tracked sample.', 422);
    }
    if (input.sampleType && input.sampleType !== sampleTracking.sampleType) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, 'Report sample type does not match the tracked sample.', 422);
    }


    const patient = await prisma.patient.findUnique({
      where: { id: booking.patientId },
    });

    if (!patient) {
      throw new AppError(
        ErrorCodes.RESOURCE_NOT_FOUND,
        'Patient record associated with this booking was not found.',
        404
      );
    }

    // Verify optional patientId parameter matches the booking's actual patient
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
          reason:
            'Laboratory report upload patient identity mismatch against booking patient',
          bookingId: booking.id,
        },
      });
      throw new AppError(
        ErrorCodes.INSUFFICIENT_PERMISSIONS,
        'Patient identity does not match the patient linked to this laboratory booking.',
        403
      );
    }

    // Lab reports are added to the patient's clinical record; require active, explicit care-record consent.
    await this.ensureCareRecordConsent(patient.userId, patient.id, false, trace);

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

    // Store in the patient's private opaque folder inside "AYUVDWAR Medical Reports"
    const uploadResult = await this.storageProvider.uploadPatientDocument({
      opaquePatientUuid: patient.id,
      documentId,
      safeFileName,
      mimeType: input.mimeType,
      fileBuffer,
      checksumSha256,
    });

    const { createdDoc, updatedSampleRow } = await prisma.$transaction(async (tx) => {
      const currentSample = await tx.labSampleTracking.findUnique({
        where: { marketplaceBookingId: booking.id },
      });
      if (
        !currentSample ||
        currentSample.status !== 'PROCESSING' ||
        currentSample.sampleBarcode !== sampleTracking.sampleBarcode
      ) {
        throw new AppError(
          ErrorCodes.CONFLICT,
          'The tracked sample changed before the report was saved. Refresh the booking and retry.',
          409
        );
      }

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

      const now = new Date();
      const reportReadyEvent = {
        id: crypto.randomUUID(),
        status: 'REPORT_READY',
        sampleBarcode: currentSample.sampleBarcode,
        sampleType: currentSample.sampleType,
        notesEncrypted: this.encryptSampleField(input.title),
        actorUserId: userId,
        actorName: labProfile.displayName,
        timestamp: now.toISOString(),
      };
      const updatedSampleRow = await tx.labSampleTracking.update({
        where: { id: currentSample.id },
        data: {
          status: 'REPORT_READY',
          statusReasonEncrypted: null,
          collectorNameEncrypted:
            currentSample.collectorNameEncrypted ?? this.encryptSampleField(currentSample.collectorName),
          collectorMobileEncrypted:
            currentSample.collectorMobileEncrypted ?? this.encryptSampleField(currentSample.collectorMobile),
          collectionAddressEncrypted:
            currentSample.collectionAddressEncrypted ?? this.encryptSampleField(currentSample.collectionAddress ?? booking.serviceAddressLine ?? null),
          collectionNotesEncrypted:
            currentSample.collectionNotesEncrypted ?? this.encryptSampleField(currentSample.collectionNotes),
          collectorName: null,
          collectorMobile: null,
          collectionAddress: null,
          collectionNotes: null,
          statusReason: null,
          reportReadyAt: now,
          eventHistoryJson: JSON.stringify([
            ...this.parseSampleEventHistory(currentSample.eventHistoryJson),
            reportReadyEvent,
          ]),
          updatedByUserId: userId,
        },
      });

      // Report release is a custody milestone too; keep it atomic with the sample update.
      await tx.labSampleCustodyEvent.create({
        data: {
          labSampleTrackingId: currentSample.id,
          eventType: 'REPORT_READY',
          fromStatus: currentSample.status,
          toStatus: 'REPORT_READY',
          actorUserId: userId,
          actorRole: String(role),
          barcode: currentSample.sampleBarcode,
          scanMethod: null,
          specimenCondition: null,
          exceptionCode: null,
          occurredAt: now,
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
          sampleBarcode: currentSample.sampleBarcode,
        },
      }, tx);

      return { createdDoc, updatedSampleRow };
    });

    return {
      ...this.formatDocumentResponse(createdDoc),
      sampleStatus: 'REPORT_READY',
      sampleBarcode: updatedSampleRow.sampleBarcode,
      sampleTracking: this.formatSampleTrackingResponse(updatedSampleRow),
      patientNotificationStatus: 'DELIVERED_TO_PATIENT_RECORDS',
      patientCode: patient.patientId,
      patientFullName: patient.fullName,
    };
  }

  async listLabPartnerUploadedReports(userId: string, role: UserRole) {
    this.assertNotFinanceAdmin(role);
    const labProfile = await this.resolveVerifiedLabPartnerProfile(userId);

    const docs = await prisma.medicalDocument.findMany({
      where: {
        partnerProfileId: labProfile.id,
        sourceType: MedicalDocumentSourceType.LAB_PARTNER_UPLOADED,
        status: MedicalDocumentStatus.ACTIVE,
      },
      orderBy: { createdAt: 'desc' },
    });

    const patientIds = Array.from(new Set(docs.map((doc) => doc.patientId)));
    const patients = patientIds.length > 0
      ? await prisma.patient.findMany({
          where: { id: { in: patientIds } },
        })
      : [];
    const patientsById = new Map(patients.map((patient) => [patient.id, patient]));

    const items = docs.map((doc) => {
      const patient = patientsById.get(doc.patientId);
      return {
        ...this.formatDocumentResponse(doc),
        patientCode: patient?.patientId ?? 'PATIENT',
        patientFullName: patient?.fullName ?? 'Patient',
      };
    });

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
