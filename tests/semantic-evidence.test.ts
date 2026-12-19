import assert from "node:assert/strict";
import { test } from "node:test";
import {
  contextualNotes,
  contextualWarnings,
  numericOrder,
} from "../src/lib/ai/grounding";
import { prepareDocument } from "../src/lib/ai/media";
import { validateExtraction } from "../src/lib/ai/schema";
import type { Extraction, FieldKey } from "../src/lib/types";

const fact = (key: FieldKey, value: string, evidence: string) => ({
  key,
  value,
  evidence,
  page: 1,
});
function review(
  kind: Extraction["kind"],
  fields: Extraction["fields"],
  text = fields.map((f) => f.evidence).join("\n"),
) {
  return validateExtraction(
    { status: "ok", kind, fields, warnings: [], days: [] },
    { text, pages: [] },
  );
}

test("Japan arrival cannot be established by the onward destination of a connection", () => {
  const outbound = fact(
    "departure",
    "2027-03-22",
    "Depart Chennai for Tokyo on 22 March 2027",
  );
  const transit = fact(
    "arrival",
    "2027-03-23",
    "Arrive Bangkok 23 March 2027, onward flight to Haneda",
  );
  const arrival = fact(
    "arrival",
    "2027-03-24",
    "Arrival Tokyo 24 March 2027 from Bangkok",
  );
  assert.deepEqual(review("flight", [outbound, transit, arrival]).fields, [
    outbound,
    arrival,
  ]);
});

test("Keep flights on the correct side of the border and in the correct direction", () => {
  const outbound = fact(
    "departure",
    "2027-02-13",
    "Depart Delhi to Osaka on 13 February 2027",
  );
  const inbound = fact(
    "arrival",
    "2027-02-14",
    "Arrived Osaka 14 February 2027",
  );
  const back = fact(
    "returnDate",
    "2027-02-21",
    "Depart Kansai for India 21 February 2027",
  );
  const wrong = [
    fact("returnDate", inbound.value, inbound.evidence),
    fact("arrival", back.value, back.evidence),
    fact("departure", back.value, back.evidence),
    fact("returnDate", outbound.value, outbound.evidence),
  ];
  assert.deepEqual(
    review("flight", [outbound, inbound, back, ...wrong]).fields,
    [outbound, inbound, back],
  );
});

test("An ISO hold expiry keeps the printed local time and zone and stays out of the travel dates", () => {
  const outbound = fact(
    "departure",
    "2027-09-21",
    "Depart Chennai 21 September 2027",
  );
  for (const date of [
    "2027-07-08",
    "2027-07-08 21:00 IST",
    "2027-07-08T19:15:30+05:30",
    "2027-07-08T17:30Z",
    "2027-07-08 at 8:30 PM JST",
  ]) {
    const expiry = fact("departure", "2027-07-08", date);
    const result = review(
      "flight",
      [expiry, outbound],
      "Hold expires: " + date + ".\n" + outbound.evidence,
    );
    assert.deepEqual(result.fields, [outbound]);
    assert.ok(
      result.warnings.some((warning) => warning.includes(date)),
      "Preserve the source time and zone for " + date,
    );
  }
});

test("Hotel date labels and contact roles apply even when the quote omits them", () => {
  const text =
    "Check-in: 2 July 2027\nCheck-out: 5 July 2027\nTravel agent support: help@agent.example\nProperty phone: +81 3 0000 0000";
  const start = fact("checkIn", "2027-07-02", "2 July 2027");
  const end = fact("checkOut", "2027-07-05", "Check-out: 5 July 2027");
  const direct = fact(
    "contact",
    "+81 3 0000 0000",
    "Property phone: +81 3 0000 0000",
  );
  const result = review(
    "hotel",
    [
      start,
      end,
      direct,
      fact("checkOut", start.value, start.evidence),
      fact("contact", "help@agent.example", "help@agent.example"),
    ],
    text,
  );
  assert.deepEqual(result.fields, [start, end, direct]);
});

test("A request for a statement is readable, while financial details still block a submission", async () => {
  const request =
    "Bank statement is required for the last 3 months. Please provide before Friday.";
  assert.equal((await prepareDocument({ text: request })).text, request);
  for (const record of [
    "Bank statement for April",
    "Account no: 12345678",
    "Closing balance: 9000",
  ]) {
    await assert.rejects(
      prepareDocument({ text: request + "\n" + record }),
      /redacted/,
    );
  }
});

test("Only a single declared numeric date convention resolves ambiguity", () => {
  for (const [example, expected] of [
    ["All dates are DD/MM/YYYY.", "dmy"],
    ["Check-in (mm/dd/yyyy)", "mdy"],
    ["Date format DD - MM - YYYY", "dmy"],
    ["13/04/2027", undefined],
    ["DD/MM/YYYY or MM/DD/YYYY", undefined],
    ["YYYY-MM-DD", undefined],
  ] as const) {
    const text = example + "\nCheck-in 03/05/2027";
    assert.equal(numericOrder(text), expected, example);
    const notes = new Set<string>();
    contextualNotes(text, [], "hotel", notes);
    assert.equal(
      notes.has(contextualWarnings.ambiguous_date),
      expected === undefined,
      example,
    );
  }
});
