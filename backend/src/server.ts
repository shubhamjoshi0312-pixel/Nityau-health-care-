import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './common/utils/logger.util.js';
import { checkDatabaseConnection, prisma } from './database/prisma.js';

const startServer = async (): Promise<void> => {
  const app = createApp();

  // Test database connectivity (graceful: reports status without crashing server if db is offline)
  await checkDatabaseConnection();

  const server = app.listen(env.PORT, env.HOST, () => {
    logger.info(`NityaAyu Healthcare API server running on http://${env.HOST}:${env.PORT}`, {
      environment: env.NODE_ENV,
      port: env.PORT,
      healthEndpoint: `http://${env.HOST}:${env.PORT}/health`,
      apiRoot: `http://${env.HOST}:${env.PORT}/api/v1`,
    });
  });

  // Graceful shutdown handlers
  const shutdown = async (signal: string) => {
    logger.info(`Received ${signal}. Gracefully shutting down NityaAyu API server...`);
    server.close(async () => {
      try {
        await prisma.$disconnect();
        logger.info('Database client disconnected.');
      } catch (err) {
        logger.error('Error disconnecting database client', err);
      }
      process.exit(0);
    });

    // Force exit after 10s if hung
    setTimeout(() => {
      logger.error('Forced shutdown due to timeout');
      process.exit(1);
    }, 10000);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
};

startServer().catch((error) => {
  // eslint-disable-next-line no-console
  console.error('Fatal error starting NityaAyu API server:', error);
  process.exit(1);
});
