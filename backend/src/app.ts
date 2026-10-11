import express, { Express, Request, Response, NextFunction } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { env } from './config/env.js';
import { requestIdMiddleware } from './common/middleware/request-id.middleware.js';
import { errorHandler } from './common/middleware/error-handler.middleware.js';
import { sendSuccess } from './common/utils/response.util.js';
import { AppError } from './common/errors/app-error.js';
import { isDatabaseConnected } from './database/prisma.js';
import { apiV1Router } from './routes/index.js';

export const createApp = (): Express => {
  const app = express();

  // 1. Security Headers via Helmet
  app.use(helmet());

  // 2. CORS configuration: strict origin check in production
  const allowedOrigins = env.CORS_ORIGINS.split(',').map((o) => o.trim());
  app.use(
    cors({
      origin: (origin, callback) => {
        // Allow mobile apps, curl, server-to-server requests without Origin header
        if (!origin) {
          callback(null, true);
          return;
        }

        if (env.NODE_ENV === 'development' || allowedOrigins.includes(origin)) {
          callback(null, true);
        } else {
          callback(new Error('Cross-Origin Request Blocked by CORS'));
        }
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
    })
  );

  // 3. Body Parsing with strict size limits
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));

  // 4. Request ID tracing
  app.use(requestIdMiddleware);

  // 5. Global API Rate Limiter
  const globalApiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 200, // max 200 requests per 15 minutes per IP
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      error: {
        code: 'TOO_MANY_REQUESTS',
        message: 'Too many requests from this client. Please try again after 15 minutes.',
      },
    },
  });

  // 6. Health Check Endpoint (GET /health)
  app.get('/health', (_req: Request, res: Response) => {
    const dbStatus = isDatabaseConnected() ? 'connected' : 'disconnected (degraded mode)';
    sendSuccess(res, {
      status: 'ok',
      service: 'nityaayu-backend',
      environment: env.NODE_ENV,
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
      database: dbStatus,
      version: '1.0.0-mvp.1',
    });
  });

  // 7. Mount API v1 Routes with rate limiting
  app.use('/api', globalApiLimiter);
  app.use('/api/v1', apiV1Router);

  // 8. 404 Handler for undefined routes
  app.use((req: Request, _res: Response, next: NextFunction) => {
    next(AppError.notFound(`Route not found: ${req.method} ${req.originalUrl}`));
  });

  // 9. Centralized Error Handler
  app.use(errorHandler);

  return app;
};
