"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { formatUsd, MONTHLY_PLANS } from "./catalog";
import { BILLING_COPY, openBillingPortal, startCheckout, useBillingStatus } from "./client";
import { rememberPlan } from "./landing-checkout";
import css from "./plan-review.module.css";

export function PlanReview({
  app,
  selected,
  login,
  site,
  summary,
}: {
  app: string;
  selected: string;
  login: string;
  site: string;
  summary: string;
}) {
  const { status, failed, refresh } = useBillingStatus();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const plan = MONTHLY_PLANS.find((p) => p.key === selected);
  const offer = status?.plans?.find(
    (p) =>
      p.key === selected &&
      p.priceCents === plan?.priceCents &&
      p.currency === "USD" &&
      p.interval === "month",
  );
  const held =
    !!status?.current ||
    ["active", "on_hold", "past_due", "paused"].includes(status?.subscription?.status ?? "");
  useEffect(() => {
    const resume = () => {
      lock.current = false;
      setBusy(false);
      void refresh();
    };
    window.addEventListener("focus", resume);
    window.addEventListener("pageshow", resume);
    return () => {
      window.removeEventListener("focus", resume);
      window.removeEventListener("pageshow", resume);
    };
  }, [refresh]);
  async function go(manage: boolean) {
    if (lock.current || (!manage && !offer)) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const problem = manage ? await openBillingPortal() : await startCheckout(offer!.id);
      if (problem) {
        setError(problem.message);
        void refresh();
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <main className={css.review}>
      <Link href="/" className={css.brand}>
        {app}
      </Link>
      <section className={css.card}>
        <span className={css.label}>Monthly subscription</span>
        <h1>{plan ? app + " " + plan.name : "Choose your plan"}</h1>
        <nav aria-label="Monthly plans">
          {MONTHLY_PLANS.map((p) => (
            <Link
              key={p.key}
              href={"/billing?plan=" + p.key}
              aria-current={p.key === plan?.key ? "page" : undefined}
            >
              {p.name}
              <strong>{formatUsd(p.priceCents)}</strong>
            </Link>
          ))}
        </nav>
        <p>{summary}</p>
        {plan && (
          <p>
            <strong>{formatUsd(plan.priceCents)} USD per month</strong> plus applicable taxes. Your
            subscription renews monthly until you cancel in Manage billing.
          </p>
        )}
        <div aria-live="polite">
          {failed ? (
            <>
              <p>{BILLING_COPY.error}</p>
              <button onClick={() => void refresh()}>Check again</button>
            </>
          ) : !status ? (
            <p>Checking availability…</p>
          ) : held ? (
            <p>
              {status.current
                ? "Your current plan is " + status.current.planName + "."
                : "Your subscription is being confirmed or needs attention. Check billing before paying again."}
            </p>
          ) : !status.checkoutAvailable ? (
            <p>{BILLING_COPY.unavailable}</p>
          ) : !status.signedIn ? (
            <>
              <p>Sign in to review your plan before payment.</p>
              <a className={css.action} href={login} onClick={() => plan && rememberPlan(plan.key)}>
                Sign in to {app} →
              </a>
            </>
          ) : plan && offer ? (
            <>
              {!status.live && <p>{BILLING_COPY.testMode}</p>}
              <button disabled={busy} onClick={() => void go(false)}>
                {busy ? "Opening checkout…" : "Subscribe to " + plan.name}
              </button>
            </>
          ) : plan ? (
            <p role="alert">
              This offer has changed. Please check the current price before paying.
            </p>
          ) : null}
          {status?.canManage && (
            <button disabled={busy} onClick={() => void go(true)}>
              Manage billing
            </button>
          )}
          {error && <p role="alert">{error}</p>}
        </div>
        <p className={css.help}>
          Dodo Payments handles checkout. You confirm the amount before payment.
        </p>
      </section>
      <footer>
        <Link href="/">Back to {app}</Link>
        <a href={site + "/#pricing"}>Plan details</a>
        <a href="mailto:team@helion.agency">Billing help</a>
      </footer>
    </main>
  );
}
