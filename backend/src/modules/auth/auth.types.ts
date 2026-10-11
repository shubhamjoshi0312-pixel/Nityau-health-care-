import { UserRole } from '../../common/types/roles.enum.js';

export interface OtpRecord {
  mobile: string;
  hashedOtp: string;
  salt: string;
  expiresAt: number;
  attemptsRemaining: number;
  lastRequestedAt: number;
}

export interface RequestOtpResponse {
  message: string;
  expiresInSeconds: number;
  devDebugNote?: string;
  devOtp?: string;
}

export interface VerifyOtpResponse {
  user: {
    id: string;
    mobile: string;
    role: UserRole;
    isNewUser: boolean;
  };
  tokens: {
    accessToken: string;
    refreshToken: string;
    tokenType: string;
    expiresIn: string;
  };
}
