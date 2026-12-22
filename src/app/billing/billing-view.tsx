import { PlanReview } from "../../lib/payments/plan-review";
export async function BillingView({
  searchParams,
}: {
  searchParams: Promise<{ plan?: string }>;
}) {
  const selected = (await searchParams).plan ?? "";

  return (
    <PlanReview
      app="Gateleaf"
      selected={typeof selected === "string" ? selected : ""}
      site="https://gateleaf-landing.vercel.app"
      summary="Plan a Japan trip, check your dates and prepare your visa itinerary. Visa fees are separate."
    />
  );
}
