import { randomBytes } from "node:crypto";
import {
  normalizeSharedPlan,
  shareLifetimeDays,
  sharedPlanIsPrivate,
  sharedPlanSchema,
  shareTokenPattern,
  privateShareMessage,
  type SharedPlan,
} from "../plan-share";
import type { User } from "./auth";
import { decrypt, digest, encrypt, store, StoreError, transaction } from "./db";

// Read-only plan links (GL-052). Each row is a snapshot of one saved trip's
// provisional outline, owned by a signed-in account. The public token is only
// stored as an HMAC digest; the snapshot and the owner's copy of the token are
// encrypted with the app key. The foreign key to the trip row removes a link
// when its trip is deleted or expires, or its account is deleted.
const day = 86_400_000;
export const shareLifetime = shareLifetimeDays * day;
const purgeEvery = 5 * 60_000;
let nextPurge = 0;

type ShareRow = {
  digest: string;
  account: string;
  trip: string;
  token: string;
  data: string;
  updated: number | string;
  expires: number;
};
export type OwnedShare = {
  token: string;
  plan: SharedPlan;
  updated: number;
  expires: number;
};
export type PublicShare = { plan: SharedPlan; updated: number; expires: number };

const tokenDigest = (token: string) => digest("plan-share", token);
const planContext = (row: Pick<ShareRow, "digest">) => "plan-share/" + row.digest;
const tokenContext = (row: Pick<ShareRow, "digest">) =>
  "plan-share-token/" + row.digest;

function readPlan(row: ShareRow) {
  return sharedPlanSchema.parse(JSON.parse(decrypt(planContext(row), row.data)));
}
function owned(row: ShareRow): OwnedShare {
  return {
    token: decrypt(tokenContext(row), row.token),
    plan: readPlan(row),
    updated: Number(row.updated),
    expires: Number(row.expires),
  };
}

// Expired links are removed on reads (at most every five minutes per
// instance) and on every create, beside the existing trip purge cascade.
export async function purgeExpiredShares(now = Date.now()) {
  await store().prepare("DELETE FROM plan_shares WHERE expires<=?").run(now);
  nextPurge = now + purgeEvery;
}

// Validation happens again here: the API is not the only possible caller.
export function shareablePlan(input: unknown): SharedPlan {
  const parsed = sharedPlanSchema.safeParse(input);
  if (!parsed.success)
    throw new StoreError(
      400,
      "This plan can’t be shared. Keep the title, days and ideas as plain text without links, then try again.",
    );
  const plan = sharedPlanSchema.safeParse(normalizeSharedPlan(parsed.data));
  if (!plan.success)
    throw new StoreError(
      400,
      "This plan can’t be shared. Keep the title, days and ideas as plain text without links, then try again.",
    );
  if (sharedPlanIsPrivate(plan.data))
    throw new StoreError(422, privateShareMessage);
  return plan.data;
}

// Creates the trip's link, or replaces its snapshot and renews its expiry.
// The URL stays the same so people who already have it see the new version.
export async function shareTrip(
  user: User,
  trip: string,
  input: unknown,
  now = Date.now(),
): Promise<OwnedShare & { created: boolean }> {
  const plan = shareablePlan(input);
  return transaction(async (db) => {
    await purgeExpiredShares(now);
    const saved = await db
      .prepare("SELECT expires FROM trips WHERE account=? AND id=? AND expires>?")
      .get(user.id, trip, now);
    if (!saved)
      throw new StoreError(
        409,
        "Save this trip first: wait for “Draft saved”, then create the link.",
      );
    // A link never outlives its trip, so the date shown is the real end.
    const expires = Math.min(now + shareLifetime, Number(saved.expires));
    const existing = (await db
      .prepare("SELECT * FROM plan_shares WHERE account=? AND trip=?")
      .get(user.id, trip)) as ShareRow | undefined;
    const json = JSON.stringify(plan);
    if (existing) {
      await db
        .prepare(
          "UPDATE plan_shares SET data=?, updated=?, expires=? WHERE digest=?",
        )
        .run(encrypt(planContext(existing), json), now, expires, existing.digest);
      return {
        token: decrypt(tokenContext(existing), existing.token),
        plan,
        updated: now,
        expires,
        created: false,
      };
    }
    const token = randomBytes(16).toString("base64url");
    const row = { digest: tokenDigest(token) };
    await db
      .prepare(
        "INSERT INTO plan_shares (digest,account,trip,token,data,updated,expires) VALUES (?,?,?,?,?,?,?)",
      )
      .run(
        row.digest,
        user.id,
        trip,
        encrypt(tokenContext(row), token),
        encrypt(planContext(row), json),
        now,
        expires,
      );
    return { token, plan, updated: now, expires, created: true };
  });
}

export async function tripShare(
  user: User,
  trip: string,
  now = Date.now(),
): Promise<OwnedShare | null> {
  const row = (await store()
    .prepare(
      "SELECT * FROM plan_shares WHERE account=? AND trip=? AND expires>?",
    )
    .get(user.id, trip, now)) as ShareRow | undefined;
  return row ? owned(row) : null;
}

export async function ownsShare(user: User, token: string, now = Date.now()) {
  if (!shareTokenPattern.test(token)) return null;
  const row = (await store()
    .prepare(
      "SELECT expires FROM plan_shares WHERE digest=? AND account=? AND expires>?",
    )
    .get(tokenDigest(token), user.id, now)) as { expires: number } | undefined;
  return row ? Number(row.expires) : null;
}

// Stopping a link deletes its snapshot. Returns whether a link was removed.
export async function stopSharing(
  user: User,
  target: { trip: string } | { token: string },
) {
  if ("token" in target) {
    if (!shareTokenPattern.test(target.token)) return false;
    const result = await store()
      .prepare("DELETE FROM plan_shares WHERE digest=? AND account=?")
      .run(tokenDigest(target.token), user.id);
    return result.changes > 0;
  }
  const result = await store()
    .prepare("DELETE FROM plan_shares WHERE account=? AND trip=?")
    .run(user.id, target.trip);
  return result.changes > 0;
}

// The public read: an unknown, malformed, stopped or expired token, or a link
// whose trip has expired but is not purged yet, is simply unavailable.
export async function readShare(
  token: string,
  now = Date.now(),
): Promise<PublicShare | null> {
  if (!shareTokenPattern.test(token)) return null;
  if (now >= nextPurge) await purgeExpiredShares(now);
  const row = (await store()
    .prepare(
      `SELECT plan_shares.digest, plan_shares.data, plan_shares.updated, plan_shares.expires
      FROM plan_shares JOIN trips ON trips.account=plan_shares.account AND trips.id=plan_shares.trip
      WHERE plan_shares.digest=? AND plan_shares.expires>? AND trips.expires>?`,
    )
    .get(tokenDigest(token), now, now)) as ShareRow | undefined;
  if (!row) return null;
  return {
    plan: readPlan(row),
    updated: Number(row.updated),
    expires: Number(row.expires),
  };
}

// The configured public origin, or the local address used by the browser.
// Forwarded headers are not trusted, as for the session cookie origin.
export function shareOrigin(host: string | null) {
  const configured = process.env.GATELEAF_ORIGIN;
  if (configured) {
    try {
      const url = new URL(configured);
      if (url.protocol === "https:" || ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
        return url.origin;
    } catch {
      return null;
    }
    return null;
  }
  if (!host) return null;
  try {
    const url = new URL("http://" + host);
    return ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
      ? url.origin
      : null;
  } catch {
    return null;
  }
}
export const shareUrl = (origin: string, token: string) =>
  `${origin}/p/${token}`;
