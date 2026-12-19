import { randomBytes } from "node:crypto";
import { isIP } from "node:net";
import { digest, store, StoreError, transaction } from "./db";

const windowMs = 60 * 60_000;
const leaseMs = 2 * 60_000;
export const planningLimits = { perNetwork: 20, global: 120, concurrent: 3 };

export class PlanningAdmissionError extends StoreError {
  constructor(
    message: string,
    public retryAfter: number,
  ) {
    super(429, message);
  }
}

export function planningNetwork(req: Request): string {
  // Vercel supplies this platform header. Arbitrary forwarded headers are not
  // trusted on local/self-hosted servers: those share a conservative bucket.
  const address =
    process.env.VERCEL === "1"
      ? req.headers.get("x-vercel-forwarded-for")?.trim()
      : undefined;
  return address && isIP(address) ? address : "shared-unverified-network";
}

// Existing SQLite BEGIN IMMEDIATE / Postgres advisory transactions make both
// quotas and expiring concurrency leases durable across workers and restarts.
export async function acquirePlanning(network: string) {
  return transaction(async (db) => {
    const now = Date.now();
    await db.prepare("DELETE FROM limits WHERE expires<=?").run(now);
    const identity = digest("planning-network", network);
    const prefix = "planning-active/" + identity + "/";
    const ownCounter = "planning-hour/" + identity;
    const globalCounter = "planning-global/hour";
    const own = await db
      .prepare("SELECT attempts,expires FROM limits WHERE bucket=?")
      .get(ownCounter);
    const global = await db
      .prepare("SELECT attempts,expires FROM limits WHERE bucket=?")
      .get(globalCounter);
    const active = await db
      .prepare("SELECT expires FROM limits WHERE bucket LIKE ?")
      .get(prefix + "%");
    const total = await db
      .prepare(
        "SELECT COUNT(*) AS n FROM limits WHERE bucket LIKE 'planning-active/%'",
      )
      .get();
    const limited =
      Number(own?.attempts ?? 0) >= planningLimits.perNetwork
        ? own
        : Number(global?.attempts ?? 0) >= planningLimits.global
          ? global
          : null;
    if (limited)
      throw new PlanningAdmissionError(
        "The planner has reached its hourly limit. Your draft is still here; you can edit it or try again later.",
        Math.max(1, Math.ceil((Number(limited.expires) - now) / 1000)),
      );
    if (active || Number(total?.n ?? 0) >= planningLimits.concurrent)
      throw new PlanningAdmissionError(
        "A plan is already being prepared, or the planner is busy. Wait a moment and try again; your request is still here.",
        active
          ? Math.max(1, Math.ceil((Number(active.expires) - now) / 1000))
          : 15,
      );
    for (const counter of [ownCounter, globalCounter])
      await db
        .prepare(
          `INSERT INTO limits (bucket,attempts,expires) VALUES (?,1,?)
        ON CONFLICT(bucket) DO UPDATE SET attempts=limits.attempts+1`,
        )
        .run(counter, now + windowMs);
    const lease = prefix + randomBytes(24).toString("hex");
    await db
      .prepare("INSERT INTO limits (bucket,attempts,expires) VALUES (?,0,?)")
      .run(lease, now + leaseMs);
    return lease;
  });
}

export async function releasePlanning(lease: string) {
  if (!/^planning-active\/[a-f0-9]{64}\/[a-f0-9]{48}$/.test(lease)) return;
  await store().prepare("DELETE FROM limits WHERE bucket=?").run(lease);
}
