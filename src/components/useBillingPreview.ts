"use client";

import { useEffect, useState } from "react";
import type { BillingSnapshot } from "@/lib/payments/client";

export type BillingPreview = Pick<BillingSnapshot, "current" | "creditBalance">;

/** Scoped to the mounted workspace identity. Never contacts a payment provider. */
export function useBillingPreview(identity?: string) {
  const [result, setResult] = useState<{ identity: string; preview: BillingPreview }>();
  useEffect(() => {
    if (!identity) return;
    const controller = new AbortController();
    void fetch("/api/billing/summary", { cache: "no-store", signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(preview => {
        if (!controller.signal.aborted && preview) setResult({ identity, preview });
      }).catch(() => { /* The billing view can still load authoritative status. */ });
    return () => controller.abort();
  }, [identity]);
  return result && result.identity === identity ? result.preview : undefined;
}
