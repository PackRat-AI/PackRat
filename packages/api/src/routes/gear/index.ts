import { authPlugin } from '@packrat/api/middleware/auth';
import {
  createGear,
  getGear,
  importGearFromPacks,
  listGear,
  updateGear,
} from '@packrat/api/services/gearService';
import {
  CreateGearItemBodySchema,
  GearImportResultSchema,
  GearItemSchema,
  UpdateGearItemBodySchema,
} from '@packrat/schemas/gear';
import { Elysia, status } from 'elysia';
import { z } from 'zod';

const detail = (summary: string) => ({
  tags: ['Gear'],
  summary,
  security: [{ bearerAuth: [] }],
});

export const gearRoutes = new Elysia({ prefix: '/gear' })
  .model({
    'gear.GearItem': GearItemSchema,
    'gear.CreateGearItemBody': CreateGearItemBodySchema,
    'gear.UpdateGearItemBody': UpdateGearItemBodySchema,
  })
  .use(authPlugin)

  .get('/', async ({ user }) => z.array(GearItemSchema).parse(await listGear(user.userId)), {
    response: { 200: z.array(GearItemSchema) },
    isAuthenticated: true,
    detail: detail('List owned gear'),
  })

  .post(
    '/',
    async ({ body, user }) => {
      const result = await createGear({ userId: user.userId, body });
      if (!result.ok) return status(409, { error: 'Gear item id already in use' });
      return GearItemSchema.parse(result.item);
    },
    {
      body: 'gear.CreateGearItemBody',
      isAuthenticated: true,
      detail: detail('Add owned gear'),
    },
  )

  .post(
    '/import-from-packs',
    async ({ user }) => GearImportResultSchema.parse(await importGearFromPacks(user.userId)),
    {
      response: { 200: GearImportResultSchema },
      isAuthenticated: true,
      detail: detail('Link pack items to owned gear, creating gear as needed'),
    },
  )

  .get(
    '/:gearItemId',
    async ({ params, user }) => {
      const item = await getGear({ userId: user.userId, id: params.gearItemId });
      if (!item) return status(404, { error: 'Gear item not found' });
      return GearItemSchema.parse(item);
    },
    {
      params: z.object({ gearItemId: z.string() }),
      isAuthenticated: true,
      detail: detail('Get owned gear item'),
    },
  )

  .patch(
    '/:gearItemId',
    async ({ params, body, user }) => {
      const item = await updateGear({ userId: user.userId, id: params.gearItemId, body: body });
      if (!item) return status(404, { error: 'Gear item not found' });
      return GearItemSchema.parse(item);
    },
    {
      params: z.object({ gearItemId: z.string() }),
      body: 'gear.UpdateGearItemBody',
      isAuthenticated: true,
      detail: detail('Update owned gear item'),
    },
  )

  .delete(
    '/:gearItemId',
    async ({ params, user }) => {
      const item = await updateGear({
        userId: user.userId,
        id: params.gearItemId,
        body: { deleted: true },
      });
      if (!item) return status(404, { error: 'Gear item not found' });
      return { success: true };
    },
    {
      params: z.object({ gearItemId: z.string() }),
      isAuthenticated: true,
      detail: detail('Delete owned gear item'),
    },
  );
