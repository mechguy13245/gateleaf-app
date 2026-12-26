import { PricingCard } from "@/components/ui/pricing-card";
import { PricingSection } from "@/components/ui/pricing-section";
import { PricingTab } from "@/components/ui/pricing-tab";
import { CreditPackCards } from "@/lib/payments/credit-pack-cards";
import { useState } from "react";
import { ArrowRight, Check, ChevronDown, Coins } from "lucide-react";
import { formatUsd } from "@/lib/payments/catalog";
import {
  formatPlanDate,
  openBillingPortal,
  useBillingStatus,
} from "@/lib/payments/client";
import { pilotFeatures, plans, visaFeeContext } from "@/lib/pricing";
import { Modal } from "./shared";
import styles from "./Pricing.module.css";

export default function Pricing({ close }: { close: () => void }) {
  const { status } = useBillingStatus();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const current = status?.current ?? null;

  async function go(action: () => Promise<{ message: string } | null>) {
    if (busy) return;
    setBusy(true);
    setProblem("");
    const failure = await action();
    if (failure) {
      setProblem(failure.message);
      setBusy(false);
    }
  }

  return (
    <Modal title="Gateleaf pricing" close={close} className={styles.dialog}>
      <div className={styles.body}>
        {problem && (
          <p className={styles.problem} role="alert">
            {problem}
          </p>
        )}
        {status?.signedIn && (
          <div className={styles.balance} role="group" aria-label="Credit balance">
            <span className={styles.coin}><Coins size={20} aria-hidden="true" /></span>
            <div className={styles.balanceText}>
              <strong>{(status.creditBalance ?? 0).toLocaleString("en-US")} credits</strong>
              {current ? (
                <span>
                  {current.planName} ·{" "}
                  {status.subscription?.cancelAtPeriodEnd || status.subscription?.status === "cancelled"
                    ? "Ends" : "Renews"}{" "}{formatPlanDate(current.endsAt)}
                </span>
              ) : <span>Credit balance</span>}
            </div>
            {status.canManage && (
              <button className={styles.manage} type="button" disabled={busy} onClick={() => void go(openBillingPortal)}>
                {busy ? "Opening billing…" : "Manage billing"}
              </button>
            )}
          </div>
        )}
        {status?.subscription?.status === "on_hold" && (
          <p className={styles.problem} role="alert">
            Your last renewal payment failed. Update your card in Manage
            billing.
          </p>
        )}
        <PricingTab
          credits={status?.signedIn && current ? <CreditPackCards /> : undefined}
          plans={
            <div className={styles.body}>
              <section aria-label="Monthly plans">
                <div className={styles.planHeading}>
                  <span>Monthly plans</span>
                  <span>Prices in USD</span>
                </div>
                <PricingSection>
                  {plans.map((plan) => (
                    <PricingCard
                      key={plan.key}
                      name={plan.name}
                      price={formatUsd(plan.priceCents)}
                      period="USD / month"
                      description={plan.description}
                      badge={plan.featured ? "Recommended" : undefined}
                      action={current?.planId === plan.key ? <span className={styles.current}>Current plan</span> : (
                        <a className={plan.featured ? `${styles.choose} ${styles.primary}` : styles.choose} href={`/billing/start?plan=${plan.key}`}>
                          Choose {plan.name} <ArrowRight size={15} aria-hidden="true" />
                        </a>
                      )}
                    />
                  ))}
                </PricingSection>
              </section>
              <p className={styles.fees}>{visaFeeContext}</p>
              <details className={styles.included}>
                <summary>Included in every plan <ChevronDown size={16} aria-hidden="true" /></summary>
                <ul>
                  {pilotFeatures.map((feature) => (
                    <li key={feature}>
                      <Check aria-hidden size={16} /> {feature}
                    </li>
                  ))}
                </ul>
              </details>
            </div>
          }
        />
        <div className={styles.footer}>
          <span>Cancel anytime in Manage billing.</span>
          <button type="button" onClick={close}>Continue to workspace</button>
        </div>
      </div>
    </Modal>
  );
}
