import { PrismaClient } from '@prisma/client';
import { logger } from '../common/utils/logger.util.js';

let prismaInstance: PrismaClient | null = null;
let isConnected = false;

export const getPrismaClient = (): PrismaClient => {
  if (!prismaInstance) {
    prismaInstance = new PrismaClient({
      log:
        process.env.NODE_ENV === 'development'
          ? ['warn', 'error']
          : ['error'],
    });
  }
  return prismaInstance;
};

export const checkDatabaseConnection = async (): Promise<{
  connected: boolean;
  message: string;
}> => {
  const client = getPrismaClient();
  try {
    // Run simple lightweight query to verify connectivity
    await client.$queryRawUnsafe('SELECT 1');
    isConnected = true;
    logger.info('Database connection established successfully');
    return { connected: true, message: 'Database connected and healthy' };
  } catch (error: unknown) {
    isConnected = false;
    const errorMessage = error instanceof Error ? error.message : 'Unknown database error';
    logger.warn('Database is currently unreachable or uninitialized', {
      error: errorMessage,
      note: 'Server continues running in degraded mode. Configure DATABASE_URL and run prisma migrations.',
    });
    return {
      connected: false,
      message: `Database connection unavailable: ${errorMessage}`,
    };
  }
};

export const isDatabaseConnected = (): boolean => isConnected;

export const prisma = getPrismaClient();
