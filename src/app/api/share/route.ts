import { z } from "zod";
import { shareTokenPattern } from "@/lib/plan-share";
import {
  currentUser,
  expectedOrigin,
  requireUser,
  sameOrigin,
} from "@/lib/server/auth";
import { rateLimit, StoreError } from "@/lib/server/db";
import {
  ownsShare,
  shareTrip,
  shareUrl,
  stopSharing,
  tripShare,
} from "@/lib/server/shares";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// One 21-day outline is about 16,000 characters; this allows worst-case JSON
// escaping and nothing else of size.
const bodyLimit = 128 * 1024;
const headers = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
};
const tripId = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const token = z.string().regex(shareTokenPattern);
const actionSchema = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("share"),
    trip: tripId,
    plan: z.unknown(),
  }),
  z.strictObject({ action: z.literal("stop"), token }),
  z.strictObject({ action: z.literal("owner"), token }),
]);
const signIn = "Sign in to create or manage a link to your plan.";

function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers });
}

async function readAction(req: Request) {
  if (
    req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    throw new StoreError(415, "Use a JSON request.");
  if (Number(req.headers.get("content-length")) > bodyLimit)
    throw new StoreError(413, "This plan is too large to share.");
  const reader = req.body?.getReader();
  if (!reader) throw new StoreError(400, "Request missing.");
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    total += chunk.value.byteLength;
    if (total > bodyLimit) {
      await reader.cancel();
      throw new StoreError(413, "This plan is too large to share.");
    }
    chunks.push(chunk.value);
  }
  try {
    return actionSchema.parse(
      JSON.parse(Buffer.concat(chunks).toString("utf8")),
    );
  } catch {
    throw new StoreError(400, "Check the request and try again.");
  }
}

async function owner(req: Request) {
  if (!(await currentUser(req))) throw new StoreError(401, signIn);
  return requireUser(req);
}

function origin(req: Request) {
  const value = expectedOrigin(req);
  if (!value)
    throw new StoreError(503, "Sharing isn’t available on this address.");
  return value;
}

function failure(error: unknown) {
  if (error instanceof StoreError)
    return json({ error: error.message }, error.status);
  // No plan text, tokens, cookies or database messages in responses or logs.
  return json(
    {
      error:
        "Sharing is temporarily unavailable. Your plan is unchanged; try again in a moment.",
    },
    500,
  );
}

// The signed-in owner's current link for one trip, so it can be copied again
// or stopped after a reload or on another device.
export async function GET(req: Request) {
  try {
    const user = await owner(req);
    const base = origin(req);
    const trip = tripId.safeParse(new URL(req.url).searchParams.get("trip"));
    if (!trip.success) throw new StoreError(400, "Choose a trip.");
    await rateLimit("plan-share-read/" + user.id, 120, 60_000);
    const link = await tripShare(user, trip.data);
    return json({
      link: link && {
        url: shareUrl(base, link.token),
        token: link.token,
        plan: link.plan,
        updated: link.updated,
        expires: link.expires,
      },
    });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(req: Request) {
  try {
    if (!sameOrigin(req))
      throw new StoreError(403, "Please use Gateleaf from the original site.");
    const input = await readAction(req);
    if (input.action === "owner") {
      // A visitor without a session simply is not the owner.
      const user = await currentUser(req);
      if (!user) return json({ owner: false });
      await rateLimit("plan-share-read/" + user.id, 120, 60_000);
      const expires = await ownsShare(user, input.token);
      return json(expires ? { owner: true, expires } : { owner: false });
    }
    const user = await owner(req);
    if (input.action === "stop") {
      await rateLimit("plan-share-read/" + user.id, 120, 60_000);
      return json({ stopped: await stopSharing(user, input.token) });
    }
    const base = origin(req);
    await rateLimit("plan-share/" + user.id, 30, 10 * 60_000);
    const share = await shareTrip(user, input.trip, input.plan);
    return json({
      url: shareUrl(base, share.token),
      token: share.token,
      plan: share.plan,
      updated: share.updated,
      expires: share.expires,
      created: share.created,
    });
  } catch (error) {
    return failure(error);
  }
}
