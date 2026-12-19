// Planned pilot pricing (decision GL-054). Nothing is charged today and
// checkout is not available. Change the planned price here once it is
// confirmed; the landing page keeps its own copy of the same figures.
export const plannedTripPrice = {
  amountInr: 799,
  travellers: 4,
} as const;

export function formatInr(amount: number) {
  return "₹" + amount.toLocaleString("en-IN");
}

// Approximate government + VFS cost per applicant (₹500 visa fee and ₹800
// VFS service charge, VFS Global Japan India, checked 19 December 2026).
// Shown as context only; travellers pay it to VFS, never to Gateleaf.
export const visaFeeContext =
  "Visa fees are separate: about ₹1,300 per person, paid at VFS.";

export const pilotFeatures = [
  "Plan your Japan trip with AI",
  "Check flight and hotel dates",
  "Prepare your Japan visa itinerary (Schedule of Stay)",
  "Track each traveller’s checklist",
] as const;
