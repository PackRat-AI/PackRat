/**
 * Remembers the id chosen for a pack copy until the server's answer is known.
 *
 * The duplicate endpoint is idempotent on the copy id: replaying the same id returns the same copy.
 * Reusing the id after an uncertain failure (a lost response, a 5xx) means a retry cannot create a
 * second copy. Once the outcome is definite (success, or a failure a retry cannot change) the id is
 * released so a later, intentional duplicate gets a fresh one.
 */
export function createPendingCopyIds(generateId: () => string) {
  const pending = new Map<string, string>();

  return {
    /** The copy id to send for this source pack: the pending one if any, otherwise a new one. */
    idFor(sourcePackId: string): string {
      const existing = pending.get(sourcePackId);
      if (existing) return existing;
      const id = generateId();
      pending.set(sourcePackId, id);
      return id;
    },
    /** Forget the pending id once the outcome is definite. */
    release(sourcePackId: string): void {
      pending.delete(sourcePackId);
    },
  };
}

/** HTTP statuses after which retrying with the same copy id cannot help: gone (404) or id clash (409). */
export function isDefinitiveDuplicateFailure(status: number | undefined): boolean {
  return status === 404 || status === 409;
}
