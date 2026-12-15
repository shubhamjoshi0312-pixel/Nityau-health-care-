import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { authApi } from '../api/auth.api';
import {
  ApiClientError,
  clearInMemorySession,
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
      setInitializationError(null);
    } catch (error) {
      // A 401 means the server rejected/expired the session. Network and 5xx
      // failures do not prove the session is invalid, so preserve it for retry.
      if (error instanceof ApiClientError && error.statusCode === 401) {
        clearInMemorySession();
        setUser(null);
        setInitializationError(null);
        return;
      }
      throw error;
    }
  }, []);

  const retryInitialization = useCallback(async (): Promise<void> => {
    setIsInitializing(true);
    setInitializationError(null);
    try {
      // Always ask the server to restore the session. The browser's HttpOnly
      // cookie is intentionally not readable by JavaScript and may be the
      // only credential available after a full page refresh.
      const current = await authApi.getCurrentUser();
      setUser(current);
    } catch (error) {
      if (error instanceof ApiClientError && error.statusCode === 401) {
        clearInMemorySession();
        setUser(null);
      } else {
        // Keep the HttpOnly cookie and any in-memory token untouched. A
        // temporary network/server failure must not be treated as logout.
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
    setInitializationError(null);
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
    setInitializationError(null);
    setUser(res.user);
    return res.user;
  };

  const logout = async (): Promise<void> => {
    // Only clear the visible user after the server confirms token revocation
    // and cookie clearing. On a network failure, keep the current session UI.
    await authApi.logout();
    setUser(null);
    setInitializationError(null);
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
