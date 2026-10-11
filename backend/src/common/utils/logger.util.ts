type LogLevel = 'info' | 'warn' | 'error' | 'debug';

interface LogPayload {
  level: LogLevel;
  message: string;
  timestamp: string;
  requestId?: string;
  context?: Record<string, unknown>;
  error?: unknown;
}

export const logger = {
  log(level: LogLevel, message: string, context?: Record<string, unknown>, requestId?: string, error?: unknown): void {
    const payload: LogPayload = {
      level,
      message,
      timestamp: new Date().toISOString(),
    };

    if (requestId) {
      payload.requestId = requestId;
    }
    if (context) {
      payload.context = context;
    }
    if (error !== undefined) {
      payload.error = error instanceof Error ? { message: error.message, stack: error.stack } : error;
    }

    const formatted = JSON.stringify(payload);
    if (level === 'error') {
      // eslint-disable-next-line no-console
      console.error(formatted);
    } else if (level === 'warn') {
      // eslint-disable-next-line no-console
      console.warn(formatted);
    } else {
      // eslint-disable-next-line no-console
      console.log(formatted);
    }
  },

  info(message: string, context?: Record<string, unknown>, requestId?: string): void {
    this.log('info', message, context, requestId);
  },

  warn(message: string, context?: Record<string, unknown>, requestId?: string): void {
    this.log('warn', message, context, requestId);
  },

  error(message: string, error?: unknown, context?: Record<string, unknown>, requestId?: string): void {
    this.log('error', message, context, requestId, error);
  },

  debug(message: string, context?: Record<string, unknown>, requestId?: string): void {
    if (process.env.NODE_ENV !== 'production') {
      this.log('debug', message, context, requestId);
    }
  },
};
