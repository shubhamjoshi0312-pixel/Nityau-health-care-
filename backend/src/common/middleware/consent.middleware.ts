import type { NextFunction, Response } from 'express';
import { ConsentPurpose } from '@prisma/client';
import {
  prisma,
  type DatabaseClient,
  type PatientConsentEntity,
} from '../../database/prisma.js';
import { AppError } from '../errors/app-error.js';
import { ErrorCodes } from '../errors/error-codes.js';
import type { AuthenticatedRequest } from '../types/common.types.js';
import { UserRole } from '../types/roles.enum.js';

/**
 * Verifies that an authenticated patient has an active, server-persisted, non-revoked
 * PatientConsent record for the exact requested ConsentPurpose.
 *
 * - Never trusts client-supplied or locally saved Android consent flags.
 * - Accepts either the global `prisma` client or an active transaction client (`tx`).
 * - Throws HTTP 401 if `patientUserId` is missing and HTTP 403 (`INSUFFICIENT_PERMISSIONS`)
 *   if consent is missing, not granted (`isGranted !== true`), or revoked.
 */
export async function assertActivePatientConsent(
  db: Pick<DatabaseClient, 'patientConsent'>,
  patientUserId: string,
  purpose: ConsentPurpose
): Promise<PatientConsentEntity> {
  if (!patientUserId || typeof patientUserId !== 'string' || patientUserId.trim().length === 0) {
    throw AppError.unauthorized(
      'Authenticated patient identity is required for server-side consent verification',
      ErrorCodes.UNAUTHORIZED
    );
  }

  const normalizedUserId = patientUserId.trim();
  const consent = await db.patientConsent.findUnique({
    where: {
      patientUserId_purpose: {
        patientUserId: normalizedUserId,
        purpose,
      },
    },
  });

  if (!consent || consent.isGranted !== true) {
    throw AppError.forbidden(
      `Active ${purpose} patient consent is required before proceeding`,
      ErrorCodes.INSUFFICIENT_PERMISSIONS
    );
  }

  return consent;
}

/**
 * Express route middleware enforcing that the authenticated caller is a PATIENT
 * with an active server-verified PatientConsent for the specified purpose.
 */
export const requirePatientConsent = (purpose: ConsentPurpose) => {
  return async (
    req: AuthenticatedRequest,
    _res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      if (!req.user || !req.user.id) {
        next(
          AppError.unauthorized(
            'Authentication required before consent check',
            ErrorCodes.UNAUTHORIZED
          )
        );
        return;
      }

      if (req.user.role !== UserRole.PATIENT) {
        next(
          AppError.forbidden(
            `Patient consent enforcement requires role PATIENT (current: ${req.user.role})`,
            ErrorCodes.INSUFFICIENT_PERMISSIONS
          )
        );
        return;
      }

      await assertActivePatientConsent(prisma, req.user.id, purpose);
      next();
    } catch (err) {
      next(err);
    }
  };
};
