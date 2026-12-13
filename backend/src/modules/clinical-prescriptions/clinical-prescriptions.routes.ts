import { Router, type Response, type NextFunction } from 'express';
import { authenticateToken, requireRole } from '../../common/middleware/auth.middleware.js';
import type { AuthenticatedRequest } from '../../common/types/common.types.js';
import { UserRole } from '../../common/types/roles.enum.js';
import { sendSuccess } from '../../common/utils/response.util.js';
import { clinicalPrescriptionsService } from './clinical-prescriptions.service.js';

export const clinicalPrescriptionsRouter = Router();

clinicalPrescriptionsRouter.get(
  '/doctor/patients/:patientCode/consultation-access',
  authenticateToken,
  requireRole(UserRole.DOCTOR),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await clinicalPrescriptionsService.lookupPatientForConsultation(
        req.user!.id,
        req.user!.role,
        req.params.patientCode as string
      );
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

clinicalPrescriptionsRouter.get(
  '/doctor/consultations/active',
  authenticateToken,
  requireRole(UserRole.DOCTOR),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await clinicalPrescriptionsService.listActiveEncounters(
        req.user!.id,
        req.user!.role
      );
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

clinicalPrescriptionsRouter.post(
  '/doctor/consultations',
  authenticateToken,
  requireRole(UserRole.DOCTOR),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await clinicalPrescriptionsService.createEncounter(
        req.user!.id,
        req.user!.role,
        req.body
      );
      sendSuccess(res, result, 201);
    } catch (err) {
      next(err);
    }
  }
);

clinicalPrescriptionsRouter.post(
  '/doctor/consultations/:encounterId/complete',
  authenticateToken,
  requireRole(UserRole.DOCTOR),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await clinicalPrescriptionsService.completeEncounter(
        req.user!.id,
        req.user!.role,
        req.params.encounterId as string
      );
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

clinicalPrescriptionsRouter.post(
  '/doctor/prescriptions/drafts',
  authenticateToken,
  requireRole(UserRole.DOCTOR),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await clinicalPrescriptionsService.createDraft(
        req.user!.id,
        req.user!.role,
        req.body
      );
      sendSuccess(res, result, 201);
    } catch (err) {
      next(err);
    }
  }
);

clinicalPrescriptionsRouter.get(
  '/doctor/prescriptions',
  authenticateToken,
  requireRole(UserRole.DOCTOR),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await clinicalPrescriptionsService.listDoctorPrescriptions(
        req.user!.id,
        req.user!.role
      );
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

clinicalPrescriptionsRouter.patch(
  '/doctor/prescriptions/:prescriptionId',
  authenticateToken,
  requireRole(UserRole.DOCTOR),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await clinicalPrescriptionsService.editDraft(
        req.user!.id,
        req.user!.role,
        req.params.prescriptionId as string,
        req.body
      );
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

clinicalPrescriptionsRouter.post(
  '/doctor/prescriptions/:prescriptionId/confirm',
  authenticateToken,
  requireRole(UserRole.DOCTOR),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await clinicalPrescriptionsService.confirmPrescription(
        req.user!.id,
        req.user!.role,
        req.params.prescriptionId as string
      );
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

clinicalPrescriptionsRouter.get(
  '/patient/prescriptions',
  authenticateToken,
  requireRole(UserRole.PATIENT),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await clinicalPrescriptionsService.listPatientPrescriptions(
        req.user!.id,
        req.user!.role
      );
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

clinicalPrescriptionsRouter.get(
  '/patient/prescriptions/notifications',
  authenticateToken,
  requireRole(UserRole.PATIENT),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await clinicalPrescriptionsService.listPatientNotifications(
        req.user!.id,
        req.user!.role
      );
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);

clinicalPrescriptionsRouter.post(
  '/patient/prescriptions/notifications/:notificationId/read',
  authenticateToken,
  requireRole(UserRole.PATIENT),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const result = await clinicalPrescriptionsService.markPatientNotificationRead(
        req.user!.id,
        req.user!.role,
        req.params.notificationId as string
      );
      sendSuccess(res, result);
    } catch (err) {
      next(err);
    }
  }
);
