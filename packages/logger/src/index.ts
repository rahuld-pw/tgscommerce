import pino, { type Logger } from 'pino';

const level = process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'test' ? 'silent' : 'info');

/** Root logger. JSON lines in production; redacts secrets and personal data. */
export const logger: Logger = pino({
  level,
  base: { service: process.env.SERVICE_NAME ?? 'gurukulam' },
  redact: {
    paths: [
      'password',
      'otp',
      'code',
      '*.password',
      '*.otp',
      '*.code',
      'headers.authorization',
      'headers.cookie',
      'req.headers.authorization',
      'req.headers.cookie',
    ],
    censor: '[redacted]',
  },
});

export function childLogger(bindings: Record<string, unknown>): Logger {
  return logger.child(bindings);
}

export type { Logger };
