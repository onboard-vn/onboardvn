import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { auth } from './auth/better-auth.js';
import { env } from './lib/env.js';
import { logger } from './lib/logger.js';
import { purgeEndedOrigins } from './modules/midpoint/repo.js';

const app = createApp({ auth, rateLimit: env.NODE_ENV === 'production' });

serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  logger.info(`api listening on http://localhost:${info.port}`);
});

const HOUR_MS = 60 * 60 * 1000;
const purgeOrigins = () =>
  purgeEndedOrigins().catch((err: unknown) =>
    logger.error({ err }, 'failed to purge origins of ended meetups'),
  );
void purgeOrigins();
setInterval(() => void purgeOrigins(), HOUR_MS).unref();
