import { Router, type Response, type NextFunction } from 'express';
import {
  authenticateToken,
  requireRole,
} from '../../common/middleware/auth.middleware.js';
import type { AuthenticatedRequest } from '../../common/types/common.types.js';
import { UserRole } from '../../common/types/roles.enum.js';
import { sendSuccess } from '../../common/utils/response.util.js';
import { medicalRecordsService } from './medical-records.service.js';

export const medicalRecordsRouter = Router();

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>\"']/g, (character) => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '\"': '&quot;',
      "'": '&#39;',
    };
    return entities[character] ?? character;
  });
}

const PARTNER_LAB_AND_PROVIDER_ROLES: UserRole[] = [
  UserRole.PATIENT,
  UserRole.LAB,
  UserRole.DOCTOR,
  UserRole.STAFF_NURSE,
  UserRole.GDA,
  UserRole.CRITICAL_CARE_NURSE,
  UserRole.ICU_NURSE,
  UserRole.PHYSIOTHERAPIST,
  UserRole.OPERATIONS_ADMIN,
  UserRole.SUPER_ADMIN,
];

// ============================================================================
// 1. PATIENT MEDICAL RECORDS & SHARING ROUTES (/api/v1/patient/medical-records)
// ============================================================================

medicalRecordsRouter.get(
  '/patient/medical-records/providers/verified',
  authenticateToken,
  requireRole(UserRole.PATIENT),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result =
        await medicalRecordsService.listVerifiedHealthcareProvidersForSharing(
          req.user!.id,
          req.user!.role
        );
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

medicalRecordsRouter.get(
  '/patient/medical-records/shares',
  authenticateToken,
  requireRole(UserRole.PATIENT),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result =
        await medicalRecordsService.listPatientSharesAndAccessHistory(
          req.user!.id,
          req.user!.role
        );
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

medicalRecordsRouter.post(
  '/patient/medical-records/shares/:shareId/revoke',
  authenticateToken,
  requireRole(UserRole.PATIENT),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await medicalRecordsService.revokeMedicalDocumentShare(
        req.user!.id,
        req.user!.role,
        req.params.shareId as string,
        {
          ipAddress: req.ip || req.socket?.remoteAddress,
          userAgent: req.get('user-agent'),
        }
      );
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

medicalRecordsRouter.get(
  '/patient/medical-records',
  authenticateToken,
  requireRole(UserRole.PATIENT),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await medicalRecordsService.listPatientMedicalRecords(
        req.user!.id,
        req.user!.role,
        req.query
      );
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

medicalRecordsRouter.post(
  '/patient/medical-records',
  authenticateToken,
  requireRole(UserRole.PATIENT),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const created = await medicalRecordsService.uploadPatientMedicalRecord(
        req.user!.id,
        req.user!.role,
        req.body,
        {
          ipAddress: req.ip || req.socket?.remoteAddress,
          userAgent: req.get('user-agent'),
        }
      );
      sendSuccess(res, created, 201);
    } catch (err) {
      next(err);
    }
  }
);

medicalRecordsRouter.get(
  '/patient/medical-records/:documentId',
  authenticateToken,
  requireRole(UserRole.PATIENT),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const detail = await medicalRecordsService.getPatientMedicalRecordDetail(
        req.user!.id,
        req.user!.role,
        req.params.documentId as string,
        {
          ipAddress: req.ip || req.socket?.remoteAddress,
          userAgent: req.get('user-agent'),
        }
      );
      sendSuccess(res, detail);
    } catch (err) {
      next(err);
    }
  }
);

medicalRecordsRouter.get(
  '/patient/medical-records/:documentId/download',
  authenticateToken,
  requireRole(UserRole.PATIENT),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const downloaded =
        await medicalRecordsService.downloadPatientMedicalRecord(
          req.user!.id,
          req.user!.role,
          req.params.documentId as string,
          {
            ipAddress: req.ip || req.socket?.remoteAddress,
            userAgent: req.get('user-agent'),
          }
        );

      const format = String(req.query.format || '').toLowerCase();
      if (format === 'binary') {
        res.setHeader('Content-Type', downloaded.mimeType);
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${downloaded.safeFileName}"`
        );
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'private, no-store, max-age=0');
        res.status(200).send(downloaded.fileBuffer);
        return;
      }

      sendSuccess(res, {
        document: downloaded.document,
        fileName: downloaded.safeFileName,
        mimeType: downloaded.mimeType,
        fileSizeBytes: downloaded.fileBuffer.byteLength,
        checksumSha256: downloaded.checksumSha256,
        fileContentBase64: downloaded.fileBuffer.toString('base64'),
      });
    } catch (err) {
      next(err);
    }
  }
);

medicalRecordsRouter.delete(
  '/patient/medical-records/:documentId',
  authenticateToken,
  requireRole(UserRole.PATIENT),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const deleted = await medicalRecordsService.deletePatientMedicalRecord(
        req.user!.id,
        req.user!.role,
        req.params.documentId as string,
        {
          ipAddress: req.ip || req.socket?.remoteAddress,
          userAgent: req.get('user-agent'),
        }
      );
      sendSuccess(res, deleted);
    } catch (err) {
      next(err);
    }
  }
);

medicalRecordsRouter.post(
  '/patient/medical-records/:documentId/shares',
  authenticateToken,
  requireRole(UserRole.PATIENT),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const share = await medicalRecordsService.shareMedicalDocumentWithProvider(
        req.user!.id,
        req.user!.role,
        req.params.documentId as string,
        req.body,
        {
          ipAddress: req.ip || req.socket?.remoteAddress,
          userAgent: req.get('user-agent'),
        }
      );
      sendSuccess(res, share, 201);
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// 2. LABORATORY PARTNER & PROVIDER SHARED RECORDS ROUTES (/api/v1/partner/medical-records)
// ============================================================================

medicalRecordsRouter.get(
  '/partner/medical-records/eligible-bookings',
  authenticateToken,
  requireRole(...PARTNER_LAB_AND_PROVIDER_ROLES),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result =
        await medicalRecordsService.listLabPartnerEligibleBookings(
          req.user!.id,
          req.user!.role
        );
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

medicalRecordsRouter.get(
  '/partner/lab-collector-assignments',
  authenticateToken,
  requireRole(UserRole.LAB),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      sendSuccess(res, await medicalRecordsService.listLabCollectorAssignments(req.user!.id, req.user!.role));
    } catch (err) { next(err); }
  }
);

medicalRecordsRouter.get(
  '/partner/lab-staff',
  authenticateToken,
  requireRole(UserRole.LAB),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      sendSuccess(res, await medicalRecordsService.listLabStaffMemberships(req.user!.id, req.user!.role));
    } catch (err) { next(err); }
  }
);

medicalRecordsRouter.post(
  '/partner/lab-staff',
  authenticateToken,
  requireRole(UserRole.LAB),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      sendSuccess(res, await medicalRecordsService.createLabStaffMembership(req.user!.id, req.user!.role, req.body), 201);
    } catch (err) { next(err); }
  }
);

medicalRecordsRouter.get(
  '/admin/lab-staff/pending',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN, UserRole.OPERATIONS_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      sendSuccess(res, await medicalRecordsService.listPendingLabStaffMemberships(req.user!.id, req.user!.role));
    } catch (err) { next(err); }
  }
);

medicalRecordsRouter.patch(
  '/admin/lab-staff/:membershipId/approval',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN, UserRole.OPERATIONS_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      sendSuccess(res, await medicalRecordsService.reviewLabStaffMembership(
        req.user!.id, req.user!.role, req.params.membershipId as string, req.body
      ));
    } catch (err) { next(err); }
  }
);

medicalRecordsRouter.post(
  '/partner/lab-bookings/:bookingId/collector-assignment',
  authenticateToken,
  requireRole(UserRole.LAB),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      sendSuccess(res, await medicalRecordsService.assignLabCollector(req.user!.id, req.user!.role, req.params.bookingId as string, req.body), 201);
    } catch (err) { next(err); }
  }
);


medicalRecordsRouter.get(
  '/collector/lab-assignments',
  authenticateToken,
  requireRole(UserRole.PHLEBOTOMIST),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      sendSuccess(res, await medicalRecordsService.listCollectorLabAssignments(req.user!.id, req.user!.role));
    } catch (err) { next(err); }
  }
);

medicalRecordsRouter.get(
  '/collector/availability',
  authenticateToken,
  requireRole(UserRole.PHLEBOTOMIST),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try { sendSuccess(res, await medicalRecordsService.getMyCollectorAvailability(req.user!.id, req.user!.role)); }
    catch (err) { next(err); }
  }
);

medicalRecordsRouter.put(
  '/collector/availability',
  authenticateToken,
  requireRole(UserRole.PHLEBOTOMIST),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try { sendSuccess(res, await medicalRecordsService.updateMyCollectorAvailability(req.user!.id, req.user!.role, req.body)); }
    catch (err) { next(err); }
  }
);

medicalRecordsRouter.post(
  '/collector/availability/heartbeat',
  authenticateToken,
  requireRole(UserRole.PHLEBOTOMIST),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try { sendSuccess(res, await medicalRecordsService.heartbeatMyCollectorAvailability(req.user!.id, req.user!.role)); }
    catch (err) { next(err); }
  }
);

medicalRecordsRouter.get(
  '/patient/lab-collection/availability',
  authenticateToken,
  requireRole(UserRole.PATIENT),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try { sendSuccess(res, await medicalRecordsService.getLabCollectionAvailabilityForPatient(req.user!.id, req.user!.role, req.query.pincode)); }
    catch (err) { next(err); }
  }
);

medicalRecordsRouter.post(
  '/collector/lab-assignments/:assignmentId/specimens/scan',
  authenticateToken,
  requireRole(UserRole.PHLEBOTOMIST),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try { sendSuccess(res, await medicalRecordsService.scanCollectorSpecimenBarcode(req.user!.id, req.user!.role, req.params.assignmentId, req.body)); }
    catch (err) { next(err); }
  }
);

medicalRecordsRouter.get(
  '/partner/lab-bookings/:bookingId/specimens',
  authenticateToken,
  requireRole(UserRole.LAB_PARTNER),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try { sendSuccess(res, await medicalRecordsService.listLabSpecimensForBooking(req.user!.id, req.user!.role, req.params.bookingId)); }
    catch (err) { next(err); }
  }
);

medicalRecordsRouter.post(
  '/collector/lab-assignments/:assignmentId/respond',
  authenticateToken,
  requireRole(UserRole.PHLEBOTOMIST),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      sendSuccess(res, await medicalRecordsService.respondToLabCollectorAssignment(req.user!.id, req.user!.role, req.params.assignmentId as string, req.body));
    } catch (err) { next(err); }
  }
);


medicalRecordsRouter.post(
  '/collector/lab-assignments/:assignmentId/status',
  authenticateToken,
  requireRole(UserRole.PHLEBOTOMIST),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      sendSuccess(res, await medicalRecordsService.updateCollectorAssignmentStatus(req.user!.id, req.user!.role, req.params.assignmentId as string, req.body));
    } catch (err) { next(err); }
  }
);



medicalRecordsRouter.get(
  '/collector/lab-assignments/:assignmentId/patient-pickup-location',
  authenticateToken,
  requireRole(UserRole.PHLEBOTOMIST),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      sendSuccess(res, await medicalRecordsService.getCollectorPatientPickupLocation(req.user!.id, req.user!.role, req.params.assignmentId as string));
    } catch (err) { next(err); }
  }
);

medicalRecordsRouter.post(
  '/collector/lab-assignments/:assignmentId/pickup-verification/verify',
  authenticateToken,
  requireRole(UserRole.PHLEBOTOMIST),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      sendSuccess(res, await medicalRecordsService.verifyCollectorPickupOtp(req.user!.id, req.user!.role, req.params.assignmentId as string, req.body));
    } catch (err) { next(err); }
  }
);

medicalRecordsRouter.post(
  '/collector/lab-assignments/:assignmentId/location-consent',
  authenticateToken,
  requireRole(UserRole.PHLEBOTOMIST),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      sendSuccess(res, await medicalRecordsService.setCollectorLocationConsent(req.user!.id, req.user!.role, req.params.assignmentId as string, req.body));
    } catch (err) { next(err); }
  }
);

medicalRecordsRouter.post(
  '/collector/lab-assignments/:assignmentId/location',
  authenticateToken,
  requireRole(UserRole.PHLEBOTOMIST),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      sendSuccess(res, await medicalRecordsService.updateCollectorLocation(req.user!.id, req.user!.role, req.params.assignmentId as string, req.body));
    } catch (err) { next(err); }
  }
);

medicalRecordsRouter.post(
  '/patient/lab-bookings/:bookingId/collector-location-consent',
  authenticateToken,
  requireRole(UserRole.PATIENT),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      sendSuccess(res, await medicalRecordsService.grantPatientCollectorLocationConsent(req.user!.id, req.user!.role, req.params.bookingId as string, req.body));
    } catch (err) { next(err); }
  }
);


medicalRecordsRouter.post(
  '/patient/lab-bookings/:bookingId/pickup-verification/issue',
  authenticateToken,
  requireRole(UserRole.PATIENT),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      sendSuccess(res, await medicalRecordsService.issuePatientPickupOtp(req.user!.id, req.user!.role, req.params.bookingId as string));
    } catch (err) { next(err); }
  }
);

medicalRecordsRouter.post(
  '/patient/lab-bookings/:bookingId/collector-pickup-location',
  authenticateToken,
  requireRole(UserRole.PATIENT),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      sendSuccess(res, await medicalRecordsService.updatePatientPickupLocation(req.user!.id, req.user!.role, req.params.bookingId as string, req.body));
    } catch (err) { next(err); }
  }
);

medicalRecordsRouter.get(
  '/patient/lab-bookings/:bookingId/collector-tracking',
  authenticateToken,
  requireRole(UserRole.PATIENT),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      sendSuccess(res, await medicalRecordsService.getPatientCollectorTracking(req.user!.id, req.user!.role, req.params.bookingId as string));
    } catch (err) { next(err); }
  }
);


medicalRecordsRouter.post(
  '/partner/lab-bookings/:bookingId/sample-status',
  authenticateToken,
  requireRole(...PARTNER_LAB_AND_PROVIDER_ROLES),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const updated = await medicalRecordsService.updateLabSampleStatus(
        req.user!.id,
        req.user!.role,
        req.params.bookingId as string,
        req.body,
        {
          ipAddress: req.ip || req.socket?.remoteAddress,
          userAgent: req.get('user-agent'),
        }
      );
      sendSuccess(res, updated);
    } catch (err) {
      next(err);
    }
  }
);

medicalRecordsRouter.get(
  '/partner/medical-records/lab-reports',
  authenticateToken,
  requireRole(...PARTNER_LAB_AND_PROVIDER_ROLES),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result =
        await medicalRecordsService.listLabPartnerUploadedReports(
          req.user!.id,
          req.user!.role
        );
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

medicalRecordsRouter.post(
  '/partner/medical-records/lab-reports',
  authenticateToken,
  requireRole(...PARTNER_LAB_AND_PROVIDER_ROLES),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const created = await medicalRecordsService.uploadLabReportForBooking(
        req.user!.id,
        req.user!.role,
        req.body,
        {
          ipAddress: req.ip || req.socket?.remoteAddress,
          userAgent: req.get('user-agent'),
        }
      );
      sendSuccess(res, created, 201);
    } catch (err) {
      next(err);
    }
  }
);

medicalRecordsRouter.get(
  '/partner/medical-records/shared-with-me',
  authenticateToken,
  requireRole(...PARTNER_LAB_AND_PROVIDER_ROLES),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await medicalRecordsService.listRecordsSharedWithProvider(
        req.user!.id,
        req.user!.role
      );
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

medicalRecordsRouter.get(
  '/partner/medical-records/shared-with-me/:shareId/download',
  authenticateToken,
  requireRole(...PARTNER_LAB_AND_PROVIDER_ROLES),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const downloaded =
        await medicalRecordsService.downloadSharedRecordAsProvider(
          req.user!.id,
          req.user!.role,
          req.params.shareId as string,
          {
            ipAddress: req.ip || req.socket?.remoteAddress,
            userAgent: req.get('user-agent'),
          }
        );

      const format = String(req.query.format || '').toLowerCase();
      if (format === 'binary') {
        res.setHeader('Content-Type', downloaded.mimeType);
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${downloaded.safeFileName}"`
        );
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'private, no-store, max-age=0');
        res.status(200).send(downloaded.fileBuffer);
        return;
      }

      sendSuccess(res, {
        shareId: req.params.shareId,
        document: downloaded.document,
        fileName: downloaded.safeFileName,
        mimeType: downloaded.mimeType,
        fileSizeBytes: downloaded.fileBuffer.byteLength,
        checksumSha256: downloaded.checksumSha256,
        fileContentBase64: downloaded.fileBuffer.toString('base64'),
      });
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// 3. SUPER ADMIN GOOGLE DRIVE PRIVATE STORAGE & CLINICAL AUDIT ROUTES
// ============================================================================

medicalRecordsRouter.get(
  '/admin/storage/google-drive/status',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const status = await medicalRecordsService.getSuperAdminStorageStatus(
        req.user!.id,
        req.user!.role
      );
      sendSuccess(res, status);
    } catch (err) {
      next(err);
    }
  }
);

medicalRecordsRouter.post(
  '/admin/storage/google-drive/auth-url',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const authData =
        await medicalRecordsService.createSuperAdminGoogleDriveAuthUrl(
          req.user!.id,
          req.user!.role
        );
      sendSuccess(res, authData);
    } catch (err) {
      next(err);
    }
  }
);

// Supports both browser redirect GET callback (verified via HMAC state token) and authenticated POST code exchange
medicalRecordsRouter.get(
  '/admin/storage/google-drive/callback',
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const code = String(req.query.code || '').trim();
      const state = String(req.query.state || '').trim();
      const status =
        await medicalRecordsService.handleSuperAdminGoogleDriveCallback(null, {
          code,
          state,
        });

      const accept = String(req.headers.accept || '');
      if (accept.includes('text/html')) {
        res
          .status(200)
          .setHeader('Content-Type', 'text/html; charset=utf-8')
          .send(
            `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>AYUVDWAR Storage Connected</title></head><body style="font-family:sans-serif;padding:32px;background:#f4fbf7;color:#075b49;"><h2>Google Drive Private Storage Connected</h2><p>Root Folder: <strong>${escapeHtml(status.rootFolderName)}</strong></p><p><a href="/admin" style="color:#0e8b70;font-weight:bold;">Return to AYUVDWAR Admin Console</a></p></body></html>`
          );
        return;
      }

      sendSuccess(res, status);
    } catch (err) {
      next(err);
    }
  }
);

medicalRecordsRouter.post(
  '/admin/storage/google-drive/callback',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const code = String(req.body?.code || '').trim();
      const state = String(req.body?.state || '').trim();
      const status =
        await medicalRecordsService.handleSuperAdminGoogleDriveCallback(
          req.user!.role,
          {
            code,
            state,
            adminUserId: req.user!.id,
          }
        );
      sendSuccess(res, status);
    } catch (err) {
      next(err);
    }
  }
);


medicalRecordsRouter.post(
  '/admin/storage/google-drive/revoke',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const status =
        await medicalRecordsService.revokeSuperAdminGoogleDriveCredentials(
          req.user!.id,
          req.user!.role,
          req.body
        );
      sendSuccess(res, status);
    } catch (err) {
      next(err);
    }
  }
);

medicalRecordsRouter.get(
  '/admin/medical-records/audit-overview',
  authenticateToken,
  requireRole(UserRole.SUPER_ADMIN),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const overview =
        await medicalRecordsService.getSuperAdminMedicalRecordsAuditOverview(
          req.user!.id,
          req.user!.role
        );
      sendSuccess(res, overview);
    } catch (err) {
      next(err);
    }
  }
);
