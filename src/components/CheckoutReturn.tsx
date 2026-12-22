"use client";

import success from "./payment-success.module.css";
import Link from "next/link";
import {
  BILLING_COPY,
  formatPlanDate,
  useCheckoutReturn,
} from "@/lib/payments/client";

export default function CheckoutReturn({
  checkoutId,
  gatewayStatus,
}: {
  checkoutId: string | null;
  gatewayStatus: string | null;
}) {
  const { state, outcome, slow, retry } = useCheckoutReturn(
    checkoutId,
    gatewayStatus,
  );
  const plan = outcome?.planName ?? "new";
  if (state === "paid" && (outcome?.period || outcome?.credits)) {
    return (
      <section aria-live="polite" className={success.receipt}>
        <svg className={success.art} viewBox="0 0 540 190" aria-hidden="true">
          <rect width="540" height="190" fill="#e7efdf" />
          <circle
            className={success.sun}
            cx="332"
            cy="94"
            r="56"
            fill="#da6040"
          />
          <path
            fill="#b6cfbc"
            d="M0 90l55-22 65 25 74 35 158-9 62-27 52-3 74-32v133H0z"
          />
          <path
            fill="#699385"
            d="M68 167Q191 120 249 53H280Q334 119 462 166Z"
          />
          <path
            fill="#fffdf0"
            d="M203 98Q227 79 249 53H280Q300 79 326 98l-31-12 2 12-24-17-9 15-15-14-22 18 4-14z"
          />
          <path
            fill="#285e4c"
            d="M0 113Q75 103 164 148Q225 169 350 153T540 114V190H0Z"
          />
          <path
            fill="#154c3d"
            d="M0 133Q91 150 190 168T364 166T540 141V190H0Z"
          />
          <path
            stroke="#fffbe9"
            opacity=".6"
            d="M180 174h122m10 0h44m-123 7h90m-133 0h20"
          />
          <path
            className={success.route}
            pathLength="1"
            fill="none"
            stroke="#154c3d"
            strokeWidth="2"
            d="M37 97Q110-9 243 31T436 61"
          />
          <g
            className={success.plane}
            transform="translate(431 58) rotate(-12)"
          >
            <path
              fill="#154c3d"
              d="M-19-7l8 4 8-1-10-15 6-1L8-5Q31-6 23 1L8 3-7 18-12 17-3 4-12 4-20 9-23 9-19 1-23-7z"
            />
          </g>
          <g className={success.stamp} stroke="#164d3b" fill="#fffbea">
            <circle cx="126" cy="109" r="48" strokeWidth="3" />
            <circle
              cx="126"
              cy="109"
              r="40"
              strokeDasharray="2 3"
              strokeWidth="2"
            />
            <path
              className={success.tick}
              pathLength="1"
              d="M105 108l15 15 28-31"
              fill="none"
              strokeWidth="7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        </svg>
        <div className={success.content}>
          <span className={success.label}>
            {outcome.live ? "Payment confirmed" : "Test payment confirmed"}
          </span>
          <h1>{outcome.credits ? `+${outcome.credits.toLocaleString("en-US")} credits added` : BILLING_COPY.paid(plan)}</h1>
          <p>
            Build your Japan itinerary, check your bookings and prepare your
            travel documents.
          </p>
          {outcome.period && (<div className={success.period}>
            <span>Paid through</span>
            <strong>{formatPlanDate(outcome.period.endsAt)}</strong>
          </div>)}
          <Link className={success.action} href="/">
            Continue to your trips <span aria-hidden="true">→</span>
          </Link>
        </div>
      </section>
    );
  }
  const heading =
    state === "paid"
      ? BILLING_COPY.paid(plan)
      : state === "inactive"
        ? BILLING_COPY.inactive
        : state === "processing"
          ? BILLING_COPY.processing
          : state === "failed"
            ? BILLING_COPY.failed
            : state === "open"
              ? BILLING_COPY.open
              : state === "signed_out"
                ? BILLING_COPY.signedOut
                : state === "missing"
                  ? BILLING_COPY.missing
                  : state === "error"
                    ? BILLING_COPY.error
                    : BILLING_COPY.checking;
  return (
    <section className="card pad" aria-live="polite">
      <h1>{heading}</h1>
      {state === "processing" && (
        <p>{slow ? BILLING_COPY.slow : BILLING_COPY.processingDetail}</p>
      )}
      {state === "open" && !slow && <p>{BILLING_COPY.checking}</p>}
      <div className="row wrap billing-actions">
        {state === "paid" && (
          <Link className="primary" href="/">
            Continue to your trips
          </Link>
        )}
        {(state === "failed" || (state === "open" && slow)) && (
          <Link className="primary" href="/#pricing">
            Choose a plan
          </Link>
        )}
        {state === "signed_out" && (
          <Link className="primary" href="/#signin">
            Sign in
          </Link>
        )}
        {(slow || state === "error") && (
          <button className="border-btn" onClick={retry}>
            Check again
          </button>
        )}
        {state !== "paid" && (
          <Link className="border-btn" href="/">
            Back to Gateleaf
          </Link>
        )}
      </div>
    </section>
  );
}
