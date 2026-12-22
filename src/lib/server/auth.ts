import { randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import {
  store,
  decrypt,
  digest,
  encrypt,
  rateLimit,
  StoreError,
  transaction,
} from "./db";
export type User = {
  id: string;
  username: string;
  provider?: "google";
};
type Credentials = {
  id: string;
  name: string;
  salt: string;
  verifier: string;
};
export const GATELEAF_APP_ORIGIN = "https://app.gateleaf.org";

const sessionSeconds = 7 * 24 * 60 * 60;
const googleFlowMs = 10 * 60000;
const googleEraseMs = 10 * 60000;
const signInError = "Check your username and password.";
const tokenPattern = /^[a-zA-Z0-9_-]{43}$/;
export function expectedOrigin(req: Request): string | null {
  const configured = process.env.GATELEAF_ORIGIN;
  const url = new URL(req.url);
  // Keep existing links and sessions working on the configured deployment host.
  if (url.origin === GATELEAF_APP_ORIGIN) return GATELEAF_APP_ORIGIN;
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
export function sessionDigest(req: Request) {
  const prefix = cookieName(req) + "=";
  const token = req.headers
    .get("cookie")
    ?.split(";")
    .map((v) => v.trim())
    .find((v) => v.startsWith(prefix))
    ?.slice(prefix.length);
  return token && tokenPattern.test(token) ? digest("session", token) : null;
}
export async function currentUser(req: Request): Promise<User | null> {
  const id = sessionDigest(req);
  if (!id) return null;
  const row = (await store()
    .prepare(
      `
    SELECT users.id, users.name, google_identities.account IS NOT NULL AS google
    FROM users JOIN sessions ON users.id=sessions.account
    LEFT JOIN google_identities ON users.id=google_identities.account
    WHERE sessions.digest=? AND sessions.expires>?
  `,
    )
    .get(id, Date.now())) as
    | {
        id: string;
        name: string;
        google: number;
      }
    | undefined;
  if (!row) return null;
  const user: User = {
    id: row.id,
    username: decrypt("user/" + row.id, row.name),
  };
  if (row.google) user.provider = "google";
  return user;
}
export async function requireUser(req: Request): Promise<User> {
  const user = await currentUser(req);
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
export async function signOut(req: Request) {
  const old = sessionDigest(req);
  if (old)
    await store().prepare("DELETE FROM sessions WHERE digest=?").run(old);
  return sessionCookie(req, "");
}
// Both sign-in paths rotate only this browser's Gateleaf session, inside
// the same transaction as the account lookup or creation.
async function startSession(req: Request, user: User) {
  await signOut(req);
  const token = randomBytes(32).toString("base64url");
  await store()
    .prepare("INSERT INTO sessions VALUES (?,?,?)")
    .run(digest("session", token), user.id, Date.now() + sessionSeconds * 1000);
  return { user, cookie: sessionCookie(req, token) };
}
// A zero-use marker in the expiring limits table is also cleared by archive
// and local restore. No state, PKCE verifier or provider token is stored in the database.
export async function rememberGoogleFlow(
  state: string,
  expires: number,
  phase = "callback",
) {
  const now = Date.now();
  if (
    !tokenPattern.test(state) ||
    !Number.isSafeInteger(expires) ||
    expires <= now ||
    expires > now + googleFlowMs
  ) {
    throw new StoreError(400, "Start Google sign-in again.");
  }
  await store()
    .prepare("INSERT INTO limits (bucket,attempts,expires) VALUES (?,0,?)")
    .run(digest("google-flow/" + phase, state), expires);
}
export async function consumeGoogleFlow(
  state: string,
  phase = "callback",
): Promise<boolean> {
  if (!tokenPattern.test(state)) return false;
  const row = await store()
    .prepare("DELETE FROM limits WHERE bucket=? RETURNING expires")
    .get(digest("google-flow/" + phase, state));
  return Number(row?.expires) > Date.now();
}
export async function googleFlowActive(
  state: string,
  phase: string,
): Promise<boolean> {
  const row = await store()
    .prepare("SELECT expires FROM limits WHERE bucket=?")
    .get(digest("google-flow/" + phase, state));
  return Number(row?.expires) > Date.now();
}
export async function cancelGoogleFlow(state: string): Promise<boolean> {
  return await transaction(async (db) => {
    if (await googleFlowActive(state, "finished")) return false;
    await db
      .prepare(
        `INSERT INTO limits (bucket,attempts,expires) VALUES (?,0,?)
      ON CONFLICT(bucket) DO UPDATE SET expires=excluded.expires`,
      )
      .run(digest("google-flow/cancelled", state), Date.now() + googleFlowMs);
    await consumeGoogleFlow(state);
    await consumeGoogleFlow(state, "complete");
    return true;
  });
}
// The server callback supplies the verified Supabase origin and account UUID.
// Never match accounts by email, an alias, or the current browser session.
export async function signInGoogle(
  req: Request,
  issuer: string,
  subject: string,
  expectedAccount?: string,
  flow?: string,
) {
  if (
    URL.parse(issuer)?.origin !== issuer ||
    !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(subject)
  ) {
    throw new StoreError(400, "Start Google sign-in again.");
  }
  const identity = digest(
    "supabase-google",
    issuer + "\0" + subject.toLowerCase(),
  );
  return await transaction(async (db) => {
    if (
      flow &&
      ((await googleFlowActive(flow, "cancelled")) ||
        !(await consumeGoogleFlow(flow, "complete")))
    )
      throw new StoreError(
        400,
        "Google sign-in expired or was cancelled. Please start again.",
      );
    const finish = async (user: User) => {
      const session = await startSession(req, user);
      if (flow)
        await rememberGoogleFlow(flow, Date.now() + googleFlowMs, "finished");
      return session;
    };
    const row = (await db
      .prepare(
        "SELECT id, name FROM users JOIN google_identities ON account=id WHERE identity=?",
      )
      .get(identity)) as
      | {
          id: string;
          name: string;
        }
      | undefined;
    if (expectedAccount && row?.id !== expectedAccount)
      throw new StoreError(
        409,
        "Choose the Google account already signed in to Gateleaf.",
      );
    if (row) {
      return finish({
        id: row.id,
        username: decrypt("user/" + row.id, row.name),
        provider: "google",
      });
    }
    // '+' cannot appear in a local username. The existing NOT NULL credential
    // columns stay empty and are excluded from password and recovery lookups.
    const id = randomUUID();
    const username = "Traveler+" + randomBytes(9).toString("base64url");
    await db
      .prepare(
        "INSERT INTO users (id,login,name,salt,verifier) VALUES (?,?,?,'','')",
      )
      .run(
        id,
        digest("login", username.toLowerCase()),
        encrypt("user/" + id, username),
      );
    await db
      .prepare("INSERT INTO google_identities (account,identity) VALUES (?,?)")
      .run(id, identity);
    return finish({ id, username, provider: "google" });
  });
}
export async function requireRecentGoogleSignIn(req: Request, user: User) {
  const session = await store()
    .prepare("SELECT expires FROM sessions WHERE digest=? AND account=?")
    .get(sessionDigest(req), user.id);
  // Sessions have a fixed lifetime. Activity and sign-ins on other devices
  // cannot move the authentication time for the session requesting deletion.
  const issued = Number(session?.expires) - sessionSeconds * 1000;
  const now = Date.now();
  if (
    user.provider !== "google" ||
    !(issued > now - googleEraseMs && issued <= now)
  ) {
    throw new StoreError(
      403,
      "Sign in with Google again before deleting your Gateleaf account.",
    );
  }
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
  // The global admission budget applies across hosted instances too.
  await rateLimit("sign-in", 80, 60000);
  await rateLimit("sign-in/" + login, 10, 5 * 60000);
  const previous = (await store()
    .prepare("SELECT * FROM users WHERE login=? AND verifier<>''")
    .get(login)) as Credentials | undefined;
  const salt = previous?.salt ?? randomBytes(16).toString("hex");
  const candidate = await derive(input.password, salt);
  const valid =
    previous &&
    timingSafeEqual(candidate, Buffer.from(previous.verifier, "hex"));
  return await transaction(async (db) => {
    let user: User;
    if (input.action === "register") {
      const id = randomUUID();
      const inserted = await db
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
        !(await db
          .prepare("SELECT 1 FROM users WHERE id=? AND verifier=?")
          .get(previous.id, previous.verifier))
      ) {
        throw new StoreError(401, signInError);
      }
      user = {
        id: previous.id,
        username: decrypt("user/" + previous.id, previous.name),
      };
    }
    return await startSession(req, user);
  });
}
export async function verifyPassword(
  req: Request,
  user: User,
  password: string,
) {
  await rateLimit("verify/" + user.id, 5, 5 * 60000);
  const row = (await store()
    .prepare("SELECT salt, verifier FROM users WHERE id=? AND verifier<>''")
    .get(user.id)) as Credentials | undefined;
  if (!row)
    throw new StoreError(403, "This account does not use a Gateleaf password.");
  const candidate = await derive(password, row.salt);
  if (
    (await requireUser(req)).id !== user.id ||
    !timingSafeEqual(candidate, Buffer.from(row.verifier, "hex"))
  ) {
    throw new StoreError(403, "Check your password and try again.");
  }
}
// A traveler can generate a replacement after re-authenticating. Only the
// verifier is durable. Treat the displayed code like the password itself.
export async function issueRecoveryCode(account: string) {
  const code = randomBytes(20).toString("hex").match(/.{5}/g)!.join("-");
  const result = await store()
    .prepare(
      `INSERT INTO recovery(account,code)
       SELECT id, ? FROM users WHERE id=? AND verifier<>''
       ON CONFLICT(account) DO UPDATE SET code=excluded.code`,
    )
    .run(digest("recovery", code), account);
  if (!result.changes)
    throw new StoreError(403, "This account does not use a Gateleaf password.");
  return code;
}
export async function resetPassword(input: {
  username: string;
  password: string;
  code: string;
}) {
  const login = digest("login", input.username.trim().toLowerCase());
  await rateLimit("recovery", 40, 60000);
  await rateLimit("recovery/" + login, 5, 5 * 60000);
  if (input.password.length < 10 || input.password.length > 128)
    throw new StoreError(400, "Use a password with 10–128 characters.");
  const code = digest("recovery", input.code.trim().toLowerCase());
  const salt = randomBytes(16).toString("hex");
  const verifier = (await derive(input.password, salt)).toString("hex");
  return await transaction(async (db) => {
    const row = await db
      .prepare(
        `SELECT id FROM users JOIN recovery ON account=id
      WHERE login=? AND code=? AND verifier<>''`,
      )
      .get(login, code);
    if (!row)
      throw new StoreError(400, "Check your username and recovery code.");
    const account = String(row.id);
    await db
      .prepare("UPDATE users SET salt=?, verifier=? WHERE id=?")
      .run(salt, verifier, account);
    await db.prepare("DELETE FROM sessions WHERE account=?").run(account);
    await db.prepare("DELETE FROM invitations WHERE account=?").run(account);
    return await issueRecoveryCode(account);
  });
}
