import {
  AuditAction,
  HomeCareAssignmentStatus,
  HomeCareAttendanceStatus,
  HomeCareServiceType,
  HomeCareTaskCategory,
  HomeCareTaskPriority,
  HomeCareTaskStatus,
} from '@prisma/client';
import { prisma, isDatabaseConnected } from '../../database/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import { ErrorCodes } from '../../common/errors/error-codes.js';
import { auditService } from '../../common/services/audit.service.js';
import { logger } from '../../common/utils/logger.util.js';
import { UserRole } from '../../common/types/roles.enum.js';
import { env } from '../../config/env.js';
import { HomeCareAssignmentService } from '../home-care-assignment/home-care-assignment.service.js';
import { HomeCareService } from '../home-care/home-care.service.js';
import { HomeCareAttendanceService } from '../home-care-attendance/home-care-attendance.service.js';
import { patientService } from '../patient/patient.service.js';
import {
  CareTaskListResponse,
  CompleteCareTaskInput,
  CreateCareTaskInput,
  HomeCareCareTaskResponse,
  SkipCareTaskInput,
  UpdateCareTaskStatusInput,
} from './home-care-care-task.types.js';

interface TaskTemplate {
  title: string;
  description: string;
  category: HomeCareTaskCategory;
  priority: HomeCareTaskPriority;
  requiresNurse: boolean;
  scheduledTime?: string;
}

export class HomeCareCareTaskService {
  /**
   * In-memory test store used ONLY when database is offline in development / test environments.
   * Production paths strictly reject disconnected database states.
   */
  private static testCareTasksStore: Map<string, any> = new Map();

  static clearTestStore(): void {
    HomeCareCareTaskService.testCareTasksStore.clear();
  }

  static getTestStore(): Map<string, any> {
    return HomeCareCareTaskService.testCareTasksStore;
  }

  /**
   * Production guard: strictly forbids fallback execution when running in production
   */
  private ensureDatabaseConnectionIfProduction(): void {
    if (env.NODE_ENV === 'production' && !isDatabaseConnected()) {
      logger.error(
        'CRITICAL: Cannot execute home care care-task operation in production without active PostgreSQL connection.'
      );
      throw new AppError(
        'Database service is currently unavailable. Please try again shortly.',
        503,
        ErrorCodes.DATABASE_UNAVAILABLE
      );
    }
  }

  static getCategoryLabel(category: HomeCareTaskCategory): string {
    switch (category) {
      case HomeCareTaskCategory.VITAL_SIGNS:
        return 'Vital Signs';
      case HomeCareTaskCategory.MEDICATION:
        return 'Medication';
      case HomeCareTaskCategory.HYGIENE_CARE:
        return 'Hygiene & Grooming';
      case HomeCareTaskCategory.MOBILITY:
        return 'Mobility & Positioning';
      case HomeCareTaskCategory.NUTRITION:
        return 'Nutrition & Feeding';
      case HomeCareTaskCategory.WOUND_CARE:
        return 'Wound Care';
      case HomeCareTaskCategory.CATHETER_CARE:
        return 'Catheter & Elimination';
      case HomeCareTaskCategory.EXERCISE:
        return 'Exercise & Therapy';
      case HomeCareTaskCategory.OBSERVATION:
        return 'Clinical Observation';
      case HomeCareTaskCategory.OTHER:
      default:
        return 'General Care';
    }
  }

  static getPriorityLabel(priority: HomeCareTaskPriority): string {
    switch (priority) {
      case HomeCareTaskPriority.LOW:
        return 'Low Priority';
      case HomeCareTaskPriority.MEDIUM:
        return 'Medium Priority';
      case HomeCareTaskPriority.HIGH:
        return 'High Priority';
      case HomeCareTaskPriority.CRITICAL:
        return 'Critical Priority';
      default:
        return priority;
    }
  }

  static getStatusLabel(status: HomeCareTaskStatus): string {
    switch (status) {
      case HomeCareTaskStatus.PENDING:
        return 'Pending';
      case HomeCareTaskStatus.IN_PROGRESS:
        return 'In Progress';
      case HomeCareTaskStatus.COMPLETED:
        return 'Completed';
      case HomeCareTaskStatus.SKIPPED:
        return 'Skipped';
      case HomeCareTaskStatus.CANCELLED:
        return 'Cancelled';
      default:
        return status;
    }
  }

  /**
   * Evidence-based care templates per service type
   */
  static getStandardTemplates(serviceType: HomeCareServiceType): TaskTemplate[] {
    switch (serviceType) {
      case HomeCareServiceType.STAFF_NURSE:
        return [
          {
            title: 'Record Baseline Vital Signs',
            description: 'Check and document BP, Pulse, SpO2, Temperature, and Respiratory Rate.',
            category: HomeCareTaskCategory.VITAL_SIGNS,
            priority: HomeCareTaskPriority.HIGH,
            requiresNurse: false,
            scheduledTime: 'Shift Start',
          },
          {
            title: 'Prescribed Oral Medication Administration',
            description: 'Administer scheduled oral medications per doctor prescription with water.',
            category: HomeCareTaskCategory.MEDICATION,
            priority: HomeCareTaskPriority.HIGH,
            requiresNurse: true,
            scheduledTime: 'Scheduled Doses',
          },
          {
            title: 'Personal Hygiene & Assisted Bed Bath',
            description: 'Assist patient with oral hygiene, face wash, sponge/bed bath, and skin care.',
            category: HomeCareTaskCategory.HYGIENE_CARE,
            priority: HomeCareTaskPriority.MEDIUM,
            requiresNurse: false,
            scheduledTime: 'Morning / Shift',
          },
          {
            title: 'Mobility Assistance & Pressure Point Repositioning',
            description: 'Turn or reposition patient every 2 hours to prevent pressure ulcers.',
            category: HomeCareTaskCategory.MOBILITY,
            priority: HomeCareTaskPriority.MEDIUM,
            requiresNurse: false,
            scheduledTime: 'Every 2 Hours',
          },
          {
            title: 'Nutritional Support & Hydration Monitoring',
            description: 'Assist with meal intake and ensure adequate oral fluid hydration.',
            category: HomeCareTaskCategory.NUTRITION,
            priority: HomeCareTaskPriority.MEDIUM,
            requiresNurse: false,
            scheduledTime: 'Meal Times',
          },
          {
            title: 'Clinical Assessment & Shift Handover Documentation',
            description: 'Summarize shift events, clinical stability, and handover observations.',
            category: HomeCareTaskCategory.OBSERVATION,
            priority: HomeCareTaskPriority.HIGH,
            requiresNurse: true,
            scheduledTime: 'Shift End',
          },
        ];

      case HomeCareServiceType.GDA_CAREGIVER:
        return [
          {
            title: 'Shift Personal Grooming & Hygiene Support',
            description: 'Support patient with brushing, face cleaning, sponge bath, and clean clothing.',
            category: HomeCareTaskCategory.HYGIENE_CARE,
            priority: HomeCareTaskPriority.HIGH,
            requiresNurse: false,
            scheduledTime: 'Morning / Routine',
          },
          {
            title: 'Assisted Ambulation & Bed Repositioning',
            description: 'Provide gentle walking support or position shifting for comfort.',
            category: HomeCareTaskCategory.MOBILITY,
            priority: HomeCareTaskPriority.HIGH,
            requiresNurse: false,
            scheduledTime: 'As Needed',
          },
          {
            title: 'Meal Assistance & Oral Hydration Support',
            description: 'Help patient sit up safely, assist with meals, and provide water/fluids.',
            category: HomeCareTaskCategory.NUTRITION,
            priority: HomeCareTaskPriority.MEDIUM,
            requiresNurse: false,
            scheduledTime: 'Meal Times',
          },
          {
            title: 'Patient Comfort & Well-being Observation',
            description: 'Observe comfort, alertness, and report any distress or changes to family.',
            category: HomeCareTaskCategory.OBSERVATION,
            priority: HomeCareTaskPriority.MEDIUM,
            requiresNurse: false,
            scheduledTime: 'Throughout Shift',
          },
          {
            title: 'Assisted Gentle Range of Motion Exercises',
            description: 'Help patient perform routine gentle arm and leg movements as tolerated.',
            category: HomeCareTaskCategory.EXERCISE,
            priority: HomeCareTaskPriority.LOW,
            requiresNurse: false,
            scheduledTime: 'Mid Shift',
          },
        ];

      case HomeCareServiceType.CRITICAL_CARE_NURSE:
        return [
          {
            title: 'Intensive Vital Signs & SpO2/Hemodynamic Monitoring',
            description: 'Frequent vital signs monitoring (BP, Pulse, SpO2, Temp, GCS observation).',
            category: HomeCareTaskCategory.VITAL_SIGNS,
            priority: HomeCareTaskPriority.CRITICAL,
            requiresNurse: true,
            scheduledTime: 'Hourly / Q2H',
          },
          {
            title: 'Administer Scheduled Clinical Medications & Infusions',
            description: 'Verify prescription, check 5 rights, and administer scheduled doses.',
            category: HomeCareTaskCategory.MEDICATION,
            priority: HomeCareTaskPriority.CRITICAL,
            requiresNurse: true,
            scheduledTime: 'Per Medication Chart',
          },
          {
            title: 'Invasive Lines / Catheter / Drain Site Care & Output Measurement',
            description: 'Inspect insertion sites, empty catheter bag, and measure/record urinary output.',
            category: HomeCareTaskCategory.CATHETER_CARE,
            priority: HomeCareTaskPriority.HIGH,
            requiresNurse: true,
            scheduledTime: 'Q4H / Shift End',
          },
          {
            title: 'Aseptic Wound Dressing & Skin Integrity Evaluation',
            description: 'Examine skin integrity, perform sterile wound care and dressing changes as ordered.',
            category: HomeCareTaskCategory.WOUND_CARE,
            priority: HomeCareTaskPriority.HIGH,
            requiresNurse: true,
            scheduledTime: 'Prescribed Schedule',
          },
          {
            title: 'Protocol-Driven Q2H Patient Repositioning & Airway Clearance',
            description: 'Reposition patient every 2 hours, perform chest physiotherapy and suction if needed.',
            category: HomeCareTaskCategory.MOBILITY,
            priority: HomeCareTaskPriority.HIGH,
            requiresNurse: true,
            scheduledTime: 'Q2H Protocol',
          },
          {
            title: 'Continuous Clinical Assessment & Intensive Shift Handover',
            description: 'Detailed clinical assessment of neurological and respiratory status with handover.',
            category: HomeCareTaskCategory.OBSERVATION,
            priority: HomeCareTaskPriority.CRITICAL,
            requiresNurse: true,
            scheduledTime: 'Continuous / Shift End',
          },
        ];

      default:
        return [];
    }
  }

  private formatTaskResponse(task: any): HomeCareCareTaskResponse {
    return {
      id: task.id,
      bookingId: task.bookingId,
      assignmentId: task.assignmentId || null,
      attendanceId: task.attendanceId || null,
      title: task.title,
      description: task.description || null,
      category: task.category,
      categoryLabel: HomeCareCareTaskService.getCategoryLabel(task.category),
      priority: task.priority,
      priorityLabel: HomeCareCareTaskService.getPriorityLabel(task.priority),
      status: task.status,
      statusLabel: HomeCareCareTaskService.getStatusLabel(task.status),
      requiresNurse: !!task.requiresNurse,
      scheduledTime: task.scheduledTime || null,
      startedAt: task.startedAt ? new Date(task.startedAt).toISOString() : null,
      completedAt: task.completedAt ? new Date(task.completedAt).toISOString() : null,
      completedByUserId: task.completedByUserId || null,
      completionNotes: task.completionNotes || null,
      skippedReason: task.skippedReason || null,
      createdAt: new Date(task.createdAt).toISOString(),
      updatedAt: new Date(task.updatedAt).toISOString(),
    };
  }

  private calculateSummary(tasks: HomeCareCareTaskResponse[]): CareTaskListResponse['summary'] {
    const total = tasks.length;
    let pending = 0;
    let inProgress = 0;
    let completed = 0;
    let skipped = 0;
    let cancelled = 0;

    for (const t of tasks) {
      if (t.status === HomeCareTaskStatus.PENDING) pending++;
      else if (t.status === HomeCareTaskStatus.IN_PROGRESS) inProgress++;
      else if (t.status === HomeCareTaskStatus.COMPLETED) completed++;
      else if (t.status === HomeCareTaskStatus.SKIPPED) skipped++;
      else if (t.status === HomeCareTaskStatus.CANCELLED) cancelled++;
    }

    const actionable = total - cancelled;
    const completionPercentage =
      actionable > 0 ? Math.round(((completed + skipped) / actionable) * 100) : 0;

    return {
      total,
      pending,
      inProgress,
      completed,
      skipped,
      cancelled,
      completionPercentage,
    };
  }

  private async resolveAssignmentAndBooking(
    assignmentId: string,
    staffUserId: string
  ): Promise<{ assignment: any; booking: any }> {
    this.ensureDatabaseConnectionIfProduction();

    let assignment: any = null;
    let booking: any = null;

    if (!isDatabaseConnected()) {
      assignment = HomeCareAssignmentService.getTestStore().get(assignmentId);
      if (!assignment || assignment.staffUserId !== staffUserId) {
        throw AppError.notFound('Home care assignment not found.', ErrorCodes.RESOURCE_NOT_FOUND);
      }
      booking = HomeCareService.getTestStore().get(assignment.bookingId);
      if (!booking) {
        throw AppError.notFound('Home care booking not found.', ErrorCodes.RESOURCE_NOT_FOUND);
      }
      return { assignment, booking };
    }

    assignment = await prisma.homeCareAssignment.findUnique({
      where: { id: assignmentId },
      include: {
        booking: true,
      },
    });

    if (!assignment || assignment.staffUserId !== staffUserId) {
      throw AppError.notFound('Home care assignment not found.', ErrorCodes.RESOURCE_NOT_FOUND);
    }

    booking = assignment.booking;
    return { assignment, booking };
  }

  /**
   * Enforces that care task mutations require an active shift attendance (status === IN_PROGRESS).
   * Validates server-side relationship:
   * authenticatedUser -> assignment -> booking -> attendance (status === IN_PROGRESS)
   */
  private async requireActiveShiftAttendance(
    assignment: any,
    booking: any,
    staffUserId: string
  ): Promise<any> {
    this.ensureDatabaseConnectionIfProduction();

    let attendance: any = null;

    if (!isDatabaseConnected()) {
      attendance = Array.from(HomeCareAttendanceService.getTestAttendanceStore().values()).find(
        (a) =>
          a.assignmentId === assignment.id &&
          a.bookingId === booking.id &&
          a.staffUserId === staffUserId
      );
    } else {
      attendance = await prisma.homeCareAttendance.findFirst({
        where: {
          assignmentId: assignment.id,
          bookingId: booking.id,
          staffUserId,
        },
      });
    }

    if (!attendance) {
      throw AppError.badRequest(
        'Care task mutation requires an active shift attendance. Shift has not started (Start OTP not verified).',
        ErrorCodes.BAD_REQUEST
      );
    }

    if (attendance.status !== HomeCareAttendanceStatus.IN_PROGRESS) {
      throw AppError.badRequest(
        `Care task mutation rejected: shift attendance status is "${attendance.status}". Active shift attendance (IN_PROGRESS) is required.`,
        ErrorCodes.BAD_REQUEST
      );
    }

    return attendance;
  }

  private async getPatientForUser(userId: string): Promise<{ id: string; patientId: string }> {
    this.ensureDatabaseConnectionIfProduction();

    if (!isDatabaseConnected()) {
      return {
        id: `patient-record-${userId}`,
        patientId: `NA-P-${userId.slice(-6).toUpperCase()}`,
      };
    }

    let patient = await prisma.patient.findUnique({
      where: { userId },
      select: { id: true, patientId: true },
    });

    if (!patient) {
      const profile = await patientService.getProfile(userId);
      patient = { id: profile.id, patientId: profile.patientId };
    }

    return patient;
  }

  /**
   * 1. List tasks for a staff assignment
   */
  async getTasksForAssignment(
    assignmentId: string,
    staffUserId: string,
    _staffRole: UserRole,
    autoInitialize: boolean = true
  ): Promise<CareTaskListResponse> {
    const { assignment, booking } = await this.resolveAssignmentAndBooking(assignmentId, staffUserId);

    let tasks: any[] = [];

    if (!isDatabaseConnected()) {
      tasks = Array.from(HomeCareCareTaskService.testCareTasksStore.values()).filter(
        (t) => t.bookingId === assignment.bookingId
      );

      // Auto-initialize standard tasks if empty
      if (tasks.length === 0 && autoInitialize) {
        const templates = HomeCareCareTaskService.getStandardTemplates(booking.serviceType);
        for (const tmpl of templates) {
          const newTask = {
            id: `care-task-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            bookingId: assignment.bookingId,
            assignmentId: assignment.id,
            attendanceId: null,
            title: tmpl.title,
            description: tmpl.description,
            category: tmpl.category,
            priority: tmpl.priority,
            status: HomeCareTaskStatus.PENDING,
            requiresNurse: tmpl.requiresNurse,
            scheduledTime: tmpl.scheduledTime || null,
            startedAt: null,
            completedAt: null,
            completedByUserId: null,
            completionNotes: null,
            skippedReason: null,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          HomeCareCareTaskService.testCareTasksStore.set(newTask.id, newTask);
          tasks.push(newTask);
        }
      }
    } else {
      tasks = await prisma.homeCareCareTask.findMany({
        where: { bookingId: assignment.bookingId },
        orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }],
      });

      if (tasks.length === 0 && autoInitialize) {
        const templates = HomeCareCareTaskService.getStandardTemplates(booking.serviceType);
        for (const tmpl of templates) {
          const created = await prisma.homeCareCareTask.create({
            data: {
              bookingId: assignment.bookingId,
              assignmentId: assignment.id,
              title: tmpl.title,
              description: tmpl.description,
              category: tmpl.category,
              priority: tmpl.priority,
              status: HomeCareTaskStatus.PENDING,
              requiresNurse: tmpl.requiresNurse,
              scheduledTime: tmpl.scheduledTime || null,
            },
          });
          tasks.push(created);
        }
      }
    }

    const formatted = tasks.map((t) => this.formatTaskResponse(t));
    const summary = this.calculateSummary(formatted);

    return {
      bookingId: booking.id,
      bookingReference: booking.bookingReference,
      assignmentId: assignment.id,
      tasks: formatted,
      summary,
    };
  }

  /**
   * 2. Create custom care task for an assignment
   */
  async createTaskForAssignment(
    assignmentId: string,
    staffUserId: string,
    staffRole: UserRole,
    input: CreateCareTaskInput,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<HomeCareCareTaskResponse> {
    const { assignment, booking } = await this.resolveAssignmentAndBooking(assignmentId, staffUserId);

    // Lifecycle check
    if (
      assignment.status === HomeCareAssignmentStatus.CANCELLED ||
      assignment.status === HomeCareAssignmentStatus.REJECTED
    ) {
      throw AppError.badRequest(
        `Cannot create tasks on an assignment that is ${assignment.status}.`,
        ErrorCodes.BAD_REQUEST
      );
    }

    // Attendance coupling: Must have active shift attendance (status === IN_PROGRESS)
    const attendance = await this.requireActiveShiftAttendance(assignment, booking, staffUserId);

    // Role check: GDAs cannot create nurse-required clinical tasks
    const requiresNurse = !!input.requiresNurse;
    if (staffRole === UserRole.GDA && requiresNurse) {
      throw AppError.forbidden(
        'GDA caregivers cannot create clinical tasks that require a registered nurse.',
        ErrorCodes.FORBIDDEN
      );
    }

    const category = input.category || HomeCareTaskCategory.OTHER;
    const priority = input.priority || HomeCareTaskPriority.MEDIUM;

    let createdTask: any = null;

    if (!isDatabaseConnected()) {
      createdTask = {
        id: `care-task-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        bookingId: assignment.bookingId,
        assignmentId: assignment.id,
        attendanceId: attendance.id,
        title: input.title.trim(),
        description: input.description?.trim() || null,
        category,
        priority,
        status: HomeCareTaskStatus.PENDING,
        requiresNurse,
        scheduledTime: input.scheduledTime?.trim() || null,
        startedAt: null,
        completedAt: null,
        completedByUserId: null,
        completionNotes: null,
        skippedReason: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      HomeCareCareTaskService.testCareTasksStore.set(createdTask.id, createdTask);
    } else {
      createdTask = await prisma.homeCareCareTask.create({
        data: {
          bookingId: assignment.bookingId,
          assignmentId: assignment.id,
          attendanceId: attendance.id,
          title: input.title.trim(),
          description: input.description?.trim() || null,
          category,
          priority,
          status: HomeCareTaskStatus.PENDING,
          requiresNurse,
          scheduledTime: input.scheduledTime?.trim() || null,
        },
      });
    }

    // Audit Log
    await auditService.record({
      actorId: staffUserId,
      action: AuditAction.HOME_CARE_TASK_CREATED,
      resourceType: 'HomeCareCareTask',
      resourceId: createdTask.id,
      ipAddress: clientContext?.ip,
      userAgent: clientContext?.userAgent,
      details: {
        taskId: createdTask.id,
        bookingId: assignment.bookingId,
        bookingReference: booking.bookingReference,
        assignmentId: assignment.id,
        attendanceId: attendance.id,
        title: createdTask.title,
        category,
        priority,
        requiresNurse,
      },
    });

    return this.formatTaskResponse(createdTask);
  }

  /**
   * 3. Initialize standard template tasks for an assignment
   */
  async initializeDefaultTasks(
    assignmentId: string,
    staffUserId: string,
    _staffRole: UserRole,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<CareTaskListResponse> {
    const { assignment, booking } = await this.resolveAssignmentAndBooking(assignmentId, staffUserId);

    // Attendance coupling: Must have active shift attendance (status === IN_PROGRESS)
    const attendance = await this.requireActiveShiftAttendance(assignment, booking, staffUserId);

    let existingTasks: any[] = [];

    if (!isDatabaseConnected()) {
      existingTasks = Array.from(HomeCareCareTaskService.testCareTasksStore.values()).filter(
        (t) => t.bookingId === assignment.bookingId
      );
    } else {
      existingTasks = await prisma.homeCareCareTask.findMany({
        where: { bookingId: assignment.bookingId },
      });
    }

    // If tasks already exist, return them without duplicating
    if (existingTasks.length > 0) {
      const formatted = existingTasks.map((t) => this.formatTaskResponse(t));
      return {
        bookingId: booking.id,
        bookingReference: booking.bookingReference,
        assignmentId: assignment.id,
        tasks: formatted,
        summary: this.calculateSummary(formatted),
      };
    }

    const templates = HomeCareCareTaskService.getStandardTemplates(booking.serviceType);
    const createdList: any[] = [];

    for (const tmpl of templates) {
      if (!isDatabaseConnected()) {
        const task = {
          id: `care-task-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          bookingId: assignment.bookingId,
          assignmentId: assignment.id,
          attendanceId: attendance.id,
          title: tmpl.title,
          description: tmpl.description,
          category: tmpl.category,
          priority: tmpl.priority,
          status: HomeCareTaskStatus.PENDING,
          requiresNurse: tmpl.requiresNurse,
          scheduledTime: tmpl.scheduledTime || null,
          startedAt: null,
          completedAt: null,
          completedByUserId: null,
          completionNotes: null,
          skippedReason: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        HomeCareCareTaskService.testCareTasksStore.set(task.id, task);
        createdList.push(task);
      } else {
        const created = await prisma.homeCareCareTask.create({
          data: {
            bookingId: assignment.bookingId,
            assignmentId: assignment.id,
            attendanceId: attendance.id,
            title: tmpl.title,
            description: tmpl.description,
            category: tmpl.category,
            priority: tmpl.priority,
            status: HomeCareTaskStatus.PENDING,
            requiresNurse: tmpl.requiresNurse,
            scheduledTime: tmpl.scheduledTime || null,
          },
        });
        createdList.push(created);
      }
    }

    // Audit Log
    await auditService.record({
      actorId: staffUserId,
      action: AuditAction.HOME_CARE_TASK_CREATED,
      resourceType: 'HomeCareCareTask',
      resourceId: assignment.bookingId,
      ipAddress: clientContext?.ip,
      userAgent: clientContext?.userAgent,
      details: {
        bookingId: assignment.bookingId,
        assignmentId: assignment.id,
        attendanceId: attendance.id,
        seededCount: createdList.length,
        serviceType: booking.serviceType,
      },
    });

    const formatted = createdList.map((t) => this.formatTaskResponse(t));
    return {
      bookingId: booking.id,
      bookingReference: booking.bookingReference,
      assignmentId: assignment.id,
      tasks: formatted,
      summary: this.calculateSummary(formatted),
    };
  }

  /**
   * 4. Update care task status
   */
  async updateTaskStatus(
    assignmentId: string,
    taskId: string,
    staffUserId: string,
    staffRole: UserRole,
    input: UpdateCareTaskStatusInput,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<HomeCareCareTaskResponse> {
    const { assignment, booking } = await this.resolveAssignmentAndBooking(assignmentId, staffUserId);

    // Lifecycle check on assignment
    if (
      assignment.status === HomeCareAssignmentStatus.CANCELLED ||
      assignment.status === HomeCareAssignmentStatus.REJECTED
    ) {
      throw AppError.badRequest(
        `Cannot update tasks on an assignment that is ${assignment.status}.`,
        ErrorCodes.BAD_REQUEST
      );
    }

    // Attendance coupling: Must have active shift attendance (status === IN_PROGRESS)
    const attendance = await this.requireActiveShiftAttendance(assignment, booking, staffUserId);

    // Resolve task
    let task: any = null;
    if (!isDatabaseConnected()) {
      task = HomeCareCareTaskService.testCareTasksStore.get(taskId);
    } else {
      task = await prisma.homeCareCareTask.findUnique({
        where: { id: taskId },
      });
    }

    if (!task || task.bookingId !== assignment.bookingId) {
      throw AppError.notFound('Care task not found.', ErrorCodes.RESOURCE_NOT_FOUND);
    }

    // Role check: GDAs cannot start or complete tasks requiring a nurse
    if (
      staffRole === UserRole.GDA &&
      task.requiresNurse &&
      (input.status === HomeCareTaskStatus.IN_PROGRESS || input.status === HomeCareTaskStatus.COMPLETED)
    ) {
      throw AppError.forbidden(
        'GDA caregivers are not authorized to perform clinical nursing tasks requiring a registered nurse.',
        ErrorCodes.FORBIDDEN
      );
    }

    // State-Machine Transitions:
    // Terminal states:
    // COMPLETED and SKIPPED are terminal.
    // Prohibited transitions:
    // - Attempting to complete already COMPLETED task -> 409 Conflict (idempotency/conflict)
    // - Attempting to alter COMPLETED task to anything else -> 400 Bad Request
    // - SKIPPED -> anything (409 Conflict)
    // - CANCELLED -> anything (409 Conflict)
    if (task.status === HomeCareTaskStatus.COMPLETED) {
      if (input.status === HomeCareTaskStatus.COMPLETED) {
        throw new AppError(
          'Care task is already completed and cannot be completed again.',
          409,
          ErrorCodes.CONFLICT
        );
      }
      throw AppError.badRequest(
        'Care task is already completed and cannot be altered.',
        ErrorCodes.BAD_REQUEST
      );
    }

    if (task.status === HomeCareTaskStatus.SKIPPED) {
      throw new AppError(
        'Care task is already skipped and cannot be modified.',
        409,
        ErrorCodes.CONFLICT
      );
    }

    if (task.status === HomeCareTaskStatus.CANCELLED) {
      throw new AppError(
        'Care task is cancelled and cannot be modified.',
        409,
        ErrorCodes.CONFLICT
      );
    }

    // Validate permitted transitions from current non-terminal states:
    if (task.status === HomeCareTaskStatus.PENDING) {
      if (
        input.status !== HomeCareTaskStatus.IN_PROGRESS &&
        input.status !== HomeCareTaskStatus.COMPLETED &&
        input.status !== HomeCareTaskStatus.SKIPPED
      ) {
        throw new AppError(
          `Invalid state transition from PENDING to ${input.status}. Task must be started (IN_PROGRESS), COMPLETED, or SKIPPED.`,
          409,
          ErrorCodes.CONFLICT
        );
      }
    } else if (task.status === HomeCareTaskStatus.IN_PROGRESS) {
      if (
        input.status !== HomeCareTaskStatus.COMPLETED &&
        input.status !== HomeCareTaskStatus.SKIPPED
      ) {
        throw new AppError(
          `Invalid state transition from IN_PROGRESS to ${input.status}. Task must be COMPLETED or SKIPPED.`,
          409,
          ErrorCodes.CONFLICT
        );
      }
    }

    // Skipped validation
    if (input.status === HomeCareTaskStatus.SKIPPED) {
      if (!input.skippedReason || input.skippedReason.trim().length < 3) {
        throw AppError.badRequest(
          'A valid reason (minimum 3 characters) is required when skipping a care task.',
          ErrorCodes.VALIDATION_ERROR
        );
      }
    }

    const now = new Date();
    let startedAt = task.startedAt;
    let completedAt = task.completedAt;
    let completedByUserId = task.completedByUserId;
    let completionNotes = task.completionNotes;
    let skippedReason = task.skippedReason;

    if (input.status === HomeCareTaskStatus.IN_PROGRESS) {
      if (!startedAt) startedAt = now;
    } else if (input.status === HomeCareTaskStatus.COMPLETED) {
      if (!startedAt) startedAt = now;
      completedAt = now;
      completedByUserId = staffUserId;
      if (input.completionNotes) completionNotes = input.completionNotes.trim();
    } else if (input.status === HomeCareTaskStatus.SKIPPED) {
      skippedReason = input.skippedReason?.trim() || null;
      completedByUserId = staffUserId;
    }

    let updatedTask: any = null;

    if (!isDatabaseConnected()) {
      // Re-check terminal condition for concurrency protection in test store
      const currentLatest = HomeCareCareTaskService.testCareTasksStore.get(taskId);
      if (
        currentLatest.status === HomeCareTaskStatus.COMPLETED ||
        currentLatest.status === HomeCareTaskStatus.SKIPPED ||
        currentLatest.status === HomeCareTaskStatus.CANCELLED
      ) {
        throw new AppError(
          `Care task has already transitioned to ${currentLatest.status}.`,
          409,
          ErrorCodes.CONFLICT
        );
      }

      updatedTask = {
        ...task,
        attendanceId: attendance.id,
        status: input.status,
        startedAt,
        completedAt,
        completedByUserId,
        completionNotes,
        skippedReason,
        updatedAt: now,
      };
      HomeCareCareTaskService.testCareTasksStore.set(taskId, updatedTask);
    } else {
      // Atomic conditional update ensuring concurrency protection
      const updateResult = await prisma.homeCareCareTask.updateMany({
        where: {
          id: taskId,
          status: task.status, // Must still match expected pre-condition status
        },
        data: {
          attendanceId: attendance.id,
          status: input.status,
          startedAt,
          completedAt,
          completedByUserId,
          completionNotes,
          skippedReason,
        },
      });

      if (updateResult.count === 0) {
        throw new AppError(
          'Care task was concurrently modified or is no longer in expected state.',
          409,
          ErrorCodes.CONFLICT
        );
      }

      updatedTask = await prisma.homeCareCareTask.findUnique({
        where: { id: taskId },
      });
    }

    // Determine audit action
    let auditAction: AuditAction = AuditAction.HOME_CARE_TASK_UPDATED;
    if (input.status === HomeCareTaskStatus.COMPLETED) {
      auditAction = AuditAction.HOME_CARE_TASK_COMPLETED;
    } else if (input.status === HomeCareTaskStatus.SKIPPED) {
      auditAction = AuditAction.HOME_CARE_TASK_SKIPPED;
    }

    await auditService.record({
      actorId: staffUserId,
      action: auditAction,
      resourceType: 'HomeCareCareTask',
      resourceId: taskId,
      ipAddress: clientContext?.ip,
      userAgent: clientContext?.userAgent,
      details: {
        taskId,
        bookingId: assignment.bookingId,
        bookingReference: booking.bookingReference,
        assignmentId: assignment.id,
        attendanceId: attendance.id,
        newStatus: input.status,
        previousStatus: task.status,
        hasNotes: !!completionNotes,
        hasSkippedReason: !!skippedReason,
      },
    });

    return this.formatTaskResponse(updatedTask);
  }

  /**
   * 5. Complete task convenience method
   */
  async completeTask(
    assignmentId: string,
    taskId: string,
    staffUserId: string,
    staffRole: UserRole,
    input: CompleteCareTaskInput,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<HomeCareCareTaskResponse> {
    return this.updateTaskStatus(
      assignmentId,
      taskId,
      staffUserId,
      staffRole,
      {
        status: HomeCareTaskStatus.COMPLETED,
        completionNotes: input.completionNotes,
      },
      clientContext
    );
  }

  /**
   * 6. Skip task convenience method
   */
  async skipTask(
    assignmentId: string,
    taskId: string,
    staffUserId: string,
    staffRole: UserRole,
    input: SkipCareTaskInput,
    clientContext?: { ip?: string; userAgent?: string }
  ): Promise<HomeCareCareTaskResponse> {
    return this.updateTaskStatus(
      assignmentId,
      taskId,
      staffUserId,
      staffRole,
      {
        status: HomeCareTaskStatus.SKIPPED,
        skippedReason: input.skippedReason,
      },
      clientContext
    );
  }

  /**
   * 7. Patient views care tasks for their home care booking
   */
  async getTasksForPatientBooking(
    bookingIdOrRef: string,
    patientUserId: string,
    _clientContext?: { ip?: string; userAgent?: string }
  ): Promise<CareTaskListResponse> {
    this.ensureDatabaseConnectionIfProduction();

    // 1. Resolve patient profile
    const patient = await this.getPatientForUser(patientUserId);

    // 2. Resolve booking
    let booking: any = null;
    if (!isDatabaseConnected()) {
      booking = Array.from(HomeCareService.getTestStore().values()).find(
        (b) => b.id === bookingIdOrRef || b.bookingReference === bookingIdOrRef
      );
    } else {
      booking = await prisma.homeCareBooking.findFirst({
        where: {
          OR: [{ id: bookingIdOrRef }, { bookingReference: bookingIdOrRef }],
        },
      });
    }

    if (!booking) {
      throw AppError.notFound('Home care booking not found.', ErrorCodes.RESOURCE_NOT_FOUND);
    }

    // 3. IDOR Defense: Booking must belong to the patient
    if (booking.patientId !== patient.id) {
      throw AppError.notFound('Home care booking not found.', ErrorCodes.RESOURCE_NOT_FOUND);
    }

    // 4. Fetch tasks
    let tasks: any[] = [];
    if (!isDatabaseConnected()) {
      tasks = Array.from(HomeCareCareTaskService.testCareTasksStore.values()).filter(
        (t) => t.bookingId === booking.id
      );
    } else {
      tasks = await prisma.homeCareCareTask.findMany({
        where: { bookingId: booking.id },
        orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }],
      });
    }

    const formatted = tasks.map((t) => this.formatTaskResponse(t));
    const summary = this.calculateSummary(formatted);

    return {
      bookingId: booking.id,
      bookingReference: booking.bookingReference,
      tasks: formatted,
      summary,
    };
  }
}

export const homeCareCareTaskService = new HomeCareCareTaskService();
