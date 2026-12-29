import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { authApi } from '../api/auth.api';
import {
  ApiClientError,
  clearInMemorySession,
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
    } catch (error) {
      // A transient network failure must not turn a still-valid cookie session into a local logout.
      if (error instanceof ApiClientError && error.statusCode === 401) {
        clearInMemorySession();
        setUser(null);
      }
    }
  }, []);

  const retryInitialization = useCallback(async (): Promise<void> => {
    setIsInitializing(true);
    setInitializationError(null);
    try {
      // Pre-warm the backend /api/v1/health liveness endpoint in the background
      prewarmBackendHealth();

      // The HttpOnly API session cookie survives page reloads. Ask /auth/me to
      // restore the signed-in user without reading or persisting the session token.
      const current = await authApi.getCurrentUser();
      setUser(current);
    } catch (error) {
      // Only a confirmed 401 means the cookie session is absent/invalid.
      // Network/server failures must not be converted into a logout.
      if (error instanceof ApiClientError && error.statusCode === 401) {
        clearInMemorySession();
        setUser(null);
      } else {
        setInitializationError(
          error instanceof Error
            ? error.message
            : 'सुरक्षित सत्र की जाँच नहीं हो सकी। कृपया पुनः प्रयास करें।'
        );
      }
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
    return res.user;
  };

  const logout = async (): Promise<void> => {
    // Only clear the visible user after the server confirms logout. A failed network
    // request may leave the HttpOnly cookie valid, so preserve the current UI state.
    await authApi.logout();
    clearInMemorySession();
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
