"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Clock3, RefreshCw, Square } from "lucide-react";
import { briefChips } from "@/lib/brief-format";
import { usePlanStream } from "./usePlanStream";
import styles from "./PlanningProgress.module.css";

export type PlanningProgressContext = {
  timing?: string;
  duration?: string;
  party?: string;
  departure?: string;
  interests?: string;
  budget?: string;
  pace?: string;
};

type PlanningProgressProps = {
  phase: "brief" | "plan" | "refine";
  context?: PlanningProgressContext;
  onCancel: () => void;
};

// Shown while nothing has been written yet. These are tips, labelled as
// tips: they never describe searches, checks or progress that isn't real.
const briefTips = [
  "Flexible dates are fine. A month or season is enough to plan around.",
  "Who you’re travelling with shapes the pace and the places.",
  "You’ll answer anything missing before the itinerary is written.",
  "No tickets or bookings are needed to get started.",
];
const planTips = [
  "An IC card such as Suica, PASMO or ICOCA works on most city trains and buses.",
  "Many temples, small shops and rural buses still prefer cash.",
  "Luggage forwarding lets you change cities with just a day bag.",
  "On a Japan eVISA, the visa notice is shown live on your phone, so plan for roaming or an eSIM.",
  "Vegetarian? Dashi (fish stock) hides in many broths; shojin ryori is a safe choice.",
];

// The brief wait loads the art; the plan wait that follows shows it at once
// instead of fading it in again.
let artSeen = false;

function lengthOf(duration?: string) {
  const days = Number(duration?.match(/^(\d{1,3})\s*days?\b/i)?.[1]);
  return Number.isInteger(days) && days > 0 ? Math.min(days, 21) : null;
}

/** Mount once per pending request; elapsed time describes waiting, not AI progress. */
export default function PlanningProgress({
  phase,
  context,
  onCancel,
}: PlanningProgressProps) {
  const headingId = useId();
  const card = useRef<HTMLElement>(null);
  const [elapsed, setElapsed] = useState(0);
  const [tickAt, setTickAt] = useState(0);
  const [artReady, setArtReady] = useState(artSeen);
  const stream = usePlanStream();

  useEffect(() => {
    card.current?.focus({ preventScroll: true });
    card.current?.scrollIntoView({ block: "start" });
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      const now = Date.now();
      setElapsed(Math.floor((now - startedAt) / 1000));
      setTickAt(now);
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const planning = phase !== "brief";
  const days = planning ? stream.days : [];
  const total = lengthOf(context?.duration);
  const quiet = !stream.lastEventAt || tickAt - stream.lastEventAt >= 10_000;
  const slow = elapsed >= 30 && quiet && stream.stage !== "repairing";
  // The live region changes only with the planner's actual stage, never per
  // day or per second, so screen readers hear a few polite updates.
  const status = slow
    ? "Still waiting for the planner’s reply."
    : !planning
      ? "Reading the details in your request."
      : stream.stage === "retrying"
        ? "The planner hit a snag. Trying again…"
        : stream.stage === "finishing"
          ? `All ${days.length} days are written. Adding the summary, rail advice and tips.`
          : stream.stage === "checking"
          ? "Checking each day’s places and routes."
          : stream.stage === "repairing"
            ? `Fixing ${stream.fixing.length === 1 ? "one detail" : `${stream.fixing.length} details`} the check found.`
            : phase === "refine"
              ? "Writing your updated plan."
              : "Writing your plan.";
  const tips = planning ? planTips : briefTips;
  const tip = tips[Math.floor(elapsed / 6) % tips.length];
  const elapsedLabel = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}`;
  const chips = planning ? briefChips(context) : [];
  const counter = days.length
    ? total
      ? `${Math.min(days.length, total)} of ${total} days written`
      : `${days.length} ${days.length === 1 ? "day" : "days"} written`
    : "";

  return (
    <section
      ref={card}
      tabIndex={-1}
      className={styles.card}
      aria-labelledby={headingId}
    >
      <div className={styles.topline}>
        <span className={styles.eyebrow}>Your Japan journey</span>
        <div className={styles.controls}>
          <span className={styles.elapsed} role="timer" aria-live="off">
            <Clock3 aria-hidden="true" />
            <span>{elapsedLabel} elapsed</span>
          </span>
          <button type="button" className={styles.stop} onClick={onCancel}>
            <Square aria-hidden="true" />
            Stop planning
          </button>
        </div>
      </div>

      <div className={styles.body}>
        <figure
          className={`${styles.art} ${artReady ? styles.artReady : ""}`}
          aria-hidden="true"
        >
          <picture>
            <source
              media="(max-width: 600px)"
              srcSet="/art/journey-wide-720.webp 720w, /art/journey-wide-1000.webp 1000w"
              sizes="100vw"
            />
            <img
              src="/art/journey-window-560.webp"
              srcSet="/art/journey-window-560.webp 560w, /art/journey-window-880.webp 880w"
              sizes="(max-width: 900px) 40vw, 440px"
              alt=""
              width={560}
              height={420}
              decoding="async"
              onLoad={() => {
                artSeen = true;
                setArtReady(true);
              }}
              ref={(image) => {
                if (image?.complete && image.naturalWidth) {
                  artSeen = true;
                  setArtReady(true);
                }
              }}
            />
          </picture>
          <figcaption className={styles.caption}>Window seat, Fuji ahead</figcaption>
        </figure>

        <div className={styles.copy}>
          <h3 id={headingId} className={styles.heading}>
            {phase === "brief"
              ? "Getting to know your trip"
              : "Shaping your Japan itinerary"}
          </h3>
          <p className={styles.description}>
            {phase === "brief"
              ? "First, the details you’ve shared. Then a few questions about anything missing—like dates, companions, or what you love."
              : phase === "refine"
                ? "Bringing your latest answers into the draft. Your current outline stays here until the update is ready."
                : "Your days appear below as they’re written, then each one is checked. These suggestions aren’t bookings."}
          </p>
          <p
            className={styles.status}
            role="status"
            aria-live="polite"
            aria-atomic="true"
          >
            <span
              className={`${styles.pulse} ${stream.stage === "retrying" ? styles.pulseRetry : ""}`}
              aria-hidden="true"
            />
            <span>{status}</span>
          </p>
          {counter && (
            // Visible progress that is real: days received so far. Not a
            // live region, so screen readers aren't interrupted per day.
            <p className={styles.counter}>{counter}</p>
          )}
          {planning && stream.stage === "repairing" && stream.fixing.length > 0 && (
            <ul className={styles.fixing} aria-label="Details being fixed">
              {stream.fixing.slice(0, 4).map((label) => (
                <li key={label}>
                  <RefreshCw aria-hidden="true" />
                  {label}
                </li>
              ))}
            </ul>
          )}
          {!days.length && (
            <p className={styles.tip}>
              <span>While you wait</span> {tip}
            </p>
          )}
        </div>
      </div>

      {chips.length > 0 && (
        <div className={styles.brief}>
          <p className={styles.briefLabel}>From your brief</p>
          <ul className={styles.chips}>
            {chips.map((chip) => (
              <li key={chip}>{chip}</li>
            ))}
          </ul>
        </div>
      )}

      {days.length > 0 && (
        <div className={styles.preview}>
          <p className={styles.previewTitle}>
            {stream.title ? `“${stream.title}”` : "Your days so far"}
          </p>
          <ol className={styles.days} aria-label="Days written so far">
            {days.map((day) => (
              <li key={day.day} className={styles.day}>
                <p className={styles.dayHead}>
                  <strong>Day {day.day}</strong>
                  <span>{day.place}</span>
                  {stream.repaired.includes(day.day) && (
                    <em className={styles.updated}>Updated</em>
                  )}
                </p>
                <p className={styles.dayText}>{day.activity}</p>
              </li>
            ))}
          </ol>
        </div>
      )}

      {slow && (
        <div className={styles.recovery}>
          <strong>Taking a little longer</strong>
          <p>
            You can keep waiting, or stop and try again. Your request will stay
            here so you can adjust it.
          </p>
        </div>
      )}

      <div className={styles.footer}>
        <p>You’re in control. Stop whenever you need to change something.</p>
      </div>
    </section>
  );
}
