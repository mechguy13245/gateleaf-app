import { randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import {
  database,
  decrypt,
  digest,
  encrypt,
  rateLimit,
  StoreError,
  transaction,
} from "./db";

export type User = { id: string; username: string };
type Credentials = { id: string; name: string; salt: string; verifier: string };

const sessionSeconds = 7 * 24 * 60 * 60;
const signInError = "Check your username and password.";
const tokenPattern = /^[a-zA-Z0-9_-]{43}$/;

function expectedOrigin(req: Request): string | null {
  const configured = process.env.GATELEAF_ORIGIN;
  const url = new URL(req.url);
  // Next can normalize a local URL to localhost. The incoming Host preserves the
  // address used by the browser. Neither forwarded-host nor forwarded-proto is trusted.
  const origin = new URL(
    configured || url.protocol + "//" + (req.headers.get("host") ?? url.host),
  );
  if (
    origin.protocol !== "https:" &&
    !["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname)
  ) {
    return null;
  }
  return origin.origin;
}

export function sameOrigin(req: Request): boolean {
  const site = req.headers.get("sec-fetch-site");
  const origin = req.headers.get("origin");
  return (
    (!site || site === "same-origin") &&
    !!origin &&
    origin === expectedOrigin(req)
  );
}

function cookieName(req: Request) {
  return expectedOrigin(req)?.startsWith("https:")
    ? "__Host-gateleaf"
    : "gateleaf";
}

function sessionCookie(req: Request, token: string) {
  const name = cookieName(req);
  return (
    name +
    "=" +
    token +
    "; HttpOnly; Path=/; SameSite=Strict; Max-Age=" +
    (token ? sessionSeconds : 0) +
    (name.startsWith("__Host-") ? "; Secure" : "")
  );
}

function sessionDigest(req: Request) {
  const prefix = cookieName(req) + "=";
  const token = req.headers
    .get("cookie")
    ?.split(";")
    .map((v) => v.trim())
    .find((v) => v.startsWith(prefix))
    ?.slice(prefix.length);
  return token && tokenPattern.test(token) ? digest("session", token) : null;
}

export function currentUser(req: Request): User | null {
  const id = sessionDigest(req);
  if (!id) return null;
  const row = database()
    .prepare(
      `
    SELECT users.id, users.name FROM users JOIN sessions ON users.id=sessions.account
    WHERE sessions.digest=? AND sessions.expires>?
  `,
    )
    .get(id, Date.now()) as { id: string; name: string } | undefined;
  return row
    ? { id: row.id, username: decrypt("user/" + row.id, row.name) }
    : null;
}

export function requireUser(req: Request): User {
  const user = currentUser(req);
  if (!user) throw new StoreError(401, "Sign in to open your paperwork.");
  // Cookies are shared between tabs. A tab displaying account A must not
  // accidentally store its form in account B after a switch in another tab.
  const expected = req.headers.get("X-Gateleaf-User");
  if (expected !== null && expected !== encodeURIComponent(user.username)) {
    throw new StoreError(
      409,
      "The active account changed. Refresh Gateleaf before continuing.",
    );
  }
  return user;
}

function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(
      password,
      salt,
      32,
      { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (error, key) => (error ? reject(error) : resolve(key)),
    );
  });
}

export function signOut(req: Request) {
  const old = sessionDigest(req);
  if (old) database().prepare("DELETE FROM sessions WHERE digest=?").run(old);
  return sessionCookie(req, "");
}

export async function authenticate(
  req: Request,
  input: {
    action: "register" | "login";
    username: string;
    password: string;
  },
) {
  const username = input.username.trim();
  if (!/^[A-Za-z0-9_.-]{3,40}$/.test(username)) {
    throw new StoreError(
      400,
      "Use 3–40 letters, numbers, underscores, hyphens or periods for your username.",
    );
  }
  if (input.password.length < 10 || input.password.length > 128) {
    throw new StoreError(400, "Use a password with 10–128 characters.");
  }
  const login = digest("login", username.toLowerCase());
  // A global admission limit also bounds concurrent password work on this single-node service.
  rateLimit("sign-in", 80, 60_000);
  rateLimit("sign-in/" + login, 10, 5 * 60_000);
  const previous = database()
    .prepare("SELECT * FROM users WHERE login=?")
    .get(login) as Credentials | undefined;
  const salt = previous?.salt ?? randomBytes(16).toString("hex");
  const candidate = await derive(input.password, salt);
  const valid =
    previous &&
    timingSafeEqual(candidate, Buffer.from(previous.verifier, "hex"));
  return transaction((db) => {
    let user: User;
    if (input.action === "register") {
      const id = randomUUID();
      const inserted = db
        .prepare("INSERT OR IGNORE INTO users VALUES (?,?,?,?,?)")
        .run(
          id,
          login,
          encrypt("user/" + id, username),
          salt,
          candidate.toString("hex"),
        );
      if (!inserted.changes)
        throw new StoreError(409, "That username is unavailable.");
      user = { id, username };
    } else {
      if (
        !valid ||
        !db
          .prepare("SELECT 1 FROM users WHERE id=? AND verifier=?")
          .get(previous.id, previous.verifier)
      ) {
        throw new StoreError(401, signInError);
      }
      user = {
        id: previous.id,
        username: decrypt("user/" + previous.id, previous.name),
      };
    }
    signOut(req);
    const token = randomBytes(32).toString("base64url");
    db.prepare("INSERT INTO sessions VALUES (?,?,?)").run(
      digest("session", token),
      user.id,
      Date.now() + sessionSeconds * 1000,
    );
    return { user, cookie: sessionCookie(req, token) };
  });
}

export async function verifyPassword(
  req: Request,
  user: User,
  password: string,
) {
  rateLimit("verify/" + user.id, 5, 5 * 60_000);
  const row = database()
    .prepare("SELECT salt, verifier FROM users WHERE id=?")
    .get(user.id) as Credentials;
  const candidate = await derive(password, row.salt);
  if (
    requireUser(req).id !== user.id ||
    !timingSafeEqual(candidate, Buffer.from(row.verifier, "hex"))
  ) {
    throw new StoreError(403, "Check your password and try again.");
  }
}

// A traveler can generate a replacement after re-authenticating. Only the
// verifier is durable. Treat the displayed code like the password itself.
export function issueRecoveryCode(account: string) {
  const code = randomBytes(20).toString("hex").match(/.{5}/g)!.join("-");
  database()
    .prepare(
      `INSERT INTO recovery(account,code) VALUES(?,?)
       ON CONFLICT(account) DO UPDATE SET code=excluded.code`,
    )
    .run(account, digest("recovery", code));
  return code;
}

export async function resetPassword(input: {
  username: string;
  password: string;
  code: string;
}) {
  const login = digest("login", input.username.trim().toLowerCase());
  rateLimit("recovery", 40, 60_000);
  rateLimit("recovery/" + login, 5, 5 * 60_000);
  if (input.password.length < 10 || input.password.length > 128)
    throw new StoreError(400, "Use a password with 10–128 characters.");
  const code = digest("recovery", input.code.trim().toLowerCase());
  const salt = randomBytes(16).toString("hex");
  const verifier = (await derive(input.password, salt)).toString("hex");
  return transaction((db) => {
    const row = db
      .prepare(
        `SELECT id FROM users JOIN recovery ON account=id
      WHERE login=? AND code=?`,
      )
      .get(login, code);
    if (!row)
      throw new StoreError(400, "Check your username and recovery code.");
    const account = String(row.id);
    db.prepare("UPDATE users SET salt=?, verifier=? WHERE id=?").run(
      salt,
      verifier,
      account,
    );
    db.prepare("DELETE FROM sessions WHERE account=?").run(account);
    db.prepare("DELETE FROM invitations WHERE account=?").run(account);
    return issueRecoveryCode(account);
  });
}
