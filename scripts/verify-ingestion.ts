// Opt-in, chargeable integration checks. Only fictional evidence is used.
import assert from "node:assert/strict";
import { extractDocument, modelInfo } from "../src/lib/ai";
import type { FieldKey } from "../src/lib/types";
const cases = {
  overnight:
    "Flight itinerary - confirmed\nDelhi DEL 31 DEC 2026 22:35 → Tokyo HND 09:15 (+1 day)\nOsaka KIX 07 JAN 2027 18:10 → Delhi DEL 23:49",
  "merged hotel vouchers":
    "Hotel confirmations - 2 stays\nTokyo Sumire Lodge - Tokyo\nCheck-in: 13 March 2027 | Check-out: 16 March 2027 | info@example.org\nKyoto Bamboo Inn - Kyoto\nCheck-in: 16 March 2027 | Check-out: 19 March 2027 | hello@example.org",
  hold: "Provisional return flight itinerary from travel agency. ON HOLD, ticket not issued. Hold expires 25 December 2026 at 11:00 IST\nDepart Delhi on 6 January 2027. Arrive Tokyo on 7 January 2027. Depart Tokyo on 14 January 2027.",
  mixed:
    "Confirmed flights\nDelhi departure 01 February 2027 | Tokyo arrival 02 February 2027\nReturning from Tokyo 06 February 2027, land in Delhi 07 February 2027.\n\nSchedule of Stay - visa draft\n02 February 2027 | Arrive Tokyo\n05 February 2027 | Depart Japan",
  ambiguous:
    "JAPAN HOTEL BOOKING\nProperty: Ueno Inn\nCheck-in 03/04/2027 at 3:00 pm\nCheck-out 07/04/2027 at 11:00 am",
  "hotel range":
    "Hotel Reservation Voucher\nProperty: Kyoto House\nStay 12–15 April 2027 (3 nights)\nEmail kyoto@example.org",
  incomplete:
    "Travel record. DEL (Delhi) departure 21 November 2027 23:20 IST. BKK (Bangkok) connection 22 November 2027 04:30. Flight to Tokyo pending. Japan return flight not yet booked.",
} as const;
const { provider, model } = modelInfo();
console.log(
  "Testing %s / %s with %d synthetic travel records",
  provider,
  model,
  Object.keys(cases).length,
);

async function read(name: keyof typeof cases) {
  const output = await extractDocument({ text: cases[name] });
  const values = (field: FieldKey) =>
    output.fields.filter((f) => f.key === field).map((f) => f.value);
  return { values, warnings: output.warnings.join(" ") };
}
const night = await read("overnight");
assert.deepEqual(night.values("departure"), ["2026-12-31"]);
assert.deepEqual(night.values("arrival"), []);
assert.deepEqual(night.values("returnDate"), ["2027-01-07"]);
assert.match(night.warnings, /next-day/);
console.log("✓ Next-day marker across New Year needs local date confirmation");

await assert.rejects(
  read("merged hotel vouchers"),
  /each hotel confirmation separately/,
);
console.log("✓ Distinct hotel vouchers cannot be merged into one stay");

const hold = await read("hold");
assert.match(hold.warnings, /25 December 2026 at 11:00 IST/);
assert.deepEqual(hold.values("arrival"), ["2027-01-07"]);
console.log("✓ Explicit expiry visible alongside the provisional reservation");

const mixed = await read("mixed");
assert.deepEqual(mixed.values("returnDate"), ["2027-02-06"]);
assert.deepEqual(mixed.values("draftReturn"), ["2027-02-05"]);
console.log(
  "✓ Separate ticket and draft departures despite next-day return landing",
);

const ambiguous = await read("ambiguous");
assert.deepEqual(ambiguous.values("checkIn"), []);
assert.deepEqual(ambiguous.values("checkOut"), []);
assert.match(ambiguous.warnings, /day, month or year/);
console.log("✓ Ambiguous month/day omitted for manual confirmation");

const range = await read("hotel range");
assert.deepEqual(range.values("checkIn"), ["2027-04-12"]);
assert.deepEqual(range.values("checkOut"), ["2027-04-15"]);
console.log("✓ Hotel range with a shared month and year");

const incomplete = await read("incomplete");
assert.deepEqual(incomplete.values("departure"), ["2027-11-21"]);
assert.deepEqual(incomplete.values("arrival"), []);
assert.deepEqual(incomplete.values("returnDate"), []);
assert.match(incomplete.warnings, /Japan leg/);
console.log("✓ Bangkok connection excluded when the onward ticket is missing");
