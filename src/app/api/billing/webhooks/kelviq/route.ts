import { billingHandlers } from "@/lib/server/billing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = billingHandlers.webhook("kelviq");
