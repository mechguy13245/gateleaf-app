import type { PDFDocument, PDFFont, PDFPage, RGB } from "pdf-lib";
import {
  dayCount,
  estimateRange,
  nightsLabel,
  normalizeSharedPlan,
  planFileName,
  routeLine,
  routeStops,
  sharedPlanSchema,
  tripEstimate,
  type SharedPlan,
} from "./plan-share";

// A designed, provisional plan for sharing with family (GL-051). It renders
// only the shared outline: no summary, assumptions, questions, prompt, brief,
// documents, people or account data. Generated on the traveler's device.
const width = 595.28;
const height = 841.89;
const margin = 48;
const content = width - 2 * margin;
const bottom = height - 58;
const band = 167.8; // public/plan-share/header.jpg at full A4 width
const gutter = 62;

const files = {
  display: "/fonts/plan/Newsreader-Medium.ttf",
  italic: "/fonts/plan/Newsreader-Italic.ttf",
  body: "/fonts/plan/DMSans-Regular.ttf",
  strong: "/fonts/plan/DMSans-SemiBold.ttf",
  symbols: "/fonts/plan/ZenKakuGothicNew-Symbols.ttf",
};
const headerImage = "/plan-share/header.jpg";
const japanese =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303f\uff00-\uffef]/u;

// Same-origin static assets only, as with the schedule PDF's Japanese font.
async function asset(path: string): Promise<Uint8Array> {
  if (typeof window === "undefined") {
    const fs = process.getBuiltinModule("fs");
    return fs.promises.readFile(process.cwd() + "/public" + path);
  }
  const response = await fetch(path, { credentials: "omit" });
  if (!response.ok) throw Error("Plan PDF asset unavailable.");
  return new Uint8Array(await response.arrayBuffer());
}

type Face = { font: PDFFont; has: Set<number> };
type Run = { face: Face; text: string };

class Typesetter {
  missing = false;
  constructor(public fallbacks: Face[]) {}
  runs(text: string, face: Face): Run[] {
    const runs: Run[] = [];
    for (const character of text) {
      const code = character.codePointAt(0)!;
      const chosen = face.has.has(code)
        ? face
        : this.fallbacks.find((candidate) => candidate.has.has(code));
      if (!chosen) {
        this.missing = true;
        continue;
      }
      const last = runs.at(-1);
      if (last?.face === chosen) last.text += character;
      else runs.push({ face: chosen, text: character });
    }
    return runs;
  }
  width(text: string, face: Face, size: number, tracking = 0) {
    return this.runs(text, face).reduce(
      (sum, run) =>
        sum +
        run.face.font.widthOfTextAtSize(run.text, size) +
        tracking * Array.from(run.text).length,
      0,
    );
  }
  wrap(text: string, face: Face, size: number, max: number) {
    const lines: string[] = [];
    let line = "";
    for (const word of text.split(" ").filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word;
      if (this.width(candidate, face, size) <= max) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      line = "";
      // A single word wider than the column breaks between characters.
      for (const character of word) {
        if (line && this.width(line + character, face, size) > max) {
          lines.push(line);
          line = "";
        }
        line += character;
      }
    }
    if (line) lines.push(line);
    return lines.length ? lines : [""];
  }
  fit(text: string, face: Face, size: number, max: number) {
    if (this.width(text, face, size) <= max) return text;
    let cut = Array.from(text);
    while (cut.length && this.width(cut.join("") + "…", face, size) > max)
      cut = cut.slice(0, -1);
    return cut.join("").trimEnd() + "…";
  }
}

type Colors = Record<
  "paper" | "ink" | "body" | "muted" | "rust" | "rule" | "soft" | "green",
  RGB
>;

export type PlanPdf = {
  bytes: Uint8Array;
  fileName: string;
  // True when a character (for example an emoji) has no glyph in the PDF fonts
  // and was left out of the document.
  missingCharacters: boolean;
};

export async function planPdf(input: SharedPlan): Promise<PlanPdf> {
  const plan = normalizeSharedPlan(sharedPlanSchema.parse(input));
  const [{ PDFDocument, rgb, setCharacterSpacing }, { default: fontkit }] =
    await Promise.all([import("pdf-lib"), import("@pdf-lib/fontkit")]);
  const doc: PDFDocument = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(plan.title, { showInWindowTitleBar: true });
  doc.setAuthor("Gateleaf");
  doc.setSubject("Provisional Japan trip ideas. No bookings are confirmed.");
  doc.setKeywords(["Japan", "trip plan", "provisional"]);
  doc.setCreator("Gateleaf");
  doc.setProducer("Gateleaf");
  doc.setLanguage("en-IN");

  const face = async (path: string): Promise<Face> => {
    const font = await doc.embedFont(await asset(path), { subset: true });
    return { font, has: new Set(font.getCharacterSet()) };
  };
  const [[display, italic, body, strong, symbols], image] = await Promise.all([
    Promise.all([
      face(files.display),
      face(files.italic),
      face(files.body),
      face(files.strong),
      face(files.symbols),
    ]),
    asset(headerImage).then((bytes) => doc.embedJpg(bytes)),
  ]);
  const type = new Typesetter([body, display, symbols]);
  const allText = [
    plan.title,
    ...plan.days.flatMap((entry) => [
      entry.place,
      entry.activity,
      entry.base ?? "",
    ]),
    plan.transport ?? "",
    ...(plan.tips ?? []),
  ].join(" ");
  // Load the 2.4 MB Japanese font only for Japanese text.
  if (
    Array.from(allText).some(
      (character) =>
        japanese.test(character) &&
        !type.fallbacks.some((face) => face.has.has(character.codePointAt(0)!)),
    )
  ) {
    const { japaneseFont } = await import("./packet/japanese");
    const font = await japaneseFont(doc);
    type.fallbacks.push({ font, has: new Set(font.getCharacterSet()) });
  }

  const color: Colors = {
    paper: rgb(1, 0.98, 0.945),
    ink: rgb(0.075, 0.243, 0.2),
    body: rgb(0.18, 0.29, 0.25),
    muted: rgb(0.37, 0.45, 0.415),
    rust: rgb(0.678, 0.263, 0.149),
    rule: rgb(0.882, 0.863, 0.792),
    soft: rgb(0.955, 0.933, 0.873),
    green: rgb(0.082, 0.298, 0.239),
  };

  // Layout runs top-down; PDF coordinates start at the bottom.
  function text(
    page: PDFPage,
    value: string,
    x: number,
    baseline: number,
    face: Face,
    size: number,
    fill: RGB,
    {
      tracking = 0,
      align = "left",
    }: { tracking?: number; align?: "left" | "right" } = {},
  ) {
    let left =
      align === "right" ? x - type.width(value, face, size, tracking) : x;
    if (tracking) page.pushOperators(setCharacterSpacing(tracking));
    for (const run of type.runs(value, face)) {
      page.drawText(run.text, {
        x: left,
        y: height - baseline,
        size,
        font: run.face.font,
        color: fill,
      });
      left +=
        run.face.font.widthOfTextAtSize(run.text, size) +
        tracking * Array.from(run.text).length;
    }
    if (tracking) page.pushOperators(setCharacterSpacing(0));
  }
  function eyebrow(page: PDFPage, value: string, x: number, baseline: number) {
    // Tracking stays under ~0.1 em so PDF readers do not hear spaced letters.
    text(page, value.toUpperCase(), x, baseline, strong, 7.5, color.rust, {
      tracking: 0.7,
    });
  }
  function logo(page: PDFPage, x: number, top: number, size: number) {
    const scale = size / 42;
    page.drawSvgPath("M2 22 40 2 28 39 19 26 34 9 15 24Z", {
      x,
      y: height - top,
      scale,
      color: color.ink,
    });
    page.drawSvgPath("M15 28C9 28 6 31 4 38c7 0 11-3 11-10Z", {
      x,
      y: height - top,
      scale,
      color: rgb(0.792, 0.29, 0.141),
    });
  }
  function rule(
    page: PDFPage,
    top: number,
    from = margin,
    to = width - margin,
  ) {
    page.drawLine({
      start: { x: from, y: height - top },
      end: { x: to, y: height - top },
      thickness: 0.6,
      color: color.rule,
    });
  }

  const pages: PDFPage[] = [];
  function addPage(first: boolean) {
    const page = doc.addPage([width, height]);
    page.drawRectangle({ x: 0, y: 0, width, height, color: color.paper });
    if (first) {
      page.drawImage(image, { x: 0, y: height - band, width, height: band });
      logo(page, margin, 30, 17);
      text(page, "Gateleaf", margin + 23, 45, display, 17, color.ink);
    } else {
      logo(page, margin, 30, 11);
      text(page, "Gateleaf", margin + 15, 39.5, display, 11, color.ink);
      text(
        page,
        type.fit(plan.title, body, 7.8, content - 110),
        width - margin,
        39,
        body,
        7.8,
        color.muted,
        { align: "right" },
      );
      rule(page, 50);
    }
    pages.push(page);
    return page;
  }

  let page = addPage(true);
  let y = band + 34;
  let pageTop = 0;
  function room(needed: number) {
    if (y + needed <= bottom) return;
    page = addPage(false);
    y = pageTop = 66;
  }

  // Title block.
  page.drawRectangle({
    x: margin,
    y: height - y + 2.4,
    width: 20,
    height: 1.4,
    color: color.rust,
  });
  eyebrow(
    page,
    `Provisional Japan plan · ${dayCount(plan.days.length)}`,
    margin + 28,
    y,
  );
  y += 12;
  for (const line of type.wrap(plan.title, display, 27, content)) {
    y += 29;
    text(page, line, margin - 1, y, display, 27, color.ink);
  }
  const stops = routeStops(plan.days);
  if (stops.length) {
    y += 5;
    for (const line of type.wrap(routeLine(stops), italic, 13, content)) {
      y += 18;
      text(page, line, margin, y, italic, 13, color.rust);
    }
  }

  // The provisional disclosure is always present and never shrinks.
  const estimate = tripEstimate(plan.days);
  const anyEstimate = plan.days.some((entry) => entry.estimateUsd);
  const noteLead = "Provisional ideas — no bookings are confirmed.";
  const noteBody =
    "Suggestions to discuss and adapt. Check opening times, transport and prices before you book." +
    (anyEstimate
      ? " Rough dollar figures are per person and exclude international flights and hotels."
      : "");
  const noteLines = type.wrap(noteBody, body, 8.6, content - 28);
  const noteHeight = 24 + 12.4 * noteLines.length + 6;
  y += 18;
  page.drawRectangle({
    x: margin,
    y: height - y - noteHeight,
    width: content,
    height: noteHeight,
    color: color.soft,
  });
  page.drawRectangle({
    x: margin,
    y: height - y - noteHeight,
    width: 2.6,
    height: noteHeight,
    color: color.rust,
  });
  text(page, noteLead, margin + 15, y + 17, strong, 9.2, color.ink);
  noteLines.forEach((line, index) =>
    text(page, line, margin + 15, y + 31 + 12.4 * index, body, 8.6, color.body),
  );
  y += noteHeight;

  // Route strip: each overnight base with its number of nights.
  if (stops.length) {
    const perRow = Math.min(stops.length, 5);
    const cell = content / perRow;
    const rows = Math.ceil(stops.length / perRow);
    room(30 + rows * 50);
    y += 28;
    eyebrow(page, "Your route", margin, y);
    for (let row = 0; row < rows; row++) {
      const top = y + 16 + row * 50;
      const slice = stops.slice(row * perRow, row * perRow + perRow);
      slice.forEach((stop, index) => {
        const x = margin + index * cell;
        if (index < slice.length - 1)
          page.drawLine({
            start: { x: x + 9, y: height - top },
            end: { x: x + cell - 3, y: height - top },
            thickness: 0.9,
            color: color.green,
            dashArray: [2.2, 2.2],
          });
        page.drawCircle({
          x: x + 4,
          y: height - top,
          size: 3.6,
          color: color.paper,
          borderColor: color.green,
          borderWidth: 1.3,
        });
        const name = type.wrap(stop.place, strong, 9.4, cell - 10).slice(0, 2);
        name.forEach((line, offset) =>
          text(page, line, x, top + 16 + offset * 11.5, strong, 9.4, color.ink),
        );
        text(
          page,
          nightsLabel(stop.nights),
          x,
          top + 16 + name.length * 11.5,
          body,
          7.8,
          color.muted,
        );
      });
    }
    y += 16 + rows * 50;
  }
  if (estimate) {
    // A stat line: the trip total in the display face, its meaning beside it.
    const amount = estimateRange(estimate);
    const amountWidth = type.width(amount, display, 17);
    const rest = `for these ${dayCount(plan.days.length)}, before international flights and hotels`;
    const beside = type.wrap(rest, body, 8.8, content - amountWidth - 10);
    const lines =
      beside.length === 1 ? beside : type.wrap(rest, body, 8.8, content);
    room(46 + (beside.length === 1 ? 0 : lines.length * 13));
    y += 26;
    eyebrow(page, "Rough spend, per person", margin, y);
    y += 22;
    text(page, amount, margin, y, display, 17, color.ink);
    if (beside.length === 1)
      text(
        page,
        lines[0],
        margin + amountWidth + 10,
        y - 1,
        body,
        8.8,
        color.muted,
      );
    else
      lines.forEach((line) => {
        y += 13;
        text(page, line, margin, y, body, 8.8, color.muted);
      });
  }

  // Day by day: a block stays together on one page.
  room(60);
  y += 30;
  eyebrow(page, "Day by day", margin, y);
  y += 8;
  const column = content - gutter;
  for (const entry of plan.days) {
    const place = type.wrap(entry.place, display, 13.5, column);
    const activity = type.wrap(entry.activity, body, 9.5, column);
    const meta = [
      entry.base ? `Overnight: ${entry.base}` : "",
      entry.estimateUsd
        ? `Rough spend: ${estimateRange(entry.estimateUsd)} per person`
        : "",
    ].filter(Boolean);
    const metaLines = meta.length
      ? type.wrap(meta.join("   ·   "), body, 7.9, column)
      : [];
    const blockHeight =
      13 +
      place.length * 16.5 +
      3 +
      activity.length * 13.6 +
      (metaLines.length ? 5 + metaLines.length * 11 : 0) +
      11;
    room(blockHeight);
    if (y > pageTop + 1) rule(page, y);
    const top = y;
    text(page, "DAY", margin, top + 19, strong, 6.8, color.rust, {
      tracking: 0.62,
    });
    text(page, String(entry.day), margin - 1, top + 43, display, 25, color.ink);
    let line = top + 13;
    for (const value of place) {
      line += 16.5;
      text(page, value, margin + gutter, line - 3, display, 13.5, color.ink);
    }
    line += 3;
    for (const value of activity) {
      line += 13.6;
      text(page, value, margin + gutter, line - 2, body, 9.5, color.body);
    }
    if (metaLines.length) {
      line += 5;
      for (const value of metaLines) {
        line += 11;
        text(page, value, margin + gutter, line - 1, body, 7.9, color.muted);
      }
    }
    y = Math.max(top + blockHeight, top + 56);
  }
  rule(page, y);

  // Transport advice and tips sit in tinted panels after the days.
  function section(title: string, paragraphs: string[], bullets: boolean) {
    const inset = 18;
    const indent = bullets ? 13 : 0;
    const blocks = paragraphs.map((value) =>
      type.wrap(value, body, 9.3, content - 2 * inset - indent),
    );
    const panel =
      inset +
      8 +
      blocks.reduce((sum, lines) => sum + 7 + lines.length * 13.4, 0) +
      16;
    room(22 + panel);
    y += 22;
    page.drawRectangle({
      x: margin,
      y: height - y - panel,
      width: content,
      height: panel,
      color: color.soft,
    });
    eyebrow(page, title, margin + inset, y + inset + 4);
    let line = y + inset + 8;
    for (const lines of blocks) {
      line += 7;
      if (bullets)
        page.drawCircle({
          x: margin + inset + 3,
          y: height - (line + 9.6),
          size: 1.7,
          color: color.rust,
        });
      for (const value of lines) {
        line += 13.4;
        text(page, value, margin + inset + indent, line, body, 9.3, color.body);
      }
    }
    y += panel;
  }
  if (plan.transport) section("Getting around", [plan.transport], false);
  if (plan.tips?.length) section("Good to know", plan.tips, true);

  pages.forEach((sheet, index) => {
    rule(sheet, height - 42);
    text(
      sheet,
      "Provisional ideas, not bookings · Made with Gateleaf",
      margin,
      height - 28,
      body,
      7.4,
      color.muted,
    );
    text(
      sheet,
      `Page ${index + 1} of ${pages.length}`,
      width - margin,
      height - 28,
      body,
      7.4,
      color.muted,
      { align: "right" },
    );
  });

  return {
    bytes: await doc.save(),
    fileName: planFileName(plan.title),
    missingCharacters: type.missing,
  };
}
