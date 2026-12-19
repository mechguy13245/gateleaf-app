import assert from "node:assert/strict";
import { test } from "node:test";
import {
  alignChangedStays,
  factId,
  nextStep,
  nextStepForSection,
  stepForFinding,
} from "../src/lib/guidance";
import { checklist, findings } from "../src/lib/rules";
import { printList } from "../src/lib/print-list";
import {
  applyEvidence,
  makeDays,
  newTrip,
  person,
  reopenTasks,
  sample,
} from "../src/lib/trip";
import type { Trip } from "../src/lib/types";

function twoStays(): Trip {
  const trip = newTrip();
  trip.facts = {
    arrival: "2028-02-28",
    returnDate: "2028-03-02",
    hotel: "Tokyo Stay",
    contact: "tokyo@example.org",
    checkIn: "2028-02-28",
    checkOut: "2028-02-29",
  };
  trip.additionalStays = [
    {
      hotel: "Kyoto Inn",
      contact: "kyoto@example.org",
      checkIn: "2028-02-29",
      checkOut: "2028-03-02",
      origins: {},
    },
  ];
  trip.days = makeDays(trip.facts, [], false, trip.additionalStays).map(
    (d) => ({ ...d, activity: "Visit the gardens" }),
  );
  return trip;
}
function focus(trip: Trip, id: string) {
  const finding = findings(trip).find((f) => f.id === id);
  assert.ok(finding, "Missing finding " + id);
  return stepForFinding(trip, finding).focus;
}

test("returning travelers start at their first actionable stage, including prebooking checklists", () => {
  const empty = newTrip();
  assert.equal(nextStep(empty).section, "Documents");
  empty.people[0].scopeConfirmed = true;
  assert.equal(nextStep(empty).focus, "passport-history");
  empty.people[0].previousPassport = "no";
  assert.equal(nextStep(empty).focus, "task-passport");
  const trip = twoStays();
  assert.equal(nextStep(trip).focus, "schedule-review");
  trip.reviewed = true;
  assert.equal(nextStep(trip).focus, "schedule-pdf");
  trip.lastPrint = trip.days;
  assert.equal(nextStep(trip).focus, "traveler-scope");
  trip.people[0].scopeConfirmed = true;
  trip.people[0].previousPassport = "no";
  trip.people[0].checked = checklist(trip.people[0]).map((t) => t.id);
  const other = { ...person("Ali"), scopeConfirmed: true };
  trip.people.push(other);
  assert.equal(nextStep(trip).personId, other.id);
  other.previousPassport = "yes";
  other.checked = checklist(other).map((t) => t.id);
  assert.equal(nextStep(trip).focus, "print-list");
});

test("an empty Schedule starts travel dates instead of repeating passport questions", () => {
  const trip = newTrip();
  trip.people[0].scopeConfirmed = true;
  const person = trip.people[0];
  assert.equal(nextStep(trip).focus, "passport-history");
  assert.equal(
    nextStepForSection(trip, "Travelers", person.id).focus,
    "passport-history",
  );
  const schedule = nextStepForSection(trip, "Schedule");
  assert.equal(schedule.section, "Schedule");
  assert.equal(schedule.editor, "manual");
  assert.equal(schedule.focus, factId("arrival"));
  assert.match(schedule.message, /undated row/);

  trip.facts.arrival = "2028-02-28";
  assert.equal(
    nextStepForSection(trip, "Schedule").focus,
    factId("returnDate"),
  );
  trip.facts.returnDate = "2028-03-02";
  assert.equal(nextStepForSection(trip, "Schedule").focus, "schedule-rebuild");
  assert.equal(
    trip.days.length,
    0,
    "guidance does not create or confirm any dates",
  );
});

test("Schedule guidance keeps the first incomplete row and reviewed export actionable", () => {
  const trip = twoStays();
  trip.days[1].activity = "";
  const incomplete = nextStepForSection(trip, "Schedule");
  assert.equal(incomplete.focus, "schedule-activity-1");
  assert.equal(incomplete.section, "Schedule");
  trip.days[1].activity = "Visit the gardens";
  assert.equal(nextStepForSection(trip, "Schedule").focus, "schedule-review");
  trip.reviewed = true;
  trip.lastPrint = structuredClone(trip.days);
  assert.equal(nextStepForSection(trip, "Schedule").focus, "schedule-pdf");
  assert.equal(
    nextStep(trip).section,
    "Travelers",
    "global return routing remains unchanged",
  );
  trip.days[1].accommodation = "A different hotel";
  assert.equal(
    nextStepForSection(trip, "Schedule").focus,
    "schedule-accommodation-1",
  );
});

test("a single missing booking contact sends the traveler to that stay, then to the next blank activity", () => {
  const trip = twoStays();
  trip.additionalStays![0].contact = "";
  trip.days[1].contact = trip.days[2].contact = "";
  trip.days[0].activity = "";
  const step = nextStep(trip);
  assert.equal(step.focus, factId("contact", 1));
  assert.match(step.message, /Kyoto Inn/);
  const updated = applyEvidence(trip, trip.facts, trip.origins, [], false, [
    { ...trip.additionalStays![0], contact: "desk@example.org" },
  ]);
  assert.equal(updated.days[1].contact, "desk@example.org");
  assert.equal(updated.days[2].contact, "desk@example.org");
  assert.equal(nextStep(updated).focus, "schedule-activity-0");
  assert.equal(trip.days[1].contact, "");
});

test("each flagged schedule problem focuses the actual cell, including private edits and ambiguous names", () => {
  const trip = twoStays();
  trip.days[0].accommodation = "Tokyo Stay, Shinjuku";
  trip.days[1].activity = "Depart Japan for India";
  trip.days[2].contact = "desk@example.org";
  trip.days[2].accommodation = "Old booking";
  trip.days[3].activity = "TBD";
  assert.equal(focus(trip, "row-hotel"), "schedule-accommodation-2");
  assert.equal(focus(trip, "row-contact"), "schedule-contact-2");
  assert.equal(focus(trip, "row-departure"), "schedule-activity-1");
  assert.equal(focus(trip, "row-gaps"), "schedule-activity-3");
  trip.days[2].activity = "Hidden\u202E";
  assert.equal(focus(trip, "row-text"), "schedule-activity-2");
  trip.days[3].date = trip.days[2].date;
  assert.equal(focus(trip, "row-order"), "schedule-date-3");
  trip.days.pop();
  assert.equal(focus(trip, "row-dates"), "schedule-date-2");
});

test("finding buttons point to the incomplete, overlapping or missing dates instead of the first field", () => {
  const trip = twoStays();
  trip.additionalStays![0].checkOut = "";
  assert.equal(focus(trip, "stay-dates"), factId("checkOut", 1));
  trip.additionalStays![0].checkOut = "2028-03-02";
  trip.additionalStays![0].checkIn = "2028-02-28";
  assert.equal(focus(trip, "stay-overlap"), factId("checkIn", 1));
  trip.additionalStays![0].checkIn = "2028-03-01";
  assert.equal(focus(trip, "stay-gap"), factId("checkOut"));
  trip.additionalStays![0].checkOut = "2028-03-03";
  assert.equal(focus(trip, "stay-outside"), factId("checkOut", 1));
  trip.facts.policyStart = "2028-02-28";
  assert.equal(focus(trip, "policy"), factId("policyEnd"));
  delete trip.facts.returnDate;
  assert.equal(focus(trip, "journey"), factId("returnDate"));
});

test("a replacement stay can update the same nights in a custom draft without touching other stays, original evidence, or filings", () => {
  const before = twoStays();
  before.facts.draftHotel = "Kyoto Inn";
  before.days[0].contact = "team@example.org";
  before.days[1].contact = "desk@example.org";
  before.days[2].accommodation = "My custom note";
  before.days[3].contact = "Airport";
  before.filings = [
    {
      id: "A",
      name: "A",
      personId: before.people[0].id,
      submittedAt: "2027-12-28",
      days: structuredClone(before.days),
      note: "",
    },
  ];
  const snapshot = structuredClone(before);
  const proposed = applyEvidence(
    before,
    before.facts,
    before.origins,
    [],
    false,
    [
      {
        ...before.additionalStays![0],
        hotel: "Lake House",
        contact: "lake@example.org",
      },
    ],
  );
  assert.equal(proposed.days[1].contact, "desk@example.org");
  assert.equal(proposed.days[2].accommodation, "My custom note");
  const aligned = alignChangedStays(before, proposed)!;
  assert.equal(aligned.facts.draftHotel, "Lake House");
  assert.equal(aligned.origins.draftHotel, "manual");
  assert.equal(aligned.days[0].contact, "team@example.org");
  assert.equal(aligned.days[1].contact, "lake@example.org");
  assert.equal(aligned.days[2].accommodation, "Lake House");
  assert.equal(aligned.days[3].contact, "Airport");
  assert.deepEqual(aligned.filings, snapshot.filings);
  assert.deepEqual(before, snapshot);
  proposed.additionalStays!.push({
    ...proposed.additionalStays![0],
    hotel: "Another",
  });
  assert.equal(alignChangedStays(before, proposed), undefined);
});

test("personal print list respects the scope, applicant, previous passport, and reviewed copy", () => {
  const trip = twoStays(),
    p = trip.people[0];
  assert.deepEqual(printList(trip, p), []);
  p.scopeConfirmed = true;
  p.previousPassport = "yes";
  p.student = true;
  p.taxReturn = "no";
  const draft = printList(trip, p)
    .map((g) => g.detail)
    .join("\n");
  assert.match(draft, /Draft only/);
  assert.match(draft, /Previous passports/);
  assert.match(draft, /Six months of bank statements/);
  assert.match(draft, /Student consent/);
  assert.doesNotMatch(draft, /Income tax return/);
  trip.reviewed = true;
  trip.lastPrint = structuredClone(trip.days);
  assert.match(printList(trip, p)[0].detail, /match the last reviewed PDF/);
  trip.days[2].activity = "Visit the harbor";
  assert.match(printList(trip, p)[0].detail, /replace page 1/);
  trip.days[1].activity = "";
  assert.match(printList(trip, p)[0].detail, /Draft only/);
});

test("external completions survive changed schedules and stays while earlier text and submitted copies remain intact", () => {
  const before = sample();
  assert.equal(nextStep(before).editor, "correction");
  before.facts.request = "Please update the schedule";
  assert.equal(nextStep(before).section, "Filing");
  before.response = "Keep the original reply";
  before.responseContext = { filingId: before.filings[0].id, signature: "old" };
  before.requestDone = true;
  before.otherReplies = [
    {
      filingId: "",
      signature: "another",
      text: "Unlinked response",
      done: true,
    },
  ];
  const change = structuredClone(before);
  change.days[2].activity = "Visit a garden";
  const reopened = reopenTasks(before, change);
  assert.equal(reopened.requestDone, true);
  assert.equal(reopened.otherReplies![0].done, true);
  assert.equal(reopened.response, before.response);
  assert.deepEqual(reopened.filings, before.filings);
  assert.equal(
    reopenTasks(before, { ...before, title: "Other title" }).requestDone,
    true,
  );
  assert.equal(
    reopenTasks(before, {
      ...before,
      facts: { ...before.facts, contact: "New" },
    }).requestDone,
    true,
  );
});

test("finishing one request still directs the traveler to another open reply", () => {
  const trip: Trip = sample();
  const first = trip.filings[0];
  const second = {
    ...first,
    id: "second",
    personId: trip.people[0].id,
    name: "Meera",
  };
  trip.filings.push(second);
  trip.facts.request = "Updated schedule requested";
  trip.responseContext = { filingId: second.id, signature: "signed" };
  trip.requestDone = true;
  trip.otherReplies = [
    { filingId: first.id, signature: "first", text: "Pending", done: false },
  ];
  const next = nextStep(trip);
  assert.equal(next.section, "Filing");
  assert.equal(next.filingId, first.id);
  assert.match(next.message, /Dev/);
  assert.deepEqual(
    nextStepForSection(trip, "Schedule"),
    next,
    "an open request remains visible across tasks",
  );
  trip.otherReplies[0].done = true;
  assert.equal(nextStep(trip).section, "Checks");
});

test("the next action names the affected dates and does not repeat the full check", () => {
  const t = sample();
  const step = nextStep(t);
  assert.match(step.message, /departure.*14 Jan 2027.*15 Jan 2027/);
  assert.notEqual(step.message, step.finding?.detail);
  const incomplete = twoStays();
  incomplete.days[1].activity = "";
  assert.match(nextStep(incomplete).message, /plans for 29 Feb 2028/);
});
