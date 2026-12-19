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
import { DatabaseSync } from "node:sqlite";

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
  return { db, key };
}

// Lazy initialization also keeps the build process out of personal data directories.
let storage: ReturnType<typeof initialize> | undefined;
function current() {
  return (storage ??= initialize());
}
export function database() {
  return current().db;
}

export function digest(purpose: string, value: string) {
  return createHmac("sha256", current().key)
    .update(purpose)
    .update("\0")
    .update(value)
    .digest("hex");
}

export function encrypt(context: string, value: string) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", current().key, nonce);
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
  const cipher = createDecipheriv(
    "aes-256-gcm",
    current().key,
    data.subarray(0, 12),
  );
  cipher.setAAD(Buffer.from(context));
  cipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([
    cipher.update(data.subarray(28)),
    cipher.final(),
  ]).toString("utf8");
}

// All transaction callbacks must be synchronous. The immediate lock serializes
// checking the expected revision and committing the corresponding replacement.
export function transaction<T>(apply: (db: DatabaseSync) => T) {
  const db = database();
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = apply(db);
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function rateLimit(key: string, max: number, periodMs: number) {
  const now = Date.now();
  const db = database();
  db.prepare("DELETE FROM limits WHERE expires <= ?").run(now);
  const row = db
    .prepare(
      `
    INSERT INTO limits VALUES (?, 1, ?)
    ON CONFLICT(bucket) DO UPDATE SET attempts=attempts+1 RETURNING attempts
  `,
    )
    .get(digest("limit", key), now + periodMs);
  if (Number(row?.attempts) > max) {
    throw new StoreError(
      429,
      "Too many requests. Please wait a few minutes and try again.",
    );
  }
}
