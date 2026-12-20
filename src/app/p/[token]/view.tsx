import type { ReactNode } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  BedDouble,
  Lightbulb,
  TrainFront,
} from "lucide-react";
import {
  dayCount,
  estimateRange,
  nightsLabel,
  routeLine,
  routeStops,
  shareDate,
  tripEstimate,
  type SharedPlan,
} from "@/lib/plan-share";
import { SharedPlanActions } from "./actions";
import styles from "./share.module.css";

// Server-rendered and readable without JavaScript. Only the shared outline is
// available here (GL-052); the page never sees the owner's trip or account.
function Brand() {
  return (
    <Link className={styles.brand} href="/" aria-label="Gateleaf home">
      <svg viewBox="0 0 42 42" aria-hidden>
        <path d="M2 22 40 2 28 39 19 26 34 9 15 24Z" fill="currentColor" />
        <path d="M15 28C9 28 6 31 4 38c7 0 11-3 11-10Z" fill="#ca4a24" />
      </svg>
      Gateleaf
    </Link>
  );
}

function Cover({ children }: { children: ReactNode }) {
  return (
    <section className={styles.cover}>
      <div className={styles.wrap}>
        <header className={styles.bar}>
          <Brand />
          <Link className={styles.navCta} href="/">
            Plan your own trip <ArrowUpRight aria-hidden />
          </Link>
        </header>
        <div className={styles.hero}>{children}</div>
      </div>
    </section>
  );
}

function Invitation() {
  return (
    <section className={styles.invite} aria-labelledby="plan-your-own">
      <div className={`${styles.wrap} ${styles.inviteInner}`}>
        <div className={styles.print} aria-hidden />
        <div>
          <p className={styles.kicker}>
            <span className={styles.dash} /> Plan with Gateleaf
          </p>
          <h2 id="plan-your-own">
            Plan your own <em>Japan trip.</em>
          </h2>
          <p>
            Start with an idea, answer a few questions and get a provisional
            day-by-day plan. Add bookings and visa paperwork when you’re ready.
          </p>
          <Link className={styles.lightButton} href="/">
            Plan your own Japan trip <ArrowRight aria-hidden />
          </Link>
        </div>
      </div>
    </section>
  );
}

function Footer({ children }: { children?: ReactNode }) {
  return (
    <footer className={styles.footer}>
      <div className={`${styles.wrap} ${styles.footerInner}`}>
        <Brand />
        <p>
          A shared Gateleaf plan shows provisional ideas only: never the
          traveler’s request, documents or account. {children}
        </p>
      </div>
    </footer>
  );
}

export function SharedPlanView({
  token,
  plan,
  expires,
}: {
  token: string;
  plan: SharedPlan;
  expires: number;
}) {
  const stops = routeStops(plan.days);
  const estimate = tripEstimate(plan.days);
  const anyEstimate = plan.days.some((day) => day.estimateUsd);
  const until = shareDate(expires, "Asia/Kolkata");
  return (
    <main className={styles.page}>
      <Cover>
        <p className={styles.kicker}>
          <span className={styles.dash} /> A shared Japan plan
        </p>
        <h1>{plan.title}</h1>
        {stops.length > 0 && (
          <p className={styles.routeLine}>{routeLine(stops)}</p>
        )}
        <p className={styles.facts}>
          <span>{dayCount(plan.days.length)}</span>
          {stops.length > 1 && <span>{stops.length} stops</span>}
          <span>Provisional ideas · nothing booked yet</span>
        </p>
        <SharedPlanActions token={token} plan={plan} until={until} />
      </Cover>
      <div
        className={`${styles.wrap} ${styles.body} ${
          stops.length || estimate ? "" : styles.single
        }`}
      >
        <aside
          className={styles.note}
          role="note"
          aria-label="Provisional plan"
        >
          <strong>Provisional ideas — no bookings are confirmed.</strong>{" "}
          Suggestions to discuss and adapt. Check opening times, transport and
          prices before you book.
          {anyEstimate &&
            " Rough dollar figures are per person and exclude international flights and hotels."}
        </aside>
        {(stops.length > 0 || estimate) && (
          <section className={styles.glance} aria-label="Trip at a glance">
            {stops.length > 0 && (
              <div>
                <h2 className={styles.label}>Your route</h2>
                <ol className={styles.stops}>
                  {stops.map((stop, index) => (
                    <li key={index}>
                      <strong>{stop.place}</strong>
                      <span>{nightsLabel(stop.nights)}</span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
            {estimate && (
              <div className={styles.estimate}>
                <h2 className={styles.label}>Rough spend, per person</h2>
                <p>
                  <strong>{estimateRange(estimate)}</strong> for these{" "}
                  {dayCount(plan.days.length)}, before international flights and
                  hotels
                </p>
              </div>
            )}
          </section>
        )}
        <section className={styles.daysSection} aria-labelledby="day-by-day">
          <h2 className={styles.label} id="day-by-day">
            Day by day
          </h2>
          <ol className={styles.days}>
            {plan.days.map((day) => (
              <li key={day.day} className={styles.day}>
                <div className={styles.dayNumber} aria-hidden>
                  <span>Day</span>
                  {day.day}
                </div>
                <article className={styles.card}>
                  <h3>
                    <span className={styles.visuallyHidden}>
                      Day {day.day}:{" "}
                    </span>
                    {day.place}
                  </h3>
                  <p>{day.activity}</p>
                  {(day.base || day.estimateUsd) && (
                    <p className={styles.meta}>
                      {day.base && (
                        <span>
                          <BedDouble aria-hidden /> Overnight: {day.base}
                        </span>
                      )}
                      {day.estimateUsd && (
                        <span>
                          Rough spend {estimateRange(day.estimateUsd)} per
                          person
                        </span>
                      )}
                    </p>
                  )}
                </article>
              </li>
            ))}
          </ol>
        </section>
        {(plan.transport || plan.tips?.length) && (
          <div className={styles.extras}>
            {plan.transport && (
              <section
                className={styles.panel}
                aria-labelledby="getting-around"
              >
                <h2 className={styles.label} id="getting-around">
                  <TrainFront aria-hidden /> Getting around
                </h2>
                <p>{plan.transport}</p>
              </section>
            )}
            {!!plan.tips?.length && (
              <section className={styles.panel} aria-labelledby="good-to-know">
                <h2 className={styles.label} id="good-to-know">
                  <Lightbulb aria-hidden /> Good to know
                </h2>
                <ul>
                  {plan.tips.map((tip, index) => (
                    <li key={index}>{tip}</li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
      </div>
      <Invitation />
      <Footer>
        This link works until {until}, unless it is stopped sooner.
      </Footer>
    </main>
  );
}

export function UnavailablePlan() {
  return (
    <main className={styles.page}>
      <Cover>
        <p className={styles.kicker}>
          <span className={styles.dash} /> A shared Japan plan
        </p>
        <h1>
          This plan link <em>isn’t available.</em>
        </h1>
        <p className={styles.lede}>
          It may have expired, or the person who shared it stopped sharing. Ask
          them for a new link — or start a plan of your own. No bookings or
          uploads needed.
        </p>
        <Link className={styles.darkButton} href="/">
          Plan your own Japan trip <ArrowRight aria-hidden />
        </Link>
      </Cover>
      <Footer />
    </main>
  );
}
