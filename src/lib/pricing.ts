// Monthly plans in US dollars, the same plans and prices as VidLash and
// Siftwake (decision GL-059; the landing mirrors it as LD-007). Checkout isn't
// available yet, so nothing is charged today. The fields match the shared Dodo
// catalog (`MONTHLY_PLANS`, GL-090, on the unmerged payments/dodo-checkout
// branch), which can replace this list when checkout ships. The landing page
// keeps its own copy of the same figures.
export const plans = [
  {
    key: "starter",
    name: "Starter",
    priceCents: 9_900,
    featured: false,
    description: "For a couple or a family planning their Japan trip.",
  },
  {
    key: "business",
    name: "Business",
    priceCents: 49_900,
    featured: true,
    description: "For frequent travellers and groups planning several trips.",
  },
  {
    key: "enterprise",
    name: "Enterprise",
    priceCents: 99_900,
    featured: false,
    description: "For travel agents and companies preparing many visa files.",
  },
] as const;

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
