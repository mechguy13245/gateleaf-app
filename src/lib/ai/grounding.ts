import type { Extraction, FieldKey } from "../types";

export const normalize = (s: string) =>
  s.normalize("NFKC").replace(/\s+/gu, " ").trim().toLowerCase();

// The response can omit a field or flag something the parser cannot see,
// e.g. an overnight marker on a scanned ticket without embedded text.
export const contextualWarnings = {
  ambiguous_date:
    "A date has no clear day, month or year. Enter the exact calendar date from the original.",
  overnight:
    "The itinerary shows a next-day arrival (+1). Confirm the local arrival date in Japan before continuing.",
  transit:
    "Check the Japan leg separately. A connection or a landing back in India cannot establish when you enter or leave Japan.",
  stay_mismatch:
    "A date or contact did not match its hotel booking label. Check the property details in the original confirmation.",
  multiple_stays:
    "This source lists more than one stay, and not every date or contact could be matched to its property. Check each stay’s dates and contact.",
  tentative:
    "This is a provisional reservation. Confirm that it is still held before relying on its dates.",
};
// Sources saved before GL-031 keep the wording they were confirmed with.
export const legacyMultipleStays =
  "This file includes more than one hotel stay. Upload each hotel confirmation separately so its dates and contact stay together.";
export const multipleStaysUnread =
  "This source lists more than one stay, but its dates couldn’t be matched to each property. Choose Enter manually and add each stay.";

const japan =
  /\b(?:japan|tokyo|narita|haneda|osaka|kansai|nagoya|fukuoka|sapporo|okinawa|nrt|hnd|kix|ngo|fuk|cts|oka)\b/i;
const connection =
  /\b(?:connection|connecting|lay[ -]?over|transit|stopover)\b/i;
const home =
  /\b(?:delhi|bengaluru|bangalore|mumbai|hyderabad|chennai|kolkata|india|del|blr|bom|hyd|maa|ccu)\b/i;
export const overnightMarker = /(?:\+\s*1\s*(?:day\b|\)|$)|\bnext day\b)/i;

const checkIn = /\bcheck[\s‐‑–-]*in\b/i;
const checkOut = /\bcheck[\s‐‑–-]*out\b/i;
const agency =
  /(?<![@.\w])(?:travel agen(?:cy|t)|booking (?:agency|agent|platform|site)|agency)(?:\s+(?:support|helpdesk|contact|e-?mail|phone|helpline))?\b(?![.@])/i;
const holdLabel =
  /\b(?:hold|reservation|booking)\s+(?:expir(?:es?|y|ation)(?: (?:on|date))?|valid (?:until|through)|held until|until)\b/i;
const holdExpiry = new RegExp(
  holdLabel.source +
    String.raw`\s*:?\s*((?:\d{1,2}\s+[A-Za-z]{3,9},?\s+(?:19|20)\d{2}|(?:19|20)\d{2}-\d{2}-\d{2})` +
    String.raw`(?:(?:T|\s+(?:at\s+)?)\d{1,2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?(?:\s*(?:am|pm))?` +
    String.raw`(?:\s*(?:IST|JST|Z|(?:UTC|GMT)?[+-]\d{2}:?\d{2}|UTC|GMT)\b)?)?)`,
  "i",
);
const arriving = /\b(?:arriv(?:al|e[sd]?|ing)|land(?:s|ed|ing)?)\b/i;
const departing = /\b(?:depart(?:ure|s|ed|ing)?|leav(?:es?|ing))\b/i;
const onward =
  /\b(?:connect(?:ion|ing|s)?|onward|continu(?:e|ing)|transit|en[ -]?route)(?: flight)? (?:to|for)\b/i;

// Dates a voucher prints about the booking itself, never about the nights.
const notStay =
  /\b(?:cancel(?:led|lation|ling)?|refund(?:able|ed)?|booked on|booking date|date of booking|issued|issue date|payment|pay by|paid|deposit|deadline|expir(?:es|ed|y|ation))\b/i;
// "Free cancellation ends 3 September 2027" is not a checkout. A date-only
// excerpt takes the wording of the printed lines it comes from.
export function nonStayDate(key: FieldKey, quote: string, text: string) {
  if (key !== "checkIn" && key !== "checkOut") return false;
  const own = key === "checkIn" ? checkIn : checkOut;
  if (own.test(quote)) return false;
  if (notStay.test(quote)) return true;
  const lines = text
    .split(/\r?\n/)
    .map(normalize)
    .filter((line) => line.includes(quote));
  return (
    lines.length > 0 &&
    lines.every((line) => notStay.test(line) && !own.test(line))
  );
}

// A model can quote just the date or mailbox. Use its immediately preceding
// label only when the excerpt identifies a single occurrence in the source.
function hasLabel(label: RegExp, quote: string, source: string) {
  if (label.test(quote)) return true;
  const i = source.indexOf(quote);
  if (i <= 0 || i !== source.lastIndexOf(quote)) return false;
  const prefix = source.slice(Math.max(0, i - 64), i);
  return new RegExp(label.source + String.raw`[\s:–-]*$`, "i").test(prefix);
}

export function wrongEndpoint(
  key: FieldKey,
  quote: string,
  source: string,
  value: string,
) {
  if (key === "checkIn")
    return hasLabel(checkOut, quote, source) && !checkIn.test(quote);
  if (key === "checkOut")
    return hasLabel(checkIn, quote, source) && !checkOut.test(quote);
  if (key === "contact") {
    // A long excerpt can include both help desks. The label next to
    // the proposed address takes priority over another hotel label.
    if (hasLabel(agency, value, quote)) return true;
    return (
      hasLabel(agency, quote, source) &&
      !/\b(?:property|hotel) (?:contact|phone|e-?mail|reception)\b/i.test(quote)
    );
  }
  if (key !== "departure" && key !== "arrival" && key !== "returnDate")
    return false;
  if (hasLabel(holdLabel, quote, source) || /\bdomestic flight\b/i.test(quote))
    return true;

  // An airport mentioned in a receipt may only be the next destination.
  // Keep a complete itinerary line containing both departure and arrival.
  const arrival = arriving.test(quote);
  const departure = departing.test(quote);
  if (key === "arrival" ? departure && !arrival : arrival && !departure)
    return true;
  const leg = quote.split(onward, 1)[0];
  if (departure && !arrival) {
    const origin = leg.split(/\b(?:to|for)\b|→|->/i, 1)[0];
    if (key === "departure") return japan.test(origin) && !home.test(origin);
    if (home.test(origin) && !japan.test(origin)) return true;
  }
  if (key === "departure") return false;
  if (arrival && !departure) {
    const destination = leg.split(/\bfrom\b/i, 1)[0];
    if (home.test(destination) && !japan.test(destination)) return true;
  }
  if (japan.test(leg)) return false;
  return (
    connection.test(source) ||
    connection.test(quote) ||
    onward.test(quote) ||
    home.test(quote)
  );
}

type Fields = Extraction["fields"];
export const stayKeys = new Set<FieldKey>([
  "hotel",
  "checkIn",
  "checkOut",
  "contact",
]);
export function multipleStays(fields: Fields) {
  const count = (key: FieldKey) =>
    new Set(fields.filter((f) => f.key === key).map((f) => normalize(f.value)))
      .size;
  return count("hotel") > 1 || (count("checkIn") > 1 && count("checkOut") > 1);
}

// The source in reading order, one normalized line per printed line, so an
// excerpt can be placed between the property names printed around it.
type Layout = {
  text: string;
  lines: number[];
  pages: { start: number; end: number; compact: string; index: number[] }[];
};
function layout(pages: string[]): Layout {
  let text = "";
  const lines: number[] = [];
  const ranges: Layout["pages"] = [];
  for (const page of pages) {
    const start = text.length;
    for (const line of page.split(/\r?\n/)) {
      lines.push(text.length);
      text += normalize(line) + "\n";
    }
    const compact: string[] = [];
    const index: number[] = [];
    for (let i = start; i < text.length; i++)
      if (!/\s/.test(text[i])) {
        compact.push(text[i]);
        index.push(i);
      }
    ranges.push({ start, end: text.length, compact: compact.join(""), index });
  }
  return { text, lines, pages: ranges };
}
const wordChar = /[\p{L}\p{N}]/u;
// Whole-word places where an excerpt occurs on its cited page, ignoring
// layout spacing. "3 Apr 2027" never matches inside "13 Apr 2027".
function occurrences(doc: Layout, quote: string, page: number) {
  const needle = normalize(quote).replace(/\s+/g, "");
  const range = doc.pages[page - 1];
  const found: { start: number; end: number }[] = [];
  if (!needle || !range) return found;
  for (
    let at = range.compact.indexOf(needle);
    at !== -1;
    at = range.compact.indexOf(needle, at + 1)
  ) {
    const start = range.index[at];
    const end = range.index[at + needle.length - 1] + 1;
    if (wordChar.test(needle[0]) && wordChar.test(doc.text[start - 1] ?? ""))
      continue;
    if (wordChar.test(needle.at(-1)!) && wordChar.test(doc.text[end] ?? ""))
      continue;
    found.push({ start, end });
  }
  return found;
}
function lineOf(doc: Layout, position: number) {
  let low = 0,
    high = doc.lines.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (doc.lines[mid] <= position) low = mid;
    else high = mid - 1;
  }
  return low;
}
function lineText(doc: Layout, line: number) {
  return doc.text.slice(doc.lines[line], doc.lines[line + 1] ?? undefined);
}

function pageOf(doc: Layout, position: number) {
  return doc.pages.findIndex((p) => p.start <= position && position < p.end);
}

type Field = Fields[number];
type Grouped = { fields: Fields; complete: boolean };

// Keep one value per key in each stay and a check-in before its checkout.
// Complete means nothing had to be left out and every stay has both dates.
function finalize(all: Fields, groups: Field[][], placedAll: boolean): Grouped {
  const kept = new Set<Field>();
  let complete = placedAll;
  groups.forEach((group, i) => {
    const values = new Map<FieldKey, Field>();
    const competing = new Set<FieldKey>();
    for (const field of group) {
      const seen = values.get(field.key);
      if (!seen) values.set(field.key, field);
      else if (normalize(seen.value) !== normalize(field.value))
        competing.add(field.key);
    }
    for (const key of competing) values.delete(key);
    const start = values.get("checkIn");
    const end = values.get("checkOut");
    if (start && end && !(start.value < end.value)) {
      values.delete("checkIn");
      values.delete("checkOut");
    }
    if (competing.size || !values.has("checkIn") || !values.has("checkOut"))
      complete = false;
    for (const field of values.values()) {
      field.stay = i + 1;
      kept.add(field);
    }
  });
  return {
    fields: all.filter((f) => !stayKeys.has(f.key) || kept.has(f)),
    complete,
  };
}

// Several stays in one source. With a text layer, a check-in, checkout or
// contact belongs to a property only when its excerpt is printed after that
// property's name and before the next one; the reader's stay number must
// agree with the text. A scan relies on the reader's numbering. Anything
// that cannot be placed is left out for the traveler to enter.
export function groupStays(
  fields: Fields,
  pages: string[] | undefined,
  unsure: boolean,
): Grouped {
  const stays = fields.filter((f) => stayKeys.has(f.key));
  // Flagged as several stays but nothing to place: say so, keep the rest.
  if (!stays.length) return { fields, complete: !unsure };
  const hotels: Field[] = [];
  for (const field of stays)
    if (
      field.key === "hotel" &&
      !hotels.some((h) => normalize(h.value) === normalize(field.value))
    )
      hotels.push(field);
  // Propose each property by name and leave its dates to the traveler.
  const namesOnly = () =>
    finalize(
      fields,
      hotels.map((h) => [h]),
      false,
    );
  const cited = new Set(stays.map((f) => f.page));
  const readable =
    !!pages && [...cited].every((page) => !!pages[page - 1]?.trim());
  if (!readable) {
    if (unsure || stays.some((f) => f.stay === undefined)) return namesOnly();
    const numbers = [...new Set(stays.map((f) => f.stay!))].sort(
      (a, b) => a - b,
    );
    return finalize(
      fields,
      numbers.map((n) => stays.filter((f) => f.stay === n)),
      true,
    );
  }
  const doc = layout(pages);
  const linesNaming = (hotel: Field) =>
    new Set(
      [
        ...occurrences(doc, hotel.evidence, hotel.page),
        ...occurrences(doc, hotel.value, hotel.page),
      ].map((o) => lineOf(doc, o.start)),
    );
  // A property's anchor is the first line that names it and no other one.
  const anchors: { hotel: Field; line: number; page: number }[] = [];
  for (const hotel of hotels) {
    const elsewhere = hotels
      .filter((other) => other !== hotel)
      .flatMap((other) => [...linesNaming(other)]);
    const line = [...linesNaming(hotel)]
      .sort((a, b) => a - b)
      .find((n) => !elsewhere.includes(n));
    if (line === undefined) return namesOnly();
    anchors.push({ hotel, line, page: pageOf(doc, doc.lines[line]) });
  }
  anchors.sort((a, b) => a.line - b.line);
  // Text before a page's first property belongs to no stay on that page; a
  // page without a property continues the previous one.
  const owner = (position: number) => {
    const line = lineOf(doc, position);
    const page = pageOf(doc, position);
    const onPage = anchors.some((a) => a.page === page);
    let found = -1;
    anchors.forEach((a, i) => {
      if (a.line <= line && (!onPage || a.page === page)) found = i;
    });
    return found;
  };
  const groups: Field[][] = anchors.map((a) => [a.hotel]);
  const index = (value: string) =>
    anchors.findIndex((a) => normalize(a.hotel.value) === normalize(value));
  let placedAll = true;
  for (const field of stays) {
    if (field.key === "hotel") {
      const i = index(field.value);
      if (i >= 0 && field !== anchors[i].hotel) groups[i].push(field);
      continue;
    }
    const own = field.key === "checkIn" ? checkIn : checkOut;
    const opposite = field.key === "checkIn" ? checkOut : checkIn;
    const options = new Set<number>();
    for (const o of occurrences(doc, field.evidence, field.page)) {
      const i = owner(o.start);
      if (i < 0 || owner(o.end - 1) !== i) continue;
      // A date printed beside the other boundary's label is not this one.
      const printed = lineText(doc, lineOf(doc, o.start));
      if (
        field.key !== "contact" &&
        opposite.test(printed) &&
        !own.test(printed)
      )
        continue;
      options.add(i);
    }
    const numbered = stays.find(
      (f) =>
        f.key === "hotel" && field.stay !== undefined && f.stay === field.stay,
    );
    const proposed = numbered ? index(numbered.value) : -1;
    const choice =
      proposed >= 0
        ? options.has(proposed)
          ? proposed
          : -1
        : options.size === 1
          ? [...options][0]
          : -1;
    if (choice < 0) placedAll = false;
    else groups[choice].push(field);
  }
  return finalize(fields, groups, placedAll);
}

// A template is stronger evidence than a nearby example. Two competing
// templates in one document leave the intended order unresolved.
export function numericOrder(text: string): "dmy" | "mdy" | undefined {
  const dmy = /\bdd\s*([./-])\s*mm\s*\1\s*yyyy\b/i.test(text);
  const mdy = /\bmm\s*([./-])\s*dd\s*\1\s*yyyy\b/i.test(text);
  if (dmy === mdy) return undefined;
  return dmy ? "dmy" : "mdy";
}

function ambiguousDate(source: string) {
  if (numericOrder(source)) return false;
  // Omit the local interpretation of 03/04 when neither format is specified.
  for (const m of source.matchAll(
    /\b(\d{1,2})[./-](\d{1,2})[./-](?:19|20)\d{2}\b/g,
  )) {
    if (+m[1] !== +m[2] && +m[1] <= 12 && +m[2] <= 12) return true;
  }
  return false;
}

export function contextualNotes(
  source: string,
  fields: Fields,
  kind: Extraction["kind"],
  notes: Set<string>,
) {
  if (ambiguousDate(source)) notes.add(contextualWarnings.ambiguous_date);
  if (
    kind !== "flight" &&
    kind !== "hotel" &&
    kind !== "mixed" &&
    kind !== "notes"
  )
    return;
  if (connection.test(source)) notes.add(contextualWarnings.transit);
  if (overnightMarker.test(source) && !fields.some((f) => f.key === "arrival"))
    notes.add(contextualWarnings.overnight);
  // Only echo an explicitly labelled date. No arbitrary line of user content
  // can end up in a warning, and an expiry never becomes a trip date.
  const expiry = source.match(holdExpiry);
  if (expiry) {
    notes.delete(contextualWarnings.tentative);
    notes.add(
      "The stated reservation hold expires " +
        expiry[1] +
        ". Verify the current reservation with the issuer.",
    );
  } else if (
    /\b(?:on hold|provisional (?:flight|booking|reservation)|ticket not issued)\b/i.test(
      source,
    )
  ) {
    notes.add(contextualWarnings.tentative);
  }
}
