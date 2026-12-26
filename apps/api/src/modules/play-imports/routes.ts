import { bgStatsImportSchema, playImportSourceParamSchema } from '@onboard/shared';
import { Hono } from 'hono';
import { requireUser } from '../../auth/middleware.js';
import { userRateLimit } from '../../lib/user-rate-limit.js';
import { zValidator } from '../../lib/validator.js';
import type { AppEnv } from '../../types.js';
import type { BggPlaysSource } from './bgg-client.js';
import * as service from './service.js';

const HOUR_MS = 60 * 60 * 1000;

export const playImportRoutes = ({
  rateLimit,
  bgg,
}: {
  rateLimit: boolean;
  bgg: BggPlaysSource | undefined;
}) =>
  new Hono<AppEnv>()
    .use(requireUser)
    .use(async (c, next) => {
      await next();
      c.header('Cache-Control', 'private, no-store');
    })
    .get('/', async (c) => c.json(await service.getImportStatusService(c.var.user, !!bgg)))
    .post(
      '/bgstats',
      zValidator('json', bgStatsImportSchema),
      userRateLimit({ limit: 100, windowMs: HOUR_MS, enabled: rateLimit }),
      async (c) => {
        await service.importBgStatsService(c.var.user.id, c.req.valid('json').plays);
        return c.json(await service.getImportStatusService(c.var.user, !!bgg));
      },
    )
    .post(
      '/bgg/sync',
      userRateLimit({ limit: 10, windowMs: HOUR_MS, enabled: rateLimit }),
      async (c) => {
        await service.startBggSyncService(c.var.user, bgg);
        return c.json(await service.getImportStatusService(c.var.user, !!bgg), 202);
      },
    )
    .delete('/:source', zValidator('param', playImportSourceParamSchema), async (c) => {
      await service.deleteImportedPlaysService(c.var.user.id, c.req.valid('param').source);
      return c.body(null, 204);
    });
