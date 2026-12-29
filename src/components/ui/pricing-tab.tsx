"use client";

import { useId, useState, type ReactNode } from "react";
import styles from "./pricing-section.module.css";

export function PricingTab({ plans, credits, startWithCredits }: { plans: ReactNode; credits?: ReactNode; startWithCredits?: boolean }) {
  const [selected, setSelected] = useState<"plans" | "credits">(startWithCredits ? "credits" : "plans");
  const panelId = useId();
  const showCredits = Boolean(credits) && selected === "credits";

  return (
    <>
      {credits && (
        <div className={styles.switcher} role="group" aria-label="Billing options">
          <button type="button" aria-controls={panelId} aria-pressed={!showCredits} onClick={() => setSelected("plans")}>
            Monthly plans
          </button>
          <button type="button" aria-controls={panelId} aria-pressed={showCredits} onClick={() => setSelected("credits")}>
            Buy credits
          </button>
        </div>
      )}
      <div id={panelId}>{showCredits ? credits : plans}</div>
    </>
  );
}
