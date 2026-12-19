import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PDFDocument,
  PDFArray,
  PDFRawStream,
  decodePDFRawStream,
} from "pdf-lib";
import {
  checklist,
  confirmedFor,
  groupBookingReminder,
  sources,
} from "../src/lib/rules";
import { reportPDF } from "../src/lib/export";
import { newTrip, sample } from "../src/lib/trip";
import { tripSchema, type Person } from "../src/lib/types";

const ids = (p: Person) => checklist(p).map((task) => task.id);

async function reportText(data: Uint8Array) {
  const doc = await PDFDocument.load(data);
  return doc
    .getPages()
    .map((page) => {
      const contents = page.node.Contents();
      assert.ok(contents instanceof PDFArray);
      const raw = Buffer.from(
        decodePDFRawStream(contents.lookup(0, PDFRawStream)).decode(),
      ).toString("ascii");
      return [...raw.matchAll(/<([0-9A-Fa-f]+)> Tj/g)]
        .map((m) => Buffer.from(m[1], "hex").toString("latin1"))
        .join(" ");
    })
    .join(" ")
    .replace(/\s+/g, " ");
}

test("legacy scope is the fallback, each applicant can confirm or decline independently", async () => {
  const t = sample();
  const [meera, dev] = t.people;
  assert.equal(confirmedFor(t, dev), true);
  dev.scopeConfirmed = false;
  assert.equal(confirmedFor(t, meera), true);
  assert.equal(confirmedFor(t, dev), false);
  assert.doesNotMatch(
    await reportText(await reportPDF(t, dev)),
    /Passport copies|Tourism-Visa/,
  );
  t.scopeConfirmed = false;
  meera.scopeConfirmed = true;
  assert.match(await reportText(await reportPDF(t, meera)), /Passport copies/);
});

test("new personal choices survive the persisted trip schema and never transfer across applicants", () => {
  const trip = sample();
  trip.people[0] = {
    ...trip.people[0],
    scopeConfirmed: true,
    previousPassport: "no",
    taxReturn: "no",
    student: true,
    explanation: true,
    withDependent: true,
  };
  trip.people[1] = {
    ...trip.people[1],
    previousPassport: "yes",
    taxReturn: "yes",
  };
  const [first, second] = tripSchema.parse(
    JSON.parse(JSON.stringify(trip)),
  ).people;
  for (const id of [
    "bank-statement",
    "student-consent",
    "student-finances",
    "relationship",
    "explanation",
  ]) {
    assert.ok(ids(first).includes(id));
    assert.ok(!ids(second).includes(id));
  }
  for (const id of ["previous", "tax-return"]) {
    assert.ok(!ids(first).includes(id));
    assert.ok(ids(second).includes(id));
  }
  assert.ok(!ids(first).includes("financial"));
  assert.ok(!ids(second).includes("financial"));
  assert.ok(ids(sample().people[0]).includes("financial"));
});

test("printed checklist matches exactly one selected traveler, including progress and optional group reminder", async () => {
  const trip = sample();
  const student = trip.people[0];
  student.taxReturn = "no";
  student.student = true;
  student.previousPassport = "no";
  student.checked = ["bank-statement", "student-consent", "previous"];
  const items = checklist(student);
  const first = await reportText(await reportPDF(trip, student));
  assert.ok(first.includes("Traveler 1 / Meera"));
  assert.ok(first.includes("2 of " + items.length + " checked"));
  for (const item of items) {
    const marker = student.checked.includes(item.id) ? "[x]" : "[ ]";
    assert.ok(first.includes(marker + " " + item.title), item.title);
  }
  assert.ok(first.includes(groupBookingReminder));
  assert.ok(first.includes(sources.students));
  assert.doesNotMatch(first, /Previous passports|Dev|Submitted copy/);
  const second = await reportText(await reportPDF(trip, trip.people[1]));
  assert.match(second, /Traveler 2 \/ Dev/);
  assert.doesNotMatch(
    second,
    /Meera|Student consent|Six months of bank statements/,
  );
});

test("default checklist headings name the traveler only once", async () => {
  const trip = newTrip();
  const text = await reportText(await reportPDF(trip));
  assert.match(text, /Traveler 1 Personal review notes/);
  assert.doesNotMatch(text, /Traveler 1 \/ Traveler 1/);
});
