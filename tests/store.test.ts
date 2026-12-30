import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { GET, POST } from "../src/app/api/workspace/route";
import { database, digest, encrypt } from "../src/lib/server/db";
import { requireUser, sameOrigin } from "../src/lib/store";
import { copySharedTrip, shareTrip } from "../src/lib/shared-trip";
import { tripSchema, type Reply, type Trip } from "../src/lib/types";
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
  const branded = "https://app.gateleaf.org";
  assert.equal(sameOrigin(new Request(branded + "/api/workspace", { headers: { origin: branded } })), true);
  assert.equal(sameOrigin(new Request(branded + "/api/workspace", { headers: { origin } })), false);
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
  // GL-043: the link holder sees who invited them before creating an account.
  assert.deepEqual(await request({ cookie: "" }, preview), {
    user: null,
    trips: [],
    members: {},
    invitation: { title: saved.title, organizer: "GroupOwner", shares: true },
  });
  await request(owner, preview, 409);
  const brief = await request(guest, preview);
  assert.deepEqual(brief, {
    user: { username: "GroupCompanion" },
    trips: [],
    members: {},
    invitation: { title: saved.title, organizer: "GroupOwner", shares: true },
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
  // The companion's own trip starts empty; the organizer's whitelisted
  // details arrive beside it, without people, filings or notes (GL-041).
  assert.doesNotMatch(JSON.stringify(joined.trips), /Private|Filed document/);
  assert.deepEqual(joined.shared?.[tripId], {
    from: "GroupOwner",
    title: saved.title,
    flights: {},
    stays: [{ checkIn: "", checkOut: "", hotel: "Private Inn", contact: "" }],
    days: [
      {
        date: "2027-04-12",
        activity: "Private activity",
        contact: "Private contact",
        accommodation: "Private Inn",
      },
    ],
  });
  assert.doesNotMatch(JSON.stringify(joined), /Private applicant|Filed/);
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
  assert.equal(retained.shared, undefined);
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
  const updated = await request(session, {
    action: "save",
    trip: { ...trip, title: "Later trip" },
  });
  // GL-042: a save keeps the trip until 30 days after its last day.
  assert.equal(
    updated.expires![trip.id],
    Date.parse("2027-05-12T23:59:59.999+05:30"),
  );
  assert.deepEqual(updated.retention, { [trip.id]: "trip" });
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

// GL-041: a synthetic organizer trip with a private marker in every field
// that must stay in the organizer's account.
function organizerTrip(): Trip {
  const self = {
    id: randomUUID(),
    name: "SECRET-PERSON Ishita",
    previousPassport: "yes" as const,
    scopeConfirmed: true,
    taxReturn: "yes" as const,
    checked: ["passport"],
  };
  return tripSchema.parse({
    id: randomUUID(),
    version: 0,
    title: "Kyoto spring",
    people: [self],
    facts: {
      departure: "2027-04-02",
      arrival: "2027-04-03",
      returnDate: "2027-04-06",
      checkIn: "2027-04-03",
      checkOut: "2027-04-06",
      hotel: "Synthetic Inn Tokyo",
      contact: "+81 3 0000 0000",
      policyEnd: "2027-04-30",
      draftHotel: "SECRET-DRAFT-HOTEL",
      request: "SECRET-REQUEST bank statements",
    },
    origins: { arrival: "SECRET-SOURCE" },
    days: ["2027-04-03", "2027-04-04", "2027-04-05", "2027-04-06"].map(
      (date) => ({
        date,
        activity: "Synthetic day " + date,
        contact: "+81 3 0000 0000",
        accommodation: "Synthetic Inn Tokyo",
      }),
    ),
    sources: [
      {
        id: "SECRET-SOURCE",
        name: "SECRET-FILENAME.pdf",
        kind: "flight",
        addedAt: "2026-12-19",
        warnings: [],
        days: [],
        fields: [
          {
            key: "arrival",
            value: "2027-04-03",
            evidence: "SECRET-EXCERPT arrive NRT",
            page: 1,
          },
        ],
      },
    ],
    filings: [
      {
        id: randomUUID(),
        personId: self.id,
        name: "SECRET-FILER",
        submittedAt: "2026-12-18",
        days: [],
        note: "SECRET-FILING-NOTE",
      },
    ],
    lastPrint: [],
    reviewed: true,
    response: "SECRET-RESPONSE",
    requestDone: false,
    scopeConfirmed: true,
    intake: { notes: "SECRET-NOTES", reviewRequested: false },
    planning: {
      prompt: "SECRET-PROMPT with my partner",
      context: {
        timing: "April",
        duration: "4 days",
        party: "SECRET-PARTY",
        departure: "Delhi",
        interests: "food",
        budget: "SECRET-BUDGET",
        pace: "relaxed",
      },
      plan: {
        title: "Kyoto spring",
        summary: "Four relaxed days.",
        assumptions: [],
        questions: ["SECRET-QUESTION"],
        days: [{ day: 1, place: "Tokyo", activity: "Arrive" }],
      },
    },
  });
}
async function group(prefix: string) {
  const owner = await register(prefix + "Owner");
  const guest = await register(prefix + "Guest");
  const trip = organizerTrip();
  const saved = (await request(owner, { action: "save", trip })).trips[0];
  const { token } = await request(owner, { action: "invite", tripId: trip.id });
  const joined = await request(guest, { action: "accept", token });
  return { owner, guest, saved, joined, tripId: trip.id };
}

test("an invited traveler sees the organizer's whitelisted details read-only and live", async () => {
  const { owner, guest, saved, joined, tripId } = await group("Live");
  assert.equal(joined.sharing?.[tripId], true);
  assert.deepEqual(joined.shared?.[tripId], shareTrip(saved, "LiveOwner"));
  assert.equal(joined.shared?.[tripId].days.length, 4);
  assert.equal(joined.shared?.[tripId].plan?.days[0].place, "Tokyo");
  // Documents, excerpts, people, checklists, filings, notes, prompts and
  // source references never reach the companion's response.
  assert.doesNotMatch(JSON.stringify(joined), /SECRET/);
  assert.doesNotMatch(JSON.stringify(await request(guest)), /SECRET/);
  // Read-only: the companion's saves only ever change their own copy, and
  // only the organizer controls sharing and invitations.
  const mine = joined.trips[0];
  await request(guest, {
    action: "save",
    trip: { ...mine, facts: { hotel: "Companion's own hotel" } },
  });
  assert.deepEqual((await request(owner)).trips, [saved]);
  assert.equal(
    (await request(guest)).shared?.[tripId].stays[0].hotel,
    "Synthetic Inn Tokyo",
  );
  await request(guest, { action: "sharing", tripId, shared: false }, 403);
  await request(guest, { action: "invite", tripId }, 403);
  // Live: the organizer's next save shows up on the companion's next read.
  await request(owner, {
    action: "save",
    trip: {
      ...saved,
      facts: { ...saved.facts, hotel: "Synthetic Inn Shinjuku" },
    },
  });
  assert.equal(
    (await request(guest)).shared?.[tripId].stays[0].hotel,
    "Synthetic Inn Shinjuku",
  );
  const view = await request(owner);
  assert.equal(view.sharing?.[tripId], true);
  assert.equal(view.shared, undefined);
});

test("an unreadable organizer record never blocks the companion's own trip", async () => {
  const { owner, guest, joined, tripId } = await group("Broken");
  const organizer = await requireUser(new Request(url, { headers: owner }));
  database()
    .prepare("UPDATE trips SET data='corrupt' WHERE account=? AND id=?")
    .run(organizer.id, tripId);
  const view = await request(guest);
  assert.deepEqual(view.trips, joined.trips);
  assert.equal(view.shared, undefined);
  assert.equal(view.sharing?.[tripId], false);
});

test("stopping sharing hides the organizer's details and keeps the companion's copy", async () => {
  const { owner, guest, joined, tripId } = await group("Stop");
  const copy = copySharedTrip(
    joined.trips[0],
    joined.shared![tripId],
    "2026-12-20T05:00:00.000Z",
  );
  const mine = (await request(guest, { action: "save", trip: copy })).trips[0];
  assert.equal(mine.facts.arrival, "2027-04-03");
  assert.equal(mine.days.length, 4);
  // The copy now has dates, so it is kept until 30 days after the trip.
  assert.equal(
    (await request(guest)).expires?.[tripId],
    Date.parse("2027-05-06T23:59:59.999+05:30"),
  );
  const stopped = await request(owner, {
    action: "sharing",
    tripId,
    shared: false,
  });
  assert.equal(stopped.sharing?.[tripId], false);
  const after = await request(guest);
  assert.equal(after.shared, undefined);
  assert.equal(after.sharing?.[tripId], false);
  assert.deepEqual(after.trips, [mine]);
  const link = await request(owner, { action: "invite", tripId });
  const preview = await request(
    { cookie: "" },
    { action: "previewInvite", token: link.token },
  );
  assert.equal(preview.invitation?.shares, false);
  await request(owner, { action: "sharing", tripId, shared: true });
  assert.equal((await request(guest)).sharing?.[tripId], true);
  assert.ok((await request(guest)).shared?.[tripId]);
});

test("a companion can leave and keep their trip; organizer deletion ends sharing", async () => {
  const { owner, guest, joined, tripId } = await group("Leave");
  await request(owner, { action: "leave", tripId }, 409);
  const left = await request(guest, { action: "leave", tripId });
  assert.deepEqual(left.trips, joined.trips);
  assert.deepEqual(left.members[tripId], [
    { username: "LeaveGuest", owner: true, done: false },
  ]);
  assert.equal(left.shared, undefined);
  assert.equal((await request(owner)).members[tripId].length, 1);
  await request(guest, { action: "leave", tripId }, 409);

  const second = await register("LeaveSecond");
  const { token } = await request(owner, { action: "invite", tripId });
  await request(second, { action: "accept", token });
  assert.ok((await request(second)).shared?.[tripId]);
  await request(owner, { action: "delete", tripId });
  const orphan = await request(second);
  assert.equal(orphan.trips.length, 1);
  assert.equal(orphan.shared, undefined);
  assert.deepEqual(orphan.members[tripId], [
    { username: "LeaveSecond", owner: true, done: false },
  ]);
});

test("expired and used invitations stay unusable before and after sign-in", async () => {
  const owner = await register("InviteOwner");
  const trip = organizerTrip();
  await request(owner, { action: "save", trip });
  const anonymous = { cookie: "" };
  const expired = await request(owner, { action: "invite", tripId: trip.id });
  database().prepare("UPDATE invitations SET expires=0").run();
  for (const session of [anonymous, await register("InviteLate")]) {
    await request(
      session,
      { action: "previewInvite", token: expired.token },
      404,
    );
  }
  const used = await request(owner, { action: "invite", tripId: trip.id });
  const first = await register("InviteFirst");
  await request(first, { action: "accept", token: used.token });
  await request(anonymous, { action: "previewInvite", token: used.token }, 404);
  await request(
    await register("InviteSecond"),
    { action: "accept", token: used.token },
    404,
  );
  // An anonymous preview never signs anyone in or creates a trip.
  assert.equal(anonymous.cookie, "");
  await request(anonymous, { action: "accept", token: used.token }, 401);
});

test("every save recomputes retention from the trip dates without shortening a chosen date", async () => {
  const session = await register("RetentionOwner");
  const trip = { ...organizerTrip(), filings: [] };
  const april = await request(session, { action: "save", trip });
  const saved = april.trips[0];
  assert.equal(
    april.expires![trip.id],
    Date.parse("2027-05-06T23:59:59.999+05:30"),
  );
  assert.equal(april.retention![trip.id], "trip");
  // Moving the trip earlier recomputes to an earlier date.
  const march = await request(session, {
    action: "save",
    trip: {
      ...saved,
      facts: { arrival: "2027-03-01", returnDate: "2027-03-05" },
      days: [],
    },
  });
  assert.equal(
    march.expires![trip.id],
    Date.parse("2027-04-04T23:59:59.999+05:30"),
  );
  // A Keep longer date survives saves with earlier dates.
  const chosen = Date.parse("2027-12-31T23:59:59+05:30");
  await request(session, {
    action: "extend",
    tripId: trip.id,
    previous: march.expires![trip.id],
    expires: chosen,
  });
  const later = await request(session, {
    action: "save",
    trip: { ...march.trips[0], title: "Still March" },
  });
  assert.equal(later.expires![trip.id], chosen);
  assert.equal(later.retention![trip.id], "chosen");
  // An undated plan is kept 90 days after its save.
  const before = Date.now();
  const undated = await request(session, {
    action: "save",
    trip: {
      ...fixture(),
      days: [],
      filings: [],
      planning: { prompt: "Japan, dates later" },
    },
  });
  const id = undated.trips.find((t) => t.title === "Synthetic trip label")!.id;
  assert.ok(undated.expires![id] >= before + 90 * 86400000);
  assert.ok(undated.expires![id] <= Date.now() + 90 * 86400000);
  assert.equal(undated.retention![id], "undated");
});

test("new and legacy invitation titles hide references in previews and accepted copies", async () => {
  const owner = await register("TitleOwner");
  const guest = await register("TitleGuest");
  for (const legacy of [false, true]) {
    const trip = { ...fixture(), title: "Japan PNR: DEMO42" };
    await request(owner, { action: "save", trip });
    const { token } = await request(owner, { action: "invite", tripId: trip.id });
    if (legacy) {
      const key = digest("invite", token!);
      database()
        .prepare("UPDATE invitations SET title=? WHERE digest=?")
        .run(encrypt("invite/" + key, trip.title), key);
    }
    const preview = await request({ cookie: "" }, { action: "previewInvite", token });
    assert.equal(preview.invitation?.title, "Japan [hidden]");
    const joined = await request(guest, { action: "accept", token });
    assert.equal(joined.trips.find((t) => t.id === trip.id)?.title, "Japan [hidden]");
    assert.doesNotMatch(JSON.stringify(joined), /DEMO42/);
    assert.equal((await request(owner)).trips.find((t) => t.id === trip.id)?.title, trip.title);
  }
});
