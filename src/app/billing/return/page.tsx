import Link from "next/link";
import type { Metadata } from "next";
import CheckoutReturn from "@/components/CheckoutReturn";

export const metadata: Metadata = {
  title: "Your plan · Gateleaf",
  robots: { index: false, follow: false },
};

/** Customers land here from the hosted checkout. The plan turns on once the payment is confirmed. */
export default async function BillingReturn({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const value = (key: string) =>
    typeof query[key] === "string" ? (query[key] as string) : null;
  return (
    <main className="shell billing-return">
      <Link className="brand" href="/">
        Gateleaf
      </Link>
      <CheckoutReturn key={value("checkout")}
        checkoutId={value("checkout")}
        gatewayStatus={value("status")}
      />
    </main>
  );
}
