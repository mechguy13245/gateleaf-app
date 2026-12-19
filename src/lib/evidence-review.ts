import { contextualWarnings, legacyMultipleStays } from "./ai/grounding";
import { labels, kinds, fmt } from "./trip";
import { staySummary, staysFor } from "./stays";
import { fieldKeys, type FieldKey, type Trip, type Source } from "./types";

export function unverifiedField(key: FieldKey) {
  return (
    labels[key] +
    " could not be verified against the source. Check the original and enter it manually."
  );
}
export function fieldForWarning(message: string) {
  return fieldKeys.find((key) => unverifiedField(key) === message);
}
// Older saved sources say "upload each hotel confirmation separately". Treat
// that wording as the same warning and show the current advice instead.
export const isMultipleStaysWarning = (w: string) =>
  w === contextualWarnings.multiple_stays || w === legacyMultipleStays;
export const needsSeparateStays = (s: Source) =>
  s.warnings.some(isMultipleStaysWarning);

export function activeWarnings(trip: Trip, source: Source) {
  return source.warnings
    .filter(activeWarning(trip, source))
    .map((w) =>
      isMultipleStaysWarning(w) ? contextualWarnings.multiple_stays : w,
    );
}
function activeWarning(trip: Trip, source: Source) {
  return (w: string) => {
    if (isMultipleStaysWarning(w)) {
      const list = staysFor(trip);
      const { nights, covered } = staySummary(list, trip.facts);
      return (
        list.length < 2 ||
        !nights.length ||
        covered !== nights.length ||
        nights.some(
          (n) => !n.stays[0]?.hotel.trim() || !n.stays[0]?.contact.trim(),
        )
      );
    }
    const field = fieldForWarning(w);
    return (
      !field ||
      !trip.facts[field] ||
      !trip.origins[field] ||
      trip.origins[field] === source.id
    );
  };
}

export function sourceLabel(source: Source, all: Source[]) {
  const repeated = all.filter((s) => s.name === source.name);
  const suffix =
    repeated.length > 1
      ? " · " + (repeated.findIndex((s) => s.id === source.id) + 1)
      : "";
  return (
    source.name +
    " · " +
    kinds[source.kind] +
    " · " +
    fmt(source.addedAt) +
    suffix
  );
}
