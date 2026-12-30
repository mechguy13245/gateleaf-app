"use client";

import Link from "next/link";
import { ArrowLeft, CircleAlert, LockKeyhole } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { CREDIT_PACKS, formatUsd, MONTHLY_PLANS } from "./catalog";
import { startCheckout } from "./client";
import { rememberPlan } from "./landing-checkout";
import css from "./plan-review.module.css";

export function CheckoutStart({
  selected,
  login,
  resuming,
  confirm = false,
  manageHref = "/billing",
}: {
  selected: string;
  login: string;
  resuming: boolean;
  confirm?: boolean;
  manageHref?: string;
}) {
  const pack = CREDIT_PACKS.find((item) => item.id === selected);
  const offer = pack ?? MONTHLY_PLANS.find((plan) => plan.key === selected);
  const started = useRef(false);
  const busy = useRef(false);
  const [opening, setOpening] = useState(!confirm);
  const [problem, setProblem] = useState<{ message: string; code: string | null } | null>(null);

  const launch = useCallback(async () => {
    if (!offer || busy.current) return;
    busy.current = true;
    setOpening(true);
    setProblem(null);
    const failure = await startCheckout(selected, { replace: true });
    if (!failure) return;
    if (failure.code === "sign_in_required" && !resuming && !confirm) {
      rememberPlan(selected);
      window.location.replace(login);
      return;
    }
    busy.current = false;
    setOpening(false);
    setProblem(failure);
  }, [offer, selected, login, resuming, confirm]);

  useEffect(() => {
    if (confirm) return;
    const timer = window.setTimeout(() => {
      if (started.current) return;
      started.current = true;
      void launch();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [confirm, launch]);

  const needsSignIn = problem?.code === "sign_in_required";
  const mustManage = problem?.code === "already_subscribed" || problem?.code === "active_plan_required" ||
    problem?.code === "payment_processing";
  const canRetry = offer && problem && !needsSignIn && !mustManage &&
    problem.code !== "checkout_under_review" && problem.code !== "unknown_plan";

  return (
    <main className={css.checkoutShell}>
      <section className={css.checkoutPanel} aria-labelledby="checkout-title">
        <div className={css.checkoutIcon} aria-hidden="true"><LockKeyhole size={21} /></div>
        <h1 id="checkout-title">{offer ? offer.name : "Choose a plan"}</h1>
        {offer && (
          <>
            <p className={css.checkoutPrice}>
              <strong>{formatUsd(offer.priceCents)}</strong>
              <span>USD{pack ? " one time" : " / month"}</span>
            </p>
            <p className={css.checkoutTax}>Plus applicable taxes</p>
          </>
        )}
        {offer && opening && !problem && (
          <div role="status" className={css.checkoutStatus}>
            <span className={css.spinner} aria-hidden="true" />
            <span>Opening secure checkout…</span>
          </div>
        )}
        {offer && confirm && !opening && !problem && (
          <button className={css.checkoutPrimary} type="button" onClick={() => void launch()}>
            Continue to checkout
          </button>
        )}
        {problem && (
          <div role="alert" className={css.checkoutWarning}>
            <CircleAlert size={19} aria-hidden="true" />
            <div>
              <strong>{needsSignIn ? "Sign in to continue" : mustManage ? "Check your plan" :
                problem.code === "checkout_closed" ? "Checkout closed" : "Checkout couldn’t open"}</strong>
              <p>{problem.message}</p>
            </div>
          </div>
        )}
        {canRetry && (
          <button className={css.checkoutPrimary} type="button" onClick={() => void launch()}>
            Try again
          </button>
        )}
        {needsSignIn && (
          <a className={css.checkoutPrimary} href={login} onClick={() => rememberPlan(selected)}>
            Sign in
          </a>
        )}
        <footer className={css.checkoutFooter}>
          <Link href={mustManage ? manageHref : confirm ? "/billing/credits" : "/billing"}><ArrowLeft size={16} aria-hidden="true" />{mustManage ? "Go to billing" : confirm ? "Back to credit packs" : "Back to plans"}</Link>
          {problem && <a href="mailto:team@helion.agency">Billing support</a>}
        </footer>
      </section>
    </main>
  );
}
