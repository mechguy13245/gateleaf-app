import { routedElsewhere, scopeStatus } from "./eligibility";
import { pendingReply } from "./requests";
import { checklist, confirmedFor, findings, readyForReview } from "./rules";
import type { Person, Trip } from "./types";

export function scheduleState(trip: Trip, checks = findings(trip)) {
  if (!trip.days.length) return "Schedule missing";
  if (!readyForReview(trip, checks)) return "Schedule needs attention";
  return trip.reviewed ? "Schedule reviewed" : "Schedule awaiting review";
}

// This summary stays in the traveler's own workspace. A shared status only
// communicates the traveler's decision, never the reasons for this prompt.
export function unfinishedWork(trip: Trip) {
  const open: string[] = [];
  const checks = findings(trip);
  const schedule = scheduleState(trip, checks);
  if (schedule !== "Schedule reviewed") open.push(schedule);
  const concerns = checks.filter((f) => f.level !== "match").length;
  if (concerns)
    open.push(concerns + (concerns === 1 ? " open check" : " open checks"));
  // A traveler routed to another office has no checklist here to finish.
  const incomplete = trip.people.filter((p) =>
    !confirmedFor(trip, p)
      ? !routedElsewhere(scopeStatus(trip, p))
      : checklist(p).some(
          (item) => item.id === "history" || !p.checked.includes(item.id),
        ),
  ).length;
  if (incomplete)
    open.push(
      incomplete +
        (incomplete === 1 ? " unfinished checklist" : " unfinished checklists"),
    );
  if (pendingReply(trip) !== undefined) open.push("A follow-up is still open");
  return open;
}

// Keep shared items checked. A previous answer cannot confirm a different
// document, even if the traveler later switches back to the first answer.
export function updateChecklist(current: Person, change: Partial<Person>) {
  const next = { ...current, ...change };
  const before = checklist(current);
  const after = checklist(next);
  const previouslyApplicable = new Set(before.map(({ id }) => id));
  const applicable = new Set(after.map(({ id }) => id));
  next.checked = next.checked.filter(
    (id) =>
      applicable.has(id) && previouslyApplicable.has(id) && id !== "history",
  );
  const cleared = before.filter(
    (item) => current.checked.includes(item.id) && !applicable.has(item.id),
  );
  const added = after.filter(
    (item) => item.id !== "history" && !previouslyApplicable.has(item.id),
  );
  const message = [
    cleared.length
      ? "Cleared because your answer changed — " +
        cleared.map((item) => item.title).join(", ") +
        "."
      : "",
    added.length
      ? "Please check " +
        added.map((item) => "“" + item.title + "”").join(" and ") +
        " for this answer."
      : "",
  ]
    .filter(Boolean)
    .join(" ");
  return { next, message };
}
