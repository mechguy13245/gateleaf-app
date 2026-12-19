import assert from "node:assert/strict";
import test from "node:test";
import { inflateRawSync } from "node:zlib";
import {
  PDFDocument,
  PDFArray,
  PDFRawStream,
  decodePDFRawStream,
  StandardFonts,
} from "pdf-lib";
import { changedPages, pageDiff } from "../src/lib/rules";
import { schedulePDF, scheduleDocx, reportPDF } from "../src/lib/export";
import { paginate, sheet } from "../src/lib/packet/layout";
import { sample } from "../src/lib/trip";
import type { Day } from "../src/lib/types";

function calendar(count = 30) {
  return Array.from({ length: count }, (_, i): Day => ({
    date: new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10),
    activity: "Walk to the park",
    contact: "0123456789",
    accommodation: "Willow House",
  }));
}

// Decode the WinAnsi text runs we emit, verifying actual PDF content rather
// than just checking a filename, page count or file size.
async function pdfText(data: Uint8Array) {
  const doc = await PDFDocument.load(data);
  return doc.getPages().map((page) => {
    assert.equal(page.getWidth(), 595.28);
    assert.equal(page.getHeight(), 841.89);
    const contents = page.node.Contents();
    assert.ok(contents instanceof PDFArray);
    const stream = contents.lookup(0, PDFRawStream);
    const raw = Buffer.from(decodePDFRawStream(stream).decode()).toString(
      "ascii",
    );
    return [...raw.matchAll(/<([0-9A-Fa-f]+)> Tj/g)]
      .map((m) => Buffer.from(m[1], "hex").toString("latin1"))
      .join("\n");
  });
}

// The Word packer emits an ordinary ZIP of XML parts with local headers.
function xmlPart(bytes: Uint8Array, name: string) {
  const zip = Buffer.from(bytes);
  let i = 0;
  while (zip.readUInt32LE(i) === 0x04034b50) {
    const codec = zip.readUInt16LE(i + 8);
    const size = zip.readUInt32LE(i + 18);
    const length = zip.readUInt16LE(i + 26);
    const start = i + 30 + length + zip.readUInt16LE(i + 28);
    const end = start + size;
    if (zip.toString("utf8", i + 30, i + 30 + length) === name) {
      const part = zip.subarray(start, end);
      return (codec === 8 ? inflateRawSync(part) : part).toString("utf8");
    }
    i = end;
  }
  throw new Error("Word package missing " + name);
}

test("schedule omits source references, task lists and personal fields", async () => {
  const t = sample();
  const [text] = await pdfText(await schedulePDF(t.days));
  assert.match(text, /Schedule of Stay/);
  assert.match(text, /Date\nActivity Plan\nContact\nAccommodation/);
  assert.match(text, /2027-01-15\nDepart Tokyo/);
  assert.doesNotMatch(text, /DRAFT|Paperwork review|Meera|Dev|\.pdf|Gateleaf/);
});

test("incomplete drafts are labeled, with no invented details", async () => {
  const days = calendar(2);
  days[0].contact = "";
  const [text] = await pdfText(await schedulePDF(days));
  assert.match(text, /DRAFT/);
  assert.equal(text.match(/0123456789/g)?.length, 1);
  assert.match(xmlPart(await scheduleDocx(days), "word/footer1.xml"), /DRAFT/);
  await assert.rejects(schedulePDF([]), /Add a day/);
  await assert.rejects(scheduleDocx([]), /Add a day/);
});

test("Unicode Word text survives round-trip without markup injection", async () => {
  const days = calendar(2);
  days[0].activity = "上野公園 <Ueno> & Musée";
  const bytes = await scheduleDocx(days);
  const xml = xmlPart(bytes, "word/document.xml");
  assert.match(xml, /上野公園 &lt;Ueno&gt; &amp; Musée/);
  assert.match(xml, /<w:tbl>/);
  assert.equal(xml.match(/<w:tr>/g)?.length, 3);
  assert.match(xml, /w:w="11906" w:h="16838"/);
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  days[1].activity = "浅草寺 and 京都駅";
  const task = getDocument({
    data: await schedulePDF(days),
    useSystemFonts: false,
    verbosity: 0,
  });
  try {
    const pdf = await task.promise;
    const page = await pdf.getPage(1);
    const content = await page.getTextContent();
    const text = content.items.map((x) => ("str" in x ? x.str : "")).join("");
    assert.match(text, /上野公園/);
    assert.match(text, /浅草寺/);
    assert.match(text, /京都駅/);
  } finally {
    await task.destroy();
  }
  days[1].activity = "🛩";
  await assert.rejects(schedulePDF(days), /editable Word/);
});

test("unsafe hidden characters cannot be published", async () => {
  const days = calendar(2);
  days[1].activity += "\u0000";
  await assert.rejects(scheduleDocx(days), /control characters/);
  await assert.rejects(schedulePDF(days), /control characters/);
});

test("an applicant's private report omits all other applicant records", async () => {
  const t = sample();
  const before = structuredClone(t);
  assert.equal(t.people.length, 2);
  const first = (await pdfText(await reportPDF(t, t.people[0]))).join(" ");
  const second = (await pdfText(await reportPDF(t, t.people[1]))).join(" ");
  assert.match(first, /Meera/);
  assert.doesNotMatch(first, /Dev|Submitted copy/);
  assert.match(second, /Dev/);
  assert.match(second, /Submitted copy/);
  assert.doesNotMatch(second, /Meera|Example of an earlier submission/);
  assert.deepEqual(t, before);
  const outside = { ...t.people[0], id: "other" };
  await assert.rejects(reportPDF(t, outside), /Choose an applicant/);
});

test("unconfirmed scope keeps procedural checklist off the report", async () => {
  const t = { ...sample(), scopeConfirmed: false };
  const text = (await pdfText(await reportPDF(t))).join(" ");
  assert.doesNotMatch(text, /Passport copies|Financial records|Tourism-Visa/);
  assert.match(text, /applicable instructions/);
});

test("diff identifies one affected page when a row is edited", async () => {
  const before = calendar();
  const next = structuredClone(before);
  next[15].contact = "0987654321";
  assert.deepEqual(changedPages(before, before), []);
  assert.deepEqual(changedPages(before, next), [2]);
  assert.deepEqual(pageDiff(before, next).changedDates, ["2027-01-16"]);
  const pages = await pdfText(await schedulePDF(next));
  assert.equal(pages.length, 3);
  assert.match(pages[1], /0987654321/);
  assert.doesNotMatch(pages[0] + pages[2], /0987654321/);
  for (const [i, text] of pages.entries()) {
    assert.match(text, new RegExp("Page " + (i + 1) + " of 3"));
  }
});

test("changed pagination or draft footers require a fresh print set", () => {
  const before = calendar();
  const next = structuredClone(before);
  next[3].activity = "An extended activity ".repeat(23);
  assert.deepEqual(changedPages(before, next), [1, 2, 3]);
  assert.equal(pageDiff(before, next).all, true);
  const partial = structuredClone(before);
  partial[15].activity = "";
  assert.deepEqual(changedPages(partial, before), [1, 2, 3]);
  assert.deepEqual(changedPages(before, calendar(31)), [3]);
  assert.deepEqual(pageDiff(before, before.slice(1)).changedDates, [
    before[0].date,
  ]);
});

test("even long unbroken inputs fit page and column bounds", async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const days = calendar(4);
  for (const [i, text] of ["W", "é", "I", "@"].entries()) {
    days[i].contact = text.repeat(500);
    days[i].activity = text.repeat(500);
    days[i].accommodation = text.repeat(500);
  }
  const layout = paginate(days);
  const pages = await pdfText(await schedulePDF(days));
  assert.equal(pages.length, layout.length);
  for (const rows of layout) {
    const height = rows.reduce((y, r) => y + r.height, sheet.rowStart);
    assert.ok(height <= sheet.height - sheet.bottom);
    for (const row of rows) {
      for (const [i, cell] of row.cells.entries()) {
        for (const line of cell) {
          const actual = font.widthOfTextAtSize(line, sheet.fontSize);
          assert.ok(actual <= sheet.cols[i] - 2 * sheet.cellPadding);
        }
      }
    }
  }
  for (let i = 0; i < days.length; i++) {
    const actual = layout
      .flat()
      .filter((r) => r.index === i)
      .flatMap((r) => r.cells[2])
      .join("");
    assert.equal(actual, days[i].contact);
  }
});
