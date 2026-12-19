import { test } from "node:test";
import assert from "node:assert/strict";
import { validateExtraction } from "../src/lib/ai/schema";
import { alignRows, labeledHotelDates } from "../src/lib/ai/rows";

test("a dated booking email cannot supply a missing arrival year", () => {
  const source =
    "Receipt dated 12 September 2027. Hotel: Lima Lodge. Check-in 25 March.";
  const result = validateExtraction(
    {
      status: "ok",
      kind: "hotel",
      days: [],
      warnings: [],
      fields: [
        {
          key: "hotel",
          value: "Lima Lodge",
          evidence: "Hotel: Lima Lodge",
          page: 1,
        },
        {
          key: "checkIn",
          value: "2027-03-25",
          evidence: "Check-in 25 March",
          page: 1,
        },
      ],
    },
    { text: source, pages: [] },
  );
  assert.deepEqual(
    result.fields.map((f) => f.key),
    ["hotel"],
  );
});
test("numeric hotel dates need a single explicit template, not a guess", () => {
  const stays = "Check in 06/04/2029\nCheck out 06/07/2029";
  assert.deepEqual(labeledHotelDates(stays), []);
  assert.deepEqual(
    labeledHotelDates("MM/DD/YYYY\n" + stays).map((f) => f.value),
    ["2029-06-04", "2029-06-07"],
  );
  assert.deepEqual(
    labeledHotelDates("DD/MM/YYYY\n" + stays).map((f) => f.value),
    ["2029-04-06", "2029-07-06"],
  );
  assert.deepEqual(labeledHotelDates("DD/MM/YYYY or MM/DD/YYYY\n" + stays), []);
  assert.deepEqual(labeledHotelDates("DD/MM/YYYY Check-in 30/02/2027"), []);
});
test("a draft following ticket details preserves actual dated lines without filling gaps", () => {
  const text =
    "13 May 2028 | Depart Delhi\nDraft itinerary\n14 May 2028 | Land in Osaka\nMay 16, 2028 | Kyoto by rail";
  const rows = alignRows(text, "mixed", [], new Set());
  assert.deepEqual(
    rows.map((r) => [r.date, r.activity]),
    [
      ["2028-05-14", "Land in Osaka"],
      ["2028-05-16", "Kyoto by rail"],
    ],
  );
  assert.deepEqual(alignRows(text, "flight", [], new Set()), []);
});
test("never lift a real activity or telephone from an unrelated row", () => {
  const text =
    "Schedule of Stay\n2027-03-07 | Market | Example Inn | desk@example.org\n2027-03-08 | Castle | Next Inn | next@example.org";
  const rows = alignRows(
    text,
    "schedule",
    [
      {
        date: "2027-03-07",
        activity: "Castle",
        contact: "next@example.org",
        accommodation: "Next Inn",
      },
    ],
    new Set(),
  );
  assert.equal(rows[0].activity, "Market");
  assert.equal(rows[0].contact, "");
  assert.equal(rows[0].accommodation, "");
});

test("selected activities give no implicit entry or exit dates, even if input is a digital PDF", () => {
  const lines = [
    "Schedule of Stay",
    "7 May 2028 | Visit Nara",
    "10 May 2028 | Walk by the river",
  ];
  const dates = ["2028-05-07", "2028-05-10"];
  const parsed = validateExtraction(
    {
      status: "ok",
      kind: "schedule",
      warnings: [],
      fields: ["draftArrival", "draftReturn"].map((key, i) => ({
        key,
        value: dates[i],
        evidence: lines[i + 1],
        page: 1,
      })),
      days: dates.map((date, i) => ({
        date,
        activity: lines[i + 1].split(" | ")[1],
        accommodation: "",
        contact: "",
      })),
    },
    { text: "", pages: [new Uint8Array()], pageTexts: [lines.join("\n")] },
  );
  assert.deepEqual(parsed.fields, []);
  assert.equal(parsed.days.length, 2);
  assert.ok(parsed.warnings.length);
});
test("an earlier appointment and the real response deadline stay separate", () => {
  const lines = [
    "Appointment on 19 July 2029",
    "Please provide updated travel documents by 24 July 2029.",
  ];
  const result = validateExtraction(
    {
      status: "ok",
      kind: "request",
      warnings: [],
      days: [],
      fields: ["2029-07-19", "2029-07-24"].map((value, i) => ({
        key: "deadline",
        value,
        evidence: lines[i],
        page: 1,
      })),
    },
    { text: lines.join("\n"), pages: [] },
  );
  assert.deepEqual(
    result.fields.map((f) => f.value),
    ["2029-07-24"],
  );
});
