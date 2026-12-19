import { sections, type Section } from "./shared";
import { draftField as fieldPattern, type Trip } from "@/lib/types";

// Only navigation coordinates live in the tab, never document text or traveler data.
const key = "gateleaf.position";
export function editor(trip: Trip): Section | undefined {
  if (trip.editing === "filing-response") return "Filing";
  if (trip.editing?.startsWith("schedule-")) return "Schedule";
}
export function focusEditor(id?: string) {
  if (!id || !fieldPattern.test(id)) return;
  // Filing waits for the local comparison of the saved response with its source.
  let frames = 60;
  function focus() {
    if (document.activeElement !== document.body) return;
    const field = document.getElementById(id!);
    if (field && !field.matches(":disabled")) field.focus();
    else if (--frames > 0) requestAnimationFrame(focus);
  }
  requestAnimationFrame(focus);
}
export function position(trips: Trip[]) {
  try {
    const state = JSON.parse(sessionStorage.getItem(key) ?? "null");
    const trip = trips.find((t) => t.id === state?.trip);
    if (
      trip &&
      trip.version === state.version &&
      sections.includes(state.section)
    )
      return {
        trip,
        section: state.section as Section,
        field: fieldPattern.test(state.field) ? (state.field as string) : "",
      };
  } catch {
    /* Storage can be disabled in private tabs. */
  }
}
export function remember(trip: Trip, section: Section, field = "") {
  try {
    if (trip.version)
      sessionStorage.setItem(
        key,
        JSON.stringify({
          trip: trip.id,
          version: trip.version,
          section,
          field: fieldPattern.test(field) ? field : "",
        }),
      );
  } catch {
    /* Saving the trip does not depend on browser storage. */
  }
}
export function forgetPosition() {
  try {
    sessionStorage.removeItem(key);
  } catch {}
}
