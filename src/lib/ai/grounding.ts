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
