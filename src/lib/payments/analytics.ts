import { createHash } from "node:crypto";
import { after } from "next/server";
import type { CheckoutRecord, GatewayPayment, PaymentGateway } from "./types";

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

export function analyticsVisitor(request: Request) {
  if (!process.env.POSTHOG_PROJECT_TOKEN || request.headers.get("DNT") === "1" ||
      request.headers.get("Sec-GPC") === "1") return undefined;
  const cookies = request.headers.get("cookie")?.split(/; */) ?? [];
  if (cookies.some((cookie) => cookie === "helion_analytics_optout=1")) return undefined;
  const id = cookies.find((cookie) => cookie.startsWith("helion_analytics_id="))?.slice("helion_analytics_id=".length);
  return uuid.test(id ?? "") ? id : undefined;
}

/** Runs after the payment response. Analytics cannot block a payment or cause a webhook retry. */
export function paymentAnalytics(input: {
  event: "payment confirmed" | "payment failed";
  app: string;
  gateway: Pick<PaymentGateway, "live" | "id">;
  payment: Pick<GatewayPayment, "paymentId" | "metadata" | "chargeType" | "status" | "totalCents" | "createdAt">;
  checkout: Pick<CheckoutRecord, "id">;
  offer: string;
}) {
  const { event, app, gateway, payment, checkout, offer } = input;
  const token = process.env.POSTHOG_PROJECT_TOKEN;
  const visitor = payment.metadata.analytics_visitor;
  if (!token || !gateway.live || !uuid.test(visitor ?? "") ||
      payment.metadata.checkout_id !== checkout.id || payment.chargeType === "renewal") return;
  // A failure can be observed by polling and a webhook. Keep its ID and timestamp stable.
  const digest = createHash("sha256").update(JSON.stringify([app, gateway.id, payment.paymentId, event]))
    .digest("hex");
  const id = digest.slice(0, 8) + "-" + digest.slice(8, 12) + "-4" +
    digest.slice(13, 16) + "-8" + digest.slice(17, 20) + "-" + digest.slice(20, 32);
  const capture = async () => {
    const response = await fetch("https://us.i.posthog.com/i/v0/e/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(2500),
      body: JSON.stringify({
        api_key: token,
        event,
        uuid: id,
        timestamp: event === "payment failed" ? payment.createdAt : new Date().toISOString(),
        distinct_id: visitor,
        properties: {
          product: app,
          surface: "app",
          gateway: gateway.id,
          offer,
          purchase_type: offer.startsWith("credit-") ? "credits" : "subscription",
          ...(event === "payment confirmed" ? { currency: "USD", amount_cents: payment.totalCents } : {}),
          ...(event === "payment failed" ? { reason: payment.status } : {}),
          $process_person_profile: false,
          $geoip_disable: true,
        },
      }),
    }).catch(() => null);
    if (!response?.ok) console.warn("[analytics] payment event delivery failed", app, event);
  };
  try {
    after(capture);
  } catch {
    // Local jobs can settle payments outside a Next.js request.
    void capture();
  }
}
