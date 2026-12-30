import { safeTripTitle } from "../draft-privacy";
import { randomBytes, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { tripSchema, type Action, type Reply, type Trip } from "../types";
import { retention } from "../retention";
import { shareTrip } from "../shared-trip";
import type { User } from "./auth";
import { store, decrypt, digest, encrypt, StoreError, transaction } from "./db";
const day = 86400000;
const stale =
  "This trip changed in another window. Refresh before editing it again.";
type RecordRow = {
  account: string;
  id: string;
  data: string;
  version: number;
  room: string;
  organizer: number;
  done: number;
  modified: number;
  expires: number;
  // GL-042: a Keep longer date; null for a row saved under the 30-day rule.
  kept: number | null;
  // GL-041: on the organizer row, whether trip details are shared.
  shared: number;
};
function context(account: string, id: string, version: number) {
  return "trip/" + account + "/" + id + "/" + version;
}
function readTrip(row: RecordRow) {
  return tripSchema.parse(
    JSON.parse(decrypt(context(row.account, row.id, row.version), row.data)),
  );
}
function encodeTrip(account: string, trip: Trip) {
  const data = JSON.stringify(trip);
  if (Buffer.byteLength(data) > 1024 * 1024) {
    throw new StoreError(
      413,
      "This trip has too much text. Remove unused sources and try again.",
    );
  }
  return encrypt(context(account, trip.id, trip.version), data);
}
// Public trip IDs may coincide across accounts. A separate server-generated
// room binds an invitation. Another account's row is decrypted only to build
// the GL-041 whitelist for a companion in the same room while sharing is on.
async function findTrip(user: User, id: string) {
  return (await store()
    .prepare("SELECT * FROM trips WHERE account=? AND id=?")
    .get(user.id, id)) as RecordRow | undefined;
}
async function insertTrip(
  user: User,
  trip: Trip,
  room: string,
  owner: boolean,
) {
  const db = store();
  if (
    Number(
      (
        await db
          .prepare("SELECT COUNT(*) AS n FROM trips WHERE account=?")
          .get(user.id)
      )?.n,
    ) >= 20
  ) {
    throw new StoreError(409, "Remove an old trip before adding another.");
  }
  const now = Date.now();
  await db
    .prepare(
      `
    INSERT INTO trips(account,id,room,organizer,version,data,modified,expires,kept,shared)
    VALUES (?,?,?,?,?,?,?,?,0,1)
  `,
    )
    .run(
      user.id,
      trip.id,
      room,
      Number(owner),
      trip.version,
      encodeTrip(user.id, trip),
      now,
      retention(trip, now).expires,
    );
}
async function save(user: User, trip: Trip) {
  if (!trip.title.trim()) throw new StoreError(400, "Give this trip a title.");
  for (const records of [trip.people, trip.sources, trip.filings]) {
    if (new Set(records.map(({ id }) => id)).size !== records.length) {
      throw new StoreError(
        400,
        "Use a unique ID for each person, source and submission.",
      );
    }
  }
  const row = await findTrip(user, trip.id);
  if ((row?.version ?? 0) !== trip.version) throw new StoreError(409, stale);
  const previous = row ? readTrip(row) : undefined;
  const snapshots = new Map(trip.filings.map((filing) => [filing.id, filing]));
  for (const saved of previous?.filings ?? []) {
    if (!isDeepStrictEqual(snapshots.get(saved.id), saved)) {
      throw new StoreError(
        409,
        "A submitted copy cannot be rewritten. Record a new submission instead.",
      );
    }
  }
  for (const filing of trip.filings) {
    if (
      !previous?.filings.some((saved) => saved.id === filing.id) &&
      !trip.people.some(({ id }) => id === filing.personId)
    ) {
      throw new StoreError(
        400,
        "Select the person who submitted the schedule.",
      );
    }
  }
  const next = { ...trip, version: trip.version + 1 };
  if (!row) return await insertTrip(user, next, randomUUID(), true);
  // GL-042: every save recomputes the date from the trip's own dates. A row
  // from the 30-day rule keeps its earlier date as a floor; a Keep longer
  // date is never shortened.
  const now = Date.now();
  const kept = row.kept ?? row.expires;
  const update = await store()
    .prepare(
      `
    UPDATE trips SET version=?,data=?,modified=?,expires=?,kept=? WHERE account=? AND id=? AND version=?
  `,
    )
    .run(
      next.version,
      encodeTrip(user.id, next),
      now,
      retention(next, now, kept).expires,
      kept,
      user.id,
      trip.id,
      trip.version,
    );
  if (!update.changes) throw new StoreError(409, stale);
}
async function roomSize(room: string) {
  return Number(
    (
      await store()
        .prepare("SELECT COUNT(*) AS n FROM trips WHERE room=?")
        .get(room)
    )?.n,
  );
}
async function issueInvite(row: RecordRow) {
  if ((await roomSize(row.room)) >= 5)
    throw new StoreError(409, "This group already has five accounts.");
  const token = randomBytes(32).toString("base64url");
  const key = digest("invite", token);
  await store()
    .prepare(
      `
    INSERT INTO invitations(digest,room,account,title,expires,disclosed) VALUES (?,?,?,?,?,1)
    ON CONFLICT(room) DO UPDATE SET digest=excluded.digest,title=excluded.title,expires=excluded.expires,disclosed=1
  `,
    )
    .run(
      key,
      row.room,
      row.account,
      encrypt("invite/" + key, safeTripTitle(readTrip(row).title)),
      Date.now() + day,
    );
  return token;
}
// A preview uses the same constraints as acceptance, but never consumes a
// link. Anyone holding the unused link (GL-043: also before signing in) sees
// only the shared title, organizer alias and whether trip details are shared.
async function invitationFor(user: User | null, token: string) {
  const key = digest("invite", token);
  const db = store();
  const invite = (await db
    .prepare(
      `
    SELECT t.id, t.account, t.shared, i.room, i.title, u.name FROM invitations i
      JOIN trips t ON i.account=t.account AND i.room=t.room
      JOIN users u ON u.id=t.account
    WHERE i.digest=? AND i.expires>? AND t.organizer=1
  `,
    )
    .get(key, Date.now())) as
    | {
        id: string;
        account: string;
        shared: number;
        room: string;
        title: string;
        name: string;
      }
    | undefined;
  if (!invite)
    throw new StoreError(
      404,
      "This invitation has expired or has already been used.",
    );
  if (
    user &&
    (invite.account === user.id || (await findTrip(user, invite.id)))
  ) {
    throw new StoreError(409, "This trip already exists in your account.");
  }
  if ((await roomSize(invite.room)) >= 5)
    throw new StoreError(409, "This group already has five accounts.");
  return {
    id: invite.id,
    key,
    room: invite.room,
    // Invitations issued before title filtering may still be valid.
    title: safeTripTitle(decrypt("invite/" + key, invite.title)),
    organizer: decrypt("user/" + invite.account, invite.name),
    shares: Boolean(invite.shared),
  };
}
export async function previewInvitation(user: User | null, token: string) {
  const { title, organizer, shares } = await invitationFor(user, token);
  return { title, organizer, shares };
}
async function accept(user: User, token: string) {
  const invite = await invitationFor(user, token);
  // The companion's own trip starts empty. While sharing is on, the
  // organizer's whitelisted details appear beside it until copied (GL-041).
  const personal: Trip = {
    id: invite.id,
    version: 1,
    title: invite.title,
    people: [
      {
        id: randomUUID(),
        name: user.username,
        previousPassport: "unknown",
        checked: [],
      },
    ],
    sources: [],
    facts: {},
    origins: {},
    days: [],
    filings: [],
    lastPrint: [],
    response: "",
    requestDone: false,
    reviewed: false,
    scopeConfirmed: false,
  };
  await insertTrip(user, personal, invite.room, false);
  await store()
    .prepare("DELETE FROM invitations WHERE digest=?")
    .run(invite.key);
}
// Deleting an organizer's account or trip disconnects companions. Each companion
// retains their own paperwork in a distinct room with sharing reset.
async function detach(room: string) {
  const db = store();
  const members = await db
    .prepare("SELECT account FROM trips WHERE room=? AND organizer=0")
    .all(room);
  for (const member of members) {
    await db
      .prepare(
        "UPDATE trips SET room=?, organizer=1, done=0 WHERE room=? AND account=?",
      )
      .run(randomUUID(), room, member.account);
  }
}
export async function eraseAccount(user: User) {
  await transaction(async (db) => {
    for (const trip of await db
      .prepare("SELECT room FROM trips WHERE account=? AND organizer=1")
      .all(user.id)) {
      await detach(String(trip.room));
    }
    await db.prepare("DELETE FROM users WHERE id=?").run(user.id);
  });
}
// GL-042: a row saved under the earlier 30-day rule is moved to the trip-based
// date its last save would now earn. Its old date stays as a floor, so the
// upgrade never shortens anything, and the basis is the last save, never the
// time of reading.
function upgraded(row: RecordRow) {
  if (row.kept !== null) return null;
  try {
    const { expires } = retention(readTrip(row), row.modified, row.expires);
    return { expires, kept: row.expires };
  } catch {
    return null;
  }
}
async function upgradeRetention(row: RecordRow) {
  const next = upgraded(row);
  if (!next) return row;
  await store()
    .prepare(
      "UPDATE trips SET expires=?, kept=? WHERE account=? AND id=? AND kept IS NULL",
    )
    .run(next.expires, next.kept, row.account, row.id);
  return { ...row, ...next };
}
export async function purgeExpired(now = Date.now()) {
  await transaction(async (db) => {
    await db.prepare("DELETE FROM sessions WHERE expires<=?").run(now);
    await db.prepare("DELETE FROM invitations WHERE expires<=?").run(now);
    await db.prepare("DELETE FROM limits WHERE expires<=?").run(now);
    for (const row of (await db
      .prepare("SELECT * FROM trips WHERE expires<=? AND kept IS NULL")
      .all(now)) as RecordRow[])
      await upgradeRetention(row);
    for (const trip of await db
      .prepare("SELECT room FROM trips WHERE expires<=? AND organizer=1")
      .all(now)) {
      await detach(String(trip.room));
    }
    await db.prepare("DELETE FROM trips WHERE expires<=?").run(now);
  });
}
export async function workspace(user: User | null): Promise<Reply> {
  const data: Reply = {
    user: user ? { username: user.username, provider: user.provider } : null,
    trips: [],
    members: {},
  };
  if (!user) return data;
  return transaction(async (db) => {
    const now = Date.now();
    const rows = (await db
      .prepare(
        `
    SELECT * FROM trips WHERE account=? AND expires>? ORDER BY modified DESC, rowid DESC
  `,
      )
      .all(user.id, now)) as RecordRow[];
    const group = db.prepare(`
    SELECT u.id,u.name,t.done,t.organizer FROM trips t JOIN users u ON u.id=t.account
    WHERE t.room=? AND (t.organizer=1 OR t.account=? OR ?=1) ORDER BY t.organizer DESC,t.rowid
  `);
    const organizer = db.prepare(`
    SELECT t.*, u.name FROM trips t JOIN users u ON u.id=t.account
    WHERE t.room=? AND t.organizer=1 AND t.expires>?
  `);
    for (const original of rows) {
      const row = await upgradeRetention(original);
      const trip = readTrip(row);
      data.trips.push(trip);
      (data.expires ??= {})[row.id] = row.expires;
      const policy = retention(trip, row.modified, row.kept ?? row.expires);
      if (policy.expires === row.expires)
        (data.retention ??= {})[row.id] = policy.basis;
      data.members[row.id] = (
        await group.all(row.room, user.id, row.organizer)
      ).map((person) => ({
        username: decrypt("user/" + person.id, String(person.name)),
        owner: Boolean(person.organizer),
        done: Boolean(person.done),
      }));
      if (row.organizer) {
        (data.sharing ??= {})[row.id] = Boolean(row.shared);
        continue;
      }
      const lead = (await organizer.get(row.room, now)) as
        (RecordRow & { name: string }) | undefined;
      if (!lead) continue;
      (data.sharing ??= {})[row.id] = Boolean(lead.shared);
      if (!lead.shared) continue;
      // An unreadable organizer record never blocks the companion's own trip.
      try {
        const view = shareTrip(
          readTrip(lead),
          decrypt("user/" + lead.account, lead.name),
        );
        (data.shared ??= {})[row.id] = view;
      } catch {
        data.sharing[row.id] = false;
      }
    }
    return data;
  });
}
type Mutation = Exclude<
  Action,
  {
    action:
      "logout" | "login" | "register" | "erase" | "reset" | "recoveryCode";
  }
>;
export async function mutate(user: User, action: Mutation): Promise<Reply> {
  return await transaction(async (db) => {
    let token: string | undefined;
    if (action.action === "save") {
      await save(user, action.trip);
    } else if (action.action === "previewInvite") {
      const invitation = await previewInvitation(user, action.token);
      return { ...(await workspace(user)), invitation };
    } else if (action.action === "accept") {
      await accept(user, action.token);
    } else {
      const row = await findTrip(user, action.tripId);
      if (!row) throw new StoreError(404, "Trip unavailable.");
      if (
        "version" in action &&
        action.version !== undefined &&
        row.version !== action.version
      ) {
        throw new StoreError(409, stale);
      }
      if (action.action === "extend") {
        if (row.expires !== action.previous)
          throw new StoreError(
            409,
            "The deletion date changed. Refresh the trip before extending it.",
          );
        if (action.expires <= row.expires)
          throw new StoreError(
            400,
            "Choose a date after the current deletion date.",
          );
        await db
          .prepare(
            "UPDATE trips SET expires=?, kept=? WHERE account=? AND id=?",
          )
          .run(action.expires, action.expires, user.id, action.tripId);
      } else if (action.action === "status") {
        await db
          .prepare("UPDATE trips SET done=? WHERE account=? AND id=?")
          .run(Number(action.done), user.id, action.tripId);
      } else if (action.action === "delete") {
        if (row.organizer) await detach(row.room);
        await db
          .prepare("DELETE FROM trips WHERE account=? AND id=?")
          .run(user.id, action.tripId);
      } else if (action.action === "leave") {
        // A companion keeps their own trip, documents and checklist, stops
        // seeing the organizer's details and leaves the organizer's list.
        if (row.organizer)
          throw new StoreError(
            409,
            "You organize this trip. Delete it from My trips instead.",
          );
        await db
          .prepare(
            "UPDATE trips SET room=?, organizer=1, done=0, shared=1 WHERE account=? AND id=?",
          )
          .run(randomUUID(), user.id, action.tripId);
      } else {
        if (!row.organizer)
          throw new StoreError(
            403,
            action.action === "sharing"
              ? "Only the organizer can change what the group sees."
              : "Only the organizer can manage invitations.",
          );
        if (action.action === "invite") token = await issueInvite(row);
        if (action.action === "revoke")
          await db
            .prepare("DELETE FROM invitations WHERE room=?")
            .run(row.room);
        if (action.action === "sharing")
          await db
            .prepare("UPDATE trips SET shared=? WHERE account=? AND id=?")
            .run(Number(action.shared), user.id, action.tripId);
      }
    }
    return { ...(await workspace(user)), ...(token ? { token } : {}) };
  });
}
