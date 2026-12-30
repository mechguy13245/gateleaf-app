import { safeTripTitle } from "./draft-privacy";
import { checkPrivacy } from "./ai/redaction";
import { makeDays, reopenTasks } from "./trip";
import { staysFor, validDate, withStays } from "./stays";
import { withScheduleReviews } from "./schedule-review";
import {
  sharedSections,
  type Day,
  type SharedSection,
  type SharedTrip,
  type Trip,
} from "./types";

// GL-041 whitelist. Everything an invited traveler can see of the organizer's
// trip is assembled here, field by field. Nothing else crosses accounts:
// sources and their excerpts, people and checklist answers, filings, replies,
// requests, notes, planning prompts and answers, source references, insurance
// dates and draft dates all stay with the organizer.
function clean(value: string | undefined, max = 500) {
  const text = (value ?? "").normalize("NFKC").trim();
  if (!text) return "";
  // Booking references, identity numbers and financial records never leave
  // the organizer's account, even when typed into a shared field. Mask the
  // whole value before shortening it, so no identifier is cut in half.
  const checked = checkPrivacy(text);
  return checked.removeRecord ? "" : checked.masked.slice(0, max);
}

export function shareTrip(trip: Trip, from: string): SharedTrip {
  const plan = trip.planning?.plan;
  const flights: SharedTrip["flights"] = {};
  for (const key of ["departure", "arrival", "returnDate"] as const) {
    const value = trip.facts[key];
    if (validDate(value)) flights[key] = value;
  }
  return {
    from,
    title: safeTripTitle(trip.title).slice(0, 120),
    ...(plan
      ? {
          // The outline only. The summary and assumptions restate the
          // organizer's planning answers (party, budget, departure), which
          // stay private.
          plan: {
            title: clean(plan.title, 120),
            days: plan.days.map((d) => ({
              day: d.day,
              place: clean(d.place, 120),
              activity: clean(d.activity),
              ...(d.base ? { base: clean(d.base, 80) } : {}),
            })),
            ...(plan.transport
              ? { transport: clean(plan.transport, 400) }
              : {}),
            ...(plan.tips?.length
              ? { tips: plan.tips.map((t) => clean(t, 240)).filter(Boolean) }
              : {}),
          },
        }
      : {}),
    flights,
    stays: staysFor(trip)
      .map((s) => ({
        checkIn: validDate(s.checkIn) ? s.checkIn : "",
        checkOut: validDate(s.checkOut) ? s.checkOut : "",
        hotel: clean(s.hotel),
        contact: clean(s.contact),
      }))
      .filter((s) => s.hotel || s.contact || s.checkIn || s.checkOut),
    days: trip.days
      .filter((d) => validDate(d.date))
      .map((d) => ({
        date: d.date,
        activity: clean(d.activity),
        contact: clean(d.contact),
        accommodation: clean(d.accommodation),
      })),
  };
}

export function hasSharedDetails(shared: SharedTrip) {
  return (
    !!shared.plan ||
    Object.keys(shared.flights).length > 0 ||
    shared.stays.length > 0 ||
    shared.days.length > 0
  );
}

// A short, stable fingerprint of each shared section, recorded when a
// companion copies them. It is a change marker, not a security measure.
function fingerprint(value: unknown) {
  const text = JSON.stringify(value);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0") + text.length.toString(36);
}

export function sharedFingerprints(shared: SharedTrip) {
  const sections: Record<SharedSection, unknown> = {
    plan: shared.plan ?? null,
    flights: shared.flights,
    stays: shared.stays,
    days: shared.days,
  };
  return Object.fromEntries(
    sharedSections.map((key) => [key, fingerprint(sections[key])]),
  ) as Record<SharedSection, string>;
}

// Sections the organizer changed after the companion's last copy.
export function changedSinceCopy(trip: Trip, shared: SharedTrip) {
  const copied = trip.sharedCopy?.sections;
  if (!copied) return [];
  const now = sharedFingerprints(shared);
  return sharedSections.filter(
    (key) =>
      key !== "plan" && copied[key] !== undefined && copied[key] !== now[key],
  );
}

const flightKeys = ["departure", "arrival", "returnDate"] as const;
const stayKeys = ["checkIn", "checkOut", "hotel", "contact"] as const;

// The companion's own sections that copying would overwrite with different
// values. Sections the organizer has not filled in are never touched.
export function copyWouldReplace(trip: Trip, shared: SharedTrip) {
  const replaced: ("flights" | "stays" | "days")[] = [];
  const own = staysFor(trip).map((s) => stayKeys.map((k) => s[k]));
  if (
    Object.keys(shared.flights).length &&
    flightKeys.some((k) => trip.facts[k]) &&
    flightKeys.some((k) => (trip.facts[k] ?? "") !== (shared.flights[k] ?? ""))
  )
    replaced.push("flights");
  if (
    shared.stays.length &&
    own.length &&
    JSON.stringify(own) !==
      JSON.stringify(shared.stays.map((s) => stayKeys.map((k) => s[k])))
  )
    replaced.push("stays");
  if (
    shared.days.length &&
    trip.days.length &&
    JSON.stringify(trip.days) !== JSON.stringify(shared.days)
  )
    replaced.push("days");
  return replaced;
}

// Copy the organizer's flights, stays and itinerary into the companion's own
// trip so their checks and visa itinerary use them. The companion's
// documents, checklist answers, filings, notes and plan stay untouched, and
// the copy is theirs to edit. Copied values count as entered by the traveler.
export function copySharedTrip(
  trip: Trip,
  shared: SharedTrip,
  copiedAt: string,
): Trip {
  let facts = { ...trip.facts };
  let origins = { ...trip.origins };
  let additionalStays = trip.additionalStays;
  const copyFlights = Object.keys(shared.flights).length > 0;
  if (copyFlights)
    for (const key of flightKeys) {
      const value = shared.flights[key];
      if (value) {
        facts[key] = value;
        origins[key] = "manual";
      } else {
        delete facts[key];
        delete origins[key];
      }
    }
  if (shared.stays.length) {
    const booked = withStays(
      facts,
      origins,
      shared.stays.map((s) => ({
        ...s,
        origins: Object.fromEntries(
          stayKeys.filter((key) => s[key]).map((key) => [key, "manual"]),
        ),
      })),
    );
    ({ facts, origins, additionalStays } = booked);
  }
  const days: Day[] = shared.days.length
    ? shared.days.map((d) => ({ ...d }))
    : copyFlights || shared.stays.length
      ? makeDays(facts, trip.days, !!shared.stays.length, additionalStays ?? [])
      : trip.days;
  const next: Trip = {
    ...trip,
    facts,
    origins,
    additionalStays,
    days,
    reviewed: false,
    sharedCopy: { copiedAt, sections: sharedFingerprints(shared) },
  };
  return reopenTasks(trip, withScheduleReviews(trip, next));
}
