import pino, { type Logger } from 'pino';

const root: Logger = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  base: { service: 'parcelscrub-api' },
  redact: ['*.email', '*.authorization', '*.apiKey', 'headers["x-api-key"]', 'headers["stripe-signature"]'],
});

export function getLogger(module?: string): Logger {
  return module ? root.child({ module }) : root;
}
