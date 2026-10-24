import type { Request, Response, NextFunction } from 'express';
import { AppError } from '../errors/app-error.js';
import { ErrorCodes } from '../errors/error-codes.js';
import { env } from '../../config/env.js';

interface RateLimitBucket {
  timestamps: number[];
}

export class AuthRateLimiter {
  private readonly buckets = new Map<string, RateLimitBucket>();
  private customWindowMs?: number;
  private customMaxAttempts?: number;

  private get windowMs(): number {
    return this.customWindowMs ?? env.AUTH_RATE_LIMIT_WINDOW_MS;
  }

  private get maxAttempts(): number {
    return this.customMaxAttempts ?? env.AUTH_RATE_LIMIT_MAX_ATTEMPTS;
  }

  configureForTests(options?: { windowMs?: number; maxAttempts?: number }): void {
    this.customWindowMs = options?.windowMs;
    this.customMaxAttempts = options?.maxAttempts;
  }

  resetForTests(): void {
    this.buckets.clear();
    this.customWindowMs = undefined;
    this.customMaxAttempts = undefined;
  }

  private pruneStaleBuckets(cutoff: number): void {
    if (this.buckets.size < 500) {
      return;
    }
    for (const [k, bucket] of this.buckets.entries()) {
      const active = bucket.timestamps.filter((ts) => ts > cutoff);
      if (active.length === 0) {
        this.buckets.delete(k);
      } else {
        bucket.timestamps = active;
      }
    }
  }

  middleware = (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown-ip';
    const routePath = `${req.baseUrl || ''}${req.path || ''}`;
    const isBootstrapRoute = routePath.endsWith('/bootstrap');
    const mobileKey =
      !isBootstrapRoute &&
      req.body &&
      typeof req.body === 'object' &&
      typeof req.body.mobile === 'string'
        ? req.body.mobile.trim().slice(0, 20)
        : 'any';

    const now = Date.now();
    const cutoff = now - this.windowMs;
    this.pruneStaleBuckets(cutoff);

    const specificKey = `${ip}:${routePath}:${mobileKey}`;
    const ipRouteKey = `${ip}:${routePath}:__ip_aggregate__`;
    const ipAggregateMax = isBootstrapRoute ? this.maxAttempts : this.maxAttempts * 3;

    const specificBucket = this.buckets.get(specificKey) || { timestamps: [] };
    specificBucket.timestamps = specificBucket.timestamps.filter((ts) => ts > cutoff);

    const ipBucket = this.buckets.get(ipRouteKey) || { timestamps: [] };
    ipBucket.timestamps = ipBucket.timestamps.filter((ts) => ts > cutoff);

    const remainingSpecific = Math.max(0, this.maxAttempts - specificBucket.timestamps.length);
    const remainingIp = Math.max(0, ipAggregateMax - ipBucket.timestamps.length);
    const remaining = Math.min(remainingSpecific, remainingIp);

    res.setHeader('X-RateLimit-Limit', String(this.maxAttempts));

    if (
      specificBucket.timestamps.length >= this.maxAttempts ||
      ipBucket.timestamps.length >= ipAggregateMax
    ) {
      const oldest = specificBucket.timestamps[0] || ipBucket.timestamps[0] || now;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000));
      res.setHeader('X-RateLimit-Remaining', '0');
      res.setHeader('Retry-After', String(retryAfterSeconds));
      next(
        AppError.tooManyRequests(
          'Too many authentication attempts. Please wait before retrying.',
          { retryAfterSeconds },
          ErrorCodes.RATE_LIMIT_EXCEEDED
        )
      );
      return;
    }

    specificBucket.timestamps.push(now);
    this.buckets.set(specificKey, specificBucket);

    ipBucket.timestamps.push(now);
    this.buckets.set(ipRouteKey, ipBucket);

    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, remaining - 1)));
    next();
  };
}

export const authRateLimiter = new AuthRateLimiter();
