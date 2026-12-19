import type { Day, Filing, Trip } from "./types";
import { fmt } from "./trip";
import { validDate } from "./rules";

const columns = {
  activity: "Activity",
  contact: "Contact",
  accommodation: "Accommodation",
} as const;
const details = (day: Day) =>
  [day.activity, day.contact, day.accommodation].filter(Boolean).join(" · ");

// Align by local date and occurrence, not array position. An inserted day must
// not make every later entry look like a correction.
function byDay(days: Day[]) {
  const seen = new Map<string, number>();
  const result = new Map<string, Day>();
  for (const day of days) {
    const which = (seen.get(day.date) ?? 0) + 1;
    seen.set(day.date, which);
    result.set(day.date + "#" + which, day);
  }
  return result;
}
export function changedFields(submitted: Day[], working: Day[]) {
  const before = byDay(submitted),
    after = byDay(working);
  const changes: {
    date: string;
    field: string;
    before: string;
    after: string;
  }[] = [];
  for (const key of Array.from(
    new Set([...before.keys(), ...after.keys()]),
  ).sort()) {
    const a = before.get(key),
      b = after.get(key);
    if (!a || !b) {
      changes.push({
        date: (a ?? b)!.date,
        field: "Day",
        before: a ? details(a) || "Empty row" : "No row",
        after: b ? details(b) || "Empty row" : "No row",
      });
      continue;
    }
    for (const name of Object.keys(columns) as (keyof typeof columns)[]) {
      if (a[name].trim() !== b[name].trim())
        changes.push({
          date: a.date,
          field: columns[name],
          before: a[name] || "Blank",
          after: b[name] || "Blank",
        });
    }
  }
  return changes;
}

export function dateDifferences(t: Trip, f: Filing) {
  // A printed form may show a date on a row the traveler never filled in.
  const filled = f.days.filter((day) => details(day).trim());
  const first = filled[0]?.date,
    last = filled.at(-1)?.date;
  const pairs = [
    {
      filed: first,
      now: t.facts.arrival,
      field: "Arrival",
      edge: first === f.days[0]?.date ? "starts" : "has its first filled entry",
    },
    {
      filed: last,
      now: t.facts.returnDate,
      field: "Departure",
      edge: last === f.days.at(-1)?.date ? "ends" : "has its last filled entry",
    },
  ] as const;
  return pairs.filter(
    (p) => validDate(p.filed) && validDate(p.now) && p.filed !== p.now,
  );
}

export function deadlineLabel(deadline: string, today: string) {
  if (!validDate(deadline) || !validDate(today))
    return "Check the date in the original message";
  const days = (Date.parse(deadline) - Date.parse(today)) / 86400000;
  if (days < 0) return "Date passed · Check with the filing office";
  if (days === 0) return "Due today";
  if (days === 1) return "Due tomorrow";
  return days + " days left";
}

// No automatic applicant names, contact values, handwritten notes, or
// unrelated attachments in correspondence. Let the traveler sign it.
export function prepareReply(t: Trip, filing?: Filing) {
  const request = t.facts.request?.trim();
  const lines = ["Dear Sir or Madam,", ""];
  if (request)
    lines.push(
      "I am following up on your request for additional documents.",
      "You requested “" + request + "”",
    );
  if (filing) {
    lines.push(
      "I submitted a Schedule of Stay on " + fmt(filing.submittedAt) + ".",
    );
    const dates = dateDifferences(t, filing);
    for (const d of dates) {
      lines.push(
        "My submitted schedule " +
          d.edge +
          " on " +
          fmt(d.filed) +
          ". My current " +
          d.field.toLowerCase() +
          " date in Japan is " +
          fmt(d.now) +
          ".",
      );
    }
    if (!dates.length) {
      const changed = changedFields(filing.days, t.days);
      const dates = [...new Set(changed.map((change) => change.date))].filter(
        validDate,
      );
      if (dates.length)
        lines.push(
          "My current schedule differs from the submitted copy for " +
            dates.slice(0, 3).map(fmt).join(", ") +
            (dates.length > 3 ? " and other dates" : "") +
            ".",
        );
    }
  }
  if (request)
    lines.push("Please let me know if you need any further information.");
  else if (filing)
    lines.push(
      "Could you confirm whether you need an updated schedule and how I should provide it?",
    );
  else
    lines.push(
      "Could you confirm which documents you need and how I should provide them?",
    );
  return [...lines, "", "Thank you."].join("\n");
}

export function responseBasis(t: Trip, filingId: string) {
  const f = t.filings.find((copy) => copy.id === filingId);
  const facts = t.facts;
  return JSON.stringify([
    filingId,
    f?.submittedAt,
    f?.personId,
    f?.days.map((d) => [d.date, d.activity, d.contact, d.accommodation]),
    facts.request,
    facts.deadline,
    facts.arrival,
    facts.returnDate,
    facts.hotel,
    facts.checkIn,
    facts.checkOut,
    facts.contact,
    t.additionalStays?.map((s) => [
      s.checkIn,
      s.checkOut,
      s.hotel,
      s.contact,
    ]) ?? [],
    t.days.map((d) => [d.date, d.activity, d.contact, d.accommodation]),
  ]);
}

export async function basisSignature(basis: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(basis),
  );
  return Array.from(new Uint8Array(bytes), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

// The latest response uses the original trip fields so older saved trips
// continue to load. Other copies have an independent response and status.
export function defaultFiling(t: Trip) {
  if (t.responseContext) return t.responseContext.filingId;
  return t.filings.length === 1 ? t.filings[0].id : "";
}
export function replyFor(t: Trip, filingId: string) {
  if (defaultFiling(t) === filingId)
    return {
      filingId,
      signature: t.responseContext?.signature ?? "",
      text: t.response,
      done: t.requestDone,
    };
  return t.otherReplies?.find((r) => r.filingId === filingId);
}
export function saveReply(
  t: Trip,
  filingId: string,
  signature: string,
  text: string,
  done: boolean,
): Trip {
  const prior = replyFor(t, defaultFiling(t));
  const otherReplies = (t.otherReplies ?? []).filter(
    (r) => r.filingId !== filingId,
  );
  if (prior && prior.filingId !== filingId && (prior.text || prior.done))
    otherReplies.push(prior);
  return {
    ...t,
    responseContext: { filingId, signature },
    response: text,
    requestDone: done,
    otherReplies,
  };
}
