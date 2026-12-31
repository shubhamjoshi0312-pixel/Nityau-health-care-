import { createHmac, randomInt } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { AppError } from '../errors/app-error.js';
import { ErrorCodes } from '../errors/error-codes.js';
import { env } from '../../config/env.js';
import {
  prisma,
  isPrismaSerializationError,
  type DatabaseClient,
} from '../../database/prisma.js';

interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds?: number;
}

export class AuthRateLimiter {
  private customWindowMs?: number;
  private customMaxAttempts?: number;
  private lastCleanupAt: number;

  constructor(private readonly database: DatabaseClient = prisma) {
    this.lastCleanupAt = Date.now();
  }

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
    this.customWindowMs = undefined;
    this.customMaxAttempts = undefined;
    this.lastCleanupAt = Date.now();
  }

  private hashBucketKey(value: string): string {
    // Keyed pseudonymization: raw IP addresses and mobile numbers are never persisted.
    // The JWT access secret is stable across backend instances and already provisioned.
    return createHmac('sha256', env.JWT_ACCESS_SECRET)
      .update(`ayuvdwar:auth-rate-limit:v1:${value}`)
      .digest('hex');
  }

  private async runLimiterTransaction<T>(
    work: (tx: DatabaseClient) => Promise<T>
  ): Promise<T> {
    let retries = 0;
    while (true) {
      try {
        return await this.database.$transaction(work, { isolationLevel: 'Serializable' });
      } catch (error) {
        if (isPrismaSerializationError(error) && retries < 5) {
          retries += 1;
          // Jitter prevents multiple instances from repeatedly colliding in lockstep.
          await new Promise((resolve) => setTimeout(resolve, randomInt(8, 30) * retries));
          continue;
        }
        throw error;
      }
    }
  }

  private async consume(
    specificKey: string,
    ipRouteKey: string,
    ipAggregateMax: number,
    now: Date
  ): Promise<RateLimitDecision> {
    const cutoff = new Date(now.getTime() - this.windowMs);
    const specificHash = this.hashBucketKey(specificKey);
    const ipHash = this.hashBucketKey(ipRouteKey);

    return this.runLimiterTransaction(async (tx) => {
      const specificCount = await tx.authRateLimitAttempt.count({
        where: { bucketKey: specificHash, attemptedAt: { gt: cutoff } },
      });
      const ipCount = await tx.authRateLimitAttempt.count({
        where: { bucketKey: ipHash, attemptedAt: { gt: cutoff } },
      });

      const specificExceeded = specificCount >= this.maxAttempts;
      const ipExceeded = ipCount >= ipAggregateMax;
      if (specificExceeded || ipExceeded) {
        const blockingExpiryTimes: number[] = [];

        if (specificExceeded) {
          const oldest = await tx.authRateLimitAttempt.findMany({
            where: { bucketKey: specificHash, attemptedAt: { gt: cutoff } },
            orderBy: { attemptedAt: 'asc' },
            take: 1,
          });
          const attemptedAt = oldest[0]?.attemptedAt;
          if (attemptedAt instanceof Date) {
            blockingExpiryTimes.push(attemptedAt.getTime() + this.windowMs);
          }
        }

        if (ipExceeded) {
          const oldest = await tx.authRateLimitAttempt.findMany({
            where: { bucketKey: ipHash, attemptedAt: { gt: cutoff } },
            orderBy: { attemptedAt: 'asc' },
            take: 1,
          });
          const attemptedAt = oldest[0]?.attemptedAt;
          if (attemptedAt instanceof Date) {
            blockingExpiryTimes.push(attemptedAt.getTime() + this.windowMs);
          }
        }

        const unblockAt = blockingExpiryTimes.length
          ? Math.max(...blockingExpiryTimes)
          : now.getTime() + 1000;
        return {
          allowed: false,
          remaining: 0,
          retryAfterSeconds: Math.max(1, Math.ceil((unblockAt - now.getTime()) / 1000)),
        };
      }

      await tx.authRateLimitAttempt.create({
        data: { bucketKey: specificHash, attemptedAt: now },
      });
      await tx.authRateLimitAttempt.create({
        data: { bucketKey: ipHash, attemptedAt: now },
      });

      // Opportunistic bounded cleanup. Each instance runs it at most once every 30 seconds,
      // and each pass removes no more than 1,000 expired attempt rows.
      if (now.getTime() - this.lastCleanupAt >= 30_000) {
        const expired = await tx.authRateLimitAttempt.findMany({
          where: { attemptedAt: { lt: new Date(now.getTime() - this.windowMs * 2) } },
          orderBy: { attemptedAt: 'asc' },
          take: 1000,
          select: { id: true },
        });
        if (expired.length) {
          await tx.authRateLimitAttempt.deleteMany({
            where: { id: { in: expired.map((item) => item.id) } },
          });
        }
        this.lastCleanupAt = now.getTime();
      }

      return {
        allowed: true,
        remaining: Math.max(
          0,
          Math.min(this.maxAttempts - specificCount, ipAggregateMax - ipCount) - 1
        ),
      };
    });
  }

  middleware = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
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

    const specificKey = JSON.stringify(['specific', ip, routePath, mobileKey]);
    const ipRouteKey = JSON.stringify(['ip-aggregate', ip, routePath]);
    const ipAggregateMax = isBootstrapRoute ? this.maxAttempts : this.maxAttempts * 3;

    res.setHeader('X-RateLimit-Limit', String(this.maxAttempts));

    try {
      const decision = await this.consume(specificKey, ipRouteKey, ipAggregateMax, new Date());
      res.setHeader('X-RateLimit-Remaining', String(decision.remaining));
      if (!decision.allowed) {
        const retryAfterSeconds = decision.retryAfterSeconds ?? 1;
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
      next();
    } catch {
      // Never bypass authentication protection when shared storage is unavailable.
      next(
        AppError.serviceUnavailable(
          'Authentication protection is temporarily unavailable. Please retry shortly.',
          ErrorCodes.SERVICE_UNAVAILABLE
        )
      );
    }
  };
}

export const authRateLimiter = new AuthRateLimiter();
