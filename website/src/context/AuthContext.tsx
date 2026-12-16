import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { authApi } from '../api/auth.api';
import { ApiClientError } from '../api/client';
import {
  clearInMemorySession,
  setOnUnauthorizedListener,
} from '../api/client';
import type { AuthenticatedUser, UserRole } from '../api/types';

interface AuthContextValue {
  user: AuthenticatedUser | null;
  isInitializing: boolean;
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
      if (error instanceof ApiClientError && error.statusCode === 401) {
        clearInMemorySession();
        setUser(null);
      }
      // Network and server failures do not invalidate a still-valid in-memory session.
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const current = await authApi.getCurrentUser();
        if (active) {
          setUser(current);
        }
      } catch (error) {
        if (active && error instanceof ApiClientError && error.statusCode === 401) {
          clearInMemorySession();
          setUser(null);
        }
      } finally {
        if (active) {
          setIsInitializing(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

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
    await authApi.logout();
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isInitializing,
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
