import { datesBetween, staysAt, staysFor, validDate } from "./stays";
import type { Day, Stay, Trip } from "./types";

// Only flag unmistakable fragments of a standalone phone number or address.
// A named host, reception desk, or other free-form contact is still allowed.
export function incompleteContact(input: string) {
  const value = input.normalize("NFKC").trim();
  if (!value) return false;
  if (/^\+?[\d\s().-]*$/.test(value))
    return (
      (value.startsWith("+") || /\d/.test(value)) &&
      value.replace(/\D/g, "").length < 7
    );
  return (
    value.includes("@") &&
    !/\s/.test(value) &&
    !/^[^@]+@[^@.]+(?:\.[^@.]+)+$/.test(value)
  );
}

function normalized(text: string) {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function stillMentions(activity: string, hotel: string) {
  const name = normalized(hotel.split(",")[0]);
  const text = normalized(activity);
  if (!name) return false;
  // Japanese proper names aren't necessarily separated by whitespace.
  return /[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}]/u.test(name)
    ? text.includes(name)
    : (" " + text + " ").includes(" " + name + " ");
}

export function oldHotel(trip: Trip, day: Day) {
  return trip.activityReview?.find(
    (r) => r.date === day.date && stillMentions(day.activity, r.hotel),
  )?.hotel;
}

export function hotelConfirmed(trip: Trip, day: Day, booked: string) {
  return !!trip.hotelExceptions?.some(
    (choice) =>
      choice.date === day.date &&
      choice.booked === booked &&
      choice.actual === day.accommodation,
  );
}

// Store only a reference to the outdated hotel, never a second copy of the plan.
// Approval of a deliberate override belongs to that exact date and both names.
export function withScheduleReviews<T extends Trip>(before: Trip, next: T): T {
  const stays = staysFor(next);
  const noLongerBooked = (hotel: string) =>
    hotel && !stays.some((s) => normalized(s.hotel) === normalized(hotel));
  const old = staysFor(before).filter((s) => noLongerBooked(s.hotel));
  const activityReview: { date: string; hotel: string }[] = [];
  for (const row of next.days) {
    const existing = oldHotel(before, row);
    const hotel =
      existing && noLongerBooked(existing)
        ? existing
        : old.find((s) => stillMentions(row.activity, s.hotel))?.hotel;
    if (hotel && activityReview.length < 100)
      activityReview.push({ date: row.date, hotel });
  }
  const hotelExceptions = next.hotelExceptions?.filter((item) => {
    const booked = staysAt(stays, item.date);
    return (
      booked.length === 1 &&
      booked[0].hotel === item.booked &&
      next.days.some(
        (row) => row.date === item.date && row.accommodation === item.actual,
      )
    );
  });
  if (!activityReview.length && !next.activityReview && !next.hotelExceptions)
    return next;
  return {
    ...next,
    activityReview,
    ...(hotelExceptions ? { hotelExceptions } : {}),
  };
}

export function acceptHotel(trip: Trip, day: Day, stay: Stay): Trip {
  const others =
    trip.hotelExceptions?.filter((choice) => choice.date !== day.date) ?? [];
  return {
    ...trip,
    reviewed: false,
    hotelExceptions: [
      ...others,
      { date: day.date, booked: stay.hotel, actual: day.accommodation },
    ],
  };
}

export function confirmOldHotel(trip: Trip, day: Day): Trip {
  return {
    ...trip,
    reviewed: false,
    activityReview: trip.activityReview?.filter(
      (item) => item.date !== day.date,
    ),
  };
}

// Only recognize a leading calendar label. A date in the prose ("buy tickets
// for 14 April") is not evidence of the day this activity belongs to.
const months = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
];
type Label = {
  label: string;
  month: number;
  day: number;
  year?: number;
  ambiguous?: boolean;
};
function activityDate(activity: string): Label | undefined {
  const value = activity
    .normalize("NFKC")
    .trim()
    .replace(/^(?:[-•*]\s*)?(?:day\s+\d+\s*[:.,–—-]\s*)?/i, "");
  const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b/.exec(value);
  if (iso)
    return { label: iso[0], year: +iso[1], month: +iso[2], day: +iso[3] };
  const numeric =
    /^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{4}|\d{2}))?(?=\s|:|$)/.exec(value);
  if (numeric) {
    const a = +numeric[1],
      b = +numeric[2];
    return {
      label: numeric[0],
      day: b > 12 ? b : a,
      month: b > 12 ? a : b,
      year: numeric[3] ? +numeric[3] : undefined,
      ambiguous: (a <= 12 && b <= 12 && a !== b) || numeric[3]?.length === 2,
    };
  }
  const first =
    /^(\d{1,2})(?:st|nd|rd|th)?[\s-]+([a-z]{3,9})\b\.?(?:,?[\s-]+(\d{4})\b)?/i.exec(
      value,
    );
  const second =
    /^([a-z]{3,9})\.?[\s-]+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?[\s-]+(\d{4})\b)?/i.exec(
      value,
    );
  const match = first ?? second;
  if (!match) return;
  const monthText = match[first ? 2 : 1].toLowerCase();
  if (
    !/^(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)$/.test(
      monthText,
    )
  )
    return;
  return {
    label: match[0],
    day: +match[first ? 1 : 2],
    month: months.indexOf(monthText.slice(0, 3)) + 1,
    year: match[3] ? +match[3] : undefined,
  };
}
function matches(label: Label, date: string) {
  return (
    validDate(date) &&
    !label.ambiguous &&
    (label.year === undefined || label.year === Number(date.slice(0, 4))) &&
    label.month === Number(date.slice(5, 7)) &&
    label.day === Number(date.slice(8))
  );
}
export function conflictingPlan(day: Day) {
  const label = activityDate(day.activity);
  return label && !matches(label, day.date) ? label : undefined;
}

// A batch may be moved only after confirmation and only when every supplied
// line can be assigned to exactly one distinct date. Never discard a plan.
export function matchByDate(lines: string[], days: Day[]) {
  const result = days.map(() => "");
  for (const line of lines) {
    if (!line) continue;
    const label = activityDate(line);
    if (!label) return;
    const targets = days.flatMap((day, index) =>
      matches(label, day.date) ? [index] : [],
    );
    if (targets.length !== 1 || result[targets[0]]) return;
    result[targets[0]] = line;
  }
  return result;
}

// Retain matching rows from the preview (including custom contacts). A traveler
// must explicitly accept the rows listed for removal before the date trim.
export function reconcileDates(trip: Trip) {
  const { arrival, returnDate } = trip.facts;
  const dates = datesBetween(arrival, returnDate);
  if (!dates.length) return;
  const retained = new Set<number>();
  const days: Day[] = [];
  for (const date of dates) {
    const index = trip.days.findIndex((row) => row.date === date);
    if (index < 0) return;
    retained.add(index);
    days.push(trip.days[index]);
  }
  const removed = trip.days.filter((_, index) => !retained.has(index));
  if (!removed.length) return;
  return { days, removed };
}

// A short content label lets a traveler distinguish downloaded copies from
// the same trip, even as a guest. Never put traveler names in file names.
export function scheduleRevision(days: Day[]) {
  const cells = days.map((day) => [
    day.date,
    day.activity,
    day.contact,
    day.accommodation,
  ]);
  const text = JSON.stringify(cells);
  let revision = 0;
  for (let i = 0; i < text.length; i++)
    revision = (Math.imul(31, revision) + text.charCodeAt(i)) >>> 0;
  return revision.toString(36).padStart(7, "0");
}

export function scheduleFilename(
  days: Day[],
  draft: boolean,
  type: "pdf" | "docx",
) {
  const start = days[0]?.date,
    end = days.at(-1)?.date;
  const range =
    validDate(start) && validDate(end) ? start + "-" + end + "-" : "";
  return (
    "Gateleaf-Schedule" +
    (draft ? "-Draft" : "") +
    "-" +
    range +
    scheduleRevision(days) +
    "." +
    type
  );
}
