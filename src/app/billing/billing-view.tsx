import { PlanReview } from "../../lib/payments/plan-review";
export async function BillingView({
  searchParams,
  autoCheckout = false,
}: {
  autoCheckout?: boolean;
  searchParams: Promise<{ plan?: string }>;
}) {
  const selected = (await searchParams).plan ?? "";

  return (
    <PlanReview
      app="Gateleaf"
      selected={typeof selected === "string" ? selected : ""}
      autoCheckout={autoCheckout}
      site="https://gateleaf-landing.vercel.app"
      login="/#signin"
      summary="Plan a Japan trip, check your dates and prepare your visa itinerary. Visa fees are separate."
    />
  );
}
