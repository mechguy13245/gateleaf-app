import type { PlanningContext } from "./planning";

// A traveler's exact dates, read from their own words. `start` and `end` are
// ISO calendar dates and `days` counts both the arrival and departure day.
export type TripDates = { start: string; end: string; days: number };

const months: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};
const monthNames = Object.keys(months).sort((a, b) => b.length - a.length);
const month = `(${monthNames.join("|")})\\.?`;
const shortMonths = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

export function localToday(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function iso(year: number, monthNumber: number, day: number) {
  if (year < 1900 || year > 2999) return null;
  const time = Date.UTC(year, monthNumber - 1, day);
  const value = new Date(time).toISOString().slice(0, 10);
  return value ===
    `${year}-${String(monthNumber).padStart(2, "0")}-${String(day).padStart(2, "0")}`
    ? value
    : null;
}

function inclusiveDays(start: string, end: string) {
  return (Date.parse(end) - Date.parse(start)) / 86_400_000 + 1;
}

type Part = { day: number; month?: number; year?: number };

// One side of a written range: "3", "13 april", "april 3", "3 apr 2027" or
// "13 2027" (from "April 3–13, 2027"). Numeric dates are handled separately.
function textPart(value: string): Part | null {
  const dayFirst = value.match(
    new RegExp(`^(\\d{1,2})(?:\\s+${month})?(?:\\s+(\\d{4}))?$`),
  );
  if (dayFirst)
    return {
      day: Number(dayFirst[1]),
      month: dayFirst[2] ? months[dayFirst[2]] : undefined,
      year: dayFirst[3] ? Number(dayFirst[3]) : undefined,
    };
  const monthFirst = value.match(
    new RegExp(`^${month}\\s+(\\d{1,2})(?:\\s+(\\d{4}))?$`),
  );
  if (monthFirst)
    return {
      day: Number(monthFirst[2]),
      month: months[monthFirst[1]],
      year: monthFirst[3] ? Number(monthFirst[3]) : undefined,
    };
  return null;
}

// Indian day/month order only. A value that is valid solely as month/day
// (for example 4/13/2027) is ambiguous here and is not guessed.
function numericPart(value: string): Part | null {
  const match = value.match(/^(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2}|\d{4}))?$/);
  if (!match) return null;
  const year = match[3]
    ? Number(match[3].length === 2 ? `20${match[3]}` : match[3])
    : undefined;
  return { day: Number(match[1]), month: Number(match[2]), year };
}

function clean(timing: string) {
  return (
    timing
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[–—−]/g, "-")
      // Ordinals and weekday names do not change the dates.
      .replace(/(\d)(?:st|nd|rd|th)\b/g, "$1")
      .replace(
        /\b(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)(?:day|nesday|sday|rsday|urday)?\b\.?,?/g,
        " ",
      )
      .replace(/\bof\b/g, " ")
      .replace(/\([^)]*\)/g, " ")
      .replace(/,/g, " ")
      .replace(/^\s*(?:dates?\s*:?|travel(?:l)?ing|trip|on|from)\s+/, "")
      .replace(/\s+(?:inclusive|both days included)\s*\.?$/, "")
      .replace(/[.!]+$/, "")
      .replace(/\s+/g, " ")
      .trim()
  );
}

/**
 * Read one unambiguous exact range from the traveler's wording, for example
 * "3 to 13 april 2027", "April 3–13, 2027", "3rd-13th April",
 * "28 March to 5 April 2027", "3/4/2027 – 13/4/2027" (day/month) or
 * "2027-04-03 to 2027-04-13". A missing year means the next occurrence of the
 * start date. Approximate, partial or alternative dates return null.
 */
export function parseTripDates(
  timing: string,
  today = localToday(),
): TripDates | null {
  const value = clean(timing);
  if (!value || value.length > 80) return null;
  if (
    /\b(?:or|either|maybe|around|about|approx(?:imately)?|roughly|probably|possibly|tentative(?:ly)?|tbd|tbc|early|mid|late|ish|week|weekend|next|this)\b|\?/.test(
      value,
    )
  )
    return null;
  let between = false;
  let text = value;
  if (text.startsWith("between ")) {
    between = true;
    text = text.slice(8);
  }
  const isoRange = text.match(
    /^(\d{4})-(\d{2})-(\d{2})\s*(?:-|to|through|thru|until|till)\s*(\d{4})-(\d{2})-(\d{2})$/,
  );
  let start: string | null = null;
  let end: string | null = null;
  if (isoRange) {
    const [y1, m1, d1, y2, m2, d2] = isoRange.slice(1).map(Number);
    start = iso(y1, m1, d1);
    end = iso(y2, m2, d2);
  } else {
    const separator = between
      ? /\s+and\s+|\s*-\s*/
      : /\s*-\s*|\s+(?:to|through|thru|until|till)\s+/;
    const sides = text.split(separator);
    if (sides.length !== 2) return null;
    const numeric = sides.map(numericPart);
    const written = sides.map(textPart);
    let left: Part | null;
    let right: Part | null;
    if (numeric[0] && numeric[1]) [left, right] = numeric;
    else if (written[0] && written[1]) [left, right] = written;
    else return null;
    if (!left || !right) return null;
    left = { ...left };
    right = { ...right };
    const borrowedMonth = !left.month || !right.month;
    left.month ??= right.month;
    right.month ??= left.month;
    if (!left.month || !right.month) return null;
    const sameYearOrder =
      left.month * 100 + left.day <= right.month * 100 + right.day;
    // "10 to 2 April" is a typo, not a range across New Year.
    if (borrowedMonth && !sameYearOrder) return null;
    if (left.year === undefined && right.year !== undefined)
      left.year = sameYearOrder ? right.year : right.year - 1;
    if (right.year === undefined && left.year !== undefined)
      right.year = sameYearOrder ? left.year : left.year + 1;
    if (left.year === undefined || right.year === undefined) {
      // Next occurrence: this year unless that start date has already passed.
      const year = Number(today.slice(0, 4));
      const thisYear = iso(year, left.month, left.day);
      if (!thisYear) return null;
      left.year = thisYear < today ? year + 1 : year;
      right.year = sameYearOrder ? left.year : left.year + 1;
    }
    start = iso(left.year, left.month, left.day);
    end = iso(right.year, right.month, right.day);
  }
  if (!start || !end || end < start) return null;
  return { start, end, days: inclusiveDays(start, end) };
}

// Exact dates can supply a length without another question. Count both
// arrival and departure days; never replace a stated length.
export function calendarDays(timing: string, today = localToday()) {
  return parseTripDates(timing, today)?.days ?? null;
}

export function completeDateDuration(
  context: PlanningContext,
  today = localToday(),
): PlanningContext {
  const days = calendarDays(context.timing, today);
  return days &&
    days <= 365 &&
    (!context.duration.trim() ||
      calendarDays(context.duration, today) === days)
    ? { ...context, duration: `${days} days` }
    : context;
}

function short(dateValue: string, withYear: boolean) {
  const [year, monthNumber, day] = dateValue.split("-").map(Number);
  return `${day} ${shortMonths[monthNumber - 1]}${withYear ? ` ${year}` : ""}`;
}

// "3–13 Apr 2027", "28 Mar – 5 Apr 2027" or "28 Dec 2026 – 5 Jan 2027".
export function formatTripDates({ start, end }: Pick<TripDates, "start" | "end">) {
  const [startYear, startMonth, startDay] = start.split("-").map(Number);
  const [endYear, endMonth, endDay] = end.split("-").map(Number);
  if (start === end) return short(start, true);
  if (startYear === endYear && startMonth === endMonth)
    return `${startDay}–${endDay} ${shortMonths[endMonth - 1]} ${endYear}`;
  if (startYear === endYear)
    return `${short(start, false)} – ${short(end, true)}`;
  return `${short(start, true)} – ${short(end, true)}`;
}
