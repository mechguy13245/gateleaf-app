import assert from "node:assert/strict";
import { test } from "node:test";
import {
  calendarDays,
  completeDateDuration,
  formatTripDates,
  parseTripDates,
} from "../src/lib/planning-dates";
import { planningContextSchema } from "../src/lib/planning";

// A fixed "today" so next-occurrence years are deterministic.
const today = "2026-12-19";
const empty = () => planningContextSchema.parse({});

test("natural exact ranges give inclusive dates and length", () => {
  const cases: [string, string, string, number][] = [
    ["3 to 13 april 2027", "2027-04-03", "2027-04-13", 11],
    ["April 3–13, 2027", "2027-04-03", "2027-04-13", 11],
    ["April 3rd to 13th 2027", "2027-04-03", "2027-04-13", 11],
    ["3rd-13th April", "2027-04-03", "2027-04-13", 11],
    ["28 March to 5 April 2027", "2027-03-28", "2027-04-05", 9],
    ["3/4/2027 – 13/4/2027", "2027-04-03", "2027-04-13", 11],
    ["3.4.27 - 13.4.27", "2027-04-03", "2027-04-13", 11],
    ["2027-04-03 to 2027-04-13", "2027-04-03", "2027-04-13", 11],
    ["from 3 to 13 april 2027", "2027-04-03", "2027-04-13", 11],
    ["between 3 and 13 April", "2027-04-03", "2027-04-13", 11],
    ["Sat 3 April – Tue 13 April 2027", "2027-04-03", "2027-04-13", 11],
    ["1 to 1 may 2027", "2027-05-01", "2027-05-01", 1],
  ];
  for (const [text, start, end, days] of cases) {
    assert.deepEqual(parseTripDates(text, today), { start, end, days }, text);
    assert.equal(calendarDays(text, today), days, text);
  }
});

test("a missing year means the next occurrence, including across New Year", () => {
  assert.deepEqual(parseTripDates("3rd-13th April", today), {
    start: "2027-04-03",
    end: "2027-04-13",
    days: 11,
  });
  assert.deepEqual(parseTripDates("28 Dec to 5 Jan", today), {
    start: "2026-12-28",
    end: "2027-01-05",
    days: 9,
  });
  assert.deepEqual(parseTripDates("28 Dec to 5 Jan 2027", today), {
    start: "2026-12-28",
    end: "2027-01-05",
    days: 9,
  });
  // Today's date still counts as this year's occurrence.
  assert.equal(parseTripDates("19 to 21 december", today)?.start, "2026-12-19");
  assert.equal(parseTripDates("1 to 3 december", today)?.start, "2027-12-01");
});

test("ambiguous, partial or approximate dates are never guessed", () => {
  for (const text of [
    "april",
    "April 2027",
    "3 april",
    "3 to 13",
    "early april",
    "mid-April 2027",
    "around 3 to 13 april",
    "3-13 april or 10-20 may",
    "maybe 3 to 13 april",
    "next week",
    // Valid only in month/day order, so not read as Indian day/month.
    "4/13/2027 - 4/20/2027",
    "3 to 31 april 2027",
    // A reversed range with a shared month is a typo, not a year-long trip.
    "10 to 2 april 2027",
    "13 april 2027 to 3 april 2027",
    "Flexible",
    "Not sure yet",
    "",
  ])
    assert.equal(parseTripDates(text, today), null, text);
});

test("dates fill a missing length; an explicit length always wins and limits stay", () => {
  assert.equal(
    completeDateDuration({ ...empty(), timing: "3 to 13 april 2027" }, today)
      .duration,
    "11 days",
  );
  assert.equal(
    completeDateDuration(
      { ...empty(), timing: "3 to 13 april 2027", duration: "10 days" },
      today,
    ).duration,
    "10 days",
  );
  // A brief that copied the range into both fields is still a date length.
  assert.equal(
    completeDateDuration(
      { ...empty(), timing: "3 to 13 april 2027", duration: "3 to 13 april 2027" },
      today,
    ).duration,
    "11 days",
  );
  // A 40-day trip keeps its full length; the draft limit is applied elsewhere.
  assert.equal(
    completeDateDuration({ ...empty(), timing: "1 april to 10 may 2027" }, today)
      .duration,
    "40 days",
  );
  // More than 365 days is not a usable length; ask instead.
  assert.equal(
    completeDateDuration({ ...empty(), timing: "2027-01-01 to 2028-06-01" }, today)
      .duration,
    "",
  );
  assert.equal(
    completeDateDuration({ ...empty(), timing: "april" }, today).duration,
    "",
  );
});

test("short labels read like a person wrote them", () => {
  assert.equal(formatTripDates({ start: "2027-04-03", end: "2027-04-13" }), "3–13 Apr 2027");
  assert.equal(formatTripDates({ start: "2027-03-28", end: "2027-04-05" }), "28 Mar – 5 Apr 2027");
  assert.equal(
    formatTripDates({ start: "2026-12-28", end: "2027-01-05" }),
    "28 Dec 2026 – 5 Jan 2027",
  );
  assert.equal(formatTripDates({ start: "2027-05-01", end: "2027-05-01" }), "1 May 2027");
});

test("parenthetical alternatives and uncertainty leave the duration open", () => {
  for (const timing of ["3–13 April 2027 (tentative)", "3–13 April 2027 (or May)"]) {
    assert.equal(parseTripDates(timing, today), null);
    assert.equal(completeDateDuration({ ...empty(), timing }, today).duration, "");
    assert.equal(completeDateDuration({ ...empty(), timing, duration: "9 days" }, today).duration, "9 days");
  }
});
