import {
  apiRequest,
  clearInMemorySession,
  setInMemoryAccessToken,
  ApiClientError,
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
    } catch (error) {
      // An expired access cookie cannot pass authenticateToken. Fall back to a
      // refresh-cookie-only endpoint protected by strict Origin + CSRF checks.
      if (!(error instanceof ApiClientError) || error.statusCode !== 401) {
        throw error;
      }
      await apiRequest<{ loggedOut: boolean }>('/auth/logout/refresh-session', {
        method: 'POST',
        suppressUnauthorizedHook: true,
      });
    }
    clearInMemorySession();
  },
};
