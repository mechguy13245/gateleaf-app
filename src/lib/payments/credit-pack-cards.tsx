import { CREDIT_PACKS, formatUsd } from "./catalog";
import css from "./plan-review.module.css";

export function CreditPackCards({ available }: { available: readonly string[] }) {
  return (
    <section className={css.packs} aria-label="Credit packs">
      <h2>Buy credits</h2>
      <p>One-time purchases in USD. Credits are added to this app after payment.</p>
      <div>
        {CREDIT_PACKS.map((pack) => (
          <article key={pack.id} data-featured={pack.id === CREDIT_PACKS[1].id}>
            <div className={css.packTitle}>
              <h3>{pack.name}</h3>
              {pack.id === CREDIT_PACKS[1].id && <span className={css.packBadge}>Recommended</span>}
            </div>
            <p className={css.packPrice}>
              <strong>{formatUsd(pack.displayPriceCents ?? pack.priceCents)}</strong> <span>USD</span>
            </p>
            {pack.displayPriceCents && <p>Pay {formatUsd(pack.priceCents)} at checkout before tax.</p>}
            {available.includes(pack.id) ? <a
              className={css.action}
              href={"/billing/start?plan=" + pack.id}
              aria-label={`Buy now · ${pack.name}`}
            >
              Buy now
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none">
                <path d="M5 12h14m-6-6 6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </a> : <p>Unavailable</p>}
          </article>
        ))}
      </div>
    </section>
  );
}
