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
import { paginate, sheet, wrap } from "../src/lib/packet/layout";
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
  assert.match(text, /Japan visa itinerary \(Schedule of Stay\)/);
  assert.match(text, /Date\nActivity Plan\nContact\nAccommodation/);
  assert.match(text, /15 Jan 2027\nFriday\nDepart Tokyo/);
  assert.match(text, /12 Jan 2027 \x96 15 Jan 2027 · 4 days in Japan/);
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
  const before = calendar(45);
  const next = structuredClone(before);
  next[25].contact = "0987654321";
  const layout = paginate(next);
  const page = layout.findIndex((rows) => rows.some((r) => r.index === 25));
  assert.ok(layout.length >= 2 && page >= 1);
  assert.deepEqual(changedPages(before, before), []);
  assert.deepEqual(changedPages(before, next), [page + 1]);
  assert.deepEqual(pageDiff(before, next).changedDates, ["2027-01-26"]);
  const pages = await pdfText(await schedulePDF(next));
  assert.equal(pages.length, layout.length);
  assert.match(pages[page], /0987654321/);
  for (const [i, text] of pages.entries()) {
    if (i !== page) assert.doesNotMatch(text, /0987654321/);
    assert.match(text, new RegExp("Page " + (i + 1) + " of " + layout.length));
  }
});

test("changed pagination or draft footers require a fresh print set", () => {
  const before = calendar(45);
  const every = paginate(before).map((_, i) => i + 1);
  const next = structuredClone(before);
  next[3].activity = "An extended activity ".repeat(23);
  assert.deepEqual(
    changedPages(before, next),
    paginate(next).map((_, i) => i + 1),
  );
  assert.equal(pageDiff(before, next).all, true);
  const partial = structuredClone(before);
  partial[15].activity = "";
  assert.deepEqual(changedPages(partial, before), every);
  const longer = calendar(46);
  assert.equal(paginate(longer).length, every.length);
  assert.deepEqual(changedPages(before, longer), [every.length]);
  assert.deepEqual(pageDiff(before, before.slice(1)).changedDates, [
    before[0].date,
  ]);
});

// Concise, definite lines from a fictional 11-day couple's trip.
const itinerary: [string, string, string][] = [
  [
    "Arrive in Tokyo. Settle into central accommodation. Rest and light exploration.",
    "+81 3-5555-0142",
    "Hotel Gracery Shinjuku, Tokyo",
  ],
  [
    "Tokyo — Tsukiji Outer Market, Asakusa, Senso-ji Temple, Hoppy Street",
    "+81 3-5555-0142",
    "Hotel Gracery Shinjuku, Tokyo",
  ],
  [
    "Tokyo — Fuglen, Meiji Shrine, Omotesando, Minami-Aoyama",
    "+81 3-5555-0142",
    "Hotel Gracery Shinjuku, Tokyo",
  ],
  [
    "Tokyo to Kanazawa by Shinkansen — Higashi Chaya",
    "+81 76-555-0199",
    "Kanazawa Machiya Stay",
  ],
  [
    "Kanazawa — Kenroku-en Garden, Nishi Chaya, Kazue-machi, Morihachi",
    "+81 76-555-0199",
    "Kanazawa Machiya Stay",
  ],
  [
    "Kanazawa to Kyoto by Limited Express Thunderbird — Philosopher's Path, Nanzenji Temple, Pontocho",
    "stay@gion-machiya.example",
    "Kyoto Gion Machiya Stay, Kyoto",
  ],
  [
    "Kyoto — Fushimi Inari Taisha, Tofuku-ji, Nishiki Market, Gion",
    "stay@gion-machiya.example",
    "Kyoto Gion Machiya Stay, Kyoto",
  ],
  [
    "Nara — Todai-ji, Nara Park, Kasuga Taisha. Return to Kyoto.",
    "stay@gion-machiya.example",
    "Kyoto Gion Machiya Stay, Kyoto",
  ],
  [
    "Kyoto — Kiyomizu-dera, Maruyama Park, Arashiyama Bamboo Grove",
    "stay@gion-machiya.example",
    "Kyoto Gion Machiya Stay, Kyoto",
  ],
  [
    "Kyoto to Tokyo by Shinkansen — Final walk in Higashiyama.",
    "+81 3-5555-0177",
    "Hotel Haneda Gate, Tokyo",
  ],
  [
    "Check out, travel to Haneda Airport. Depart Japan on AI 307 at 11:25.",
    "",
    "",
  ],
];
function trip(count = itinerary.length) {
  return Array.from({ length: count }, (_, i): Day => {
    const [activity, contact, accommodation] = itinerary[i % itinerary.length];
    return {
      date: new Date(Date.UTC(2027, 3, 3 + i)).toISOString().slice(0, 10),
      activity,
      contact: i === count - 1 ? "" : contact,
      accommodation: i === count - 1 ? "" : accommodation,
    };
  });
}

test("a 10–14 day itinerary of definite lines fits on one page", async () => {
  for (const count of [10, 11, 14]) {
    const days = trip(count);
    assert.equal(paginate(days).length, 1, count + " days");
    assert.equal((await pdfText(await schedulePDF(days))).length, 1);
  }
  // Even pasted paragraphs (the earlier conversion) stay within two pages.
  const paragraphs = trip(11).map((day) => ({
    ...day,
    activity: (day.activity + " ").repeat(4).trim(),
  }));
  assert.ok(paginate(paragraphs).length <= 2);
});

test("consecutive nights at one hotel print once, then Same as above", async () => {
  const days = trip(11);
  const [text] = await pdfText(await schedulePDF(days, true));
  assert.equal(text.match(/Hotel Gracery Shinjuku/g)?.length, 1);
  assert.equal(text.match(/Kyoto Gion Machiya Stay/g)?.length, 1);
  assert.equal(text.match(/\+81 3-5555-0142/g)?.length, 1);
  assert.equal(text.match(/Same as above/g)?.length, 12);
  // The first row on a later page repeats the hotel in full.
  const long = trip(40).map((day) => ({
    ...day,
    contact: "+81 3-5555-0142",
    accommodation: "Hotel Gracery Shinjuku, Tokyo",
  }));
  const layout = paginate(long);
  assert.ok(layout.length > 1);
  for (const rows of layout) {
    assert.equal(rows[0].cells[3].join(" "), "Hotel Gracery Shinjuku, Tokyo");
    assert.equal(rows[0].same, undefined);
    assert.deepEqual(rows[1].same, [true, true]);
    assert.deepEqual(rows[1].cells[2], ["Same as above"]);
  }
});

test("drafts are marked at the top and in the footer; reviewed copies are not", async () => {
  const days = trip(11);
  const [draft] = await pdfText(await schedulePDF(days, true));
  assert.match(draft, /DRAFT · not yet reviewed/);
  assert.match(draft, /DRAFT {2}\/ {2}Review before use/);
  const [reviewed] = await pdfText(await schedulePDF(days, false));
  assert.doesNotMatch(reviewed, /DRAFT/);
  const xml = xmlPart(await scheduleDocx(days, true), "word/document.xml");
  assert.match(xml, /Japan visa itinerary \(Schedule of Stay\)/);
  assert.match(xml, /3 Apr 2027/);
  assert.match(xml, /Saturday/);
  assert.equal(xml.match(/Same as above/g)?.length, 12);
  assert.match(
    xmlPart(await scheduleDocx(days, true), "word/header1.xml"),
    /DRAFT · not yet reviewed/,
  );
  assert.match(
    xmlPart(await scheduleDocx(days, false), "word/footer1.xml"),
    /Page/,
  );
});

test("long addresses break after @ or a dot instead of mid-word", () => {
  const contact = sheet.cols[2] - 2 * sheet.cellPadding;
  assert.deepEqual(wrap("stay@gion-machiya.example", contact, sheet.fontSize), [
    "stay@gion-",
    "machiya.example",
  ]);
  const unbroken = "W".repeat(40);
  assert.equal(wrap(unbroken, contact, sheet.fontSize).join(""), unbroken);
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
