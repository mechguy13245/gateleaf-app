import { AuthClient } from "@supabase/auth-js";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import {
  consumeGoogleFlow,
  cancelGoogleFlow,
  currentUser,
  expectedOrigin,
  rememberGoogleFlow,
  requireUser,
  sameOrigin,
  sessionDigest,
  signInGoogle,
  googleFlowActive,
} from "./auth";
import { decrypt, encrypt, rateLimit, StoreError } from "./db";
const duration = 10 * 60000;
const storageKey = "gateleaf-google";
const flowId = z.string().regex(/^[\w-]{43}$/);
const flowSchema = z.object({
  flow: flowId,
  expires: z.number().int(),
  previous: z.string().nullable(),
  account: z.string().optional(),
  storage: z.record(z.string(), z.string()),
});
const pendingSchema = flowSchema.omit({ storage: true }).extend({
  issuer: z.string(),
  subject: z.string().uuid(),
});
// Only the publishable key is needed. Management and service credentials are
// deliberately absent from this module and never sent to the browser.
export function googleConfiguration() {
  if (process.env.GATELEAF_GOOGLE_ENABLED !== "1") return null;
  const raw = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const url = raw && URL.parse(raw);
  const key =
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (
    !url ||
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    !key?.startsWith("sb_publishable_")
  )
    return null;
  return { origin: url.origin, key };
}
function site(req: Request) {
  const origin = expectedOrigin(req);
  const configured = process.env.GATELEAF_ORIGIN;
  if (
    !origin ||
    (!configured &&
      !["http://127.0.0.1:3026", "http://localhost:3026"].includes(origin))
  )
    throw new StoreError(503, "Google sign-in is unavailable on this address.");
  return origin;
}
function cookieName(origin: string, pending = false) {
  return (
    (origin.startsWith("https:") ? "__Host-" : "") +
    "gateleaf-google-" +
    (pending ? "pending" : "flow")
  );
}
function cookie(origin: string, value: unknown | null, pending = false) {
  const encoded =
    value === null
      ? ""
      : Buffer.from(
          encrypt(origin + "/google/" + pending, JSON.stringify(value)),
          "base64",
        ).toString("base64url");
  if (encoded.length > 3500) throw new Error("Google state too large");
  return (
    cookieName(origin, pending) +
    "=" +
    encoded +
    "; HttpOnly; Path=/; SameSite=" +
    (pending ? "Strict" : "Lax") +
    "; Max-Age=" +
    (value === null ? 0 : pending ? 60 : duration / 1000) +
    (origin.startsWith("https:") ? "; Secure" : "")
  );
}
function readCookie(req: Request, origin: string, pending = false): unknown {
  const prefix = cookieName(origin, pending) + "=";
  const values = req.headers
    .get("cookie")
    ?.split(";")
    .map((v) => v.trim())
    .filter((v) => v.startsWith(prefix));
  if (values?.length !== 1)
    throw new StoreError(400, "Start Google sign-in again.");
  const value = values[0].slice(prefix.length);
  if (!/^[\w-]{1,3500}$/.test(value))
    throw new StoreError(400, "Start Google sign-in again.");
  return JSON.parse(
    decrypt(
      origin + "/google/" + pending,
      Buffer.from(value, "base64url").toString("base64"),
    ),
  );
}
function headers() {
  return new Headers({
    "Cache-Control": "private, no-store, max-age=0",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, nofollow",
  });
}
function errorResponse(error: unknown) {
  return Response.json(
    {
      error:
        error instanceof StoreError
          ? error.message
          : "Google sign-in could not finish. Please try again.",
    },
    {
      status: error instanceof StoreError ? error.status : 503,
      headers: headers(),
    },
  );
}
async function requestedFlow(req: Request) {
  if (req.headers.get("content-type")?.split(";")[0] !== "application/json")
    throw new StoreError(415, "Use a JSON request.");
  const reader = req.body?.getReader();
  if (!reader) throw new StoreError(400, "Start Google sign-in again.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 256) {
      await reader.cancel();
      throw new StoreError(413, "This request is too large.");
    }
    chunks.push(value);
  }
  try {
    return z
      .object({ flow: flowId })
      .parse(JSON.parse(Buffer.concat(chunks).toString("utf8"))).flow;
  } catch {
    throw new StoreError(400, "Start Google sign-in again.");
  }
}
function client(
  config: NonNullable<ReturnType<typeof googleConfiguration>>,
  values: Record<string, string> = {},
) {
  const auth = new AuthClient({
    url: config.origin + "/auth/v1",
    headers: { apikey: config.key },
    storageKey,
    storage: {
      getItem: (key) => values[key] ?? null,
      setItem: (key, value) => {
        values[key] = value;
      },
      removeItem: (key) => {
        delete values[key];
      },
    },
    persistSession: true,
    autoRefreshToken: false,
    detectSessionInUrl: false,
    flowType: "pkce",
    fetch: (input, init) =>
      fetch(input, {
        ...init,
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      }),
  });
  return { auth, values };
}
export async function startGoogle(req: Request) {
  let auth: InstanceType<typeof AuthClient> | undefined;
  try {
    if (req.method !== "POST" || !sameOrigin(req))
      throw new StoreError(403, "Please use Gateleaf from the original site.");
    const origin = site(req),
      config = googleConfiguration();
    if (!config)
      throw new StoreError(503, "Google sign-in is not available yet.");
    const user = await currentUser(req);
    if (req.headers.has("X-Gateleaf-User")) await requireUser(req);
    await rateLimit("google-start", 80, 60000);
    const current = client(config);
    auth = current.auth;
    await auth.initialize();
    const { data, error } = await auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: origin + "/auth/gateleaf/callback",
        queryParams: { prompt: "select_account" },
      },
    });
    if (error || !data.url || new URL(data.url).origin !== config.origin)
      throw new Error();
    const flow = randomBytes(32).toString("base64url");
    const state = {
      flow,
      expires: Date.now() + duration,
      previous: sessionDigest(req),
      account: user?.provider === "google" ? user.id : undefined,
      storage: current.values,
    };
    const h = headers();
    h.append("Set-Cookie", cookie(origin, state));
    h.append("Set-Cookie", cookie(origin, null, true));
    await rememberGoogleFlow(flow, state.expires);
    return Response.json({ url: data.url, flow }, { headers: h });
  } catch (error) {
    return errorResponse(error);
  } finally {
    await auth?.dispose();
  }
}
export async function callbackGoogle(req: Request) {
  let origin: string;
  try {
    origin = site(req);
  } catch (error) {
    return errorResponse(error);
  }
  let flow: string | undefined,
    auth: InstanceType<typeof AuthClient> | undefined;
  const h = headers();
  h.append("Set-Cookie", cookie(origin, null));
  let pendingCookie = cookie(origin, null, true);
  let temporarySession = false;
  let result = "google-error";
  try {
    const config = googleConfiguration();
    if (!config) throw new Error();
    const state = flowSchema.parse(readCookie(req, origin));
    flow = state.flow;
    if (
      state.expires <= Date.now() ||
      state.expires > Date.now() + duration ||
      !(await consumeGoogleFlow(flow))
    ) {
      result = "google-expired";
      throw new Error();
    }
    const params = new URL(req.url).searchParams;
    const code = params.get("code");
    if (
      params.has("error") ||
      !code ||
      code.length > 2048 ||
      params.getAll("code").length !== 1
    )
      throw new Error();
    auth = client(config, state.storage).auth;
    const exchanged = await auth.exchangeCodeForSession(code);
    const session = exchanged.data.session;
    if (exchanged.error || !session) throw new Error();
    temporarySession = true;
    const verified = await auth.getUser(session.access_token);
    const user = verified.data.user;
    if (
      verified.error ||
      !user ||
      user.is_anonymous ||
      user.id !== exchanged.data.user?.id ||
      !user.identities?.some((identity) => identity.provider === "google")
    )
      throw new Error();
    // The temporary Supabase refresh session belongs only to this flow. Local
    // scope never signs out another app or device. Tokens remain server-only.
    const signedOut = await auth.signOut({ scope: "local" });
    if (signedOut.error) throw new Error();
    temporarySession = false;
    const pending = {
      flow,
      expires: Date.now() + 60000,
      previous: state.previous,
      account: state.account,
      issuer: config.origin,
      subject: user.id,
    };
    if (await googleFlowActive(flow, "cancelled")) throw new Error();
    pendingCookie = cookie(origin, pending, true);
    await rememberGoogleFlow(flow, pending.expires, "complete");
    result = "google-ready";
  } catch {
    /* Provider messages, codes and tokens never enter logs or redirects. */
  } finally {
    if (temporarySession) {
      try {
        await auth?.signOut({ scope: "local" });
      } catch {
        /* Best-effort cleanup of this flow only. */
      }
    }
    await auth?.dispose();
  }
  h.append("Set-Cookie", pendingCookie);
  const destination = new URL("/", origin);
  destination.searchParams.set("auth", result);
  if (flow) destination.searchParams.set("flow", flow);
  h.set("Location", destination.href);
  return new Response(null, { status: 303, headers: h });
}
export async function completeGoogle(req: Request) {
  let origin: string | undefined;
  let clearPending = false;
  try {
    if (req.method !== "POST" || !sameOrigin(req))
      throw new StoreError(403, "Please use Gateleaf from the original site.");
    origin = site(req);
    const flow = await requestedFlow(req);
    const pending = pendingSchema.parse(readCookie(req, origin, true));
    if (flow !== pending.flow)
      throw new StoreError(
        409,
        "A newer Google sign-in is in progress. Finish it in its original window.",
      );
    clearPending = true;
    if (
      pending.expires <= Date.now() ||
      pending.expires > Date.now() + 60000 ||
      (await googleFlowActive(pending.flow, "cancelled")) ||
      !(await googleFlowActive(pending.flow, "complete"))
    )
      throw new StoreError(400, "Google sign-in expired. Please start again.");
    if (
      googleConfiguration()?.origin !== pending.issuer ||
      sessionDigest(req) !== pending.previous
    )
      throw new StoreError(
        409,
        "The active account changed. Start Google sign-in again.",
      );
    const { cookie: session, user } = await signInGoogle(
      req,
      pending.issuer,
      pending.subject,
      pending.account,
      pending.flow,
    );
    const h = headers();
    h.append("Set-Cookie", cookie(origin, null, true));
    h.append("Set-Cookie", session);
    return Response.json(
      { ok: true, flow: pending.flow, username: user.username },
      { headers: h },
    );
  } catch (error) {
    const response = errorResponse(error);
    if (origin && clearPending)
      response.headers.append("Set-Cookie", cookie(origin, null, true));
    return response;
  }
}
export async function cancelGoogle(req: Request) {
  try {
    if (req.method !== "POST" || !sameOrigin(req))
      throw new StoreError(403, "Please use Gateleaf from the original site.");
    const origin = site(req);
    const flow = await requestedFlow(req);
    await rateLimit("google-cancel", 120, 60000);
    if (!(await cancelGoogleFlow(flow)))
      return Response.json(
        {
          cancelled: false,
          error:
            "Google sign-in already finished. Sign out of Gateleaf if you no longer want to use that account.",
        },
        { status: 409, headers: headers() },
      );
    const h = headers();
    for (const pending of [false, true]) {
      try {
        const state = z
          .object({ flow: flowId })
          .parse(readCookie(req, origin, pending));
        if (state.flow === flow)
          h.append("Set-Cookie", cookie(origin, null, pending));
      } catch {
        /* A different or missing cookie belongs to no cancellable state here. */
      }
    }
    return Response.json({ cancelled: true }, { headers: h });
  } catch (error) {
    return errorResponse(error);
  }
}
