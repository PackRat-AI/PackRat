import { WEIGHT_UNITS } from '@packrat/constants';
import { z } from 'zod';
import { datetimeString } from './utils';

const nullableDateString = z.preprocess(
  (v) => (v instanceof Date ? v.toISOString() : v),
  z.string().datetime().nullable(),
);

export const GearItemStatusSchema = z.enum(['active', 'retired']);

/** A piece of gear the user owns. See docs/features/gear-inventory.md. */
export const GearItemSchema = z.object({
  id: z.string(),
  userId: z.string(),
  name: z.string(),
  category: z.string().nullable(),
  brand: z.string().nullable(),
  weight: z.number(),
  weightUnit: z.enum(WEIGHT_UNITS),
  quantity: z.number().int().min(1),
  image: z.string().nullable(),
  purchasePrice: z.number().nullable(),
  purchaseDate: nullableDateString,
  notes: z.string().nullable(),
  status: GearItemStatusSchema,
  catalogItemId: z.number().int().nullable(),
  deleted: z.boolean(),
  /** Packs (not deleted) that carry this item. */
  packIds: z.array(z.string()),
  createdAt: datetimeString,
  updatedAt: datetimeString,
});

const gearFields = {
  name: z.string().trim().min(1).max(200),
  category: z.string().trim().max(100).nullable().optional(),
  brand: z.string().trim().max(200).nullable().optional(),
  weight: z.number().min(0).max(1_000_000),
  weightUnit: z.enum(WEIGHT_UNITS),
  quantity: z.number().int().min(1).max(999),
  image: z.string().max(2_000).nullable().optional(),
  purchasePrice: z.number().min(0).max(1_000_000).nullable().optional(),
  purchaseDate: z.string().datetime().nullable().optional(),
  notes: z.string().max(5_000).nullable().optional(),
  status: GearItemStatusSchema,
  catalogItemId: z.number().int().nullable().optional(),
};

export const CreateGearItemBodySchema = z.object({
  id: z.string().min(1).max(64),
  ...gearFields,
  quantity: gearFields.quantity.optional(),
  status: gearFields.status.optional(),
});

export const UpdateGearItemBodySchema = z.object({ ...gearFields, deleted: z.boolean() }).partial();

export const GearImportResultSchema = z.object({
  created: z.number().int(),
  linked: z.number().int(),
});

export type GearItem = z.infer<typeof GearItemSchema>;
export type CreateGearItemBody = z.infer<typeof CreateGearItemBodySchema>;
export type UpdateGearItemBody = z.infer<typeof UpdateGearItemBodySchema>;
