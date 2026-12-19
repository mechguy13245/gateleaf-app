import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyEvidence,
  datesBetween,
  makeDays,
  mergeDays,
  newTrip,
  reopenTasks,
  removeSource,
  responseText,
  sample,
} from "../src/lib/trip";
import { findings } from "../src/lib/rules";
import { tripSchema } from "../src/lib/types";

test("count calendar dates, including leap days, and reject impossible or reversed intervals", () => {
  assert.deepEqual(datesBetween("2028-02-28", "2028-03-01"), [
    "2028-02-28",
    "2028-02-29",
    "2028-03-01",
  ]);
  for (const start of ["2027-02-29", "2027-12-01", "2026-01-01", undefined])
    assert.deepEqual(datesBetween(start, "2027-03-01"), []);
});

test("only documented nights receive hotel details and no activities are invented", () => {
  const days = makeDays({
    arrival: "2027-01-11",
    returnDate: "2027-01-14",
    hotel: "Test Lodge",
    checkIn: "2027-01-12",
    checkOut: "2027-01-14",
    contact: "desk@example.org",
  });
  assert.deepEqual(
    days.map((d) => d.accommodation),
    ["", "Test Lodge", "Test Lodge", ""],
  );
  assert.deepEqual(
    days.map((d) => d.activity),
    ["", "", "", ""],
  );
  assert.deepEqual(
    days.map((d) => d.contact),
    ["", "desk@example.org", "desk@example.org", ""],
  );
});
test("new schedule details require explicit permission to replace user edits", () => {
  const t = sample();
  const replacement = { ...t.days[0], activity: "Updated source", contact: "" };
  assert.deepEqual(mergeDays(t.days, [replacement], false), t.days);
  const changed = mergeDays(t.days, [replacement, replacement], true);
  assert.equal(changed.length, t.days.length);
  assert.equal(changed[0].activity, "Updated source");
  assert.equal(changed[0].contact, t.days[0].contact);
  assert.notEqual(changed[0].activity, t.days[0].activity);
});
test("source removal clears only linked facts and keeps filed and printed copies", () => {
  const t = sample();
  const r = removeSource(t, t.sources[1].id);
  assert.equal(r.facts.hotel, undefined);
  assert.equal(r.facts.returnDate, t.facts.returnDate);
  assert.deepEqual(r.filings, t.filings);
  assert.deepEqual(r.lastPrint, t.lastPrint);
  assert.equal(r.reviewed, false);
});
test("a new request cannot inherit completed status or an old message", () => {
  const t = { ...newTrip(), response: "obsolete", requestDone: true };
  const next = applyEvidence(
    t,
    { request: "Send your Schedule of Stay." },
    {},
    [],
  );
  assert.equal(next.response, "");
  assert.equal(next.requestDone, false);
  assert.ok(responseText(next).includes("Send your Schedule of Stay."));
});
test("the fictional sample starts with a single departure conflict and valid snapshots", () => {
  const t = tripSchema.parse(sample());
  assert.deepEqual(
    findings(t)
      .filter((f) => f.level === "issue")
      .map((f) => f.id),
    ["draftReturn"],
  );
  assert.notEqual(t.days.at(-1)?.date, t.filings[0].days.at(-1)?.date);
});

test("manual repeated dates stay visible until the traveler resolves the conflict", () => {
  const t = sample();
  const rows = [t.days[0], { ...t.days[0], activity: "Other entry" }];
  const result = applyEvidence({ ...t, days: rows }, t.facts, t.origins, []);
  assert.equal(result.days[1].activity, "Other entry");
  assert.ok(findings(result).some((f) => f.id === "row-order"));
});
test("a revised schedule reopens only affected checklist tasks", () => {
  const initial = sample();
  initial.people[0].checked = ["schedule", "travel", "copies"];
  const edited = { ...initial, days: initial.days.slice(1) };
  assert.deepEqual(reopenTasks(initial, edited).people[0].checked, [
    "travel",
    "copies",
  ]);
  const moved = {
    ...edited,
    facts: { ...initial.facts, arrival: "2027-01-13" },
  };
  assert.deepEqual(reopenTasks(initial, moved).people[0].checked, ["copies"]);
  assert.deepEqual(reopenTasks(initial, moved).filings, initial.filings);
});
