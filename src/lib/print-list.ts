import {
  checklist,
  confirmedFor,
  daysComplete,
  findings,
  pageDiff,
} from "./rules";
import type { Person, Trip } from "./types";

// Group only the existing, scoped checklist entries. Checked items still need
// to be taken to the appointment. No records from another traveler are included.
export function printList(trip: Trip, person: Person) {
  if (!confirmedFor(trip, person)) return [];
  const items = checklist(person);
  const titles = (ids: string[]) =>
    items
      .filter((item) => ids.includes(item.id))
      .map((item) => item.title)
      .join(", ");
  const printable = ["copies", "form", "travel", "explanation"];
  const confirm = ["history", "circumstances"];
  const other = items.filter(
    (item) => !["schedule", ...printable, ...confirm].includes(item.id),
  );
  const reviewed =
    trip.reviewed &&
    daysComplete(trip.days) &&
    !findings(trip).some((f) => f.level === "issue" || f.id === "journey");
  const diff = trip.lastPrint.length
    ? pageDiff(trip.lastPrint, trip.days)
    : null;
  const schedule = !reviewed
    ? "Draft only. Review the schedule before printing."
    : !diff
      ? "Download and print the reviewed schedule."
      : diff.all
        ? "Reprint the full reviewed schedule."
        : diff.pages.length
          ? "Review the updated PDF and replace " +
            (diff.pages.length === 1 ? "page " : "pages ") +
            diff.pages.join(", ") +
            "."
          : "The rows match the last reviewed PDF. Bring your printed copy.";
  return [
    { title: "Schedule of Stay", detail: schedule },
    { title: "Print or copy", detail: titles(printable) },
    {
      title: "Bring separately",
      detail: other.map((item) => item.title).join(", "),
    },
    { title: "Check first", detail: titles(confirm) },
  ].filter((group) => group.detail);
}
