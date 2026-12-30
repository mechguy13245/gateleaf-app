import { reserveAI } from "@/lib/server/ai-credit";
import type { Settle } from "@/lib/server/usage-store";
import { StoreError } from "@/lib/server/db";
import {
  ItineraryError,
  itineraryStatus,
  parseItineraryRequest,
  rewriteItinerary,
} from "@/lib/ai/itinerary";
import { sameOrigin } from "@/lib/server/auth";
import {
  acquirePlanning,
  planningNetwork,
  PlanningAdmissionError,
  releasePlanning,
} from "@/lib/server/planning-admission";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// One provider call with a 60-second deadline, plus admission and parsing.
export const maxDuration = 75;
// 100 activities of 500 characters, including worst-case six-byte JSON
// escapes and structural keys.
const bodyLimit = 320_000;
const headers = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
};

export async function GET() {
  // Configuration only; this makes no inference and promises no live health.
  return Response.json(itineraryStatus(), { headers });
}

async function readBody(req: Request) {
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    throw new ItineraryError(
      "Send the schedule activities as text.",
      415,
      "itinerary_input",
    );
  if (Number(req.headers.get("content-length")) > bodyLimit)
    throw new ItineraryError(
      "Send up to 100 days, each with an activity of up to 500 characters.",
      413,
      "itinerary_input",
    );
  const reader = req.body?.getReader();
  if (!reader)
    throw new ItineraryError(
      "Add an activity to rewrite first.",
      400,
      "itinerary_input",
    );
  const deadline = AbortSignal.timeout(10_000);
  const signal = AbortSignal.any([req.signal, deadline]);
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  const cancelled = () => {
    void reader.cancel().catch(() => {});
  };
  signal.addEventListener("abort", cancelled, { once: true });
  try {
    signal.throwIfAborted();
    while (true) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > bodyLimit)
        throw new ItineraryError(
          "Send up to 100 days, each with an activity of up to 500 characters.",
          413,
          "itinerary_input",
        );
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch (error) {
    if (req.signal.aborted)
      throw new ItineraryError(
        "Rewrite stopped. Your schedule is unchanged.",
        499,
        "itinerary_cancelled",
      );
    if (deadline.aborted)
      throw new ItineraryError(
        "The request took too long to arrive. Try again.",
        408,
        "itinerary_input",
      );
    if (error instanceof ItineraryError) throw error;
    throw new ItineraryError(
      "We could not read those activities. Your schedule is unchanged; try again.",
      400,
      "itinerary_input",
    );
  } finally {
    signal.removeEventListener("abort", cancelled);
    void reader.cancel().catch(() => {});
  }
}

export async function POST(req: Request) {
  let settle: Settle | undefined;
  let lease: string | undefined;
  try {
    if (!sameOrigin(req))
      throw new ItineraryError(
        "Open Gateleaf in this tab and try again.",
        403,
        "itinerary_origin",
      );
    // Validate and privacy-check before admission, so a rejected request
    // neither reaches the provider nor uses the shared planning quota.
    const input = parseItineraryRequest(await readBody(req));
    if (itineraryStatus().issue)
      throw new ItineraryError(
        "The itinerary rewrite is unavailable right now. Your schedule is unchanged; you can still fill hotels from your stays or edit activities yourself.",
        503,
        "itinerary_access",
      );
    lease = await acquirePlanning(planningNetwork(req));
    settle = await reserveAI(req, "rewrite");
    const result = await rewriteItinerary(input, req.signal);
    req.signal.throwIfAborted();
    await settle(result.days.length > 0);
    return Response.json(result, { headers });
  } catch (error) {
    await settle?.(false);
    if (error instanceof PlanningAdmissionError)
      return Response.json(
        {
          error: /hourly/i.test(error.message)
            ? "The itinerary rewrite has reached its hourly limit, shared with the trip planner. Your schedule is unchanged; try again later."
            : "A plan or rewrite is already running. Your schedule is unchanged; wait a moment and try again.",
          code: "itinerary_limit",
        },
        {
          status: error.status,
          headers: { ...headers, "Retry-After": String(error.retryAfter) },
        },
      );
    if (error instanceof StoreError)
      return Response.json(
        { error: error.message, code: "credit_check" },
        { status: error.status, headers },
      );
    if (error instanceof ItineraryError)
      return Response.json(
        { error: error.message, code: error.code },
        { status: error.status, headers },
      );
    return Response.json(
      {
        error:
          "The itinerary rewrite is unavailable right now. Your schedule is unchanged; try again in a moment.",
        code: "itinerary_unavailable",
      },
      { status: 503, headers },
    );
  } finally {
    // The durable lease expires even if this process is terminated.
    if (lease) await releasePlanning(lease).catch(() => {});
  }
}
