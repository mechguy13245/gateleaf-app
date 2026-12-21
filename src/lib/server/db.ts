import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { AsyncLocalStorage } from "node:async_hooks";
import { Pool, type PoolClient } from "pg";
import { postgresConnectionOptions } from "./postgres-config";

export class StoreError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

function encryptionKey(directory: string) {
  const keyPath = join(directory, "local.key");
  const configured = process.env.GATELEAF_ENCRYPTION_KEY;
  if (configured == null && !existsSync(keyPath)) {
    // Only generate a local key on first launch. Never silently rekey an existing database.
    if (existsSync(join(directory, "gateleaf.sqlite"))) {
      throw new Error("Gateleaf data key unavailable");
    }
    writeFileSync(keyPath, randomBytes(32).toString("base64"), {
      flag: "wx",
      mode: 0o600,
    });
  }
  const encoded = configured ?? readFileSync(keyPath, "utf8").trim();
  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32 || key.toString("base64") !== encoded) {
    throw new Error("Expected a base64-encoded 32-byte Gateleaf key");
  }
  return key;
}

function initialize() {
  const directory =
    process.env.GATELEAF_DATA_DIR || join(homedir(), ".gateleaf");
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const key = encryptionKey(directory);
  const path = join(directory, "gateleaf.sqlite");
  const db = new DatabaseSync(path);
  chmodSync(path, 0o600);
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;
    PRAGMA secure_delete = ON;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      login TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      salt TEXT NOT NULL,
      verifier TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS google_identities (
      account TEXT PRIMARY KEY REFERENCES users ON DELETE CASCADE,
      identity TEXT UNIQUE NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS recovery (
      account TEXT PRIMARY KEY REFERENCES users ON DELETE CASCADE,
      code TEXT UNIQUE NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sessions (
      digest TEXT PRIMARY KEY,
      account TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
      expires INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS trips (
      account TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
      id TEXT NOT NULL,
      room TEXT NOT NULL,
      organizer INTEGER NOT NULL CHECK(organizer IN (0,1)),
      done INTEGER NOT NULL DEFAULT 0 CHECK(done IN (0,1)),
      version INTEGER NOT NULL,
      data TEXT NOT NULL,
      modified INTEGER NOT NULL,
      expires INTEGER NOT NULL,
      PRIMARY KEY(account,id),
      UNIQUE(room, account)
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS one_organizer ON trips(room) WHERE organizer=1;
    CREATE TABLE IF NOT EXISTS invitations (
      digest TEXT PRIMARY KEY,
      room TEXT UNIQUE NOT NULL,
      account TEXT NOT NULL,
      title TEXT NOT NULL,
      expires INTEGER NOT NULL,
      FOREIGN KEY(room, account) REFERENCES trips(room, account) ON DELETE CASCADE
    ) STRICT;
    CREATE TABLE IF NOT EXISTS limits (
      bucket TEXT PRIMARY KEY,
      attempts INTEGER NOT NULL,
      expires INTEGER NOT NULL
    ) STRICT;
  `);
  // Read-only plan links (shares.ts). Deleting or expiring the trip removes them.
  db.exec(`
    CREATE TABLE IF NOT EXISTS plan_shares (
      digest TEXT PRIMARY KEY,
      account TEXT NOT NULL,
      trip TEXT NOT NULL,
      token TEXT NOT NULL,
      data TEXT NOT NULL,
      updated INTEGER NOT NULL,
      expires INTEGER NOT NULL,
      UNIQUE(account, trip),
      FOREIGN KEY(account, trip) REFERENCES trips(account, id) ON DELETE CASCADE
    ) STRICT;
    CREATE INDEX IF NOT EXISTS plan_shares_expiry ON plan_shares(expires);
  `);
  // A key mismatch must not create duplicate accounts or overwrite existing ciphertext.
  const keyCheck = createHmac("sha256", key)
    .update("gateleaf key check v1")
    .digest("hex");
  db.exec(
    "CREATE TABLE IF NOT EXISTS key_check (id INTEGER PRIMARY KEY, check_value TEXT NOT NULL) STRICT",
  );
  db.prepare("INSERT OR IGNORE INTO key_check VALUES (1,?)").run(keyCheck);
  if (
    db.prepare("SELECT check_value FROM key_check WHERE id=1").get()
      ?.check_value !== keyCheck
  ) {
    db.close();
    throw new Error("Gateleaf encryption key does not match this database");
  }
  addSharingAndRetention(db);
  return { db, key };
}

// GL-041/GL-042, matching supabase/migrations/202612190041. `shared` is the
// organizer's switch for showing trip details to the group; groups formed
// before it existed were promised status-only sharing, so they start off.
// `kept` protects a Keep longer date; NULL marks a row saved under the
// earlier 30-day rule, which trips.ts upgrades without shortening.
// `invitations.disclosed` marks links issued with the sharing disclosure.
function addSharingAndRetention(db: DatabaseSync) {
  const columns = (table = "trips") =>
    new Set(
      db
        .prepare("PRAGMA table_info(" + table + ")")
        .all()
        .map((column) => String(column.name)),
    );
  const done = () =>
    columns().has("shared") &&
    columns().has("kept") &&
    columns("invitations").has("disclosed");
  if (done()) return;
  db.exec("BEGIN IMMEDIATE");
  try {
    if (!columns("invitations").has("disclosed"))
      db.exec(
        "ALTER TABLE invitations ADD COLUMN disclosed INTEGER NOT NULL DEFAULT 0",
      );
    const existing = columns();
    if (!existing.has("shared")) {
      db.exec(
        "ALTER TABLE trips ADD COLUMN shared INTEGER NOT NULL DEFAULT 1 CHECK(shared IN (0,1))",
      );
      db.exec(
        "UPDATE trips SET shared=0 WHERE organizer=1 AND (room IN (SELECT room FROM trips WHERE organizer=0) OR room IN (SELECT room FROM invitations))",
      );
    }
    if (!existing.has("kept"))
      db.exec("ALTER TABLE trips ADD COLUMN kept INTEGER");
    db.exec("COMMIT");
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}

// Lazy initialization also keeps the build process out of personal data directories.
let storage: ReturnType<typeof initialize> | undefined;
export function storageMode(): "postgres" | "sqlite" {
  if (process.env.GATELEAF_DATABASE_URL) {
    if (!process.env.GATELEAF_ENCRYPTION_KEY)
      throw new Error("Hosted Gateleaf requires its encryption key");
    return "postgres";
  }
  if (process.env.VERCEL) throw new Error("Hosted Gateleaf requires Postgres");
  return "sqlite";
}
function current() {
  if (storageMode() !== "sqlite")
    throw new Error("Local SQLite is unavailable in hosted mode");
  return (storage ??= initialize());
}
let remoteKey: Buffer | undefined;
function key() {
  if (storageMode() === "sqlite") return current().key;
  if (!remoteKey) {
    const encoded = process.env.GATELEAF_ENCRYPTION_KEY!;
    remoteKey = Buffer.from(encoded, "base64");
    if (remoteKey.length !== 32 || remoteKey.toString("base64") !== encoded) {
      remoteKey = undefined;
      throw new Error("Expected a base64-encoded 32-byte Gateleaf key");
    }
  }
  return remoteKey;
}
export function database() {
  return current().db;
}

export function digest(purpose: string, value: string) {
  return createHmac("sha256", key())
    .update(purpose)
    .update("\0")
    .update(value)
    .digest("hex");
}

export function encrypt(context: string, value: string) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), nonce);
  cipher.setAAD(Buffer.from(context));
  const ciphertext = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final(),
  ]);
  return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString(
    "base64",
  );
}

export function decrypt(context: string, value: string) {
  const data = Buffer.from(value, "base64");
  const cipher = createDecipheriv("aes-256-gcm", key(), data.subarray(0, 12));
  cipher.setAAD(Buffer.from(context));
  cipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([
    cipher.update(data.subarray(28)),
    cipher.final(),
  ]).toString("utf8");
}

export type Row = Record<string, string | number | bigint | boolean | null>;
type Params = (string | number | bigint | boolean | null)[];
export interface StoreDatabase {
  prepare(sql: string): {
    get(...params: Params): Promise<Row | undefined>;
    all(...params: Params): Promise<Row[]>;
    run(...params: Params): Promise<{ changes: number }>;
  };
  exec(sql: string): Promise<void>;
}

const context = new AsyncLocalStorage<StoreDatabase>();
let localQueue: Promise<void> = Promise.resolve();
let pool: Pool | undefined;
let ready: Promise<void> | undefined;

// SQL is internal, fixed application text. Table qualification prevents search
// path changes or pooled connections from reaching another app's tables.
function postgresSql(sql: string) {
  let index = 0;
  let result = sql
    .replace(/\?/g, () => "$" + ++index)
    .replace(
      /\b(FROM|JOIN|UPDATE|INTO|TABLE)\s+(users|google_identities|recovery|sessions|trips|invitations|limits|metrics|key_check|plan_shares)\b/gi,
      (_, keyword: string, table: string) => keyword + " gateleaf." + table,
    )
    .replace(/\browid\b/g, "created_order")
    .replace(/MAX\(expires,([^)]*)\)/g, "GREATEST(expires,$1)");
  if (/INSERT OR IGNORE/i.test(result)) {
    result =
      result.replace(/INSERT OR IGNORE/i, "INSERT") + " ON CONFLICT DO NOTHING";
  }
  return result;
}
function normalize(rows: Record<string, unknown>[]): Row[] {
  return rows.map(
    (row) =>
      Object.fromEntries(
        Object.entries(row).map(([name, value]) => {
          if (
            ["expires", "modified", "created_order", "n", "kept"].includes(
              name,
            ) &&
            typeof value === "string"
          ) {
            const number = Number(value);
            if (!Number.isSafeInteger(number))
              throw new Error("Invalid database integer");
            return [name, number];
          }
          return [name, value];
        }),
      ) as Row,
  );
}
function postgres(client: PoolClient): StoreDatabase {
  return {
    prepare(sql) {
      const query = async (params: Params) =>
        client.query(postgresSql(sql), params);
      return {
        async get(...params) {
          return normalize((await query(params)).rows)[0];
        },
        async all(...params) {
          return normalize((await query(params)).rows);
        },
        async run(...params) {
          return { changes: (await query(params)).rowCount ?? 0 };
        },
      };
    },
    async exec(sql) {
      await client.query(postgresSql(sql));
    },
  };
}
function local(db: DatabaseSync): StoreDatabase {
  return {
    prepare(sql) {
      const statement = db.prepare(sql);
      const values = (params: Params) =>
        params.map((value) =>
          typeof value === "boolean" ? Number(value) : value,
        ) as SQLInputValue[];
      return {
        async get(...params) {
          return statement.get(...values(params)) as Row | undefined;
        },
        async all(...params) {
          return statement.all(...values(params)) as Row[];
        },
        async run(...params) {
          return { changes: Number(statement.run(...values(params)).changes) };
        },
      };
    },
    async exec(sql) {
      db.exec(sql);
    },
  };
}
function remotePool() {
  if (pool) return pool;
  key();
  pool = new Pool({
    ...postgresConnectionOptions(
      process.env.GATELEAF_DATABASE_URL!,
      process.env.GATELEAF_DATABASE_SSL_CA,
    ),
    max: 3,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 10_000,
    statement_timeout: 15_000,
    application_name: "gateleaf",
    allowExitOnIdle: true,
  });
  pool.on("error", () => {
    /* Request failures use a sanitized response; no connection strings in logs. */
  });
  return pool;
}
async function initializeRemote() {
  const client = await remotePool().connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(1734440342, 1)");
    const role = await client.query(
      "SELECT current_user AS name, rolsuper, rolbypassrls FROM pg_roles WHERE rolname=current_user",
    );
    if (
      role.rows[0]?.name !== "gateleaf_app" ||
      role.rows[0]?.rolsuper ||
      role.rows[0]?.rolbypassrls
    )
      throw new Error("Gateleaf requires its restricted database role");
    const expected = createHmac("sha256", key())
      .update("gateleaf key check v1")
      .digest("hex");
    await client.query(
      "INSERT INTO gateleaf.key_check (id,check_value) VALUES (1,$1) ON CONFLICT DO NOTHING",
      [expected],
    );
    const actual = await client.query(
      "SELECT check_value FROM gateleaf.key_check WHERE id=1",
    );
    if (actual.rows[0]?.check_value !== expected)
      throw new Error("Gateleaf encryption key does not match this database");
    // Fail closed rather than run against a schema without the columns this
    // release reads (GL-041/GL-042).
    const migration = await client.query(
      "SELECT 1 FROM gateleaf.schema_migrations WHERE version=$1",
      ["202612190041_gateleaf_shared_trips_retention"],
    );
    if (!migration.rowCount)
      throw new Error("Apply the Gateleaf sharing and retention migration");
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

// Every operation outside an explicit transaction gets its own transaction.
// AsyncLocalStorage keeps nested operations on the same connection. A single
// Gateleaf-only advisory lock preserves the local store's serialized mutation
// semantics across serverless instances, including cancellation and recovery.
export function store(): StoreDatabase {
  const active = context.getStore();
  if (active) return active;
  return {
    prepare(sql) {
      return {
        get: (...params) => transaction((db) => db.prepare(sql).get(...params)),
        all: (...params) => transaction((db) => db.prepare(sql).all(...params)),
        run: (...params) => transaction((db) => db.prepare(sql).run(...params)),
      };
    },
    exec: (sql) => transaction((db) => db.exec(sql)),
  };
}
export async function transaction<T>(
  apply: (db: StoreDatabase) => Promise<T> | T,
): Promise<T> {
  const active = context.getStore();
  if (active) return apply(active);
  if (storageMode() === "postgres") {
    await (ready ??= initializeRemote().catch((error) => {
      ready = undefined;
      throw error;
    }));
    const client = await remotePool().connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(1734440342, 1)");
      const adapter = postgres(client);
      const result = await context.run(adapter, () => apply(adapter));
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }
  const previous = localQueue;
  let release!: () => void;
  localQueue = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  let db: DatabaseSync | undefined;
  try {
    db = database();
    db.exec("BEGIN IMMEDIATE");
    const adapter = local(db);
    const result = await context.run(adapter, () => apply(adapter));
    db.exec("COMMIT");
    return result;
  } catch (error) {
    if (db?.isTransaction) db.exec("ROLLBACK");
    throw error;
  } finally {
    release();
  }
}

export async function rateLimit(key: string, max: number, periodMs: number) {
  // Keep the rejected attempt durable too; do not throw inside the transaction.
  const attempts = await transaction(async (db) => {
    const now = Date.now();
    await db.prepare("DELETE FROM limits WHERE expires <= ?").run(now);
    const row = await db
      .prepare(
        `
      INSERT INTO limits VALUES (?, 1, ?)
      ON CONFLICT(bucket) DO UPDATE SET attempts=limits.attempts+1 RETURNING attempts
    `,
      )
      .get(digest("limit", key), now + periodMs);
    return Number(row?.attempts);
  });
  if (attempts > max)
    throw new StoreError(
      429,
      "Too many requests. Please wait a few minutes and try again.",
    );
}

export async function closeStorage() {
  await localQueue;
  if (pool) await pool.end();
  pool = undefined;
  ready = undefined;
  remoteKey = undefined;
}
