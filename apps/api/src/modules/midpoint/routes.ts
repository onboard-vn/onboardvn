import {
  areaSchema,
  hostOriginInputSchema,
  idParamSchema,
  midpointOriginParamSchema,
  midpointVoteParamSchema,
  type MyAreaDto,
} from '@onboard/shared';
import { Hono } from 'hono';
import { requireUser } from '../../auth/middleware.js';
import { zValidator } from '../../lib/validator.js';
import type { AppEnv } from '../../types.js';
import * as repo from './repo.js';
import * as service from './service.js';

export const myAreaRoutes = new Hono<AppEnv>()
  .get('/', requireUser, async (c) => {
    c.header('Cache-Control', 'private, no-store');
    return c.json<MyAreaDto>({ area: await repo.findArea(c.var.user.id) });
  })
  .put('/', requireUser, zValidator('json', areaSchema), async (c) => {
    const area = c.req.valid('json');
    await repo.saveArea(c.var.user.id, area);
    return c.json<MyAreaDto>({ area });
  })
  .delete('/', requireUser, async (c) => {
    await repo.deleteArea(c.var.user.id);
    return c.body(null, 204);
  });

const meetupParam = zValidator('param', idParamSchema);
const originParam = zValidator('param', midpointOriginParamSchema);
const voteParam = zValidator('param', midpointVoteParamSchema);

export const midpointRoutes = new Hono<AppEnv>()
  .get('/:id/midpoint', requireUser, meetupParam, async (c) => {
    c.header('Cache-Control', 'private, no-store');
    return c.json(await service.getMidpointService(c.req.valid('param').id, c.var.user.id));
  })
  .put(
    '/:id/midpoint/origin',
    requireUser,
    meetupParam,
    zValidator('json', areaSchema),
    async (c) => {
      await service.setOwnOriginService(
        c.req.valid('param').id,
        c.var.user.id,
        c.req.valid('json'),
      );
      return c.body(null, 204);
    },
  )
  .delete('/:id/midpoint/origin', requireUser, meetupParam, async (c) => {
    await service.deleteOwnOriginService(c.req.valid('param').id, c.var.user.id);
    return c.body(null, 204);
  })
  .post(
    '/:id/midpoint/origins',
    requireUser,
    meetupParam,
    zValidator('json', hostOriginInputSchema),
    async (c) => {
      await service.addHostOriginService(
        c.req.valid('param').id,
        c.var.user.id,
        c.req.valid('json'),
      );
      return c.body(null, 204);
    },
  )
  .delete('/:id/midpoint/origins/:originId', requireUser, originParam, async (c) => {
    const { id, originId } = c.req.valid('param');
    await service.deleteHostOriginService(id, c.var.user.id, originId);
    return c.body(null, 204);
  })
  .put('/:id/midpoint/votes/:cafeId', requireUser, voteParam, async (c) => {
    const { id, cafeId } = c.req.valid('param');
    await service.voteService(id, c.var.user.id, cafeId, true);
    return c.body(null, 204);
  })
  .delete('/:id/midpoint/votes/:cafeId', requireUser, voteParam, async (c) => {
    const { id, cafeId } = c.req.valid('param');
    await service.voteService(id, c.var.user.id, cafeId, false);
    return c.body(null, 204);
  });
