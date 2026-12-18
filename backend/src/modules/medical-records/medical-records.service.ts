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
import { prisma } from '../../database/prisma.js';
import { patientService } from '../patient/patient.service.js';
import { notifyPatientForMarketplaceBooking } from '../patient/patient-notifications.service.js';
import { decryptFieldAes256Gcm, encryptFieldAes256Gcm } from '../../common/utils/crypto.util.js';
import { googleDriveStorageProvider } from './google-drive-storage.provider.js';
import {
  createMedicalDocumentShareSchema,
  createLabStaffMembershipSchema,
  assignLabCollectorSchema,
  collectorAssignmentDecisionSchema,
  collectorLocationUpdateSchema,
  collectorLocationConsentSchema,
  collectorAssignmentStatusSchema,
  patientCollectorLocationConsentSchema,
  patientPickupLocationUpdateSchema,
  decodeAndVerifyMedicalFileBytes,
  listLabPartnerDashboardQuerySchema,
  listPatientMedicalRecordsQuerySchema,
  parseOrThrowMedicalValidation,
  revokeGoogleDriveStorageSchema,
  sanitizeMedicalFileName,
  updateLabSampleStatusSchema,
  uploadLabPartnerReportSchema,
  uploadPatientMedicalRecordSchema,
} from './medical-records.schemas.js';
import type { IPrivateMedicalStorageProvider } from './storage-provider.interface.js';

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
    if (typeof rawJson !== 'string' || !rawJson.trim()) {
      return [];
    }
    try {
      const parsed = JSON.parse(rawJson);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private formatSampleTrackingResponse(row: Record<string, any> | null | undefined) {
    if (!row) return null;
    const toIso = (val: unknown) =>
      val instanceof Date
        ? val.toISOString()
        : typeof val === 'string' && val.trim()
          ? val
          : null;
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
      collectorName: row.collectorName ?? null,
      collectorMobile: row.collectorMobile ?? null,
      collectionAddress: row.collectionAddress ?? null,
      collectionNotes: row.collectionNotes ?? null,
      status: row.status,
      statusReason: row.statusReason ?? null,
      collectedAt: toIso(row.collectedAt),
      receivedAtLabAt: toIso(row.receivedAtLabAt),
      processingStartedAt: toIso(row.processingStartedAt),
      reportReadyAt: toIso(row.reportReadyAt),
      recollectionRequiredAt: toIso(row.recollectionRequiredAt),
      rejectedAt: toIso(row.rejectedAt),
      eventHistory: this.parseSampleEventHistory(row.eventHistoryJson),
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

    const formattedSample = this.formatSampleTrackingResponse(sampleTracking);

    return {
      id: doc.id,
      patientId: doc.patientId,
      patientUserId: doc.patientUserId,
      sourceType: doc.sourceType,
      bookingId: doc.marketplaceBookingId ?? null,
      marketplaceBookingId: doc.marketplaceBookingId ?? null,
      partnerProfileId: doc.partnerProfileId ?? null,
      labPartnerProfileId: doc.partnerProfileId ?? null,
      labId: doc.partnerProfileId ?? null,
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
        (doc.sourceType === MedicalDocumentSourceType.LAB_PARTNER_UPLOADED
          ? 'REPORT_READY'
          : null),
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

    const [allDocs, allShares, patientSampleRows, storageStatus] = await Promise.all([
      prisma.medicalDocument.findMany({
        where: {
          patientUserId,
          status: MedicalDocumentStatus.ACTIVE,
          ...(query.category ? { category: query.category } : {}),
          ...(query.sourceType ? { sourceType: query.sourceType } : {}),
        },
        orderBy: { reportDate: 'desc' },
      }),
      prisma.medicalDocumentShare.findMany({
        where: { patientUserId },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.labSampleTracking.findMany({
        where: { patientUserId },
        orderBy: { updatedAt: 'desc' },
      }),
      this.storageProvider.getConnectionStatus(),
    ]);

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

    const sharesByDocId = new Map<string, Record<string, any>[]>();
    for (const share of allShares) {
      const list = sharesByDocId.get(share.documentId) ?? [];
      list.push(share);
      sharesByDocId.set(share.documentId, list);
    }

    const sampleByBookingId = new Map<string, Record<string, any>>();
    for (const sRow of patientSampleRows) {
      sampleByBookingId.set(sRow.marketplaceBookingId, sRow);
    }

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
        .map((s) => this.formatSampleTrackingResponse(s))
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

    const eligibleCategories = new Set<string>([
      PartnerCategory.DOCTOR,
      PartnerCategory.HOSPITAL_PARTNER,
      PartnerCategory.PHYSIOTHERAPIST,
      PartnerCategory.STAFF_NURSE,
      PartnerCategory.CRITICAL_CARE_NURSE,
      PartnerCategory.ICU_NURSE,
      PartnerCategory.LABORATORY,
    ]);

    return {
      items: verifiedPartners
        .filter((p) => eligibleCategories.has(p.partnerCategory))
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

    const [shares, docs] = await Promise.all([
      prisma.medicalDocumentShare.findMany({
        where: { patientUserId },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.medicalDocument.findMany({
        where: { patientUserId },
      }),
    ]);
    const docById = new Map(docs.map((d) => [d.id, d]));
    const docIds = docs.map((d) => d.id);

    const filteredLogs =
      docIds.length > 0
        ? await prisma.medicalDocumentAccessLog.findMany({
            where: { documentId: { in: docIds } },
            orderBy: { createdAt: 'desc' },
          })
        : [];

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
      accessLogs: filteredLogs.map((log) => {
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
      where: { partnerProfileId: profile.id, isActive: true, approvedAt: { not: null } },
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
    const staff = await prisma.user.findUnique({ where: { id: input.staffUserId } });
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
      const existing = await prisma.labCollectorAssignment!.findUnique({ where: { bookingId } });
      let assignment: any;
      if (existing) {
        if (!['DECLINED', 'CANCELLED', 'EXPIRED'].includes(existing.status)) {
          throw new AppError(ErrorCodes.CONFLICT, 'This booking already has an active or completed collector assignment.', 409);
        }
        const reopened = await prisma.labCollectorAssignment!.updateMany({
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
          },
        });
        if (reopened.count !== 1) throw new AppError(ErrorCodes.CONFLICT, 'Assignment changed concurrently. Refresh and retry.', 409);
        await prisma.labCollectorLocationUpdate!.deleteMany({ where: { assignmentId: existing.id } });
        assignment = await prisma.labCollectorAssignment!.findUnique({
          where: { id: existing.id },
          include: { staffMembership: { include: { user: { select: { fullName: true } } } } },
        });
      } else {
        assignment = await prisma.labCollectorAssignment!.create({
          data: { bookingId, partnerProfileId: profile.id, staffMembershipId: membership.id, assignedByUserId: userId },
          select: { id: true, bookingId: true, status: true, createdAt: true, staffMembership: { select: { user: { select: { fullName: true } } } } },
        });
      }
      await auditService.record({ actorId: userId, action: AuditAction.PARTNER_PROFILE_UPDATED, resourceType: 'LabCollectorAssignment', resourceId: assignment.id, details: { bookingId, partnerProfileId: profile.id, staffMembershipId: membership.id, action: existing ? 'COLLECTOR_REASSIGNED' : 'COLLECTOR_ASSIGNED' } });
      await notifyPatientForMarketplaceBooking(bookingId, {
        type: 'LAB_COLLECTOR_ASSIGNED',
        titleHi: 'सैंपल कलेक्टर नियुक्त हो गया',
        titleEn: 'Sample collector assigned',
        bodyHi: 'आपकी होम कलेक्शन बुकिंग के लिए कलेक्टर नियुक्त किया गया है।',
        bodyEn: 'A collector has been assigned to your home collection booking.',
      }, 'collector:' + assignment.id + ':assigned:' + assignment.createdAt.toISOString());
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

    async updateCollectorAssignmentStatus(userId: string, role: UserRole, assignmentId: string, rawBody: unknown) {
    if (role !== UserRole.PHLEBOTOMIST) throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Only the assigned collector can update collection progress.', 403);
    const input = parseOrThrowMedicalValidation(collectorAssignmentStatusSchema, rawBody);
    const assignment = await prisma.labCollectorAssignment!.findFirst({
      where: { id: assignmentId, staffMembership: { userId, isActive: true, user: { isActive: true, role: UserRole.PHLEBOTOMIST } } },
      include: { staffMembership: { include: { user: { select: { fullName: true } } } } },
    });
    if (!assignment || assignment.trackingStoppedAt) throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, 'Active collector assignment not found.', 404);
    // Fail closed: doorstep patient verification is not implemented yet.
    // Do not permit a collector to mark a sample collected from ARRIVED until
    // a separate, patient-authenticated, single-use arrival OTP is verified.
    const allowed = (assignment.status === 'ACCEPTED' && input.status === 'EN_ROUTE') ||
      (assignment.status === 'EN_ROUTE' && input.status === 'ARRIVED') ||
      assignment.status === input.status;
    if (!allowed) throw new AppError(
      ErrorCodes.VALIDATION_ERROR,
      'Patient doorstep verification is required before sample collection can be confirmed. This step is not enabled yet.',
      422
    );
    const now = new Date();
    const data = input.status === 'EN_ROUTE' ? { status: 'EN_ROUTE' as const, enRouteAt: assignment.enRouteAt ?? now } :
      input.status === 'ARRIVED' ? { status: 'ARRIVED' as const, arrivedAt: assignment.arrivedAt ?? now } :
      { status: 'SAMPLE_COLLECTED' as const, sampleCollectedAt: assignment.sampleCollectedAt ?? now, trackingStoppedAt: now };

    const transactionResult = await prisma.$transaction(async (tx) => {
      // Assignment progress and canonical patient/lab sample tracking must commit
      // together. A missing barcode/tracking row is a hard stop, not a false success.
      if (input.status === 'SAMPLE_COLLECTED') {
        const sample = await tx.labSampleTracking.findUnique({
          where: { marketplaceBookingId: assignment.bookingId },
        });
        if (!sample || sample.partnerProfileId !== assignment.partnerProfileId) {
          throw new AppError(ErrorCodes.CONFLICT, 'Lab sample tracking must be initialized by the assigned laboratory before the collector can complete collection.', 409);
        }
        if (sample.status !== 'SAMPLE_COLLECTED') {
          throw new AppError(ErrorCodes.CONFLICT, 'The lab sample is not in a collectable lifecycle state. Ask the laboratory to review the sample record.', 409);
        }
        const events = this.parseSampleEventHistory(sample.eventHistoryJson);
        const alreadyRecorded = events.some((event: any) =>
          event?.status === 'SAMPLE_COLLECTED' &&
          event?.actorUserId === userId &&
          event?.collectorAssignmentId === assignmentId
        );
        const updatedEvents = alreadyRecorded ? events : [...events, {
          id: crypto.randomUUID(),
          status: 'SAMPLE_COLLECTED',
          sampleBarcode: sample.sampleBarcode,
          sampleType: sample.sampleType,
          reason: null,
          notes: 'Sample collection confirmed by assigned collector.',
          collectorName: assignment.staffMembership.user.fullName,
          actorUserId: userId,
          actorName: assignment.staffMembership.user.fullName,
          collectorAssignmentId: assignmentId,
          timestamp: now.toISOString(),
        }];
        const changed = await tx.labCollectorAssignment!.updateMany({
          where: { id: assignmentId, status: assignment.status, trackingStoppedAt: null },
          data,
        });
        if (changed.count !== 1) throw new AppError(ErrorCodes.CONFLICT, 'Assignment changed concurrently. Refresh before retrying.', 409);
        await tx.labSampleTracking.update({
          where: { id: sample.id },
          data: {
            status: 'SAMPLE_COLLECTED',
            collectedAt: sample.collectedAt ?? now,
            eventHistoryJson: JSON.stringify(updatedEvents),
            updatedByUserId: userId,
          },
        });
        await tx.labCollectorLocationUpdate!.deleteMany({ where: { assignmentId } });
        await tx.labCollectorAssignment!.update({
          where: { id: assignmentId },
          data: { patientLocationConsentAt: null, patientLocationCiphertext: null, patientLocationRecordedAt: null, collectorLocationConsentAt: null },
        });
        return { sampleTrackingId: sample.id };
      }

      const changed = await tx.labCollectorAssignment!.updateMany({
        where: { id: assignmentId, status: assignment.status, trackingStoppedAt: null },
        data,
      });
      if (changed.count !== 1) throw new AppError(ErrorCodes.CONFLICT, 'Assignment changed concurrently. Refresh before retrying.', 409);
      return { sampleTrackingId: null as string | null };
    });

    await auditService.record({
      actorId: userId,
      action: input.status === 'SAMPLE_COLLECTED' ? AuditAction.MARKETPLACE_BOOKING_STATUS_UPDATED : AuditAction.PARTNER_PROFILE_UPDATED,
      resourceType: input.status === 'SAMPLE_COLLECTED' ? 'LabSampleTracking' : 'LabCollectorAssignment',
      resourceId: transactionResult.sampleTrackingId ?? assignmentId,
      details: { action: 'COLLECTOR_STATUS_UPDATED', assignmentId, status: input.status },
    });
    const notificationCopy = {
      EN_ROUTE: { type: 'LAB_COLLECTOR_EN_ROUTE', hi: 'कलेक्टर रास्ते में है', en: 'Collector is on the way', bodyHi: 'आपकी सैंपल कलेक्शन बुकिंग के लिए कलेक्टर रास्ते में है।', bodyEn: 'The assigned collector is on the way for your sample collection.' },
      ARRIVED: { type: 'LAB_COLLECTOR_ARRIVED', hi: 'कलेक्टर पहुँच गया', en: 'Collector has arrived', bodyHi: 'कलेक्टर ने आपके स्थान पर पहुँचने की सूचना दी है।', bodyEn: 'The collector has marked arrival at your pickup location.' },
      SAMPLE_COLLECTED: { type: 'LAB_SAMPLE_COLLECTED', hi: 'सैंपल ले लिया गया', en: 'Sample collected', bodyHi: 'आपका सैंपल एकत्र हो गया है और आगे लैब प्रक्रिया में जाएगा।', bodyEn: 'Your sample has been collected and will proceed to laboratory processing.' },
    }[input.status];
    await notifyPatientForMarketplaceBooking(assignment.bookingId, {
      type: notificationCopy.type,
      titleHi: notificationCopy.hi,
      titleEn: notificationCopy.en,
      bodyHi: notificationCopy.bodyHi,
      bodyEn: notificationCopy.bodyEn,
    }, 'collector:' + assignmentId + ':' + input.status.toLowerCase());
    return { assignmentId, status: input.status, trackingStopped: input.status === 'SAMPLE_COLLECTED', sampleTrackingId: transactionResult.sampleTrackingId };
  }

  async getPatientCollectorTracking(userId: string, role: UserRole, bookingId: string) {
    if (role !== UserRole.PATIENT) throw new AppError(ErrorCodes.INSUFFICIENT_PERMISSIONS, 'Only the booking patient can view collector tracking.', 403);
    const booking = await prisma.marketplaceBooking.findFirst({ where: { id: bookingId, patient: { userId } }, include: { labCollectorAssignment: { include: { staffMembership: { include: { user: { select: { fullName: true } } } }, locations: { orderBy: { recordedAt: 'desc' }, take: 1 } } } } });
    const assignment = booking?.labCollectorAssignment;
    if (!booking || !assignment) throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, 'No collector assignment found.', 404);
    if (!assignment.collectorLocationConsentAt || !['ACCEPTED', 'EN_ROUTE', 'ARRIVED'].includes(assignment.status) || assignment.trackingStoppedAt) {
      return { assignmentId: assignment.id, status: assignment.status, locationSharing: 'NOT_AVAILABLE', collectorName: assignment.staffMembership.user.fullName, location: null, etaMinutes: null, patientLocationConsent: Boolean(assignment.patientLocationConsentAt) };
    }
    const latest = assignment.locations[0];
    const locationAgeMs = latest ? Date.now() - latest.recordedAt.getTime() : Number.POSITIVE_INFINITY;
    const fresh = Boolean(latest) && locationAgeMs >= 0 && locationAgeMs <= 2 * 60 * 1000;
    return { assignmentId: assignment.id, status: assignment.status, locationSharing: fresh ? 'LIVE' : 'STALE', collectorName: assignment.staffMembership.user.fullName, location: fresh ? { latitude: Number(latest.latitude), longitude: Number(latest.longitude), accuracyM: latest.accuracyM ? Number(latest.accuracyM) : null, recordedAt: latest.recordedAt.toISOString() } : null, etaMinutes: null, patientLocationConsent: Boolean(assignment.patientLocationConsentAt) };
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
    const input = parseOrThrowMedicalValidation(
      updateLabSampleStatusSchema,
      rawBody
    );

    const booking = await prisma.marketplaceBooking.findUnique({
      where: { id: bookingId },
    });

    if (!booking) {
      throw new AppError(
        ErrorCodes.RESOURCE_NOT_FOUND,
        'Referenced laboratory booking was not found.',
        404
      );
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
          reason:
            'Cross-laboratory sample status update attempt blocked (booking belongs to another partner)',
          attemptingPartnerProfileId: labProfile.id,
        },
      });
      throw new AppError(
        ErrorCodes.INSUFFICIENT_PERMISSIONS,
        'Access denied: You can only update sample status for bookings assigned to your own verified laboratory.',
        403
      );
    }

    if (!ELIGIBLE_LAB_REPORT_BOOKING_STATUSES.has(booking.bookingStatus)) {
      throw new AppError(
        ErrorCodes.VALIDATION_ERROR,
        `Booking status ${booking.bookingStatus} is not eligible for sample tracking.`,
        422
      );
    }

    // Home sample pickup must be confirmed through the separate patient-side
    // doorstep verification flow. Never trust collectionMode from the request
    // body: derive the collection path from the persisted booking.
    if (
      input.status === 'SAMPLE_COLLECTED' &&
      booking.deliveryMode === 'SAMPLE_PICKUP'
    ) {
      throw new AppError(
        ErrorCodes.VALIDATION_ERROR,
        'Home collection cannot be marked as collected until patient doorstep verification is implemented and completed.',
        422
      );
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

    // Persist collection mode from the booking, never from a partner-supplied
    // request field. SAMPLE_PICKUP is the server-side home-collection mode;
    // facility bookings are recorded as LAB_WALK_IN.
    const trustedCollectionMode =
      booking.deliveryMode === 'SAMPLE_PICKUP'
        ? 'HOME_COLLECTION'
        : 'LAB_WALK_IN';

    const normalizedBarcode = input.sampleBarcode.trim().toUpperCase();

    // Ensure barcode is not already assigned to a different booking
    const existingBarcodeRow = await prisma.labSampleTracking.findUnique({
      where: { sampleBarcode: normalizedBarcode },
    });
    if (
      existingBarcodeRow &&
      existingBarcodeRow.marketplaceBookingId !== booking.id
    ) {
      throw new AppError(
        ErrorCodes.CONFLICT,
        `Sample barcode ${normalizedBarcode} is already assigned to another laboratory booking. Each sample must use a unique barcode.`,
        409
      );
    }

    const existingSample = await prisma.labSampleTracking.findUnique({
      where: { marketplaceBookingId: booking.id },
    });

    const now = new Date();
    const currentEvents = this.parseSampleEventHistory(
      existingSample?.eventHistoryJson
    );
    const newEvent = {
      id: crypto.randomUUID(),
      status: input.status,
      sampleBarcode: normalizedBarcode,
      sampleType: input.sampleType,
      reason: input.reason ?? null,
      notes: input.notes ?? null,
      collectorName: input.collectorName ?? existingSample?.collectorName ?? null,
      collectorMobile: input.collectorMobile ?? existingSample?.collectorMobile ?? null,
      actorUserId: userId,
      actorName: labProfile.displayName,
      timestamp: now.toISOString(),
    };
    const updatedEvents = [...currentEvents, newEvent];

    const statusTimestamps: Record<string, Date | null> = {
      collectedAt:
        input.status === 'SAMPLE_COLLECTED'
          ? now
          : existingSample?.collectedAt ?? now,
      receivedAtLabAt:
        input.status === 'RECEIVED_AT_LAB'
          ? now
          : existingSample?.receivedAtLabAt ?? null,
      processingStartedAt:
        input.status === 'PROCESSING'
          ? now
          : existingSample?.processingStartedAt ?? null,
      reportReadyAt:
        input.status === 'REPORT_READY'
          ? now
          : existingSample?.reportReadyAt ?? null,
      recollectionRequiredAt:
        input.status === 'RECOLLECTION_REQUIRED'
          ? now
          : existingSample?.recollectionRequiredAt ?? null,
      rejectedAt:
        input.status === 'REJECTED'
          ? now
          : existingSample?.rejectedAt ?? null,
    };

    const savedRow = existingSample
      ? await prisma.labSampleTracking.update({
          where: { id: existingSample.id },
          data: {
            sampleType: input.sampleType,
            sampleBarcode: normalizedBarcode,
            collectionMode: trustedCollectionMode,
            collectorName:
              input.collectorName ?? existingSample.collectorName ?? null,
            collectorMobile:
              input.collectorMobile ?? existingSample.collectorMobile ?? null,
            collectionAddress:
              input.collectionAddress ??
              existingSample.collectionAddress ??
              booking.serviceAddressLine ??
              null,
            collectionNotes:
              input.notes ?? existingSample.collectionNotes ?? null,
            status: input.status,
            statusReason:
              input.status === 'RECOLLECTION_REQUIRED' ||
              input.status === 'REJECTED'
                ? input.reason ?? null
                : null,
            ...statusTimestamps,
            eventHistoryJson: JSON.stringify(updatedEvents),
            updatedByUserId: userId,
          },
        })
      : await prisma.labSampleTracking.create({
          data: {
            marketplaceBookingId: booking.id,
            partnerProfileId: labProfile.id,
            patientId: patient.id,
            patientUserId: patient.userId,
            sampleType: input.sampleType,
            sampleBarcode: normalizedBarcode,
            collectionMode: trustedCollectionMode,
            collectorName: input.collectorName ?? null,
            collectorMobile: input.collectorMobile ?? null,
            collectionAddress:
              input.collectionAddress ?? booking.serviceAddressLine ?? null,
            collectionNotes: input.notes ?? null,
            status: input.status,
            statusReason:
              input.status === 'RECOLLECTION_REQUIRED' ||
              input.status === 'REJECTED'
                ? input.reason ?? null
                : null,
            ...statusTimestamps,
            eventHistoryJson: JSON.stringify(updatedEvents),
            updatedByUserId: userId,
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
        reason: input.reason ?? null,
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

    if (!ELIGIBLE_LAB_REPORT_BOOKING_STATUSES.has(booking.bookingStatus)) {
      throw new AppError(
        ErrorCodes.VALIDATION_ERROR,
        `Booking status ${booking.bookingStatus} is not eligible for lab report upload. Booking must be confirmed, accepted, in-progress, or completed.`,
        422
      );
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

    // Duplicate Upload Protection: check existing active reports for this booking
    const existingBookingReports = await prisma.medicalDocument.findMany({
      where: {
        marketplaceBookingId: booking.id,
        partnerProfileId: labProfile.id,
        status: MedicalDocumentStatus.ACTIVE,
      },
      orderBy: { createdAt: 'desc' },
    });

    const exactDuplicate = existingBookingReports.find(
      (doc) => doc.checksumSha256 === checksumSha256
    );
    if (exactDuplicate && !input.replaceExisting) {
      throw new AppError(
        ErrorCodes.CONFLICT,
        'Duplicate lab report upload blocked: This exact report file (identical SHA-256 checksum) has already been uploaded for this booking.',
        409
      );
    }

    const sameTitleDuplicate = existingBookingReports.find(
      (doc) =>
        doc.title.trim().toLowerCase() === input.title.trim().toLowerCase()
    );
    if (sameTitleDuplicate && !input.replaceExisting) {
      throw new AppError(
        ErrorCodes.CONFLICT,
        `A lab report titled "${input.title}" is already active for this booking. Enable "Replace existing report" to upload a revised report version.`,
        409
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

    // If replaceExisting was requested, archive replaced active report(s) for this booking
    if (input.replaceExisting && existingBookingReports.length > 0) {
      const replaceCutoff = new Date();
      for (const oldDoc of existingBookingReports) {
        try {
          await this.storageProvider.deletePatientDocument({
            driveFileId: oldDoc.driveFileId,
          });
        } catch {
          // Best-effort cleanup of replaced Drive object
        }
        await prisma.medicalDocument.update({
          where: { id: oldDoc.id },
          data: {
            status: MedicalDocumentStatus.DELETED,
            deletedAt: replaceCutoff,
            deletedByUserId: userId,
          },
        });
      }
    }

    const createdDoc = await prisma.medicalDocument.create({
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

    // Automatically advance or initialize the booking's LabSampleTracking to REPORT_READY
    const existingSample = await prisma.labSampleTracking.findUnique({
      where: { marketplaceBookingId: booking.id },
    });
    const now = new Date();
    const resolvedBarcode = (
      input.sampleBarcode ||
      existingSample?.sampleBarcode ||
      `NITYA-LAB-${booking.id.slice(0, 8).toUpperCase()}`
    )
      .trim()
      .toUpperCase();
    const resolvedSampleType =
      input.sampleType || existingSample?.sampleType || 'BLOOD';
    const currentEvents = this.parseSampleEventHistory(
      existingSample?.eventHistoryJson
    );
    const reportReadyEvent = {
      id: crypto.randomUUID(),
      status: 'REPORT_READY',
      sampleBarcode: resolvedBarcode,
      sampleType: resolvedSampleType,
      reason: null,
      notes: `Verified lab report uploaded: ${input.title} (${safeFileName})`,
      actorUserId: userId,
      actorName: labProfile.displayName,
      timestamp: now.toISOString(),
    };
    const updatedSampleRow = existingSample
      ? await prisma.labSampleTracking.update({
          where: { id: existingSample.id },
          data: {
            sampleBarcode: resolvedBarcode,
            sampleType: resolvedSampleType,
            status: 'REPORT_READY',
            statusReason: null,
            collectedAt: existingSample.collectedAt ?? now,
            reportReadyAt: now,
            eventHistoryJson: JSON.stringify([
              ...currentEvents,
              reportReadyEvent,
            ]),
            updatedByUserId: userId,
          },
        })
      : await prisma.labSampleTracking.create({
          data: {
            marketplaceBookingId: booking.id,
            partnerProfileId: labProfile.id,
            patientId: patient.id,
            patientUserId: patient.userId,
            sampleType: resolvedSampleType,
            sampleBarcode: resolvedBarcode,
            collectionMode: 'HOME_COLLECTION',
            collectionAddress: booking.serviceAddressLine ?? null,
            status: 'REPORT_READY',
            collectedAt: now,
            reportReadyAt: now,
            eventHistoryJson: JSON.stringify([reportReadyEvent]),
            updatedByUserId: userId,
          },
        });

    await prisma.medicalDocumentAccessLog.create({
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
        sampleBarcode: resolvedBarcode,
        replacedExisting: Boolean(input.replaceExisting),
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

    const docs = await prisma.medicalDocument.findMany({
      where: {
        partnerProfileId: labProfile.id,
        sourceType: MedicalDocumentSourceType.LAB_PARTNER_UPLOADED,
        status: MedicalDocumentStatus.ACTIVE,
      },
      orderBy: { createdAt: 'desc' },
    });

    const uniquePatientIds = Array.from(
      new Set(docs.map((d) => String(d.patientId)).filter(Boolean))
    );
    const patientsList =
      uniquePatientIds.length > 0
        ? await prisma.patient.findMany({
            where: { id: { in: uniquePatientIds } },
          })
        : [];
    const patientById = new Map<string, Record<string, any>>(
      patientsList.map((p: Record<string, any>) => [String(p.id), p])
    );

    const items = docs.map((doc) => {
      const patient = patientById.get(String(doc.patientId));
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
    const validShares = shares.filter((share) => {
      if (share.revokedAt) return false;
      const expMs =
        share.expiresAt instanceof Date
          ? share.expiresAt.getTime()
          : new Date(share.expiresAt).getTime();
      return expMs > nowMs;
    });

    if (validShares.length === 0) {
      return {
        totalActiveCount: 0,
        items: [],
      };
    }

    const docIds = Array.from(
      new Set(validShares.map((s) => String(s.documentId)).filter(Boolean))
    );
    const patientIds = Array.from(
      new Set(validShares.map((s) => String(s.patientId)).filter(Boolean))
    );

    const [docsList, patientsList] = await Promise.all([
      prisma.medicalDocument.findMany({
        where: {
          id: { in: docIds },
          status: MedicalDocumentStatus.ACTIVE,
        },
      }),
      prisma.patient.findMany({
        where: { id: { in: patientIds } },
      }),
    ]);

    const docById = new Map<string, Record<string, any>>(
      docsList.map((d: Record<string, any>) => [String(d.id), d])
    );
    const patientById = new Map<string, Record<string, any>>(
      patientsList.map((p: Record<string, any>) => [String(p.id), p])
    );

    const activeItems = [];
    for (const share of validShares) {
      const doc = docById.get(String(share.documentId));
      if (!doc || doc.status !== MedicalDocumentStatus.ACTIVE) continue;

      const patient = patientById.get(String(share.patientId));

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
    return this.storageProvider.checkConnectionHealth({
      adminUserId,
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

    // Wave 1 (3 counts + 1 storage check)
    const [
      storageStatus,
      totalActiveDocuments,
      totalPatientUploaded,
      totalLabPartnerUploaded,
    ] = await Promise.all([
      this.storageProvider.getConnectionStatus(),
      prisma.medicalDocument.count({
        where: { status: MedicalDocumentStatus.ACTIVE },
      }),
      prisma.medicalDocument.count({
        where: {
          status: MedicalDocumentStatus.ACTIVE,
          sourceType: MedicalDocumentSourceType.PATIENT_UPLOADED,
        },
      }),
      prisma.medicalDocument.count({
        where: {
          status: MedicalDocumentStatus.ACTIVE,
          sourceType: MedicalDocumentSourceType.LAB_PARTNER_UPLOADED,
        },
      }),
    ]);

    // Wave 2 (max 4 concurrent DB queries)
    const [allSampleRows, labPartners, labDocs, allShares] = await Promise.all([
      prisma.labSampleTracking.findMany({
        where: {},
        orderBy: { updatedAt: 'desc' },
        take: 200,
      }),
      prisma.partnerProfile.findMany({
        where: { partnerCategory: PartnerCategory.LABORATORY },
        orderBy: { displayName: 'asc' },
      }),
      prisma.medicalDocument.findMany({
        where: {
          status: MedicalDocumentStatus.ACTIVE,
          sourceType: MedicalDocumentSourceType.LAB_PARTNER_UPLOADED,
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.medicalDocumentShare.findMany({
        where: {},
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    ]);

    const partnerActivityOverview = labPartners.map((lp) => {
      const partnerReports = labDocs.filter((d) => d.partnerProfileId === lp.id);
      const partnerSamples = allSampleRows.filter(
        (s) => s.partnerProfileId === lp.id
      );
      return {
        partnerProfileId: lp.id,
        displayName: lp.displayName,
        serviceCity: lp.serviceCity,
        verificationStatus: lp.verificationStatus,
        uploadedReportCount: partnerReports.length,
        samplesTrackedCount: partnerSamples.length,
        samplesReportReadyCount: partnerSamples.filter(
          (s) => s.status === 'REPORT_READY'
        ).length,
        samplesRecollectionOrRejectedCount: partnerSamples.filter(
          (s) =>
            s.status === 'RECOLLECTION_REQUIRED' || s.status === 'REJECTED'
        ).length,
      };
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
      AuditAction.MARKETPLACE_BOOKING_STATUS_UPDATED,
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
        totalSamplesTracked: allSampleRows.length,
        samplesInProcessing: allSampleRows.filter(
          (s) =>
            s.status === 'SAMPLE_COLLECTED' ||
            s.status === 'RECEIVED_AT_LAB' ||
            s.status === 'PROCESSING'
        ).length,
        samplesReportReady: allSampleRows.filter(
          (s) => s.status === 'REPORT_READY'
        ).length,
        samplesRecollectionOrRejected: allSampleRows.filter(
          (s) =>
            s.status === 'RECOLLECTION_REQUIRED' || s.status === 'REJECTED'
        ).length,
      },
      partnerActivityOverview,
      recentAuditEvents: filteredEvents,
    };
  }
}

export const medicalRecordsService = new MedicalRecordsService();
