"use client";

import Link from "next/link";
import { useState } from "react";
import { CREDIT_PACKS, formatUsd, MONTHLY_PLANS } from "./catalog";
import { BILLING_COPY, openBillingPortal, useBillingStatus } from "./client";
import { CreditPackCards } from "./credit-pack-cards";
import css from "./plan-review.module.css";

export function PlanReview({
  app,
  activePlanName,
  selected,
  site,
  summary,
}: {
  app: string;
  activePlanName?: string;
  selected: string;
  site: string;
  summary: string;
}) {
  const { status, failed, refresh } = useBillingStatus();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const plan = MONTHLY_PLANS.find((item) => item.key === selected);
  const currentPlan = activePlanName ?? status?.current?.planName;
  const pack = currentPlan ? CREDIT_PACKS.find((item) => item.id === selected) : null;

  async function manage() {
    if (busy) return;
    setBusy(true);
    setError("");
    const failure = await openBillingPortal();
    if (failure) setError(failure.message);
    setBusy(false);
  }
  return (
    <main className={css.review}>
      <Link href="/" className={css.brand}>
        {app}
      </Link>
      <section className={css.card}>
        <span className={css.label}>{pack ? "One-time purchase" : "Monthly subscription"}</span>
        <h1>{pack ? pack.name : plan ? app + " " + plan.name : "Choose your plan"}</h1>
        <nav aria-label="Monthly plans">
          {MONTHLY_PLANS.map((p) => (
            <Link
              key={p.key}
              href={"/billing/start?plan=" + p.key}
              aria-current={p.key === plan?.key ? "page" : undefined}
            >
              {p.name}
              <strong>{formatUsd(p.priceCents)}</strong>
            </Link>
          ))}
        </nav>
        {pack ? (
          <p>
            <strong>{formatUsd(pack.priceCents)} USD</strong> plus applicable taxes. Credits are
            added once payment is confirmed.
          </p>
        ) : (
          <p>{summary}</p>
        )}
        {app !== "VidLash" && status?.signedIn && typeof status.creditBalance === "number" && (
          <p>
            Credit balance <strong>{status.creditBalance.toLocaleString("en-US")}</strong>
          </p>
        )}
        {plan && (
          <p>
            <strong>{formatUsd(plan.priceCents)} USD per month</strong> plus applicable taxes. Your
            subscription renews monthly until you cancel in Manage billing.
          </p>
        )}
        <div aria-live="polite">
          {currentPlan && !pack && <p>Your current plan is {currentPlan}.</p>}
          {failed ? (
            <>
              <p>{BILLING_COPY.error}</p>
              <button onClick={() => void refresh()}>Check again</button>
            </>
          ) : (plan || pack) && (plan?.name !== currentPlan || pack) ? (
            <Link
              className={css.action}
              href={"/billing/start?plan=" + selected}
              aria-label={pack ? `Buy now · ${pack.name}` : `Get started with ${plan?.name}`}
            >
              {pack ? "Buy now" : "Get started"}
            </Link>
          ) : null}
          {status?.canManage && (
            <button disabled={busy} onClick={() => void manage()}>
              Manage billing
            </button>
          )}
          {error && <p role="alert">{error}</p>}
        </div>
        <p className={css.help}>
          Confirm the total in secure checkout before paying.
        </p>
      </section>
      {currentPlan && <CreditPackCards available={status?.creditPackIds ?? []} />}
      <footer>
        <Link href="/">Back to {app}</Link>
        <a href={site + "/#pricing"}>Plan details</a>
        <a href="mailto:team@helion.agency">Billing help</a>
      </footer>
    </main>
  );
}
