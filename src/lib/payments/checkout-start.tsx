"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { CREDIT_PACKS, formatUsd, MONTHLY_PLANS } from "./catalog";
import { startCheckout } from "./client";
import { rememberPlan } from "./landing-checkout";
import css from "./plan-review.module.css";

export function CheckoutStart({
  selected,
  login,
  resuming,
}: {
  selected: string;
  login: string;
  resuming: boolean;
}) {
  const pack = CREDIT_PACKS.find((item) => item.id === selected);
  const offer = pack ?? MONTHLY_PLANS.find((plan) => plan.key === selected);
  const started = useRef(false);
  const busy = useRef(false);
  const [problem, setProblem] = useState<{ message: string; code: string | null } | null>(null);

  const launch = useCallback(async () => {
    if (!offer || busy.current) return;
    busy.current = true;
    setProblem(null);
    const failure = await startCheckout(selected, { replace: true });
    if (!failure) return;
    if (failure.code === "sign_in_required" && !resuming) {
      rememberPlan(selected);
      window.location.replace(login);
      return;
    }
    busy.current = false;
    setProblem(failure);
  }, [offer, selected, login, resuming]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (started.current) return;
      started.current = true;
      void launch();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [launch]);

  const canRetry =
    problem &&
    [
      null,
      "checkout_failed",
      "checkout_pending",
      "gateway_unavailable",
      "billing_error",
      "billing_unavailable",
    ].includes(problem.code);
  const needsSupport =
    problem &&
    [
      "checkout_unavailable",
      "checkout_under_review",
      "gateway_unavailable",
      "other_checkout",
    ].includes(problem.code ?? "");
  return (
    <main className={css.review}>
      <section className={css.card}>
        <h1>{offer ? offer.name : "Choose a plan"}</h1>
        {offer && (
          <p>
            {formatUsd(offer.priceCents)} USD{pack ? " once" : " per month"} plus applicable taxes.
          </p>
        )}
        {offer && !problem && (
          <p role="status" className={css.handoff}>
            <span className={css.spinner} aria-hidden="true" />
            Opening secure checkout…
          </p>
        )}
        {problem && <p role="alert">{problem.message}</p>}
        {canRetry && (
          <button type="button" onClick={() => void launch()}>
            Retry checkout
          </button>
        )}
        {problem?.code === "sign_in_required" && (
          <a className={css.action} href={login} onClick={() => rememberPlan(selected)}>
            Sign in to continue
          </a>
        )}
        {(!offer || problem) && (
          <p>
            <Link href="/billing">Back to plans</Link>
            {needsSupport && (
              <>
                {" "}
                · <a href="mailto:team@helion.agency">Billing support</a>
              </>
            )}
          </p>
        )}
      </section>
    </main>
  );
}
