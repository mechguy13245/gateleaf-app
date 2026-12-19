import assert from "node:assert/strict";
import { test } from "node:test";
import {
  offices,
  officeFor,
  outsideIndia,
  regionFor,
  regions,
  searchRegions,
  supportedResidence,
} from "../src/lib/jurisdiction";
import {
  answerScope,
  routedElsewhere,
  scopeKeys,
  scopeStatus,
} from "../src/lib/eligibility";
import { checksBadge, nextStep } from "../src/lib/guidance";
import { afterVfsStarted } from "../src/lib/filing";
import { confirmedFor } from "../src/lib/rules";
import { unfinishedWork } from "../src/lib/traveler-progress";
import { newTrip, person, sample } from "../src/lib/trip";
import { tripSchema, type Person, type Trip } from "../src/lib/types";

const office = (name: string) =>
  regions.find((r) => r.name === name)?.office ?? "missing";

test("every state and union territory has exactly one entry and an office", () => {
  assert.equal(regions.filter((r) => r.kind === "State").length, 28);
  assert.equal(regions.filter((r) => r.kind === "Union territory").length, 8);
  assert.equal(new Set(regions.map((r) => r.code)).size, regions.length);
  assert.equal(new Set(regions.map((r) => r.name)).size, regions.length);
  for (const region of regions)
    assert.ok(region.office in offices, region.name + " has no office");
  assert.deepEqual(
    regions.map((r) => r.name),
    [...regions.map((r) => r.name)].sort((a, b) => a.localeCompare(b)),
  );
});

test("the consulates keep the areas their official pages list; the Embassy has the rest", () => {
  const listed: Record<string, string[]> = {
    kolkata: ["West Bengal", "Jharkhand", "Bihar", "Odisha"],
    chennai: [
      "Tamil Nadu",
      "Andhra Pradesh",
      "Telangana",
      "Kerala",
      "Puducherry",
    ],
    bengaluru: ["Karnataka"],
    mumbai: [
      "Gujarat",
      "Madhya Pradesh",
      "Chhattisgarh",
      "Maharashtra",
      "Goa",
      "Dadra and Nagar Haveli and Daman and Diu",
    ],
  };
  for (const [id, names] of Object.entries(listed)) {
    for (const name of names) assert.equal(office(name), id, name);
    assert.equal(
      regions.filter((r) => r.office === id).length,
      names.length,
      id + " lists no other area",
    );
  }
  for (const name of [
    "Delhi",
    "Haryana",
    "Punjab",
    "Chandigarh",
    "Rajasthan",
    "Uttar Pradesh",
    "Uttarakhand",
    "Himachal Pradesh",
    "Jammu and Kashmir",
    "Ladakh",
    "Assam",
    "Arunachal Pradesh",
    "Manipur",
    "Meghalaya",
    "Mizoram",
    "Nagaland",
    "Tripura",
    "Sikkim",
    "Andaman and Nicobar Islands",
    "Lakshadweep",
  ])
    assert.equal(office(name), "new-delhi", name);
  assert.equal(supportedResidence("haryana"), true);
  assert.equal(supportedResidence("maharashtra"), false);
  assert.equal(supportedResidence(outsideIndia), false);
  assert.equal(officeFor("karnataka")?.city, "Bengaluru");
  assert.match(
    officeFor("kerala")!.missionUrl,
    /chennai\.in\.emb-japan\.go\.jp/,
  );
});

test("search finds states by everyday names, cities and old spellings", () => {
  const first = (q: string) => searchRegions(q)[0]?.name;
  assert.equal(first("har"), "Haryana");
  assert.equal(first("Gurgaon"), "Haryana");
  assert.equal(first("bangalore"), "Karnataka");
  assert.equal(first("Orissa"), "Odisha");
  assert.equal(first("pondicherry"), "Puducherry");
  assert.equal(first("J&K"), "Jammu and Kashmir");
  assert.equal(first("mumbai"), "Maharashtra");
  assert.equal(first("pun"), "Punjab");
  assert.equal(first("up"), "Uttar Pradesh");
  assert.equal(searchRegions("").length, regions.length);
  assert.equal(searchRegions("zzz").length, 0);
});

function answer(trip: Trip, traveler: Person, change: Partial<Person>) {
  Object.assign(traveler, answerScope(trip, traveler, change));
}

test("a Haryana resident answers five questions before the New Delhi checklist appears", () => {
  const trip = newTrip();
  const [traveler] = trip.people;
  assert.equal(scopeStatus(trip, traveler).kind, "residence");
  assert.equal(nextStep(trip, traveler.id).focus, "traveler-scope");
  assert.equal(nextStep(trip, traveler.id).action, "Choose state");
  answer(trip, traveler, { residence: "haryana" });
  assert.equal(traveler.scopeConfirmed, false);
  assert.deepEqual(scopeStatus(trip, traveler), {
    kind: "questions",
    region: regionFor("haryana"),
    next: "passport",
  });
  assert.equal(nextStep(trip, traveler.id).focus, "scope-passport");
  answer(trip, traveler, {
    eligibility: {
      passport: true,
      adult: true,
      tourism: true,
      selfFunded: true,
    },
  });
  assert.equal(nextStep(trip, traveler.id).focus, "scope-guarantor");
  assert.equal(confirmedFor(trip, traveler), false);
  answer(trip, traveler, {
    eligibility: { ...traveler.eligibility, guarantor: false },
  });
  assert.equal(scopeStatus(trip, traveler).kind, "supported");
  assert.equal(confirmedFor(trip, traveler), true);
  assert.equal(nextStep(trip, traveler.id).focus, "passport-history");
  // The answers survive the stored trip format.
  const stored = tripSchema.parse(JSON.parse(JSON.stringify(trip))).people[0];
  assert.equal(stored.residence, "haryana");
  assert.deepEqual(stored.eligibility, traveler.eligibility);
  assert.equal(stored.scopeConfirmed, true);
});

test("a Maharashtra resident is pointed to Mumbai instead of a checklist", () => {
  const trip = newTrip();
  const [traveler] = trip.people;
  answer(trip, traveler, { residence: "maharashtra" });
  const status = scopeStatus(trip, traveler);
  assert.equal(status.kind, "elsewhere");
  assert.equal(status.kind === "elsewhere" && status.office.city, "Mumbai");
  assert.ok(routedElsewhere(status));
  assert.equal(confirmedFor(trip, traveler), false);
  const step = nextStep(trip, traveler.id);
  assert.equal(step.focus, "scope-links");
  assert.match(step.message, /Consulate-General of Japan in Mumbai/);
  // Nothing to finish here, so sharing doesn't list an open checklist.
  assert.ok(!unfinishedWork(trip).some((item) => /checklist/.test(item)));
});

test("any answer outside the list stops the checklist without deciding eligibility", () => {
  const trip = newTrip();
  const [traveler] = trip.people;
  answer(trip, traveler, {
    residence: "delhi",
    eligibility: {
      passport: true,
      adult: true,
      tourism: false,
      selfFunded: true,
      guarantor: true,
    },
  });
  const status = scopeStatus(trip, traveler);
  assert.deepEqual(status.kind === "outside" && status.keys, [
    "tourism",
    "guarantor",
  ]);
  assert.equal(confirmedFor(trip, traveler), false);
  assert.match(nextStep(trip, traveler.id).message, /doesn’t fit/);
  answer(trip, traveler, { residence: outsideIndia });
  assert.equal(scopeStatus(trip, traveler).kind, "abroad");
  assert.equal(scopeKeys.length, 5);
});

test("an earlier single-statement confirmation keeps its checklist", () => {
  const trip = sample();
  const [meera, dev] = trip.people;
  assert.equal(scopeStatus(trip, meera).kind, "legacy");
  assert.equal(confirmedFor(trip, dev), true);
  // Changing the answers makes this traveler's own answers count.
  answer(trip, dev, { residence: "punjab" });
  assert.equal(confirmedFor(trip, dev), false);
  assert.equal(confirmedFor(trip, meera), true);
  const added = { ...person("Pari"), scopeConfirmed: false };
  trip.people.push(added);
  assert.equal(scopeStatus(trip, added).kind, "residence");
});

test("the Checks badge waits for facts and turns orange only for a conflict", () => {
  const trip = newTrip();
  assert.equal(checksBadge(trip), undefined);
  trip.planning = { prompt: "Japan in April" };
  assert.equal(
    checksBadge(trip),
    undefined,
    "a plan alone has nothing to check",
  );
  trip.facts = { arrival: "2027-04-03", returnDate: "2027-04-13" };
  const neutral = checksBadge(trip);
  assert.equal(neutral?.alert, false);
  assert.ok(neutral!.count > 0);
  assert.match(neutral!.label, /to review$/);
  const example = checksBadge(sample());
  assert.equal(example?.alert, true);
  assert.match(example!.label, /1 conflict$/);
});

test("After VFS stays out of the way until someone has applied or is asked for more", () => {
  const trip = newTrip();
  assert.equal(afterVfsStarted(trip), false);
  trip.facts = { arrival: "2027-04-03", returnDate: "2027-04-13" };
  assert.equal(afterVfsStarted(trip), false);
  trip.facts.request = "Please send a revised Schedule of Stay.";
  assert.equal(afterVfsStarted(trip), true);
  assert.equal(afterVfsStarted(sample()), true);
});
