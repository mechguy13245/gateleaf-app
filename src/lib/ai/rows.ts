import { validDate } from "../stays";
import type { Extraction, Day } from "../types";
import { normalize, numericOrder } from "./grounding";

// Parse only entire calendar cells with an explicit year. No Date.parse of
// local strings, inferred year, or guessed numeric order.
const months =
  "january february march april may june july august september october november december".split(
    " ",
  );
export function cellDate(cell: string, context: string) {
  const s = normalize(cell);
  if (validDate(s)) return s;
  const numeric = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(s);
  const named =
    /^(?:(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)|([a-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?),?\s+(\d{4})$/.exec(
      s,
    );
  let y: string, m: number, d: number;
  if (numeric) {
    const a = +numeric[1],
      b = +numeric[2];
    const order =
      numericOrder(context) ??
      (a > 12 || a === b ? "dmy" : b > 12 ? "mdy" : null);
    if (!order) return;
    y = numeric[3];
    [d, m] = order === "dmy" ? [a, b] : [b, a];
  } else if (named) {
    const name = named[2] || named[3];
    y = named[5];
    d = Number(named[1] || named[4]);
    m =
      months.findIndex(
        (v) =>
          v === name ||
          v.slice(0, 3) === name ||
          (v === "september" && name === "sept"),
      ) + 1;
  } else return;
  const iso = [y, String(m).padStart(2, "0"), String(d).padStart(2, "0")].join(
    "-",
  );
  return validDate(iso) ? iso : undefined;
}

// Recover fields the model skipped even though a printed key, value and
// numeric date mask remove any ambiguity. Leave competing dates for review.
export function labeledHotelDates(text: string) {
  const order = numericOrder(text);
  const fields: Extraction["fields"] = [];
  if (!order) return fields;
  for (const [key, label] of [
    ["checkIn", "in"],
    ["checkOut", "out"],
  ] as const) {
    const re = new RegExp(
      "\\bcheck[ -]?" +
        label +
        "(?: date)?\\s*[:=-]?\\s*(\\d{1,2}[./-]\\d{1,2}[./-]\\d{4})\\b",
      "gi",
    );
    const matches = [...text.matchAll(re)];
    if (matches.length !== 1) continue;
    const value = cellDate(matches[0][1], text);
    if (value) fields.push({ key, value, evidence: matches[0][0], page: 1 });
  }
  return fields;
}

// A model may skip rows when a ticket precedes the draft, or move a real
// activity to a different day. Trust a verbatim date | activity pair only
// inside the itinerary. Never infer which trailing column is a phone number.
export function alignRows(
  text: string,
  kind: Extraction["kind"],
  proposed: Day[],
  warnings: Set<string>,
  fields?: Extraction["fields"],
) {
  if (!text || !["mixed", "schedule", "notes"].includes(kind)) return proposed;
  const rows = new Map<string, string[]>();
  const boundaries: Extraction["fields"] = [];
  let inSchedule = kind === "schedule";
  for (const line of text.split(/\r?\n/)) {
    if (
      /\b(?:schedule of stay|(?:draft|daily|day[- ]by[- ]day) (?:visa )?itinerary|date\s*[|\t]\s*activity)\b/i.test(
        line,
      )
    )
      inSchedule = true;
    else if (
      /^\s*(?:confirmed\s+)?(?:airline|flight|ticket|hotel booking|insurance|policy|document request)\b/i.test(
        line,
      )
    )
      inSchedule = false;
    if (!inSchedule) continue;
    const cells = line.split(/[|\t]/).map((s) => s.trim());
    if (
      cells.length < 2 ||
      cells.length > 4 ||
      !cells[1] ||
      cells[1].length > 500
    )
      continue;
    const date = cellDate(cells[0], text);
    if (!date) continue;
    if (rows.has(date)) {
      warnings.add(
        "The same date appears more than once. Check the original schedule before using these rows.",
      );
      return proposed;
    }
    rows.set(date, cells);
    // A ticket may have a different date from an explicit crossing in a
    // draft. Keep the dated source wording and never turn an activity or
    // an intercity transfer into an arrival or departure by its position.
    const activity = normalize(cells[1]);
    const key = /^(?:depart(?: from)?|leave|exit) japan\b(?! rail)/.test(
      activity,
    )
      ? "draftReturn"
      : /^(?:arrive in|land in|enter) japan\b(?! rail)/.test(activity)
        ? "draftArrival"
        : null;
    const evidence = line.match(/^[^|\t]+[|\t][^|\t]+/)?.[0].trim();
    if (
      key &&
      evidence &&
      evidence.length <= 180 &&
      !/\b(?:cancel(?:l)?ed|instead|rescheduled|postponed|if|or|maybe|tentative|tbd)\b|\?/.test(
        activity,
      )
    )
      boundaries.push({ key, value: date, evidence, page: 1 });
  }
  if (!rows.size) return proposed;
  if (fields) {
    for (const key of ["draftArrival", "draftReturn"] as const) {
      const matches = boundaries.filter((f) => f.key === key);
      if (
        matches.length === 1 &&
        fields.length < 80 &&
        !fields.some((f) => f.key === key)
      )
        fields.push(matches[0]);
    }
  }
  const days = proposed.map((d) => ({ ...d }));
  for (const [date, cells] of rows) {
    let day = days.find((d) => d.date === date);
    if (!day) {
      if (days.length >= 100) break;
      day = { date, activity: "", contact: "", accommodation: "" };
      days.push(day);
    }
    if (day.activity && normalize(day.activity) !== normalize(cells[1]))
      warnings.add(
        "An activity was aligned with the date printed on its row. Check the dated entries.",
      );
    day.activity = cells[1];
    for (const key of ["contact", "accommodation"] as const) {
      if (
        day[key] &&
        !cells
          .slice(2)
          .some((cell) => normalize(cell).includes(normalize(day![key])))
      ) {
        day[key] = "";
        warnings.add(
          "A lodging detail could not be verified on its date. Check the original row.",
        );
      }
    }
  }
  return days.sort((a, b) => a.date.localeCompare(b.date));
}
