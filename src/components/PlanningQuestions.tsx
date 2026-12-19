"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  MapPin,
  Pencil,
  Route,
  SlidersHorizontal,
  Users,
} from "lucide-react";
import type { PlanningContext } from "@/lib/planning";
import { calendarDays, parseTripDates } from "@/lib/planning-dates";
import { briefChips } from "@/lib/brief-format";
import {
  budgetOptions,
  interestOptions,
  joinInterests,
  paceOptions,
  splitInterests,
} from "@/lib/planning-draft";
import styles from "./PlanningQuestions.module.css";

type CoreField = "timing" | "duration" | "party";
type TimingMode = "flexible" | "season" | "dates" | null;

type Props = {
  context: PlanningContext;
  onChange: (context: PlanningContext) => void;
  onSubmit: () => void;
  onBack: () => void;
  disabled?: boolean;
};

const coreFields: CoreField[] = ["timing", "duration", "party"];
const labels: Record<keyof PlanningContext, string> = {
  timing: "When",
  duration: "Trip length",
  party: "Travelling with",
  departure: "Starting from",
  interests: "Looking forward to",
  budget: "Budget or style",
  pace: "Pace",
};
const questions: Record<CoreField, { title: string; hint: string }> = {
  timing: {
    title: "When are you thinking of going?",
    hint: "A season is enough. You can keep the dates flexible, too.",
  },
  duration: {
    title: "How much time do you have in Japan?",
    hint: "This helps us fit the route to your time, without rushing you.",
  },
  party: {
    title: "Who are you going with?",
    hint: "Tell us a little about the group. We don’t need anyone’s name.",
  },
};
const partyOptions = ["Solo", "Partner", "Friends", "Family", "Not sure yet"];
const durationOptions = [5, 7, 10, 14];

function dateRange(value: string) {
  const match = value.match(
    /^(\d{4}-\d{2}-\d{2})?\s*to\s*(\d{4}-\d{2}-\d{2})?$/i,
  );
  if (match) return { start: match[1] || "", end: match[2] || "" };
  // "3 to 13 april 2027" in the request is exact dates, not a season.
  const dates = parseTripDates(value);
  return dates ? { start: dates.start, end: dates.end } : null;
}

function dateNumber(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const timestamp = Date.UTC(year, month - 1, day);
  return new Date(timestamp).toISOString().slice(0, 10) === value
    ? timestamp
    : null;
}

function localToday() {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
}

function initialTimingMode(value: string): TimingMode {
  if (!value.trim()) return null;
  if (/^(flexible|not sure yet)$/i.test(value)) return "flexible";
  return dateRange(value) ? "dates" : "season";
}

function needsAnswer(
  field: CoreField,
  context: PlanningContext,
  today: string,
) {
  const value = context[field].trim();
  if (!value) return true;
  if (field === "timing") {
    const range = dateRange(value);
    if (range) {
      const start = dateNumber(range.start);
      const end = dateNumber(range.end);
      return (
        start === null || end === null || end < start || range.start < today
      );
    }
  }
  if (field === "duration") {
    const days = value.match(/^(-?\d+(?:\.\d+)?)\s*days?$/i)?.[1];
    if (days) {
      const number = Number(days);
      return !Number.isInteger(number) || number < 1 || number > 365;
    }
  }
  return false;
}

function partyParts(value: string) {
  const base = partyOptions.find(
    (option) => value === option || value.startsWith(`${option}: `),
  );
  return {
    base: base || "",
    detail: base ? value.slice(base.length).replace(/^: /, "") : value,
  };
}

export default function PlanningQuestions({
  context,
  onChange,
  onSubmit,
  onBack,
  disabled = false,
}: Props) {
  const id = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [today] = useState(localToday);
  const [existingBrief] = useState(() =>
    Object.entries(context).filter(([, value]) => value.trim()),
  );
  const [questionOrder] = useState(() =>
    coreFields.filter((field) => needsAnswer(field, context, today)),
  );
  const [step, setStep] = useState(0);
  const [editing, setEditing] = useState<CoreField | null>(null);
  const [timingMode, setTimingMode] = useState<TimingMode>(() =>
    initialTimingMode(context.timing),
  );
  const [customDuration, setCustomDuration] = useState(
    () =>
      /^-?\d+(?:\.\d+)?\s*days?$/i.test(context.duration) &&
      !durationOptions.some((days) => context.duration === `${days} days`),
  );
  // Interest chips and the traveler's own words are edited separately so
  // typing never turns their text into a chip mid-word.
  const [interests, setInterests] = useState(() =>
    splitInterests(context.interests),
  );
  const [otherOpen, setOtherOpen] = useState(() => !!interests.other);
  const [error, setError] = useState("");
  const current = editing || questionOrder[step] || null;
  const range = dateRange(context.timing) || { start: "", end: "" };
  const party = partyParts(context.party);
  const durationNumber =
    context.duration.match(/^(-?\d*(?:\.\d*)?)\s*days?$/i)?.[1] || "";

  useEffect(() => {
    headingRef.current?.focus();
  }, [current, editing]);

  function update(field: keyof PlanningContext, value: string) {
    setError("");
    onChange({ ...context, [field]: value });
  }

  function updateInterests(chosen: string[], other: string) {
    setInterests({ chosen, other });
    update("interests", joinInterests(chosen, other));
  }

  function chooseTiming(mode: Exclude<TimingMode, null>) {
    if (mode === timingMode) return;
    setTimingMode(mode);
    setError("");
    onChange({ ...context, timing: mode === "flexible" ? "Flexible" : "" });
  }

  function updateDate(field: "start" | "end", value: string) {
    const next = { ...range, [field]: value };
    const start = dateNumber(next.start);
    const end = dateNumber(next.end);
    const days =
      start !== null && end !== null ? (end - start) / 86_400_000 + 1 : 0;
    const previousStart = dateNumber(range.start);
    const previousEnd = dateNumber(range.end);
    const previousDays =
      previousStart !== null && previousEnd !== null
        ? (previousEnd - previousStart) / 86_400_000 + 1
        : 0;
    const followsDates =
      !context.duration || context.duration === `${previousDays} days`;
    setError("");
    onChange({
      ...context,
      timing: next.start || next.end ? `${next.start} to ${next.end}` : "",
      duration: followsDates
        ? days >= 1 && days <= 365
          ? `${days} days`
          : ""
        : context.duration,
    });
  }

  function fieldError(field: CoreField) {
    const value = context[field].trim();
    if (!value) {
      return field === "timing"
        ? "Choose when you’d like to go, or keep your dates flexible."
        : field === "duration"
          ? "Choose a trip length, or select Not sure yet."
          : "Choose who you’re travelling with, or select Not sure yet.";
    }
    if (field === "timing" && timingMode === "dates") {
      const start = dateNumber(range.start);
      const end = dateNumber(range.end);
      if (start === null || end === null)
        return "Add both arrival and departure dates, or choose flexible dates.";
      if (range.start < today)
        return "Choose an arrival date from today onwards, or keep dates flexible.";
      if (end < start)
        return "Your departure date needs to be on or after arrival.";
    }
    if (field === "duration" && customDuration) {
      const days = Number(durationNumber);
      if (!Number.isInteger(days) || days < 1 || days > 365)
        return "Choose between 1 and 365 days, or select Not sure yet.";
    }
    return "";
  }

  function advance(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled) return;
    if (current) {
      const issue = fieldError(current);
      if (issue) {
        setError(issue);
        return;
      }
      setError("");
      if (editing) {
        setEditing(null);
        return;
      }
      let next = step + 1;
      while (
        next < questionOrder.length &&
        context[questionOrder[next]].trim() &&
        !fieldError(questionOrder[next])
      ) {
        next += 1;
      }
      setStep(next);
      return;
    }
    const incomplete = coreFields.find((field) => fieldError(field));
    if (incomplete) {
      setEditing(incomplete);
      setError(fieldError(incomplete));
      return;
    }
    onSubmit();
  }

  function back() {
    setError("");
    if (editing) setEditing(null);
    else if (step > 0) setStep(step - 1);
    else onBack();
  }

  function edit(field: CoreField) {
    setError("");
    setEditing(field);
  }

  const title = current
    ? questions[current].title
    : "Your Japan trip, in a few words";
  const hint = current
    ? questions[current].hint
    : "Does this feel like your trip? Change anything before we build the plan.";

  return (
    <section className={styles.card} aria-labelledby={`${id}-title`}>
      <div className={styles.intro}>
        <span className={styles.eyebrow}>A trip that feels like you</span>
        <span className={styles.country}>
          <MapPin aria-hidden="true" /> Japan
        </span>
      </div>
      <ol className={styles.progress} aria-label="Your trip brief">
        {coreFields.map((field) => {
          const answered = !needsAnswer(field, context, today);
          const Icon =
            field === "timing"
              ? CalendarDays
              : field === "duration"
                ? Route
                : Users;
          return (
            <li
              key={field}
              className={
                current === field
                  ? styles.activeStep
                  : answered
                    ? styles.completeStep
                    : ""
              }
              aria-current={current === field ? "step" : undefined}
            >
              <span>
                {answered && current !== field ? (
                  <Check aria-hidden="true" />
                ) : (
                  <Icon aria-hidden="true" />
                )}
              </span>
              {field === "timing"
                ? "When"
                : field === "duration"
                  ? "How long"
                  : "Who’s going"}
            </li>
          );
        })}
      </ol>

      {current && existingBrief.length > 0 && (
        <details className={styles.requestSummary}>
          <summary>
            Already in your brief{" "}
            <span>
              {existingBrief.length}{" "}
              {existingBrief.length === 1 ? "detail" : "details"} included
            </span>
          </summary>
          <dl>
            {existingBrief.map(([field, value]) => (
              <div key={field}>
                <dt>{labels[field as keyof PlanningContext]}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}

      <form className={styles.form} onSubmit={advance} noValidate>
        <div className={styles.questionHeading}>
          <h2 id={`${id}-title`} ref={headingRef} tabIndex={-1}>
            {title}
          </h2>
          <p>{hint}</p>
          {!current && briefChips(context).length > 0 && (
            <ul className={styles.summary} aria-label="Your brief so far">
              {briefChips(context).map((chip, index) => (
                <li key={index}>{chip}</li>
              ))}
            </ul>
          )}
        </div>

        {current === "timing" && (
          <fieldset
            disabled={disabled}
            className={styles.question}
            aria-describedby={error ? `${id}-error` : undefined}
          >
            <legend className={styles.srOnly}>
              When would you like to visit Japan?
            </legend>
            <div className={styles.choices}>
              {(
                [
                  ["flexible", "My dates are flexible"],
                  ["season", "I have a month or season"],
                  ["dates", "I know my dates"],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  className={styles.choice}
                  aria-pressed={timingMode === mode}
                  onClick={() => chooseTiming(mode)}
                >
                  {label}
                </button>
              ))}
            </div>
            {timingMode === "flexible" && (
              <p className={styles.answerHint}>
                <Check aria-hidden="true" /> We’ll keep dates open and suggest a
                route you can adapt.
              </p>
            )}
            {timingMode === "season" && (
              <label htmlFor={`${id}-season`}>
                Month or season
                <input
                  id={`${id}-season`}
                  value={context.timing}
                  onChange={(event) => update("timing", event.target.value)}
                  maxLength={160}
                  placeholder="For example, April 2027 or next autumn"
                  autoComplete="off"
                  aria-invalid={Boolean(error)}
                />
              </label>
            )}
            {timingMode === "dates" && (
              <div className={styles.dateFields}>
                <label htmlFor={`${id}-arrival`}>
                  Arrive in Japan
                  <input
                    id={`${id}-arrival`}
                    type="date"
                    min={today}
                    value={range.start}
                    onChange={(event) =>
                      updateDate("start", event.target.value)
                    }
                    aria-invalid={Boolean(error)}
                  />
                </label>
                <label htmlFor={`${id}-departure-date`}>
                  Leave Japan
                  <input
                    id={`${id}-departure-date`}
                    type="date"
                    min={range.start || today}
                    value={range.end}
                    onChange={(event) => updateDate("end", event.target.value)}
                    aria-invalid={Boolean(error)}
                  />
                </label>
                <p className={styles.fieldHint}>
                  Approximate dates are fine. Nothing is being booked.
                </p>
              </div>
            )}
          </fieldset>
        )}

        {current === "duration" && (
          <fieldset
            disabled={disabled}
            className={styles.question}
            aria-describedby={error ? `${id}-error` : undefined}
          >
            <legend className={styles.srOnly}>
              How many days would you like in Japan?
            </legend>
            <div className={styles.choices}>
              {durationOptions.map((days) => (
                <button
                  key={days}
                  type="button"
                  className={styles.choice}
                  aria-pressed={
                    !customDuration && context.duration === `${days} days`
                  }
                  onClick={() => {
                    setCustomDuration(false);
                    update("duration", `${days} days`);
                  }}
                >
                  {days} days
                </button>
              ))}
              <button
                type="button"
                className={styles.choice}
                aria-pressed={customDuration}
                onClick={() => {
                  if (customDuration) return;
                  setCustomDuration(true);
                  update("duration", "");
                }}
              >
                Another length
              </button>
              <button
                type="button"
                className={styles.choice}
                aria-pressed={context.duration === "Not sure yet"}
                onClick={() => {
                  setCustomDuration(false);
                  update("duration", "Not sure yet");
                }}
              >
                Not sure yet
              </button>
            </div>
            {customDuration && (
              <label className={styles.shortField} htmlFor={`${id}-days`}>
                Days in Japan
                <input
                  id={`${id}-days`}
                  aria-label="Days in Japan"
                  aria-describedby={`${id}-days-hint`}
                  type="number"
                  min={1}
                  max={365}
                  step={1}
                  inputMode="numeric"
                  value={durationNumber}
                  onChange={(event) =>
                    update(
                      "duration",
                      event.target.value ? `${event.target.value} days` : "",
                    )
                  }
                  aria-invalid={Boolean(error)}
                />
                <span className={styles.fieldHint} id={`${id}-days-hint`}>
                  For longer trips, we’ll draft the first 21 days and keep your
                  full trip length.
                </span>
              </label>
            )}
            {context.duration === "Not sure yet" && (
              <p className={styles.answerHint}>
                We’ll suggest a starting length and clearly label it as a
                suggestion.
              </p>
            )}
            {!customDuration &&
              context.duration &&
              context.duration !== "Not sure yet" &&
              !durationOptions.some(
                (days) => context.duration === `${days} days`,
              ) && (
                <p className={styles.answerHint}>
                  Current trip length: {context.duration}
                </p>
              )}
          </fieldset>
        )}

        {current === "party" && (
          <fieldset
            disabled={disabled}
            className={styles.question}
            aria-describedby={error ? `${id}-error` : undefined}
          >
            <legend className={styles.srOnly}>
              Who are you travelling with?
            </legend>
            <div className={styles.choices}>
              {partyOptions.map((option) => (
                <button
                  key={option}
                  type="button"
                  className={styles.choice}
                  aria-pressed={party.base === option}
                  onClick={() =>
                    update(
                      "party",
                      option !== party.base || !party.detail
                        ? option
                        : `${option}: ${party.detail}`,
                    )
                  }
                >
                  {option}
                </button>
              ))}
            </div>
            {party.base !== "Not sure yet" && (
              <label htmlFor={`${id}-group`}>
                A little more about your group{" "}
                <span className={styles.optional}>(optional)</span>
                <input
                  id={`${id}-group`}
                  value={party.detail}
                  maxLength={140}
                  placeholder="For example, two adults and one child"
                  onChange={(event) =>
                    update(
                      "party",
                      party.base
                        ? `${party.base}${event.target.value ? `: ${event.target.value}` : ""}`
                        : event.target.value,
                    )
                  }
                  autoComplete="off"
                />
                <span className={styles.fieldHint}>
                  A general description is enough. Leave out names and personal
                  details.
                </span>
              </label>
            )}
          </fieldset>
        )}

        {!current && (
          <>
            {calendarDays(context.timing) !== null && (
              <p className={styles.fieldHint}>
                Your dates span {calendarDays(context.timing)} days, including
                arrival and departure. You can edit the trip length if only part
                of that time is for this route.
              </p>
            )}
            <p className={styles.fieldHint}>
              We’ll draft up to 21 days at a time. Your full trip length stays
              in your brief.
            </p>
            <dl className={styles.brief}>
              {coreFields.map((field) => (
                <div key={field}>
                  <dt>{labels[field]}</dt>
                  <dd>
                    <span>
                      {context[field]}
                      {existingBrief.some(
                        ([key, value]) =>
                          key === field && value === context[field],
                      ) && (
                        <span className={styles.source}>
                          Already in your brief
                        </span>
                      )}
                    </span>
                    <button
                      type="button"
                      className={styles.edit}
                      onClick={() => edit(field)}
                      disabled={disabled}
                      aria-label={`Edit ${labels[field].toLowerCase()}`}
                    >
                      <Pencil aria-hidden="true" />
                      <span>Edit</span>
                    </button>
                  </dd>
                </div>
              ))}
            </dl>
            <section
              className={styles.personalize}
              aria-labelledby={`${id}-personal`}
            >
              <div className={styles.personalHead}>
                <h3 id={`${id}-personal`}>
                  <SlidersHorizontal aria-hidden="true" />
                  Make it more personal
                </h3>
                <span>Optional · tap any that fit</span>
              </div>
              <fieldset disabled={disabled} className={styles.optionalFields}>
                <legend className={styles.srOnly}>
                  Optional trip preferences
                </legend>
                <div
                  className={styles.group}
                  role="group"
                  aria-labelledby={`${id}-interest-label`}
                >
                  <p className={styles.groupLabel} id={`${id}-interest-label`}>
                    What are you into?{" "}
                    <span className={styles.optional}>Choose any</span>
                  </p>
                  <div className={styles.chips}>
                    {interestOptions.map((option) => {
                      const chosen = interests.chosen.includes(option);
                      return (
                        <button
                          key={option}
                          type="button"
                          className={styles.chip}
                          aria-pressed={chosen}
                          onClick={() =>
                            updateInterests(
                              chosen
                                ? interests.chosen.filter(
                                    (item) => item !== option,
                                  )
                                : [...interests.chosen, option],
                              interests.other,
                            )
                          }
                        >
                          {chosen && <Check aria-hidden="true" />}
                          {option}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      className={styles.chip}
                      aria-pressed={otherOpen}
                      aria-expanded={otherOpen}
                      aria-controls={`${id}-interests`}
                      onClick={() => {
                        if (otherOpen) updateInterests(interests.chosen, "");
                        setOtherOpen(!otherOpen);
                        if (!otherOpen)
                          requestAnimationFrame(() =>
                            document.getElementById(`${id}-interests`)?.focus(),
                          );
                      }}
                    >
                      {otherOpen && <Check aria-hidden="true" />}
                      Something else
                    </button>
                  </div>
                  {otherOpen && (
                    <label htmlFor={`${id}-interests`}>
                      What are you looking forward to?
                      <input
                        id={`${id}-interests`}
                        value={interests.other}
                        maxLength={Math.max(
                          20,
                          238 - joinInterests(interests.chosen, "").length,
                        )}
                        onChange={(event) =>
                          updateInterests(interests.chosen, event.target.value)
                        }
                        placeholder="Coffee, ramen, a ryokan night, sumo…"
                        autoComplete="off"
                      />
                    </label>
                  )}
                </div>
                <div
                  className={styles.group}
                  role="group"
                  aria-labelledby={`${id}-budget-label`}
                >
                  <p className={styles.groupLabel} id={`${id}-budget-label`}>
                    Budget per person{" "}
                    <span className={styles.optional}>
                      Rough total, including flights
                    </span>
                  </p>
                  <div className={styles.chips}>
                    {budgetOptions.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        className={styles.chip}
                        aria-pressed={context.budget === option.value}
                        onClick={() =>
                          update(
                            "budget",
                            context.budget === option.value ? "" : option.value,
                          )
                        }
                      >
                        {option.label}
                      </button>
                    ))}
                    {context.budget &&
                      !budgetOptions.some(
                        (option) => option.value === context.budget,
                      ) && (
                        <button
                          type="button"
                          className={`${styles.chip} ${styles.ownWords}`}
                          aria-pressed="true"
                          title={context.budget}
                          onClick={() => update("budget", "")}
                        >
                          <Check aria-hidden="true" />
                          <span>“{context.budget}”</span>
                        </button>
                      )}
                  </div>
                </div>
                <div
                  className={styles.group}
                  role="group"
                  aria-labelledby={`${id}-pace-label`}
                >
                  <p className={styles.groupLabel} id={`${id}-pace-label`}>
                    How do you like to travel?
                  </p>
                  <div className={styles.chips}>
                    {paceOptions.map((option) => (
                      <button
                        key={option}
                        type="button"
                        className={styles.chip}
                        aria-pressed={context.pace === option}
                        onClick={() =>
                          update("pace", context.pace === option ? "" : option)
                        }
                      >
                        {option}
                      </button>
                    ))}
                    {context.pace &&
                      !(paceOptions as readonly string[]).includes(
                        context.pace,
                      ) && (
                        <button
                          type="button"
                          className={`${styles.chip} ${styles.ownWords}`}
                          aria-pressed="true"
                          title={context.pace}
                          onClick={() => update("pace", "")}
                        >
                          <Check aria-hidden="true" />
                          <span>“{context.pace}”</span>
                        </button>
                      )}
                  </div>
                </div>
                <label htmlFor={`${id}-city`} className={styles.cityField}>
                  Where are you starting from?
                  <input
                    id={`${id}-city`}
                    value={context.departure}
                    maxLength={160}
                    onChange={(event) =>
                      update("departure", event.target.value)
                    }
                    placeholder="Your city, if you’d like to share it"
                    autoComplete="off"
                  />
                  <span className={styles.fieldHint}>
                    Enter a city yourself. We don’t look up your location.
                  </span>
                </label>
              </fieldset>
            </section>
            <p className={styles.reviewNote}>
              We’ll use this brief to create a suggested route. You can change
              it afterwards; no bookings or uploads are needed.
            </p>
          </>
        )}

        {error && (
          <p className={styles.error} id={`${id}-error`} role="alert">
            {error}
          </p>
        )}
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.back}
            onClick={back}
            disabled={disabled}
          >
            <ArrowLeft aria-hidden="true" />
            <span className={styles.backLabel}>
              {editing ? "Back to brief" : step > 0 ? "Back" : "Edit request"}
            </span>
          </button>
          <button type="submit" className={styles.primary} disabled={disabled}>
            {current
              ? editing
                ? "Save answer"
                : "Continue"
              : "Build my Japan plan"}
            <ArrowRight aria-hidden="true" />
          </button>
        </div>
        {current && (
          <p className={styles.footerNote}>
            Just getting to know your trip. Your plan starts after you review
            the brief.
          </p>
        )}
      </form>
    </section>
  );
}
