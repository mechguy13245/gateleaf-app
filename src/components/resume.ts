import { sections, type Section } from "./shared";
import type { Trip } from "@/lib/types";

// Only navigation coordinates live in the tab, never document text or traveler data.
const key = "gateleaf.position";
const fieldPattern =
  /^(?:schedule-(?:date|activity|contact|accommodation)-[0-9]{1,2}|filing-response)$/;
export function position(trips: Trip[]) {
  try {
    const state = JSON.parse(sessionStorage.getItem(key) ?? "null");
    const trip = trips.find((t) => t.id === state?.trip);
    if (trip && sections.includes(state.section))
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
