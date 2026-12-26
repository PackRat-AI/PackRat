import { PACK_CATEGORIES, WEIGHT_UNITS } from '@packrat/constants';
import { z } from 'zod';
import { datetimeString } from './utils';

export const DEFAULT_PACK_CATEGORY = 'custom' satisfies (typeof PACK_CATEGORIES)[number];

export const PackItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  weight: z.number(),
  weightUnit: z.enum(WEIGHT_UNITS),
  quantity: z.number().int().min(1),
  category: z.string().nullable(),
  consumable: z.boolean(),
  worn: z.boolean(),
  image: z.string().nullable(),
  notes: z.string().nullable(),
  packId: z.string(),
  catalogItemId: z.number().int().nullable(),
  userId: z.string(),
  deleted: z.boolean(),
  isAIGenerated: z.boolean(),
  templateItemId: z.string().nullable(),
  gearItemId: z.string().nullable().optional(),
  createdAt: datetimeString,
  updatedAt: datetimeString,
});

export const PackSchema = z.object({
  id: z.string(),
  userId: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  category: z.enum(PACK_CATEGORIES).nullable().catch(null),
  isPublic: z.boolean(),
  image: z.string().nullable(),
  tags: z.array(z.string()).nullable(),
  templateId: z.string().nullable().optional(),
  deleted: z.boolean(),
  isAIGenerated: z.boolean(),
  localCreatedAt: datetimeString.optional(),
  localUpdatedAt: datetimeString.optional(),
  createdAt: datetimeString,
  updatedAt: datetimeString,
  items: z.array(PackItemSchema).optional(),
});

export const PackWithItemsSchema = PackSchema.extend({
  items: z.array(PackItemSchema),
});

export const PackWithWeightsSchema = PackSchema.extend({
  totalWeight: z.number(),
  baseWeight: z.number(),
});

export type PackItem = z.infer<typeof PackItemSchema>;
export type Pack = z.infer<typeof PackSchema>;
export type PackWithItems = z.infer<typeof PackWithItemsSchema>;
export type PackWithWeights = z.infer<typeof PackWithWeightsSchema>;

export const CreatePackRequestSchema = z.object({
  name: z.string().min(1).max(255),
  description: z.string().nullish(),
  category: z
    .preprocess(
      (value) => (value === null || value === '' ? undefined : value),
      z.enum(PACK_CATEGORIES).optional(),
    )
    .default(DEFAULT_PACK_CATEGORY),
  isPublic: z.boolean().optional().default(false),
  image: z.string().nullish(),
  tags: z.array(z.string()).nullish(),
});

export const UpdatePackRequestSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  description: z.string().optional(),
  category: z.string().optional(),
  isPublic: z.boolean().optional(),
  image: z.string().nullish(),
  tags: z.array(z.string()).optional(),
  deleted: z.boolean().optional(),
});

export const CreatePackItemRequestSchema = z.object({
  name: z.string().min(1).max(255),
  description: z.string().optional(),
  weight: z.number(),
  weightUnit: z.enum(WEIGHT_UNITS).default('g'),
  quantity: z.number().int().min(1).default(1),
  category: z.string().optional(),
  consumable: z.boolean().optional(),
  worn: z.boolean().optional(),
  image: z.string().nullish(),
  notes: z.string().nullish(),
  catalogItemId: z.number().int().nullish(),
  gearItemId: z.string().nullish(),
});

export const UpdatePackItemRequestSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  description: z.string().optional(),
  weight: z.number().optional(),
  weightUnit: z.enum(WEIGHT_UNITS).optional(),
  quantity: z.number().int().min(1).optional(),
  category: z.string().optional(),
  consumable: z.boolean().optional(),
  worn: z.boolean().optional(),
  image: z.string().nullish(),
  notes: z.string().nullish(),
  catalogItemId: z.number().int().nullish(),
  gearItemId: z.string().nullish(),
  deleted: z.boolean().optional(),
});

export const PackListResponseSchema = z.object({
  packs: z.array(PackWithWeightsSchema),
  total: z.number(),
  page: z.number(),
  limit: z.number(),
  totalPages: z.number(),
});

export const ItemSuggestionsResponseSchema = z.object({
  suggestions: z.array(
    z.object({
      name: z.string(),
      category: z.string(),
      weight: z.number().optional(),
      description: z.string().optional(),
      confidence: z.number().min(0).max(1),
    }),
  ),
});

/**
 * One item inside a category breakdown.
 *
 * `label` is the human-readable string this used to be (`<name> (<weight><unit>
 * × <qty>)`). `id` is the pack-item id, carried so a caller that identifies the
 * heaviest item here can pass it straight to the similar-items lookup; `grams`
 * is quantity-adjusted so ranking by it matches the category totals.
 */
export const PackBreakdownItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  label: z.string(),
  grams: z.number(),
  quantity: z.number(),
});

export const PackCategoryBreakdownSchema = z.object({
  category: z.string(),
  totalGrams: z.number(),
  totalLbs: z.number(),
  itemCount: z.number(),
  items: z.array(PackBreakdownItemSchema),
});

export const PackWeightBreakdownSchema = z.object({
  packId: z.string(),
  totalGrams: z.number(),
  baseGrams: z.number(),
  wornGrams: z.number(),
  consumableGrams: z.number(),
  itemCount: z.number(),
  byCategory: z.array(PackCategoryBreakdownSchema),
});

export const GapAnalysisRequestSchema = z.object({
  destination: z.string().optional(),
  tripType: z.string().optional(),
  // Duration is days. Coerce so JSON numbers and string form-data both work.
  duration: z.coerce.number().int().positive().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
});

export const GapAnalysisItemSchema = z.object({
  suggestion: z.string(),
  reason: z.string(),
  consumable: z.boolean(),
  worn: z.boolean(),
  category: z.string().optional(),
  priority: z.enum(['must-have', 'nice-to-have', 'optional']).optional(),
});

export const GapAnalysisResponseSchema = z.object({
  gaps: z.array(GapAnalysisItemSchema),
  summary: z.string().optional(),
});

// Body schemas mirroring the inline route schemas (exported so stores/clients
// can use ApiBody<> or direct z.infer<> without importing from route files).
export const CreatePackBodySchema = CreatePackRequestSchema.extend({
  id: z.string(),
  localCreatedAt: z.string().datetime(),
  localUpdatedAt: z.string().datetime(),
});

export const AddPackItemBodySchema = CreatePackItemRequestSchema.extend({
  id: z.string(),
});

export const UpdatePackBodySchema = UpdatePackRequestSchema.extend({
  localUpdatedAt: z.string().datetime().optional(),
});

export const PackWeightHistoryResponseSchema = z.object({
  id: z.string(),
  packId: z.string(),
  userId: z.string(),
  weight: z.number(),
  localCreatedAt: datetimeString.optional(),
  createdAt: datetimeString,
  updatedAt: datetimeString,
});

export const CreatePackWeightHistoryBodySchema = z.object({
  id: z.string(),
  weight: z.number(),
  localCreatedAt: z.string().datetime(),
});

// Shared pack links (`packratai.com/packs/{id}`): what anyone may see of a
// public pack without signing in. No owner, no item ids, no images or notes.
export const PublicPackItemSchema = z.object({
  name: z.string(),
  weight: z.number(),
  weightUnit: z.enum(WEIGHT_UNITS),
  quantity: z.number().int(),
  worn: z.boolean(),
  consumable: z.boolean(),
});

export const PublicPackCategorySchema = z.object({
  /** `null` for items with no category. */
  name: z.string().nullable(),
  totalGrams: z.number(),
  items: z.array(PublicPackItemSchema),
});

export const PublicPackSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  category: z.string(),
  itemCount: z.number().int(),
  totalGrams: z.number(),
  baseGrams: z.number(),
  wornGrams: z.number(),
  consumableGrams: z.number(),
  categories: z.array(PublicPackCategorySchema),
});

export type PublicPackItem = z.infer<typeof PublicPackItemSchema>;
export type PublicPackCategory = z.infer<typeof PublicPackCategorySchema>;
export type PublicPack = z.infer<typeof PublicPackSchema>;

/** A copied item photo: where it came from and the file name the copy uses. */
export const CopiedPackItemPhotoRowSchema = z.object({
  source_owner: z.string(),
  source_image: z.string(),
  new_image: z.string(),
});
