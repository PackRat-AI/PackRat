import { authPlugin } from '@packrat/api/middleware/auth';
import {
  createShoppingItem,
  getShoppingItem,
  listShoppingItems,
  updateShoppingItem,
} from '@packrat/api/services/shoppingListService';
import {
  CreateShoppingListItemBodySchema,
  ShoppingListItemSchema,
  UpdateShoppingListItemBodySchema,
} from '@packrat/schemas/shoppingList';
import { Elysia, status } from 'elysia';
import { z } from 'zod';

const detail = (summary: string) => ({
  tags: ['Shopping List'],
  summary,
  security: [{ bearerAuth: [] }],
});

export const shoppingListRoutes = new Elysia({ prefix: '/shopping-list' })
  .model({
    'shoppingList.Item': ShoppingListItemSchema,
    'shoppingList.CreateItemBody': CreateShoppingListItemBodySchema,
    'shoppingList.UpdateItemBody': UpdateShoppingListItemBodySchema,
  })
  .use(authPlugin)

  .get(
    '/',
    async ({ user }) => z.array(ShoppingListItemSchema).parse(await listShoppingItems(user.userId)),
    {
      response: { 200: z.array(ShoppingListItemSchema) },
      isAuthenticated: true,
      detail: detail('List shopping list items'),
    },
  )

  .post(
    '/',
    async ({ body, user }) => {
      const result = await createShoppingItem({ userId: user.userId, body });
      if (!result.ok) return status(409, { error: 'Shopping list item id already in use' });
      return ShoppingListItemSchema.parse(result.item);
    },
    {
      body: 'shoppingList.CreateItemBody',
      isAuthenticated: true,
      detail: detail('Add shopping list item'),
    },
  )

  .get(
    '/:itemId',
    async ({ params, user }) => {
      const item = await getShoppingItem({ userId: user.userId, id: params.itemId });
      if (!item) return status(404, { error: 'Shopping list item not found' });
      return ShoppingListItemSchema.parse(item);
    },
    {
      params: z.object({ itemId: z.string() }),
      isAuthenticated: true,
      detail: detail('Get shopping list item'),
    },
  )

  .patch(
    '/:itemId',
    async ({ params, body, user }) => {
      const item = await updateShoppingItem({ userId: user.userId, id: params.itemId, body: body });
      if (!item) return status(404, { error: 'Shopping list item not found' });
      return ShoppingListItemSchema.parse(item);
    },
    {
      params: z.object({ itemId: z.string() }),
      body: 'shoppingList.UpdateItemBody',
      isAuthenticated: true,
      detail: detail('Update shopping list item, including marking it purchased'),
    },
  )

  .delete(
    '/:itemId',
    async ({ params, user }) => {
      const item = await updateShoppingItem({
        userId: user.userId,
        id: params.itemId,
        body: { deleted: true },
      });
      if (!item) return status(404, { error: 'Shopping list item not found' });
      return { success: true };
    },
    {
      params: z.object({ itemId: z.string() }),
      isAuthenticated: true,
      detail: detail('Delete shopping list item'),
    },
  );
