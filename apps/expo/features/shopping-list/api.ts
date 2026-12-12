import {
  type CreateShoppingListItemBody,
  type ShoppingListItem,
  ShoppingListItemSchema,
  type UpdateShoppingListItemBody,
} from '@packrat/schemas/shoppingList';
import * as Sentry from '@sentry/react-native';
import { SessionExpiredError } from 'expo-app/features/auth/lib/session';
import { apiClient } from 'expo-app/lib/api/packrat';

export const SHOPPING_LIST_QUERY_KEY = ['shoppingList'] as const;

type ApiError = { status: number; value: unknown };

function toError({ error, action, extra }: { error: ApiError; action: string; extra?: object }) {
  if (error.status === 401) return new SessionExpiredError();
  const err = Object.assign(
    new Error(`Shopping list request failed (${action}): ${error.status}`),
    {
      status: error.status,
    },
  );
  Sentry.captureException(err, {
    tags: { feature: 'shoppingList', action },
    extra: { ...extra, httpStatus: error.status, apiError: error.value },
  });
  return err;
}

export async function listShoppingItems(): Promise<ShoppingListItem[]> {
  Sentry.addBreadcrumb({ category: 'shoppingList', message: 'List items', level: 'info' });
  const { data, error } = await apiClient['shopping-list'].get();
  if (error) throw toError({ error, action: 'list' });
  return ShoppingListItemSchema.array().parse(data);
}

export async function createShoppingItem(
  body: CreateShoppingListItemBody,
): Promise<ShoppingListItem> {
  Sentry.addBreadcrumb({
    category: 'shoppingList',
    message: 'Create item',
    level: 'info',
    data: { id: body.id, catalogItemId: body.catalogItemId },
  });
  const { data, error } = await apiClient['shopping-list'].post(body);
  if (error) throw toError({ error, action: 'create', extra: { id: body.id } });
  return ShoppingListItemSchema.parse(data);
}

export async function updateShoppingItem({
  id,
  body,
}: {
  id: string;
  body: UpdateShoppingListItemBody;
}): Promise<ShoppingListItem> {
  Sentry.addBreadcrumb({
    category: 'shoppingList',
    message: 'Update item',
    level: 'info',
    data: { id, fields: Object.keys(body) },
  });
  const { data, error } = await apiClient['shopping-list']({ itemId: id }).patch(body);
  if (error) throw toError({ error, action: 'update', extra: { id } });
  return ShoppingListItemSchema.parse(data);
}

export async function deleteShoppingItem(id: string): Promise<void> {
  Sentry.addBreadcrumb({
    category: 'shoppingList',
    message: 'Delete item',
    level: 'info',
    data: { id },
  });
  const { error } = await apiClient['shopping-list']({ itemId: id }).delete();
  if (error) throw toError({ error, action: 'delete', extra: { id } });
}
