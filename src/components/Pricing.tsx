"use client";

import { PricingTab } from "@/components/ui/pricing-tab";
import { PurchaseButton, PurchaseOptions } from "./Purchase";
import type { BillingPreview } from "./useBillingPreview";
import css from "./PaymentOptions.module.css";
import { useState } from "react";
import {
  Check,
  ChevronDown,
  Coins,
  LockKeyhole,
  TicketsPlane,
} from "lucide-react";
import { CREDIT_PACKS, formatUsd } from "@/lib/payments/catalog";
import {
  formatPlanDate,
  openBillingPortal,
  useBillingStatus,
} from "@/lib/payments/client";
import { pilotFeatures, plans, visaFeeContext } from "@/lib/pricing";
import { Modal } from "./shared";
import styles from "./Pricing.module.css";

type PricingProps = {
  signIn?: () => void;
  startWithCredits?: boolean;
  preview?: BillingPreview;
};

export default function Pricing({
  close,
  ...props
}: PricingProps & { close: () => void }) {
  return (
    <Modal title="Gateleaf pricing" close={close} className={styles.dialog}>
      <PricingContent {...props} close={close} />
    </Modal>
  );
}

export function PricingContent({
  close,
  preview,
  signIn,
  startWithCredits,
}: PricingProps & { close?: () => void }) {
  const { status, failed, refresh } = useBillingStatus();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const current = status ? status.current : preview?.current;
  const signedIn = status?.signedIn ?? Boolean(preview);
  // The workspace preview predates any AI work in this tab.
  const balance = status?.creditBalance;

  async function go(action: () => Promise<{ message: string } | null>) {
    if (busy) return;
    setBusy(true);
    setProblem("");
    try {
      const failure = await action();
      if (failure) setProblem(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.body}>
      {failed && (
        <p role="alert">
          Couldn’t refresh billing. <button onClick={refresh}>Try again</button>
        </p>
      )}
      {problem && (
        <p className={styles.problem} role="alert">
          {problem}
        </p>
      )}
      {signedIn && (
        <div
          className={styles.balance}
          role="group"
          aria-label="Credit balance"
        >
          <span className={styles.coin}>
            <Coins size={20} aria-hidden="true" />
          </span>
          <div className={styles.balanceText}>
            <strong>
              {balance === undefined
                ? failed ? "Credit balance unavailable" : "Checking credits…"
                : balance.toLocaleString("en-US") + " credits"}
            </strong>
            {current ? (
              <span>
                {current.planName} ·{" "}
                {status?.subscription?.cancelAtPeriodEnd ||
                status?.subscription?.status === "cancelled"
                  ? "Ends"
                  : status?.subscription
                    ? "Renews"
                    : "Paid through"}{" "}
                {formatPlanDate(current.endsAt)}
              </span>
            ) : (
              <span>No active plan</span>
            )}
          </div>
          {status?.canManage && (
            <button
              className={styles.manage}
              type="button"
              disabled={busy}
              onClick={() => void go(openBillingPortal)}
            >
              {busy ? "Opening billing…" : "Manage billing"}
            </button>
          )}
        </div>
      )}
      {status?.subscription?.status === "on_hold" && (
        <p className={styles.problem} role="alert">
          Your last renewal payment failed. Update your card in Manage billing.
        </p>
      )}
      <p className={css.terms}>
        Signed in, each successful plan or refinement, document or note review,
        and itinerary rewrite costs 1 credit. Briefs and guest planning are free.
        Credits are sold separately to active subscribers.
      </p>
      <PricingTab
        startWithCredits={startWithCredits}
        credits={
          signedIn && current ? (
            <section className={css.offers} aria-label="Credit packs">
              <PurchaseOptions signIn={signIn}>
                {CREDIT_PACKS.map((pack) => (
                  <article
                    key={pack.id}
                    className={css.row}
                    aria-label={pack.name}
                  >
                    <TicketsPlane
                      size={32}
                      className={css.symbol}
                      aria-hidden="true"
                    />
                    <div className={css.info}>
                      <strong>
                        {pack.name}
                        {pack.id === CREDIT_PACKS[1].id && (
                          <span className={css.recommended}>Recommended</span>
                        )}
                      </strong>
                      {balance !== undefined && (
                        <span>
                          {(balance + pack.credits).toLocaleString("en-US")}{" "}
                          credits after purchase
                        </span>
                      )}
                      {pack.displayPriceCents && (
                        <span>{formatUsd(pack.displayPriceCents)} USD · Pay {formatUsd(pack.priceCents)} at checkout before tax</span>
                      )}
                    </div>
                    {status?.creditPackIds?.includes(pack.id) ? <PurchaseButton
                      offer={pack.id}
                      label={pack.displayPriceCents ? `Buy now, ${pack.name}` : `Buy for ${formatUsd(pack.priceCents)}, ${pack.name}`}
                      className={css.buy}
                    >
                      {pack.displayPriceCents ? "Buy now" : `Buy for ${formatUsd(pack.priceCents)}`}
                    </PurchaseButton> : (
                      <div className={css.info}>
                        {!pack.displayPriceCents && <strong>{formatUsd(pack.priceCents)} USD</strong>}
                        <span>Unavailable</span>
                      </div>
                    )}
                  </article>
                ))}
              </PurchaseOptions>
              <p className={css.terms}>
                <LockKeyhole size={15} aria-hidden="true" /> One-time payment in
                USD. Tax may apply.
              </p>
            </section>
          ) : undefined
        }
        plans={
          <div className={styles.body}>
            <section aria-label="Monthly plans">
              <div className={styles.planHeading}>
                <span>Monthly plans</span>
                <span>Prices in USD</span>
              </div>
              <div className={css.offers}>
                <PurchaseOptions signIn={signIn}>
                  {plans.map((plan) => (
                    <article
                      key={plan.key}
                      className={css.row}
                      aria-label={plan.name + " plan"}
                    >
                      <div className={css.info}>
                        <strong>
                          {plan.name}
                          {plan.featured && (
                            <span className={css.recommended}>Recommended</span>
                          )}
                        </strong>
                        <span>{plan.description}</span>
                      </div>
                      <div className={css.price}>
                        <strong>{formatUsd(plan.priceCents)}</strong>
                        <span>USD / month</span>
                      </div>
                      {current?.planId === plan.key ? (
                        <span className={css.current}>Current plan</span>
                      ) : (
                        !current && (
                          <PurchaseButton
                            offer={plan.key}
                            label={`Choose ${plan.name}`}
                            className={css.buy}
                          >
                            Choose {plan.name}
                          </PurchaseButton>
                        )
                      )}
                    </article>
                  ))}
                </PurchaseOptions>
              </div>
            </section>
            <p className={styles.fees}>{visaFeeContext} Plans renew monthly until you cancel.</p>
            <details className={styles.included}>
              <summary>
                Included in every plan{" "}
                <ChevronDown size={16} aria-hidden="true" />
              </summary>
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

        {close && (
          <button type="button" onClick={close}>
            Continue to workspace
          </button>
        )}
      </div>
    </div>
  );
}
