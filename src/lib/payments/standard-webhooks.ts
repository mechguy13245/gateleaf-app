import { createHmac } from "node:crypto";

// Standard Webhooks (https://standardwebhooks.com) signatures, used by Dodo
// Payments. The signed content is `${id}.${timestamp}.${rawBody}`, signed with
// HMAC-SHA256 using the base64 key after the `whsec_` prefix.

export class WebhookSignatureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WebhookSignatureError";
  }
}

// The local test provider signs its fixtures here. Dodo SDK verifies deliveries.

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
