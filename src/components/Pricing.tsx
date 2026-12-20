import { Check } from "lucide-react";
import { formatUsd, pilotFeatures, plans, visaFeeContext } from "@/lib/pricing";
import { Modal } from "./shared";
import styles from "./Pricing.module.css";

// Monthly plans in US dollars, laid out like VidLash's (GL-059).
export default function Pricing({ close }: { close: () => void }) {
  return (
    <Modal title="Gateleaf pricing" close={close} wide>
      <div className={styles.body}>
        <p className={styles.lede}>Monthly plans · Prices in US dollars</p>
        <div className={styles.grid}>
          {plans.map((plan) => (
            <article
              className={
                plan.featured ? `${styles.plan} ${styles.featured}` : styles.plan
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
            </article>
          ))}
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
        <p className={styles.fees}>{visaFeeContext}</p>
        <div className={styles.availability}>
          <strong>Checkout isn’t available yet.</strong>
          <p>Nothing is charged today. We’ll tell you before charging starts.</p>
        </div>
        <button className="primary" onClick={close}>
          Continue to workspace
        </button>
      </div>
    </Modal>
  );
}
