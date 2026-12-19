import { test } from "node:test";
import assert from "node:assert/strict";
import {
  day,
  keptUntil,
  retention,
  retentionReason,
  tripEnd,
} from "../src/lib/retention";
import { newTrip } from "../src/lib/trip";
import type { Trip } from "../src/lib/types";

// GL-042 with synthetic trips. A December save for an April trip must keep
// the trip until after travel, not 30 days after the edit.
const saved = Date.parse("2026-12-20T10:00:00+05:30");
const endOfIndianDay = (iso: string) => Date.parse(iso + "T23:59:59.999+05:30");
function april(): Trip {
  return {
    ...newTrip("April"),
    facts: {
      departure: "2027-04-02",
      arrival: "2027-04-03",
      returnDate: "2027-04-13",
      checkIn: "2027-04-03",
      checkOut: "2027-04-07",
      policyEnd: "2027-06-30",
      deadline: "2027-08-01",
    },
    additionalStays: [
      {
        checkIn: "2027-04-07",
        checkOut: "2027-04-13",
        hotel: "Synthetic Inn",
        contact: "",
        origins: {},
      },
    ],
    days: [
      { date: "2027-04-03", activity: "", contact: "", accommodation: "" },
    ],
  };
}

test("the trip end is the latest travel date, never insurance or a deadline", () => {
  assert.equal(tripEnd(april()), "2027-04-13");
  const longer = april();
  longer.days.push({
    date: "2027-04-15",
    activity: "Extra day",
    contact: "",
    accommodation: "",
  });
  assert.equal(tripEnd(longer), "2027-04-15");
  assert.equal(
    tripEnd({ ...newTrip(), facts: { draftReturn: "2027-05-02" } }),
    "2027-05-02",
  );
  assert.equal(
    tripEnd({
      ...newTrip(),
      facts: { returnDate: "13 April", policyEnd: "2027-04-30" },
    }),
    undefined,
  );
});

test("an April trip saved in December is kept 30 days after it ends", () => {
  const kept = retention(april(), saved);
  assert.deepEqual(kept, {
    expires: endOfIndianDay("2027-05-13"),
    basis: "trip",
  });
  assert.equal(
    new Date(kept.expires).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "Asia/Kolkata",
    }),
    "13 May 2027",
  );
  assert.equal(retentionReason(kept.basis), "30 days after your trip");
});

test("an undated plan is kept 90 days after its last save", () => {
  const plan = { ...newTrip(), planning: { prompt: "Japan in spring" } };
  assert.deepEqual(retention(plan, saved), {
    expires: saved + 90 * day,
    basis: "undated",
  });
  assert.equal(retentionReason("undated"), "90 days after your last change");
});

test("a finished or imminent trip is never kept less than 30 days after a save", () => {
  const past = {
    ...newTrip(),
    facts: { arrival: "2026-11-01", returnDate: "2026-11-10" },
  };
  assert.deepEqual(retention(past, saved), {
    expires: saved + 30 * day,
    basis: "save",
  });
  // A trip ending in two days still gets its full 30 days after travel.
  const soon = {
    ...newTrip(),
    facts: { arrival: "2026-12-21", returnDate: "2026-12-22" },
  };
  const imminent = retention(soon, saved);
  assert.equal(imminent.expires, endOfIndianDay("2027-01-21"));
  assert.ok(imminent.expires >= saved + 30 * day);
});

test("a Keep longer date is never shortened, and a mistyped year is bounded", () => {
  const chosen = endOfIndianDay("2027-12-31");
  assert.deepEqual(retention(april(), saved, chosen), {
    expires: chosen,
    basis: "chosen",
  });
  // An earlier chosen date than the trip rule changes nothing.
  assert.equal(
    retention(april(), saved, saved + 2 * day).expires,
    endOfIndianDay("2027-05-13"),
  );
  const typo = {
    ...newTrip(),
    facts: { arrival: "2207-04-03", returnDate: "2207-04-13" },
  };
  assert.deepEqual(retention(typo, saved), {
    expires: saved + 730 * day,
    basis: "longest",
  });
});

test("kept dates read plainly", () => {
  assert.match(keptUntil(endOfIndianDay("2027-05-13")), /^1[34] May 2027$/);
  assert.equal(retentionReason("chosen"), "the date you chose");
  assert.equal(retentionReason(undefined), undefined);
});
