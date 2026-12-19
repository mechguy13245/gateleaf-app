import { Check } from "lucide-react";
import { pilotFeatures, plans } from "@/lib/pricing";
import { Modal } from "./shared";

export default function Pricing({ close }: { close: () => void }) {
  return (
    <Modal title="Gateleaf pricing" close={close} wide>
      <p className="muted">Planned monthly subscriptions · Prices in USD</p>
      <div className="pricing-grid">
        {plans.map((plan) => (
          <article className="pricing-card" key={plan.name}>
            <h3>{plan.name}</h3>
            <p className="pricing-price">
              <strong>${plan.monthlyPrice}</strong>
              <span>/ month</span>
            </p>
            <p className="muted">Planned subscription</p>
          </article>
        ))}
      </div>
      <div className="pricing-availability">
        <strong>Checkout is not available yet.</strong>
        <p>
          Paid plans cannot be activated. Current pilot access continues without
          choosing a plan; plan inclusions will be confirmed before checkout
          opens.
        </p>
      </div>
      <div className="pricing-pilot">
        <h3>Explore the current pilot</h3>
        <ul>
          {pilotFeatures.map((feature) => (
            <li key={feature}>
              <Check aria-hidden /> {feature}
            </li>
          ))}
        </ul>
        <p className="muted">
          Start with a guest checklist. Sign in for AI review and saved trips.
        </p>
      </div>
      <button className="primary" onClick={close}>
        Continue to workspace
      </button>
    </Modal>
  );
}
