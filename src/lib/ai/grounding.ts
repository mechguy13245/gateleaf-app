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
  multiple_stays:
    "This file includes more than one hotel stay. Upload each hotel confirmation separately so its dates and contact stay together.",
  tentative:
    "This is a provisional reservation. Confirm that it is still held before relying on its dates.",
};

const japan =
  /\b(?:japan|tokyo|narita|haneda|osaka|kansai|nagoya|fukuoka|sapporo|okinawa|nrt|hnd|kix|ngo|fuk|cts|oka)\b/i;
const connection =
  /\b(?:connection|connecting|lay[ -]?over|transit|stopover)\b/i;
const home =
  /\b(?:delhi|bengaluru|bangalore|mumbai|hyderabad|chennai|kolkata|india|del|blr|bom|hyd|maa|ccu)\b/i;
export const overnightMarker = /(?:\+\s*1\s*(?:day\b|\)|$)|\bnext day\b)/i;

// In a connecting itinerary a naked date, or a date next to a transit city,
// is insufficient evidence for either Japanese border event. Never fill a
// Japan date from the Delhi arrival at the end of the return journey.
export function wrongEndpoint(key: FieldKey, quote: string, source: string) {
  if (key !== "arrival" && key !== "returnDate") return false;
  if (japan.test(quote)) return false;
  if (connection.test(source) || connection.test(quote) || home.test(quote))
    return true;
  return false;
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

function ambiguousDate(source: string) {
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
  const expiry = source.match(
    /\b(?:hold|reservation|booking)\s+(?:expires?(?: on)?|valid (?:until|through)|held until)\s*:?\s*(\d{1,2}\s+[A-Za-z]{3,9},?\s+(?:19|20)\d{2}(?:\s+at\s+\d{1,2}:\d{2}(?:\s+(?:am|pm))?(?:\s+(?:ist|jst|utc|gmt))?)?)/i,
  );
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
