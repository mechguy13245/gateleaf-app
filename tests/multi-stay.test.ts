import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { prepareDocument } from "../src/lib/ai/media";
import { validateExtraction } from "../src/lib/ai/schema";
import {
  contextualWarnings,
  legacyMultipleStays,
} from "../src/lib/ai/grounding";
import { activeWarnings, needsSeparateStays } from "../src/lib/evidence-review";
import { splitStays, withStays } from "../src/lib/stays";
import { newTrip } from "../src/lib/trip";
import type { Extraction, FieldKey, Source } from "../src/lib/types";

// All bookings, properties and numbers below are fictional.
type Field = Extraction["fields"][number];
const f = (
  key: FieldKey,
  value: string,
  evidence: string,
  stay?: number,
  page = 1,
): Field => ({ key, value, evidence, page, ...(stay ? { stay } : {}) });
function read(
  fields: Field[],
  text: string,
  kind: Extraction["kind"] = "mixed",
  warnings: string[] = [],
) {
  return validateExtraction(
    { kind, status: "ok", fields, days: [], warnings },
    { text, pages: [] },
  );
}
const stays = (result: Extraction) =>
  result.fields
    .filter((field) => field.stay)
    .map((field) => [field.stay, field.key, field.value].join(" "));

const note = [
  "Our flights",
  "AI 306 Delhi (DEL) 2 Apr 2027 21:15 → Tokyo Haneda (HND) 3 Apr 2027 08:40",
  "Return AI 307, Haneda 13 Apr 2027 11:25",
  "",
  "Hotels",
  "Hotel Gracery Shinjuku, Tokyo — check-in 3 Apr 2027, check-out 6 Apr 2027, +81 3-5555-0142",
  "Kyoto Gion Machiya Stay — check-in 11 Apr 2027, check-out 12 Apr 2027, +81 75-555-0199",
].join("\n");
const flights = [
  f("departure", "2027-04-02", "Delhi (DEL) 2 Apr 2027 21:15"),
  f("arrival", "2027-04-03", "Tokyo Haneda (HND) 3 Apr 2027 08:40"),
  f("returnDate", "2027-04-13", "Return AI 307, Haneda 13 Apr 2027 11:25"),
];
const hotels = (numbered = true) => [
  f(
    "hotel",
    "Hotel Gracery Shinjuku",
    "Hotel Gracery Shinjuku, Tokyo",
    numbered ? 1 : undefined,
  ),
  f("checkIn", "2027-04-03", "check-in 3 Apr 2027", numbered ? 1 : undefined),
  f("checkOut", "2027-04-06", "check-out 6 Apr 2027", numbered ? 1 : undefined),
  f("contact", "+81 3-5555-0142", "+81 3-5555-0142", numbered ? 1 : undefined),
  f(
    "hotel",
    "Kyoto Gion Machiya Stay",
    "Kyoto Gion Machiya Stay",
    numbered ? 2 : undefined,
  ),
  f("checkIn", "2027-04-11", "check-in 11 Apr 2027", numbered ? 2 : undefined),
  f(
    "checkOut",
    "2027-04-12",
    "check-out 12 Apr 2027",
    numbered ? 2 : undefined,
  ),
  f("contact", "+81 75-555-0199", "+81 75-555-0199", numbered ? 2 : undefined),
];
const expected = [
  "1 hotel Hotel Gracery Shinjuku",
  "1 checkIn 2027-04-03",
  "1 checkOut 2027-04-06",
  "1 contact +81 3-5555-0142",
  "2 hotel Kyoto Gion Machiya Stay",
  "2 checkIn 2027-04-11",
  "2 checkOut 2027-04-12",
  "2 contact +81 75-555-0199",
];

test("a pasted note with flights and two hotels proposes each stay with its own excerpts", () => {
  for (const numbered of [true, false]) {
    const result = read([...flights, ...hotels(numbered)], note);
    assert.deepEqual(stays(result), expected, "numbered: " + numbered);
    assert.deepEqual(result.fields.slice(0, 3), flights);
    assert.deepEqual(result.warnings, []);
    for (const field of result.fields.filter((x) => x.stay))
      assert.ok(note.includes(field.evidence), field.evidence);
  }
});

test("the text decides which property a date belongs to, not the reader's numbering", () => {
  // The reader swapped the check-ins between the two properties.
  const swapped = hotels().map((field) =>
    field.key === "checkIn" ? { ...field, stay: 3 - field.stay! } : field,
  );
  const result = read([...flights, ...swapped], note);
  assert.deepEqual(
    stays(result),
    expected.filter((line) => !line.includes("checkIn")),
  );
  assert.ok(result.warnings.includes(contextualWarnings.multiple_stays));
});

test("blocks, tables and dates printed before the property name are grouped", () => {
  const blocks = [
    "Hotel Gracery Shinjuku",
    "Check-in: Saturday, 3 April 2027",
    "Check-out: Tuesday, 6 April 2027",
    "",
    "Kyoto Gion Machiya Stay",
    "Check-in: Sunday, 11 April 2027",
    "Check-out: Monday, 12 April 2027",
  ].join("\n");
  const blockFields = [
    f("hotel", "Hotel Gracery Shinjuku", "Hotel Gracery Shinjuku"),
    f("checkIn", "2027-04-03", "Check-in: Saturday, 3 April 2027"),
    f("checkOut", "2027-04-06", "Check-out: Tuesday, 6 April 2027"),
    f("hotel", "Kyoto Gion Machiya Stay", "Kyoto Gion Machiya Stay"),
    f("checkIn", "2027-04-11", "Check-in: Sunday, 11 April 2027"),
    f("checkOut", "2027-04-12", "Check-out: Monday, 12 April 2027"),
  ];
  const dates = expected.filter((line) => !line.includes("contact"));
  assert.deepEqual(stays(read(blockFields, blocks, "hotel")), dates);
  const table = [
    "Property | Check-in | Check-out",
    "Hotel Gracery Shinjuku | 3 Apr 2027 | 6 Apr 2027",
    "Kyoto Gion Machiya Stay | 11 Apr 2027 | 12 Apr 2027",
  ].join("\n");
  const tableFields = [
    f("hotel", "Hotel Gracery Shinjuku", "Hotel Gracery Shinjuku"),
    f("checkIn", "2027-04-03", "3 Apr 2027"),
    f("checkOut", "2027-04-06", "6 Apr 2027"),
    f("hotel", "Kyoto Gion Machiya Stay", "Kyoto Gion Machiya Stay"),
    f("checkIn", "2027-04-11", "11 Apr 2027"),
    f("checkOut", "2027-04-12", "12 Apr 2027"),
  ];
  assert.deepEqual(stays(read(tableFields, table, "hotel")), dates);
  const before = [
    "3–6 April 2027: Hotel Gracery Shinjuku",
    "11–12 April 2027: Kyoto Gion Machiya Stay",
  ].join("\n");
  const beforeFields = [
    f("hotel", "Hotel Gracery Shinjuku", "Hotel Gracery Shinjuku"),
    f("checkIn", "2027-04-03", "3–6 April 2027"),
    f("checkOut", "2027-04-06", "3–6 April 2027"),
    f("hotel", "Kyoto Gion Machiya Stay", "Kyoto Gion Machiya Stay"),
    f("checkIn", "2027-04-11", "11–12 April 2027"),
    f("checkOut", "2027-04-12", "11–12 April 2027"),
  ];
  assert.deepEqual(stays(read(beforeFields, before, "hotel")), dates);
});

test("a shared change-over date needs the reader's numbering to agree with the text", () => {
  const text = [
    "Tokyo Pine Lodge: 3 April 2027 to 6 April 2027",
    "Kyoto Maple Inn: 6 April 2027 to 9 April 2027",
  ].join("\n");
  const fields = (numbered: boolean) => [
    f(
      "hotel",
      "Tokyo Pine Lodge",
      "Tokyo Pine Lodge",
      numbered ? 1 : undefined,
    ),
    f("checkIn", "2027-04-03", "3 April 2027", numbered ? 1 : undefined),
    f("checkOut", "2027-04-06", "6 April 2027", numbered ? 1 : undefined),
    f("hotel", "Kyoto Maple Inn", "Kyoto Maple Inn", numbered ? 2 : undefined),
    f("checkIn", "2027-04-06", "6 April 2027", numbered ? 2 : undefined),
    f("checkOut", "2027-04-09", "9 April 2027", numbered ? 2 : undefined),
  ];
  assert.deepEqual(stays(read(fields(true), text, "hotel")), [
    "1 hotel Tokyo Pine Lodge",
    "1 checkIn 2027-04-03",
    "1 checkOut 2027-04-06",
    "2 hotel Kyoto Maple Inn",
    "2 checkIn 2027-04-06",
    "2 checkOut 2027-04-09",
  ]);
  // Without numbers, "6 April 2027" is printed under both properties.
  const unnumbered = read(fields(false), text, "hotel");
  assert.deepEqual(stays(unnumbered), [
    "1 hotel Tokyo Pine Lodge",
    "1 checkIn 2027-04-03",
    "2 hotel Kyoto Maple Inn",
    "2 checkOut 2027-04-09",
  ]);
  assert.ok(unnumbered.warnings.includes(contextualWarnings.multiple_stays));
});

test("ambiguous or impossible stays are left for the traveler with a reason", () => {
  // Both properties named on one line: which dates belong where is unknown.
  const oneLine =
    "We stay at Tokyo Pine Lodge and then Kyoto Maple Inn, 3–6 and 6–9 April 2027";
  const unclear = read(
    [
      f("hotel", "Tokyo Pine Lodge", "Tokyo Pine Lodge", 1),
      f("hotel", "Kyoto Maple Inn", "Kyoto Maple Inn", 2),
      f("checkIn", "2027-04-03", "3–6 and 6–9 April 2027", 1),
    ],
    oneLine,
    "notes",
  );
  assert.deepEqual(stays(unclear), [
    "1 hotel Tokyo Pine Lodge",
    "2 hotel Kyoto Maple Inn",
  ]);
  assert.ok(unclear.warnings.includes(contextualWarnings.multiple_stays));
  // A checkout before its check-in is not proposed.
  const text = [
    "Tokyo Pine Lodge check-in 6 April 2027 check-out 3 April 2027",
    "Kyoto Maple Inn check-in 6 April 2027 check-out 9 April 2027",
  ].join("\n");
  const reversed = read(
    [
      f("hotel", "Tokyo Pine Lodge", "Tokyo Pine Lodge", 1),
      f("checkIn", "2027-04-06", "check-in 6 April 2027", 1),
      f("checkOut", "2027-04-03", "check-out 3 April 2027", 1),
      f("hotel", "Kyoto Maple Inn", "Kyoto Maple Inn", 2),
      f("checkIn", "2027-04-06", "check-in 6 April 2027", 2),
      f("checkOut", "2027-04-09", "check-out 9 April 2027", 2),
    ],
    text,
    "hotel",
  );
  assert.deepEqual(stays(reversed), [
    "1 hotel Tokyo Pine Lodge",
    "2 hotel Kyoto Maple Inn",
    "2 checkIn 2027-04-06",
    "2 checkOut 2027-04-09",
  ]);
});

test("a reader that flags several stays but returns none still asks for them", () => {
  const result = read(
    [f("arrival", "2027-04-03", "Tokyo Haneda (HND) 3 Apr 2027 08:40")],
    note,
    "mixed",
    ["multiple_stays"],
  );
  assert.deepEqual(
    result.fields.map((field) => field.key),
    ["arrival"],
  );
  assert.ok(result.warnings.includes(contextualWarnings.multiple_stays));
});

test("a single stay keeps its original shape without stay numbers", () => {
  const text =
    "Hotel Gracery Shinjuku. Check-in 3 April 2027. Check-out 6 April 2027.";
  const single = read(
    [
      f("hotel", "Hotel Gracery Shinjuku", "Hotel Gracery Shinjuku", 1),
      f("checkIn", "2027-04-03", "Check-in 3 April 2027", 1),
      f("checkOut", "2027-04-06", "Check-out 6 April 2027", 1),
      f("arrival", "2027-04-03", "Check-in 3 April 2027", 1),
    ],
    text,
    "hotel",
  );
  assert.ok(single.fields.every((field) => field.stay === undefined));
  assert.deepEqual(
    single.fields.map((field) => field.key),
    ["hotel", "checkIn", "checkOut"],
  );
});

test("a two-voucher PDF groups each stay by its own page", async () => {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const pages = [
    ["Tokyo Pine Lodge", "Check-in 3 April 2027", "Check-out 6 April 2027"],
    ["Kyoto Maple Inn", "Check-in 6 April 2027", "Check-out 9 April 2027"],
  ];
  for (const lines of pages) {
    const page = pdf.addPage([420, 200]);
    lines.forEach((line, i) =>
      page.drawText(line, { x: 24, y: 150 - i * 30, size: 14, font }),
    );
  }
  const input = await prepareDocument({
    file: { mime: "application/pdf", bytes: await pdf.save() },
  });
  const result = validateExtraction(
    {
      kind: "hotel",
      status: "ok",
      days: [],
      warnings: [],
      fields: pages.flatMap(([hotel, start, end], i) => [
        f("hotel", hotel, hotel, undefined, i + 1),
        f("checkIn", ["2027-04-03", "2027-04-06"][i], start, undefined, i + 1),
        f("checkOut", ["2027-04-06", "2027-04-09"][i], end, undefined, i + 1),
      ]),
    },
    input,
  );
  assert.deepEqual(stays(result), [
    "1 hotel Tokyo Pine Lodge",
    "1 checkIn 2027-04-03",
    "1 checkOut 2027-04-06",
    "2 hotel Kyoto Maple Inn",
    "2 checkIn 2027-04-06",
    "2 checkOut 2027-04-09",
  ]);
});

test("a screenshot relies on the reader's numbering and otherwise asks for the dates", () => {
  const scan = { text: "", pages: [new Uint8Array([255, 216, 255])] };
  const raw = (numbered: boolean, warnings: string[] = []) =>
    validateExtraction(
      {
        kind: "hotel",
        status: "ok",
        days: [],
        warnings,
        fields: hotels(numbered).map((field) => ({ ...field, page: 1 })),
      },
      scan,
    );
  assert.deepEqual(stays(raw(true)), expected);
  for (const result of [raw(false), raw(true, ["multiple_stays"])]) {
    assert.deepEqual(stays(result), [
      "1 hotel Hotel Gracery Shinjuku",
      "2 hotel Kyoto Gion Machiya Stay",
    ]);
    assert.ok(result.warnings.includes(contextualWarnings.multiple_stays));
  }
});

test("grouped stays become separate editable stays and older saved wording still clears", () => {
  const result = read([...flights, ...hotels()], note);
  const source: Source = {
    ...result,
    id: "pasted",
    name: "Pasted notes",
    addedAt: "2026-12-19",
  };
  const trip = newTrip();
  const list = splitStays(trip, [source]);
  assert.ok(list);
  assert.deepEqual(
    list.map((s) => [s.hotel, s.checkIn, s.checkOut, s.contact]),
    [
      ["Hotel Gracery Shinjuku", "2027-04-03", "2027-04-06", "+81 3-5555-0142"],
      [
        "Kyoto Gion Machiya Stay",
        "2027-04-11",
        "2027-04-12",
        "+81 75-555-0199",
      ],
    ],
  );
  assert.ok(
    list.every((s) => Object.values(s.origins).every((o) => o === "pasted")),
  );
  const legacy: Source = { ...source, warnings: [legacyMultipleStays] };
  assert.ok(needsSeparateStays(legacy));
  const saved = {
    ...trip,
    facts: { arrival: "2027-04-03", returnDate: "2027-04-06" },
    sources: [legacy],
  };
  // Shown with the current advice while a night still lacks a full stay...
  assert.deepEqual(activeWarnings(saved, legacy), [
    contextualWarnings.multiple_stays,
  ]);
  // ...and cleared once every night has a stay with a contact.
  const complete = withStays(saved.facts, {}, [
    list[0],
    { ...list[1], checkIn: "2027-04-06", checkOut: "2027-04-07" },
  ]);
  assert.deepEqual(activeWarnings({ ...saved, ...complete }, legacy), []);
});
