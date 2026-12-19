import { billingHandlers } from "@/lib/server/billing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Signed Dodo Payments events (Standard Webhooks). */
export const POST = billingHandlers.webhook("dodo");
