import type { Day } from "../types";

// A4 portrait, in PDF points. Keep measurements independent of DOM and browser
// fonts so that the issue tracker and the export agree about page numbers.
export const sheet = {
  width: 595.28,
  height: 841.89,
  margin: 36,
  cols: [77, 189, 111, 146],
  titles: ["Date", "Activity Plan", "Contact", "Accommodation"],
  cellPadding: 6,
  fontSize: 9.5,
  lineHeight: 13,
  rowStart: 148,
  bottom: 58,
};

const available = sheet.height - sheet.rowStart - sheet.bottom;
const maxLines = Math.floor(
  (available - 2 * sheet.cellPadding) / sheet.lineHeight,
);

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
    for (const ch of chars) {
      const n = advance(ch);
      if (size + n > max && line) {
        lines.push(line);
        line = "";
        size = 0;
      }
      line += ch;
      size += n;
    }
  }
  return [...lines, line];
}

export type LayoutRow = { index: number; height: number; cells: string[][] };

export function paginate(days: Day[]): LayoutRow[][] {
  if (!days.length) return [];
  const pages: LayoutRow[][] = [[]];
  let used = 0;
  days.forEach((day, index) => {
    const values = dayCells(day);
    const columns = values.map((val, col) =>
      wrap(val, sheet.cols[col] - 2 * sheet.cellPadding, sheet.fontSize),
    );
    const lines = Math.max(...columns.map((col) => col.length));
    // Never drop a line, including in a pasted, unbroken contact string.
    for (let start = 0; start < lines; start += maxLines) {
      const cells = columns.map((col) => col.slice(start, start + maxLines));
      const count = Math.max(...cells.map((cell) => cell.length));
      const height = Math.max(
        44,
        count * sheet.lineHeight + 2 * sheet.cellPadding,
      );
      if (used + height > available) {
        pages.push([]);
        used = 0;
      }
      if (start && columns[0].length === 1) cells[0] = columns[0];
      pages[pages.length - 1].push({ index, height, cells });
      used += height;
    }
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
