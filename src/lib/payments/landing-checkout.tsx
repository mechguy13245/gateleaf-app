"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { CREDIT_PACKS, MONTHLY_PLANS } from "./catalog";

const INTENT_KEY = "billing.pending-plan";
const INTENT_TTL_MS = 30 * 60 * 1000;

type Intent = { plan: string; expiresAt: number };

function pendingPlan(): Intent | null {
  try {
    const raw = localStorage.getItem(INTENT_KEY);
    if (!raw) return null;
    const intent = JSON.parse(raw) as Partial<Intent>;
    if (
      intent.plan &&
      [...MONTHLY_PLANS.map((p) => p.key), ...CREDIT_PACKS.map((p) => p.id)].some(
        (id) => id === intent.plan,
      ) &&
      typeof intent.expiresAt === "number" &&
      intent.expiresAt > Date.now()
    )
      return { plan: intent.plan, expiresAt: intent.expiresAt };
    localStorage.removeItem(INTENT_KEY);
  } catch {
    // Checkout and sign-in can still be opened independently.
  }
  return null;
}

/** Auth can complete in another tab, for example after email confirmation. */
export function ResumeLandingCheckout({ enabled = true }: { enabled?: boolean }) {
  const pathname = usePathname();
  useEffect(() => {
    const intent = pendingPlan();
    if (!enabled || !intent || !["/", "/account"].includes(pathname)) return;

    const controller = new AbortController();
    void fetch("/api/billing/status", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return;
        const status = (await response.json()) as { signedIn?: boolean };
        const pending = pendingPlan();
        if (
          controller.signal.aborted ||
          !status.signedIn ||
          pending?.plan !== intent.plan ||
          pending.expiresAt !== intent.expiresAt
        )
          return;
        localStorage.removeItem(INTENT_KEY);
        location.replace("/billing/start?resuming=1&plan=" + encodeURIComponent(intent.plan));
      })
      .catch(() => {});
    return () => controller.abort();
  }, [enabled, pathname]);
  return null;
}

export function rememberPlan(plan: string) {
  try {
    localStorage.setItem(
      INTENT_KEY,
      JSON.stringify({
        plan,
        expiresAt: Date.now() + INTENT_TTL_MS,
      } satisfies Intent),
    );
  } catch {
    // Reopen the plan manually if browser storage is disabled.
  }
}
