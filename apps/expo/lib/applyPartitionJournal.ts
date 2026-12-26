/**
 * Applies a recorded account switch or sign-out to local data. Imported first from `index.ts` so it
 * runs before any Legend State store reads its table — see `PARTITION_JOURNAL_KEY`.
 */
import { runPendingPartitionOperation } from 'expo-app/features/auth/utils/accountPartitions';
import Storage from 'expo-app/lib/expoSqliteKvStore';

try {
  runPendingPartitionOperation(Storage);
} catch (error) {
  // Sentry is not initialised this early. The journal stays in place, so the next launch retries.
  console.error('[partitions] Failed to apply the pending partition change', error);
}
