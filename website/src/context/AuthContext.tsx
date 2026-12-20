import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { authApi } from '../api/auth.api';
import {
  clearInMemorySession,
  getInMemoryAccessToken,
  prewarmBackendHealth,
  setOnUnauthorizedListener,
} from '../api/client';
import type { AuthenticatedUser, UserRole } from '../api/types';

interface AuthContextValue {
  user: AuthenticatedUser | null;
  isInitializing: boolean;
  initializationError: string | null;
  retryInitialization: () => Promise<void>;
  login: (mobile: string, password: string) => Promise<AuthenticatedUser>;
  register: (input: {
    fullName: string;
    mobile: string;
    password: string;
    role?: UserRole;
  }) => Promise<AuthenticatedUser>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function publishAccountLocale(user: AuthenticatedUser): void {
  if (typeof window !== 'undefined' && user.preferredLocale) {
    window.dispatchEvent(new CustomEvent('ayuvdwar:account-locale', {
      detail: { preferredLocale: user.preferredLocale },
    }));
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [isInitializing, setIsInitializing] = useState<boolean>(true);
  const [initializationError, setInitializationError] = useState<string | null>(null);

  useEffect(() => {
    setOnUnauthorizedListener(() => {
      clearInMemorySession();
      setUser(null);
    });
    return () => {
      setOnUnauthorizedListener(null);
    };
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const current = await authApi.getCurrentUser();
      setUser(current);
      publishAccountLocale(current);
    } catch {
      clearInMemorySession();
      setUser(null);
    }
  }, []);

  const retryInitialization = useCallback(async (): Promise<void> => {
    setIsInitializing(true);
    setInitializationError(null);
    try {
      // Pre-warm the backend /api/v1/health liveness endpoint in the background
      prewarmBackendHealth();

      // Access tokens are intentionally memory-only. After a fresh page load there
      // is no token to validate, so treat the visitor as signed out without making
      // an unauthenticated /auth/me request that produces a misleading server error.
      if (!getInMemoryAccessToken()) {
        setUser(null);
        return;
      }
      const current = await authApi.getCurrentUser();
      setUser(current);
      publishAccountLocale(current);
    } catch (error) {
      clearInMemorySession();
      setUser(null);
      setInitializationError(
        error instanceof Error
          ? error.message
          : 'सुरक्षित सत्र की जाँच नहीं हो सकी। कृपया पुनः प्रयास करें।'
      );
    } finally {
      setIsInitializing(false);
    }
  }, []);

  useEffect(() => {
    void retryInitialization();
  }, [retryInitialization]);

  const login = async (mobile: string, password: string): Promise<AuthenticatedUser> => {
    const res = await authApi.login({ mobile, password });
    setUser(res.user);
    publishAccountLocale(res.user);
    return res.user;
  };

  const register = async (input: {
    fullName: string;
    mobile: string;
    password: string;
    role?: UserRole;
  }): Promise<AuthenticatedUser> => {
    const res = await authApi.register(input);
    setUser(res.user);
    publishAccountLocale(res.user);
    return res.user;
  };

  const logout = async (): Promise<void> => {
    await authApi.logout();
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isInitializing,
        initializationError,
        retryInitialization,
        login,
        register,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
