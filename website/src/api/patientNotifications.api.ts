import { apiRequest } from './client';

export interface PatientNotificationRecord {
  id: string;
  type: string;
  titleHi: string;
  titleEn: string;
  bodyHi: string;
  bodyEn: string;
  targetType: string | null;
  targetId: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface PatientNotificationInbox {
  items: PatientNotificationRecord[];
  unreadCount: number;
}

export const patientNotificationsApi = {
  async list(limit = 20): Promise<PatientNotificationInbox> {
    return apiRequest<PatientNotificationInbox>('/patient/notifications', {
      method: 'GET',
      query: { limit: String(Math.min(50, Math.max(1, Math.trunc(limit)))) },
    });
  },

  async markRead(notificationId: string): Promise<{ updated: boolean }> {
    return apiRequest<{ updated: boolean }>(
      `/patient/notifications/${encodeURIComponent(notificationId)}/read`,
      { method: 'PATCH' }
    );
  },

  async markAllRead(): Promise<{ updatedCount: number }> {
    return apiRequest<{ updatedCount: number }>('/patient/notifications/read-all', {
      method: 'POST',
      body: {},
    });
  },
};
