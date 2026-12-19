import { printList } from "./print-list";
import type { Day, Trip, Person } from "./types";
import type { PDFPage, PDFFont } from "pdf-lib";
import {
  clean,
  dayCells,
  paginate,
  sheet,
  unsafeText,
  wrap,
} from "./packet/layout";
import {
  checklist,
  confirmedFor,
  daysComplete,
  findings,
  groupBookingReminder,
  pageDiff,
  sources,
} from "./rules";

const { width, height, margin, cols, titles } = sheet;
const contentWidth = cols.reduce((a, b) => a + b);
const title = "Schedule of Stay";
const dateLine = "Year ________     Month ______     Day ______";
const summary =
  "Planned stay in Japan for the applicant and accompanying travelers";
const warning = "DRAFT  /  Review before use";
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

// Only include the four visible schedule columns. Never serialize the parent
// trip, source files, private notes, companion records or auth metadata.
async function paper(documentTitle: string, userText: string) {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  doc.setTitle(documentTitle);
  doc.setProducer("Gateleaf");
  doc.setCreator("Gateleaf");
  const normal = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.07, 0.12, 0.11);
  const dim = rgb(0.24, 0.3, 0.28);
  const ruled = rgb(0.37, 0.42, 0.41);
  const tint = rgb(0.94, 0.96, 0.95);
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
    const runs: { font: PDFFont; text: string }[] = [];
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
      const last = runs.at(-1);
      if (last?.font === face) last.text += ch;
      else runs.push({ font: face, text: ch });
    }
    const length = runs.reduce(
      (n, run) => n + run.font.widthOfTextAtSize(run.text, size),
      0,
    );
    let left =
      x - (align === "right" ? length : align === "center" ? length / 2 : 0);
    for (const run of runs) {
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

  function footer(page: PDFPage, number: number, count: number, note = "") {
    line(page, note, margin, height - 32, 9, bold, dim);
    line(
      page,
      "Page " + number + " of " + count,
      width - margin,
      height - 32,
      9,
      normal,
      dim,
      "right",
    );
  }
  return { doc, normal, bold, ink, dim, ruled, tint, createPage, line, footer };
}

export async function schedulePDF(
  days: Day[],
  draft = false,
): Promise<Uint8Array> {
  requireRows(days);
  const markDraft = draft || !daysComplete(days);
  const { doc, normal, bold, ink, dim, ruled, tint, createPage, line, footer } =
    await paper(title, days.flatMap(dayCells).join(""));
  const layout = paginate(days);
  layout.forEach((rows, index) => {
    const page = createPage();
    line(page, dateLine, width - margin, 46, 10, normal, dim, "right");
    line(page, title, width / 2, 80, 20, bold, ink, "center");
    line(page, summary, margin, 106, 10.5);
    const headerY = sheet.rowStart - 28;
    page.drawRectangle({
      x: margin,
      y: height - sheet.rowStart,
      width: contentWidth,
      height: 28,
      color: tint,
    });

    let x = margin;
    for (const [i, heading] of titles.entries()) {
      line(page, heading, x + sheet.cellPadding, headerY + 18, 10, bold);
      x += cols[i];
    }

    function rule(x: number, y: number, x2: number, y2: number) {
      page.drawLine({
        start: { x, y: height - y },
        end: { x: x2, y: height - y2 },
        color: ruled,
        thickness: 0.55,
      });
    }

    let y = sheet.rowStart;
    rule(margin, headerY, margin + contentWidth, headerY);
    rule(margin, y, margin + contentWidth, y);
    for (const row of rows) {
      x = margin;
      row.cells.forEach((cell, i) => {
        const top = y + sheet.cellPadding + sheet.fontSize;
        for (const [k, text] of cell.entries()) {
          line(
            page,
            text,
            x + sheet.cellPadding,
            top + k * sheet.lineHeight,
            sheet.fontSize,
          );
        }
        x += cols[i];
      });
      y += row.height;
      rule(margin, y, margin + contentWidth, y);
    }
    x = margin;
    rule(x, headerY, x, y);
    for (const w of cols) {
      x += w;
      rule(x, headerY, x, y);
    }
    footer(page, index + 1, layout.length, markDraft ? warning : "");
  });
  return doc.save();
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
    PageNumber,
  } = await import("docx");
  const markDraft = draft || !daysComplete(days);
  function row(cells: string[], header = false) {
    return new TableRow({
      tableHeader: header,
      cantSplit: true,
      children: cells.map(
        (text, i) =>
          new TableCell({
            width: { type: WidthType.DXA, size: cols[i] * 20 },
            shading: header ? { fill: "EDF3F0" } : undefined,
            children: [
              new Paragraph({
                spacing: { before: 30, after: 30 },
                children: [new TextRun({ text, bold: header, size: 20 })],
              }),
            ],
          }),
      ),
    });
  }

  const doc = new Document({
    title,
    creator: "Gateleaf",
    lastModifiedBy: "Gateleaf",
    styles: {
      default: {
        document: { run: { font: "Arial", color: "132A23", size: 21 } },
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
              top: 800,
              bottom: 960,
              footer: 420,
            },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: markDraft ? warning + "       " : "",
                    size: 18,
                    bold: true,
                  }),
                  new TextRun({
                    children: [
                      "Page ",
                      PageNumber.CURRENT,
                      " of ",
                      PageNumber.TOTAL_PAGES,
                    ],
                    size: 18,
                  }),
                ],
              }),
            ],
          }),
        },
        children: [
          new Paragraph({
            text: dateLine,
            alignment: AlignmentType.RIGHT,
            spacing: { after: 300 },
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 260 },
            children: [new TextRun({ text: title, bold: true, size: 36 })],
          }),
          new Paragraph({ text: summary, spacing: { after: 220 } }),
          new Table({
            width: { type: WidthType.DXA, size: contentWidth * 20 },
            margins: { top: 140, bottom: 140, left: 110, right: 110 },
            columnWidths: cols.map((w) => w * 20),
            layout: TableLayoutType.FIXED,
            rows: [row(titles, true), ...days.map((day) => row(dayCells(day)))],
          }),
        ],
      },
    ],
  });
  return new Uint8Array(await Packer.toArrayBuffer(doc));
}

// A private organizer aid, kept separate from the Schedule of Stay. One
// applicant per file, including only the chosen person’s self-reported tasks.
export async function reportPDF(
  trip: Trip,
  person: Person = trip.people[0],
): Promise<Uint8Array> {
  const applicant = trip.people.find((p) => p.id === person.id);
  if (!applicant) throw new Error("Choose an applicant from this trip.");
  const { doc, normal, bold, ink, dim, ruled, createPage, line, footer } =
    await paper(
      "Paperwork review",
      applicant.name + JSON.stringify(findings(trip)),
    );
  let page: PDFPage;
  let y = 0;
  const bottom = height - 62;
  function startPage() {
    page = createPage();
    line(page, "GATELEAF    /    JAPAN", margin, 45, 9, bold, dim);
    line(page, "Paperwork review", margin, 78, 21, bold);
    page.drawLine({
      start: { x: margin, y: height - 93 },
      end: { x: width - margin, y: height - 93 },
      color: ruled,
    });
    y = 116;
  }
  function space(points: number) {
    if (y + points > bottom) startPage();
  }
  function item(heading: string, detail: string) {
    const headings = wrap(heading, contentWidth - 12, 12);
    const lines = wrap(detail, contentWidth, 10);
    space(Math.min(16 * headings.length + 14 * lines.length + 8, bottom - 116));
    for (const text of headings) {
      space(16);
      line(page, text, margin, y, 10.8, bold, ink);
      y += 16;
    }
    for (const text of lines) {
      space(14);
      line(page, text, margin, y, 10, normal, dim);
      y += 14;
    }
    y += 8;
  }
  startPage();
  const label = "Traveler " + (trip.people.indexOf(applicant) + 1);
  const name = clean(applicant.name);
  item(
    name && name !== label ? label + "  /  " + name : label,
    "Personal review notes only. A checked box records your own confirmation. Review the originals and current instructions before filing.",
  );
  if (confirmedFor(trip, applicant)) {
    const tasks = checklist(applicant);
    const done = tasks.filter((task) =>
      applicant.checked.includes(task.id),
    ).length;
    item(
      "Delhi  /  Japan tourism without a guarantor",
      done +
        " of " +
        tasks.length +
        " checked. Checklist source reviewed " +
        sources.checkedOn +
        ". Follow the official instructions for your situation.",
    );
    for (const group of printList(trip, applicant)) {
      item("Print list · " + group.title, group.detail);
    }
    for (const task of tasks) {
      const checked = applicant.checked.includes(task.id);
      item((checked ? "[x]   " : "[  ]   ") + task.title, task.detail);
    }
    if (applicant.student)
      item(
        "For students considering a different visa category",
        "Check the separate university route with VFS. " + sources.students,
      );
    if (trip.people.length > 1)
      item("Shared hotel booking", groupBookingReminder);
    item("Checklist reference", sources.checklist);
  } else {
    item(
      "Confirm the applicable instructions",
      "The Delhi checklist is hidden until the filing circumstances are confirmed. See " +
        sources.embassy,
    );
  }
  const attention = findings(trip).filter(
    (finding) => finding.level !== "match",
  );
  item(
    "Working schedule",
    attention.length
      ? "Check these items before preparing a new copy."
      : "No differences found in the checks performed. This does not establish eligibility or completeness.",
  );
  for (const finding of attention) item(finding.title, finding.detail);

  const filed = trip.filings.filter((f) => f.personId === applicant.id);
  if (filed.length) {
    const diff = pageDiff(filed[filed.length - 1].days, trip.days);
    item(
      "Submitted copy",
      diff.pages.length || diff.all
        ? "The current draft differs from the last recorded submission. Keep the submitted copy and ask the filing office whether a correction is needed."
        : "The working rows match the last recorded submission.",
    );
  }
  if (trip.lastPrint.length) {
    const diff = pageDiff(trip.lastPrint, trip.days);
    item(
      "Compared with your last printed schedule",
      !diff.pageCount
        ? "No working rows are available. Review your saved copy."
        : diff.all
          ? "The page layout changed. Print the full schedule again after reviewing it."
          : diff.pages.length
            ? "Review the updated PDF pages " + diff.pages.join(", ") + "."
            : "No changes to the schedule rows.",
    );
  }
  const pages = doc.getPages();
  pages.forEach((current, i) =>
    footer(
      current,
      i + 1,
      pages.length,
      "PRIVATE  /  Traveler " +
        (trip.people.indexOf(applicant) + 1) +
        "  /  For your records only",
    ),
  );
  return doc.save();
}
