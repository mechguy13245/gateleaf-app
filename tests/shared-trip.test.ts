import { test } from "node:test";
import assert from "node:assert/strict";
import {
  changedSinceCopy,
  copySharedTrip,
  copyWouldReplace,
  hasSharedDetails,
  shareTrip,
} from "../src/lib/shared-trip";
import { newTrip, person } from "../src/lib/trip";
import { tripSchema, type Trip } from "../src/lib/types";

// GL-041 whitelist, with every private field filled in with a marker that
// must never reach an invited traveler.
function organizer(): Trip {
  const t = newTrip("SECRET-TITLE-NOT Kyoto spring");
  const self = {
    ...person("SECRET-PERSON Ishita"),
    scopeConfirmed: true,
    taxReturn: "yes" as const,
    checked: ["passport", "SECRET-CHECK"],
  };
  return tripSchema.parse({
    ...t,
    title: "Kyoto spring",
    people: [self, person("SECRET-PERSON Kabir")],
    facts: {
      departure: "2027-04-02",
      arrival: "2027-04-03",
      returnDate: "2027-04-13",
      checkIn: "2027-04-03",
      checkOut: "2027-04-07",
      hotel: "Synthetic Inn Tokyo, booking ref SECRETREF12",
      contact: "+81 3 0000 0000",
      policyStart: "2027-04-01",
      policyEnd: "2027-04-30",
      draftArrival: "2027-04-03",
      draftReturn: "2027-04-12",
      draftHotel: "SECRET-DRAFT-HOTEL",
      deadline: "2027-03-01",
      request: "SECRET-REQUEST Please send bank statements",
    },
    origins: { arrival: "SECRET-SOURCE-ID", hotel: "manual" },
    additionalStays: [
      {
        checkIn: "2027-04-07",
        checkOut: "2027-04-13",
        hotel: "Synthetic Machiya Kyoto",
        contact: "stay@example.org",
        origins: { hotel: "SECRET-SOURCE-ID" },
      },
    ],
    days: [
      {
        date: "2027-04-03",
        activity: "Arrive; passport number Z1234567 at immigration",
        contact: "+81 3 0000 0000",
        accommodation: "Synthetic Inn Tokyo",
      },
      {
        date: "2027-04-04",
        activity: "Tsukiji breakfast",
        contact: "",
        accommodation: "Synthetic Inn Tokyo",
      },
    ],
    sources: [
      {
        id: "SECRET-SOURCE-ID",
        name: "SECRET-FILENAME.pdf",
        kind: "flight",
        addedAt: "2026-12-19",
        warnings: ["SECRET-WARNING"],
        days: [],
        fields: [
          {
            key: "arrival",
            value: "2027-04-03",
            evidence: "SECRET-EXCERPT arrive NRT",
            page: 1,
          },
        ],
      },
    ],
    filings: [
      {
        id: "f1",
        personId: self.id,
        name: "SECRET-FILER",
        submittedAt: "2026-12-18",
        days: [],
        note: "SECRET-FILING-NOTE",
      },
    ],
    lastPrint: [
      {
        date: "2027-04-03",
        activity: "SECRET-PRINT",
        contact: "",
        accommodation: "",
      },
    ],
    response: "SECRET-RESPONSE",
    intake: { notes: "SECRET-NOTES my ITR details", reviewRequested: true },
    hotelExceptions: [
      { date: "2027-04-03", booked: "x", actual: "SECRET-EXCEPTION" },
    ],
    requests: [{ filingId: "f1", request: "SECRET-REQUEST-RECORD" }],
    planning: {
      prompt: "SECRET-PROMPT with my boyfriend",
      refinement: "SECRET-REFINEMENT",
      generatedFrom: "SECRET-GENERATED",
      briefFrom: "SECRET-BRIEF",
      context: {
        timing: "April",
        duration: "11 days",
        party: "SECRET-PARTY",
        departure: "Delhi",
        interests: "food",
        budget: "SECRET-BUDGET",
        pace: "relaxed",
      },
      plan: {
        title: "Tokyo and Kyoto in spring",
        summary: "Eleven relaxed days.",
        assumptions: ["You land at Narita"],
        questions: ["SECRET-QUESTION a ryokan night?"],
        days: [
          {
            day: 1,
            place: "Tokyo",
            activity: "Arrive and settle in",
            base: "Tokyo",
            estimateUsd: { low: 20, high: 45 },
          },
        ],
        transport: "Single Shinkansen tickets",
        tips: ["Carry cash"],
      },
    },
  });
}

test("only the whitelisted plan, flights, stays and itinerary cross accounts", () => {
  const shared = shareTrip(organizer(), "ishita");
  assert.deepEqual(shared, {
    from: "ishita",
    title: "Kyoto spring",
    plan: {
      title: "Tokyo and Kyoto in spring",
      days: [
        {
          day: 1,
          place: "Tokyo",
          activity: "Arrive and settle in",
          base: "Tokyo",
        },
      ],
      transport: "Single Shinkansen tickets",
      tips: ["Carry cash"],
    },
    flights: {
      departure: "2027-04-02",
      arrival: "2027-04-03",
      returnDate: "2027-04-13",
    },
    stays: [
      {
        checkIn: "2027-04-03",
        checkOut: "2027-04-07",
        hotel: "Synthetic Inn Tokyo, [hidden]",
        contact: "+81 3 0000 0000",
      },
      {
        checkIn: "2027-04-07",
        checkOut: "2027-04-13",
        hotel: "Synthetic Machiya Kyoto",
        contact: "stay@example.org",
      },
    ],
    days: [
      {
        date: "2027-04-03",
        activity: "Arrive; [hidden] at immigration",
        contact: "+81 3 0000 0000",
        accommodation: "Synthetic Inn Tokyo",
      },
      {
        date: "2027-04-04",
        activity: "Tsukiji breakfast",
        contact: "",
        accommodation: "Synthetic Inn Tokyo",
      },
    ],
  });
  const text = JSON.stringify(shared);
  assert.doesNotMatch(
    text,
    /SECRET|Z1234567|estimateUsd|estimateInr|2027-04-30|2027-03-01|Eleven relaxed|Narita/,
  );
  assert.equal(hasSharedDetails(shared), true);
  assert.equal(hasSharedDetails(shareTrip(newTrip(), "ishita")), false);
});

test("copying fills the companion's own trip and keeps their private work", () => {
  const shared = shareTrip(organizer(), "ishita");
  const mine = {
    ...newTrip("Kyoto spring", "Kabir"),
    version: 1,
    people: [
      { ...person("Kabir"), checked: ["passport", "schedule", "travel"] },
    ],
    intake: { notes: "My own notes", reviewRequested: false },
  };
  assert.deepEqual(copyWouldReplace(mine, shared), []);
  const copy = copySharedTrip(mine, shared, "2026-12-20T05:00:00.000Z");
  assert.equal(copy.facts.arrival, "2027-04-03");
  assert.equal(copy.facts.returnDate, "2027-04-13");
  assert.equal(copy.facts.hotel, "Synthetic Inn Tokyo, [hidden]");
  assert.equal(copy.additionalStays?.[0].hotel, "Synthetic Machiya Kyoto");
  assert.equal(copy.origins.arrival, "manual");
  assert.equal(copy.additionalStays?.[0].origins.hotel, "manual");
  assert.deepEqual(copy.days, shared.days);
  assert.equal(copy.reviewed, false);
  assert.equal(copy.sharedCopy?.copiedAt, "2026-12-20T05:00:00.000Z");
  assert.deepEqual(Object.keys(copy.sharedCopy!.sections).sort(), [
    "days",
    "flights",
    "plan",
    "stays",
  ]);
  // Travel-dependent checklist ticks reopen; the rest of the checklist,
  // notes and planning stay the companion's own.
  assert.deepEqual(copy.people[0].checked, ["passport"]);
  assert.equal(copy.intake?.notes, "My own notes");
  assert.equal(copy.planning, undefined);
  assert.equal(tripSchema.safeParse(copy).success, true);
  assert.deepEqual(changedSinceCopy(copy, shared), []);

  const moved = organizer();
  moved.facts.hotel = "Synthetic Inn Shinjuku";
  const later = shareTrip(moved, "ishita");
  assert.deepEqual(changedSinceCopy(copy, later), ["stays"]);
  assert.deepEqual(copyWouldReplace(copy, later), ["stays"]);
  // A plan change alone is shown live, never as a stale copy.
  const replanned = organizer();
  replanned.planning!.plan!.summary = "Ten days instead.";
  assert.deepEqual(changedSinceCopy(copy, shareTrip(replanned, "ishita")), []);
});

test("copying never clears a section the organizer has not filled in", () => {
  const onlyStays = shareTrip(
    {
      ...newTrip(),
      facts: {
        checkIn: "2027-04-03",
        checkOut: "2027-04-05",
        hotel: "Synthetic Inn",
      },
    },
    "ishita",
  );
  const mine = {
    ...newTrip(),
    facts: { arrival: "2027-04-03", returnDate: "2027-04-05" },
  };
  const copy = copySharedTrip(mine, onlyStays, "2026-12-20T05:00:00.000Z");
  assert.equal(copy.facts.arrival, "2027-04-03");
  assert.equal(copy.facts.returnDate, "2027-04-05");
  assert.equal(copy.facts.hotel, "Synthetic Inn");
  // With no shared itinerary, rows are built from the dates and stays.
  assert.deepEqual(
    copy.days.map((d) => [d.date, d.accommodation]),
    [
      ["2027-04-03", "Synthetic Inn"],
      ["2027-04-04", "Synthetic Inn"],
      ["2027-04-05", ""],
    ],
  );
});

test("identifiers are masked before a shared value is shortened", () => {
  const trip = organizer();
  trip.title = "x".repeat(104) + " Passport K1234567";
  const shared = shareTrip(trip, "ishita");
  assert.doesNotMatch(shared.title, /K1234/);
  assert.ok(shared.title.length <= 120);
});
