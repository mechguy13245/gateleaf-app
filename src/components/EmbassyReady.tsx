import { useEffect, useMemo, useRef, useState } from "react";
import { Check, RotateCcw } from "lucide-react";
import { ChangePreview } from "./ChangePreview";
import { Modal, Notice, spin } from "./shared";
import { privateDraftText } from "@/lib/draft-privacy";
import {
  applyItineraryChanges,
  cleanupChanges,
  itineraryRequest,
  itineraryResultSchema,
  openNights,
  rewriteChanges,
  stayFills,
  type ItineraryChange,
} from "@/lib/itinerary";
import { dateLines } from "@/lib/packet/layout";
import { fmt } from "@/lib/trip";
import type { Day, Trip } from "@/lib/types";
import styles from "./Schedule.module.css";

type Rewrite =
  | { state: "working"; count: number }
  | { state: "done"; changes: ItineraryChange[]; rejected: number[] }
  | {
      state: "failed";
      message: string;
      cleanup: ItineraryChange[] | null;
      retry: boolean;
    };

const fieldNames = {
  activity: "Activity",
  contact: "Contact",
  accommodation: "Accommodation",
};

function list(dates: string[], format = true) {
  const shown = dates.slice(0, 5).map((d) => (format ? fmt(d) : d));
  if (dates.length > 5)
    return shown.join(", ") + " and " + (dates.length - 5) + " more";
  return shown.length > 1
    ? shown.slice(0, -1).join(", ") + " and " + shown.at(-1)
    : shown.join("");
}

function label(day: Day | undefined, index: number) {
  return day && dateLines(day.date) ? fmt(day.date) : "day " + (index + 1);
}

function dayHeading(day: Day, index: number) {
  const date = dateLines(day.date);
  return date
    ? date[0] + " · " + date[1]
    : "Day " + (index + 1) + " · Date to confirm";
}

// Preview every proposed change; the traveler accepts or rejects each one
// (GL-048). Hotels and contacts come only from confirmed stays.
export function EmbassyReady({
  username,
  trip,
  days,
  provider,
  close,
  apply,
}: {
  username?: string;
  trip: Trip;
  days: Day[];
  provider: string;
  close: () => void;
  apply: (next: Day[], changed: number) => void;
}) {
  const fills = useMemo(() => stayFills(trip, days), [trip, days]);
  const request = useMemo(() => itineraryRequest(days), [days]);
  // Detected identifiers never leave the device (GL-022).
  const flagged = useMemo(
    () => request.days.filter((d) => privateDraftText(d.activity)),
    [request],
  );
  const [rewrite, setRewrite] = useState<Rewrite>(() =>
    flagged.length
      ? {
          state: "failed",
          retry: false,
          cleanup: null,
          message:
            "Remove booking references, ID numbers or financial details from " +
            list(
              flagged.map((d) => label(days[d.day - 1], d.day - 1)),
              false,
            ) +
            " first. Nothing was sent to AI.",
        }
      : request.days.length
        ? { state: "working", count: request.days.length }
        : { state: "done", changes: [], rejected: [] },
  );
  const [declined, setDeclined] = useState<ReadonlySet<string>>(new Set());
  const controller = useRef<AbortController | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!request.days.length || flagged.length) return;
    const ask = new AbortController();
    controller.current = ask;
    void (async () => {
      try {
        const response = await fetch("/api/itinerary", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Gateleaf-User": encodeURIComponent(username ?? ""),
            "Idempotency-Key": crypto.randomUUID(),
          },
          body: JSON.stringify(request),
          signal: AbortSignal.any([ask.signal, AbortSignal.timeout(80_000)]),
        });
        const body = await response.json().catch(() => null);
        if (!response.ok)
          throw Error(
            body?.error ??
              "The itinerary rewrite is unavailable right now. Your schedule is unchanged.",
          );
        const parsed = itineraryResultSchema.safeParse(body);
        if (!parsed.success)
          throw Error(
            "The rewrite didn’t come back in a usable form. Your schedule is unchanged.",
          );
        if (ask.signal.aborted) return;
        setRewrite({
          state: "done",
          changes: rewriteChanges(days, parsed.data),
          rejected: parsed.data.rejected,
        });
      } catch (error) {
        if (ask.signal.aborted) return;
        setRewrite({
          state: "failed",
          retry: true,
          cleanup: null,
          message:
            error instanceof Error &&
            error.name !== "TimeoutError" &&
            error.name !== "TypeError"
              ? error.message
              : "The itinerary rewrite couldn’t connect or took too long. Your schedule is unchanged.",
        });
      } finally {
        if (controller.current === ask) controller.current = null;
      }
    })();
    return () => ask.abort();
  }, [request, flagged, days, attempt, username]);

  function stop() {
    controller.current?.abort();
    controller.current = null;
    setRewrite({
      state: "failed",
      retry: true,
      cleanup: null,
      message: "Rewrite stopped. Your activities are unchanged.",
    });
  }

  const activities =
    rewrite.state === "done"
      ? rewrite.changes
      : rewrite.state === "failed"
        ? (rewrite.cleanup ?? [])
        : [];
  const changes = [...activities, ...fills].sort(
    (a, b) =>
      a.index - b.index ||
      Object.keys(fieldNames).indexOf(a.field) -
        Object.keys(fieldNames).indexOf(b.field),
  );
  const accepted = new Set(
    changes.map((c) => c.id).filter((id) => !declined.has(id)),
  );
  const next = applyItineraryChanges(days, changes, accepted);
  const open = openNights(trip, next);
  const byRow = new Map<number, ItineraryChange[]>();
  for (const item of changes)
    byRow.set(item.index, [...(byRow.get(item.index) ?? []), item]);
  const toggle = (id: string, use: boolean) =>
    setDeclined((current) => {
      const out = new Set(current);
      if (use) out.delete(id);
      else out.add(id);
      return out;
    });
  const rejectedDays =
    rewrite.state === "done"
      ? rewrite.rejected.map((d) => label(days[d - 1], d - 1))
      : [];
  const working = rewrite.state === "working";

  return (
    <Modal title="Make it embassy-ready" close={close} wide>
      <p>Nothing changes until you apply it. Untick anything you don’t want.</p>
      <ul className={styles.rules}>
        <li>
          <b>Activities</b> are rewritten by {provider} as one or two definite
          lines, using only the places and times already in each day. Only the
          activity text is sent.
        </li>
        <li>
          <b>Hotels and contacts</b> are copied from your confirmed stays, never
          from AI.
        </li>
      </ul>
      <div className={styles.status} role="status" aria-live="polite">
        {rewrite.state === "working" ? (
          <>
            {spin}
            <span>
              Rewriting {rewrite.count}{" "}
              {rewrite.count === 1 ? "activity" : "activities"} with {provider}…
            </span>
            <button className="link" onClick={stop}>
              Stop
            </button>
          </>
        ) : rewrite.state === "done" ? (
          <>
            <Check aria-hidden />
            <span>
              {rewrite.changes.length
                ? rewrite.changes.length +
                  (rewrite.changes.length === 1
                    ? " activity rewritten. Check it reads right."
                    : " activities rewritten. Check each one reads right.")
                : request.days.length
                  ? "Your activities already read as definite lines."
                  : "There are no activities to rewrite yet."}
            </span>
          </>
        ) : (
          <div className="stack small">
            <span>{rewrite.message}</span>
            {rewrite.cleanup ? (
              <span>
                Showing a basic clean-up instead: it only shortens and removes
                alternatives, using words already in each day.
              </span>
            ) : (
              <span>
                You can still use the hotel and contact details below.
              </span>
            )}
            <div className="row wrap">
              {rewrite.retry && (
                <button
                  className="link"
                  onClick={() => {
                    setDeclined(new Set());
                    setRewrite({
                      state: "working",
                      count: request.days.length,
                    });
                    setAttempt((n) => n + 1);
                  }}
                >
                  <RotateCcw /> Try the rewrite again
                </button>
              )}
              {!rewrite.cleanup && (
                <button
                  className="link"
                  onClick={() =>
                    setRewrite({ ...rewrite, cleanup: cleanupChanges(days) })
                  }
                >
                  Use a basic clean-up instead
                </button>
              )}
            </div>
          </div>
        )}
      </div>
      {changes.length > 0 && (
        <div className={styles.bulk}>
          <span>
            {accepted.size} of {changes.length}{" "}
            {changes.length === 1 ? "change" : "changes"} selected
          </span>
          <span className="row wrap">
            <button className="link" onClick={() => setDeclined(new Set())}>
              Use all
            </button>
            <button
              className="link"
              onClick={() => setDeclined(new Set(changes.map((c) => c.id)))}
            >
              Use none
            </button>
          </span>
        </div>
      )}
      {changes.length > 0 && (
        <ol className={styles.days} aria-label="Proposed changes">
          {[...byRow].map(([index, items]) => (
            <li key={index} className={styles.day}>
              <h3>{dayHeading(days[index], index)}</h3>
              {items.map((item) => (
                <label key={item.id} className={styles.change}>
                  <input
                    type="checkbox"
                    checked={accepted.has(item.id)}
                    onChange={(e) => toggle(item.id, e.target.checked)}
                    aria-label={
                      "Use the new " +
                      fieldNames[item.field].toLowerCase() +
                      " for " +
                      fmt(item.date)
                    }
                  />
                  <span className={styles.text}>
                    <span className={styles.field}>
                      <b>{fieldNames[item.field]}</b>
                      <small>
                        {item.origin === "stay"
                          ? "From your confirmed stay · " + item.source
                          : item.origin === "rewrite"
                            ? "Rewritten by AI · check it"
                            : "Basic clean-up"}
                      </small>
                    </span>
                    <span className={styles.before}>
                      <span className={styles.tag}>Now</span>
                      {item.before.trim() || "Blank"}
                    </span>
                    <span className={styles.after}>
                      <span className={styles.tag}>New</span>
                      {item.after}
                    </span>
                  </span>
                </label>
              ))}
            </li>
          ))}
        </ol>
      )}
      {!working && !changes.length && (
        <Notice good>
          Nothing to change: activities read clearly and every night covered by
          a confirmed stay already lists it.
        </Notice>
      )}
      {(open.empty.length > 0 ||
        open.overlapping.length > 0 ||
        rejectedDays.length > 0) && (
        <div className={styles.open}>
          <b>Still needs you</b>
          <ul>
            {open.empty.length > 0 && (
              <li>
                No hotel yet for {list(open.empty)}. Add the actual stay or
                overnight travel in Documents or Checks.
              </li>
            )}
            {open.overlapping.length > 0 && (
              <li>
                More than one confirmed stay on {list(open.overlapping)}. Choose
                the right one in Checks.
              </li>
            )}
            {rejectedDays.length > 0 && (
              <li>
                Kept as written: {list(rejectedDays, false)}. The rewrite named
                something that isn’t in that day’s plan, so it wasn’t offered.
              </li>
            )}
          </ul>
        </div>
      )}
      <ChangePreview trip={{ ...trip, days }} days={next} />
      <p className="fine">
        Your itinerary stays a draft until you review every day and tick the
        review box before downloading.
      </p>
      <div className={"modal-actions " + styles.actions}>
        <button
          className="primary"
          disabled={working || !accepted.size}
          onClick={() => apply(next, accepted.size)}
        >
          {working
            ? "Waiting for the rewrite…"
            : accepted.size
              ? "Apply " +
                accepted.size +
                (accepted.size === 1 ? " change" : " changes")
              : "Select a change to apply"}
        </button>
      </div>
    </Modal>
  );
}
