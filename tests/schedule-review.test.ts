import { test } from "node:test";
import assert from "node:assert/strict";
import {
  conflictingPlan,
  incompleteContact,
  matchByDate,
  oldHotel,
  withScheduleReviews,
  hotelConfirmed,
  acceptHotel,
  reconcileDates,
} from "../src/lib/schedule-review";
import { staysFor } from "../src/lib/stays";
import { newTrip, makeDays } from "../src/lib/trip";

const facts = {
  arrival: "2027-04-12",
  returnDate: "2027-04-16",
  checkIn: "2027-04-12",
  checkOut: "2027-04-16",
  hotel: "Hotel Dawn, Tokyo",
  contact: "desk@example.org",
};
const make = () => ({
  ...newTrip(),
  facts,
  days: makeDays(facts).map((d) => ({ ...d, activity: "Visit a museum" })),
});

test("separate explicit date labels from natural language and ambiguous numeric dates", () => {
  const row = make().days[1];
  for (const activity of [
    "14 Apr: Train to Kyoto",
    "14 April 2027 | Train to Kyoto",
    "Apr 14, 2027: Train",
    "2027-04-14 Train",
    "13 Apr 2028: Train",
    "04/14/2027 Train",
    "04/09: Train",
    "30 Feb: Train",
  ]) {
    assert.ok(conflictingPlan({ ...row, activity }), activity);
  }
  for (const activity of [
    "13 Apr: Visit Ueno",
    "May I check in at the hotel?",
    "13th April 2027 — Tokyo",
    "2027-04-13: Train",
    "Book tickets for 14 April",
    "13:15 train to Kyoto",
    "Take the 14 Apr train",
  ]) {
    assert.equal(conflictingPlan({ ...row, activity }), undefined, activity);
  }
});

test("matching pasted activities never overwrites duplicate, out-of-range, or ambiguous assignments", () => {
  const { days } = make();
  const line1 = "14 Apr: Train",
    line2 = "13 Apr: Visit Ueno";
  assert.deepEqual(matchByDate([line1, line2], days), [
    "",
    line2,
    line1,
    "",
    "",
  ]);
  for (const lines of [
    [line1, line1],
    [line1, "Visit Ueno"],
    ["11 Apr: Too early"],
    ["12/04: ambiguous"],
  ]) {
    assert.equal(matchByDate(lines, days), undefined);
  }
  assert.equal(matchByDate([line1], [...days, days[2]]), undefined);
});

test("obvious contact fragments get flagged without imposing phone-only contacts", () => {
  for (const s of [
    "+81",
    "＋８１",
    "03 123",
    "desk@maple.",
    "desk@maple",
    "desk@",
    "@maple.test",
  ])
    assert.equal(incompleteContact(s), true, s);
  for (const s of [
    "",
    "Hotel reception",
    "+81 (03) 123-4567",
    "desk+group@maple.test",
    "Host in Tokyo",
  ])
    assert.equal(incompleteContact(s), false, s);
});

test("approval follows the exact lodging conflict and hotel changes flag plans by name", () => {
  const t = make();
  t.days[0].activity = "Train to Hotel Dawn";
  t.days[1].activity = "Walk to Hotel Dawning";
  t.days[2].accommodation = "Another Inn";
  const ok = acceptHotel(t, t.days[2], staysFor(t)[0]);
  assert.ok(hotelConfirmed(ok, t.days[2], facts.hotel));
  assert.equal(
    hotelConfirmed(ok, { ...t.days[2], accommodation: "Other" }, facts.hotel),
    false,
  );
  const changed = withScheduleReviews(ok, {
    ...ok,
    facts: { ...facts, hotel: "Moon Hotel" },
  });
  assert.equal(changed.hotelExceptions?.length, 0);
  assert.equal(oldHotel(changed, t.days[0]), facts.hotel);
  assert.equal(oldHotel(changed, t.days[1]), undefined);
  assert.equal(
    oldHotel(changed, { ...t.days[0], activity: "Train to Moon Hotel" }),
    undefined,
  );
  assert.equal(withScheduleReviews(changed, ok).activityReview?.length, 0);
});

test("shortening a stay previews every removed row and keeps matching custom plans", () => {
  const t = make();
  const last = t.days.at(-1)!;
  last.activity = "Return from Narita";
  t.days[2].contact = "My own contact";
  const next = reconcileDates({
    ...t,
    facts: { ...facts, returnDate: "2027-04-15" },
  });
  assert.deepEqual(next?.removed, [last]);
  assert.equal(next?.days[2].contact, "My own contact");
  assert.equal(t.days.length, 5);
  assert.equal(reconcileDates(t), undefined);
});
