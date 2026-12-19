import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { GET, POST } from "../src/app/api/workspace/route";
import { database } from "../src/lib/server/db";
import { requireUser, sameOrigin } from "../src/lib/store";
import type { Reply, Trip } from "../src/lib/types";
const directory = mkdtempSync(join(tmpdir(), "gateleaf-workspace-"));
process.env.GATELEAF_DATA_DIR = directory;
delete process.env.GATELEAF_ENCRYPTION_KEY;
delete process.env.GATELEAF_ORIGIN;
after(() => {
  database().close();
  rmSync(directory, { recursive: true, force: true });
});
const origin = "http://127.0.0.1:3026";
const url = origin + "/api/workspace";
const password = randomBytes(20).toString("hex");
type Session = {
  cookie: string;
};
function fixture(): Trip {
  const person = {
    id: randomUUID(),
    name: "Private applicant",
    previousPassport: "no" as const,
    checked: [],
  };
  const days = [
    {
      date: "2027-04-12",
      activity: "Private activity",
      accommodation: "Private Inn",
      contact: "Private contact",
    },
  ];
  return {
    id: randomUUID(),
    title: "Synthetic trip label",
    version: 0,
    sources: [],
    facts: { hotel: "Private Inn" },
    days,
    origins: {},
    people: [person],
    filings: [
      {
        id: randomUUID(),
        personId: person.id,
        name: person.name,
        submittedAt: "2026-12-15",
        days,
        note: "Filed document",
      },
    ],
    lastPrint: [],
    reviewed: false,
    response: "",
    requestDone: false,
    scopeConfirmed: true,
  };
}
async function request(
  session: Session,
  action?: unknown,
  status = 200,
): Promise<Reply> {
  const headers = {
    "content-type": "application/json",
    origin,
    cookie: session.cookie,
  };
  const result = await (action
    ? POST(
        new Request(url, {
          method: "POST",
          headers,
          body: JSON.stringify(action),
        }),
      )
    : GET(new Request(url, { headers })));
  const data = await result.json();
  assert.equal(result.status, status, data.error);
  assert.match(result.headers.get("cache-control") ?? "", /no-store/);
  if (status !== 200) assert.deepEqual(Object.keys(data), ["error"]);
  const cookie = result.headers.get("set-cookie");
  if (cookie) {
    assert.match(cookie, /HttpOnly; Path=\/; SameSite=Strict/);
    session.cookie = cookie.split(";")[0];
  }
  return data;
}
async function register(username: string) {
  const session = { cookie: "" };
  const data = await request(session, {
    action: "register",
    username,
    password,
  });
  assert.deepEqual(data, { user: { username }, trips: [], members: {} });
  assert.match(session.cookie, /^gateleaf=[a-zA-Z0-9_-]{43}$/);
  return session;
}
test("empty guest state, same-origin enforcement, invalid input, auth and logout", async () => {
  const guest = { cookie: "" };
  assert.deepEqual(await request(guest), {
    user: null,
    trips: [],
    members: {},
  });
  await request(guest, { action: "save", trip: fixture() }, 401);
  await request(
    guest,
    { action: "register", username: "bad name", password },
    400,
  );
  await request(
    guest,
    { action: "register", username: "invalid", password: "bad" },
    400,
  );
  await request(
    guest,
    { action: "save", trip: { ...fixture(), id: "__proto__" } },
    400,
  );
  await request(
    guest,
    { action: "save", trip: { ...fixture(), title: "a".repeat(1200000) } },
    413,
  );
  const invalid: HeadersInit[] = [
    {},
    { origin: "null" },
    { origin: "https://not-gateleaf.invalid" },
    { origin, "sec-fetch-site": "cross-site" },
  ];
  for (const headers of invalid) {
    assert.equal(
      (await POST(new Request(url, { method: "POST", headers }))).status,
      403,
    );
  }
  assert.equal(sameOrigin(new Request(url, { headers: { origin } })), true);
  assert.equal(
    sameOrigin(
      new Request("http://invalid.example", {
        headers: { origin: "http://invalid.example" },
      }),
    ),
    false,
  );
  const session = await register("Trial-01");
  await request(
    guest,
    { action: "register", username: "trial-01", password },
    409,
  );
  assert.equal(
    (await requireUser(new Request(url, { headers: session }))).username,
    "Trial-01",
  );
  const first = { ...session };
  assert.equal((await request(session, { action: "logout" })).user, null);
  assert.equal((await request(first)).user, null);
  await assert.rejects(
    async () => await requireUser(new Request(url, { headers: first })),
  );
  await request(
    first,
    { action: "login", username: "trial-01", password: password + "!" },
    401,
  );
  const login = await request(guest, {
    action: "login",
    username: "trial-01",
    password,
  });
  assert.equal(login.user?.username, "Trial-01");
  assert.notEqual(guest.cookie, first.cookie);
});
test("persist encrypted trip, reject duplicate and stale writes, append-only submissions", async () => {
  const session = await register("Encrypted_Organizer");
  const initial = fixture();
  const {
    trips: [saved],
  } = await request(session, { action: "save", trip: initial });
  assert.deepEqual(saved, { ...initial, version: 1 });
  const dbFile = join(directory, "gateleaf.sqlite");
  assert.equal(statSync(dbFile).mode & 0o777, 0o600);
  assert.equal(statSync(join(directory, "local.key")).mode & 0o777, 0o600);
  const disk = readFileSync(dbFile);
  for (const text of [
    password,
    "Encrypted_Organizer",
    session.cookie.slice(9),
    initial.title,
    "Private Inn",
    "Filed document",
  ]) {
    assert.equal(disk.includes(text), false);
  }
  await request(session, { action: "save", trip: initial }, 409);
  await request(
    session,
    { action: "save", trip: { ...saved, filings: [] } },
    409,
  );
  await request(
    session,
    {
      action: "save",
      trip: { ...saved, filings: [{ ...saved.filings[0], note: "changed" }] },
    },
    409,
  );
  const amended = {
    ...saved,
    filings: [
      { ...saved.filings[0], id: randomUUID(), note: "Amendment" },
      ...saved.filings,
    ],
  };
  const updated = (await request(session, { action: "save", trip: amended }))
    .trips[0];
  assert.equal(updated.version, 2);
  assert.deepEqual((await request(session)).trips, [updated]);
  await request(
    session,
    { action: "delete", tripId: initial.id, version: 1 },
    409,
  );
  await request(session, { action: "save", trip: saved }, 409);
  assert.deepEqual(
    (
      await request(session, {
        action: "delete",
        tripId: initial.id,
        version: 2,
      })
    ).trips,
    [],
  );
  await request(session, { action: "save", trip: updated }, 409);
});
test("private group membership, single-use codes, rotation, revocation and organizer deletion", async () => {
  const owner = await register("GroupOwner");
  const guest = await register("GroupCompanion");
  const outsider = await register("GroupOther");
  const trip = fixture();
  const tripId = trip.id;
  const saved = (await request(owner, { action: "save", trip })).trips[0];
  await request(outsider, { action: "save", trip: saved }, 409);
  await request(outsider, { action: "delete", tripId }, 404);
  await request(outsider, { action: "invite", tripId }, 404);
  const fake = await request(outsider, {
    action: "save",
    trip: { ...fixture(), id: tripId },
  });
  assert.equal(fake.members[tripId].length, 1);
  const invite = () => request(owner, { action: "invite", tripId });
  const revoked = await invite();
  await request(owner, { action: "revoke", tripId });
  await request(guest, { action: "previewInvite", token: revoked.token }, 404);
  await request(guest, { action: "accept", token: revoked.token }, 404);
  const rotated = await invite();
  const current = await invite();
  await request(guest, { action: "previewInvite", token: rotated.token }, 404);
  await request(guest, { action: "accept", token: rotated.token }, 404);
  await request(owner, { action: "accept", token: current.token }, 409);
  const preview = { action: "previewInvite", token: current.token };
  await request({ cookie: "" }, preview, 401);
  await request(owner, preview, 409);
  const brief = await request(guest, preview);
  assert.deepEqual(brief, {
    user: { username: "GroupCompanion" },
    trips: [],
    members: {},
    invitation: { title: saved.title, organizer: "GroupOwner" },
  });
  assert.deepEqual(await request(guest, preview), brief);
  assert.equal((await request(owner)).members[tripId].length, 1);
  const joined = await request(guest, {
    action: "accept",
    token: current.token,
  });
  assert.equal(joined.trips[0].id, tripId);
  assert.equal(joined.trips[0].title, saved.title);
  assert.equal(joined.trips[0].people[0].name, "GroupCompanion");
  assert.equal(joined.trips[0].filings.length, 0);
  assert.doesNotMatch(JSON.stringify(joined), /Private|Filed document/);
  await request(outsider, preview, 404);
  await request(outsider, { action: "accept", token: current.token }, 404);
  await request(guest, { action: "invite", tripId }, 403);
  await request(guest, { action: "revoke", tripId }, 403);
  await request(guest, {
    action: "save",
    trip: { ...joined.trips[0], title: "My private label" },
  });
  await request(guest, { action: "status", tripId, done: true });
  const view = await request(owner);
  assert.deepEqual(view.members[tripId], [
    { username: "GroupOwner", owner: true, done: false },
    { username: "GroupCompanion", owner: false, done: true },
  ]);
  assert.deepEqual(view.trips, [saved]);
  assert.equal((await request(outsider)).members[tripId].length, 1);
  const pending = await invite();
  await request(owner, { action: "delete", tripId, version: saved.version });
  const retained = await request(guest);
  assert.equal(retained.trips[0].title, "My private label");
  assert.deepEqual(retained.members[tripId], [
    { username: "GroupCompanion", owner: true, done: false },
  ]);
  await request(outsider, { action: "accept", token: pending.token }, 404);
});
test("member departure, expiry and authenticated account erasure", async () => {
  const owner = await register("ExpiryOwner");
  const guest = await register("ExpiryCompanion");
  const trip = fixture();
  const tripId = trip.id;
  await request(owner, { action: "save", trip });
  const invite = () => request(owner, { action: "invite", tripId });
  const expired = await invite();
  database().prepare("UPDATE invitations SET expires=0").run();
  await request(guest, { action: "previewInvite", token: expired.token }, 404);
  await request(guest, { action: "accept", token: expired.token }, 404);
  await request(guest, { action: "accept", token: (await invite()).token });
  await request(guest, { action: "delete", tripId, version: 1 });
  assert.equal((await request(owner)).members[tripId].length, 1);
  await request(guest, { action: "accept", token: (await invite()).token });
  await request(owner, { action: "erase", password: password + "wrong" }, 403);
  const other = { cookie: "" };
  await request(other, { action: "login", username: "ExpiryOwner", password });
  const before = await requireUser(new Request(url, { headers: owner }));
  await request(owner, { action: "erase", password });
  assert.equal((await request(other)).user, null);
  assert.equal(
    database().prepare("SELECT id FROM trips WHERE account=?").get(before.id),
    undefined,
  );
  assert.equal((await request(guest)).members[tripId].length, 1);
  database().prepare("UPDATE trips SET expires=0 WHERE id=?").run(tripId);
  assert.equal((await request(guest)).trips.length, 0);
  database().prepare("UPDATE sessions SET expires=0").run();
  assert.equal((await request(guest)).user, null);
});
test("five-account groups do not disclose other companions", async () => {
  const owner = await register("RoomOwner");
  const trip = fixture();
  const tripId = trip.id;
  await request(owner, { action: "save", trip });
  const guests: Session[] = [];
  for (let i = 1; i < 5; i++) {
    const guest = await register("RoomGuest" + i);
    const { token } = await request(owner, { action: "invite", tripId });
    const joined = await request(guest, { action: "accept", token });
    assert.deepEqual(
      joined.members[tripId].map((member) => member.username),
      ["RoomOwner", "RoomGuest" + i],
    );
    guests.push(guest);
  }
  await request(owner, { action: "invite", tripId }, 409);
  assert.equal((await request(owner)).members[tripId].length, 5);
  await request(owner, { action: "delete", tripId });
  for (const guest of guests) {
    assert.equal((await request(guest)).members[tripId].length, 1);
  }
});
test("encrypted records cannot be reassigned to a different user or trip", async () => {
  const first = await register("PrivateOwner");
  const second = await register("PrivateReader");
  const trip = fixture();
  await request(first, { action: "save", trip });
  await request(second, {
    action: "save",
    trip: { ...trip, title: "Second account" },
  });
  const db = database();
  const firstOwner = await requireUser(new Request(url, { headers: first }));
  const secondOwner = await requireUser(new Request(url, { headers: second }));
  db.prepare(
    "UPDATE trips SET data=(SELECT data FROM trips WHERE account=?) WHERE account=?",
  ).run(firstOwner.id, secondOwner.id);
  await request(second, undefined, 500);
  assert.equal((await request(first)).trips[0].title, trip.title);
});
test("origin-pinned HTTPS sessions use host-only secure cookies", async () => {
  process.env.GATELEAF_ORIGIN = "https://gateleaf.example";
  try {
    assert.equal(sameOrigin(new Request(url, { headers: { origin } })), false);
    const res = await POST(
      new Request(url, {
        headers: {
          "content-type": "application/json",
          origin: "https://gateleaf.example",
        },
        method: "POST",
        body: JSON.stringify({
          action: "register",
          username: "SecureUser",
          password,
        }),
      }),
    );
    assert.equal(res.status, 200);
    assert.match(
      res.headers.get("set-cookie") ?? "",
      /^__Host-gateleaf=.*HttpOnly.*SameSite=Strict.*; Secure$/,
    );
  } finally {
    delete process.env.GATELEAF_ORIGIN;
  }
});
test("invitation checks are rate-limited per account", async () => {
  const session = await register("SpacedRequests");
  const other = await register("OtherRequests");
  const action = { action: "accept", token: "unknown" };
  for (let i = 0; i < 10; i++) {
    await request(session, action, 404);
    await request(session, { action: "previewInvite", token: "unknown" }, 404);
  }
  await request(session, action, 429);
  await request(other, action, 404);
});
test("an account change in a second browser tab cannot redirect a stale form submission", async () => {
  const owner = await register("Tab_A");
  const guest = await register("Tab_B");
  const trip = fixture();
  const tripId = trip.id;
  const saved = (await request(owner, { action: "save", trip })).trips[0];
  const { token } = await request(owner, { action: "invite", tripId });
  const original = await request(guest, { action: "accept", token });
  const headers = {
    "content-type": "application/json",
    origin,
    cookie: guest.cookie,
    "X-Gateleaf-User": "Tab_A",
  };
  const post = (data: unknown) =>
    POST(
      new Request(url, { method: "POST", headers, body: JSON.stringify(data) }),
    );
  await assert.rejects(
    async () => await requireUser(new Request(url, { headers })),
    /active account changed/,
  );
  assert.equal((await post({ action: "save", trip: saved })).status, 409);
  assert.equal((await post({ action: "delete", tripId })).status, 409);
  assert.equal((await post({ action: "logout" })).status, 409);
  assert.deepEqual(await request(guest), original);
  headers["X-Gateleaf-User"] = "Tab_B";
  assert.equal(
    (await post({ action: "save", trip: original.trips[0] })).status,
    200,
  );
});
test("ordinary reads and rejected saves do not renew a legacy trip", async () => {
  const session = await register("RenewedTrip");
  const trip = (await request(session, { action: "save", trip: fixture() }))
    .trips[0];
  const soon = Date.now() + 3600000;
  database()
    .prepare("UPDATE trips SET expires=? WHERE id=?")
    .run(soon, trip.id);
  assert.equal((await request(session)).expires?.[trip.id], soon);
  await request(
    session,
    { action: "save", trip: { ...trip, version: 0 } },
    409,
  );
  assert.equal((await request(session)).expires?.[trip.id], soon);
  const now = Date.now();
  const updated = await request(session, {
    action: "save",
    trip: { ...trip, title: "Later trip" },
  });
  const expiry = updated.expires![trip.id];
  assert.ok(
    expiry >= now + 30 * 86400000 && expiry <= Date.now() + 30 * 86400000,
  );
  assert.deepEqual(Object.keys(updated.expires!), [trip.id]);
});
test("reset codes require password confirmation, rotate atomically and revoke every old session", async () => {
  const username = "Recovery_test";
  const owner = await register(username);
  const second = { cookie: "" };
  await request(second, { action: "login", username, password });
  const trip = (await request(owner, { action: "save", trip: fixture() }))
    .trips[0];
  const { token } = await request(owner, { action: "invite", tripId: trip.id });
  await request(owner, { action: "recoveryCode", password: "wrong" }, 403);
  const issue = async () =>
    (await request(owner, { action: "recoveryCode", password })).recoveryCode!;
  const replaced = await issue();
  const code = await issue();
  assert.notEqual(code, replaced);
  assert.ok(code.length > 40);
  assert.ok(!JSON.stringify(await request(owner)).includes(code));
  assert.ok(!readFileSync(join(directory, "gateleaf.sqlite")).includes(code));
  const reset = {
    action: "reset",
    username,
    code,
    password: randomBytes(20).toString("hex"),
  };
  const anon = { cookie: "" };
  await request(anon, { ...reset, code: replaced }, 400);
  await request(anon, { ...reset, username: "missing_user" }, 400);
  const next = await request(anon, reset);
  assert.equal(next.user, null);
  assert.equal(anon.cookie, "");
  assert.notEqual(next.recoveryCode, code);
  assert.ok(next.recoveryCode);
  assert.equal((await request(owner)).user, null);
  assert.equal((await request(second)).user, null);
  await request(anon, reset, 400);
  await request(anon, { action: "login", username, password }, 401);
  const restored = await request(anon, {
    action: "login",
    username,
    password: reset.password,
  });
  assert.deepEqual(restored.trips, [trip]);
  await request(
    await register("OtherRecovery"),
    { action: "accept", token },
    404,
  );
  await request(anon, { action: "erase", password: reset.password });
  await request(anon, { ...reset, code: next.recoveryCode }, 400);
});
test("an explicit extension is private, stale-safe, and survives ordinary saves", async () => {
  const owner = await register("extended_trip");
  const peer = await register("other_trip");
  const saved = await request(owner, { action: "save", trip: fixture() });
  const trip = saved.trips[0];
  const previous = saved.expires![trip.id];
  const extension = {
    action: "extend",
    tripId: trip.id,
    previous,
    expires: previous + 90 * 86400000,
  };
  await request(peer, extension, 404);
  await request(owner, { ...extension, expires: previous - 1 }, 400);
  const extended = await request(owner, extension);
  assert.equal(extended.expires![trip.id], extension.expires);
  assert.deepEqual(extended.trips[0], trip);
  await request(owner, extension, 409);
  const next = await request(owner, {
    action: "save",
    trip: { ...trip, title: "Upcoming trip" },
  });
  assert.equal(next.expires![trip.id], extension.expires);
});
test("recovery is optional at registration and a login cannot issue a replacement", async () => {
  const session = { cookie: "" };
  const username = "first_time_recovery";
  const created = await request(session, {
    action: "register",
    username,
    password,
    offerRecovery: true,
  });
  assert.ok(created.recoveryCode);
  assert.equal((await request(session)).recoveryCode, undefined);
  await request(session, { action: "logout" });
  const login = await request(session, {
    action: "login",
    username,
    password,
    offerRecovery: true,
  });
  assert.equal(login.recoveryCode, undefined);
  await request(session, { action: "logout" });
  const reset = await request(session, {
    action: "reset",
    username,
    code: created.recoveryCode,
    password: randomUUID(),
  });
  assert.ok(reset.recoveryCode);
});
