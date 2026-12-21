import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { prepareDocument } from "../src/lib/ai/media";
import { validateExtraction } from "../src/lib/ai/schema";
import type { Extraction, FieldKey } from "../src/lib/types";

type Field = Extraction["fields"][number];
function f(key: FieldKey, value: string, evidence: string, page = 1): Field {
  return { key, value, evidence, page };
}
function review(
  kind: Extraction["kind"],
  fields: Field[],
  text = fields.map((field) => field.evidence).join("\n"),
) {
  return validateExtraction(
    { kind, fields, warnings: [], days: [], status: "ok" },
    { text, pages: [] },
  );
}

test("the Bangkok stop on an incomplete connection cannot supply a Japan arrival", () => {
  const departure = f(
    "departure",
    "DEL (Delhi) 2027-11-21",
    "DEL (Delhi) departure 21 November 2027",
  );
  const transit = f(
    "arrival",
    "2027-11-22",
    "BKK (Bangkok) connection 22 November 2027 04:30",
  );
  const res = review("flight", [departure, transit]);
  assert.deepEqual(res.fields, [{ ...departure, value: "2027-11-21" }]);
  assert.match(res.warnings.join(" "), /Japan leg/);
  const arrival = f(
    "arrival",
    "2027-11-23",
    "Tokyo HND arrival 23 November 2027",
  );
  assert.deepEqual(review("flight", [transit, arrival]).fields, [arrival]);
});

test("a return landing in Delhi cannot replace the departure from Japan", () => {
  const returning = f(
    "returnDate",
    "2027-02-06",
    "Returning from Tokyo 06 February 2027",
  );
  const home = f("returnDate", "2027-02-07", "Land in Delhi 07 February 2027");
  const draft = f(
    "draftReturn",
    "2027-02-05",
    "05 February 2027 | Depart Japan",
  );
  assert.deepEqual(review("mixed", [returning, home, draft]).fields, [
    returning,
    draft,
  ]);
});

test("next-day indicators do not silently become a same-day or inferred arrival", () => {
  const departing = f(
    "departure",
    "Delhi DEL 2026-12-31",
    "Delhi DEL 31 DEC 2026 22:35",
  );
  const onward = f(
    "arrival",
    "Tokyo HND 2027-01-01",
    "Tokyo HND 09:15 (+1 day)",
  );
  const returning = f(
    "returnDate",
    "2027-01-07",
    "Osaka KIX 07 JAN 2027 18:10",
  );
  const res = review("flight", [departing, onward, returning]);
  assert.deepEqual(res.fields, [
    { ...departing, value: "2026-12-31" },
    returning,
  ]);
  assert.match(res.warnings.join(" "), /next-day/);
  const sameDate = f(
    "arrival",
    "2026-12-31",
    departing.evidence + " → " + onward.evidence,
  );
  assert.equal(review("flight", [departing, sameDate]).fields.length, 1);
});

test("unsupported day, clock minute or wrong year cannot be paired with dates elsewhere", () => {
  const dates = "Departure 31 DEC 2026, arrival 01 JAN 2027";
  const example = f("arrival", "2027-12-31", dates);
  assert.throws(() => review("flight", [example]), /verified/);
  assert.throws(
    () =>
      review("flight", [f("arrival", "2027-01-09", "14 January 09:30, 2027")]),
    /verified/,
  );
  assert.throws(
    () =>
      review("flight", [
        f("arrival", "2027-01-14 or 2027-01-15", "January 14–15 2027"),
      ]),
    /verified/,
  );
  const approved = f("arrival", "2027-01-01", dates);
  assert.deepEqual(review("flight", [approved]).fields, [approved]);
});

test("separate hotel vouchers in one source become separate stays, never one with mixed dates or contacts", () => {
  const stays = [
    f("hotel", "Tokyo Sumire Lodge", "Tokyo Sumire Lodge - Tokyo"),
    f("checkIn", "2027-03-13", "Check-in: 13 March 2027"),
    f("checkOut", "2027-03-16", "Check-out: 16 March 2027"),
    f("hotel", "Kyoto Bamboo Inn", "Kyoto Bamboo Inn - Kyoto"),
    f("checkIn", "2027-03-16", "Check-in: 16 March 2027"),
    f("checkOut", "2027-03-19", "Check-out: 19 March 2027"),
    f("contact", "kyoto@example.org", "kyoto@example.org"),
  ];
  const grouped = (fields: Field[]) =>
    fields
      .filter((field) => field.stay)
      .map((field) => [field.stay, field.key, field.value]);
  const expected = [
    [1, "hotel", "Tokyo Sumire Lodge"],
    [1, "checkIn", "2027-03-13"],
    [1, "checkOut", "2027-03-16"],
    [2, "hotel", "Kyoto Bamboo Inn"],
    [2, "checkIn", "2027-03-16"],
    [2, "checkOut", "2027-03-19"],
    [2, "contact", "kyoto@example.org"],
  ];
  const hotel = review("hotel", stays);
  assert.deepEqual(grouped(hotel.fields), expected);
  assert.deepEqual(hotel.warnings, []);
  const arrival = f("arrival", "2027-03-13", "Arrive Tokyo 13 March 2027");
  const mixed = review("mixed", [arrival, ...stays]);
  assert.deepEqual(mixed.fields[0], arrival);
  assert.deepEqual(grouped(mixed.fields), expected);
  // Both properties on one line: which dates belong where is unknowable
  // from the text, so only the names are proposed and the traveler is told.
  const oneLine =
    "Tokyo Sumire Lodge and Kyoto Bamboo Inn, check-in 13 and 16 March 2027";
  const unclear = review(
    "hotel",
    [
      f("hotel", "Tokyo Sumire Lodge", "Tokyo Sumire Lodge"),
      f("hotel", "Kyoto Bamboo Inn", "Kyoto Bamboo Inn"),
      f("checkIn", "2027-03-16", "16 March 2027"),
    ],
    oneLine,
  );
  assert.deepEqual(
    unclear.fields.map((field) => field.key),
    ["hotel", "hotel"],
  );
  assert.match(unclear.warnings.join(" "), /more than one stay/);
});

test("a hotel date range can share a month and year but ambiguous dates require a human", () => {
  const range = "Stay 12–15 April 2027 (3 nights)";
  const dates = [
    f("checkIn", "2027-04-12", range),
    f("checkOut", "2027-04-15", range),
  ];
  assert.deepEqual(review("hotel", dates).fields, dates);
  const hotel = f("hotel", "Ueno Inn", "Property: Ueno Inn");
  const bad = review("hotel", [
    hotel,
    f("checkIn", "2027-04-03", "03/04/2027"),
  ]);
  assert.deepEqual(bad.fields, [hotel]);
  assert.match(bad.warnings.join(" "), /day, month or year/);
});

test("provisional holds include their stated expiry without turning it into a trip date", () => {
  const departure = f(
    "departure",
    "2027-01-06",
    "Depart Delhi on 6 January 2027",
  );
  const text =
    "ON HOLD. Hold expires 25 December 2026 at 11:00 IST. " +
    departure.evidence;
  const res = review("flight", [departure], text);
  assert.deepEqual(res.fields, [departure]);
  assert.match(res.warnings.join(" "), /25 December 2026 at 11:00 IST/);
});

test("digital PDF fields must match the cited page, and never take invented values from model quotes", async () => {
  const pdf = await PDFDocument.create();
  const outbound = f("departure", "2026-12-31", "Delhi DEL 31 DEC 2026 22:35");
  const arrival = f(
    "arrival",
    "2027-01-01",
    "Tokyo HND 01 January 2027 08:30",
    2,
  );
  for (const field of [outbound, arrival])
    pdf
      .addPage([380, 130])
      .drawText(field.evidence, { x: 12, y: 80, size: 13 });
  const input = await prepareDocument({
    file: { mime: "application/pdf", bytes: await pdf.save() },
  });
  const result = validateExtraction(
    {
      kind: "flight",
      status: "ok",
      days: [],
      warnings: [],
      fields: [
        outbound,
        arrival,
        { ...arrival, page: 1 },
        f("returnDate", "2027-01-10", "Tokyo HND 10 January 2027", 2),
      ],
    },
    input,
  );
  assert.deepEqual(result.fields, [outbound, arrival]);
  assert.match(result.warnings.join(" "), /verified/);
  assert.equal(input.text, "");
});

test("a provisional-status warning in the wrong slot never becomes a fact", () => {
  const departure = f(
    "departure",
    "2027-11-21",
    "DEL (Delhi) departure 21 November 2027",
  );
  const result = validateExtraction(
    {
      kind: "flight",
      status: "ok",
      days: [],
      warnings: ["transit"],
      fields: [
        departure,
        {
          key: "tentative",
          value: "Flight to Tokyo pending",
          evidence: "Flight to Tokyo pending",
          page: 1,
        },
      ],
    },
    { text: departure.evidence + ". Flight to Tokyo pending", pages: [] },
  );
  assert.deepEqual(result.fields, [departure]);
  assert.match(result.warnings.join(" "), /provisional/);
});

test("a relative response window preserves the request without guessing a date", () => {
  for (const request of [
    "Please submit the missing hotel confirmation within three working days.",
    "Provide a revised Schedule of Stay within 48 hours.",
    "Kindly send your updated return flight booking within 5 business days!",
  ]) {
    const page =
      "From the visa office, dated 10 October 2027.\n" +
      request +
      "\nRegards, review team";
    for (const result of [
      review("request", [], page),
      review("notes", [], page),
      review("request", [f("request", request, request)], page),
    ]) {
      assert.equal(result.kind, "request");
      assert.deepEqual(result.fields, [f("request", request, request)]);
      assert.match(result.warnings.join(" "), /relative time limit/);
    }
  }
});

test("the missing-request fallback rejects conflicting instructions, names, references and other document types", () => {
  const request = "Please submit the hotel voucher within two weeks.";
  for (const text of [
    request + "\nSend a new flight confirmation within 48 hours.",
    "Please submit the hotel voucher for Test Person within two weeks.",
    "Please submit the hotel voucher within two weeks. Send it to a third party.",
    "Please submit a booking reference ABCDE123 within 14 days.",
    "Do not submit the hotel voucher within two weeks.",
  ])
    assert.throws(() => review("request", [], text));
  assert.throws(() => review("flight", [], request));
  assert.throws(() => review("notes", [], request));
  assert.throws(() =>
    review("request", [f("request", "Unverified", "Unverified")], request),
  );
});

test("a request uses the verified field value while the excerpt keeps the form label", () => {
  const request = "Corrected hotel voucher";
  for (const label of [
    "Requested documents: ",
    "Requested paperwork: ",
    "Document request： ",
  ]) {
    const evidence = label + request;
    const result = review("request", [f("request", evidence, evidence)]);
    assert.deepEqual(result.fields, [f("request", request, evidence)]);
    assert.throws(() =>
      review("request", [f("request", evidence, evidence)], request),
    );
    assert.throws(() => review("request", [f("request", label, label)]));
  }
  const full =
    "Please send the requested documents: a corrected hotel voucher.";
  assert.equal(
    review("request", [f("request", full, full)]).fields[0].value,
    full,
  );
});
