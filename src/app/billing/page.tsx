import { BillingView } from "./billing-view";

export const metadata = { title: "Billing · Gateleaf", robots: { index: false, follow: false } };
export default function Billing(props: { searchParams: Promise<{ plan?: string }> }) {
  return <BillingView {...props} />;
}
