import {
  apiRequest,
  clearInMemorySession,
  setInMemoryAccessToken,
} from './client';
import type {
  AuthenticatedUser,
  AuthSessionResponse,
  UserRole,
} from './types';

export const authApi = {
  async register(input: {
    fullName: string;
    mobile: string;
    password: string;
    role?: UserRole;
    postalCode?: string;
  }): Promise<AuthSessionResponse> {
    const session = await apiRequest<AuthSessionResponse>('/auth/register', {
      method: 'POST',
      body: input,
    });
    if (session.accessToken) {
      setInMemoryAccessToken(session.accessToken);
    }
    return session;
  },

  async login(input: {
    mobile: string;
    password: string;
  }): Promise<AuthSessionResponse> {
    const session = await apiRequest<AuthSessionResponse>('/auth/login', {
      method: 'POST',
      body: input,
    });
    if (session.accessToken) {
      setInMemoryAccessToken(session.accessToken);
    }
    return session;
  },

  async getCurrentUser(): Promise<AuthenticatedUser> {
    return apiRequest<AuthenticatedUser>('/auth/me', {
      method: 'GET',
    });
  },

  async logout(): Promise<void> {
    try {
      await apiRequest<{ message: string }>('/auth/logout', {
        method: 'POST',
      });
    } finally {
      clearInMemorySession();
    }
  },
};
