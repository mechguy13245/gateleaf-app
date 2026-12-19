import { Check } from "lucide-react";
import {
  formatInr,
  pilotFeatures,
  plannedTripPrice,
  visaFeeContext,
} from "@/lib/pricing";
import { Modal } from "./shared";
import styles from "./Pricing.module.css";

export default function Pricing({ close }: { close: () => void }) {
  return (
    <Modal title="Gateleaf pricing" close={close}>
      <div className={styles.body}>
        <div className={styles.hero}>
          <span className={styles.kicker}>Pilot</span>
          <h3>Free during the pilot</h3>
          <p>
            Plan your trip and prepare your visa papers at no cost while
            Gateleaf is in its pilot.
          </p>
        </div>
        <article className={styles.plan} aria-label="Planned price">
          <span className={styles.planLabel}>After the pilot (planned)</span>
          <p className={styles.price}>
            <strong>{formatInr(plannedTripPrice.amountInr)}</strong>
            <span>
              per trip · up to {plannedTripPrice.travellers} travellers
            </span>
          </p>
          <p className={styles.planNote}>
            One payment per trip, not a subscription. Not charged today; we’ll
            tell you before it starts.
          </p>
        </article>
        <p className={styles.fees}>{visaFeeContext}</p>
        <div className={styles.included}>
          <h4>Included in the pilot</h4>
          <ul>
            {pilotFeatures.map((feature) => (
              <li key={feature}>
                <Check aria-hidden size={16} /> {feature}
              </li>
            ))}
          </ul>
        </div>
        <div className={styles.availability}>
          <strong>Checkout is not available yet.</strong>
          <p>You won’t be asked to pay during the pilot.</p>
        </div>
        <button className="primary" onClick={close}>
          Continue to workspace
        </button>
      </div>
    </Modal>
  );
}
