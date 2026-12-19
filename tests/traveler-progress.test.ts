import { test } from "node:test";
import assert from "node:assert/strict";
import { nextStep, stepForFinding } from "../src/lib/guidance";
import { findings } from "../src/lib/rules";
import { makeDays, newTrip, person, sample } from "../src/lib/trip";

function checklistTrip() {
  const trip = newTrip("Before booking", "Student");
  trip.people[0].scopeConfirmed = true;
  trip.people[0].previousPassport = "no";
  trip.people.push({ ...person("Partner"), scopeConfirmed: true });
  return trip;
}

test("the active checklist leads with this traveler's unanswered question", () => {
  const trip = checklistTrip();
  const [student, partner] = trip.people;
  assert.equal(nextStep(trip).personId, student.id);
  const selected = nextStep(trip, partner.id);
  assert.equal(selected.personId, partner.id);
  assert.equal(selected.focus, "passport-history");
  assert.match(selected.message, /Partner/);
  partner.scopeConfirmed = false;
  assert.equal(nextStep(trip, partner.id).focus, "traveler-scope");
  assert.equal(nextStep(trip, "missing").personId, student.id);
});

test("a trip deadline still takes priority and identifies the exact filing and request", () => {
  const trip = sample();
  const copy = trip.filings[0];
  trip.requests = [
    {
      filingId: copy.id,
      request: "Send the current bank statement",
      deadline: "2027-01-09",
      cutoff: "3 pm IST",
    },
  ];
  const step = nextStep(trip, trip.people[0].id);
  assert.equal(step.filingId, copy.id);
  assert.match(
    step.message,
    /Dev · Copy 1 · Due 9 Jan 2027 at 3 pm IST · Send the current bank statement/,
  );
});

test("specific contact and activity warnings open the right cell and prevent reviewed download guidance", () => {
  const trip = checklistTrip();
  trip.facts = {
    arrival: "2027-04-12",
    returnDate: "2027-04-14",
    checkIn: "2027-04-12",
    checkOut: "2027-04-14",
    hotel: "Tokyo Inn",
    contact: "+81",
  };
  trip.days = makeDays(trip.facts).map((d) => ({
    ...d,
    activity: "Visit gardens",
  }));
  trip.reviewed = true;
  assert.equal(nextStep(trip).focus, "details-contact-0");
  trip.facts.contact = "desk@example.org";
  trip.days = makeDays(trip.facts).map((d) => ({
    ...d,
    activity: "Visit gardens",
  }));
  trip.days[1].activity = "14 Apr: Train to Kyoto";
  const conflict = findings(trip).find((f) => f.id === "row-activity-date");
  assert.ok(conflict);
  assert.equal(stepForFinding(trip, conflict).focus, "schedule-activity-1");
  assert.equal(nextStep(trip).focus, "schedule-activity-1");
  trip.days[1].activity = "Visit gardens";
  trip.days[1].accommodation = "Osaka Inn";
  assert.equal(nextStep(trip).focus, "schedule-accommodation-1");
});
