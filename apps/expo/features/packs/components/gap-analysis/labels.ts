import type { GapActivity } from '../../utils/gapAnalysis';

/** i18n key of each activity's label, the same names trips and Trip Stats use. */
export const ACTIVITY_LABEL_KEYS = Object.freeze({
  hiking: 'tripStats.activities.names.hiking',
  backpacking: 'tripStats.activities.names.backpacking',
  camping: 'tripStats.activities.names.camping',
  climbing: 'tripStats.activities.names.climbing',
  mountaineering: 'tripStats.activities.names.mountaineering',
  paddling: 'tripStats.activities.names.paddling',
  skiing: 'tripStats.activities.names.skiing',
  biking: 'tripStats.activities.names.biking',
} as const satisfies Record<GapActivity, string>);
