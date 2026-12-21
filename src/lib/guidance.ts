import type { Section } from "../components/shared";
import {
  changedFields,
  dateDifferences,
  pendingReply,
  requestFor,
} from "./filing";
import { incompleteContact } from "./schedule-review";
import { unsafeText } from "./packet/layout";
import { routedElsewhere, scopeStatus } from "./eligibility";
import {
  bookingContactForReview,
  blocksReview,
  reviewField,
  checklist,
  confirmedFor,
  describesExit,
  findings,
  missing,
  pageDiff,
  readyForReview,
  type Finding,
} from "./rules";
import {
  datesBetween,
  staysAt,
  staysFor,
  staySummary,
  validDate,
} from "./stays";
import { fmt } from "./trip";
import type { Day, FieldKey, Person, Stay, Trip } from "./types";

export type Step = {
  section: Section;
  message: string;
  action: string;
  focus: string;
  editor?: "manual" | "correction";
  finding?: Finding;
  personId?: string;
  filingId?: string;
};

const schedule = (message: string, action: string, focus: string): Step => ({
  section: "Schedule",
  message,
  action,
  focus,
});

function manual(field: FieldKey, message: string, stay = 0): Step {
  return {
    section: "Checks",
    editor: "manual",
    focus: factId(field, stay),
    message,
    action:
      field === "contact"
        ? "Add stay contact"
        : field === "hotel"
          ? "Add accommodation"
          : field === "checkIn" || field === "checkOut"
            ? "Check stay dates"
            : field === "request" || field === "deadline"
              ? "Check request"
              : field === "policyStart" || field === "policyEnd"
                ? "Check policy dates"
                : "Check travel dates",
  };
}

export function factId(key: FieldKey, index = 0) {
  return "details-" + key + "-" + index;
}

function isMissingDate(stay: Stay) {
  return (
    !validDate(stay.checkIn) ||
    !validDate(stay.checkOut) ||
    stay.checkOut <= stay.checkIn
  );
}

function stayDateTarget(trip: Trip, id: string, message: string): Step {
  const places = staysFor(trip);
  const { arrival, returnDate } = trip.facts;
  const { gaps, conflicts } = staySummary(places, trip.facts);
  if (id === "stay-overlap") {
    const later = conflicts[0].stays.at(-1)!;
    return manual("checkIn", message, places.indexOf(later));
  }
  if (id === "stay-gap") {
    const gap = gaps[0].date;
    const before = places.findLastIndex((s) => s.checkOut <= gap);
    return before < 0
      ? manual("checkIn", message)
      : manual("checkOut", message, before);
  }
  if (id === "stay-outside") {
    const index = places.findIndex(
      (s) =>
        validDate(s.checkIn) &&
        validDate(s.checkOut) &&
        (s.checkIn < arrival! || s.checkOut > returnDate!),
    );
    return manual(
      places[index]?.checkIn < arrival! ? "checkIn" : "checkOut",
      message,
      index,
    );
  }
  const first = Math.max(0, places.findIndex(isMissingDate));
  return manual(
    !validDate(places[first]?.checkIn) ? "checkIn" : "checkOut",
    message,
    first,
  );
}

function missingForRow(trip: Trip, index: number) {
  const { days, facts } = trip;
  const day = days[index];
  return missing(
    day,
    index === days.length - 1 ||
      (validDate(facts.returnDate) && day.date >= facts.returnDate),
  );
}
function firstRow(trip: Trip, id: string): [number, keyof Day] {
  const reviewed = reviewField(trip, id);
  if (reviewed) return reviewed;
  const fields = ["date", "activity", "contact", "accommodation"] as const;
  const places = staysFor(trip);
  const { days, facts } = trip;
  for (const [i, day] of days.entries()) {
    if (id === "row-text") {
      const field = fields.find((k) => unsafeText(day[k]));
      if (field) return [i, field];
    }
    if (
      id === "row-order" &&
      (!validDate(day.date) ||
        (i > 0 &&
          Date.parse(day.date) - Date.parse(days[i - 1].date) !== 86400000))
    )
      return [i, "date"];
    if (
      id === "row-dates" &&
      ((i === 0 && validDate(facts.arrival) && day.date !== facts.arrival) ||
        (i === days.length - 1 &&
          validDate(facts.returnDate) &&
          day.date !== facts.returnDate))
    )
      return [i, "date"];
    if (
      id === "row-departure" &&
      validDate(day.date) &&
      day.date < facts.returnDate! &&
      describesExit(day.activity)
    )
      return [i, "activity"];
    if (
      id === "row-contact" &&
      bookingContactForReview(day, places, facts.returnDate)
    )
      return [i, "contact"];
    if (id === "row-gaps") {
      const field = missingForRow(trip, i)[0] as keyof Day | undefined;
      if (field) return [i, field];
    }
  }
  return [0, "date"];
}

// Use the same rules for the checks list and the returning traveler's next action.
// This is navigation only. No answer, review or filing is inferred here.
export function stepForFinding(trip: Trip, finding: Finding): Step {
  const { id, keys, detail } = finding;
  const f = trip.facts;
  if (id.startsWith("row-")) {
    const [i, field] = firstRow(trip, id);
    const row = trip.days[i];
    const message =
      id === "row-gaps" && row && validDate(row.date)
        ? "Add " +
          (field === "activity"
            ? "your plans"
            : field === "contact"
              ? "a contact"
              : "where you’ll stay") +
          " for " +
          fmt(row.date) +
          "."
        : detail;
    return schedule(message, "Check " + field, "schedule-" + field + "-" + i);
  }
  if (id === "no-rows") {
    if (!validDate(f.arrival) || !validDate(f.returnDate))
      return manual(!validDate(f.arrival) ? "arrival" : "returnDate", detail);
    return schedule(
      detail,
      "Start schedule",
      datesBetween(f.arrival, f.returnDate).length
        ? "schedule-rebuild"
        : "schedule-add",
    );
  }
  if (id === "contact-format") {
    const stay = staysFor(trip).findIndex((s) => incompleteContact(s.contact));
    return manual("contact", detail, Math.max(0, stay));
  }
  if (
    ["draftArrival", "draftReturn", "draftHotel"].includes(id) &&
    datesBetween(f.arrival, f.returnDate).length
  ) {
    return {
      section: "Checks",
      editor: "correction",
      message:
        id === "draftHotel"
          ? "Check which property belongs on your schedule before updating the stay."
          : id === "draftReturn"
            ? "Check whether your departure should move from " +
              fmt(f.draftReturn) +
              " to " +
              fmt(f.returnDate) +
              "."
            : "Check whether your arrival should move from " +
              fmt(f.draftArrival) +
              " to " +
              fmt(f.arrival) +
              ".",
      action: "Preview fix",
      focus: "correction-start",
      finding,
    };
  }
  if (id === "stay" || id.startsWith("stay-") || id === "hotel-dates") {
    return stayDateTarget(trip, id, detail);
  }
  let key = keys[0];
  if (id === "journey") key = validDate(f.arrival) ? "returnDate" : "arrival";
  if (id === "first-night") key = "checkIn";
  if (id === "return") key = "returnDate";
  if (id === "draft-order") key = "draftReturn";
  if (
    id === "policy-order" ||
    (id === "policy" &&
      validDate(f.policyStart) &&
      (!f.policyEnd || (validDate(f.arrival) && f.policyStart <= f.arrival)))
  )
    key = "policyEnd";
  return manual(key, detail);
}

function checklistStep(trip: Trip, person: Person): Step | undefined {
  const step = (message: string, action: string, focus: string): Step => ({
    section: "Travelers",
    message,
    action,
    focus,
    personId: person.id,
  });
  if (!confirmedFor(trip, person)) {
    const status = scopeStatus(trip, person);
    if (status.kind === "residence")
      return step(
        "Choose where " +
          person.name +
          " lives to find the right visa office and paperwork list.",
        "Choose state",
        "traveler-scope",
      );
    if (status.kind === "questions")
      return step(
        "Answer a few quick questions about " +
          person.name +
          "’s visa application.",
        "Answer for " + person.name,
        "scope-" + status.next,
      );
    return;
  }
  if (person.previousPassport === "unknown")
    return step(
      "Confirm whether " + person.name + " has had a previous passport.",
      "Answer for " + person.name,
      "passport-history",
    );
  const task = checklist(person).find(
    (item) => !person.checked.includes(item.id),
  );
  if (task)
    return step(
      "Next on " + person.name + "’s list · " + task.title,
      "Go to item",
      "task-" + task.id,
    );
}

export { pendingReply as pendingFiling };

// A selected task keeps its own next action. The global selector below still
// drives returning-trip entry and deliberate correction auto-advance.
export function nextStepForSection(
  trip: Trip,
  section: Section,
  travelerId?: string,
): Step {
  // A live request remains visible across tasks, explicitly labeled by the UI.
  if (pendingReply(trip) !== undefined) return nextStep(trip, travelerId);
  if (section !== "Schedule") return nextStep(trip, travelerId);

  if (!trip.days.length) {
    const haveDates =
      datesBetween(trip.facts.arrival, trip.facts.returnDate).length > 0;
    if (haveDates)
      return schedule(
        "Your travel dates are ready. Create the daily rows to start your schedule.",
        "Create daily rows",
        "schedule-rebuild",
      );
    return {
      ...schedule(
        "Start with your travel dates, or add an undated row while you decide.",
        "Enter travel dates",
        factId(validDate(trip.facts.arrival) ? "returnDate" : "arrival"),
      ),
      editor: "manual",
    };
  }

  const concerns = findings(trip).filter(
    (finding) => finding.level !== "match",
  );
  const issue =
    concerns.find(
      (finding) => finding.id.startsWith("row-") && blocksReview(finding),
    ) ??
    concerns.find((finding) => finding.id === "row-gaps") ??
    concerns.find(blocksReview);
  if (issue) return stepForFinding(trip, issue);

  if (!readyForReview(trip, concerns))
    return schedule(
      "Review the remaining schedule details. You can download a clearly marked draft meanwhile.",
      "Review export options",
      "schedule-pdf",
    );
  return trip.reviewed
    ? schedule(
        "Your reviewed schedule is ready to download.",
        "Get reviewed copy",
        "schedule-pdf",
      )
    : schedule(
        "Check each day before marking this schedule reviewed.",
        "Review schedule",
        "schedule-review",
      );
}

export function nextStep(trip: Trip, travelerId?: string): Step {
  const { facts, days, filings, people } = trip;
  const pending = pendingReply(trip);
  if (pending !== undefined) {
    const index = filings.findIndex((f) => f.id === pending);
    const copy = filings[index];
    const { request, deadline, cutoff } = requestFor(trip, pending);
    const description =
      request?.trim().replace(/\s+/g, " ") || "Check the original request";
    const summary =
      description.length > 120 ? description.slice(0, 117) + "…" : description;
    return {
      section: "Filing",
      filingId: pending,
      message:
        (copy ? copy.name + " · Copy " + (index + 1) : "Unlinked request") +
        " · " +
        (deadline
          ? "Due " +
            fmt(deadline) +
            (cutoff ? " at " + cutoff : " · Check the time in the original")
          : "Check the deadline in the original") +
        " · " +
        summary,
      action: "View request",
      focus: "follow-up",
    };
  }
  // On the Travelers tab, aim at the person the traveler explicitly chose.
  // Deadlines still take priority and are labeled as trip-wide reminders.
  const selected = people.find((p) => p.id === travelerId);
  if (selected) {
    const personal = checklistStep(trip, selected);
    if (personal) return personal;
    if (!confirmedFor(trip, selected)) {
      const status = scopeStatus(trip, selected);
      return {
        section: "Travelers",
        personId: selected.id,
        message:
          status.kind === "elsewhere"
            ? selected.name +
              " applies through the " +
              status.office.mission +
              ". Use its official list."
            : status.kind === "abroad"
              ? "Apply at the Japanese embassy or consulate where " +
                selected.name +
                " lives."
              : status.kind === "outside"
                ? "Gateleaf’s checklist doesn’t fit " +
                  selected.name +
                  "’s application. Use the official VFS list."
                : "Check which filing guidance applies to " +
                  selected.name +
                  ".",
        action: "Find official guidance",
        focus: routedElsewhere(status) ? "scope-links" : "traveler-scope",
      };
    }
  }
  // A checklist can be started before any flight or stay has been booked.
  if (!days.length && !Object.keys(facts).length && !trip.sources.length) {
    for (const person of people) {
      if (confirmedFor(trip, person)) {
        const step = checklistStep(trip, person);
        if (step) return step;
      }
    }
    return {
      section: "Documents",
      message: "Start with your travel dates or a redacted booking.",
      action: "Add travel details",
      focus: "details-start",
    };
  }
  const concerns = findings(trip).filter((f) => f.level !== "match");
  const dates = concerns.find(
    (f) => f.id === "journey" || f.id === "date-format",
  );
  const issue = dates ?? concerns.find(blocksReview);
  if (issue) return stepForFinding(trip, issue);

  const gaps = concerns.find((f) => f.id === "row-gaps");
  if (gaps) {
    // One missing hotel number can cause many incomplete daily rows.
    const places = staysFor(trip);
    if (
      concerns.some((f) => f.id === "hotel-dates") &&
      days.length > 1 &&
      days.some((_, i) => missingForRow(trip, i).some((k) => k !== "activity"))
    ) {
      return manual(
        validDate(facts.checkIn) ? "checkOut" : "checkIn",
        "Add your stay dates to fill the overnight details in your schedule.",
      );
    }
    for (const [i, day] of days.entries()) {
      const booked = staysAt(places, day.date);
      if (booked.length !== 1) continue;
      const stay = booked[0];
      const incomplete = missingForRow(trip, i);
      const index = places.indexOf(stay);
      if (incomplete.includes("accommodation") && !stay.hotel)
        return manual(
          "hotel",
          "Add the property name for the night of " + fmt(day.date) + ".",
          index,
        );
      if (incomplete.includes("contact") && !stay.contact)
        return manual(
          "contact",
          "Add a phone number or email for " +
            (stay.hotel || "stay " + (index + 1)) +
            ".",
          index,
        );
    }
    return stepForFinding(trip, gaps);
  }
  const empty = concerns.find((f) => f.id === "no-rows");
  if (empty) return stepForFinding(trip, empty);
  if (!trip.reviewed)
    return schedule(
      concerns.length
        ? "Check the remaining questions against your originals before reviewing your schedule."
        : "Check each day against your originals before you export.",
      "Review schedule",
      "schedule-review",
    );
  const unfiled = people.filter(
    (p) => !filings.some((f) => f.personId === p.id),
  );
  if (
    unfiled.length &&
    (!trip.lastPrint.length || pageDiff(trip.lastPrint, days).pages.length)
  )
    return schedule(
      "Your reviewed schedule is ready to download.",
      "Get reviewed copy",
      "schedule-pdf",
    );
  for (const person of unfiled) {
    const step = checklistStep(trip, person);
    if (step) return step;
  }
  if (filings.length) {
    const changed = people.some((p) => {
      const copy = filings.findLast((f) => f.personId === p.id);
      return (
        copy &&
        (changedFields(copy.days, days).length ||
          dateDifferences(trip, copy).length)
      );
    });
    return {
      section: "Filing",
      focus: "filing-record",
      message: changed
        ? "Your draft differs from a submitted copy. Check with the filing office before sending changes."
        : "Your submitted copies are preserved. Check here for any follow-up.",
      action: changed ? "Compare copies" : "View record",
    };
  }
  const person = selected ?? people.find((p) => confirmedFor(trip, p));
  if (person)
    return {
      section: "Travelers",
      focus: "print-list",
      personId: person.id,
      message:
        "Review the print list and check current instructions with your filing office.",
      action: "View print list",
    };
  return {
    section: "Travelers",
    focus: "traveler-scope",
    message: "Use your filing office’s instructions to check what to bring.",
    action: "Find official guidance",
  };
}

// applyEvidence already refreshes cells that still match the old booking.
// Offer one explicit override for hand-edited cells on changed nights. Never
// guess between overlapping vouchers or overwrite unrelated fields.
export function alignChangedStays(
  before: Trip,
  proposed: Trip,
): Trip | undefined {
  const old = staysFor(before);
  const current = staysFor(proposed);
  const nights = new Set(
    datesBetween(proposed.facts.arrival, proposed.facts.returnDate).slice(
      0,
      -1,
    ),
  );
  let changed = false;
  const days = proposed.days.map((day) => {
    if (!nights.has(day.date)) return day;
    const was = staysAt(old, day.date);
    const now = staysAt(current, day.date);
    if (was.length !== 1 || now.length !== 1) return day;
    const next = { ...day };
    for (const field of ["hotel", "contact"] as const) {
      const key = field === "hotel" ? "accommodation" : field;
      const value = now[0][field];
      if (value && value !== was[0][field] && day[key] !== value) {
        next[key] = value;
        changed = true;
      }
    }
    return next;
  });
  const draft = proposed.facts.draftHotel;
  if (
    draft &&
    draft === before.facts.draftHotel &&
    !current.some((s) => s.hotel === draft)
  ) {
    const match = old.filter((s) => s.hotel === draft);
    const replacements =
      match.length === 1
        ? current.filter(
            (s) =>
              s.checkIn === match[0].checkIn &&
              s.checkOut === match[0].checkOut &&
              !!s.hotel,
          )
        : [];
    if (
      replacements.length === 1 &&
      validDate(match[0].checkIn) &&
      validDate(match[0].checkOut) &&
      match[0].checkOut > match[0].checkIn &&
      !current.some(
        (s) =>
          s !== replacements[0] &&
          s.checkIn < match[0].checkOut &&
          s.checkOut > match[0].checkIn,
      )
    ) {
      return {
        ...proposed,
        days,
        facts: { ...proposed.facts, draftHotel: replacements[0].hotel },
        origins: { ...proposed.origins, draftHotel: "manual" },
      };
    }
  }
  return changed ? { ...proposed, days } : undefined;
}

// The Checks tab badge. Only real facts can be checked: a new or freshly
// joined trip has nothing to compare yet, so it shows no badge. The badge is
// neutral for things to confirm and orange only when a check is a conflict.
export function checksBadge(t: Trip) {
  if (
    !t.sources.length &&
    !t.days.length &&
    !t.additionalStays?.length &&
    !Object.values(t.facts).some((value) => value?.trim())
  )
    return;
  const open = findings(t).filter((f) => f.level !== "match");
  if (!open.length) return;
  const conflicts = open.filter((f) => f.level === "issue").length;
  return {
    count: open.length,
    alert: conflicts > 0,
    label:
      ", " +
      open.length +
      " to review" +
      (conflicts
        ? ", " + conflicts + (conflicts === 1 ? " conflict" : " conflicts")
        : ""),
  };
}
