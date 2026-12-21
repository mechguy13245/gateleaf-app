import { printList } from "../print-list";
import {
  checklist,
  confirmedFor,
  findings,
  groupBookingReminder,
  pageDiff,
  sources,
} from "../rules";
import type { Person, Trip } from "../types";
import { clean, itineraryTitle } from "./layout";

// The private checklist PDF (GL-050), grouped the way a traveler prepares
// for the VFS appointment. Only the chosen applicant's own items appear.

export type ChecklistSource = { name: string; url: string };
export type ChecklistLine = {
  id: string;
  title: string;
  detail: string;
  checked: boolean;
  note?: string;
  source: ChecklistSource;
};
export type ChecklistSection = {
  title: "Print and bring" | "Carry on the day" | "Confirm first";
  items: ChecklistLine[];
};

const sourceNames: Record<string, string> = {
  [sources.checklist]: "VFS Global · Japan tourism checklist, New Delhi",
  [sources.guidance]: "VFS Global · Japan visa information, New Delhi",
  [sources.schedule]: "Embassy of Japan in India · Schedule of Stay form",
  [sources.students]: "VFS Global · student checklist, New Delhi",
  [sources.embassy]: "Embassy of Japan in India · visa information",
};

export function sourceFor(url: string): ChecklistSource {
  return { name: sourceNames[url] ?? "Official source", url };
}

// Documents prepared or printed for the application, then originals carried
// to the appointment. Open questions come last.
const printed = ["schedule", "copies", "form", "travel", "explanation"];
const toConfirm = ["history", "circumstances"];

export function checklistReport(trip: Trip, applicant: Person) {
  const index = trip.people.findIndex((p) => p.id === applicant.id);
  if (index < 0) throw new Error("Choose an applicant from this trip.");
  const label = "Traveler " + (index + 1);
  const alias = clean(applicant.name);
  const name = alias && alias !== label ? alias : "";
  const scoped = !!confirmedFor(trip, applicant);
  const notes: { title: string; detail: string }[] = [];
  const sections: ChecklistSection[] = [];
  let done = 0;
  let total = 0;
  if (scoped) {
    const tasks = checklist(applicant);
    total = tasks.length;
    done = tasks.filter((task) => applicant.checked.includes(task.id)).length;
    const schedule = printList(trip, applicant).find(
      (group) => group.title === "Schedule of Stay",
    )?.detail;
    const lines = tasks.map((task): ChecklistLine => ({
      id: task.id,
      title: task.id === "schedule" ? itineraryTitle : task.title,
      detail: task.detail,
      checked: applicant.checked.includes(task.id),
      ...(task.id === "schedule" && schedule ? { note: schedule } : {}),
      source: sourceFor(task.url),
    }));
    const pick = (test: (id: string) => boolean) =>
      lines.filter((line) => test(line.id));
    for (const [title, items] of [
      ["Print and bring", pick((id) => printed.includes(id))],
      [
        "Carry on the day",
        pick((id) => !printed.includes(id) && !toConfirm.includes(id)),
      ],
      ["Confirm first", pick((id) => toConfirm.includes(id))],
    ] as const)
      if (items.length) sections.push({ title, items });
    if (applicant.student)
      notes.push({
        title: "For students considering a different visa category",
        detail:
          "Check the separate university route with VFS. " + sources.students,
      });
    if (trip.people.length > 1)
      notes.push({
        title: "Shared hotel booking",
        detail: groupBookingReminder,
      });
  }

  const attention = findings(trip)
    .filter((finding) => finding.level !== "match")
    .map(({ title, detail }) => ({ title, detail }));
  const records: { title: string; detail: string }[] = [];
  const filed = trip.filings.filter((f) => f.personId === applicant.id);
  if (filed.length) {
    const diff = pageDiff(filed[filed.length - 1].days, trip.days);
    records.push({
      title: "Submitted copy",
      detail:
        diff.pages.length || diff.all
          ? "The current draft differs from the last recorded submission. Keep the submitted copy and ask the filing office whether a correction is needed."
          : "The working rows match the last recorded submission.",
    });
  }
  if (trip.lastPrint.length) {
    const diff = pageDiff(trip.lastPrint, trip.days);
    records.push({
      title: "Compared with your last printed itinerary",
      detail: !diff.pageCount
        ? "No working rows are available. Review your saved copy."
        : diff.all
          ? "The page layout changed. Print the full itinerary again after reviewing it."
          : diff.pages.length
            ? "Review the updated PDF pages " + diff.pages.join(", ") + "."
            : "No changes to the itinerary rows.",
    });
  }
  return {
    label,
    name,
    scoped,
    done,
    total,
    sections,
    notes,
    attention,
    records,
  };
}
