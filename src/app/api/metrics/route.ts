import { sameOrigin } from "@/lib/server/auth";
import { rateLimit, StoreError } from "@/lib/server/db";
import { events } from "@/lib/metrics";
import { count } from "@/lib/server/metrics";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  const reply = (status: number) =>
    new Response(null, { status, headers: { "Cache-Control": "no-store" } });
  if (process.env.NEXT_PUBLIC_GATELEAF_METRICS !== "1") return reply(404);
  if (!sameOrigin(req)) return reply(403);
  if (req.headers.get("DNT") === "1" || req.headers.get("Sec-GPC") === "1")
    return reply(204);
  const event = events.find((e) => e === req.headers.get("X-Gateleaf-Event"));
  if (
    !event ||
    new URL(req.url).search ||
    Number(req.headers.get("content-length")) > 0 ||
    req.headers.has("transfer-encoding")
  )
    return reply(400);
  if (req.body) {
    const stream = req.body.getReader();
    if (!(await stream.read()).done) {
      await stream.cancel();
      return reply(400);
    }
  }
  try {
    await rateLimit("aggregate-events", 600, 60000);
    await count(event);
    return reply(204);
  } catch (error) {
    return reply(error instanceof StoreError ? error.status : 503);
  }
}
