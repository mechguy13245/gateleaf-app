import { randomBytes, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { tripSchema, type Action, type Reply, type Trip } from "../types";
import type { User } from "./auth";
import {
  database,
  decrypt,
  digest,
  encrypt,
  StoreError,
  transaction,
} from "./db";

const day = 86_400_000;
const stale =
  "This trip changed in another window. Refresh before editing it again.";

type RecordRow = {
  account: string;
  id: string;
  data: string;
  version: number;
  room: string;
  organizer: number;
  expires: number;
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

// Only the authenticated account's row is ever decrypted. Public trip IDs may
// coincide across accounts. A separate server-generated room binds an invitation.
function findTrip(user: User, id: string) {
  return database()
    .prepare("SELECT * FROM trips WHERE account=? AND id=?")
    .get(user.id, id) as RecordRow | undefined;
}

function insertTrip(user: User, trip: Trip, room: string, owner: boolean) {
  const db = database();
  if (
    Number(
      db.prepare("SELECT COUNT(*) AS n FROM trips WHERE account=?").get(user.id)
        ?.n,
    ) >= 20
  ) {
    throw new StoreError(409, "Remove an old trip before adding another.");
  }
  db.prepare(
    `
    INSERT INTO trips(account,id,room,organizer,version,data,modified,expires)
    VALUES (?,?,?,?,?,?,?,?)
  `,
  ).run(
    user.id,
    trip.id,
    room,
    Number(owner),
    trip.version,
    encodeTrip(user.id, trip),
    Date.now(),
    Date.now() + 30 * day,
  );
}

function save(user: User, trip: Trip) {
  if (!trip.title.trim()) throw new StoreError(400, "Give this trip a title.");
  for (const records of [trip.people, trip.sources, trip.filings]) {
    if (new Set(records.map(({ id }) => id)).size !== records.length) {
      throw new StoreError(
        400,
        "Use a unique ID for each person, source and submission.",
      );
    }
  }
  const row = findTrip(user, trip.id);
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
  if (!row) return insertTrip(user, next, randomUUID(), true);
  const update = database()
    .prepare(
      `
    UPDATE trips SET version=?,data=?,modified=?,expires=MAX(expires,?) WHERE account=? AND id=? AND version=?
  `,
    )
    .run(
      next.version,
      encodeTrip(user.id, next),
      Date.now(),
      Date.now() + 30 * day,
      user.id,
      trip.id,
      trip.version,
    );
  if (!update.changes) throw new StoreError(409, stale);
}

function roomSize(room: string) {
  return Number(
    database().prepare("SELECT COUNT(*) AS n FROM trips WHERE room=?").get(room)
      ?.n,
  );
}

function issueInvite(row: RecordRow) {
  if (roomSize(row.room) >= 5)
    throw new StoreError(409, "This group already has five accounts.");
  const token = randomBytes(32).toString("base64url");
  const key = digest("invite", token);
  database()
    .prepare(
      `
    INSERT INTO invitations(digest,room,account,title,expires) VALUES (?,?,?,?,?)
    ON CONFLICT(room) DO UPDATE SET digest=excluded.digest,title=excluded.title,expires=excluded.expires
  `,
    )
    .run(
      key,
      row.room,
      row.account,
      encrypt("invite/" + key, readTrip(row).title),
      Date.now() + day,
    );
  return token;
}

// A preview uses the same constraints as acceptance, but never consumes a
// link. The signed-in recipient sees only the shared title and organizer alias.
function invitationFor(user: User, token: string) {
  const key = digest("invite", token);
  const db = database();
  const invite = db
    .prepare(
      `
    SELECT t.id, t.account, i.room, i.title, u.name FROM invitations i
      JOIN trips t ON i.account=t.account AND i.room=t.room
      JOIN users u ON u.id=t.account
    WHERE i.digest=? AND i.expires>? AND t.organizer=1
  `,
    )
    .get(key, Date.now()) as
    | { id: string; account: string; room: string; title: string; name: string }
    | undefined;
  if (!invite)
    throw new StoreError(
      404,
      "This invitation has expired or has already been used.",
    );
  if (invite.account === user.id || findTrip(user, invite.id)) {
    throw new StoreError(409, "This trip already exists in your account.");
  }
  if (roomSize(invite.room) >= 5)
    throw new StoreError(409, "This group already has five accounts.");
  return {
    id: invite.id,
    key,
    room: invite.room,
    title: decrypt("invite/" + key, invite.title),
    organizer: decrypt("user/" + invite.account, invite.name),
  };
}

function accept(user: User, token: string) {
  const invite = invitationFor(user, token);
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
  insertTrip(user, personal, invite.room, false);
  database().prepare("DELETE FROM invitations WHERE digest=?").run(invite.key);
}

// Deleting an organizer's account or trip disconnects companions. Each companion
// retains their own paperwork in a distinct room with sharing reset.
function detach(room: string) {
  const db = database();
  const members = db
    .prepare("SELECT account FROM trips WHERE room=? AND organizer=0")
    .all(room);
  for (const member of members) {
    db.prepare(
      "UPDATE trips SET room=?, organizer=1, done=0 WHERE room=? AND account=?",
    ).run(randomUUID(), room, member.account);
  }
}

export function eraseAccount(user: User) {
  transaction((db) => {
    for (const trip of db
      .prepare("SELECT room FROM trips WHERE account=? AND organizer=1")
      .all(user.id)) {
      detach(String(trip.room));
    }
    db.prepare("DELETE FROM users WHERE id=?").run(user.id);
  });
}

export function purgeExpired() {
  const now = Date.now();
  transaction((db) => {
    db.prepare("DELETE FROM sessions WHERE expires<=?").run(now);
    db.prepare("DELETE FROM invitations WHERE expires<=?").run(now);
    db.prepare("DELETE FROM limits WHERE expires<=?").run(now);
    for (const trip of db
      .prepare("SELECT room FROM trips WHERE expires<=? AND organizer=1")
      .all(now)) {
      detach(String(trip.room));
    }
    db.prepare("DELETE FROM trips WHERE expires<=?").run(now);
  });
}

export function workspace(user: User | null): Reply {
  const data: Reply = {
    user: user ? { username: user.username, provider: user.provider } : null,
    trips: [],
    members: {},
  };
  if (!user) return data;
  const db = database();
  const rows = db
    .prepare(
      `
    SELECT * FROM trips WHERE account=? AND expires>? ORDER BY modified DESC, rowid DESC
  `,
    )
    .all(user.id, Date.now()) as RecordRow[];
  const group = db.prepare(`
    SELECT u.id,u.name,t.done,t.organizer FROM trips t JOIN users u ON u.id=t.account
    WHERE t.room=? AND (t.organizer=1 OR t.account=? OR ?=1) ORDER BY t.organizer DESC,t.rowid
  `);
  for (const row of rows) {
    data.trips.push(readTrip(row));
    (data.expires ??= {})[row.id] = row.expires;
    data.members[row.id] = group
      .all(row.room, user.id, row.organizer)
      .map((person) => ({
        username: decrypt("user/" + person.id, String(person.name)),
        owner: Boolean(person.organizer),
        done: Boolean(person.done),
      }));
  }
  return data;
}

type Mutation = Exclude<
  Action,
  {
    action:
      "logout" | "login" | "register" | "erase" | "reset" | "recoveryCode";
  }
>;

export function mutate(user: User, action: Mutation): Reply {
  return transaction((db) => {
    let token: string | undefined;
    if (action.action === "save") {
      save(user, action.trip);
    } else if (action.action === "previewInvite") {
      const { title, organizer } = invitationFor(user, action.token);
      return { ...workspace(user), invitation: { title, organizer } };
    } else if (action.action === "accept") {
      accept(user, action.token);
    } else {
      const row = findTrip(user, action.tripId);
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
        db.prepare("UPDATE trips SET expires=? WHERE account=? AND id=?").run(
          action.expires,
          user.id,
          action.tripId,
        );
      } else if (action.action === "status") {
        db.prepare("UPDATE trips SET done=? WHERE account=? AND id=?").run(
          Number(action.done),
          user.id,
          action.tripId,
        );
      } else if (action.action === "delete") {
        if (row.organizer) detach(row.room);
        db.prepare("DELETE FROM trips WHERE account=? AND id=?").run(
          user.id,
          action.tripId,
        );
      } else {
        if (!row.organizer)
          throw new StoreError(
            403,
            "Only the organizer can manage invitations.",
          );
        if (action.action === "invite") token = issueInvite(row);
        if (action.action === "revoke")
          db.prepare("DELETE FROM invitations WHERE room=?").run(row.room);
      }
    }
    return { ...workspace(user), ...(token ? { token } : {}) };
  });
}
