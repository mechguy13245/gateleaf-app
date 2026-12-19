import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { documents } from "../evals/documents";
import { grounding } from "../evals/grounding";
import { workflows } from "../evals/workflows";
import { passed, validateIds } from "../evals/score";
import { score, selectCases } from "../scripts/extended/score";
import { validateExtraction } from "../src/lib/ai/schema";
import type { Extraction, FieldKey } from "../src/lib/types";

test("the extra documents have unique sources, balanced splits and separate IDs from the original suite and reserve", () => {
  const cases = selectCases("offline");
  const reserve: { id: string; text: string }[] = JSON.parse(
    readFileSync("tests/fixtures/travel-reserve.json", "utf8"),
  );
  const sources = [
    ...documents("dev"),
    ...documents("holdout"),
    ...reserve,
    ...cases.map((c) => c.item.document),
  ];
  validateIds([...sources, ...workflows, ...grounding]);
  assert.equal(
    new Set(sources.map((c) => c.text.toLowerCase().replace(/\s+/g, " "))).size,
    sources.length,
  );
  assert.equal(cases.length, 300);
  assert.equal(cases.filter((c) => c.split === "holdout").length, 60);
  assert.deepEqual(
    cases.map((c) => c.item.document.id),
    selectCases("live-all").map((c) => c.item.document.id),
  );
  const live = selectCases("live");
  assert.equal(live.length, 25);
  for (const category of ["flight", "hotel", "schedule", "request", "policy"]) {
    const sample = live.filter((c) => c.item.document.category === category);
    assert.equal(sample.length, 5);
    assert.equal(sample.filter((c) => c.split === "holdout").length, 1);
  }
  for (const format of ["pdf", "png"])
    assert.equal(
      live.filter((c) => c.item.document.format === format).length,
      4,
    );
});

test("scoring rejects the wrong policy conclusion even when every field matches", async () => {
  const expected = selectCases("offline").find(
    (c) => c.item.trip?.policy === "question",
  )!;
  assert.ok(passed(await score(expected)));
  const wrong = structuredClone(expected);
  wrong.item.trip!.policy = "match";
  const scored = await score(wrong);
  assert.deepEqual(
    scored.checks.filter((c) => !c.pass).map((c) => c.name),
    ["confirmed-policy.match"],
  );
});

function read(
  kind: Extraction["kind"],
  text: string,
  rows: [FieldKey, string, string][],
) {
  return validateExtraction(
    {
      kind,
      status: "ok",
      warnings: [],
      days: [],
      fields: rows.map(([key, value, evidence]) => ({
        key,
        value,
        evidence,
        page: 1,
      })),
    },
    { text, pages: [] },
  );
}
test("a broad quote containing two help desks never turns a booking agent into the hotel", () => {
  for (const text of [
    "Travel agency: help@example.org. Hotel reception: desk@example.org",
    "Property email: desk@example.org | Booking site support: help@example.org",
  ]) {
    const result = read("hotel", text, [
      ["contact", "help@example.org", text],
      ["contact", "desk@example.org", text],
    ]);
    assert.deepEqual(
      result.fields.map((f) => f.value),
      ["desk@example.org"],
    );
  }
});
test("separate the organization that issued the receipt from the due date", () => {
  const history = "Issued by the counter on 11 March 2029";
  const request = "Please provide your itinerary by March 18, 2029.";
  for (const evidence of [history, "11 March 2029"]) {
    const result = read("request", history + "\n" + request, [
      ["deadline", "2029-03-11", evidence],
      ["deadline", "2029-03-18", request],
    ]);
    assert.deepEqual(
      result.fields.map((f) => f.value),
      ["2029-03-18"],
    );
  }
});
test("domestic transport can appear on the same day as a real entry into Japan", () => {
  const start = "2030-08-16 | Arrive in Japan and take the train to Tokyo";
  const local = "2030-08-17 | Depart Tokyo for Nagoya by Shinkansen";
  const end = "2030-08-18 | Fly home to India";
  const result = read("schedule", [start, local, end].join("\n"), [
    ["draftArrival", "2030-08-16", start],
    ["draftReturn", "2030-08-17", "2030-08-17"],
    ["draftReturn", "2030-08-18", end],
  ]);
  assert.deepEqual(
    result.fields.map((f) => f.value),
    ["2030-08-16", "2030-08-18"],
  );
  assert.equal(
    result.days[1].activity,
    "Depart Tokyo for Nagoya by Shinkansen",
  );
});
test("en route to Japan and landing in Japan can appear in one booking", () => {
  const hub = "Arrive in Seoul on 12 May 2029 en-route to Nagoya";
  const arrival = "Arrive in Nagoya on 13 May 2029";
  const result = read("flight", hub + "\n" + arrival, [
    ["arrival", "2029-05-12", hub],
    ["arrival", "2029-05-13", arrival],
  ]);
  assert.deepEqual(
    result.fields.map((f) => f.value),
    ["2029-05-13"],
  );
});
test("printed draft crossings survive beside a different confirmed ticket even when the reader only returned the ticket", () => {
  const ticket = "Depart Osaka 30 May 2029";
  const text = [
    "Flight confirmation",
    ticket,
    "Draft itinerary",
    "20 May 2029 | Enter Japan at Narita | reception@example.org | Pine Inn",
    "28 May 2029\tLeave Japan from Haneda",
  ].join("\n");
  const result = read("mixed", text, [["returnDate", "2029-05-30", ticket]]);
  assert.deepEqual(
    result.fields.map((f) => [f.key, f.value, f.evidence]),
    [
      ["returnDate", "2029-05-30", ticket],
      ["draftArrival", "2029-05-20", "20 May 2029 | Enter Japan at Narita"],
      ["draftReturn", "2029-05-28", "28 May 2029\tLeave Japan from Haneda"],
    ],
  );
});
test("recovery skips conflicting, conditional, undated and non-draft boundaries", () => {
  const ticket = "Depart Osaka 30 May 2029";
  for (const itinerary of [
    "Draft itinerary\n28 May 2029 | Leave Japan\n29 May 2029 | Depart Japan",
    "Draft itinerary\n28 May 2029 | Depart Japan if flight confirmed",
    "Draft itinerary\n28 May | Depart Japan",
    "Draft itinerary\n28 May 2029 | Museum\nConfirmed flight\n29 May 2029 | Depart Japan",
    "28 May 2029 | Depart Japan",
  ]) {
    const result = read("mixed", ticket + "\n" + itinerary, [
      ["returnDate", "2029-05-30", ticket],
    ]);
    assert.deepEqual(
      result.fields.map((f) => f.key),
      ["returnDate"],
    );
  }
});

test("reject domestic flights and trains even with Japan in the quoted route", () => {
  const start = "Arrive in Japan 2 April 2027";
  const rail = "Japan Rail Pass: Arrive Kyoto Station by train 4 April 2027";
  const transfer = "Departure train from Kyoto to Osaka, Japan on 4 April 2027";
  const flight = "Domestic flight Tokyo to Sapporo departs 4 April 2027";
  const result = read("schedule", [start, rail, transfer, flight].join("\n"), [
    ["draftArrival", "2027-04-02", start],
    ["draftArrival", "2027-04-04", rail],
    ["draftReturn", "2027-04-04", transfer],
    ["draftReturn", "2027-04-04", flight],
  ]);
  assert.deepEqual(
    result.fields.map((f) => f.value),
    ["2027-04-02"],
  );
});

test("a negated deadline or appointment does not set the due date", () => {
  const actual = "Please send additional documents before 15 April 2027.";
  for (const old of [
    "No deadline was set on 4 April 2027.",
    "Your appointment is scheduled for 4 April 2027. Please supply all papers before entry.",
  ]) {
    const result = read("request", old + "\n" + actual, [
      ["deadline", "2027-04-04", old],
      ["deadline", "2027-04-15", actual],
    ]);
    assert.deepEqual(
      result.fields.map((f) => f.value),
      ["2027-04-15"],
    );
  }
});
