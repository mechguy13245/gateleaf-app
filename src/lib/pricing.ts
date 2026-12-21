import { MONTHLY_PLANS } from "./payments/catalog";
export { formatUsd } from "./payments/catalog";
const descriptions = {
  starter: "For a couple or a family planning their Japan trip.",
  business: "For frequent travellers and groups planning several trips.",
  enterprise: "For travel agents and companies preparing many visa files.",
};
export const plans = MONTHLY_PLANS.map(plan => ({
  ...plan, featured: plan.key === "business", description: descriptions[plan.key],
}));

// The government visa fee and VFS service charge per applicant (₹500 and
// ₹800, VFS Global Japan India, checked 19 December 2026) at the ECB
// reference rate of 18 December 2026, ₹92.31 to the dollar. Shown as context
// only; travellers pay it to VFS, never to Gateleaf.
export const visaFeeContext =
  "Visa fees are separate: about $14 per person, paid at VFS.";

export const pilotFeatures = [
  "Plan your Japan trip with AI",
  "Check flight and hotel dates",
  "Prepare your Japan visa itinerary (Schedule of Stay)",
  "Track each traveller’s checklist",
] as const;
