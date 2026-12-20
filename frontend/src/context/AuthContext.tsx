'use client';

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { authAPI, tokenStorage } from '@/services/api';
import { User } from '@/types';

interface AuthContextType {
  user: User | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  isAdmin: boolean;
  isStaff: boolean;
  isStudent: boolean;
  login: (ic_number: string, password: string) => Promise<{
    is_profile_completed?: boolean;
    must_change_password?: boolean;
    requires_2fa?: boolean;
    message?: string;
  }>;
  logout: () => void;
  refreshUser: () => Promise<void>;
  completeProfile: (data: { full_name: string; email: string; mobile: string }) => Promise<void>;
  changePassword: (newPassword: string, otp: string) => Promise<void>;
  requestChangePasswordOtp: () => Promise<any>;
  verifyChangePasswordOtp: (otp: string) => Promise<any>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const router = useRouter();
  const queryClient = useQueryClient();

  const refreshUser = useCallback(async () => {
    // Synchronously check token first — avoids a wasted network call
    const token = tokenStorage.getToken();
    if (!token) {
      setUser(null);
      setIsLoading(false);
      return;
    }
    try {
      const res = await authAPI.me();
      // Handle both raw user object and { success: true, user: {...} } formats
      const userData = res.data.success && res.data.user ? res.data.user : res.data;
      setUser(userData);
    } catch (error) {
      const status = (error as { response?: { status?: number } })?.response?.status;
      const permanentAuthFailure = status === 401 || status === 403;

      if (permanentAuthFailure) {
        setUser(null);
        tokenStorage.clearTokens();
      } else {
        // Keep tokens on temporary backend/network failures so a later retry can recover.
        console.error('Could not refresh the current user profile.', { status });
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Bootstrap: check auth state once on mount
  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const login = async (ic_number: string, password: string) => {
    const res = await authAPI.login({ ic_number, password });

    const { access_token, refresh_token, is_profile_completed, must_change_password } = res.data;
    tokenStorage.setTokens(access_token, refresh_token);
    queryClient.clear();
    await refreshUser();

    if (!tokenStorage.getToken()) {
      throw { response: { data: { detail: 'Failed to load user profile.' } } };
    }

    return { is_profile_completed, must_change_password };
  };

  const logout = () => {
    const refreshToken = tokenStorage.getRefreshToken();
    authAPI.logout(refreshToken).catch(() => {});
    tokenStorage.clearTokens();
    queryClient.clear();
    setUser(null);
    router.push('/login');
  };

  const completeProfile = async (data: { full_name: string; email: string; mobile: string }) => {
    await authAPI.completeProfile(data);
    await refreshUser();
  };

  const requestChangePasswordOtp = async () => {
    return await authAPI.requestChangePasswordOtp();
  };

  const verifyChangePasswordOtp = async (otp: string) => {
    return await authAPI.verifyChangePasswordOtp(otp);
  };

  const changePassword = async (newPassword: string, otp: string) => {
    await authAPI.changePassword({ new_password: newPassword, otp });
    await refreshUser();
  };

  const roleName = user?.role?.name?.toLowerCase() || '';
  const isAdmin = roleName === 'admin' || roleName === 'super_admin';
  const isStaff = isAdmin || roleName === 'faculty';
  const isStudent = roleName === 'student';

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isAuthenticated: !!user,
        isAdmin,
        isStaff,
        isStudent,
        login,
        logout,
        refreshUser,
        completeProfile,
        changePassword,
        requestChangePasswordOtp,
        verifyChangePasswordOtp,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) throw new Error('useAuth must be used within an AuthProvider');
  return context;
}
