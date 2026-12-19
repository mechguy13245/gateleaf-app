import { createHmac, timingSafeEqual } from "node:crypto";

// Standard Webhooks (https://standardwebhooks.com) signatures, used by Dodo
// Payments. The signed content is `${id}.${timestamp}.${rawBody}`, signed with
// HMAC-SHA256 using the base64 key after the `whsec_` prefix.

export class WebhookSignatureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WebhookSignatureError";
  }
}

/** Deliveries older or newer than this are rejected as possible replays. */
export const WEBHOOK_TOLERANCE_SECONDS = 5 * 60;

function signingKey(secret: string) {
  const encoded = secret.startsWith("whsec_") ? secret.slice(6) : secret;
  const key = Buffer.from(encoded, "base64");
  if (!encoded || key.length < 16 || key.toString("base64") !== encoded) {
    throw new WebhookSignatureError("The webhook signing secret is invalid.");
  }
  return key;
}

export function signWebhook(secret: string, id: string, timestampSeconds: number, rawBody: string) {
  const digest = createHmac("sha256", signingKey(secret))
    .update(`${id}.${timestampSeconds}.${rawBody}`)
    .digest("base64");
  return `v1,${digest}`;
}

export type VerifiedDelivery = { id: string; timestamp: number };

export function verifyWebhook(
  secret: string,
  headers: Headers,
  rawBody: string,
  now: Date = new Date(),
): VerifiedDelivery {
  const id = headers.get("webhook-id") ?? "";
  const timestamp = headers.get("webhook-timestamp") ?? "";
  const signatures = headers.get("webhook-signature") ?? "";
  if (!/^[\x21-\x7e]{1,255}$/.test(id) || !/^\d{1,12}$/.test(timestamp)) {
    throw new WebhookSignatureError("Missing webhook headers.");
  }
  const seconds = Number(timestamp);
  if (Math.abs(Math.floor(now.getTime() / 1000) - seconds) > WEBHOOK_TOLERANCE_SECONDS) {
    throw new WebhookSignatureError("The webhook timestamp is outside the allowed window.");
  }
  const expected = Buffer.from(signWebhook(secret, id, seconds, rawBody).slice(3), "base64");
  for (const candidate of signatures.split(" ")) {
    const [version, value] = candidate.split(",", 2);
    if (version !== "v1" || !value) continue;
    const actual = Buffer.from(value, "base64");
    if (actual.length === expected.length && timingSafeEqual(actual, expected)) {
      return { id, timestamp: seconds };
    }
  }
  throw new WebhookSignatureError("The webhook signature does not match.");
}
