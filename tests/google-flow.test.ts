import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import {
  authenticate,
  currentUser,
  signInGoogle,
} from "../src/lib/server/auth";
import { database } from "../src/lib/server/db";
import {
  startGoogle,
  callbackGoogle,
  completeGoogle,
  cancelGoogle,
} from "../src/lib/server/google";
const directory = mkdtempSync(join(tmpdir(), "gateleaf-google-flow-"));
process.env.GATELEAF_DATA_DIR = directory;
delete process.env.GATELEAF_ENCRYPTION_KEY;
process.env.GATELEAF_GOOGLE_ENABLED = "1";
process.env.GATELEAF_ORIGIN = "https://gateleaf.example";
process.env.SUPABASE_URL = "https://auth.example";
process.env.SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";
const origin = process.env.GATELEAF_ORIGIN;
const issuer = process.env.SUPABASE_URL;
const fetchOriginal = globalThis.fetch;
let subject = randomUUID();
let provider = "google";
let failUser = false;
let holdToken: (() => Promise<void>) | undefined;
const requests: Array<{
  path: string;
  body?: Record<string, unknown>;
}> = [];
globalThis.fetch = async (input, init) => {
  const url = new URL(String(input));
  assert.equal(url.origin, issuer);
  assert.equal(new Headers(init?.headers).get("apikey"), "sb_publishable_test");
  assert.equal(init?.redirect, "error");
  const body =
    typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
  requests.push({ path: url.pathname + url.search, body });
  const user = {
    id: subject,
    aud: "authenticated",
    role: "authenticated",
    app_metadata: { provider },
    user_metadata: {},
    created_at: "2026-12-19T00:00:00Z",
    identities: [{ id: subject, user_id: subject, provider }],
    is_anonymous: false,
  };
  if (url.pathname === "/auth/v1/token") {
    await holdToken?.();
    return Response.json({
      access_token: "synthetic-access",
      refresh_token: "synthetic-refresh",
      token_type: "bearer",
      expires_in: 3600,
      user,
    });
  }
  if (url.pathname === "/auth/v1/user")
    return failUser
      ? Response.json({ msg: "invalid" }, { status: 401 })
      : Response.json(user);
  if (url.pathname === "/auth/v1/logout") {
    assert.equal(url.searchParams.get("scope"), "local");
    return new Response(null, { status: 204 });
  }
  throw Error("Unexpected auth request");
};
after(() => {
  globalThis.fetch = fetchOriginal;
  database().close();
  rmSync(directory, { recursive: true, force: true });
});
function request(
  path: string,
  cookie = "",
  post = true,
  user?: string,
  body?: unknown,
) {
  return new Request(origin + path, {
    method: post ? "POST" : "GET",
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: {
      ...(post
        ? {
            origin,
            "content-type": "application/json",
            "sec-fetch-site": "same-origin",
          }
        : { "sec-fetch-site": "cross-site" }),
      cookie,
      ...(user ? { "X-Gateleaf-User": encodeURIComponent(user) } : {}),
    },
  });
}
function cookies(response: Response) {
  const values = new Map<string, string>();
  for (const cookie of response.headers.getSetCookie()) {
    const pair = cookie.split(";")[0];
    values.set(pair.split("=")[0], pair);
  }
  return [...values.values()].join("; ");
}
async function start(previous = "", username?: string) {
  const response = await startGoogle(
    request("/auth/google", previous, true, username),
  );
  assert.equal(response.status, 200, await response.clone().text());
  const body = await response.json();
  const url = new URL(body.url);
  assert.equal(url.origin, issuer);
  assert.equal(url.searchParams.get("provider"), "google");
  assert.equal(
    url.searchParams.get("redirect_to"),
    origin + "/auth/gateleaf/callback",
  );
  assert.equal(url.searchParams.get("code_challenge_method"), "s256");
  assert.match(url.searchParams.get("code_challenge")!, /^[\w-]{43}$/);
  assert.ok(!url.searchParams.has("skip_http_redirect"));
  assert.match(
    response.headers.getSetCookie()[0],
    /HttpOnly; Path=\/; SameSite=Lax; Max-Age=600; Secure$/,
  );
  return { flow: body.flow, cookie: cookies(response) };
}
async function callback(cookie: string, query = "code=synthetic-code") {
  const response = await callbackGoogle(
    request("/auth/gateleaf/callback?" + query, cookie, false),
  );
  assert.equal(response.status, 303);
  assert.match(response.headers.get("cache-control")!, /no-store/);
  return {
    response,
    location: new URL(response.headers.get("location")!),
    cookie: cookies(response),
  };
}
test("PKCE callback validates identity, uses local Supabase sign-out, then completes on the original same-origin session", async () => {
  const local = await authenticate(request("/api/workspace"), {
    action: "register",
    username: "GoogleFlowLocal",
    password: randomUUID(),
  });
  const previous = local.cookie.split(";")[0];
  const flow = await start(previous, local.user.username);
  // A real cross-site callback omits the Strict Gateleaf session cookie.
  const returned = await callback(flow.cookie);
  assert.equal(returned.location.searchParams.get("auth"), "google-ready");
  assert.equal(returned.location.searchParams.get("flow"), flow.flow);
  assert.deepEqual(await currentUser(request("/", previous)), local.user);
  assert.equal(await currentUser(request("/", returned.cookie)), null);
  assert.ok(
    !returned.response.headers
      .getSetCookie()
      .some((v) => v.startsWith("__Host-gateleaf=")),
  );
  const mismatched = await completeGoogle(
    request(
      "/auth/google/complete",
      previous + "; " + returned.cookie,
      true,
      undefined,
      {
        flow: "a".repeat(43),
      },
    ),
  );
  assert.equal(mismatched.status, 409);
  assert.equal(mismatched.headers.getSetCookie().length, 0);
  assert.deepEqual(await currentUser(request("/", previous)), local.user);
  // A stale popup did not consume the current flow or replace its cookie.
  const complete = await completeGoogle(
    request(
      "/auth/google/complete",
      previous + "; " + returned.cookie,
      true,
      undefined,
      { flow: flow.flow },
    ),
  );
  assert.equal(complete.status, 200, await complete.clone().text());
  const completed = await complete.json();
  assert.equal(completed.ok, true);
  assert.equal(completed.flow, flow.flow);
  assert.equal(await currentUser(request("/", previous)), null);
  const user = await currentUser(request("/", cookies(complete)));
  assert.equal(user?.provider, "google");
  assert.equal(completed.username, user?.username);
  assert.notEqual(user?.id, local.user.id);
  const lateCancel = await cancelGoogle(
    request("/auth/google/cancel", cookies(complete), true, undefined, {
      flow: flow.flow,
    }),
  );
  assert.equal(lateCancel.status, 409);
  assert.equal((await lateCancel.json()).cancelled, false);
  assert.equal(lateCancel.headers.getSetCookie().length, 0);
  assert.deepEqual(await currentUser(request("/", cookies(complete))), user);
  const again = await completeGoogle(
    request(
      "/auth/google/complete",
      previous + "; " + returned.cookie,
      true,
      undefined,
      { flow: flow.flow },
    ),
  );
  assert.equal(again.status, 400);
  const replay = await callback(flow.cookie);
  assert.equal(replay.location.searchParams.get("auth"), "google-expired");
  assert.ok(requests.some((r) => r.path === "/auth/v1/user"));
  assert.ok(requests.some((r) => r.path === "/auth/v1/logout?scope=local"));
  const pkce = requests.find(
    (r) => r.path === "/auth/v1/token?grant_type=pkce",
  )!;
  assert.equal(pkce.body?.auth_code, "synthetic-code");
  assert.equal(typeof pkce.body?.code_verifier, "string");
  const disk = readFileSync(join(directory, "gateleaf.sqlite"));
  for (const value of [
    "synthetic-access",
    "synthetic-refresh",
    "synthetic-code",
    String(pkce.body?.code_verifier),
    subject,
  ])
    assert.ok(!disk.includes(value));
});
test("callback errors, missing flow, unverified identities and replay never sign in", async () => {
  const count = () =>
    Number(database().prepare("SELECT COUNT(*) n FROM users").get()?.n);
  const before = await count();
  const missing = await callback("");
  assert.equal(missing.location.searchParams.get("auth"), "google-error");
  assert.ok(!missing.location.searchParams.has("flow"));
  const cancelled = await start();
  const result = await callback(
    cancelled.cookie,
    "error=access_denied&error_description=DO_NOT_ECHO",
  );
  assert.equal(result.location.searchParams.get("auth"), "google-error");
  assert.ok(!result.location.href.includes("DO_NOT_ECHO"));
  assert.equal(
    (await callback(cancelled.cookie)).location.searchParams.get("auth"),
    "google-expired",
  );
  provider = "email";
  assert.equal(
    (await callback((await start()).cookie)).location.searchParams.get("auth"),
    "google-error",
  );
  provider = "google";
  failUser = true;
  assert.equal(
    (await callback((await start()).cookie)).location.searchParams.get("auth"),
    "google-error",
  );
  failUser = false;
  assert.equal(await count(), before);
});
test("completion rejects a changed browser account and wrong Google reauthentication identity", async () => {
  const initial = await signInGoogle(request("/"), issuer, subject);
  const previous = initial.cookie.split(";")[0];
  const first = await callback(
    (await start(previous, initial.user.username)).cookie,
  );
  const other = await authenticate(request("/api/workspace"), {
    action: "register",
    username: "OtherFlowLocal",
    password: randomUUID(),
  });
  const changed = await completeGoogle(
    request(
      "/auth/google/complete",
      other.cookie.split(";")[0] + "; " + first.cookie,
      true,
      undefined,
      { flow: first.location.searchParams.get("flow") },
    ),
  );
  assert.equal(changed.status, 409);
  assert.deepEqual(await currentUser(request("/", other.cookie)), other.user);
  const second = await start(previous, initial.user.username);
  subject = randomUUID();
  const wrong = await callback(second.cookie);
  const denied = await completeGoogle(
    request(
      "/auth/google/complete",
      previous + "; " + wrong.cookie,
      true,
      undefined,
      { flow: second.flow },
    ),
  );
  assert.equal(denied.status, 409);
  assert.deepEqual(await currentUser(request("/", previous)), initial.user);
});
test("auth endpoints require same-origin initiation and honor the disabled flag", async () => {
  const crossSite = new Request(origin + "/auth/google", {
    method: "POST",
    headers: { origin: "https://other.example" },
  });
  assert.equal((await startGoogle(crossSite)).status, 403);
  assert.equal((await completeGoogle(crossSite)).status, 403);
  assert.equal((await cancelGoogle(crossSite)).status, 403);
  assert.equal(
    (await startGoogle(request("/auth/google", "", false))).status,
    403,
  );
  process.env.GATELEAF_GOOGLE_ENABLED = "0";
  assert.equal((await startGoogle(request("/auth/google"))).status, 503);
  process.env.GATELEAF_GOOGLE_ENABLED = "1";
});
test("cancellation survives callbacks before, during and after the provider exchange", async () => {
  const count = () =>
    Number(database().prepare("SELECT COUNT(*) n FROM sessions").get()?.n);
  const before = await count();
  const cancel = async (flow: string, cookie: string) => {
    const r = await cancelGoogle(
      request("/auth/google/cancel", cookie, true, undefined, { flow }),
    );
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { cancelled: true });
  };
  const early = await start();
  await cancel(early.flow, early.cookie);
  assert.equal(
    (await callback(early.cookie)).location.searchParams.get("auth"),
    "google-expired",
  );
  const during = await start();
  let release!: () => void;
  let started!: () => void;
  const startedPromise = new Promise<void>((resolve) => {
    started = resolve;
  });
  const blocked = new Promise<void>((resolve) => {
    release = resolve;
  });
  holdToken = async () => {
    started();
    await blocked;
  };
  const callbackPromise = callback(during.cookie);
  await startedPromise;
  await cancel(during.flow, during.cookie);
  release();
  const interrupted = await callbackPromise;
  holdToken = undefined;
  assert.equal(interrupted.location.searchParams.get("auth"), "google-error");
  assert.ok(
    interrupted.response.headers
      .getSetCookie()
      .every((value) => value.includes("Max-Age=0")),
  );
  const ready = await start();
  const pending = await callback(ready.cookie);
  assert.equal(pending.location.searchParams.get("auth"), "google-ready");
  await cancel(ready.flow, pending.cookie);
  const lateCompletion = await completeGoogle(
    request("/auth/google/complete", pending.cookie, true, undefined, {
      flow: ready.flow,
    }),
  );
  assert.equal(lateCompletion.status, 400);
  assert.equal(await count(), before);
});
