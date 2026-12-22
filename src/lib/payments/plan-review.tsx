"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { CREDIT_PACKS, formatUsd, MONTHLY_PLANS } from "./catalog";
import { BILLING_COPY, openBillingPortal, startCheckout, useBillingStatus } from "./client";
import { rememberPlan } from "./landing-checkout";
import { CreditPackCards } from "./credit-pack-cards";
import css from "./plan-review.module.css";

export function PlanReview({
  app,
  selected,
  login,
  site,
  summary,
  autoCheckout = false,
}: {
  app: string;
  selected: string;
  login: string;
  site: string;
  summary: string;
  autoCheckout?: boolean;
}) {
  const { status, failed, refresh } = useBillingStatus();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const plan = MONTHLY_PLANS.find((p) => p.key === selected);
  const pack = CREDIT_PACKS.find((p) => p.id === selected);
  const offer = status?.plans?.find(
    (p) =>
      p.key === selected &&
      p.priceCents === plan?.priceCents &&
      p.currency === "USD" &&
      p.interval === "month",
  );
  const offerId = pack?.id ?? offer?.id;
  const held =
    !pack &&
    (!!status?.current ||
      ["active", "on_hold", "past_due", "paused"].includes(status?.subscription?.status ?? ""));
  const attempted = useRef(false);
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
  const go = useCallback(
    async (manage: boolean) => {
      if (lock.current || (!manage && !offerId)) return;
      lock.current = true;
      setBusy(true);
      setError("");
      try {
        const problem = manage ? await openBillingPortal() : await startCheckout(offerId!);
        if (problem) {
          setError(problem.message);
          void refresh();
        }
      } finally {
        lock.current = false;
        setBusy(false);
      }
    },
    [offerId, refresh],
  );
  useEffect(() => {
    if (!autoCheckout || !status?.signedIn || failed || held || !offerId || attempted.current)
      return;
    const timer = window.setTimeout(() => {
      attempted.current = true;
      void go(false);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [autoCheckout, status, offerId, failed, held, go]);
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
          ) : !status.signedIn ? (
            <>
              <p>Sign in to continue to Dodo Payments.</p>
              <a className={css.action} href={login} onClick={() => rememberPlan(selected)}>
                Sign in to {app} →
              </a>
            </>
          ) : offerId ? (
            <>
              {!status.live && <p>{BILLING_COPY.testMode}</p>}
              <button disabled={busy} onClick={() => void go(false)}>
                {busy ? "Opening Dodo Payments…" : "Checkout with Dodo"}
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
      <CreditPackCards />
      <footer>
        <Link href="/">Back to {app}</Link>
        <a href={site + "/#pricing"}>Plan details</a>
        <a href="mailto:team@helion.agency">Billing help</a>
      </footer>
    </main>
  );
}
