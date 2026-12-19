import { validDate } from "./stays";
import type { RetentionBasis, Trip } from "./types";

// GL-042: how long a saved trip is kept. Shared by the server, which enforces
// the date, and the browser, which explains it. Pure; callers supply the time.
export const day = 86_400_000;
const afterTripDays = 30;
const afterSaveDays = 30;
const undatedDays = 90;
// A mistyped year (2207 instead of 2027) must not keep private paperwork for
// centuries. Each save recomputes, so a real trip further out still gets kept.
const longestDays = 730;
// The dates that place a trip in time. Insurance policy dates, deadlines and
// filing records are deliberately excluded.
const travelFacts = [
  "departure",
  "arrival",
  "returnDate",
  "checkIn",
  "checkOut",
  "draftArrival",
  "draftReturn",
] as const;

export function tripEnd(
  trip: Pick<Trip, "facts" | "additionalStays" | "days">,
): string | undefined {
  return [
    ...travelFacts.map((key) => trip.facts[key]),
    ...(trip.additionalStays ?? []).flatMap((s) => [s.checkIn, s.checkOut]),
    ...trip.days.map((row) => row.date),
  ]
    .filter(validDate)
    .sort()
    .at(-1);
}

// Travelers file from India, so a kept date lasts to the end of that calendar
// day in India Standard Time (UTC+05:30, no daylight saving).
function endOfDayInIndia(iso: string, plusDays: number) {
  return Date.parse(iso + "T23:59:59.999+05:30") + plusDays * day;
}

export function retention(
  trip: Pick<Trip, "facts" | "additionalStays" | "days">,
  savedAt: number,
  kept = 0,
): { expires: number; basis: RetentionBasis } {
  const end = tripEnd(trip);
  let expires: number;
  let basis: RetentionBasis;
  if (end) {
    const afterTrip = endOfDayInIndia(end, afterTripDays);
    const afterSave = savedAt + afterSaveDays * day;
    const longest = savedAt + longestDays * day;
    if (afterTrip > longest) [expires, basis] = [longest, "longest"];
    else if (afterTrip >= afterSave) [expires, basis] = [afterTrip, "trip"];
    else [expires, basis] = [afterSave, "save"];
  } else [expires, basis] = [savedAt + undatedDays * day, "undated"];
  // Never shorten a date the owner chose with Keep longer.
  return kept > expires
    ? { expires: kept, basis: "chosen" }
    : { expires, basis };
}

export const warningWindow = 7 * day;

export function keptUntil(expires: number) {
  return new Date(expires).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function retentionReason(basis?: RetentionBasis) {
  switch (basis) {
    case "trip":
      return "30 days after your trip";
    case "save":
      return "30 days after your last change";
    case "undated":
      return "90 days after your last change";
    case "longest":
      return "2 years after your last change";
    case "chosen":
      return "the date you chose";
    default:
      return undefined;
  }
}
