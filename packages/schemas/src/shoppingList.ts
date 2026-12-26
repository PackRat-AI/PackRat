import { WEIGHT_UNITS } from '@packrat/constants';
import { z } from 'zod';
import { datetimeString } from './utils';

const nullableDateString = z.preprocess(
  (v) => (v instanceof Date ? v.toISOString() : v),
  z.string().datetime().nullable(),
);

/** Gear the user still needs to buy. See docs/features/shopping-list.md. */
export const ShoppingListItemSchema = z.object({
  id: z.string(),
  userId: z.string(),
  name: z.string(),
  category: z.string().nullable(),
  brand: z.string().nullable(),
  quantity: z.number().int().min(1),
  weight: z.number().nullable(),
  weightUnit: z.enum(WEIGHT_UNITS).nullable(),
  image: z.string().nullable(),
  estimatedPrice: z.number().nullable(),
  notes: z.string().nullable(),
  catalogItemId: z.number().int().nullable(),
  packId: z.string().nullable(),
  packItemId: z.string().nullable(),
  purchasedAt: nullableDateString,
  gearItemId: z.string().nullable(),
  deleted: z.boolean(),
  createdAt: datetimeString,
  updatedAt: datetimeString,
});

const shoppingFields = {
  name: z.string().trim().min(1).max(200),
  category: z.string().trim().max(100).nullable(),
  brand: z.string().trim().max(200).nullable(),
  quantity: z.number().int().min(1).max(999),
  weight: z.number().min(0).max(1_000_000).nullable(),
  weightUnit: z.enum(WEIGHT_UNITS).nullable(),
  image: z.string().max(2_000).nullable(),
  estimatedPrice: z.number().min(0).max(1_000_000).nullable(),
  notes: z.string().max(5_000).nullable(),
  catalogItemId: z.number().int().nullable(),
  packId: z.string().nullable(),
  packItemId: z.string().nullable(),
};

export const CreateShoppingListItemBodySchema = z.object({
  id: z.string().min(1).max(64),
  name: shoppingFields.name,
  category: shoppingFields.category.optional(),
  brand: shoppingFields.brand.optional(),
  quantity: shoppingFields.quantity.optional(),
  weight: shoppingFields.weight.optional(),
  weightUnit: shoppingFields.weightUnit.optional(),
  image: shoppingFields.image.optional(),
  estimatedPrice: shoppingFields.estimatedPrice.optional(),
  notes: shoppingFields.notes.optional(),
  catalogItemId: shoppingFields.catalogItemId.optional(),
  packId: shoppingFields.packId.optional(),
  packItemId: shoppingFields.packItemId.optional(),
});

/**
 * `purchasedAt` set → the server creates the owned gear item with the
 * client-minted `gearItemId` (so an offline replay never makes two).
 * `purchasedAt: null` → the gear item that purchase created is removed.
 */
export const UpdateShoppingListItemBodySchema = z
  .object({
    ...shoppingFields,
    purchasedAt: z.string().datetime().nullable(),
    gearItemId: z.string().min(1).max(64).nullable(),
    deleted: z.boolean(),
  })
  .partial();

export type ShoppingListItem = z.infer<typeof ShoppingListItemSchema>;
export type CreateShoppingListItemBody = z.infer<typeof CreateShoppingListItemBodySchema>;
export type UpdateShoppingListItemBody = z.infer<typeof UpdateShoppingListItemBodySchema>;
