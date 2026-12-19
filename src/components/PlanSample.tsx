import { BedDouble } from "lucide-react";
import styles from "./PlanSample.module.css";

// A fixed, clearly labelled example of what the planner returns. It is not
// the traveler's plan, a booking or a price quote. The painted art loads only
// on wide screens (see the CSS module), so phones download text alone.
export default function PlanSample() {
  return (
    <figure className={styles.sample} aria-labelledby="plan-sample-caption">
      <div className={styles.art} aria-hidden="true" />
      <div className={styles.card}>
        <div className={styles.meta}>
          <span>Example plan</span>
          <span>10 days · April</span>
        </div>
        <ol className={styles.route} aria-label="Example route">
          <li>
            <b>Tokyo</b> · 4 nights
          </li>
          <li>
            <b>Kyoto</b> · 3
          </li>
          <li>
            <b>Osaka</b> · 2
          </li>
        </ol>
        <div className={styles.day}>
          <p className={styles.dayTitle}>
            <span>Day 5</span> Kyoto
          </p>
          <p>
            Philosopher’s Path before the crowds and Hōnen-in’s moss garden,
            lunch near Ginkaku-ji, then an evening stroll through Pontochō.
          </p>
          <p className={styles.dayMeta}>
            <span>
              <BedDouble aria-hidden="true" /> Night in Kyoto
            </span>
            <span>≈ ₹4k–6k per person · estimate</span>
          </p>
        </div>
      </div>
      <figcaption id="plan-sample-caption">
        An example of what you’ll get. Yours is built from your answers. Nothing
        is booked, and Gateleaf doesn’t submit or approve visas.
      </figcaption>
    </figure>
  );
}
