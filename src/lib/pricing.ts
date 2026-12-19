import { MONTHLY_PLANS } from "./payments/catalog";

// Monthly plans in US dollars, identical in VidLash, Gateleaf and Siftwake
// (decision GL-090). Checkout runs through the shared payments core in
// src/lib/payments; the landing page keeps its own copy of these figures.
export const plans = MONTHLY_PLANS;

export const pilotFeatures = [
  "Plan your Japan trip with AI",
  "Check flight and hotel dates",
  "Prepare your Japan visa itinerary (Schedule of Stay)",
  "Track each traveller’s checklist",
] as const;
