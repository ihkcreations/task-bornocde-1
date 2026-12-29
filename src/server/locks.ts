import type { Tx } from "./db";

/**
 * Acquires a transaction-scoped PostgreSQL advisory lock. The lock is released
 * automatically when the surrounding transaction commits or rolls back.
 *
 * Advisory locks serialise "read-then-write" sequences that need a consistent
 * view across rows: slot booking, token numbering, queue hand-off, payments on
 * an invoice, lab order transitions and document numbering. This keeps the
 * operations safe when several staff members act at the same instant.
 */
export async function acquireLock(tx: Tx, key: string): Promise<void> {
  // pg_advisory_xact_lock returns `void`, which Prisma cannot deserialize from
  // a raw SELECT — cast it to text so the round trip succeeds.
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))::text AS locked`;
}

/** Acquires multiple locks in a stable (sorted) order to avoid deadlocks. */
export async function acquireLocks(tx: Tx, keys: string[]): Promise<void> {
  const uniqueSorted = [...new Set(keys)].sort();
  for (const key of uniqueSorted) {
    await acquireLock(tx, key);
  }
}
