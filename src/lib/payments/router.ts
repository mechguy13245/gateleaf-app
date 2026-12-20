import { randomInt } from "node:crypto";
import { GATEWAY_IDS, type GatewayId, type PaymentGateway } from "./types";

// Spreads new checkouts across the configured gateways by weight.
// PAYMENT_GATEWAYS="dodo:100" sends everything to Dodo. With more gateways,
// "dodo:60,razorpay:40" sends about 60% of new checkouts to Dodo. A gateway is
// picked once, when a checkout starts. Renewals, refunds and the billing
// portal always stay with the gateway that took the first payment.

export const DEFAULT_ROUTING = "dodo:1,razorpay:1";

export type Weights = Map<GatewayId, number>;

export function parseRouting(spec: string | undefined): Weights {
  const weights: Weights = new Map();
  const text = spec?.trim() || DEFAULT_ROUTING;
  for (const part of text.split(",")) {
    const fields = part.split(":").map((field) => field.trim());
    const [rawName, rawWeight = "1"] = fields;
    if (fields.length > 2 || rawWeight === "") {
      throw new Error(`PAYMENT_GATEWAYS has an invalid entry for ${rawName}`);
    }
    const name = rawName as GatewayId;
    const weight = Number(rawWeight);
    if (!GATEWAY_IDS.includes(name)) {
      throw new Error(`PAYMENT_GATEWAYS names an unknown gateway: ${rawName}`);
    }
    if (!Number.isInteger(weight) || weight < 0 || weight > 1_000_000) {
      throw new Error(`PAYMENT_GATEWAYS has an invalid weight for ${name}`);
    }
    if (weights.has(name)) {
      throw new Error(`PAYMENT_GATEWAYS lists ${name} twice`);
    }
    weights.set(name, weight);
  }
  return weights;
}

/**
 * Picks a gateway for a new checkout. Gateways without credentials are
 * skipped, so a half-configured gateway never receives customers. Returns
 * null when no configured gateway has a positive weight.
 */
export function pickGateway(
  gateways: readonly PaymentGateway[],
  weights: Weights,
  random: (max: number) => number = randomInt,
): PaymentGateway | null {
  const eligible = gateways
    .map((gateway) => ({ gateway, weight: weights.get(gateway.id) ?? 0 }))
    .filter((entry) => entry.weight > 0);
  const total = eligible.reduce((sum, entry) => sum + entry.weight, 0);
  if (total === 0) return null;
  let ticket = random(total);
  for (const entry of eligible) {
    if (ticket < entry.weight) return entry.gateway;
    ticket -= entry.weight;
  }
  return eligible[eligible.length - 1].gateway;
}
