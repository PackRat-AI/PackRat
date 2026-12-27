/**
 * One-off backfill: mark every existing account as email-verified.
 *
 * Sign-in now refuses an email/password account whose address is unverified
 * (src/auth/emailVerification.ts). Accounts made before that was enforced
 * never had the chance to verify, so they are grandfathered rather than asked
 * for a code on their next sign-in.
 *
 * Run it against each database right BEFORE the API that enforces
 * verification is deployed there:
 *
 *   cd packages/api && bun run db:grandfather-email-verification
 *
 * Only accounts created before the run are touched, so re-running later never
 * verifies an account that signed up under the new rules.
 *
 * Data, not schema — deliberately not a Drizzle migration.
 */

import { neon } from '@neondatabase/serverless';
import { users } from '@packrat/db/schema';
import { nodeEnv } from '@packrat/env/node';
import { and, eq, lt } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/neon-http';

export async function grandfatherEmailVerification(cutoff: Date = new Date()): Promise<number> {
  const url = nodeEnv.NEON_DATABASE_URL;
  if (!url) throw new Error('NEON_DATABASE_URL is not set');

  const db = drizzle(neon(url));
  const updated = await db
    .update(users)
    .set({ emailVerified: true })
    .where(and(eq(users.emailVerified, false), lt(users.createdAt, cutoff)))
    .returning({ id: users.id });
  return updated.length;
}

if (import.meta.main) {
  grandfatherEmailVerification()
    .then((count) => console.log(`[grandfather] ${count} account(s) marked verified`))
    .catch((err) => {
      console.error('[grandfather] Failed:', err);
      process.exit(1);
    });
}
