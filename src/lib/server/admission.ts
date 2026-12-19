import { randomBytes } from "node:crypto";
import { digest, StoreError, store, transaction } from "./db";

const windowMs = 60 * 60_000;
const leaseMs = 3 * 60_000;
const busy =
  "Analysis is busy or you reached the hourly limit. Try later or enter the details manually.";

// Leases outlive the function's 120-second execution limit and expire after a
// crashed invocation. Opaque user keys and random lease suffixes avoid storing
// account IDs or document content in admission records.
export async function acquireAnalysis(account: string) {
  return transaction(async (db) => {
    const now = Date.now();
    await db.prepare("DELETE FROM limits WHERE expires<=?").run(now);
    const identity = digest("analysis-user", account);
    const prefix = "analysis-active/" + identity + "/";
    const counter = "analysis-hour/" + identity;
    const usage = await db
      .prepare("SELECT attempts FROM limits WHERE bucket=?")
      .get(counter);
    const own = await db
      .prepare("SELECT 1 FROM limits WHERE bucket LIKE ?")
      .get(prefix + "%");
    const total = await db
      .prepare(
        "SELECT COUNT(*) AS n FROM limits WHERE bucket LIKE 'analysis-active/%'",
      )
      .get();
    if (Number(usage?.attempts ?? 0) >= 40 || own || Number(total?.n) >= 5)
      throw new StoreError(429, busy);
    const lease = prefix + randomBytes(24).toString("hex");
    await db
      .prepare(
        `INSERT INTO limits (bucket,attempts,expires) VALUES (?,1,?)
      ON CONFLICT(bucket) DO UPDATE SET attempts=limits.attempts+1`,
      )
      .run(counter, now + windowMs);
    await db
      .prepare("INSERT INTO limits (bucket,attempts,expires) VALUES (?,0,?)")
      .run(lease, now + leaseMs);
    return lease;
  });
}

export async function releaseAnalysis(lease: string) {
  if (!/^analysis-active\/[a-f0-9]{64}\/[a-f0-9]{48}$/.test(lease)) return;
  await store().prepare("DELETE FROM limits WHERE bucket=?").run(lease);
}
