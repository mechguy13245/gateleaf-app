import { validDate } from "../stays";
import type { Day } from "../types";

// The document's name. The VFS New Delhi list calls it "Itinerary in Japan";
// MOFA's form is the "Schedule of Stay", which stays recognisable (GL-049).
export const itineraryTitle = "Japan visa itinerary (Schedule of Stay)";

// A4 portrait, in PDF points. Keep measurements independent of DOM and browser
// fonts so that the issue tracker and the export agree about page numbers.
// The official four columns; a 10–14 day itinerary of one or two definite
// lines per day fits on one or two pages (GL-049).
export const sheet = {
  width: 595.28,
  height: 841.89,
  margin: 36,
  cols: [74, 214, 96, 139],
  titles: ["Date", "Activity Plan", "Contact", "Accommodation"],
  cellPadding: 5,
  fontSize: 9,
  lineHeight: 11.5,
  minLines: 2,
  headerHeight: 22,
  rowStart: 134,
  bottom: 50,
};

const available = sheet.height - sheet.rowStart - sheet.bottom;
const maxLines = Math.floor(
  (available - 2 * sheet.cellPadding) / sheet.lineHeight,
);

export const sameAsAbove = "Same as above";

export function clean(value: string) {
  return value.normalize("NFC").replace(/\s+/gu, " ").trim();
}

export function dayCells(day: Day) {
  return [day.date, day.activity, day.contact, day.accommodation].map(clean);
}

export function unsafeText(text: string) {
  return /[\p{Cc}\p{Cs}\u202A-\u202E\u2066-\u2069\uFFFE\uFFFF]/u.test(
    clean(text),
  );
}

const months = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const weekdays = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

// "3 Apr 2027" over its weekday. The month is spelled, so the order of day
// and month can't be misread. Other values print exactly as entered.
export function dateLines(value: string) {
  const date = clean(value);
  if (!validDate(date)) return null;
  const at = new Date(date + "T00:00:00Z");
  return [
    at.getUTCDate() +
      " " +
      months[at.getUTCMonth()] +
      " " +
      at.getUTCFullYear(),
    weekdays[at.getUTCDay()],
  ];
}

// "3 Apr 2027 – 13 Apr 2027 · 11 days" for consecutive valid dates.
export function stayPeriod(days: Day[]) {
  if (
    !days.length ||
    days.some(
      (day, i) =>
        !validDate(day.date) ||
        (i > 0 &&
          Date.parse(day.date) - Date.parse(days[i - 1].date) !== 86_400_000),
    )
  )
    return "";
  const first = dateLines(days[0].date)![0];
  const last = dateLines(days.at(-1)!.date)![0];
  return (
    (days.length === 1 ? first : first + " – " + last) +
    " · " +
    days.length +
    (days.length === 1 ? " day" : " days") +
    " in Japan"
  );
}

// Each width bounds the corresponding Helvetica glyph, in em. Conservative
// rounding and the extra point of padding absorb kerning across PDF renderers.
function advance(ch: string) {
  if (" .,;:!|'ijlI".includes(ch)) return 0.3;
  if ("-/()[]frt".includes(ch)) return 0.39;
  if (/[A-Za-z0-9]/.test(ch)) {
    if ("MWmw".includes(ch)) return 0.97;
    return ch.toLowerCase() === ch || /[0-9]/.test(ch) ? 0.6 : 0.81;
  }
  return 1.1;
}

export function wrap(text: string, width: number, fontSize: number): string[] {
  const max = (width - 1) / fontSize;
  let line = "";
  let size = 0;
  const lines: string[] = [];
  for (const word of clean(text).split(" ")) {
    const chars = Array.from(word);
    const need = chars.reduce((n, ch) => n + advance(ch), 0);
    if (line && size + advance(" ") + need > max) {
      lines.push(line);
      line = "";
      size = 0;
    }
    if (line) {
      size += advance(" ");
      line += " ";
    }
    // A word longer than the line (an email or web address) breaks after
    // its last "@", ".", "-", "/" or "_" that fits, then anywhere.
    let soft = -1;
    for (const ch of chars) {
      const n = advance(ch);
      while (size + n > max && line) {
        const keep = soft > 0 && soft < line.length ? soft : line.length;
        lines.push(line.slice(0, keep));
        line = line.slice(keep);
        size = Array.from(line).reduce((sum, c) => sum + advance(c), 0);
        soft = -1;
      }
      line += ch;
      size += n;
      if ("@./_-".includes(ch)) soft = line.length;
    }
  }
  return [...lines, line];
}

// same: the contact / accommodation repeats the row above on this page and
// prints as "Same as above". The first row on every page prints in full.
export type LayoutRow = {
  index: number;
  height: number;
  cells: string[][];
  same?: [boolean, boolean];
};

const inner = (col: number) => sheet.cols[col] - 2 * sheet.cellPadding;

function columns(day: Day, same: [boolean, boolean]) {
  const [date, activity, contact, accommodation] = dayCells(day);
  return [
    dateLines(date) ?? wrap(date, inner(0), sheet.fontSize),
    wrap(activity, inner(1), sheet.fontSize),
    same[0] ? [sameAsAbove] : wrap(contact, inner(2), sheet.fontSize),
    same[1] ? [sameAsAbove] : wrap(accommodation, inner(3), sheet.fontSize),
  ];
}

// Never drop a line, including in a pasted, unbroken contact string: a cell
// longer than a page continues on the next one.
function chunks(cells: string[][]) {
  const lines = Math.max(...cells.map((cell) => cell.length));
  const out: { cells: string[][]; height: number }[] = [];
  for (let start = 0; start < lines; start += maxLines) {
    const part = cells.map((cell) => cell.slice(start, start + maxLines));
    // Repeat a short date beside the continued text.
    if (start && cells[0].length <= sheet.minLines) part[0] = cells[0];
    const count = Math.max(sheet.minLines, ...part.map((cell) => cell.length));
    out.push({
      cells: part,
      height: count * sheet.lineHeight + 2 * sheet.cellPadding,
    });
  }
  return out;
}

export function paginate(days: Day[]): LayoutRow[][] {
  if (!days.length) return [];
  const pages: LayoutRow[][] = [[]];
  let used = 0;
  days.forEach((day, index) => {
    const above = index ? dayCells(days[index - 1]) : null;
    const cells = dayCells(day);
    const repeats = (col: 2 | 3, top: boolean): boolean =>
      !top && !!above && !!cells[col] && cells[col] === above[col];
    const place = (top: boolean) => {
      const same: [boolean, boolean] = [repeats(2, top), repeats(3, top)];
      return { same, parts: chunks(columns(day, same)) };
    };
    let row = place(!pages.at(-1)!.length);
    if (used + row.parts[0].height > available && pages.at(-1)!.length) {
      pages.push([]);
      used = 0;
      row = place(true);
    }
    row.parts.forEach((part, k) => {
      if (k && used + part.height > available) {
        pages.push([]);
        used = 0;
      }
      pages.at(-1)!.push({
        index,
        height: part.height,
        cells: part.cells,
        ...(!k && (row.same[0] || row.same[1]) ? { same: row.same } : {}),
      });
      used += part.height;
    });
  });
  return pages;
}

export function compareLayout(
  before: Day[],
  after: Day[],
  footerChanged: boolean,
) {
  const old = paginate(before);
  const next = paginate(after);
  function firstPage(pages: LayoutRow[][], days: Day[]) {
    const result = new Map<string, number>();
    pages.forEach((page, i) =>
      page.forEach((row) => {
        const date = days[row.index].date;
        if (!result.has(date)) result.set(date, i);
      }),
    );
    return result;
  }
  // A moved date or changed page numbering invalidates the printed set.
  // An extra row that fits at the end only affects the final page.
  const original = firstPage(old, before);
  const reflow = [...firstPage(next, after)].some(
    ([date, page]) => original.has(date) && original.get(date) !== page,
  );
  const all = footerChanged || old.length !== next.length || reflow;
  const pages: number[] = [];
  next.forEach((page, i) => {
    if (all || JSON.stringify(page) !== JSON.stringify(old[i]))
      pages.push(i + 1);
  });
  function byDate(days: Day[]) {
    const rows = new Map<string, string>();
    for (const day of days)
      rows.set(
        day.date,
        (rows.get(day.date) ?? "") + JSON.stringify(dayCells(day)),
      );
    return rows;
  }
  const a = byDate(before);
  const b = byDate(after);
  const dates = new Set([...a.keys(), ...b.keys()]);
  const changedDates = [...dates]
    .filter((date) => date && a.get(date) !== b.get(date))
    .sort();
  return { pages, all, changedDates, pageCount: next.length };
}
