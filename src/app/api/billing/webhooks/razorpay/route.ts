import { billingHandlers } from "@/lib/server/billing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Signed Razorpay subscription and payment events. */
export const POST = billingHandlers.webhook("razorpay");
