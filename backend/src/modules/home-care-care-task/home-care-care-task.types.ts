import {
  HomeCareTaskCategory,
  HomeCareTaskPriority,
  HomeCareTaskStatus,
} from '@prisma/client';

export interface CreateCareTaskInput {
  title: string;
  description?: string;
  category?: HomeCareTaskCategory;
  priority?: HomeCareTaskPriority;
  requiresNurse?: boolean;
  scheduledTime?: string;
}

export interface UpdateCareTaskStatusInput {
  status: HomeCareTaskStatus;
  completionNotes?: string;
  skippedReason?: string;
}

export interface CompleteCareTaskInput {
  completionNotes?: string;
}

export interface SkipCareTaskInput {
  skippedReason: string;
}

export interface HomeCareCareTaskResponse {
  id: string;
  bookingId: string;
  assignmentId?: string | null;
  attendanceId?: string | null;
  title: string;
  description?: string | null;
  category: HomeCareTaskCategory;
  categoryLabel: string;
  priority: HomeCareTaskPriority;
  priorityLabel: string;
  status: HomeCareTaskStatus;
  statusLabel: string;
  requiresNurse: boolean;
  scheduledTime?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  completedByUserId?: string | null;
  completionNotes?: string | null;
  skippedReason?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CareTaskListResponse {
  bookingId: string;
  bookingReference: string;
  assignmentId?: string | null;
  tasks: HomeCareCareTaskResponse[];
  summary: {
    total: number;
    pending: number;
    inProgress: number;
    completed: number;
    skipped: number;
    cancelled: number;
    completionPercentage: number;
  };
}
