import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  createCipheriv,
  createHmac,
  randomBytes,
  randomUUID,
} from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { newTrip } from "../src/lib/trip";
import type { Trip } from "../src/lib/types";

// A database written by the release before GL-041/GL-042: no `shared` or
// `kept` columns, trips expiring 30 days after their last save.
const directory = mkdtempSync(join(tmpdir(), "gateleaf-legacy-"));
const key = randomBytes(32);
process.env.GATELEAF_DATA_DIR = directory;
process.env.GATELEAF_ENCRYPTION_KEY = key.toString("base64");
delete process.env.GATELEAF_ORIGIN;
const day = 86_400_000;
const now = Date.now();
const endOfIndianDay = (iso: string) => Date.parse(iso + "T23:59:59.999+05:30");

function encrypt(context: string, value: string) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(Buffer.from(context));
  const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), data]).toString("base64");
}
const hmac = (purpose: string, value: string) =>
  createHmac("sha256", key)
    .update(purpose)
    .update("\0")
    .update(value)
    .digest("hex");

const legacy = new DatabaseSync(join(directory, "gateleaf.sqlite"));
legacy.exec(`
  CREATE TABLE users (id TEXT PRIMARY KEY, login TEXT UNIQUE NOT NULL, name TEXT NOT NULL, salt TEXT NOT NULL, verifier TEXT NOT NULL) STRICT;
  CREATE TABLE trips (
    account TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
    id TEXT NOT NULL, room TEXT NOT NULL,
    organizer INTEGER NOT NULL CHECK(organizer IN (0,1)),
    done INTEGER NOT NULL DEFAULT 0 CHECK(done IN (0,1)),
    version INTEGER NOT NULL, data TEXT NOT NULL, modified INTEGER NOT NULL, expires INTEGER NOT NULL,
    PRIMARY KEY(account,id), UNIQUE(room, account)
  ) STRICT;
  CREATE UNIQUE INDEX one_organizer ON trips(room) WHERE organizer=1;
  CREATE TABLE invitations (
    digest TEXT PRIMARY KEY, room TEXT UNIQUE NOT NULL, account TEXT NOT NULL, title TEXT NOT NULL, expires INTEGER NOT NULL,
    FOREIGN KEY(room, account) REFERENCES trips(room, account) ON DELETE CASCADE
  ) STRICT;
  CREATE TABLE key_check (id INTEGER PRIMARY KEY, check_value TEXT NOT NULL) STRICT;
`);
legacy
  .prepare("INSERT INTO key_check VALUES (1,?)")
  .run(createHmac("sha256", key).update("gateleaf key check v1").digest("hex"));
const users: Record<string, { id: string; username: string }> = {};
for (const name of ["organizer", "companion", "solo", "pending", "chooser"]) {
  const id = randomUUID();
  const username = "legacy_" + name;
  users[name] = { id, username };
  legacy
    .prepare("INSERT INTO users VALUES (?,?,?,'','')")
    .run(id, hmac("login", username), encrypt("user/" + id, username));
}
function april(title: string): Trip {
  return {
    ...newTrip(title),
    version: 1,
    facts: { arrival: "2027-04-03", returnDate: "2027-04-13" },
  };
}
function insert(
  owner: string,
  trip: Trip,
  room: string,
  organizer: boolean,
  modified: number,
  expires: number,
) {
  const account = users[owner].id;
  legacy
    .prepare(
      "INSERT INTO trips(account,id,room,organizer,version,data,modified,expires) VALUES (?,?,?,?,?,?,?,?)",
    )
    .run(
      account,
      trip.id,
      room,
      Number(organizer),
      trip.version,
      encrypt(
        "trip/" + account + "/" + trip.id + "/" + trip.version,
        JSON.stringify(trip),
      ),
      modified,
      expires,
    );
}
const yesterday = now - day;
const group = april("Legacy group");
insert("organizer", group, "room-group", true, yesterday, yesterday + 30 * day);
insert(
  "companion",
  { ...newTrip("Legacy group"), id: group.id, version: 1 },
  "room-group",
  false,
  yesterday,
  yesterday + 30 * day,
);
const undated = {
  ...newTrip("Legacy idea"),
  version: 1,
  planning: { prompt: "Japan, dates later" },
};
insert("solo", undated, "room-solo", true, yesterday, yesterday + 30 * day);
// About to reach its old 30-day date, though the trip is still months away.
const expiring = april("Legacy April");
insert("solo", expiring, "room-expiring", true, now - 31 * day, now - 1000);
const pending = april("Legacy pending link");
insert(
  "pending",
  pending,
  "room-pending",
  true,
  yesterday,
  yesterday + 30 * day,
);
legacy
  .prepare("INSERT INTO invitations VALUES (?,?,?,?,?)")
  .run("digest-pending", "room-pending", users.pending.id, "x", now + 3600_000);
const extended = april("Legacy kept longer");
const chosen = endOfIndianDay("2027-12-31");
insert("chooser", extended, "room-chosen", true, yesterday, chosen);
legacy.close();

const { database } = await import("../src/lib/server/db");
const { mutate, purgeExpired, workspace } =
  await import("../src/lib/server/trips");
after(() => {
  database().close();
  rmSync(directory, { recursive: true, force: true });
});

test("opening a legacy database adds sharing and keep-until columns, leaving earlier groups unshared", () => {
  const db = database();
  const columns = db
    .prepare("PRAGMA table_info(trips)")
    .all()
    .map((c) => c.name);
  assert.ok(columns.includes("shared") && columns.includes("kept"));
  const shared = (room: string, account: string) =>
    db
      .prepare("SELECT shared, kept FROM trips WHERE room=? AND account=?")
      .get(room, account);
  // GL-010 groups and pending links were promised status-only sharing.
  assert.deepEqual(
    { ...shared("room-group", users.organizer.id) },
    { shared: 0, kept: null },
  );
  assert.equal(shared("room-pending", users.pending.id)?.shared, 0);
  assert.equal(shared("room-solo", users.solo.id)?.shared, 1);
  // Links issued before this release carried the status-only promise.
  assert.deepEqual(
    {
      ...db.prepare("SELECT room, disclosed FROM invitations").get(),
    },
    { room: "room-pending", disclosed: 0 },
  );
  assert.equal(shared("room-chosen", users.chooser.id)?.shared, 1);
  // Opening the database again changes nothing.
  const query =
    "SELECT room, organizer, shared FROM trips ORDER BY room, organizer";
  const reopened = spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      "--input-type=module",
      "-e",
      `import { database } from './src/lib/server/db.ts';
       console.log(JSON.stringify(database().prepare(${JSON.stringify(query)}).all()));`,
    ],
    { encoding: "utf8", env: process.env },
  );
  assert.equal(reopened.status, 0, reopened.stderr);
  assert.deepEqual(
    JSON.parse(reopened.stdout),
    db
      .prepare(query)
      .all()
      .map((row) => ({ ...row })),
  );
});

test("a legacy trip reaching its old 30-day date is kept until after travel instead", async () => {
  await purgeExpired();
  const row = database()
    .prepare("SELECT expires, kept FROM trips WHERE id=?")
    .get(expiring.id);
  assert.deepEqual(
    { ...row },
    { expires: endOfIndianDay("2027-05-13"), kept: now - 1000 },
  );
});

test("legacy dates are upgraded from the last save without shortening a chosen date", async () => {
  const companion = await workspace(users.companion);
  assert.equal(companion.sharing?.[group.id], false);
  assert.equal(companion.shared, undefined);
  const organizer = await workspace(users.organizer);
  assert.equal(organizer.expires?.[group.id], endOfIndianDay("2027-05-13"));
  assert.equal(organizer.retention?.[group.id], "trip");
  assert.equal(organizer.sharing?.[group.id], false);
  const solo = await workspace(users.solo);
  assert.equal(solo.expires?.[undated.id], yesterday + 90 * day);
  assert.equal(solo.retention?.[undated.id], "undated");
  const chooser = await workspace(users.chooser);
  assert.equal(chooser.expires?.[extended.id], chosen);
  assert.equal(chooser.retention?.[extended.id], "chosen");
  // A later save with earlier dates keeps the legacy Keep longer date.
  const saved = await mutate(users.chooser, {
    action: "save",
    trip: {
      ...chooser.trips[0],
      facts: { arrival: "2027-03-01", returnDate: "2027-03-04" },
    },
  });
  assert.equal(saved.expires?.[extended.id], chosen);
  // Reading again never moves an upgraded date.
  assert.deepEqual((await workspace(users.solo)).expires, solo.expires);
});
