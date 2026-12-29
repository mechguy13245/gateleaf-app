import Link from "next/link";
import { CREDIT_PACKS } from "@/lib/payments/catalog";
import { PricingContent } from "@/components/Pricing";
import styles from "@/components/Pricing.module.css";

export async function BillingView({
  searchParams,
}: {
  searchParams: Promise<{ plan?: string }>;
}) {
  const { plan } = await searchParams;
  return (
    <main className={styles.page}>
      <header>
        <Link href="/" className="brand">
          Gateleaf
        </Link>
        <Link href="/">Back to workspace</Link>
      </header>
      <h1>Plans and credits</h1>
      <PricingContent
        startWithCredits={CREDIT_PACKS.some((item) => item.id === plan)}
      />
      <a href="mailto:team@helion.agency">Billing support</a>
    </main>
  );
}
