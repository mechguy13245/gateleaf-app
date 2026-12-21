import { useState } from "react";
import { Check } from "lucide-react";
import { formatUsd } from "@/lib/payments/catalog";
import {
  BILLING_COPY,
  formatPlanDate,
  openBillingPortal,
  startCheckout,
  useBillingStatus,
} from "@/lib/payments/client";
import { pilotFeatures, plans, visaFeeContext } from "@/lib/pricing";
import { Modal } from "./shared";
import styles from "./Pricing.module.css";

const HOLDS_PLAN = ["active", "on_hold", "past_due", "paused"];

export default function Pricing({
  close,
  signIn,
}: {
  close: () => void;
  signIn: () => void;
}) {
  const { status } = useBillingStatus();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const available = !!status?.checkoutAvailable;
  const current = status?.current ?? null;
  const holdsPlan =
    !!current || HOLDS_PLAN.includes(status?.subscription?.status ?? "");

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
    <Modal title="Gateleaf pricing" close={close} wide>
      <div className={styles.body}>
        <p className={styles.lede}>Monthly plans · Prices in US dollars</p>
        {problem && (
          <p className={styles.problem} role="alert">
            {problem}
          </p>
        )}
        {current && (
          <p className={styles.current} role="status">
            Your {current.planName} plan is active until{" "}
            {formatPlanDate(current.endsAt)}.{" "}
            {status?.subscription?.cancelAtPeriodEnd ||
            status?.subscription?.status === "cancelled"
              ? "It won’t renew."
              : "It renews automatically."}
          </p>
        )}
        {status?.subscription?.status === "on_hold" && (
          <p className={styles.problem} role="alert">
            Your last renewal payment failed. Update your card in Manage
            billing.
          </p>
        )}
        <div className={styles.grid}>
          {plans.map((plan) => {
            const id = plan.key;
            return (
              <article
                className={
                  plan.featured
                    ? `${styles.plan} ${styles.featured}`
                    : styles.plan
                }
                key={plan.key}
                aria-label={`${plan.name} plan`}
              >
                <div className={styles.planHead}>
                  <h3>{plan.name}</h3>
                  {plan.featured && (
                    <span className={styles.tag}>Featured plan</span>
                  )}
                </div>
                <p className={styles.planNote}>{plan.description}</p>
                <p className={styles.price}>
                  <strong>{formatUsd(plan.priceCents)}</strong>
                  <span>/ month</span>
                </p>
                {current?.planId === id ? (
                  <p className={styles.planNote}>Your current plan</p>
                ) : available && status?.signedIn && !holdsPlan ? (
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => void go(() => startCheckout(id))}
                  >
                    Subscribe to {plan.name}
                  </button>
                ) : null}
              </article>
            );
          })}
        </div>
        {available && status && !status.signedIn && (
          <p className={styles.planNote}>
            Sign in to subscribe.{" "}
            <button className="border-btn" onClick={signIn}>
              Sign in
            </button>
          </p>
        )}
        {available && status?.canManage && (
          <button
            className="border-btn"
            disabled={busy}
            onClick={() => void go(openBillingPortal)}
          >
            Manage billing
          </button>
        )}
        <p className={styles.fees}>{visaFeeContext}</p>
        <div className={styles.availability}>
          {available ? (
            <p>
              {BILLING_COPY.usdOnly}
              {status?.live ? "" : ` ${BILLING_COPY.testMode}`}
            </p>
          ) : (
            <p>{BILLING_COPY.unavailable}</p>
          )}
        </div>
        <div className={styles.included}>
          <h4>Every plan includes</h4>
          <ul>
            {pilotFeatures.map((feature) => (
              <li key={feature}>
                <Check aria-hidden size={16} /> {feature}
              </li>
            ))}
          </ul>
        </div>
        <button className="primary" onClick={close}>
          Continue to workspace
        </button>
      </div>
    </Modal>
  );
}
