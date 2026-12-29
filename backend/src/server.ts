import http from 'http';
import { pathToFileURL } from 'url';
import { createApp } from './app.js';
import { env, validateRuntimeEnvironment } from './config/env.js';
import { disconnectDatabase, prewarmDatabaseConnection } from './database/prisma.js';
import { redactSensitiveText } from './common/utils/logger.util.js';
import { processDoctorConsultationOutboxBatch } from './modules/doctor-consultations/doctor-consultation-outbox.worker.js';
import { processDoctorConsultationTimeoutBatch } from './modules/doctor-consultations/doctor-consultation-timeout.worker.js';

export interface RunningServerHandle {
  server: http.Server;
  port: number;
  host: string;
  shutdown: (signal?: string) => Promise<void>;
}
export const RunningServerHandle = {};

const SHUTDOWN_TIMEOUT_MS = 10_000;

/**
 * Starts the NityaAyu clinical backend HTTP server on the configured PORT and 0.0.0.0.
 * Validates runtime environment and registers graceful SIGTERM/SIGINT shutdown handlers.
 */
export async function startServer(options?: {
  port?: number;
  host?: string;
  skipSignalHandlers?: boolean;
}): Promise<RunningServerHandle> {
  // Default standalone server process to 'production' if NODE_ENV was omitted so it never
  // falls back to 'test' defaults when booted as a server.
  const effectiveNodeEnv = process.env.NODE_ENV || 'production';
  validateRuntimeEnvironment({ NODE_ENV: effectiveNodeEnv });

  const app = createApp();
  const targetPort = options?.port ?? env.PORT;
  const targetHost = options?.host ?? '0.0.0.0';

  const server = http.createServer(app);

  await new Promise<void>((resolve, reject) => {
    const onError = (err: Error) => {
      server.removeListener('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.removeListener('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(targetPort, targetHost);
  });

  // Safely pre-warm the Prisma database connection in the background without blocking startup
  void prewarmDatabaseConnection();

  // Keep durable consultation lifecycle notifications moving without requiring a separately
  // billed Render Cron service. Database-level atomic claims and recipient dedupe keys make
  // overlapping instances/retries safe; the database remains the source of truth.
  let outboxWorkerInFlight: Promise<unknown> | null = null;
  let outboxWorkerTimer: NodeJS.Timeout | null = null;
  const runOutboxBatch = (): void => {
    if (env.NODE_ENV === 'test' || outboxWorkerInFlight) return;
    outboxWorkerInFlight = Promise.all([
      processDoctorConsultationOutboxBatch({ batchSize: 25 }).then((result) => {
        if (result.claimed > 0) console.info('[doctor-consultation-outbox] batch finished', result);
      }).catch((error: unknown) => {
        const rawReason = error instanceof Error ? error.message : 'Unknown outbox worker failure';
        console.error('[doctor-consultation-outbox] batch failed', redactSensitiveText(rawReason));
      }),
      processDoctorConsultationTimeoutBatch({ batchSize: 50 }).then((result) => {
        if (result.expiredUnpaid > 0 || result.timedOutRings > 0) {
          console.info('[doctor-consultation-timeouts] batch finished', result);
        }
      }).catch((error: unknown) => {
        const rawReason = error instanceof Error ? error.message : 'Unknown consultation timeout failure';
        console.error('[doctor-consultation-timeouts] batch failed', redactSensitiveText(rawReason));
      }),
    ]).finally(() => {
      outboxWorkerInFlight = null;
    });
  };
  if (env.NODE_ENV !== 'test') {
    runOutboxBatch();
    outboxWorkerTimer = setInterval(runOutboxBatch, 15_000);
    outboxWorkerTimer.unref?.();
  }

  const addressInfo = server.address();
  const boundPort =
    typeof addressInfo === 'object' && addressInfo !== null ? addressInfo.port : targetPort;

  let shutdownPromise: Promise<void> | null = null;

  const shutdown = (_signal: string = 'SIGTERM'): Promise<void> => {
    if (shutdownPromise) {
      return shutdownPromise;
    }

    shutdownPromise = (async () => {
      if (outboxWorkerTimer) {
        clearInterval(outboxWorkerTimer);
        outboxWorkerTimer = null;
      }
      if (outboxWorkerInFlight) {
        await Promise.race([
          outboxWorkerInFlight,
          new Promise((resolve) => setTimeout(resolve, SHUTDOWN_TIMEOUT_MS)),
        ]);
      }
      if (!options?.skipSignalHandlers) {
        process.removeListener('SIGTERM', onSigTerm);
        process.removeListener('SIGINT', onSigInt);
      }

      try {
        await new Promise<void>((resolve) => {
          const forceTimer = setTimeout(() => {
            resolve();
          }, SHUTDOWN_TIMEOUT_MS);
          forceTimer.unref?.();

          server.close(() => {
            clearTimeout(forceTimer);
            resolve();
          });
        });
      } finally {
        await disconnectDatabase();
      }
    })();

    return shutdownPromise;
  };

  const onSigTerm = () => {
    void shutdown('SIGTERM');
  };
  const onSigInt = () => {
    void shutdown('SIGINT');
  };

  if (!options?.skipSignalHandlers) {
    process.once('SIGTERM', onSigTerm);
    process.once('SIGINT', onSigInt);
  }

  return {
    server,
    port: boundPort,
    host: targetHost,
    shutdown,
  };
}

const isMainModule =
  Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMainModule) {
  startServer()
    .then(({ host, port }) => {
      console.info(
        JSON.stringify({
          level: 'INFO',
          message: 'NityaAyu clinical backend server started',
          host,
          port,
          nodeEnv: process.env.NODE_ENV || 'production',
          timestamp: new Date().toISOString(),
        })
      );
    })
    .catch(async (err: unknown) => {
      const rawReason =
        err instanceof Error ? err.message : 'Unexpected server startup failure';
      const safeMessage = redactSensitiveText(rawReason);
      console.error(
        JSON.stringify({
          level: 'ERROR',
          message: 'Failed to start NityaAyu clinical backend server',
          reason: safeMessage,
          timestamp: new Date().toISOString(),
        })
      );
      await disconnectDatabase();
      process.exitCode = 1;
    });
}
