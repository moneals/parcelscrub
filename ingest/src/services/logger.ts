import pino, { type Logger } from 'pino';

const root: Logger = pino({ level: process.env.LOG_LEVEL ?? 'info', base: { service: 'parcelscrub-ingest' } });

export const getLogger = (module?: string): Logger => (module ? root.child({ module }) : root);
