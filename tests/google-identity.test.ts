import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import {
  authenticate,
  consumeGoogleFlow,
  currentUser,
  issueRecoveryCode,
  rememberGoogleFlow,
  signInGoogle,
} from "../src/lib/server/auth";
import { database, StoreError } from "../src/lib/server/db";
import { billing } from "../src/lib/server/billing";
import { handleWorkspace } from "../src/lib/store";
import { newTrip } from "../src/lib/trip";
import type { Reply } from "../src/lib/types";
const directory = mkdtempSync(join(tmpdir(), "gateleaf-identity-"));
process.env.GATELEAF_DATA_DIR = directory;
delete process.env.GATELEAF_ENCRYPTION_KEY;
delete process.env.GATELEAF_ORIGIN;
after(() => {
  database().close();
  rmSync(directory, { recursive: true, force: true });
});
const issuer = "https://project.example";
const origin = "https://gateleaf.example";
const password = randomUUID();
const erase = { action: "erase", confirmation: "DELETE" };
function request(cookie = "", username?: string, body?: unknown) {
  return new Request(origin + "/api/workspace", {
    method: body ? "POST" : "GET",
    headers: {
      origin,
      "content-type": "application/json",
      cookie: cookie.split(";")[0],
      ...(username ? { "X-Gateleaf-User": encodeURIComponent(username) } : {}),
    },
    body: JSON.stringify(body),
  });
}
async function send(
  session: {
    cookie: string;
    user?: {
      username: string;
    };
  },
  body?: unknown,
  expected = 200,
): Promise<Reply> {
  const reply = await handleWorkspace(
    request(session.cookie, session.user?.username, body),
  );
  assert.equal(reply.status, expected);
  assert.match(reply.headers.get("cache-control") ?? "", /no-store/);
  return reply.json();
}
test("only the verified issuer and subject select a Google workspace, with a private Gateleaf alias", async () => {
  const subject = randomUUID();
  const credentials = { username: subject, password };
  const local = await authenticate(request(), {
    action: "register",
    ...credentials,
  });
  const original = await send(local, {
    action: "save",
    trip: newTrip("Local trip"),
  });
  await send(local, erase, 400);
  const first = await signInGoogle(request(local.cookie), issuer, subject);
  const { username } = first.user;
  assert.notEqual(first.user.id, local.user.id);
  assert.equal(await currentUser(request(local.cookie)), null);
  assert.match(
    first.cookie,
    /^__Host-gateleaf=[\w-]{43}; HttpOnly; Path=\/; SameSite=Strict; Max-Age=604800; Secure$/,
  );
  assert.match(username, /^Traveler\+[\w-]+$/);
  assert.deepEqual((await send(first)).trips, []);
  const saved = await send(first, {
    action: "save",
    trip: newTrip("Google trip"),
  });
  assert.deepEqual(saved.user, { username, provider: "google" });
  assert.deepEqual(saved, await send(first));
  for (const value of [issuer, subject, first.user.id]) {
    assert.ok(!JSON.stringify(saved).includes(value));
  }
  const disk = readFileSync(join(directory, "gateleaf.sqlite"));
  for (const value of [
    issuer,
    subject,
    username,
    first.cookie.split(";")[0].split("=")[1],
  ]) {
    assert.ok(!disk.includes(value));
  }
  const other = await signInGoogle(request(), "https://other.example", subject);
  assert.notEqual(other.user.username, username);
  assert.deepEqual((await send(other)).trips, []);
  await send({ ...other, user: first.user }, { action: "logout" }, 409);
  const again = await signInGoogle(request(), issuer, subject.toUpperCase());
  assert.notEqual(again.cookie, first.cookie);
  assert.deepEqual(await send(again), saved);
  await send(first, { action: "logout" });
  assert.equal((await send(first)).user, null);
  assert.deepEqual(await send(again), saved);
  const restored = await authenticate(request(), {
    action: "login",
    ...credentials,
  });
  assert.deepEqual(await send(restored), original);
});
test("a Google account cannot gain local password or recovery credentials", async () => {
  const google = await signInGoogle(request(), issuer, randomUUID());
  const { id, username } = google.user;
  const guest = { cookie: "" };
  await send(google, { action: "recoveryCode", password }, 403);
  await assert.rejects(async () => await issueRecoveryCode(id), StoreError);
  for (const action of ["login", "register", "reset"]) {
    await send(guest, { action, username, password, code: "invalid" }, 400);
  }
  assert.equal(
    database().prepare("SELECT code FROM recovery WHERE account=?").get(id),
    undefined,
  );
  assert.equal(
    database().prepare("SELECT verifier FROM users WHERE id=?").get(id)
      ?.verifier,
    "",
  );
  assert.deepEqual(await currentUser(request(google.cookie)), google.user);
});
test("Google erasure requires explicit confirmation and a fresh sign-in in this session", async () => {
  const subject = randomUUID();
  const stale = await signInGoogle(request(), issuer, subject);
  const trip = newTrip();
  await send(stale, { action: "save", trip });
  const { token } = await send(stale, { action: "invite", tripId: trip.id });
  const companion = await signInGoogle(request(), issuer, randomUUID());
  const joined = await send(companion, { action: "accept", token });
  assert.deepEqual(joined.members[trip.id][0], {
    username: stale.user.username,
    owner: true,
    done: false,
  });
  await send(stale, { action: "erase", password }, 400);
  await send(stale, { action: "erase", confirmation: "no" }, 400);
  await send({ cookie: stale.cookie }, erase, 400);
  await send({ ...stale, user: companion.user }, erase, 409);
  database()
    .prepare("UPDATE sessions SET expires=expires-? WHERE account=?")
    .run(11 * 60000, stale.user.id);
  const recent = await signInGoogle(request(), issuer, subject);
  await send(stale, erase, 403);
  assert.equal((await send(stale)).trips.length, 1);
  const {store} = await billing();
  const renewal = {
    gateway: "dodo" as const, live: false, planId: "starter", customerId: "fixture",
    subscriptionId: randomUUID(), userId: recent.user.id, status: "pending" as const,
    cancelAtPeriodEnd: false, currentPeriodEnd: null, syncedAt: new Date().toISOString(),
  };
  await store.saveSubscription(renewal);
  await send(recent, erase, 409);
  assert.equal((await send(recent)).trips.length, 1);
  await store.saveSubscription({...renewal, status: "cancelled", syncedAt: new Date(Date.now()+1).toISOString()});
  assert.equal((await send(recent, erase)).user, null);
  assert.equal((await send(stale)).user, null);
  assert.equal((await send(recent)).user, null);
  assert.equal(
    database()
      .prepare("SELECT 1 FROM google_identities WHERE account=?")
      .get(stale.user.id),
    undefined,
  );
  const retained = await send(companion);
  assert.deepEqual(retained.trips, joined.trips);
  assert.deepEqual(retained.members[trip.id], [
    { username: companion.user.username, owner: true, done: false },
  ]);
  const recreated = await signInGoogle(request(), issuer, subject);
  assert.notEqual(recreated.user.id, stale.user.id);
  assert.deepEqual((await send(recreated)).trips, []);
});
test("callback markers are opaque, one use only, and expire within ten minutes", async () => {
  const state = randomBytes(32).toString("base64url");
  await assert.rejects(
    async () => await rememberGoogleFlow("short", Date.now() + 60000),
    StoreError,
  );
  await assert.rejects(
    async () => await rememberGoogleFlow(state, Date.now() + 11 * 60000),
    StoreError,
  );
  await assert.rejects(
    async () => await rememberGoogleFlow(state, Date.now()),
    StoreError,
  );
  assert.equal(await consumeGoogleFlow(state), false);
  await rememberGoogleFlow(state, Date.now() + 60000);
  assert.ok(!readFileSync(join(directory, "gateleaf.sqlite")).includes(state));
  assert.equal(
    await consumeGoogleFlow(randomBytes(32).toString("base64url")),
    false,
  );
  assert.equal(await consumeGoogleFlow(state), true);
  assert.equal(await consumeGoogleFlow(state), false);
  await rememberGoogleFlow(state, Date.now() + 60000);
  database().prepare("UPDATE limits SET expires=0 WHERE attempts=0").run();
  assert.equal(await consumeGoogleFlow(state), false);
});
