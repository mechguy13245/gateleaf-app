"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  CalendarDays,
  Clock3,
  Compass,
  Footprints,
  MapPin,
  Square,
  UsersRound,
  WalletCards,
} from "lucide-react";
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

const briefMessages = [
  "Starting with the details in your request.",
  "Your dates can stay flexible if you haven’t decided.",
  "Who you’re travelling with helps shape the pace.",
  "Your interests help make the trip feel like yours.",
  "You’ll answer any missing details before the itinerary.",
  "No tickets or bookings are needed to get started.",
];

const planMessages = [
  "Considering the trip details you shared.",
  "A useful draft leaves room for travel time.",
  "Your travel style guides the suggestions.",
  "You can change places, pacing, and days afterward.",
  "This will be a flexible draft you can make your own.",
  "You can add confirmed bookings when you have them.",
];

const contextFields = [
  { key: "timing", label: "When", icon: CalendarDays },
  { key: "duration", label: "How long", icon: Clock3 },
  { key: "party", label: "Travelling with", icon: UsersRound },
  { key: "departure", label: "Leaving from", icon: MapPin },
  { key: "interests", label: "Interests", icon: Compass },
  { key: "budget", label: "Budget", icon: WalletCards },
  { key: "pace", label: "Pace", icon: Footprints },
] as const;

/** Mount once per pending request; elapsed time describes waiting, not AI progress. */
export default function PlanningProgress({
  phase,
  context,
  onCancel,
}: PlanningProgressProps) {
  const headingId = useId();
  const card = useRef<HTMLElement>(null);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    card.current?.focus({ preventScroll: true });
    card.current?.scrollIntoView({ block: "start" });
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setElapsed(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const slow = elapsed >= 30;
  const messages = phase === "brief" ? briefMessages : planMessages;
  const message = slow
    ? "Still waiting for the planner’s reply."
    : messages[Math.floor(elapsed / 5) % messages.length];
  const elapsedLabel = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}`;
  const sharedDetails = contextFields.filter(
    ({ key }) => typeof context?.[key] === "string" && context[key]?.trim(),
  );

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
        <div className={styles.illustration} aria-hidden="true">
          <svg
            className={styles.scene}
            viewBox="0 0 240 176"
            fill="none"
            focusable="false"
          >
            <circle cx="179" cy="47" r="25" fill="#edb681" />
            <path d="M16 142 72 64l40 57 30-38 83 59v18H16Z" fill="#d5e1cf" />
            <path d="m54 89 18-25 18 26-17-7-7 8Z" fill="#fffef7" />
            <path
              d="M14 145c46-18 60-9 92-19 39-12 66-8 120 15v23H14Z"
              fill="#b5cbb3"
            />
            <path
              d="M38 145c31-28 90 5 115-22 23-25-39-36-17-67"
              stroke="#6f8c70"
              strokeWidth="2"
              strokeLinecap="round"
              strokeDasharray="3 7"
              className={styles.route}
            />
            <g className={styles.plane}>
              <path
                d="m120 39 40-13-13 39-9-16-18-10Z"
                fill="#ad4326"
                stroke="#fffef7"
                strokeWidth="2.5"
                strokeLinejoin="round"
              />
              <path
                d="m138 49 15-16"
                stroke="#fffef7"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </g>
            <path
              d="M29 39h20m-10-5v10m162 44h12m-6-6v12"
              stroke="#93aa8e"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
            <path
              d="M22 159h196"
              stroke="#8aa184"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
          <span className={styles.postmark}>Room for a little adventure</span>
        </div>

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
                : "Turning your choices into a flexible draft, with space to adjust it together. These suggestions aren’t bookings."}
          </p>
          <p
            className={styles.status}
            role="status"
            aria-live="polite"
            aria-atomic="true"
          >
            <span className={styles.pulse} aria-hidden="true" />
            <span>{message}</span>
          </p>
        </div>
      </div>

      {sharedDetails.length > 0 && (
        <div className={styles.brief}>
          <p className={styles.briefLabel}>From your brief</p>
          <dl className={styles.details}>
            {sharedDetails.map(({ key, label, icon: Icon }) => (
              <div key={key} className={styles.detail}>
                <dt>
                  <Icon aria-hidden="true" />
                  {label}
                </dt>
                <dd>{context?.[key]?.trim()}</dd>
              </div>
            ))}
          </dl>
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
