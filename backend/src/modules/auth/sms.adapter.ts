import { logger } from '../../common/utils/logger.util.js';
import { env } from '../../config/env.js';

export interface ISmsAdapter {
  sendOtp(mobile: string, otp: string): Promise<boolean>;
}

/**
 * DEVELOPMENT ONLY SMS ADAPTER
 *
 * CAUTION: This is an internal simulation adapter for development and testing environments.
 * It DOES NOT deliver actual SMS messages via telecom providers or DLT channels.
 * In production, an authorized Indian SMS/DLT gateway provider (e.g. Gupshup, ValueFirst, Twilio India)
 * must be configured and integrated with registered DLT sender IDs and approved PE templates.
 */
export class DevelopmentMockSmsAdapter implements ISmsAdapter {
  async sendOtp(mobile: string, otp: string): Promise<boolean> {
    if (env.NODE_ENV === 'production') {
      throw new Error(
        'SECURITY VIOLATION: DevelopmentMockSmsAdapter cannot be executed when NODE_ENV is set to production.'
      );
    }

    logger.info('[DEVELOPMENT ONLY] Mock SMS Dispatch Triggered', {
      recipient: mobile,
      simulationNote: 'This is a development mock. No real telecom delivery occurred.',
      maskedOtpForDev: env.NODE_ENV === 'development' ? `[DEV_DEBUG_OTP: ${otp}]` : '[REDACTED]',
    });

    // Simulate async network hop
    await new Promise((resolve) => setTimeout(resolve, 50));
    return true;
  }
}

/**
 * Production SMS Adapter (Placeholder skeleton awaiting production DLT provider configuration)
 */
export class ProductionSmsAdapter implements ISmsAdapter {
  async sendOtp(_mobile: string, _otp: string): Promise<boolean> {
    throw new Error(
      'Production SMS Gateway not yet configured. Please provide approved DLT entity credentials and templates.'
    );
  }
}

export const smsAdapter: ISmsAdapter =
  env.SMS_PROVIDER_MODE === 'real'
    ? new ProductionSmsAdapter()
    : new DevelopmentMockSmsAdapter();
