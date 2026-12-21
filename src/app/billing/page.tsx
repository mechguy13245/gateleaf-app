import { PlanReview } from "../../lib/payments/plan-review";
export const metadata = {
  title: "Billing · Gateleaf",
  robots: { index: false, follow: false },
};
export default async function Billing({
  searchParams,
}: {
  searchParams: Promise<{ plan?: string }>;
}) {
  const selected = (await searchParams).plan ?? "";

  return (
    <PlanReview
      app="Gateleaf"
      selected={selected}
      site="https://gateleaf-landing.vercel.app"
      login="/#signin"
      summary="Plan a Japan trip, check your dates and prepare your visa itinerary. Visa fees are separate."
    />
  );
}
