import type { GapActivity } from '../../utils/gapAnalysis';

/** i18n key of each activity's label, shared with the pack form's categories. */
export const ACTIVITY_LABEL_KEYS = Object.freeze({
  hiking: 'packs.categories.hiking',
  backpacking: 'packs.categories.backpacking',
  camping: 'packs.categories.camping',
  climbing: 'packs.categories.climbing',
  winter: 'packs.categories.winter',
  skiing: 'packs.categories.skiing',
  'water sports': 'packs.categories.waterSports',
  desert: 'packs.categories.desert',
} as const satisfies Record<GapActivity, string>);
