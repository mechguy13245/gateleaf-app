import { PLAN_KEYS, type CreditPack, type Plan, type PlanKey } from "./types";

/** The shared monthly catalog. Every app sells exactly these plans in USD. */
export const MONTHLY_PLANS: readonly {
  key: PlanKey;
  name: string;
  priceCents: number;
}[] = [
  { key: "starter", name: "Starter", priceCents: 9_900 },
  { key: "business", name: "Business", priceCents: 49_900 },
  { key: "enterprise", name: "Enterprise", priceCents: 99_900 },
];

// Retain the exact offer for payments that were already opened.
const RETIRED_CREDIT_PACKS = [
  { id: "credit-100", name: "100 credits", priceCents: 999, credits: 100 },
  { id: "credit-500", name: "500 credits", priceCents: 4999, credits: 500 },
  { id: "credit-1000", name: "1,000 credits", priceCents: 9999, credits: 1000 },
  { id: "credit-50000", name: "50,000 credits", priceCents: 499_900, credits: 50_000 },
  { id: "credit-100000", name: "100,000 credits", priceCents: 999_900, credits: 100_000 },
  { id: "credit-50000-2999", name: "50,000 credits", priceCents: 299_900, credits: 50_000 },
  { id: "credit-100000-4998", name: "100,000 credits", priceCents: 499_800, credits: 100_000 },
] as const satisfies readonly CreditPack[];

export const CREDIT_PACKS: readonly CreditPack[] = [
  { id: "credit-10000", name: "10,000 credits", priceCents: 99_900, credits: 10_000 },
  { id: "credit-50000-1999", name: "50,000 credits", priceCents: 199_900, credits: 50_000 },
  { id: "credit-100000-2999", name: "100,000 credits", priceCents: 299_900, credits: 100_000 },
];

export const CREDIT_PACKS_FOR_RECONCILIATION: readonly CreditPack[] = [
  ...CREDIT_PACKS,
  ...RETIRED_CREDIT_PACKS,
];

export function receiptedCreditPack(id: string): CreditPack | undefined {
  return CREDIT_PACKS_FOR_RECONCILIATION.find((pack) => pack.id === id);
}


/** Binds the shared catalog to an app's own stable plan IDs. */
export function definePlans(ids: Record<PlanKey, string>): Plan[] {
  const seen = new Set<string>();
  return PLAN_KEYS.map((key) => {
    const entry = MONTHLY_PLANS.find((plan) => plan.key === key);
    const id = ids[key];
    if (!entry || !/^[a-z0-9-]{1,40}$/.test(id) || seen.has(id)) {
      throw new Error(`Invalid plan ID for ${key}`);
    }
    seen.add(id);
    return { id, key, name: entry.name, priceCents: entry.priceCents };
  });
}

/** "$99" for whole dollars, otherwise "$99.50". */
export function formatUsd(cents: number) {
  const dollars = cents / 100;
  return (
    "$" +
    dollars.toLocaleString("en-US", {
      minimumFractionDigits: cents % 100 ? 2 : 0,
      maximumFractionDigits: 2,
    })
  );
}
