import {
  type CreateGearItemBody,
  type GearItem,
  GearItemSchema,
  type UpdateGearItemBody,
} from '@packrat/schemas/gear';
import * as Sentry from '@sentry/react-native';
import { SessionExpiredError } from 'expo-app/features/auth/lib/session';
import { apiClient } from 'expo-app/lib/api/packrat';

export const GEAR_QUERY_KEY = ['gear'] as const;

type ApiError = { status: number; value: unknown };

/** One error per failed call, carrying the HTTP status so the query cache can classify it. */
function toError({ error, action, extra }: { error: ApiError; action: string; extra?: object }) {
  if (error.status === 401) return new SessionExpiredError();
  const err = Object.assign(new Error(`Gear request failed (${action}): ${error.status}`), {
    status: error.status,
  });
  Sentry.captureException(err, {
    tags: { feature: 'gearInventory', action },
    extra: { ...extra, httpStatus: error.status, apiError: error.value },
  });
  return err;
}

export async function listGear(): Promise<GearItem[]> {
  Sentry.addBreadcrumb({ category: 'gearInventory', message: 'List gear', level: 'info' });
  const { data, error } = await apiClient.gear.get();
  if (error) throw toError({ error, action: 'list' });
  return GearItemSchema.array().parse(data);
}

export async function createGear(body: CreateGearItemBody): Promise<GearItem> {
  Sentry.addBreadcrumb({
    category: 'gearInventory',
    message: 'Create gear',
    level: 'info',
    data: { id: body.id, catalogItemId: body.catalogItemId },
  });
  const { data, error } = await apiClient.gear.post(body);
  if (error) throw toError({ error, action: 'create', extra: { id: body.id } });
  return GearItemSchema.parse(data);
}

export async function updateGear({
  id,
  body,
}: {
  id: string;
  body: UpdateGearItemBody;
}): Promise<GearItem> {
  Sentry.addBreadcrumb({
    category: 'gearInventory',
    message: 'Update gear',
    level: 'info',
    data: { id, fields: Object.keys(body) },
  });
  const { data, error } = await apiClient.gear({ gearItemId: id }).patch(body);
  if (error) throw toError({ error, action: 'update', extra: { id } });
  return GearItemSchema.parse(data);
}

export async function deleteGear(id: string): Promise<void> {
  Sentry.addBreadcrumb({
    category: 'gearInventory',
    message: 'Delete gear',
    level: 'info',
    data: { id },
  });
  const { error } = await apiClient.gear({ gearItemId: id }).delete();
  if (error) throw toError({ error, action: 'delete', extra: { id } });
}
