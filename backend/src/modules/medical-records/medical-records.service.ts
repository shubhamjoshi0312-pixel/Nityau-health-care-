import crypto from 'node:crypto';
import {
  AuditAction,
  ConsentPurpose,
  MarketplaceBookingStatus,
  MedicalDocumentCategory,
  MedicalDocumentSourceType,
  MedicalDocumentStatus,
  LabSpecimenStatus,
  PartnerCategory,
  PartnerVerificationStatus,
  ServiceDeliveryMode,
} from '@prisma/client';
import { AppError as BaseAppError } from '../../common/errors/app-error.js';
import { cryptoUtil, decryptFieldAes256Gcm, encryptFieldAes256Gcm } from '../../common/utils/crypto.util.js';
import { type ErrorCode, ErrorCodes } from '../../common/errors/error-codes.js';

class AppError extends BaseAppError {
  constructor(code: ErrorCode, message: string, statusCode = 500, details?: unknown) {
    super(message, statusCode, code, details);
  }
}
import { auditService } from '../../common/services/audit.service.js';
import { notifyPatientForMarketplaceBooking } from '../patient/patient-notifications.service.js';
import { UserRole } from '../../common/types/roles.enum.js';
import { prisma, runSerializableTransaction } from '../../database/prisma.js';
import { patientService } from '../patient/patient.service.js';
import { googleDriveStorageProvider } from './google-drive-storage.provider.js';
import {
  createMedicalDocumentShareSchema,
  createLabStaffMembershipSchema,
  assignLabCollectorSchema,
  collectorAssignmentDecisionSchema,
  collectorLocationUpdateSchema,
  collectorLocationConsentSchema,
  collectorAssignmentStatusSchema,
  collectorPickupOtpVerificationSchema,
  collectorLiveAvailabilitySchema,
  collectorSpecimenScanSchema,
  patientCollectorLocationConsentSchema,
  patientPickupLocationUpdateSchema,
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
import { hasCompletedLabSampleProcessingCycle, isAllowedLabSampleTransition, resolveLabCollectionMode } from './lab-sample-workflow.js';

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

  async listCollectorLabAssignments(userId: string, role: UserRole) {
    if (role !== UserRole.PHLEBOTOMIST) throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Only an enrolled PHLEBOTOMIST can view collector assignments.', 403);
    const membership = await prisma.labPartnerStaff!.findUnique({ where: { userId } });
    if (!membership || !membership.isActive || !membership.approvedAt) {
      throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'You are not an active, approved collector for a laboratory.', 403);
    }
    const assignments = await prisma.labCollectorAssignment!.findMany({
      where: { staffMembershipId: membership.id },
      orderBy: { createdAt: 'desc' },
    });
    return assignments.map((assignment: any) => ({
      id: assignment.id,
      bookingId: assignment.bookingId,
      status: assignment.status,
      createdAt: assignment.createdAt instanceof Date ? assignment.createdAt.toISOString() : String(assignment.createdAt),
      trackingStoppedAt: assignment.trackingStoppedAt ? (assignment.trackingStoppedAt instanceof Date ? assignment.trackingStoppedAt.toISOString() : String(assignment.trackingStoppedAt)) : null,
      collectorLocationConsent: Boolean(assignment.collectorLocationConsentAt),
    }));
  }

  async listLabCollectorAssignments(userId: string, role: UserRole) {
    if (role !== UserRole.LAB) throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Only the laboratory can view its collector assignments.', 403);
    const profile = await this.resolveVerifiedLabPartnerProfile(userId);
    if (profile.licenseExpiryDate <= new Date()) {
      throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Laboratory licence has expired; assignment access is blocked.', 403);
    }
    const assignments = await prisma.labCollectorAssignment!.findMany({
      where: { partnerProfileId: profile.id },
      orderBy: { createdAt: 'desc' },
    });
    return Promise.all(assignments.map(async (assignment: any) => {
      const membership = await prisma.labPartnerStaff!.findUnique({ where: { id: assignment.staffMembershipId } });
      const staff = membership ? await prisma.user.findUnique({ where: { id: membership.userId } }) : null;
      return {
        id: assignment.id,
        bookingId: assignment.bookingId,
        staffMembershipId: assignment.staffMembershipId,
        collectorName: staff?.fullName ?? 'Assigned collector',
        status: assignment.status,
        createdAt: assignment.createdAt instanceof Date ? assignment.createdAt.toISOString() : String(assignment.createdAt),
        trackingStoppedAt: assignment.trackingStoppedAt ? (assignment.trackingStoppedAt instanceof Date ? assignment.trackingStoppedAt.toISOString() : String(assignment.trackingStoppedAt)) : null,
      };
    }));
  }

  async listLabStaffMemberships(userId: string, role: UserRole) {
    if (role !== UserRole.LAB) throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Only the laboratory can view its collector roster.', 403);
    const profile = await this.resolveVerifiedLabPartnerProfile(userId);
    if (profile.licenseExpiryDate <= new Date()) {
      throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Laboratory licence has expired; collector roster access is blocked.', 403);
    }
    const memberships = await prisma.labPartnerStaff!.findMany({
      where: { partnerProfileId: profile.id, isActive: true },
      orderBy: { createdAt: 'desc' },
    });
    const roster = await Promise.all(memberships.map(async (membership: any) => {
      const staff = await prisma.user.findUnique({ where: { id: membership.userId } });
      if (!staff || !staff.isActive || staff.role !== UserRole.PHLEBOTOMIST) return null;
      return { id: membership.id, userId: staff.id, fullName: staff.fullName, isActive: membership.isActive, approvedAt: membership.approvedAt };
    }));
    return roster.filter(Boolean);
  }

  async createLabStaffMembership(userId: string, role: UserRole, rawBody: unknown) {
    if (role !== UserRole.LAB) throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Only the verified lab owner can register its collectors.', 403);
    const profile = await this.resolveVerifiedLabPartnerProfile(userId);
    if (profile.licenseExpiryDate <= new Date()) {
      throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Laboratory licence has expired; collector enrollment is blocked.', 403);
    }
    const input = parseOrThrowMedicalValidation(createLabStaffMembershipSchema, rawBody);
    const staff = input.staffUserId
      ? await prisma.user.findUnique({ where: { id: input.staffUserId } })
      : await prisma.user.findUnique({ where: { mobile: input.staffMobile! } });
    if (!staff || !staff.isActive || staff.role !== UserRole.PHLEBOTOMIST) {
      throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Collector must be an active PHLEBOTOMIST account.', 403);
    }
    const existingMembership = await prisma.labPartnerStaff!.findUnique({ where: { userId: staff.id } });
    if (existingMembership && existingMembership.partnerProfileId !== profile.id) {
      throw new AppError(ErrorCodes.CONFLICT, 'This collector is already registered with another laboratory.', 409);
    }
    const existing = await prisma.labPartnerStaff!.findUnique({ where: { userId: staff.id } });
    if (existing && existing.partnerProfileId !== profile.id) {
      throw new AppError(ErrorCodes.CONFLICT, 'This collector is already registered with another laboratory.', 409);
    }
    if (existing?.isActive) {
      // A lab may submit an enrollment request, but cannot approve or reset an existing approval.
      return existing;
    }
    const membership = existing
      ? await prisma.labPartnerStaff!.update({
          where: { id: existing.id },
          data: { isActive: true, approvedByUserId: null, approvedAt: null },
        })
      : await prisma.labPartnerStaff!.create({
          data: { partnerProfileId: profile.id, userId: staff.id, isActive: true, approvedByUserId: null, approvedAt: null },
        });
    await auditService.record({ actorId: userId, action: AuditAction.PARTNER_PROFILE_UPDATED, resourceType: 'LabPartnerStaff', resourceId: membership.id, details: { partnerProfileId: profile.id, staffUserId: staff.id, action: 'LAB_COLLECTOR_ENROLLMENT_REQUESTED' } });
    return membership;
  }

  async listPendingLabStaffMemberships(adminUserId: string, role: UserRole) {
    if (!new Set<UserRole>([UserRole.SUPER_ADMIN, UserRole.OPERATIONS_ADMIN]).has(role)) {
      throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Only Super Admin or Operations Admin can review collector enrollment.', 403);
    }
    const pending = await prisma.labPartnerStaff!.findMany({
      where: { isActive: true, approvedAt: null },
      orderBy: { createdAt: 'asc' },
    });
    const rows = await Promise.all(pending.map(async (membership: any) => {
      const [staff, profile] = await Promise.all([
        prisma.user.findUnique({ where: { id: membership.userId } }),
        prisma.partnerProfile.findUnique({ where: { id: membership.partnerProfileId } }),
      ]);
      if (!staff || !staff.isActive || staff.role !== UserRole.PHLEBOTOMIST || !profile) return null;
      return {
        id: membership.id,
        collectorName: staff.fullName,
        collectorMobile: staff.mobile,
        labName: profile.displayName,
        labCity: profile.serviceCity,
        requestedAt: membership.createdAt,
      };
    }));
    return rows.filter(Boolean);
  }

  async reviewLabStaffMembership(
    adminUserId: string,
    role: UserRole,
    membershipId: string,
    rawBody: unknown
  ) {
    if (!new Set<UserRole>([UserRole.SUPER_ADMIN, UserRole.OPERATIONS_ADMIN]).has(role)) {
      throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Only Super Admin or Operations Admin can approve collector enrollment.', 403);
    }
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody) ||
        typeof (rawBody as Record<string, unknown>).approved !== 'boolean') {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, 'approved must be a boolean.', 422);
    }
    const approved = (rawBody as { approved: boolean }).approved;
    const membership = await prisma.labPartnerStaff!.findUnique({ where: { id: membershipId }, include: { user: true } });
    if (!membership) throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, 'Collector enrollment request not found.', 404);
    if (approved && (!membership.user.isActive || membership.user.role !== UserRole.PHLEBOTOMIST)) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, 'Only an active PHLEBOTOMIST account can be approved as a collector.', 422);
    }
    const updated = await prisma.labPartnerStaff!.update({
      where: { id: membershipId },
      data: approved
        ? { isActive: true, approvedByUserId: adminUserId, approvedAt: new Date() }
        : { isActive: false, approvedByUserId: adminUserId, approvedAt: null },
    });
    await auditService.record({
      actorId: adminUserId,
      action: AuditAction.PARTNER_PROFILE_UPDATED,
      resourceType: 'LabPartnerStaff',
      resourceId: membershipId,
      details: { action: approved ? 'ADMIN_APPROVED_LAB_COLLECTOR' : 'ADMIN_REJECTED_LAB_COLLECTOR', partnerProfileId: membership.partnerProfileId },
    });
    return { id: updated.id, isActive: updated.isActive, approvedAt: updated.approvedAt?.toISOString() ?? null };
  }

  async getMyCollectorAvailability(userId: string, role: UserRole) {
    if (role !== UserRole.PHLEBOTOMIST) {
      throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Only an approved phlebotomist can view collector availability.', 403);
    }
    const membership = await prisma.labPartnerStaff!.findFirst({
      where: { userId, isActive: true, approvedAt: { not: null }, user: { isActive: true, role: UserRole.PHLEBOTOMIST } },
      select: { id: true },
    });
    if (!membership) {
      throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'An active, approved lab membership is required.', 403);
    }
    const row = await prisma.labCollectorAvailability!.findUnique({ where: { staffMembershipId: membership.id } });
    if (row) {
      const now = new Date();
      const stale = row.status !== 'OFFLINE' &&
        (!(row.lastHeartbeatAt instanceof Date) || row.lastHeartbeatAt.getTime() < now.getTime() - 90_000);
      if (stale) {
        await prisma.labCollectorAvailability!.update({
          where: { id: row.id },
          data: { status: 'OFFLINE', etaMinutes: null, availableAt: null },
        });
      }
      return {
        status: stale ? 'OFFLINE' : row.status,
        servicePinCodes: row.servicePinCodes,
        serviceRadiusKm: row.serviceRadiusKm,
        etaMinutes: stale ? null : row.etaMinutes,
        availableAt: stale ? null : row.availableAt?.toISOString?.() ?? null,
        lastHeartbeatAt: row.lastHeartbeatAt?.toISOString?.() ?? null,
      };
    }
    return {
      status: 'OFFLINE',
      servicePinCodes: [],
      serviceRadiusKm: 10,
      etaMinutes: null,
      availableAt: null,
      lastHeartbeatAt: null,
    };
  }

  async updateMyCollectorAvailability(userId: string, role: UserRole, rawBody: unknown) {
    if (role !== UserRole.PHLEBOTOMIST) {
      throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Only an approved phlebotomist can change collector availability.', 403);
    }
    const input = parseOrThrowMedicalValidation(collectorLiveAvailabilitySchema, rawBody);
    const membership = await prisma.labPartnerStaff!.findFirst({
      where: { userId, isActive: true, approvedAt: { not: null }, user: { isActive: true, role: UserRole.PHLEBOTOMIST } },
      select: { id: true },
    });
    if (!membership) {
      throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'An active, approved lab membership is required.', 403);
    }
    if (input.status === 'ONLINE' && input.etaMinutes == null) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, 'Provide an arrival estimate before going online.', 422);
    }
    if (input.status === 'ONLINE') {
      const activeAssignment = await prisma.labCollectorAssignment!.findFirst({
        where: {
          staffMembershipId: membership.id,
          status: { in: ['ASSIGNED', 'ACCEPTED', 'EN_ROUTE', 'ARRIVED'] },
          trackingStoppedAt: null,
        },
      });
      if (activeAssignment) {
        throw new AppError(ErrorCodes.CONFLICT, 'You have an active collection assignment. Complete or decline it before going online.', 409);
      }
    }
    const now = new Date();
    const data = {
      status: input.status,
      servicePinCodes: [...new Set(input.servicePinCodes)],
      serviceRadiusKm: input.serviceRadiusKm,
      etaMinutes: input.status === 'OFFLINE' ? null : (input.etaMinutes ?? null),
      availableAt: input.status === 'BUSY' && input.etaMinutes != null
        ? new Date(now.getTime() + input.etaMinutes * 60_000)
        : null,
      lastHeartbeatAt: now,
    };
    const existing = await prisma.labCollectorAvailability!.findUnique({ where: { staffMembershipId: membership.id } });
    const row = existing
      ? await prisma.labCollectorAvailability!.update({ where: { id: existing.id }, data })
      : await prisma.labCollectorAvailability!.create({ data: { staffMembershipId: membership.id, ...data } });
    await auditService.record({
      actorId: userId,
      action: AuditAction.PARTNER_PROFILE_UPDATED,
      resourceType: 'LabCollectorAvailability',
      resourceId: row.id,
      details: { action: 'COLLECTOR_LIVE_AVAILABILITY_UPDATED', status: input.status, servicePinCodeCount: data.servicePinCodes.length },
    });
    return {
      status: row.status,
      servicePinCodes: row.servicePinCodes,
      serviceRadiusKm: row.serviceRadiusKm,
      etaMinutes: row.etaMinutes,
      availableAt: row.availableAt?.toISOString?.() ?? null,
      lastHeartbeatAt: row.lastHeartbeatAt?.toISOString?.() ?? null,
    };
  }

  async heartbeatMyCollectorAvailability(userId: string, role: UserRole) {
    if (role !== UserRole.PHLEBOTOMIST) {
      throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Only an approved phlebotomist can send an availability heartbeat.', 403);
    }
    const membership = await prisma.labPartnerStaff!.findFirst({
      where: { userId, isActive: true, approvedAt: { not: null }, user: { isActive: true, role: UserRole.PHLEBOTOMIST } },
      select: { id: true },
    });
    if (!membership) {
      throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'An active, approved lab membership is required.', 403);
    }
    const now = new Date();
    const result = await prisma.labCollectorAvailability!.updateMany({
      where: { staffMembershipId: membership.id, status: { in: ['ONLINE', 'BUSY'] } },
      data: { lastHeartbeatAt: now },
    });
    return { heartbeatAccepted: result.count === 1, recordedAt: now.toISOString() };
  }

  async getLabCollectionAvailabilityForPatient(_userId: string, role: UserRole, rawPinCode: unknown) {
    if (role !== UserRole.PATIENT) {
      throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Only authenticated patients can check home collection availability.', 403);
    }
    const pinCode = typeof rawPinCode === 'string' ? rawPinCode.trim() : '';
    if (!/^[1-9]\d{5}$/.test(pinCode)) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, 'A valid six-digit Indian PIN code is required.', 400);
    }
    const now = new Date();
    const heartbeatCutoff = new Date(now.getTime() - 90_000);
    // Return all approved, publicly listed labs serving this PIN so scheduling remains
    // available even when every collector is OFFLINE or has not yet sent a heartbeat.
    const partners = await prisma.partnerProfile!.findMany({
      where: {
        partnerCategory: 'LABORATORY',
        servicePincode: pinCode,
        verificationStatus: 'VERIFIED_APPROVED',
        isPubliclyListed: true,
        isAcceptingBookings: true,
        licenseExpiryDate: { gt: now },
      },
      select: { id: true, isAcceptingBookings: true },
    });
    if (partners.length === 0) return [];
    const partnerIds = partners.map((partner: any) => partner.id);
    const rows = await prisma.labCollectorAvailability!.findMany({
      where: {
        servicePinCodes: { has: pinCode },
        staffMembership: {
          partnerProfileId: { in: partnerIds },
          isActive: true,
          approvedAt: { not: null },
          user: { isActive: true, role: UserRole.PHLEBOTOMIST },
        },
      },
      include: {
        staffMembership: { select: { partnerProfileId: true } },
      },
    });
    const grouped = new Map<string, { partnerProfileId: string; labAccepting: boolean; online: number; busy: number; etaMinutes: number | null; freeInMinutes: number | null }>();
    for (const partner of partners as any[]) {
      grouped.set(partner.id, {
        partnerProfileId: partner.id,
        labAccepting: Boolean(partner.isAcceptingBookings),
        online: 0,
        busy: 0,
        etaMinutes: null,
        freeInMinutes: null,
      });
    }
    for (const row of rows as any[]) {
      const partnerId = row.staffMembership?.partnerProfileId;
      const item = partnerId ? grouped.get(partnerId) : null;
      if (!item) continue;
      const fresh = row.lastHeartbeatAt instanceof Date && row.lastHeartbeatAt >= heartbeatCutoff;
      if (fresh && row.status === 'ONLINE') {
        item.online += 1;
        item.etaMinutes = item.etaMinutes == null ? row.etaMinutes : row.etaMinutes == null ? item.etaMinutes : Math.min(item.etaMinutes, row.etaMinutes);
      } else if (fresh && row.status === 'BUSY') {
        item.busy += 1;
        const freeIn = row.availableAt instanceof Date
          ? Math.max(0, Math.ceil((row.availableAt.getTime() - now.getTime()) / 60_000))
          : row.etaMinutes;
        item.freeInMinutes = item.freeInMinutes == null ? freeIn : freeIn == null ? item.freeInMinutes : Math.min(item.freeInMinutes, freeIn);
      }
    }
    return Array.from(grouped.values()).map((item) => ({
      partnerProfileId: item.partnerProfileId,
      status: item.online > 0 ? 'ONLINE' : item.busy > 0 ? 'BUSY' : 'OFFLINE',
      canInstant: item.labAccepting && item.online > 0,
      canSchedule: item.labAccepting,
      onlineStaffCount: item.online,
      busyStaffCount: item.busy,
      etaMinutes: item.etaMinutes,
      freeInMinutes: item.freeInMinutes,
      checkedAt: now.toISOString(),
    }));
  }

  async scanCollectorSpecimenBarcode(userId: string, role: UserRole, assignmentId: string, rawBody: unknown) {
    if (role !== UserRole.PHLEBOTOMIST) {
      throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Only the assigned phlebotomist can scan a specimen barcode.', 403);
    }
    const input = parseOrThrowMedicalValidation(collectorSpecimenScanSchema, rawBody);
    const assignment = await prisma.labCollectorAssignment!.findFirst({
      where: {
        id: assignmentId,
        status: 'SAMPLE_COLLECTED',
        pickupOtpVerifiedAt: { not: null },
        staffMembership: {
          userId,
          isActive: true,
          approvedAt: { not: null },
          user: { isActive: true, role: UserRole.PHLEBOTOMIST },
        },
      },
      include: {
        booking: {
          select: {
            id: true,
            partnerProfileId: true,
            patientId: true,
            serviceCatalogId: true,
            deliveryMode: true,
            bookingStatus: true,
          },
        },
      },
    });
    if (!assignment?.booking) {
      throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, 'A pickup-verified active collection assignment was not found.', 404);
    }
    const booking = assignment.booking;
    const existingTracking = await prisma.labSampleTracking.findUnique({
      where: { marketplaceBookingId: booking.id },
      select: { status: true },
    });
    if (existingTracking && !['SAMPLE_COLLECTED', 'RECOLLECTION_REQUIRED'].includes(existingTracking.status)) {
      throw new AppError(ErrorCodes.CONFLICT, 'The laboratory has already received or started processing this sample. New vial scans are closed.', 409);
    }
    if (booking.deliveryMode !== ServiceDeliveryMode.SAMPLE_PICKUP) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, 'Specimen barcodes can only be linked to home sample collection bookings.', 400);
    }
    const normalizedBarcode = input.barcode.trim().toUpperCase();
    const testServiceCatalogId = input.testServiceCatalogId ?? booking.serviceCatalogId;
    if (testServiceCatalogId !== booking.serviceCatalogId) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, 'The scanned specimen test does not belong to this booking.', 400);
    }
    const existing = await prisma.labSampleSpecimen!.findUnique({ where: { barcode: normalizedBarcode } });
    if (existing) {
      if (existing.bookingId === booking.id && existing.collectedByUserId === userId) {
        return {
          id: existing.id,
          bookingId: existing.bookingId,
          barcode: existing.barcode,
          specimenType: existing.specimenType,
          status: existing.status,
          collectedAt: existing.collectedAt.toISOString(),
          idempotentReplay: true,
        };
      }
      throw new AppError(ErrorCodes.CONFLICT, 'This vial barcode is already linked to another specimen or booking.', 409);
    }
    let specimen: any;
    try {
      specimen = await prisma.labSampleSpecimen!.create({
        data: {
          bookingId: booking.id,
          partnerProfileId: booking.partnerProfileId,
          patientId: booking.patientId,
          collectedByUserId: userId,
          testServiceCatalogId,
          barcode: normalizedBarcode,
          specimenType: input.specimenType,
          status: 'COLLECTED',
        },
      });
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && (error as { code?: string }).code === 'P2002') {
        throw new AppError(ErrorCodes.CONFLICT, 'This vial barcode was just linked to another specimen. Scan a unique barcode.', 409);
      }
      throw error;
    }
    await auditService.record({
      actorId: userId,
      action: AuditAction.PARTNER_PROFILE_UPDATED,
      resourceType: 'LabSampleSpecimen',
      resourceId: specimen.id,
      details: { bookingId: booking.id, barcode: normalizedBarcode, specimenType: input.specimenType, action: 'SPECIMEN_BARCODE_LINKED' },
    });
    await notifyPatientForMarketplaceBooking(booking.id, {
      type: 'LAB_SPECIMEN_LINKED',
      titleHi: 'सैंपल बारकोड लिंक हो गया',
      titleEn: 'Sample barcode linked',
      bodyHi: 'आपके सैंपल की पहचान सुरक्षित रूप से बुकिंग से जोड़ दी गई है।',
      bodyEn: 'Your specimen barcode has been securely linked to the booking.',
    }, 'specimen:' + specimen.id + ':linked');
    return {
      id: specimen.id,
      bookingId: specimen.bookingId,
      barcode: specimen.barcode,
      specimenType: specimen.specimenType,
      status: specimen.status,
      collectedAt: specimen.collectedAt.toISOString(),
      idempotentReplay: false,
    };
  }

  async listLabSpecimensForBooking(userId: string, role: UserRole, bookingId: string) {
    if (role !== UserRole.LAB) {
      throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Only the owning laboratory can view specimen barcodes.', 403);
    }
    const labProfile = await this.resolveVerifiedLabPartnerProfile(userId);
    const booking = await prisma.marketplaceBooking!.findFirst({
      where: { id: bookingId, partnerProfileId: labProfile.id, partnerCategorySnapshot: 'LABORATORY' },
      select: { id: true },
    });
    if (!booking) {
      throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, 'Laboratory booking not found.', 404);
    }
    const specimens = await prisma.labSampleSpecimen!.findMany({
      where: { bookingId },
      orderBy: { createdAt: 'asc' },
    });
    return specimens.map((row: any) => ({
      id: row.id,
      bookingId: row.bookingId,
      barcode: row.barcode,
      specimenType: row.specimenType,
      status: row.status,
      testServiceCatalogId: row.testServiceCatalogId,
      collectedAt: row.collectedAt.toISOString(),
      receivedAtLabAt: row.receivedAtLabAt?.toISOString?.() ?? null,
    }));
  }

  async assignLabCollector(userId: string, role: UserRole, bookingId: string, rawBody: unknown) {
    if (role !== UserRole.LAB) throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Only the verified laboratory can assign its collector.', 403);
    const profile = await this.resolveVerifiedLabPartnerProfile(userId);
    if (profile.licenseExpiryDate <= new Date()) {
      throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Laboratory licence has expired; collector assignment is blocked.', 403);
    }
    const input = parseOrThrowMedicalValidation(assignLabCollectorSchema, rawBody);
    const booking = await prisma.marketplaceBooking.findUnique({ where: { id: bookingId }, include: { patient: true } });
    if (!booking || booking.partnerProfileId !== profile.id) throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Booking not found for this laboratory.', 404);
    if (booking.deliveryMode !== 'SAMPLE_PICKUP' || ![MarketplaceBookingStatus.PARTNER_ACCEPTED, MarketplaceBookingStatus.IN_PROGRESS].includes(booking.bookingStatus) || booking.paymentStatus !== 'PAID_VERIFIED') {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, 'Collector assignment is available only for paid, accepted home-collection bookings.', 422);
    }
    const membership = await prisma.labPartnerStaff!.findFirst({
      where: { id: input.staffMembershipId, partnerProfileId: profile.id, isActive: true, approvedAt: { not: null }, user: { isActive: true, role: UserRole.PHLEBOTOMIST } },
    });
    if (!membership) throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Collector is not an active, approved member of this laboratory.', 403);
    try {
      const assignment = await prisma.$transaction(async (tx) => {
        const existing = await tx.labCollectorAssignment!.findUnique({ where: { bookingId } });
        const activeForStaff = await tx.labCollectorAssignment!.findFirst({
          where: {
            staffMembershipId: membership.id,
            status: { in: ['ASSIGNED', 'ACCEPTED', 'EN_ROUTE', 'ARRIVED'] },
            trackingStoppedAt: null,
          },
        });
        if (activeForStaff && activeForStaff.bookingId !== bookingId) {
          throw new AppError(ErrorCodes.CONFLICT, 'This collector already has an active home collection. Choose another collector.', 409);
        }
        let saved: any;
        if (existing) {
          const currentSample = await tx.labSampleTracking.findUnique({ where: { marketplaceBookingId: bookingId } });
          const recollectionCanReassign = existing.status === 'SAMPLE_COLLECTED' && currentSample?.status === 'RECOLLECTION_REQUIRED';
          if (!['DECLINED', 'CANCELLED', 'EXPIRED'].includes(existing.status) && !recollectionCanReassign) {
            throw new AppError(ErrorCodes.CONFLICT, 'This booking already has an active or completed collector assignment.', 409);
          }
          const reopened = await tx.labCollectorAssignment!.updateMany({
            where: { id: existing.id, status: existing.status, trackingStoppedAt: existing.trackingStoppedAt },
            data: {
              staffMembershipId: membership.id,
              assignedByUserId: userId,
              status: 'ASSIGNED',
              patientLocationConsentAt: null,
              patientLocationCiphertext: null,
              patientLocationRecordedAt: null,
              collectorLocationConsentAt: null,
              acceptedAt: null,
              declinedAt: null,
              enRouteAt: null,
              arrivedAt: null,
              sampleCollectedAt: null,
              trackingStoppedAt: null,
              pickupOtpHmac: null,
              pickupOtpCiphertext: null,
              pickupOtpExpiresAt: null,
              pickupOtpFailedAttempts: 0,
              pickupOtpLockedUntil: null,
              pickupOtpVerifiedAt: null,
              pickupOtpVerifiedByUserId: null,
            },
          });
          if (reopened.count !== 1) throw new AppError(ErrorCodes.CONFLICT, 'Assignment changed concurrently. Refresh and retry.', 409);
          await tx.labCollectorLocationUpdate!.deleteMany({ where: { assignmentId: existing.id } });
          if (existing.staffMembershipId !== membership.id) {
            await tx.labCollectorAvailability!.updateMany({
              where: { staffMembershipId: existing.staffMembershipId },
              data: { status: 'OFFLINE', etaMinutes: null, availableAt: null },
            });
          }
          saved = await tx.labCollectorAssignment!.findUnique({
            where: { id: existing.id },
            include: { staffMembership: { include: { user: { select: { fullName: true } } } } },
          });
        } else {
          saved = await tx.labCollectorAssignment!.create({
            data: { bookingId, partnerProfileId: profile.id, staffMembershipId: membership.id, assignedByUserId: userId },
            include: { staffMembership: { include: { user: { select: { fullName: true } } } } },
          });
        }
        const now = new Date();
        const availability = await tx.labCollectorAvailability!.findUnique({ where: { staffMembershipId: membership.id } });
        const availabilityData = {
          status: 'BUSY' as const,
          servicePinCodes: availability?.servicePinCodes?.length
            ? availability.servicePinCodes
            : (profile.servicePincode ? [profile.servicePincode] : []),
          serviceRadiusKm: availability?.serviceRadiusKm ?? profile.serviceRadiusKm ?? 10,
          etaMinutes: 15,
          availableAt: new Date(now.getTime() + 15 * 60_000),
          lastHeartbeatAt: now,
        };
        if (availability) {
          await tx.labCollectorAvailability!.update({ where: { id: availability.id }, data: availabilityData });
        } else {
          await tx.labCollectorAvailability!.create({ data: { staffMembershipId: membership.id, ...availabilityData } });
        }
        return saved;
      });
      await auditService.record({ actorId: userId, action: AuditAction.PARTNER_PROFILE_UPDATED, resourceType: 'LabCollectorAssignment', resourceId: assignment.id, details: { bookingId, partnerProfileId: profile.id, staffMembershipId: membership.id, action: 'COLLECTOR_ASSIGNED' } });
      await notifyPatientForMarketplaceBooking(bookingId, {
        type: 'LAB_COLLECTOR_ASSIGNED',
        titleHi: 'सैंपल कलेक्टर नियुक्त हो गया',
        titleEn: 'Sample collector assigned',
        bodyHi: 'आपकी होम कलेक्शन बुकिंग के लिए कलेक्टर नियुक्त किया गया है।',
        bodyEn: 'A collector has been assigned to your home collection booking.',
      }, 'collector:' + assignment.id + ':assigned:' + (assignment.updatedAt?.toISOString?.() ?? assignment.createdAt.toISOString()));
      return assignment;
    } catch (error) {
      if ((error as { code?: string })?.code === 'P2002') throw new AppError(ErrorCodes.CONFLICT, 'This collector is already assigned to another active booking.', 409);
      throw error;
    }
  }

  async respondToLabCollectorAssignment(userId: string, role: UserRole, assignmentId: string, rawBody: unknown) {
    if (role !== UserRole.PHLEBOTOMIST) throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Only the assigned collector can respond.', 403);
    const input = parseOrThrowMedicalValidation(collectorAssignmentDecisionSchema, rawBody);
    const assignment = await prisma.labCollectorAssignment!.findFirst({ where: { id: assignmentId, staffMembership: { userId, isActive: true, user: { isActive: true, role: UserRole.PHLEBOTOMIST } } }, include: { booking: true } });
    if (!assignment || assignment.status !== 'ASSIGNED') throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, 'Active collector assignment not found.', 404);
    const now = new Date();
    const updated = await prisma.labCollectorAssignment!.updateMany({
      where: { id: assignmentId, status: 'ASSIGNED', staffMembership: { userId, isActive: true } },
      data: input.accept
        ? { status: 'ACCEPTED', acceptedAt: now }
        : {
            status: 'DECLINED',
            declinedAt: now,
            trackingStoppedAt: now,
            patientLocationConsentAt: null,
            patientLocationCiphertext: null,
            patientLocationRecordedAt: null,
            collectorLocationConsentAt: null,
          },
    });
    if (updated.count !== 1) throw new AppError(ErrorCodes.CONFLICT, 'Assignment has already changed. Refresh and try again.', 409);
    if (!input.accept) {
      await prisma.labCollectorAvailability!.updateMany({
        where: { staffMembershipId: assignment.staffMembershipId },
        data: { status: 'OFFLINE', etaMinutes: null, availableAt: null },
      });
    }
    await auditService.record({ actorId: userId, action: AuditAction.PARTNER_PROFILE_UPDATED, resourceType: 'LabCollectorAssignment', resourceId: assignmentId, details: { action: input.accept ? 'COLLECTOR_ACCEPTED' : 'COLLECTOR_DECLINED' } });
    await notifyPatientForMarketplaceBooking(assignment.bookingId, {
      type: input.accept ? 'LAB_COLLECTOR_ACCEPTED' : 'LAB_COLLECTOR_DECLINED',
      titleHi: input.accept ? 'कलेक्टर ने बुकिंग स्वीकार की' : 'कलेक्टर उपलब्ध नहीं है',
      titleEn: input.accept ? 'Collector accepted the booking' : 'Collector is unavailable',
      bodyHi: input.accept ? 'कलेक्टर आपकी सैंपल कलेक्शन बुकिंग के लिए आ रहा है।' : 'लैब से दूसरे कलेक्टर की नियुक्ति की प्रतीक्षा करें।',
      bodyEn: input.accept ? 'Your sample collection is being prepared by the assigned collector.' : 'Please wait for the laboratory to assign another collector.',
    }, 'collector:' + assignmentId + ':' + (input.accept ? 'accepted' : 'declined'));
    return { assignmentId, status: input.accept ? 'ACCEPTED' : 'DECLINED' };
  }

  async grantPatientCollectorLocationConsent(userId: string, role: UserRole, bookingId: string, rawBody: unknown) {
    if (role !== UserRole.PATIENT) throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Only the patient can grant location-sharing consent.', 403);
    const booking = await prisma.marketplaceBooking.findFirst({ where: { id: bookingId, patient: { userId } }, include: { labCollectorAssignment: true } });
    if (!booking || booking.deliveryMode !== 'SAMPLE_PICKUP' || !booking.labCollectorAssignment || !['ACCEPTED', 'EN_ROUTE', 'ARRIVED'].includes(booking.labCollectorAssignment.status)) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, 'There is no active home-collection assignment for this booking.', 422);
    }
    const input = parseOrThrowMedicalValidation(patientCollectorLocationConsentSchema, rawBody);
    const now = new Date();
    await prisma.labCollectorAssignment!.update({
      where: { id: booking.labCollectorAssignment.id },
      data: input.granted
        ? { patientLocationConsentAt: now }
        : { patientLocationConsentAt: null, patientLocationCiphertext: null, patientLocationRecordedAt: null },
    });
    await auditService.record({ actorId: userId, action: AuditAction.PARTNER_PROFILE_UPDATED, resourceType: 'LabCollectorAssignment', resourceId: booking.labCollectorAssignment.id, details: { action: input.granted ? 'PATIENT_LOCATION_CONSENT_GRANTED' : 'PATIENT_LOCATION_CONSENT_REVOKED', bookingId } });
    return { bookingId, locationSharing: input.granted ? 'CONSENTED' : 'REVOKED' };
  }



    async updatePatientPickupLocation(userId: string, role: UserRole, bookingId: string, rawBody: unknown) {
    if (role !== UserRole.PATIENT) throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Only the booking patient can share pickup location.', 403);
    const input = parseOrThrowMedicalValidation(patientPickupLocationUpdateSchema, rawBody);
    const booking = await prisma.marketplaceBooking.findFirst({
      where: { id: bookingId, patient: { userId } },
      include: { labCollectorAssignment: true },
    });
    const assignment = booking?.labCollectorAssignment;
    if (!booking || booking.deliveryMode !== 'SAMPLE_PICKUP' || !assignment ||
        !assignment.patientLocationConsentAt ||
        !['ACCEPTED', 'EN_ROUTE', 'ARRIVED'].includes(assignment.status) || assignment.trackingStoppedAt) {
      throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Grant pickup-location consent and ensure the collector assignment is active before sharing GPS.', 403);
    }
    const now = new Date();
    if (assignment.patientLocationRecordedAt && now.getTime() - assignment.patientLocationRecordedAt.getTime() < 10_000) {
      throw new AppError(ErrorCodes.CONFLICT, 'Pickup location updates are limited to one every 10 seconds.', 429);
    }
    const ciphertext = encryptFieldAes256Gcm(JSON.stringify({
      latitude: input.latitude,
      longitude: input.longitude,
      accuracyM: input.accuracyM ?? null,
    }));
    // Conditional row update locks the consent-bearing assignment row. A revoke
    // that wins the race makes this update fail; a revoke after it clears the data.
    const saved = await prisma.$transaction(async (tx) => {
      const guard = await tx.labCollectorAssignment!.updateMany({
        where: {
          id: assignment.id,
          patientLocationConsentAt: assignment.patientLocationConsentAt,
          status: { in: ['ACCEPTED', 'EN_ROUTE', 'ARRIVED'] },
          trackingStoppedAt: null,
          OR: [{ patientLocationRecordedAt: null }, { patientLocationRecordedAt: { lte: new Date(now.getTime() - 10_000) } }],
        },
        data: { patientLocationCiphertext: ciphertext, patientLocationRecordedAt: now },
      });
      return guard.count;
    });
    if (saved !== 1) throw new AppError(ErrorCodes.CONFLICT, 'Pickup-location consent or assignment changed. Refresh and try again.', 409);
    await auditService.record({
      actorId: userId,
      action: AuditAction.PARTNER_PROFILE_UPDATED,
      resourceType: 'LabCollectorAssignment',
      resourceId: assignment.id,
      details: { action: 'PATIENT_PICKUP_LOCATION_UPDATED', bookingId },
    });
    return { bookingId, recordedAt: now.toISOString(), status: 'LOCATION_UPDATED' };
  }

  async getCollectorPatientPickupLocation(userId: string, role: UserRole, assignmentId: string) {
    if (role !== UserRole.PHLEBOTOMIST) throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Only the assigned collector can view pickup location.', 403);
    const assignment = await prisma.labCollectorAssignment!.findFirst({
      where: {
        id: assignmentId,
        staffMembership: { userId, isActive: true, user: { isActive: true, role: UserRole.PHLEBOTOMIST } },
      },
    });
    if (!assignment || !assignment.patientLocationConsentAt ||
        !['ACCEPTED', 'EN_ROUTE', 'ARRIVED'].includes(assignment.status) ||
        assignment.trackingStoppedAt || !assignment.patientLocationCiphertext || !assignment.patientLocationRecordedAt) {
      return { assignmentId, locationSharing: 'NOT_AVAILABLE', location: null };
    }
    const ageMs = Date.now() - assignment.patientLocationRecordedAt.getTime();
    if (ageMs < 0 || ageMs > 2 * 60 * 1000) {
      return { assignmentId, locationSharing: 'STALE', location: null };
    }
    try {
      const location = JSON.parse(decryptFieldAes256Gcm(assignment.patientLocationCiphertext)) as {
        latitude: number; longitude: number; accuracyM: number | null;
      };
      return {
        assignmentId,
        locationSharing: 'LIVE',
        location: { ...location, recordedAt: assignment.patientLocationRecordedAt.toISOString() },
      };
    } catch {
      await prisma.labCollectorAssignment!.update({
        where: { id: assignmentId },
        data: { patientLocationCiphertext: null, patientLocationRecordedAt: null },
      });
      return { assignmentId, locationSharing: 'NOT_AVAILABLE', location: null };
    }
  }

  async setCollectorLocationConsent(userId: string, role: UserRole, assignmentId: string, rawBody: unknown) {
    if (role !== UserRole.PHLEBOTOMIST) throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Only the assigned collector can manage their location consent.', 403);
    const input = parseOrThrowMedicalValidation(collectorLocationConsentSchema, rawBody);
    const assignment = await prisma.labCollectorAssignment!.findFirst({
      where: { id: assignmentId, staffMembership: { userId, isActive: true, user: { isActive: true, role: UserRole.PHLEBOTOMIST } } },
    });
    if (!assignment || !['ACCEPTED', 'EN_ROUTE', 'ARRIVED'].includes(assignment.status) || assignment.trackingStoppedAt) {
      throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, 'Active collector assignment not found.', 404);
    }
    const now = new Date();
    await prisma.labCollectorAssignment!.update({
      where: { id: assignmentId },
      data: input.granted ? { collectorLocationConsentAt: now } : { collectorLocationConsentAt: null },
    });
    if (!input.granted) {
      await prisma.labCollectorLocationUpdate!.deleteMany({ where: { assignmentId } });
    }
    await auditService.record({
      actorId: userId,
      action: AuditAction.PARTNER_PROFILE_UPDATED,
      resourceType: 'LabCollectorAssignment',
      resourceId: assignmentId,
      details: { action: input.granted ? 'COLLECTOR_LOCATION_CONSENT_GRANTED' : 'COLLECTOR_LOCATION_CONSENT_REVOKED' },
    });
    return { assignmentId, locationSharing: input.granted ? 'CONSENTED' : 'REVOKED' };
  }

    async updateCollectorLocation(userId: string, role: UserRole, assignmentId: string, rawBody: unknown) {
    if (role !== UserRole.PHLEBOTOMIST) throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Only the assigned collector can share location.', 403);
    const input = parseOrThrowMedicalValidation(collectorLocationUpdateSchema, rawBody);
    const assignment = await prisma.labCollectorAssignment!.findFirst({
      where: { id: assignmentId, staffMembership: { userId, isActive: true, user: { isActive: true, role: UserRole.PHLEBOTOMIST } } },
    });
    if (!assignment || !['ACCEPTED', 'EN_ROUTE', 'ARRIVED'].includes(assignment.status) || assignment.trackingStoppedAt) {
      throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'No active assignment permits location sharing.', 403);
    }
    if (!assignment.collectorLocationConsentAt) {
      throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Collector must explicitly grant location consent before sharing GPS.', 403);
    }
    const now = new Date();
    const created = await prisma.$transaction(async (tx) => {
      // This conditional write serializes against consent revocation and
      // collection completion. If either wins, no location point is stored.
      const guard = await tx.labCollectorAssignment!.updateMany({
        where: {
          id: assignmentId,
          collectorLocationConsentAt: assignment.collectorLocationConsentAt,
          status: { in: ['ACCEPTED', 'EN_ROUTE', 'ARRIVED'] },
          trackingStoppedAt: null,
        },
        data: { updatedAt: now },
      });
      if (guard.count !== 1) return false;
      const lastLocation = await tx.labCollectorLocationUpdate!.findFirst({
        where: { assignmentId }, orderBy: { recordedAt: 'desc' },
      });
      if (lastLocation && now.getTime() - lastLocation.recordedAt.getTime() < 10_000) {
        throw new AppError(ErrorCodes.CONFLICT, 'Location updates are limited to one every 10 seconds.', 429);
      }
      await tx.labCollectorLocationUpdate!.create({
        data: { assignmentId, latitude: input.latitude, longitude: input.longitude, accuracyM: input.accuracyM, recordedAt: now },
      });
      return true;
    });
    if (!created) throw new AppError(ErrorCodes.CONFLICT, 'Location consent or assignment changed. Refresh before sharing GPS.', 409);
    return { assignmentId, recordedAt: now.toISOString(), status: 'LOCATION_UPDATED' };
  }

    async issuePatientPickupOtp(userId: string, role: UserRole, bookingId: string) {
    if (role !== UserRole.PATIENT) {
      throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Only the booking patient can view the pickup code.', 403);
    }
    const assignment = await prisma.labCollectorAssignment!.findFirst({
      where: {
        bookingId,
        status: 'ARRIVED',
        trackingStoppedAt: null,
        booking: { patient: { userId }, deliveryMode: 'SAMPLE_PICKUP' },
      },
      select: {
        id: true,
        pickupOtpLockedUntil: true,
        pickupOtpHmac: true,
        pickupOtpCiphertext: true,
        pickupOtpExpiresAt: true,
      },
    });
    if (!assignment) {
      throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, 'An arrived collector assignment for this booking was not found.', 404);
    }
    const now = new Date();
    if (assignment.pickupOtpLockedUntil && assignment.pickupOtpLockedUntil > now) {
      throw new AppError(ErrorCodes.CONFLICT, 'Pickup verification is temporarily locked. Please contact support.', 429);
    }
    if (
      assignment.pickupOtpHmac &&
      assignment.pickupOtpCiphertext &&
      assignment.pickupOtpExpiresAt &&
      assignment.pickupOtpExpiresAt > now
    ) {
      return {
        assignmentId: assignment.id,
        pickupOtp: decryptFieldAes256Gcm(assignment.pickupOtpCiphertext),
        expiresAt: assignment.pickupOtpExpiresAt.toISOString(),
        channel: 'IN_APP',
      };
    }
    const otp = crypto.randomInt(1000, 10000).toString();
    const expiresAt = new Date(now.getTime() + 5 * 60 * 1000);
    const updated = await prisma.labCollectorAssignment!.updateMany({
      where: { id: assignment.id, status: 'ARRIVED', trackingStoppedAt: null },
      data: {
        pickupOtpHmac: cryptoUtil.hashOtp(otp, `ayuvdwar:lab-pickup:v1:${assignment.id}`),
        pickupOtpCiphertext: encryptFieldAes256Gcm(otp),
        pickupOtpExpiresAt: expiresAt,
        pickupOtpFailedAttempts: 0,
        pickupOtpLockedUntil: null,
        pickupOtpVerifiedAt: null,
        pickupOtpVerifiedByUserId: null,
      },
    });
    if (updated.count !== 1) {
      throw new AppError(ErrorCodes.CONFLICT, 'The collection assignment changed. Refresh and try again.', 409);
    }
    await auditService.record({
      actorId: userId,
      action: AuditAction.MARKETPLACE_BOOKING_STATUS_UPDATED,
      resourceType: 'LabCollectorAssignment',
      resourceId: assignment.id,
      details: { action: 'PICKUP_OTP_ISSUED', bookingId, expiresAt: expiresAt.toISOString() },
    });
    return { assignmentId: assignment.id, pickupOtp: otp, expiresAt: expiresAt.toISOString(), channel: 'IN_APP' };
  }

  async verifyCollectorPickupOtp(userId: string, role: UserRole, assignmentId: string, rawBody: unknown) {
    if (role !== UserRole.PHLEBOTOMIST) {
      throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Only the assigned collector can verify doorstep pickup.', 403);
    }
    const input = parseOrThrowMedicalValidation(collectorPickupOtpVerificationSchema, rawBody);
    const assignment = await prisma.labCollectorAssignment!.findFirst({
      where: {
        id: assignmentId,
        staffMembership: { userId, isActive: true, approvedAt: { not: null }, user: { isActive: true, role: UserRole.PHLEBOTOMIST } },
      },
    });
    if (!assignment) {
      throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, 'Active collector assignment not found.', 404);
    }
    // A network retry after a committed success is idempotent for the same assigned collector.
    if (assignment.status === 'SAMPLE_COLLECTED' && assignment.pickupOtpVerifiedByUserId === userId && assignment.pickupOtpVerifiedAt) {
      return { assignmentId, status: 'SAMPLE_COLLECTED', trackingStopped: true, replayed: true };
    }
    const now = new Date();
    if (assignment.status !== 'ARRIVED' || assignment.trackingStoppedAt) {
      throw new AppError(ErrorCodes.CONFLICT, 'The collector must mark arrival before verifying sample pickup.', 409);
    }
    if (assignment.pickupOtpLockedUntil && assignment.pickupOtpLockedUntil > now) {
      throw new AppError(ErrorCodes.CONFLICT, 'Too many incorrect codes. Verification is temporarily locked.', 429);
    }
    if (!assignment.pickupOtpHmac || !assignment.pickupOtpExpiresAt || assignment.pickupOtpExpiresAt <= now) {
      throw new AppError(ErrorCodes.VALIDATION_ERROR, 'The pickup code is missing or expired. Ask the patient to refresh the in-app code.', 410);
    }
    const valid = cryptoUtil.verifyOtpHash(
      input.otp,
      `ayuvdwar:lab-pickup:v1:${assignment.id}`,
      assignment.pickupOtpHmac
    );
    if (!valid) {
      const attempts = assignment.pickupOtpFailedAttempts + 1;
      const failed = await prisma.labCollectorAssignment!.updateMany({
        where: {
          id: assignmentId,
          status: 'ARRIVED',
          trackingStoppedAt: null,
          pickupOtpHmac: assignment.pickupOtpHmac,
          pickupOtpFailedAttempts: assignment.pickupOtpFailedAttempts,
        },
        data: {
          pickupOtpFailedAttempts: attempts,
          pickupOtpLockedUntil: attempts >= 5 ? new Date(now.getTime() + 15 * 60 * 1000) : null,
        },
      });
      if (failed.count !== 1) {
        throw new AppError(ErrorCodes.CONFLICT, 'Verification changed concurrently. Refresh and retry.', 409);
      }
      throw new AppError(ErrorCodes.VALIDATION_ERROR, attempts >= 5 ? 'Too many incorrect codes. Try again after 15 minutes.' : 'Incorrect pickup code. Please check the patient app.', attempts >= 5 ? 429 : 422);
    }

    await prisma.$transaction(async (tx) => {
      const consumed = await tx.labCollectorAssignment!.updateMany({
        where: {
          id: assignmentId,
          status: 'ARRIVED',
          trackingStoppedAt: null,
          pickupOtpHmac: assignment.pickupOtpHmac,
          pickupOtpExpiresAt: { gt: now },
          pickupOtpFailedAttempts: { lt: 5 },
          OR: [{ pickupOtpLockedUntil: null }, { pickupOtpLockedUntil: { lte: now } }],
        },
        data: {
          status: 'SAMPLE_COLLECTED',
          sampleCollectedAt: now,
          trackingStoppedAt: now,
          patientLocationConsentAt: null,
          patientLocationCiphertext: null,
          patientLocationRecordedAt: null,
          collectorLocationConsentAt: null,
          pickupOtpHmac: null,
          pickupOtpCiphertext: null,
          pickupOtpExpiresAt: null,
          pickupOtpFailedAttempts: 0,
          pickupOtpLockedUntil: null,
          pickupOtpVerifiedAt: now,
          pickupOtpVerifiedByUserId: userId,
        },
      });
      if (consumed.count !== 1) {
        throw new AppError(ErrorCodes.CONFLICT, 'Pickup code was already used, expired, or the assignment changed.', 409);
      }
      await tx.labCollectorLocationUpdate!.deleteMany({ where: { assignmentId } });
      await auditService.record({
        actorId: userId,
        action: AuditAction.MARKETPLACE_BOOKING_STATUS_UPDATED,
        resourceType: 'LabCollectorAssignment',
        resourceId: assignmentId,
        details: { action: 'PICKUP_OTP_VERIFIED', bookingId: assignment.bookingId, verificationMethod: 'IN_APP_OTP' },
      }, tx);
    });

    try {
      await notifyPatientForMarketplaceBooking(assignment.bookingId, {
        type: 'LAB_SAMPLE_COLLECTED',
        titleHi: 'सैंपल ले लिया गया',
        titleEn: 'Sample collected',
        bodyHi: 'आपका सैंपल सत्यापित करके एकत्र कर लिया गया है।',
        bodyEn: 'Your sample was verified and collected.',
      }, 'collector:' + assignmentId + ':sample_collected');
    } catch {
      // The collection commit is authoritative; notification delivery must not turn it into a false API failure.
    }
    return { assignmentId, status: 'SAMPLE_COLLECTED', trackingStopped: true, replayed: false };
  }

  async updateCollectorAssignmentStatus(userId: string, role: UserRole, assignmentId: string, rawBody: unknown) {
    if (role !== UserRole.PHLEBOTOMIST) throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Only the assigned collector can update collection progress.', 403);
    const input = parseOrThrowMedicalValidation(collectorAssignmentStatusSchema, rawBody);
    const assignment = await prisma.labCollectorAssignment!.findFirst({
      where: { id: assignmentId, staffMembership: { userId, isActive: true, user: { isActive: true, role: UserRole.PHLEBOTOMIST } } },
      include: { staffMembership: { include: { user: { select: { fullName: true } } } } },
    });
    if (!assignment) throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, 'Active collector assignment not found.', 404);
    // A retry after the collector's SAMPLE_COLLECTED write may arrive when the
    // server response or notification was lost. Treat the completed transition
    // as idempotent and re-attempt the deduplicated patient notification.
    if (assignment.trackingStoppedAt) {
      if (assignment.status === 'SAMPLE_COLLECTED' && input.status === 'SAMPLE_COLLECTED') {
        await notifyPatientForMarketplaceBooking(assignment.bookingId, {
          type: 'LAB_SAMPLE_COLLECTED',
          titleHi: 'सैंपल ले लिया गया',
          titleEn: 'Sample collected',
          bodyHi: 'आपका सैंपल एकत्र हो गया है और आगे लैब प्रक्रिया में जाएगा।',
          bodyEn: 'Your sample has been collected and will proceed to laboratory processing.',
        }, 'collector:' + assignmentId + ':sample_collected');
        return { assignmentId, status: 'SAMPLE_COLLECTED', trackingStopped: true, sampleTrackingId: null };
      }
      throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, 'Active collector assignment not found.', 404);
    }
    const allowed = (assignment.status === 'ACCEPTED' && input.status === 'EN_ROUTE') ||
      (assignment.status === 'EN_ROUTE' && input.status === 'ARRIVED') ||
      assignment.status === input.status;
    if (!allowed) throw new AppError(ErrorCodes.VALIDATION_ERROR, "Collector progress must follow Accepted → En route → Arrived. Verify the patient's in-app code to confirm collection.", 422);
    const now = new Date();
    const data = input.status === 'EN_ROUTE'
      ? { status: 'EN_ROUTE' as const, enRouteAt: assignment.enRouteAt ?? now }
      : { status: 'ARRIVED' as const, arrivedAt: assignment.arrivedAt ?? now };
    const changed = await prisma.$transaction(async (tx) => {
      const result = await tx.labCollectorAssignment!.updateMany({
        where: { id: assignmentId, status: assignment.status, trackingStoppedAt: null },
        data,
      });
      if (result.count !== 1) throw new AppError(ErrorCodes.CONFLICT, 'Assignment changed concurrently. Refresh before retrying.', 409);
      return result.count === 1;
    });
    if (!changed) throw new AppError(ErrorCodes.CONFLICT, 'Assignment changed concurrently. Refresh before retrying.', 409);
    await auditService.record({
      actorId: userId,
      action: AuditAction.PARTNER_PROFILE_UPDATED,
      resourceType: 'LabCollectorAssignment',
      resourceId: assignmentId,
      details: { action: 'COLLECTOR_STATUS_UPDATED', assignmentId, status: input.status },
    });
    const notificationCopy = {
      EN_ROUTE: { type: 'LAB_COLLECTOR_EN_ROUTE', hi: 'कलेक्टर रास्ते में है', en: 'Collector is on the way', bodyHi: 'आपकी सैंपल कलेक्शन बुकिंग के लिए कलेक्टर रास्ते में है।', bodyEn: 'The assigned collector is on the way for your sample collection.' },
      ARRIVED: { type: 'LAB_COLLECTOR_ARRIVED', hi: 'कलेक्टर पहुँच गया', en: 'Collector has arrived', bodyHi: 'कलेक्टर ने आपके स्थान पर पहुँचने की सूचना दी है।', bodyEn: 'The collector has marked arrival at your pickup location.' },
    }[input.status];
    await notifyPatientForMarketplaceBooking(assignment.bookingId, {
      type: notificationCopy.type, titleHi: notificationCopy.hi, titleEn: notificationCopy.en,
      bodyHi: notificationCopy.bodyHi, bodyEn: notificationCopy.bodyEn,
    }, 'collector:' + assignmentId + ':' + input.status.toLowerCase());
    return { assignmentId, status: input.status, trackingStopped: false, sampleTrackingId: null };
  }

  async getPatientCollectorTracking(userId: string, role: UserRole, bookingId: string) {
    if (role !== UserRole.PATIENT) throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Only the booking patient can view collector tracking.', 403);
    const booking = await prisma.marketplaceBooking.findFirst({ where: { id: bookingId, patient: { userId } }, include: { labCollectorAssignment: { include: { staffMembership: { include: { user: { select: { fullName: true } } } }, locations: { orderBy: { recordedAt: 'desc' }, take: 1 } } } } });
    const assignment = booking?.labCollectorAssignment;
    if (!booking || !assignment) throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, 'No collector assignment found.', 404);
    const specimens = await prisma.labSampleSpecimen!.findMany({
      where: { bookingId },
      orderBy: { createdAt: 'asc' },
      select: { id: true, barcode: true, specimenType: true, status: true, collectedAt: true, receivedAtLabAt: true },
    });
    const specimenSummary = specimens.map((specimen: any) => ({
      id: specimen.id,
      bookingId: specimen.bookingId,
      barcode: specimen.barcode,
      specimenType: specimen.specimenType,
      status: specimen.status,
      collectedAt: specimen.collectedAt.toISOString(),
      receivedAtLabAt: specimen.receivedAtLabAt?.toISOString?.() ?? null,
    }));
    if (!assignment.collectorLocationConsentAt || !['ACCEPTED', 'EN_ROUTE', 'ARRIVED'].includes(assignment.status) || assignment.trackingStoppedAt) {
      return { assignmentId: assignment.id, status: assignment.status, locationSharing: 'NOT_AVAILABLE', collectorName: assignment.staffMembership.user.fullName, location: null, etaMinutes: null, patientLocationConsent: Boolean(assignment.patientLocationConsentAt), specimens: specimenSummary };
    }
    const latest = assignment.locations[0];
    const locationAgeMs = latest ? Date.now() - latest.recordedAt.getTime() : Number.POSITIVE_INFINITY;
    const fresh = Boolean(latest) && locationAgeMs >= 0 && locationAgeMs <= 2 * 60 * 1000;
    return { assignmentId: assignment.id, status: assignment.status, locationSharing: fresh ? 'LIVE' : 'STALE', collectorName: assignment.staffMembership.user.fullName, location: fresh ? { latitude: Number(latest.latitude), longitude: Number(latest.longitude), accuracyM: latest.accuracyM ? Number(latest.accuracyM) : null, recordedAt: latest.recordedAt.toISOString() } : null, etaMinutes: null, patientLocationConsent: Boolean(assignment.patientLocationConsentAt), specimens: specimenSummary };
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
      const linkedSpecimens = await tx.labSampleSpecimen!.findMany({
        where: { bookingId: currentBooking.id },
        orderBy: { createdAt: 'asc' },
      });
      const activeSpecimens = linkedSpecimens.filter((specimen: any) => specimen.status === LabSpecimenStatus.COLLECTED);
      const primarySpecimen = activeSpecimens[0] ?? null;
      let confirmedAssignment: any = null;

      // Home collection is confirmed only by the authenticated assigned collector.
      // The lab portal can now rely on the scanned vial record and booking details.
      if (input.status === 'SAMPLE_COLLECTED' && currentBooking.deliveryMode === 'SAMPLE_PICKUP') {
        confirmedAssignment = await tx.labCollectorAssignment!.findFirst({
          where: {
            bookingId: currentBooking.id,
            partnerProfileId: labProfile.id,
            status: 'SAMPLE_COLLECTED',
            trackingStoppedAt: { not: null },
            pickupOtpVerifiedAt: { not: null },
          },
          include: {
            staffMembership: { include: { user: { select: { fullName: true } } } },
          },
        });
        if (!confirmedAssignment) {
          throw new AppError(
            ErrorCodes.VALIDATION_ERROR,
            'The assigned collector must verify the patient pickup code before the lab records home collection.',
            422
          );
        }
        if (!input.sampleBarcode && activeSpecimens.length === 0) {
          throw new AppError(
            ErrorCodes.VALIDATION_ERROR,
            'Scan and link at least one vial barcode in the collector app before the lab records sample collection.',
            422
          );
        }
        if (input.sampleBarcode && activeSpecimens.length > 0 &&
          !activeSpecimens.some((specimen: any) => specimen.barcode === input.sampleBarcode!.trim().toUpperCase())) {
          throw new AppError(ErrorCodes.CONFLICT, 'The entered barcode is not linked to this booking. Scan the vial in the collector app first.', 409);
        }
      }

      if (existingSample && existingSample.status === input.status) {
        return existingSample;
      }
      if (!isAllowedLabSampleTransition(existingSample?.status, input.status)) {
        throw new AppError(
          ErrorCodes.CONFLICT,
          existingSample
            ? `Invalid sample status transition from ${existingSample.status} to ${input.status}.`
            : 'A new sample must first be recorded as collected.',
          409
        );
      }
      const derivedSpecimenSampleType = primarySpecimen
        ? primarySpecimen.specimenType === 'URINE'
          ? 'URINE'
          : ['EDTA', 'SERUM', 'FLUORIDE'].includes(primarySpecimen.specimenType)
            ? 'BLOOD'
            : 'OTHER'
        : undefined;
      if (!existingSample && !input.sampleType && !derivedSpecimenSampleType) {
        throw new AppError(
          ErrorCodes.VALIDATION_ERROR,
          'Scan a specimen or choose the sample type before recording the first collection.',
          422
        );
      }
      const resolvedSampleType = input.sampleType ?? existingSample?.sampleType ?? derivedSpecimenSampleType;
      const expectedCollectionMode = resolveLabCollectionMode(String(currentBooking.deliveryMode));
      if (!expectedCollectionMode) {
        throw new AppError(
          ErrorCodes.VALIDATION_ERROR,
          'This booking has an unsupported laboratory collection delivery mode.',
          422
        );
      }
      if (input.collectionMode && input.collectionMode !== expectedCollectionMode) {
        throw new AppError(
          ErrorCodes.VALIDATION_ERROR,
          'Collection mode must match the patient booking delivery mode.',
          422
        );
      }
      const resolvedCollectionMode = expectedCollectionMode;
      if (!resolvedSampleType) {
        throw new AppError(ErrorCodes.VALIDATION_ERROR, 'Sample type is required.', 422);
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
        primarySpecimen?.barcode ||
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
        collectorNameEncrypted: this.encryptSampleField(input.collectorName ?? confirmedAssignment?.staffMembership?.user?.fullName ?? existingSample?.collectorName),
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
            : confirmedAssignment?.staffMembership?.user?.fullName
              ? this.encryptSampleField(confirmedAssignment.staffMembership.user.fullName)
              : existingSample?.collectorNameEncrypted ?? this.encryptSampleField(existingSample?.collectorName),
        collectorMobileEncrypted:
          collectorMobileInput !== undefined
            ? this.encryptSampleField(collectorMobileInput)
            : existingSample?.collectorMobileEncrypted ?? this.encryptSampleField(existingSample?.collectorMobile),
        collectionAddressEncrypted:
          resolvedCollectionMode === 'LAB_WALK_IN'
            ? null
            : input.collectionAddress !== undefined
              ? this.encryptSampleField(input.collectionAddress)
              : existingSample?.collectionAddressEncrypted ?? this.encryptSampleField(currentBooking.serviceAddressLine ?? existingSample?.collectionAddress ?? null),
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

      if (input.status === 'RECEIVED_AT_LAB') {
        await tx.labSampleSpecimen!.updateMany({
          where: { bookingId: input.bookingId, status: LabSpecimenStatus.COLLECTED },
          data: { status: LabSpecimenStatus.RECEIVED_AT_LAB, receivedAtLabAt: new Date() },
        });
      } else if (input.status === 'PROCESSING') {
        await tx.labSampleSpecimen!.updateMany({
          where: { bookingId: input.bookingId, status: LabSpecimenStatus.RECEIVED_AT_LAB },
          data: { status: LabSpecimenStatus.IN_PROCESS },
        });
      } else if (input.status === 'REPORT_READY') {
        await tx.labSampleSpecimen!.updateMany({
          where: { bookingId: input.bookingId, status: LabSpecimenStatus.IN_PROCESS },
          data: { status: LabSpecimenStatus.REPORT_READY },
        });
      } else if (input.status === 'RECOLLECTION_REQUIRED' || input.status === 'REJECTED') {
        await tx.labSampleSpecimen!.updateMany({
          where: {
            bookingId: input.bookingId,
            status: { in: [LabSpecimenStatus.COLLECTED, LabSpecimenStatus.RECEIVED_AT_LAB, LabSpecimenStatus.IN_PROCESS] },
          },
          data: { status: LabSpecimenStatus.REJECTED },
        });
      }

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
          sampleType: resolvedSampleType,
          status: input.status,
        },
      }, tx);
      return saved;
    });

    if (input.status === 'RECEIVED_AT_LAB') {
      const assignment = await prisma.labCollectorAssignment!.findFirst({
        where: { bookingId: input.bookingId, status: 'SAMPLE_COLLECTED' },
        select: { staffMembershipId: true },
      });
      if (assignment) {
        const activeAssignments = await prisma.labCollectorAssignment!.count({
          where: {
            staffMembershipId: assignment.staffMembershipId,
            status: { in: ['ASSIGNED', 'ACCEPTED', 'EN_ROUTE', 'ARRIVED'] },
            trackingStoppedAt: null,
          },
        });
        if (activeAssignments === 0) {
          const availability = await prisma.labCollectorAvailability!.findUnique({
            where: { staffMembershipId: assignment.staffMembershipId },
          });
          if (availability) {
            const now = new Date();
            const heartbeatFresh = availability.lastHeartbeatAt instanceof Date &&
              availability.lastHeartbeatAt.getTime() >= now.getTime() - 90_000;
            await prisma.labCollectorAvailability!.update({
              where: { id: availability.id },
              data: {
                status: heartbeatFresh ? 'ONLINE' : 'OFFLINE',
                etaMinutes: heartbeatFresh ? 25 : null,
                availableAt: null,
                lastHeartbeatAt: heartbeatFresh ? now : availability.lastHeartbeatAt,
              },
            });
          }
        }
      }
    }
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
    const sampleEventStatuses = this.parseSampleEventHistory(sampleTracking.eventHistoryJson).map((event) => event.status);
    if (!hasCompletedLabSampleProcessingCycle(sampleEventStatuses)) {
      throw new AppError(
        ErrorCodes.VALIDATION_ERROR,
        'A lab report requires a verified collection, lab receipt, and processing sequence for the current sample.',
        422
      );
    }
    const linkedSpecimens = await prisma.labSampleSpecimen!.findMany({
      where: { bookingId: booking.id, status: { not: LabSpecimenStatus.REJECTED } },
      select: { status: true },
    });
    if (linkedSpecimens.length > 0 && linkedSpecimens.some((specimen: any) => specimen.status !== 'IN_PROCESS')) {
      throw new AppError(ErrorCodes.CONFLICT, 'Every linked vial must be received and marked in process before the report can be published.', 409);
    }
    if (input.sampleBarcode && input.sampleBarcode.trim().toUpperCase() !== sampleTracking.sampleBarcode) {
      const linkedSpecimen = await prisma.labSampleSpecimen!.findFirst({
        where: { bookingId: booking.id, barcode: input.sampleBarcode.trim().toUpperCase(), status: { not: LabSpecimenStatus.REJECTED } },
        select: { id: true },
      });
      if (!linkedSpecimen) {
        throw new AppError(ErrorCodes.VALIDATION_ERROR, 'Report barcode is not linked to this booking.', 422);
      }
    }
    if (input.sampleType && input.sampleType !== sampleTracking.sampleType) {
      const reportSpecimen = input.sampleBarcode
        ? await prisma.labSampleSpecimen!.findFirst({
            where: { bookingId: booking.id, barcode: input.sampleBarcode.trim().toUpperCase(), status: { not: LabSpecimenStatus.REJECTED } },
            select: { specimenType: true },
          })
        : null;
      const specimenSampleType = reportSpecimen
        ? reportSpecimen.specimenType === 'URINE'
          ? 'URINE'
          : ['EDTA', 'SERUM', 'FLUORIDE'].includes(reportSpecimen.specimenType)
            ? 'BLOOD'
            : 'OTHER'
        : null;
      if (specimenSampleType !== input.sampleType) {
        throw new AppError(ErrorCodes.VALIDATION_ERROR, 'Report sample type does not match the tracked specimen.', 422);
      }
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

    let createdDoc: any;
    let updatedSampleRow: any;
    try {
      ({ createdDoc, updatedSampleRow } = await prisma.$transaction(async (tx) => {
      const currentBooking = await tx.marketplaceBooking.findUnique({
        where: { id: booking.id },
      });
      if (
        !currentBooking ||
        currentBooking.partnerProfileId !== labProfile.id ||
        currentBooking.patientId !== patient.id ||
        !ELIGIBLE_LAB_REPORT_UPLOAD_BOOKING_STATUSES.has(currentBooking.bookingStatus)
      ) {
        throw new AppError(
          ErrorCodes.CONFLICT,
          'The booking was cancelled, changed, or is no longer eligible while the report was uploading. The report was not attached.',
          409
        );
      }

      const currentSample = await tx.labSampleTracking.findUnique({
        where: { marketplaceBookingId: currentBooking.id },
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

      await tx.labSampleSpecimen!.updateMany({
        where: { bookingId: booking.id, status: LabSpecimenStatus.IN_PROCESS },
        data: { status: LabSpecimenStatus.REPORT_READY },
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
      }));
    } catch (error) {
      // Avoid leaving an unreferenced private Drive object if DB persistence fails.
      // If Drive cleanup itself is unavailable, preserve the original DB error;
      // orphan reconciliation remains an operational follow-up.
      try {
        await this.storageProvider.deletePatientDocument({ driveFileId: uploadResult.driveFileId });
      } catch {
        // Do not mask the primary persistence failure with a cleanup failure.
      }
      throw error;
    }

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
