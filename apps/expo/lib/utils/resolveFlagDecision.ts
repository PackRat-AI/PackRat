/**
 * Whether a flag is on, and whether that answer is final. `fresh` is the server's value when it
 * has answered; `cached` is what the device held before. On is final at once; off is final only
 * once the server has answered or failed, since a fresh install caches just the coded defaults.
 */
export function resolveFlagDecision({
  cached,
  fresh,
  failed,
}: {
  cached: boolean;
  fresh: boolean | undefined;
  failed: boolean;
}): { enabled: boolean; resolved: boolean } {
  const enabled = fresh ?? cached;
  return { enabled, resolved: enabled || fresh !== undefined || failed };
}
