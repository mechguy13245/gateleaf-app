import { z } from "zod";
import { missing } from "./rules";
import { staysAt, staysFor, validDate } from "./stays";
import { cleanupActivity, tidy } from "./itinerary-text";
import type { Day, Trip } from "./types";

// Making a schedule "embassy-ready" (GL-048). Only activity text is sent to
// the configured AI provider. Accommodation and contact come only from the
// traveler's confirmed stays, filled here without AI.

const dayNumber = z.number().int().min(1).max(100);

export const itineraryRequestSchema = z
  .strictObject({
    days: z
      .array(
        z.strictObject({
          day: dayNumber,
          activity: z.string().trim().min(1).max(500),
        }),
      )
      .min(1)
      .max(100),
  })
  .refine(
    ({ days }) => days.every((d, i) => !i || d.day > days[i - 1].day),
    "List each day once, in order.",
  );
export type ItineraryRequest = z.infer<typeof itineraryRequestSchema>;

// What the provider must return through its response tool.
export const itineraryReplySchema = z.strictObject({
  days: z
    .array(
      z.strictObject({
        day: dayNumber,
        activity: z.string().max(400),
      }),
    )
    .max(100),
});

// What the API returns after checking every line against the original text.
export const itineraryResultSchema = z.strictObject({
  days: z
    .array(
      z.strictObject({
        day: dayNumber,
        activity: z.string().trim().min(1).max(160),
      }),
    )
    .max(100),
  rejected: z.array(dayNumber).max(100),
});
export type ItineraryResult = z.infer<typeof itineraryResultSchema>;

export type ItineraryField = "activity" | "contact" | "accommodation";
export type ItineraryChange = {
  id: string;
  index: number;
  date: string;
  field: ItineraryField;
  before: string;
  after: string;
  // stay: copied from a confirmed stay. rewrite: AI, checked against the
  // day's own text. cleanup: the deterministic fallback.
  origin: "stay" | "rewrite" | "cleanup";
  source?: string;
};

const blank = (value: string) =>
  missing({ date: "", activity: value, contact: "", accommodation: "" }, true)
    .length > 0;
const sameAsAbove = (value: string) =>
  /^(?:same as above|same|ditto|〃|同上)\.?$/i.test(tidy(value));

/** The only text that leaves the device: each non-blank activity, numbered. */
export function itineraryRequest(days: Day[]): ItineraryRequest {
  return {
    days: days.flatMap((day, index) =>
      blank(day.activity)
        ? []
        : [{ day: index + 1, activity: day.activity.trim() }],
    ),
  };
}

function sourceName(trip: Trip, id?: string) {
  if (!id || id === "manual") return "Your stay details";
  return trip.sources.find((s) => s.id === id)?.name ?? "Your confirmed stay";
}

function change(
  index: number,
  day: Day,
  field: ItineraryField,
  after: string,
  origin: ItineraryChange["origin"],
  source?: string,
): ItineraryChange {
  return {
    id: index + ":" + field,
    index,
    date: day.date,
    field,
    before: day[field],
    after,
    origin,
    ...(source ? { source } : {}),
  };
}

/**
 * Fill blank accommodation and contact cells from the confirmed stay that
 * covers that night. Only nights with exactly one stay are filled. A value
 * the traveler typed is never replaced: the checks compare those instead.
 */
export function stayFills(trip: Trip, days: Day[]): ItineraryChange[] {
  const places = staysFor(trip);
  const leave = trip.facts.returnDate;
  return days.flatMap((day, index) => {
    if (!validDate(day.date) || (validDate(leave) && day.date >= leave))
      return [];
    const booked = staysAt(places, day.date);
    if (booked.length !== 1) return [];
    const stay = booked[0];
    const out: ItineraryChange[] = [];
    const hotel = stay.hotel.trim();
    const contact = stay.contact.trim();
    if (
      hotel &&
      !blank(hotel) &&
      (blank(day.accommodation) || sameAsAbove(day.accommodation)) &&
      day.accommodation.trim() !== hotel
    )
      out.push(
        change(
          index,
          day,
          "accommodation",
          hotel,
          "stay",
          sourceName(trip, stay.origins.hotel),
        ),
      );
    if (
      contact &&
      !blank(contact) &&
      (blank(day.contact) || sameAsAbove(day.contact)) &&
      day.contact.trim() !== contact
    )
      out.push(
        change(
          index,
          day,
          "contact",
          contact,
          "stay",
          sourceName(trip, stay.origins.contact),
        ),
      );
    return out;
  });
}

/** Activity changes from a checked AI rewrite. */
export function rewriteChanges(
  days: Day[],
  result: ItineraryResult,
): ItineraryChange[] {
  return result.days.flatMap(({ day, activity }) => {
    const index = day - 1;
    const row = days[index];
    if (!row || blank(row.activity) || tidy(row.activity) === tidy(activity))
      return [];
    return [change(index, row, "activity", tidy(activity), "rewrite")];
  });
}

/** The deterministic fallback when the AI rewrite is unavailable. */
export function cleanupChanges(days: Day[]): ItineraryChange[] {
  return days.flatMap((row, index) => {
    if (blank(row.activity)) return [];
    const after = cleanupActivity(row.activity);
    return after && tidy(after) !== tidy(row.activity)
      ? [change(index, row, "activity", after, "cleanup")]
      : [];
  });
}

/**
 * Apply only accepted changes, and only to cells that still hold the value
 * shown in the preview. The result stays unreviewed until the traveler
 * reviews it again.
 */
export function applyItineraryChanges(
  days: Day[],
  changes: ItineraryChange[],
  accepted: ReadonlySet<string>,
): Day[] {
  const next = days.map((day) => ({ ...day }));
  for (const item of changes) {
    const row = next[item.index];
    if (!accepted.has(item.id) || !row || row[item.field] !== item.before)
      continue;
    row[item.field] = item.after;
  }
  return next;
}

function isNight(days: Day[], index: number, leave?: string) {
  return !(
    index === days.length - 1 ||
    (validDate(leave) && days[index].date >= leave)
  );
}

/** Real counts for the schedule header: days with plans, nights with a stay. */
export function itineraryProgress(days: Day[], leave?: string) {
  let planned = 0,
    nights = 0,
    hotels = 0;
  days.forEach((day, index) => {
    if (!blank(day.activity)) planned++;
    if (!isNight(days, index, leave)) return;
    nights++;
    if (!missing(day, false).includes("accommodation")) hotels++;
  });
  return { days: days.length, planned, nights, hotels };
}

/** "10 of 11 days planned · 4 of 10 nights have a hotel" */
export function progressLabel(progress: ReturnType<typeof itineraryProgress>) {
  const { days, planned, nights, hotels } = progress;
  const text = `${planned} of ${days} ${days === 1 ? "day" : "days"} planned`;
  if (!nights) return text;
  return `${text} · ${hotels} of ${nights} ${nights === 1 ? "night" : "nights"} ${hotels === 1 ? "has" : "have"} a hotel`;
}

/**
 * Nights that would still lack a stay, and nights with more than one
 * confirmed stay. These stay visible; making a schedule embassy-ready never
 * hides an unresolved gap or conflict.
 */
export function openNights(trip: Trip, days: Day[]) {
  const places = staysFor(trip);
  const leave = trip.facts.returnDate;
  const empty: string[] = [];
  const overlapping: string[] = [];
  days.forEach((day, index) => {
    if (!validDate(day.date) || !isNight(days, index, leave)) return;
    if (staysAt(places, day.date).length > 1) overlapping.push(day.date);
    if (missing(day, false).includes("accommodation")) empty.push(day.date);
  });
  return { empty, overlapping };
}
