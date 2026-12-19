import {
  stayKeys,
  type FieldKey,
  type Facts,
  type Source,
  type Trip,
  type Stay,
  type StayKey,
} from "./types";
export function validDate(iso?: string): iso is string {
  return (
    !!iso &&
    /^[1-9]\d{3}-\d{2}-\d{2}$/.test(iso) &&
    Number.isFinite(Date.parse(iso)) &&
    new Date(iso).toISOString().slice(0, 10) === iso
  );
}

export function datesBetween(start?: string, end?: string) {
  if (!validDate(start) || !validDate(end)) return [];
  const n = (Date.parse(end) - Date.parse(start)) / 86400000;
  if (!Number.isInteger(n) || n < 0 || n > 89) return [];
  return Array.from({ length: n + 1 }, (_, i) =>
    new Date(Date.parse(start) + 86400000 * i).toISOString().slice(0, 10),
  );
}
export const isStayKey = (k: FieldKey): k is StayKey =>
  stayKeys.some((x) => x === k);
export function primaryStay(facts: Facts, origins: Trip["origins"] = {}): Stay {
  const first: Stay = {
    checkIn: "",
    checkOut: "",
    hotel: "",
    contact: "",
    origins: {},
  };
  for (const key of stayKeys) {
    first[key] = facts[key] ?? "";
    if (origins[key]) first.origins[key] = origins[key];
  }
  return first;
}
export function hasStay(s: Stay) {
  return stayKeys.some((k) => s[k].trim());
}
export function staysFor(
  t: Pick<Trip, "facts" | "origins" | "additionalStays">,
): Stay[] {
  return [primaryStay(t.facts, t.origins), ...(t.additionalStays ?? [])].filter(
    hasStay,
  );
}
export function staysAt(list: Stay[], date: string) {
  return list.filter(
    (s) =>
      validDate(s.checkIn) &&
      validDate(s.checkOut) &&
      s.checkIn <= date &&
      date < s.checkOut,
  );
}
export function splitStays(t: Trip, sources: Source[]) {
  if (!sources.some((s) => s.fields.some((f) => isStayKey(f.key)))) return null;
  const items = staysFor(t);
  for (const src of sources) {
    // The reader numbers each stay when one source lists several. A source
    // without numbers is one stay.
    const groups = new Map<number, Stay>();
    for (const f of src.fields) {
      if (!isStayKey(f.key)) continue;
      const number = f.stay ?? 0;
      const grouped = groups.get(number) ?? primaryStay({});
      groups.set(number, grouped);
      // Never flatten competing values from one input into the same stay.
      if (grouped[f.key] && grouped[f.key] !== f.value) return null;
      grouped[f.key] = f.value;
      grouped.origins[f.key] = src.id;
    }
    for (const [, grouped] of [...groups].sort(([a], [b]) => a - b))
      if (hasStay(grouped)) items.push(grouped);
  }
  if (items.length < 2) return null;
  const unique = items.filter(
    (s, i) =>
      items.findIndex((other) =>
        stayKeys.every((key) => s[key] === other[key]),
      ) === i,
  );
  return unique.length > 1 ? unique : null;
}
export function withStays(
  facts: Facts,
  origins: Trip["origins"],
  stays: Stay[],
) {
  const list = stays
    .filter(hasStay)
    .map((s) => {
      const next = { ...s, origins: { ...s.origins } };
      for (const key of stayKeys) next[key] = next[key].trim();
      return next;
    })
    .sort((a, b) => (a.checkIn || "z").localeCompare(b.checkIn || "z"));
  const [first, ...additionalStays] = list;
  const next = { ...facts },
    refs = { ...origins };
  for (const key of stayKeys) {
    if (first?.[key]) {
      next[key] = first[key];
      refs[key] = first.origins[key] || "manual";
    } else {
      delete next[key];
      delete refs[key];
    }
  }
  return { facts: next, origins: refs, additionalStays };
}
export function staySummary(list: Stay[], facts: Facts) {
  const dates = datesBetween(facts.arrival, facts.returnDate).slice(0, -1);
  const nights = dates.map((date) => ({ date, stays: staysAt(list, date) }));
  const conflicts = nights.filter((n) => n.stays.length > 1);
  const gaps = nights.filter((n) => !n.stays.length);
  return {
    nights,
    gaps,
    conflicts,
    covered: nights.length - gaps.length - conflicts.length,
  };
}
