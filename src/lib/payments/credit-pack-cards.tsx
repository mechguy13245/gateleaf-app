import { CREDIT_PACKS, formatUsd } from "./catalog";
import css from "./plan-review.module.css";

export function CreditPackCards() {
  return (
    <section className={css.packs} aria-label="Credit packs">
      <h2>Buy credits</h2>
      <p>One-time purchases in USD. Credits are added to this app after payment.</p>
      <div>
        {CREDIT_PACKS.map((pack) => (
          <article key={pack.id}>
            <h3>{pack.name}</h3>
            <p>
              <strong>{formatUsd(pack.priceCents)} USD</strong>
            </p>
            <a
              className={css.action}
              href={"/billing/start?plan=" + pack.id}
              aria-label={`Buy now · ${pack.name}`}
            >
              Buy now
            </a>
          </article>
        ))}
      </div>
    </section>
  );
}
