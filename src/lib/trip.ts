import {
  validDate,
  datesBetween,
  staysFor,
  staysAt,
  withStays,
  primaryStay,
} from "./stays";
import type { Stay } from "./types";
import { withScheduleReviews } from "./schedule-review";
import {
  defaultFiling,
  requestCutoff,
  setRequest,
  type RequestUpdate,
} from "./requests";
import type { Day, Facts, FieldKey, Person, Source, Trip } from "./types";

export const uid = () => crypto.randomUUID();
export function isoToday() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}
export const labels: Record<FieldKey, string> = {
  departure: "Depart India",
  arrival: "Arrive in Japan",
  returnDate: "Depart Japan",
  checkIn: "Check-in",
  checkOut: "Checkout",
  hotel: "Accommodation",
  contact: "Contact in Japan",
  policyStart: "Policy start",
  policyEnd: "Policy end",
  draftArrival: "Draft arrival",
  draftReturn: "Draft departure",
  draftHotel: "Draft accommodation",
  deadline: "Requested by",
  request: "Document request",
};
export const kinds = {
  flight: "Flight schedule",
  hotel: "Accommodation",
  schedule: "Schedule of Stay",
  policy: "Policy dates",
  notes: "Travel notes",
  mixed: "Multiple documents",
  request: "Document request",
};
export const isDate = (key: FieldKey) =>
  !["hotel", "draftHotel", "contact", "request"].includes(key);
export function fmt(value?: string) {
  if (!value) return "—";
  if (!validDate(value)) return value;
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(value));
}
export function person(name = "Traveler 1"): Person {
  return { id: uid(), name, previousPassport: "unknown", checked: [] };
}
export function newTrip(title = "Japan", name?: string): Trip {
  return {
    id: uid(),
    version: 0,
    title,
    sources: [],
    facts: {},
    origins: {},
    days: [],
    filings: [],
    people: [person(name)],
    lastPrint: [],
    reviewed: false,
    response: "",
    requestDone: false,
    scopeConfirmed: false,
  };
}
export { datesBetween };
export function makeDays(
  facts: Facts,
  existing: Day[] = [],
  resetHotel = false,
  additionalStays: Stay[] = [],
): Day[] {
  const stays = [primaryStay(facts), ...additionalStays];
  const dates = datesBetween(facts.arrival, facts.returnDate);
  return dates.map((date, index) => {
    const night = index < dates.length - 1;
    const booked = night ? staysAt(stays, date) : [];
    const stay = booked.length === 1 ? booked[0] : undefined;
    const old = existing.find((row) => row.date === date);
    const hotel = stay?.hotel || "",
      phone = stay?.contact || "";
    return {
      date,
      activity: old?.activity || "",
      contact: resetHotel ? phone : old?.contact || phone,
      accommodation: resetHotel ? hotel : old?.accommodation || hotel,
    };
  });
}
export function mergeDays(current: Day[], extra: Day[], replace: boolean) {
  // Keep even invalid or repeated manual rows visible. Only an explicit
  // date rebuild can discard them, and the rules prompt the user to review.
  const map = new Map<string, Day>();
  const repeated: Day[] = [];
  for (const row of current) {
    if (map.has(row.date)) repeated.push({ ...row });
    else map.set(row.date, { ...row });
  }
  for (const day of extra) {
    if (!datesBetween(day.date, day.date).length) continue;
    const at = map.get(day.date);
    if (!at) {
      map.set(day.date, { ...day });
      continue;
    }
    for (const key of ["accommodation", "contact", "activity"] as const)
      if (day[key] && (replace || !at[key])) at[key] = day[key];
  }
  return [...map.values(), ...repeated].sort((a, b) =>
    a.date.localeCompare(b.date),
  );
}
// Legacy callers that explicitly replace a shared trip-wide request still
// invalidate replies. All request editors record a copy-specific change.
export function reopenRequest(t: Trip) {
  return {
    requestDone: false,
    response: t.responseContext ? t.response : "",
    otherReplies: t.otherReplies?.map((r) => ({ ...r, done: false })),
  };
}
export function applyEvidence(
  trip: Trip,
  facts: Facts,
  origins: Trip["origins"],
  sources: Source[],
  overwrite = false,
  additionalStays: Stay[] = trip.additionalStays ?? [],
  update?: RequestUpdate,
): Trip {
  // Refill just the cells that still match the old stay. Traveler edits stay visible.
  const oldStays = staysFor(trip),
    newStays = [primaryStay(facts), ...additionalStays];
  const dates = new Set(datesBetween(facts.arrival, facts.returnDate));
  const prior = trip.days.map((row) => {
    const prev = staysAt(oldStays, row.date),
      next = staysAt(newStays, row.date);
    if (prev.length !== 1 || !dates.has(row.date)) return row;
    const was = prev[0],
      now = next.length === 1 ? next[0] : undefined;
    if (was.hotel === now?.hotel && was.contact === now?.contact) return row;
    return {
      ...row,
      accommodation: row.accommodation === was.hotel ? "" : row.accommodation,
      contact: row.contact === was.contact ? "" : row.contact,
    };
  });
  const combined = mergeDays(
    prior,
    sources.flatMap((s) => s.days),
    overwrite,
  );
  const days = mergeDays(
    combined,
    makeDays(facts, combined, false, additionalStays),
    false,
  );
  let scoped = trip;
  const changed =
    trip.facts.request !== facts.request ||
    trip.facts.deadline !== facts.deadline;
  if (update || (changed && (sources.length || trip.requests))) {
    const filingId =
      update?.filingId ?? trip.requests?.[0]?.filingId ?? defaultFiling(trip);
    const record = {
      filingId,
      request: facts.request,
      deadline: facts.deadline,
      cutoff: update?.cutoff ?? requestCutoff(facts.request ?? ""),
    };
    scoped = setRequest(trip, record, update?.mode ?? "new", isoToday());
    // The viewer mirrors only the latest active pair. Deleting it can reveal
    // an older request, which must not adopt the deleted source's citation.
    if (!record.request && !record.deadline) {
      facts = { ...facts };
      origins = { ...origins };
      for (const field of ["request", "deadline"] as const) {
        const value = scoped.facts[field];
        if (value) {
          facts[field] = value;
          origins[field] = "manual";
        } else {
          delete facts[field];
          delete origins[field];
        }
      }
    }
  } else if (changed) {
    scoped = { ...trip, ...reopenRequest(trip) };
  }
  return withScheduleReviews(trip, {
    ...scoped,
    facts,
    origins,
    additionalStays,
    days,
    sources: [...trip.sources, ...sources],
    reviewed: false,
  });
}
export function removeSource(trip: Trip, id: string): Trip {
  const facts = { ...trip.facts },
    origins = { ...trip.origins };
  for (const key of Object.keys(origins) as FieldKey[])
    if (origins[key] === id) {
      delete facts[key];
      delete origins[key];
    }
  return {
    ...trip,
    sources: trip.sources.filter((s) => s.id !== id),
    ...withStays(
      facts,
      origins,
      staysFor(trip).map((s) => {
        const stay = { ...s, origins: { ...s.origins } };
        for (const key of Object.keys(s.origins) as (keyof Stay["origins"])[])
          if (s.origins[key] === id) {
            delete stay.origins[key];
            stay[key] = "";
          }
        return stay;
      }),
    ),
    reviewed: false,
    // Removing evidence cannot undo an action recorded outside Gateleaf.
    // Keep the request in Filing while clearing its document citation.
    ...(!trip.requests &&
    (trip.facts.request !== facts.request ||
      trip.facts.deadline !== facts.deadline)
      ? {
          requests: [
            {
              filingId: defaultFiling(trip),
              request: trip.facts.request,
              deadline: trip.facts.deadline,
            },
          ],
        }
      : {}),
  };
}
export function sample() {
  const t = newTrip("Tokyo in January", "Meera");
  const facts: Facts = {
    departure: "2027-01-11",
    arrival: "2027-01-12",
    returnDate: "2027-01-15",
    checkIn: "2027-01-12",
    checkOut: "2027-01-15",
    hotel: "Mori House, Tokyo",
    contact: "+81 3 0000 0000",
    draftArrival: "2027-01-12",
    draftReturn: "2027-01-14",
    draftHotel: "Mori House, Tokyo",
  };
  const days = makeDays(facts).map((day, i) => ({
    ...day,
    activity: [
      "Arrive in Tokyo and check in",
      "Visit Ueno Park",
      "Visit Asakusa",
      "Depart Tokyo for Delhi",
    ][i],
  }));
  const initial = days.slice(0, -1).map((day, i) =>
    i === 2
      ? {
          ...day,
          activity: "Depart Tokyo for Delhi",
          contact: "",
          accommodation: "",
        }
      : day,
  );
  const origins: Trip["origins"] = {};
  function file(kind: Source["kind"], name: string, keys: FieldKey[]): Source {
    const id = uid();
    return {
      id,
      name,
      kind,
      addedAt: isoToday(),
      warnings: [],
      days: kind === "schedule" ? initial : [],
      fields: keys.map((key) => {
        origins[key] = id;
        return {
          key,
          value: facts[key]!,
          evidence: labels[key] + " — " + fmt(facts[key]),
          page: 1,
        };
      }),
    };
  }
  const sources = [
    file("flight", "Return ticket.pdf", ["departure", "arrival", "returnDate"]),
    file("hotel", "Mori House.pdf", [
      "checkIn",
      "checkOut",
      "hotel",
      "contact",
    ]),
    file("schedule", "Schedule of Stay.pdf", [
      "draftArrival",
      "draftReturn",
      "draftHotel",
    ]),
  ];
  const dev = person("Dev");
  return {
    ...t,
    facts,
    days,
    sources,
    origins,
    scopeConfirmed: true,
    people: [t.people[0], dev],
    lastPrint: initial,
    filings: [
      {
        id: uid(),
        name: "Dev",
        personId: dev.id,
        submittedAt: "2026-12-15",
        days: initial,
        note: "Example of an earlier submission.",
      },
    ],
  };
}
export function responseText(t: Trip) {
  const request = t.facts.request?.trim();
  return [
    "Dear Sir or Madam,",
    "",
    request
      ? "I am writing in response to your request for additional documentation."
      : "I would like to check whether an update to my submitted Schedule of Stay is required.",
    request ? "Your request included “" + request + "”" : "",
    t.facts.arrival && t.facts.returnDate
      ? "My travel dates in Japan are " +
        fmt(t.facts.arrival) +
        " to " +
        fmt(t.facts.returnDate) +
        "."
      : "",
    request
      ? "Please let me know if you require any further information."
      : "Could you please advise whether you need a revised schedule and how I should provide it?",
    "",
    "Thank you.",
  ]
    .filter((s, i) => s || i === 1 || i === 6)
    .join("\n");
}

// A checked print task belongs to the version the traveler reviewed.
// Preserve unrelated manual confirmations and historical filing records.
export function reopenTasks(before: Trip, next: Trip): Trip {
  const travelChanged =
    before.facts.departure !== next.facts.departure ||
    before.facts.arrival !== next.facts.arrival ||
    before.facts.returnDate !== next.facts.returnDate;
  const scheduleChanged =
    JSON.stringify(before.days) !== JSON.stringify(next.days);
  // Reply signatures independently prevent stale downloads. An edit to a
  // booking, hotel, or schedule cannot reverse an external completion.
  if (!travelChanged && !scheduleChanged) return next;
  return {
    ...next,
    people: next.people.map((p) => ({
      ...p,
      checked: p.checked.filter(
        (item) => item !== "schedule" && !(travelChanged && item === "travel"),
      ),
    })),
  };
}
