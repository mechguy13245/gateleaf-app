import type { Day, Trip, Person } from "./types";
import type { PDFPage, PDFFont } from "pdf-lib";
import {
  dateLines,
  dayCells,
  itineraryTitle,
  paginate,
  sameAsAbove,
  sheet,
  stayPeriod,
  unsafeText,
  wrap,
} from "./packet/layout";
import { checklistReport, sourceFor } from "./packet/checklist";
import { daysComplete, sources } from "./rules";

const { width, height, margin, cols, titles } = sheet;
const contentWidth = cols.reduce((a, b) => a + b);
const title = itineraryTitle;
const dateLine = "Year ________     Month ______     Day ______";
const summary =
  "Planned stay in Japan for the applicant and accompanying travelers";
const warning = "DRAFT  /  Review before use";
const draftTag = "DRAFT · not yet reviewed";
const tooLong = "Check the schedule length before downloading.";
const unsupported =
  "Some characters cannot be printed with this PDF font. Download the editable Word schedule to preserve the original spelling.";

function requireRows(days: Day[]) {
  if (!days.length)
    throw new Error("Add a day to your schedule before downloading.");
  if (days.length > 100) throw new Error(tooLong);
  if (days.some((day) => dayCells(day).some(unsafeText))) {
    throw new Error(
      "Retype any hidden control characters in the schedule before downloading.",
    );
  }
}

// Shared type, header and footer for the itinerary and the private checklist.
// Only the four visible schedule columns are ever serialized into the
// itinerary. Never the parent trip, sources, notes, companions or auth data.
async function paper(documentTitle: string, userText: string) {
  const { PDFDocument, PDFString, StandardFonts, rgb } =
    await import("pdf-lib");
  const doc = await PDFDocument.create();
  doc.setTitle(documentTitle);
  doc.setProducer("Gateleaf");
  doc.setCreator("Gateleaf");
  doc.setLanguage("en");
  const normal = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.07, 0.12, 0.11);
  const dim = rgb(0.29, 0.35, 0.33);
  const ruled = rgb(0.37, 0.42, 0.41);
  const hairline = rgb(0.78, 0.81, 0.8);
  const tint = rgb(0.93, 0.955, 0.945);
  const accent = rgb(0.6, 0.2, 0.1);
  const white = rgb(1, 1, 1);
  const supported = new Set(normal.getCharacterSet());
  let fallback: PDFFont | undefined;
  if (Array.from(userText).some((ch) => !supported.has(ch.codePointAt(0)!))) {
    try {
      const { japaneseFont } = await import("./packet/japanese");
      fallback = await japaneseFont(doc);
    } catch {
      throw Error(
        "Couldn’t load the Japanese PDF font. Retry the download or use the editable Word schedule.",
      );
    }
  }
  const extra = new Set(fallback?.getCharacterSet());
  const createPage = () => doc.addPage([width, height]);

  function runs(text: string, font: PDFFont) {
    const out: { font: PDFFont; text: string }[] = [];
    for (const ch of text) {
      const point = ch.codePointAt(0)!;
      const face = supported.has(point)
        ? font
        : extra.has(point)
          ? fallback
          : undefined;
      if (!face)
        throw new Error(
          documentTitle === title
            ? unsupported
            : "This report contains characters outside the PDF font. Review the checklist and corrections on screen instead.",
        );
      const last = out.at(-1);
      if (last?.font === face) last.text += ch;
      else out.push({ font: face, text: ch });
    }
    return out;
  }
  function measure(text: string, size: number, font: PDFFont = normal) {
    return runs(text, font).reduce(
      (n, run) => n + run.font.widthOfTextAtSize(run.text, size),
      0,
    );
  }

  function line(
    page: PDFPage,
    text: string,
    x: number,
    y: number,
    size: number,
    font: PDFFont = normal,
    color = ink,
    align: "left" | "right" | "center" = "left",
  ) {
    if (!text) return;
    const parts = runs(text, font);
    const length = parts.reduce(
      (n, run) => n + run.font.widthOfTextAtSize(run.text, size),
      0,
    );
    let left =
      x - (align === "right" ? length : align === "center" ? length / 2 : 0);
    for (const run of parts) {
      page.drawText(run.text, {
        x: left,
        y: height - y,
        size,
        color,
        font: run.font,
      });
      left += run.font.widthOfTextAtSize(run.text, size);
    }
  }

  function rule(
    page: PDFPage,
    x: number,
    y: number,
    x2: number,
    y2: number,
    color = ruled,
    thickness = 0.55,
  ) {
    page.drawLine({
      start: { x, y: height - y },
      end: { x: x2, y: height - y2 },
      color,
      thickness,
    });
  }

  // Top line, centered title and one or two centered lines beneath it.
  function header(
    page: PDFPage,
    options: {
      left?: string;
      leftColor?: typeof ink;
      right?: string;
      heading: string;
      lines: string[];
    },
  ) {
    if (options.left)
      line(page, options.left, margin, 34, 8.5, bold, options.leftColor ?? dim);
    if (options.right)
      line(page, options.right, width - margin, 34, 9, normal, dim, "right");
    line(page, options.heading, width / 2, 64, 17, bold, ink, "center");
    options.lines.forEach((text, i) =>
      line(page, text, width / 2, 82 + i * 13, 9.5, normal, dim, "center"),
    );
  }

  function footer(page: PDFPage, number: number, count: number, note = "") {
    rule(page, margin, height - 44, width - margin, height - 44, hairline, 0.5);
    line(page, note, margin, height - 28, 8.5, bold, dim);
    line(
      page,
      "Page " + number + " of " + count,
      width - margin,
      height - 28,
      8.5,
      normal,
      dim,
      "right",
    );
  }

  // A clickable official source in the checklist.
  function link(page: PDFPage, url: string, x: number, y: number, w: number) {
    const annotation = doc.context.register(
      doc.context.obj({
        Type: "Annot",
        Subtype: "Link",
        Rect: [x, height - y - 2.5, x + w, height - y + 8],
        Border: [0, 0, 0],
        A: { Type: "Action", S: "URI", URI: PDFString.of(url) },
      }),
    );
    page.node.addAnnot(annotation);
  }

  return {
    doc,
    normal,
    bold,
    ink,
    dim,
    ruled,
    hairline,
    tint,
    accent,
    white,
    createPage,
    line,
    measure,
    rule,
    header,
    footer,
    link,
  };
}

export async function schedulePDF(
  days: Day[],
  draft = false,
): Promise<Uint8Array> {
  requireRows(days);
  const markDraft = draft || !daysComplete(days);
  const kit = await paper(title, days.flatMap(dayCells).join(""));
  const { line, rule, ink, dim, tint, bold, normal } = kit;
  const layout = paginate(days);
  const period = stayPeriod(days);
  const tableTop = sheet.rowStart - sheet.headerHeight;
  layout.forEach((rows, index) => {
    const page = kit.createPage();
    kit.header(page, {
      left: markDraft ? draftTag : "",
      leftColor: kit.accent,
      right: dateLine,
      heading: title,
      lines: [summary, period].filter(Boolean),
    });
    page.drawRectangle({
      x: margin,
      y: height - sheet.rowStart,
      width: contentWidth,
      height: sheet.headerHeight,
      color: tint,
    });
    let x = margin;
    for (const [i, heading] of titles.entries()) {
      line(page, heading, x + sheet.cellPadding, tableTop + 14.5, 9, bold);
      x += cols[i];
    }

    let y = sheet.rowStart;
    rule(page, margin, tableTop, margin + contentWidth, tableTop);
    rule(page, margin, y, margin + contentWidth, y);
    for (const row of rows) {
      const dated = !!dateLines(days[row.index].date);
      x = margin;
      row.cells.forEach((cell, i) => {
        const top = y + sheet.cellPadding + sheet.fontSize - 0.5;
        for (const [k, text] of cell.entries()) {
          const quiet =
            (i === 0 && dated && k > 0) ||
            (i >= 2 && !!row.same?.[i - 2] && text === sameAsAbove);
          line(
            page,
            text,
            x + sheet.cellPadding,
            top + k * sheet.lineHeight,
            sheet.fontSize,
            normal,
            quiet ? dim : ink,
          );
        }
        x += cols[i];
      });
      y += row.height;
      rule(page, margin, y, margin + contentWidth, y);
    }
    x = margin;
    rule(page, x, tableTop, x, y);
    for (const w of cols) {
      x += w;
      rule(page, x, tableTop, x, y);
    }
    kit.footer(page, index + 1, layout.length, markDraft ? warning : "");
  });
  return kit.doc.save();
}

export async function scheduleDocx(
  days: Day[],
  draft = false,
): Promise<Uint8Array> {
  requireRows(days);
  const {
    Document,
    Packer,
    Paragraph,
    TextRun,
    Table,
    TableRow,
    TableCell,
    AlignmentType,
    TableLayoutType,
    WidthType,
    Footer,
    Header,
    PageNumber,
  } = await import("docx");
  const markDraft = draft || !daysComplete(days);
  const period = stayPeriod(days);
  const quietColor = "4A5954";
  const font = "Arial";
  const text = (
    value: string,
    options: { bold?: boolean; quiet?: boolean } = {},
  ) =>
    new TextRun({
      text: value,
      bold: options.bold,
      size: 18,
      font,
      ...(options.quiet ? { color: quietColor } : {}),
    });
  function cell(
    lines: { text: string; quiet?: boolean }[],
    i: number,
    header = false,
  ) {
    return new TableCell({
      width: { type: WidthType.DXA, size: cols[i] * 20 },
      // Per cell as well as per table: some viewers ignore table defaults.
      margins: { top: 80, bottom: 80, left: 100, right: 100 },
      shading: header ? { fill: "EDF3F0" } : undefined,
      children: lines.map(
        (entry) =>
          new Paragraph({
            spacing: { before: 0, after: 0 },
            children: [text(entry.text, { bold: header, quiet: entry.quiet })],
          }),
      ),
    });
  }
  const rows = days.map((day, index) => {
    const values = dayCells(day);
    const above = index ? dayCells(days[index - 1]) : null;
    const same = (col: number) =>
      !!above && !!values[col] && values[col] === above[col];
    const date = dateLines(values[0]);
    return new TableRow({
      cantSplit: true,
      children: [
        cell(
          date
            ? [{ text: date[0] }, { text: date[1], quiet: true }]
            : [{ text: values[0] }],
          0,
        ),
        cell([{ text: values[1] }], 1),
        cell(
          [same(2) ? { text: sameAsAbove, quiet: true } : { text: values[2] }],
          2,
        ),
        cell(
          [same(3) ? { text: sameAsAbove, quiet: true } : { text: values[3] }],
          3,
        ),
      ],
    });
  });

  const doc = new Document({
    title,
    creator: "Gateleaf",
    lastModifiedBy: "Gateleaf",
    styles: {
      default: {
        document: { run: { font: "Arial", color: "132A23", size: 19 } },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: {
              width: Math.round(width * 20),
              height: Math.round(height * 20),
            },
            margin: {
              left: 720,
              right: 720,
              top: 760,
              bottom: 900,
              header: 360,
              footer: 420,
            },
          },
        },
        headers: markDraft
          ? {
              default: new Header({
                children: [
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: draftTag,
                        bold: true,
                        size: 17,
                        color: "99331A",
                        font,
                      }),
                    ],
                  }),
                ],
              }),
            }
          : undefined,
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: markDraft ? warning + "       " : "",
                    size: 17,
                    bold: true,
                    font,
                  }),
                  new TextRun({
                    children: [
                      "Page ",
                      PageNumber.CURRENT,
                      " of ",
                      PageNumber.TOTAL_PAGES,
                    ],
                    size: 17,
                    font,
                  }),
                ],
              }),
            ],
          }),
        },
        children: [
          new Paragraph({
            alignment: AlignmentType.RIGHT,
            spacing: { after: 200 },
            children: [
              new TextRun({
                text: dateLine,
                size: 18,
                font,
                color: quietColor,
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 100 },
            children: [
              new TextRun({ text: title, bold: true, size: 34, font }),
            ],
          }),
          ...[summary, period].filter(Boolean).map(
            (value, i, all) =>
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { after: i === all.length - 1 ? 220 : 40 },
                children: [
                  new TextRun({
                    text: value,
                    size: 19,
                    color: quietColor,
                    font,
                  }),
                ],
              }),
          ),
          new Table({
            width: { type: WidthType.DXA, size: contentWidth * 20 },
            margins: { top: 90, bottom: 90, left: 100, right: 100 },
            columnWidths: cols.map((w) => w * 20),
            layout: TableLayoutType.FIXED,
            rows: [
              new TableRow({
                tableHeader: true,
                cantSplit: true,
                children: titles.map((heading, i) =>
                  cell([{ text: heading }], i, true),
                ),
              }),
              ...rows,
            ],
          }),
        ],
      },
    ],
  });
  return new Uint8Array(await Packer.toArrayBuffer(doc));
}

function shortUrl(url: string) {
  return url.replace(/^https?:\/\/(?:www\.)?/, "");
}

// A private organizer aid, kept separate from the itinerary. One applicant
// per file, including only the chosen person’s self-reported tasks. Same
// type, header and footer as the itinerary; real check boxes (GL-050).
export async function reportPDF(
  trip: Trip,
  person: Person = trip.people[0],
): Promise<Uint8Array> {
  const report = checklistReport(trip, person);
  const kit = await paper(
    "Japan visa checklist",
    report.name +
      JSON.stringify([report.attention, report.sections, report.notes]),
  );
  const { line, rule, ink, dim, bold, normal, tint, accent, white } = kit;
  const who = report.name ? report.label + " · " + report.name : report.label;
  const top = 116;
  const bottom = height - 62;
  const indent = 19;
  let page: PDFPage;
  let y = 0;
  function startPage() {
    page = kit.createPage();
    kit.header(page, {
      left: "GATELEAF · PRIVATE CHECKLIST",
      right: "Checklist reviewed " + show(sources.checkedOn),
      heading: "Japan visa checklist",
      lines: [
        who,
        report.scoped
          ? "VFS New Delhi · Japan tourism, self-funded, without a guarantor"
          : "Filing circumstances not yet confirmed",
      ],
    });
    rule(page, margin, top - 8, width - margin, top - 8, kit.hairline, 0.6);
    y = top;
  }
  function space(points: number) {
    if (y + points > bottom) startPage();
  }
  function paragraph(
    text: string,
    options: {
      size?: number;
      font?: PDFFont;
      color?: typeof ink;
      x?: number;
    } = {},
  ) {
    const size = options.size ?? 9.5;
    const x = options.x ?? margin;
    const leading = size * 1.38;
    for (const part of wrap(text, contentWidth - (x - margin), size)) {
      space(leading);
      line(
        page,
        part,
        x,
        y + size,
        size,
        options.font ?? normal,
        options.color ?? dim,
      );
      y += leading;
    }
  }
  function band(heading: string, right = "") {
    space(52);
    y += 6;
    page.drawRectangle({
      x: margin,
      y: height - y - 20,
      width: contentWidth,
      height: 20,
      color: tint,
    });
    line(page, heading, margin + 8, y + 13.6, 9.5, bold, ink);
    if (right)
      line(
        page,
        right,
        width - margin - 8,
        y + 13.6,
        8.5,
        normal,
        dim,
        "right",
      );
    y += 28;
  }
  function checkbox(x: number, yTop: number, checked: boolean) {
    const size = 9.5;
    page.drawRectangle({
      x,
      y: height - yTop - size,
      width: size,
      height: size,
      borderColor: ink,
      borderWidth: 0.9,
      ...(checked ? { color: ink } : {}),
    });
    if (checked)
      page.drawSvgPath("M 2.1 4.9 L 4 6.9 L 7.5 2.7", {
        x,
        y: height - yTop,
        borderColor: white,
        borderWidth: 1.4,
      });
  }
  function item(entry: (typeof report.sections)[number]["items"][number]) {
    const titleLines = wrap(entry.title, contentWidth - indent, 10.5);
    const detailLines = wrap(entry.detail, contentWidth - indent, 9);
    const needed = titleLines.length * 14 + detailLines.length * 12.4 + 30;
    space(Math.min(needed, bottom - top));
    checkbox(margin + 1, y + 1.2, entry.checked);
    for (const text of titleLines) {
      line(page, text, margin + indent, y + 9.5, 10.5, bold, ink);
      y += 14;
    }
    for (const text of detailLines) {
      space(12.4);
      line(page, text, margin + indent, y + 8.8, 9, normal, dim);
      y += 12.4;
    }
    if (entry.note) {
      for (const text of wrap(entry.note, contentWidth - indent, 9)) {
        space(12.4);
        line(
          page,
          text,
          margin + indent,
          y + 8.8,
          9,
          bold,
          entry.checked ? dim : accent,
        );
        y += 12.4;
      }
    }
    space(12);
    const label = "Source: " + entry.source.name + " · ";
    const url = shortUrl(entry.source.url);
    const labelWidth = kit.measure(label, 7.5);
    const sourceLines = wrap(label + url, contentWidth - indent, 7.5);
    if (sourceLines.length === 1) {
      line(page, label, margin + indent, y + 8, 7.5, normal, dim);
      line(page, url, margin + indent + labelWidth, y + 8, 7.5, normal, ink);
      kit.link(
        page,
        entry.source.url,
        margin + indent + labelWidth,
        y + 8,
        kit.measure(url, 7.5),
      );
      y += 11;
    } else {
      for (const text of sourceLines) {
        space(11);
        line(page, text, margin + indent, y + 8, 7.5, normal, dim);
        y += 11;
      }
    }
    y += 9;
    rule(
      page,
      margin + indent,
      y - 5,
      width - margin,
      y - 5,
      kit.hairline,
      0.4,
    );
  }
  function note(heading: string, detail: string) {
    const headingLines = wrap(heading, contentWidth, 10);
    space(Math.min(headingLines.length * 14 + 26, bottom - top));
    for (const text of headingLines) {
      line(page, text, margin, y + 9.5, 10, bold, ink);
      y += 14;
    }
    paragraph(detail, { size: 9 });
    y += 7;
  }

  startPage();
  paragraph(
    "Personal review notes only. A checked box records your own confirmation. Review the originals and current instructions before filing.",
    { size: 9 },
  );
  y += 4;
  if (report.scoped) {
    paragraph(
      report.done +
        " of " +
        report.total +
        " checked · Follow the official instructions for your situation.",
      { size: 9.5, font: bold, color: ink },
    );
    for (const section of report.sections) {
      const ready = section.items.filter((i) => i.checked).length;
      band(section.title, ready + " of " + section.items.length + " checked");
      section.items.forEach(item);
    }
    if (report.notes.length) band("Good to know");
    for (const entry of report.notes) note(entry.title, entry.detail);
  } else {
    band("Confirm the applicable instructions");
    paragraph(
      "The Delhi checklist is hidden until the filing circumstances are confirmed. See " +
        sourceFor(sources.embassy).name +
        ": " +
        sources.embassy,
      { size: 9 },
    );
  }
  band("Open checks");
  paragraph(
    report.attention.length
      ? "Check these items before printing a new copy of the itinerary."
      : "No differences found in the checks performed. This does not establish eligibility or completeness.",
    { size: 9 },
  );
  y += 6;
  for (const entry of report.attention) note(entry.title, entry.detail);
  for (const entry of report.records) note(entry.title, entry.detail);

  const pages = kit.doc.getPages();
  pages.forEach((current, i) =>
    kit.footer(
      current,
      i + 1,
      pages.length,
      "PRIVATE  /  " + report.label + "  /  For your records only",
    ),
  );
  return kit.doc.save();
}

function show(iso: string) {
  return dateLines(iso)?.[0] ?? iso;
}
