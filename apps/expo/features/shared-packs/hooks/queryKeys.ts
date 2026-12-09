import type { SharedPacksScope } from '../types';

export const sharedPacksKeys = Object.freeze({
  all: ['shared-packs'] as const,
  list: (scope: SharedPacksScope) => ['shared-packs', 'list', scope] as const,
  invites: ['shared-packs', 'invites'] as const,
  members: (packId: string) => ['shared-packs', 'members', packId] as const,
});
