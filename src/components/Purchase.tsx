"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { startCheckout } from "@/lib/payments/client";
import { rememberPlan } from "@/lib/payments/landing-checkout";
import css from "./PaymentOptions.module.css";

type Failure = { offer: string; message: string; code: string | null };
const Checkout = createContext<{
  pending: string | null;
  failure: Failure | null;
  launch: (offer: string) => void;
} | null>(null);

/** Only a deliberate click can open a payment. A restored page is idle. */
export function PurchaseOptions({
  children,
  signIn,
}: {
  children: ReactNode;
  signIn?: () => void;
}) {
  const router = useRouter();
  const active = useRef<AbortController | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);

  useEffect(() => {
    const cancel = () => {
      active.current?.abort();
      active.current = null;
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) setPending(null);
    };
    window.addEventListener("pagehide", cancel);
    window.addEventListener("pageshow", restore);
    return () => {
      cancel();
      window.removeEventListener("pagehide", cancel);
      window.removeEventListener("pageshow", restore);
    };
  }, []);

  async function launch(offer: string) {
    if (active.current) return;
    const request = new AbortController();
    active.current = request;
    setPending(offer);
    setFailure(null);
    const problem = await startCheckout(offer, { signal: request.signal });
    if (!problem || request.signal.aborted) return;
    if (problem.code === "sign_in_required") {
      rememberPlan(offer);
      if (signIn) signIn();
      else router.push("/?entry=signin");
      return;
    }
    active.current = null;
    setPending(null);
    setFailure({ offer, ...problem });
  }

  return (
    <Checkout.Provider value={{ pending, failure, launch }}>
      {children}
    </Checkout.Provider>
  );
}

export function PurchaseButton({
  offer,
  label,
  children,
  className,
}: {
  offer: string;
  label: string;
  children: ReactNode;
  className: string;
}) {
  const checkout = useContext(Checkout);
  if (!checkout) throw new Error("PurchaseButton requires PurchaseOptions");
  const { pending, failure, launch } = checkout;
  const opening = pending === offer;
  const error = failure?.offer === offer ? failure : null;
  const review = error?.code === "payment_processing";
  return (
    <>
      <button
        type="button"
        className={className}
        aria-label={opening ? "Opening checkout" : label}
        aria-busy={opening}
        disabled={!!pending || review}
        onClick={() => launch(offer)}
      >
        {opening ? (
          <>
            <LoaderCircle aria-hidden="true" size={16} className={css.spin} />{" "}
            Opening…
          </>
        ) : (
          children
        )}
      </button>
      {opening && (
        <span role="status" className={css.srOnly}>
          Opening checkout
        </span>
      )}
      {error && (
        <div className={css.error} role="alert">
          {error.message}{" "}
          {review || error.code === "checkout_under_review" ? (
            <a href="mailto:team@helion.agency">Billing support</a>
          ) : error.code === "already_subscribed" ||
            error.code === "active_plan_required" ? (
            <a href="/billing">View billing</a>
          ) : null}
        </div>
      )}
    </>
  );
}
