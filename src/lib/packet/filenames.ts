import { validDate } from "../stays";
import type { Day, Person, Trip } from "../types";

const months = [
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

// A short content label lets a traveler distinguish downloaded copies from
// the same trip, even as a guest. It changes whenever any cell changes.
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

function parts(iso: string) {
  return {
    day: String(Number(iso.slice(8, 10))),
    month: months[Number(iso.slice(5, 7)) - 1],
    year: iso.slice(0, 4),
  };
}

// "3-to-13-Apr-2027", "28-Mar-to-6-Apr-2027" or "28-Dec-2027-to-6-Jan-2028".
// ASCII only, so the name survives every download path and mail client.
export function fileDateRange(start?: string, end?: string) {
  if (!validDate(start) || !validDate(end) || end < start) return "";
  const a = parts(start),
    b = parts(end);
  if (start === end) return [a.day, a.month, a.year].join("-");
  if (a.year !== b.year)
    return [a.day, a.month, a.year, "to", b.day, b.month, b.year].join("-");
  if (a.month !== b.month)
    return [a.day, a.month, "to", b.day, b.month, b.year].join("-");
  return [a.day, "to", b.day, b.month, b.year].join("-");
}

// Never put traveler names in the itinerary's file name: one schedule can be
// printed for several applicants. The revision distinguishes edited copies.
export function scheduleFilename(
  days: Day[],
  draft: boolean,
  type: "pdf" | "docx",
) {
  const range = fileDateRange(days[0]?.date, days.at(-1)?.date);
  return (
    [
      "Gateleaf-Japan-visa-itinerary",
      range,
      draft ? "draft" : "",
      scheduleRevision(days),
    ]
      .filter(Boolean)
      .join("-") +
    "." +
    type
  );
}

// Letters (any script), combining marks and digits only. Separators become a
// single hyphen. Returns "" when nothing printable remains.
export function fileAlias(name: string) {
  return Array.from(
    name
      .normalize("NFKC")
      .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")
      .replace(/^-+|-+$/g, ""),
  )
    .slice(0, 40)
    .join("")
    .replace(/-+$/g, "");
}

// The private checklist belongs to one traveler, so it carries the alias the
// organizer chose (GL-050). Aliases are unique per trip, but sanitizing can
// make two look alike ("Dev!" and "Dev?"), so add the traveler number then.
export function checklistFilename(trip: Trip, person: Person) {
  const ordinal = trip.people.findIndex((p) => p.id === person.id) + 1;
  const alias = fileAlias(person.name);
  const fallback = "traveler-" + String(Math.max(ordinal, 1)).padStart(2, "0");
  if (!alias) return "Gateleaf-checklist-" + fallback + ".pdf";
  const shared = trip.people.some(
    (p) =>
      p.id !== person.id &&
      fileAlias(p.name).toLowerCase() === alias.toLowerCase(),
  );
  return "Gateleaf-checklist-" + alias + (shared ? "-" + ordinal : "") + ".pdf";
}
