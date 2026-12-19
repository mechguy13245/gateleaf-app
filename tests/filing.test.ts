import assert from "node:assert/strict";
import { test } from "node:test";
import { applyEvidence, sample, person, uid } from "../src/lib/trip";
import {
  changedFields,
  dateDifferences,
  deadlineLabel,
  prepareReply,
  basisSignature,
  responseBasis,
  saveReply,
  replyFor,
} from "../src/lib/filing";

test("family detects the exact filed vs booked departure even before changing the working copy", () => {
  const trip = sample();
  const filed = trip.filings[0];
  trip.days = structuredClone(filed.days);
  const missing = trip.people[0];
  const actual = "2027-01-15";
  const family = {
    ...trip,
    people: [missing, trip.people[1], person("A"), person("B"), person("C")],
  };
  const before = structuredClone(filed);
  assert.deepEqual(dateDifferences(family, filed), [
    { field: "Departure", filed: "2027-01-14", now: actual, edge: "ends" },
  ]);
  const reply = prepareReply(family, filed);
  assert.match(reply, /ends on 14 Jan 2027/);
  assert.match(reply, /departure date in Japan is 15 Jan 2027/);
  assert.doesNotMatch(reply, /Dev|Meera|Mori House|earlier submission|\+81/);
  assert.deepEqual(filed, before);
});
test("a hotel correction and an inserted day do not implicate other entries", () => {
  const before = sample().days;
  const next = structuredClone(before);
  next[1].accommodation = "Example Kyoto Inn";
  const removals = changedFields(before, next);
  assert.deepEqual(removals, [
    {
      field: "Accommodation",
      date: before[1].date,
      before: before[1].accommodation,
      after: "Example Kyoto Inn",
    },
  ]);
  next.unshift({ ...before[0], date: "2027-01-11" });
  const withInsert = changedFields(before, next);
  assert.equal(withInsert.length, 2);
  assert.equal(withInsert[0].before, "No row");
  assert.equal(withInsert[0].date, "2027-01-11");
  assert.deepEqual(withInsert[1], removals[0]);
});
test("an inquiry without a recorded submission never claims a document was submitted", () => {
  const trip = sample();
  assert.doesNotMatch(prepareReply(trip), /submitted/i);
  trip.facts.request = "Send the updated itinerary only.";
  assert.match(prepareReply(trip), /updated itinerary only/);
  assert.doesNotMatch(prepareReply(trip), /submitted|attach/i);
});
test("day boundaries use local calendar days, with no fabricated deadline", () => {
  assert.equal(deadlineLabel("2028-03-01", "2028-02-28"), "2 days left");
  assert.equal(deadlineLabel("2028-03-01", "2028-02-29"), "Due tomorrow");
  assert.equal(deadlineLabel("2028-03-01", "2028-03-01"), "Due today");
  assert.match(deadlineLabel("2028-03-01", "2028-03-02"), /Date passed/);
  assert.match(deadlineLabel("2027-02-29", "2027-01-01"), /Check the date/);
});
test("saved replies bind to applicant, version, dates, schedule and the precise request, independently of checklist status", async () => {
  const trip = sample(),
    applicant = trip.filings[0];
  const hash = () => basisSignature(responseBasis(trip, applicant.id));
  const before = await hash();
  assert.equal(before.length, 64);
  trip.people[0].checked.push("passport");
  trip.filings.push({
    ...applicant,
    id: uid(),
    name: "Another person",
    personId: trip.people[0].id,
  });
  assert.equal(await hash(), before);
  assert.notEqual(
    await basisSignature(responseBasis(trip, trip.filings[1].id)),
    before,
  );
  trip.facts.returnDate = "2027-01-20";
  const after = await hash();
  assert.notEqual(after, before);
  trip.days[1].activity = "Example change";
  const changed = await hash();
  assert.notEqual(changed, after);
  trip.facts.request = "Please submit an itinerary.";
  assert.notEqual(await hash(), changed);
});
test("a printed date on a blank final row does not conceal the earlier filled departure", () => {
  const trip = sample();
  const copy = trip.filings[0];
  copy.days.push({
    date: "2027-01-15",
    activity: "",
    accommodation: "",
    contact: "",
  });
  assert.match(
    prepareReply(trip, copy),
    /last filled entry on 14 Jan 2027.*15 Jan 2027/,
  );
  assert.equal(dateDifferences(trip, copy).length, 1);
});

test("two replies survive switching travelers and a new request reopens each one without losing the wording", () => {
  const t = sample(),
    one = t.filings[0].id,
    two = uid();
  t.filings.push({ ...t.filings[0], id: two, personId: t.people[0].id });
  const first = saveReply(t, one, "a", "first draft", true);
  const second = saveReply(first, two, "b", "second draft", true);
  const final = saveReply(second, one, "c", "first draft, revised", true);
  assert.equal(replyFor(final, two)?.text, "second draft");
  assert.equal(final.otherReplies?.length, 1);
  const updated = applyEvidence(
    final,
    { ...t.facts, request: "Updated documents required" },
    t.origins,
    [],
  );
  assert.equal(replyFor(updated, two)?.text, "second draft");
  assert.equal(replyFor(updated, one)?.text, "first draft, revised");
  assert.equal(replyFor(updated, one)?.done, false);
  assert.equal(replyFor(updated, two)?.done, false);
});
