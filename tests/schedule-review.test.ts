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
  scheduleFilename,
} from "../src/lib/schedule-review";
import {
  checklistFilename,
  fileAlias,
  fileDateRange,
} from "../src/lib/packet/filenames";
import { staysFor } from "../src/lib/stays";
import {
  daysComplete,
  findings,
  readyForReview,
  reviewField,
} from "../src/lib/rules";
import { applyEvidence, newTrip, makeDays } from "../src/lib/trip";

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

test("a conflicting hotel needs an explicit decision separate from the general review", () => {
  const t = make();
  t.days[1].accommodation = "Hotel Dawn, Osaka";
  t.reviewed = true;
  assert.equal(readyForReview(t), false);
  assert.deepEqual(reviewField(t, "row-hotel"), [1, "accommodation"]);
  const approved = acceptHotel(t, t.days[1], staysFor(t)[0]);
  assert.equal(approved.reviewed, false);
  assert.ok(readyForReview(approved));
  approved.days[1].accommodation = "Hotel Dawn, Nagoya";
  assert.equal(readyForReview(approved), false);
});

test("truncated stays and manually edited dates never produce a complete reviewed schedule", () => {
  const t = make();
  t.days[1].activity = "14 Apr: visit Kyoto";
  assert.equal(daysComplete(t.days), false);
  assert.equal(readyForReview(t), false);
  assert.deepEqual(reviewField(t, "row-activity-date"), [1, "activity"]);
  t.days[1].activity = "13 Apr: visit Kyoto";
  assert.ok(readyForReview(t));
  t.days[0].contact = "desk@maple.";
  assert.deepEqual(reviewField(t, "row-contact-format"), [0, "contact"]);
  assert.equal(daysComplete(t.days), false);
  assert.ok(findings(t).some((f) => f.id === "row-contact-format"));
  t.facts = { ...facts, contact: "+81" };
  t.days[0].contact = "+81";
  assert.ok(findings(t).some((f) => f.id === "contact-format"));
  assert.equal(readyForReview(t), false);
});

test("shortening departure never asks for another hotel on the new departure day", () => {
  const t = make();
  const shorten = applyEvidence(
    t,
    { ...facts, returnDate: "2027-04-15", checkOut: "2027-04-15" },
    {},
    [],
  );
  assert.ok(findings(shorten).some((f) => f.id === "row-dates"));
  assert.ok(!findings(shorten).some((f) => f.id === "row-gaps"));
  const fixed = { ...shorten, days: reconcileDates(shorten)!.days };
  assert.equal(fixed.days.at(-1)?.accommodation, "");
  assert.ok(readyForReview(fixed));
});

test("editing a stay alerts the traveler to the old hotel mentioned in a plan", () => {
  const t = make();
  t.days[1].activity = "Leave bags at Hotel Dawn";
  const edited = applyEvidence(t, { ...facts, hotel: "Moon Hotel" }, {}, []);
  assert.deepEqual(reviewField(edited, "row-activity-hotel"), [1, "activity"]);
  assert.equal(readyForReview(edited), false);
  edited.days[1].activity = "Leave bags at Moon Hotel";
  assert.ok(readyForReview(edited));
});

test("schedule file names distinguish draft, reviewed, and updated copies without including traveler details", () => {
  const t = make();
  const original = scheduleFilename(t.days, false, "pdf");
  assert.match(
    original,
    /^Gateleaf-Japan-visa-itinerary-12-to-16-Apr-2027-[a-z0-9]{7}\.pdf$/,
  );
  assert.match(
    scheduleFilename(t.days, true, "docx"),
    /^Gateleaf-Japan-visa-itinerary-12-to-16-Apr-2027-draft-[a-z0-9]{7}\.docx$/,
  );
  assert.equal(
    original,
    scheduleFilename(structuredClone(t.days), false, "pdf"),
  );
  t.days[0].accommodation = "Apricot Hotel Osaka";
  assert.notEqual(scheduleFilename(t.days, false, "pdf"), original);
  t.days[0].date = "../secret";
  assert.ok(!scheduleFilename(t.days, true, "pdf").includes("secret"));
  assert.match(
    scheduleFilename(t.days, true, "pdf"),
    /^Gateleaf-Japan-visa-itinerary-draft-[a-z0-9]{7}\.pdf$/,
  );
});

test("readable itinerary date ranges cover months, years and single days", () => {
  assert.equal(fileDateRange("2027-04-03", "2027-04-13"), "3-to-13-Apr-2027");
  assert.equal(
    fileDateRange("2027-03-28", "2027-04-06"),
    "28-Mar-to-6-Apr-2027",
  );
  assert.equal(
    fileDateRange("2027-12-28", "2028-01-06"),
    "28-Dec-2027-to-6-Jan-2028",
  );
  assert.equal(fileDateRange("2027-04-03", "2027-04-03"), "3-Apr-2027");
  assert.equal(fileDateRange("2027-04-13", "2027-04-03"), "");
  assert.equal(fileDateRange("2027-02-30", "2027-03-01"), "");
});

test("checklist file names use the sanitized alias and stay distinct", () => {
  const trip = newTrip("Japan", "Ishita");
  trip.people.push(
    { ...trip.people[0], id: "b", name: "Dev!" },
    { ...trip.people[0], id: "c", name: "Dev?" },
    { ...trip.people[0], id: "d", name: "  ../../" },
    { ...trip.people[0], id: "e", name: "Ishita Sharma-Rao 🌸" },
  );
  const [ishita, dev1, dev2, slashes, full] = trip.people;
  assert.equal(checklistFilename(trip, ishita), "Gateleaf-checklist-Ishita.pdf");
  assert.equal(checklistFilename(trip, dev1), "Gateleaf-checklist-Dev-2.pdf");
  assert.equal(checklistFilename(trip, dev2), "Gateleaf-checklist-Dev-3.pdf");
  assert.equal(
    checklistFilename(trip, slashes),
    "Gateleaf-checklist-traveler-04.pdf",
  );
  assert.equal(
    checklistFilename(trip, full),
    "Gateleaf-checklist-Ishita-Sharma-Rao.pdf",
  );
  assert.equal(fileAlias("देव"), "देव");
  assert.equal(fileAlias("a".repeat(80)).length, 40);
  for (const person of trip.people)
    assert.doesNotMatch(checklistFilename(trip, person), /[\\/:*?"<>|\s]/);
});
