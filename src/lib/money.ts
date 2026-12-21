// Trip-cost estimates are rough per-person amounts in US dollars (GL-060).

const us = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** "$45", "$1,240". */
export const dollars = (value: number) => "$" + us.format(Math.round(value));

/** "$45–70", or "$45" when both ends round to the same dollar. */
export function dollarRange(low: number, high: number) {
  const from = Math.round(low);
  const to = Math.round(high);
  return from === to ? dollars(from) : `${dollars(from)}–${us.format(to)}`;
}

// Before 20 December 2026 day estimates were rupees (estimateInr). Saved
// trips, backups and shared links still hold them, so they are converted on
// read at one fixed rate: the ECB reference rate of 18 December 2026, ₹92.31
// to the US dollar. Typed budgets in lakh or ₹ are shown in dollars the same
// way.
export const legacyInrPerUsd = 92.31;
export const dollarsFromRupees = (value: number) =>
  Math.round(value / legacyInrPerUsd);

export const maxDayEstimateUsd = 10_000;

type Estimate = { low: number; high: number };
const amount = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;

/**
 * A saved day that still carries a rupee estimate gets the dollar one
 * instead. Anything else passes through unchanged for the schema to judge.
 */
export function withDollarEstimate(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return value;
  if (!("estimateInr" in value)) return value;
  const { estimateInr, ...day } = value as Record<string, unknown> & {
    estimateInr?: Partial<Estimate>;
  };
  if (
    !("estimateUsd" in day) &&
    estimateInr &&
    amount(estimateInr.low) &&
    amount(estimateInr.high)
  ) {
    const low = Math.min(dollarsFromRupees(estimateInr.low!), maxDayEstimateUsd);
    const high = Math.min(dollarsFromRupees(estimateInr.high!), maxDayEstimateUsd);
    if (high > 0) day.estimateUsd = { low: Math.min(low, high), high };
  }
  return day;
}
