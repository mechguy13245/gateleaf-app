import { z } from "zod";
import { tripSchema } from "./types";
import {
  authenticate,
  currentUser,
  requireRecentGoogleSignIn,
  requireUser,
  sameOrigin,
  signOut,
  verifyPassword,
  issueRecoveryCode,
  resetPassword,
} from "./server/auth";
import { requireSettledBilling } from "./server/billing";
import { rateLimit, StoreError, transaction } from "./server/db";
import {
  eraseAccount,
  mutate,
  previewInvitation,
  purgeExpired,
  workspace,
} from "./server/trips";
import { googleConfiguration } from "./server/google";
export { requireUser, sameOrigin, rateLimit, StoreError };
const password = z.string().max(128);
const tripId = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,100}$/)
  .refine((id) => !(id in Object.prototype));
const bodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.enum(["register", "login"]),
    username: z.string().max(64),
    offerRecovery: z.boolean().optional(),
    password,
  }),
  z.object({ action: z.literal("logout") }),
  z.object({
    action: z.literal("erase"),
    password: password.optional(),
    confirmation: z.literal("DELETE").optional(),
  }),
  z.object({ action: z.literal("recoveryCode"), password }),
  z.object({
    action: z.literal("reset"),
    username: z.string().max(64),
    code: z.string().max(100),
    password,
  }),
  z.object({
    action: z.literal("save"),
    trip: tripSchema.extend({ id: tripId }),
  }),
  z.object({
    action: z.enum(["delete", "invite", "revoke", "leave"]),
    tripId,
    version: z.number().int().optional(),
  }),
  z.object({ action: z.literal("sharing"), tripId, shared: z.boolean() }),
  z.object({
    action: z.enum(["accept", "previewInvite"]),
    token: z.string().min(1).max(128),
  }),
  z.object({
    action: z.literal("extend"),
    tripId,
    previous: z.number().int().positive(),
    expires: z.number().int().positive().max(253402300799999),
  }),
  z.object({ action: z.literal("status"), tripId, done: z.boolean() }),
]);
async function readAction(req: Request) {
  if (
    req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  ) {
    throw new StoreError(415, "Use a JSON request.");
  }
  const reader = req.body?.getReader();
  if (!reader) throw new StoreError(400, "Request missing.");
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    total += chunk.value.byteLength;
    if (total > 1100 * 1024) {
      await reader.cancel();
      throw new StoreError(413, "This request is too large.");
    }
    chunks.push(chunk.value);
  }
  try {
    return bodySchema.parse(JSON.parse(Buffer.concat(chunks).toString("utf8")));
  } catch {
    throw new StoreError(
      400,
      "Check the request and field lengths and try again.",
    );
  }
}
function json(data: unknown, status = 200, cookie?: string) {
  if (
    data &&
    typeof data === "object" &&
    "trips" in data &&
    googleConfiguration()
  )
    data = { ...data, googleSignIn: true };
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
      ...(cookie ? { "Set-Cookie": cookie } : {}),
    },
  });
}
export async function handleWorkspace(req: Request) {
  try {
    if (req.method === "GET") {
      await purgeExpired();
      return json(await workspace(await currentUser(req)));
    }
    if (!sameOrigin(req))
      throw new StoreError(403, "Please use Gateleaf from the original site.");
    const input = await readAction(req);
    await purgeExpired();
    if (input.action === "reset") {
      if (await currentUser(req))
        throw new StoreError(409, "Sign out before resetting a password.");
      const recoveryCode = await resetPassword(input);
      return json({ ...(await workspace(null)), recoveryCode });
    }
    if ("username" in input) {
      const { user, cookie } = await authenticate(req, input);
      const recoveryCode =
        input.action === "register" && input.offerRecovery
          ? await issueRecoveryCode(user.id)
          : undefined;
      return json({ ...(await workspace(user)), recoveryCode }, 200, cookie);
    }
    if (input.action === "logout") {
      if (req.headers.has("X-Gateleaf-User") && (await currentUser(req)))
        await requireUser(req);
      return json(await workspace(null), 200, await signOut(req));
    }
    // GL-043: someone opening an invitation before they have an account sees
    // who invited them and what joining shares. The link itself is the secret.
    if (
      input.action === "previewInvite" &&
      !req.headers.has("X-Gateleaf-User") &&
      !(await currentUser(req))
    ) {
      // Per link, so guessing at other links cannot lock out a real
      // invitee, plus a high ceiling for the whole service.
      await rateLimit("invitation-preview/" + input.token, 30, 60000);
      await rateLimit("invitation-preview", 1200, 60000);
      return json({
        ...(await workspace(null)),
        invitation: await previewInvitation(null, input.token),
      });
    }
    const user = await requireUser(req);
    await rateLimit("workspace/" + user.id, 240, 60000);
    if (input.action === "recoveryCode") {
      await verifyPassword(req, user, input.password);
      return json({
        ...(await workspace(user)),
        recoveryCode: await issueRecoveryCode(user.id),
      });
    }
    if (input.action === "erase") {
      if (user.provider === "google") {
        if (!req.headers.has("X-Gateleaf-User") || !input.confirmation)
          throw new StoreError(
            400,
            "Confirm deletion of your Gateleaf account.",
          );
        await requireRecentGoogleSignIn(req, user);
      } else {
        if (input.password === undefined)
          throw new StoreError(400, "Enter your Gateleaf password.");
        await verifyPassword(req, user, input.password);
      }
      await transaction(async () => {
        await requireSettledBilling(user.id);
        await eraseAccount(user);
      });
      return json(await workspace(null), 200, await signOut(req));
    }
    if (
      input.action === "accept" ||
      input.action === "invite" ||
      input.action === "previewInvite"
    ) {
      await rateLimit("invitation/" + user.id, 20, 5 * 60000);
    }
    return json(await mutate(user, input));
  } catch (error) {
    if (error instanceof StoreError)
      return json({ error: error.message }, error.status);
    // No trip text, cookies, file names, database messages or credentials in logs or responses.
    return json(
      { error: "The workspace is temporarily unavailable. Please try again." },
      500,
    );
  }
}
