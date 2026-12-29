"use client";

// Browser helpers shared by every app's pricing view and return page. They
// only call this app's own /api/billing routes; payment details are entered
// on the gateway's hosted checkout page, never in the app.

import { useCallback, useEffect, useRef, useState } from "react";
import { openRazorpayCheckout } from "./providers/razorpay/client";
import type { CheckoutLaunch } from "./types";

export type PlanOffer = {
  id: string;
  key: "starter" | "business" | "enterprise";
  name: string;
  priceCents: number;
  currency: "USD";
  interval: "month";
};

export type BillingSnapshot = {
  checkoutAvailable: boolean;
  creditPackIds?: string[];
  live?: boolean;
  signedIn: boolean;
  plans?: PlanOffer[];
  creditBalance?: number;
  current: { planId: string; planName: string; startsAt: string; endsAt: string } | null;
  subscription: {
    planId: string;
    status: string;
    cancelAtPeriodEnd: boolean;
    currentPeriodEnd: string | null;
  } | null;
  canManage: boolean;
};

export type ReturnState =
  | "checking"
  | "paid"
  | "processing"
  | "open"
  | "inactive"
  | "review"
  | "failed"
  | "signed_out"
  | "missing"
  | "error";

/** One set of words for every app, so customers see the same flow everywhere. */
export const BILLING_COPY = {
  checking: "Checking your payment…",
  paid: (plan: string) => `Your ${plan} plan is active.`,
  inactive: "This payment no longer provides access. Check your current plan in billing.",
  processing: "Your payment is still being confirmed.",
  processingDetail:
    "Check your plan before trying another payment. You can safely return here later.",
  slow: "Your payment is still being confirmed. Check again in a minute.",
  open: "We haven't received a payment for this checkout yet.",
  failed: "Your payment didn't go through, so you weren't charged.",
  signedOut: "Sign in with the account you paid from to see your plan.",
  missing: "We couldn't find this checkout for this account.",
  error: "We couldn't check your payment right now.",
  unavailable: "Checkout isn't available yet. No payment was taken.",
  usdOnly:
    "Prices are in US dollars and billed monthly. You can cancel anytime from Manage billing.",
  testMode: "Test mode: no real money moves.",
} as const;

async function errorMessage(response: Response, fallback: string) {
  try {
    const body = (await response.json()) as { error?: unknown; code?: unknown };
    return {
      message: typeof body.error === "string" ? body.error : fallback,
      code: typeof body.code === "string" ? body.code : null,
    };
  } catch {
    return { message: fallback, code: null };
  }
}

const legacyOffers: Record<string, string> = {
  "creator-monthly": "starter",
  "pro-monthly": "business",
  "studio-monthly": "enterprise",
};

function trackCheckout(event: string, offer: string, details: { reason?: string; gateway?: string } = {}) {
  window.dispatchEvent(new CustomEvent("helion:analytics", {
    detail: { event, offer: legacyOffers[offer] ?? offer, ...details },
  }));
}

/** Starts a hosted checkout and leaves the app for the gateway's page. */
export async function startCheckout(
  planId: string,
  { replace = false, signal }: { replace?: boolean; signal?: AbortSignal } = {},
): Promise<{ message: string; code: string | null } | null> {
  trackCheckout("checkout attempted", planId);
  try {
    const response = await fetch("/api/billing/checkout", {
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(45_000)]) : AbortSignal.timeout(45_000),
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ planId }),
    });
    if (!response.ok) {
      const failure = await errorMessage(response, "Checkout could not start. No payment was taken.");
      trackCheckout(failure.code === "sign_in_required" ? "checkout sign in required" : "checkout blocked",
        planId, { reason: failure.code ?? undefined });
      return failure;
    }
    const launch = (await response.json()) as CheckoutLaunch;
    signal?.throwIfAborted();
    if (launch.razorpay) {
      trackCheckout("checkout opened", planId, { gateway: "razorpay" });
      if (!(await openRazorpayCheckout(launch))) {
        return { message: "You can resume whenever you’re ready.", code: "checkout_closed" };
      }
    } else if (launch.url) {
      const hostname = new URL(launch.url).hostname;
      trackCheckout("checkout opened", planId, {
        gateway: hostname.endsWith(".dodopayments.com")
          ? "dodo"
          : hostname.endsWith(".kelviq.com")
            ? "kelviq"
            : hostname === "whop.com" || hostname === "sandbox.whop.com"
              ? "whop"
              : undefined,
      });
      if (replace) window.location.replace(launch.url);
      else window.location.assign(launch.url);
    } else throw new Error("Missing checkout link");
    return null;
  } catch {
    trackCheckout("checkout blocked", planId, { reason: "network_error" });
    return {
      message: "Connection lost. Check your plan, then retry to resume checkout.",
      code: null,
    };
  }
}

/** Opens the gateway's billing portal to cancel, change card or download invoices. */
export async function openBillingPortal(): Promise<{
  message: string;
  code: string | null;
} | null> {
  try {
    const response = await fetch("/api/billing/portal", { method: "POST" });
    if (!response.ok)
      return errorMessage(response, "Billing is unavailable right now. Try again shortly.");
    const management = (await response.json()) as
      { url: string } | { stopRenewal: true; subscriptionId: string };
    if ("url" in management) {
      window.location.assign(management.url);
      return null;
    }
    if (!window.confirm("Stop renewal? You can keep using your plan through the paid month."))
      return null;
    const cancelled = await fetch("/api/billing/portal", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subscriptionId: management.subscriptionId }),
    });
    if (!cancelled.ok)
      return errorMessage(cancelled, "Your renewal could not be stopped. Try again shortly.");
    window.location.reload();
    return null;
  } catch {
    return { message: "Check your connection and try again.", code: null };
  }
}

export function useBillingStatus(enabled = true) {
  const [status, setStatus] = useState<BillingSnapshot | null>(null);
  const [failed, setFailed] = useState(false);
  const sequence = useRef(0);
  const refresh = useCallback(async () => {
    const current = ++sequence.current;
    try {
      const response = await fetch("/api/billing/status", { cache: "no-store" });
      const body = response.ok ? ((await response.json()) as BillingSnapshot) : null;
      if (sequence.current !== current) return;
      setStatus(body);
      setFailed(!body);
    } catch {
      if (sequence.current === current) setFailed(true);
    }
  }, []);
  useEffect(() => {
    if (!enabled) return;
    const timer = window.setTimeout(() => void refresh(), 0);
    return () => window.clearTimeout(timer);
  }, [enabled, refresh]);
  return { status, failed, refresh };
}

type Outcome = {
  live: boolean;
  planId: string;
  credits?: number;
  status: "paid" | "processing" | "open" | "inactive" | "failed" | "review";
  planName: string;
  period: { startsAt: string; endsAt: string } | null;
};

/**
 * Polls the app until the checkout's payment is confirmed: every 2 seconds for
 * half a minute, then every 5 seconds for up to 3 minutes.
 */
export function useCheckoutReturn(checkoutId: string | null, _gatewayStatus: string | null) {
  const [state, setState] = useState<ReturnState>("checking");
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [slow, setSlow] = useState(false);
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!checkoutId) {
      const timer = window.setTimeout(() => setState("missing"), 0);
      return () => window.clearTimeout(timer);
    }
    let stopped = false;
    let timer = 0;
    const started = Date.now();
    const poll = async () => {
      let next: ReturnState = "error";
      try {
        const response = await fetch(`/api/billing/checkout?id=${encodeURIComponent(checkoutId)}`, {
          signal: AbortSignal.timeout(15_000),
          cache: "no-store",
        });
        if (response.status === 401) next = "signed_out";
        else if (response.status === 404 || response.status === 400) next = "missing";
        else if (response.ok) {
          const body = (await response.json()) as Outcome;
          if (stopped) return;
          setOutcome(body);
          next =
            body.status === "paid" && !body.period && !body.credits ? "processing" : body.status;
          // Only the authenticated server response determines the payment state.
        }
      } catch {
        next = "error";
      }
      if (stopped) return;
      setState(next);
      const elapsed = Date.now() - started;
      const waiting = next === "processing" || next === "open" || next === "error";
      if (waiting && elapsed < 180_000) {
        timer = window.setTimeout(() => void poll(), elapsed < 30_000 ? 2_000 : 5_000);
      } else if (waiting) {
        setSlow(true);
      }
    };
    void poll();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [checkoutId, round]);
  const retry = useCallback(() => {
    setSlow(false);
    setState("checking");
    setRound((value) => value + 1);
  }, []);
  return { state, outcome, slow, retry };
}

export function formatPlanDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}
