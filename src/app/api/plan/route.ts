import { reserveAI } from "@/lib/server/ai-credit";
import type { Settle } from "@/lib/server/usage-store";
import { StoreError } from "@/lib/server/db";
import {
  assertPlanningContextComplete,
  assertPlanningPrivacy,
  planJourney,
  preparePlanningBrief,
  PlanningError,
  planningStatus,
} from "@/lib/ai/planning";
import { planningRequestSchema } from "@/lib/planning";
import { sameOrigin } from "@/lib/server/auth";
import {
  acquirePlanning,
  planningNetwork,
  PlanningAdmissionError,
  releasePlanning,
} from "@/lib/server/planning-admission";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 90;
// One schema-bounded plan, seven trip-context fields and a 6,000-character
// prompt, including worst-case six-byte JSON escapes and structural keys.
const bodyLimit = 160_000;
const headers = {
  "Cache-Control": "private, no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
};

export async function GET() {
  // Configuration only; this makes no inference and promises no live health.
  return Response.json(planningStatus(), { headers });
}

async function readPlanningRequest(req: Request) {
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    throw new PlanningError(
      "Send your trip request as text.",
      415,
      "planning_input",
    );
  if (Number(req.headers.get("content-length")) > bodyLimit)
    throw new PlanningError(
      "Keep this to one outline and up to 6,000 characters of requests and answers.",
      413,
      "planning_input",
    );
  const reader = req.body?.getReader();
  if (!reader)
    throw new PlanningError(
      "Tell us what you would like from your Japan trip.",
      400,
      "planning_input",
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
        throw new PlanningError(
          "Keep this to one outline and up to 6,000 characters of requests and answers.",
          413,
          "planning_input",
        );
      chunks.push(value);
    }
    const parsed = planningRequestSchema.safeParse(
      JSON.parse(Buffer.concat(chunks).toString("utf8")),
    );
    if (!parsed.success)
      throw new PlanningError(
        parsed.error.issues.some((issue) => issue.path[0] === "previousPlan")
          ? "We could not use that outline. Your request is still here; try reworking the plan from your trip request."
          : parsed.error.issues.some((issue) => issue.path[0] === "context")
            ? "Keep each trip detail to 240 characters of text. Your request is still here."
            : "Tell us a little about your Japan trip in 3–6,000 characters. Dates and bookings can wait.",
        400,
        "planning_input",
      );
    return parsed.data;
  } catch (error) {
    if (req.signal.aborted)
      throw new PlanningError(
        "Planning stopped. Your request is still here.",
        499,
        "planning_cancelled",
      );
    if (deadline.aborted)
      throw new PlanningError(
        "The request took too long to arrive. Try sending it again.",
        408,
        "planning_input",
      );
    if (error instanceof PlanningError) throw error;
    throw new PlanningError(
      "We could not read that request. Keep your trip ideas in the text box and try again.",
      400,
      "planning_input",
    );
  } finally {
    signal.removeEventListener("abort", cancelled);
    void reader.cancel().catch(() => {});
  }
}

// Clients that send Accept: application/x-ndjson receive one JSON event per
// line while the plan is written: stages that are actually running, each
// completed day, then the final validated plan or an error. Older clients
// and tests keep the single JSON response.
function wantsStream(req: Request) {
  return /application\/x-ndjson/i.test(req.headers.get("accept") ?? "");
}

function streamPlan(
  req: Request,
  input: Awaited<ReturnType<typeof readPlanningRequest>>,
  lease: string,
  settle: Settle,
) {
  const encoder = new TextEncoder();
  const stop = new AbortController();
  const disconnect = () => stop.abort();
  if (req.signal.aborted) disconnect();
  else req.signal.addEventListener("abort", disconnect, { once: true });
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true;
      const send = (value: unknown) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(JSON.stringify(value) + "\n"));
        } catch {
          open = false;
        }
      };
      try {
        const plan = await planJourney(
          input.prompt,
          stop.signal,
          input.previousPlan,
          input.context,
          send,
        );
        stop.signal.throwIfAborted();
        await settle(true);
        send({ type: "plan", plan });
      } catch (error) {
        await settle(false);
        const failure =
          error instanceof StoreError
            ? {
                status: error.status,
                code: "credit_check",
                message: error.message,
              }
            : error instanceof PlanningError
              ? error
              : new PlanningError(
                  "The planner is temporarily unavailable. Your request is still here; try again in a moment.",
                );
        send({
          type: "error",
          status: failure.status,
          code: failure.code,
          error: failure.message,
        });
      } finally {
        req.signal.removeEventListener("abort", disconnect);
        await releasePlanning(lease).catch(() => {});
        if (open) {
          open = false;
          try {
            controller.close();
          } catch {
            // Already closed by a disconnecting client.
          }
        }
      }
    },
    cancel() {
      stop.abort();
    },
  });
  return new Response(body, {
    headers: {
      ...headers,
      "Cache-Control": "private, no-store, max-age=0, no-transform",
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "X-Accel-Buffering": "no",
    },
  });
}

export async function POST(req: Request) {
  let settle: Settle | undefined;
  let lease: string | undefined;
  let streaming = false;
  try {
    if (!sameOrigin(req))
      throw new PlanningError(
        "Open Gateleaf in this tab and try planning again.",
        403,
        "planning_origin",
      );
    const input = await readPlanningRequest(req);
    assertPlanningPrivacy(input.prompt, input.previousPlan, input.context);
    if (input.mode === "plan" && !input.previousPlan)
      assertPlanningContextComplete(input.context);
    if (planningStatus().issue)
      throw new PlanningError(
        "The trip planner is temporarily unavailable. Your request is still here; try again later or start a blank plan.",
        503,
        "planning_access",
      );
    lease = await acquirePlanning(planningNetwork(req));
    if (input.mode === "brief") {
      const brief = await preparePlanningBrief(input.prompt, req.signal);
      return Response.json({ brief }, { headers });
    }
    settle = await reserveAI(req, "plan");
    if (wantsStream(req)) {
      // The stream releases the lease when the plan finishes or stops.
      const response = streamPlan(req, input, lease, settle);
      streaming = true;
      return response;
    }
    const plan = await planJourney(
      input.prompt,
      req.signal,
      input.previousPlan,
      input.context,
    );
    req.signal.throwIfAborted();
    await settle(true);
    return Response.json({ plan }, { headers });
  } catch (error) {
    await settle?.(false);
    if (error instanceof PlanningAdmissionError)
      return Response.json(
        { error: error.message, code: "planning_limit" },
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
    if (error instanceof PlanningError)
      return Response.json(
        { error: error.message, code: error.code },
        { status: error.status, headers },
      );
    return Response.json(
      {
        error:
          "The planner is temporarily unavailable. Your request is still here; try again in a moment.",
        code: "planning_unavailable",
      },
      { status: 503, headers },
    );
  } finally {
    // A failed cleanup must not overwrite the successful plan or an actionable
    // error. The durable lease expires even if this process is terminated.
    if (lease && !streaming) await releasePlanning(lease).catch(() => {});
  }
}
