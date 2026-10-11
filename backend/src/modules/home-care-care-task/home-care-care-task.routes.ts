import { Router } from 'express';
import { authenticateToken, requireRole } from '../../common/middleware/auth.middleware.js';
import { validateRequest } from '../../common/middleware/validate.middleware.js';
import { UserRole } from '../../common/types/roles.enum.js';
import { homeCareCareTaskController } from './home-care-care-task.controller.js';
import {
  completeCareTaskSchema,
  createCareTaskSchema,
  patientBookingParamsSchema,
  skipCareTaskSchema,
  staffAssignmentParamsSchema,
  staffAssignmentTaskParamsSchema,
  updateCareTaskStatusSchema,
} from './home-care-care-task.schemas.js';

const STAFF_ROLES = [
  UserRole.STAFF_NURSE,
  UserRole.GDA,
  UserRole.CRITICAL_CARE_NURSE,
  UserRole.ICU_NURSE,
];

/**
 * Staff Care Task Management Routes
 * Mounted at: /api/v1/staff/home-care/assignments
 *
 * GET    /:id/tasks                - List care tasks for assignment
 * POST   /:id/tasks                - Create custom care task
 * POST   /:id/tasks/initialize     - Seed standard template tasks
 * PATCH  /:id/tasks/:taskId/status - Update task status
 * POST   /:id/tasks/:taskId/complete - Mark task as completed
 * POST   /:id/tasks/:taskId/skip   - Mark task as skipped
 */
export const staffCareTaskRoutes = Router({ mergeParams: true });
staffCareTaskRoutes.use(authenticateToken);
staffCareTaskRoutes.use(requireRole(...STAFF_ROLES));

// List tasks for assignment
staffCareTaskRoutes.get(
  '/:id/tasks',
  validateRequest({ params: staffAssignmentParamsSchema }),
  (req, res, next) => {
    homeCareCareTaskController.getTasksForAssignment(req, res, next);
  }
);

// Create custom care task
staffCareTaskRoutes.post(
  '/:id/tasks',
  validateRequest({
    params: staffAssignmentParamsSchema,
    body: createCareTaskSchema,
  }),
  (req, res, next) => {
    homeCareCareTaskController.createTaskForAssignment(req, res, next);
  }
);

// Initialize standard template tasks
staffCareTaskRoutes.post(
  '/:id/tasks/initialize',
  validateRequest({ params: staffAssignmentParamsSchema }),
  (req, res, next) => {
    homeCareCareTaskController.initializeDefaultTasks(req, res, next);
  }
);

// Update care task status
staffCareTaskRoutes.patch(
  '/:id/tasks/:taskId/status',
  validateRequest({
    params: staffAssignmentTaskParamsSchema,
    body: updateCareTaskStatusSchema,
  }),
  (req, res, next) => {
    homeCareCareTaskController.updateTaskStatus(req, res, next);
  }
);

// Mark task as completed
staffCareTaskRoutes.post(
  '/:id/tasks/:taskId/complete',
  validateRequest({
    params: staffAssignmentTaskParamsSchema,
    body: completeCareTaskSchema,
  }),
  (req, res, next) => {
    homeCareCareTaskController.completeTask(req, res, next);
  }
);

// Mark task as skipped
staffCareTaskRoutes.post(
  '/:id/tasks/:taskId/skip',
  validateRequest({
    params: staffAssignmentTaskParamsSchema,
    body: skipCareTaskSchema,
  }),
  (req, res, next) => {
    homeCareCareTaskController.skipTask(req, res, next);
  }
);

/**
 * Patient Care Task Route
 * Mounted at: /api/v1/patient/home-care/bookings
 *
 * GET /:id/tasks - Patient views tasks and progress for their booking
 */
export const patientCareTaskRoutes = Router({ mergeParams: true });
patientCareTaskRoutes.use(authenticateToken);
patientCareTaskRoutes.use(requireRole(UserRole.PATIENT));

patientCareTaskRoutes.get(
  '/:id/tasks',
  validateRequest({ params: patientBookingParamsSchema }),
  (req, res, next) => {
    homeCareCareTaskController.getTasksForPatientBooking(req, res, next);
  }
);
