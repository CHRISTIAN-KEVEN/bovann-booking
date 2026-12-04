import { Migrator, type Kysely, type Migration, type MigrationResultSet } from 'kysely';
import * as initialSchema from './migrations/2026_11_08_001_initial_schema';
import * as fewSlotsThreshold from './migrations/2026_11_08_002_space_few_slots_threshold';
import * as bookingHolds from './migrations/2026_11_09_003_booking_holds_and_abuse_policy';
import * as removeAbuseRules from './migrations/2026_11_09_004_remove_abuse_rules';
import * as admin from './migrations/2026_11_09_005_admin';
import * as bookingAccessTokens from './migrations/2026_11_09_006_booking_access_tokens';
import * as english from './migrations/2026_11_10_007_english';
import * as lives from './migrations/2026_11_10_008_lives';
import * as sellers from './migrations/2026_11_11_009_sellers';
import * as livePosting from './migrations/2026_11_11_010_live_posting';
import * as livePasses from './migrations/2026_11_11_011_live_passes';

/**
 * Migrations are registered explicitly (not discovered from the file system),
 * so the same list works from TypeScript sources and from the compiled build.
 * Names sort chronologically; never rename or edit a migration once it has run
 * in staging or production: add a new one instead.
 */
const migrations: Record<string, Migration> = {
  '2026_11_08_001_initial_schema': initialSchema,
  '2026_11_08_002_space_few_slots_threshold': fewSlotsThreshold,
  '2026_11_09_003_booking_holds_and_abuse_policy': bookingHolds,
  '2026_11_09_004_remove_abuse_rules': removeAbuseRules,
  '2026_11_09_005_admin': admin,
  '2026_11_09_006_booking_access_tokens': bookingAccessTokens,
  '2026_11_10_007_english': english,
  '2026_11_10_008_lives': lives,
  '2026_11_11_009_sellers': sellers,
  '2026_11_11_010_live_posting': livePosting,
  '2026_11_11_011_live_passes': livePasses,
};

/** Names of the migrations this version of the code knows, in order. */
export function knownMigrationNames(): string[] {
  return Object.keys(migrations).sort();
}

export type DeployMigrationPlan =
  | { action: 'migrate'; pending: string[] }
  | { action: 'skip-database-ahead'; unknown: string[] }
  | { action: 'refuse'; reason: string };

/**
 * What a deploy should do with migrations, given those already applied to the database.
 * - Database behind or level with the code: apply what's pending (possibly nothing).
 * - Database ahead (a rollback to an older version): skip. The older code can't undo newer
 *   migrations, and Kysely would refuse to run ("previously executed migration … is missing");
 *   migrations are written to keep working with the previous code (CLAUDE.md), so it can run.
 * - Both (the database has migrations this code doesn't know, and this code has migrations the
 *   database lacks): history diverged, refuse rather than guess.
 */
export function planDeployMigrations(applied: string[], known: string[]): DeployMigrationPlan {
  const knownSet = new Set(known);
  const appliedSet = new Set(applied);
  const unknown = applied.filter((n) => !knownSet.has(n));
  const pending = known.filter((n) => !appliedSet.has(n));
  if (unknown.length && pending.length) {
    return {
      action: 'refuse',
      reason: `the database has migrations this version doesn't know (${unknown.join(', ')}) and lacks some it has (${pending.join(', ')})`,
    };
  }
  if (unknown.length) return { action: 'skip-database-ahead', unknown };
  return { action: 'migrate', pending };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the migrator works on any schema
export function createMigrator(db: Kysely<any>): Migrator {
  return new Migrator({
    db,
    provider: { getMigrations: async () => migrations },
    migrationTableName: 't_schema_migrations',
    migrationLockTableName: 't_schema_migrations_lock',
  });
}

/** Throws with a readable message if any migration failed. */
export function assertMigrationSuccess({ error, results }: MigrationResultSet): void {
  const failed = results?.find((result) => result.status === 'Error');
  if (error || failed) {
    const name = failed ? ` (${failed.migrationName})` : '';
    const cause = error instanceof Error ? error.message : String(error ?? 'unknown error');
    throw new Error(`Migration failed${name}: ${cause}`);
  }
}
