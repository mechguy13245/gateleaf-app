import assert from "node:assert/strict";
import test from "node:test";
import { newTrip } from "../src/lib/trip";
import {
  keepDraft,
  recoverDraft,
  recoveryKey,
  recoveryLifetime,
} from "../src/lib/draft-recovery";
import {
  planText,
  refinePrompt,
  applyPlanningDays,
} from "../src/lib/planning-draft";
import { tripSchema, type Workspace } from "../src/lib/types";
import { planningContextSchema } from "../src/lib/planning";
import { completeDateDuration, calendarDays } from "../src/lib/planning-dates";
import { privateDraft } from "../src/lib/draft-privacy";
const plan = {
  title: "A relaxed Japan visit",
  summary: "Begin with two days in Tokyo.",
  assumptions: ["Dates are open."],
  days: [
    { day: 1, place: "Tokyo", activity: "Explore Asakusa." },
    { day: 2, place: "Tokyo", activity: "Enjoy Ueno Park." },
  ],
  questions: ["How much time do you have?"],
};
function memory() {
  const values = new Map<string, string>();
  return {
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, v: string) => {
      values.set(k, v);
    },
    removeItem: (k: string) => {
      values.delete(k);
    },
  };
}
const guest: Workspace = { user: null, trips: [], members: {} };
test("a no-date guest request and follow-up recover without copying private evidence", () => {
  const storage = memory();
  const trip = {
    ...newTrip(),
    planning: {
      prompt: "Help me plan a journey to Japan.",
      refinement: "Dates unknown",
      plan,
    },
    intake: { notes: "My unfinished notes", reviewRequested: true },
    facts: { hotel: "PRIVATE CONFIRMED HOTEL" },
  };
  keepDraft(storage, trip, null, "Plan", 100);
  const recovered = recoverDraft(storage, guest, 101)!;
  assert.equal(recovered.trip.planning?.refinement, "Dates unknown");
  assert.equal(recovered.trip.intake?.reviewRequested, true);
  assert.deepEqual(recovered.trip.facts, {});
  assert.equal(
    storage.getItem(recoveryKey)?.includes("PRIVATE CONFIRMED HOTEL"),
    false,
  );
  assert.equal(tripSchema.safeParse(recovered.trip).success, true);
});
test("recovery expires and does not cross account boundaries", () => {
  for (const owner of [null, "alice"]) {
    const storage = memory();
    keepDraft(
      storage,
      { ...newTrip(), planning: { prompt: "Japan food trip" } },
      owner,
      "Plan",
      100,
    );
    assert.equal(
      recoverDraft(storage, { ...guest, user: { username: "bob" } }, 101),
      undefined,
    );
    assert.equal(storage.getItem(recoveryKey), null);
  }
  const storage = memory();
  keepDraft(
    storage,
    { ...newTrip(), planning: { prompt: "Japan food trip" } },
    null,
    "Plan",
    100,
  );
  assert.equal(recoverDraft(storage, guest, 100 + recoveryLifetime), undefined);
});
test("recovery cannot resurrect a deleted trip or overwrite a newer account revision", () => {
  const storage = memory();
  const trip = {
    ...newTrip(),
    version: 2,
    planning: { prompt: "Old request" },
  };
  const account = { ...guest, user: { username: "alice" } };
  keepDraft(storage, trip, "alice", "Plan", 100);
  assert.equal(recoverDraft(storage, account, 101), undefined);
  keepDraft(storage, trip, "alice", "Plan", 100);
  const newer = {
    ...trip,
    version: 3,
    planning: { prompt: "New accepted request" },
  };
  assert.equal(
    recoverDraft(storage, { ...account, trips: [newer] }, 101)?.trip.planning
      ?.prompt,
    "New accepted request",
  );
});
test("using suggestions creates unreviewed days without booking facts, stays or contacts", () => {
  const trip = newTrip();
  const next = applyPlanningDays(trip, plan, "2027-01-11");
  assert.equal(next.days[1].date, "2027-01-12");
  assert.equal(next.reviewed, false);
  assert.equal(next.facts.arrival, undefined);
  assert.equal(next.facts.hotel, undefined);
  assert.deepEqual(next.sources, []);
  assert.equal(
    next.days.every((d) => !d.contact && !d.accommodation),
    true,
  );
  assert.throws(
    () => applyPlanningDays(next, plan, "2027-01-11"),
    /already has a schedule/,
  );
  assert.throws(
    () => applyPlanningDays(trip, plan, "2027-02-30"),
    /arrival date/,
  );
  const long = applyPlanningDays(
    trip,
    {
      ...plan,
      days: [{ day: 1, place: "Tokyo", activity: "a".repeat(500) }],
    },
    "2027-01-11",
  );
  assert.ok(long.days[0].activity.length <= 120);
  assert.match(long.days[0].activity, /^Tokyo — a+$/i);
  const sourced = {
    ...trip,
    facts: { draftArrival: "2027-02-01" },
    origins: { draftArrival: "old-source" },
  };
  assert.equal(
    applyPlanningDays(sourced, plan, "2027-01-11").origins.draftArrival,
    "manual",
  );
});
test("using suggestions writes one concise, definite line per day from the plan's own words", () => {
  const outline = {
    ...plan,
    days: [
      {
        day: 1,
        place: "Tokyo",
        activity:
          "Arrive in Tokyo (morning or afternoon). Settle into central accommodation (Shibuya, Shinjuku or Asakusa area). Rest and light exploration. Early dinner at a casual ramen shop or izakaya near your hotel.",
        base: "Tokyo",
      },
      {
        day: 2,
        place: "Tokyo",
        activity:
          "Morning: Tsukiji Outer Market or Toyosu Market for street food (tamagoyaki, fresh sushi, seafood snacks). Afternoon: explore Asakusa's quiet backstreets and Senso-ji Temple. Evening: dinner at a local izakaya on Hoppy Street or Asakusa side streets.",
        base: "Tokyo",
      },
      {
        day: 3,
        place: "Tokyo to Kanazawa",
        activity:
          "Take Shinkansen (bullet train) to Kanazawa (~2.5 hours). Check into ryokan or mid-range hotel. Afternoon/evening: explore Higashi Chaya geisha district—narrow lanes, wooden tea houses, local cafes.",
        base: "Kanazawa",
      },
      {
        day: 4,
        place: "Kanazawa to Kyoto",
        activity: "Limited Express Thunderbird to Kyoto. Check in.",
        base: "Kyoto",
      },
      {
        day: 5,
        place: "Nara",
        activity: "Todai-ji, Nara Park and Kasuga Taisha.",
        base: "Kyoto",
      },
    ],
  };
  const days = applyPlanningDays(newTrip(), outline, "2027-04-03").days;
  assert.deepEqual(
    days.map((d) => d.activity),
    [
      "Arrive in Tokyo. Settle into central accommodation. Rest and light exploration. Early dinner at a casual ramen shop.",
      "Tokyo — Tsukiji Outer Market, Asakusa, Senso-ji Temple, Hoppy Street",
      "Tokyo to Kanazawa by Shinkansen — Higashi Chaya",
      "Kanazawa to Kyoto — Limited Express Thunderbird to Kyoto. Check in.",
      "Nara — Todai-ji, Nara Park and Kasuga Taisha. Return to Kyoto.",
    ],
  );
  for (const day of days) {
    assert.ok(day.activity.length <= 120, day.activity);
    assert.doesNotMatch(day.activity, /\bor\b|\(|~/);
  }
});

test("using suggestions copies only confirmed stays into accommodation and contact", () => {
  const trip = {
    ...newTrip(),
    facts: {
      arrival: "2027-04-03",
      returnDate: "2027-04-06",
      checkIn: "2027-04-03",
      checkOut: "2027-04-05",
      hotel: "Hotel Gracery Shinjuku, Tokyo",
      contact: "+81 3-5555-0142",
    },
    origins: {
      checkIn: "manual",
      checkOut: "manual",
      hotel: "manual",
      contact: "manual",
    },
  };
  const outline = {
    ...plan,
    days: Array.from({ length: 4 }, (_, i) => ({
      day: i + 1,
      place: "Tokyo",
      activity: "Explore Asakusa.",
      base: "Hotel Okura",
    })),
  };
  const next = applyPlanningDays(trip, outline, "2027-04-03");
  assert.deepEqual(
    next.days.map((d) => [d.date, d.accommodation, d.contact]),
    [
      ["2027-04-03", "Hotel Gracery Shinjuku, Tokyo", "+81 3-5555-0142"],
      ["2027-04-04", "Hotel Gracery Shinjuku, Tokyo", "+81 3-5555-0142"],
      // No confirmed stay covers this night: it stays blank, never the
      // plan's suggested base.
      ["2027-04-05", "", ""],
      // The departure day.
      ["2027-04-06", "", ""],
    ],
  );
  assert.equal(next.reviewed, false);
  assert.deepEqual(next.sources, []);
  assert.equal(next.facts.hotel, trip.facts.hotel);
  assert.ok(next.days.every((d) => !d.accommodation.includes("Okura")));
});

test("refinement and downloaded plan retain uncertainty", () => {
  assert.match(refinePrompt("Japan", "Not sure yet"), /Not sure yet/);
  assert.match(planText(plan), /no bookings are confirmed/);
  assert.match(planText(plan), /Dates are open/);
});
test("detected sensitive pending text is not cached, including full-record line starts and edited ideas", () => {
  for (const planning of [
    { prompt: "Bank statement\nJanuary transactions" },
    {
      prompt: "Japan",
      plan: {
        ...plan,
        days: [
          { day: 1, place: "Tokyo", activity: "Passport number A1234567" },
        ],
      },
    },
    {
      prompt: "Japan",
      plan: {
        ...plan,
        days: [
          {
            day: 1,
            place: "Tokyo",
            activity: "Senso-ji at opening",
            base: "Passport number A1234567",
          },
        ],
      },
    },
    { prompt: "Japan", plan: { ...plan, transport: "Passport number A1234567" } },
    { prompt: "Japan", plan: { ...plan, tips: ["Passport number A1234567"] } },
  ]) {
    const trip = { ...newTrip(), planning };
    assert.equal(privateDraft(trip), true);
    const storage = memory();
    keepDraft(storage, trip, null, "Plan");
    assert.equal(storage.getItem(recoveryKey), null);
  }
});

test("unfinished trip choices recover without becoming confirmed travel facts", () => {
  const storage = memory();
  const context = planningContextSchema.parse({
    timing: "Flexible",
    party: "Partner",
    departure: "Delhi",
  });
  const trip = {
    ...newTrip(),
    planning: {
      prompt: "Japan",
      context,
      briefFrom: "Japan",
      collecting: true,
    },
  };
  keepDraft(storage, trip, null, "Plan", 100);
  const recovered = recoverDraft(storage, guest, 101)!;
  assert.deepEqual(recovered.trip.planning, trip.planning);
  assert.deepEqual(recovered.trip.facts, {});
  assert.deepEqual(recovered.trip.days, []);
});

test("every private trip choice blocks recovery at the raw field boundary", () => {
  for (const field of [
    "timing",
    "duration",
    "party",
    "departure",
    "interests",
    "budget",
    "pace",
  ] as const) {
    const context = planningContextSchema.parse({
      [field]: "Bank statement\nJanuary transactions",
    });
    const trip = {
      ...newTrip(),
      planning: { prompt: "Japan", context, collecting: true },
    };
    assert.equal(privateDraft(trip), true, field);
    const storage = memory();
    keepDraft(storage, trip, null, "Plan", 100);
    assert.equal(storage.getItem(recoveryKey), null, field);
  }
});

test("unambiguous dates supply inclusive length without replacing an explicit choice", () => {
  const context = planningContextSchema.parse({
    timing: "2027-04-01 to 2027-04-07",
    party: "Partner",
  });
  assert.equal(completeDateDuration(context).duration, "7 days");
  assert.equal(
    completeDateDuration({ ...context, duration: context.timing }).duration,
    "7 days",
  );
  assert.equal(
    completeDateDuration({ ...context, duration: "5 days" }).duration,
    "5 days",
  );
  assert.equal(
    completeDateDuration({ ...context, duration: "Not sure yet" }).duration,
    "Not sure yet",
  );
  assert.equal(calendarDays("2027-02-30 to 2027-03-05"), null);
  assert.equal(calendarDays("2027-04-07 to 2027-04-01"), null);
  assert.equal(calendarDays("next spring"), null);
  assert.equal(calendarDays("2027-01-01 to 2027-02-01"), 32);
});

test("trip names stay safe in new and legacy tab drafts without losing notes", () => {
  const storage = memory();
  const trip = {
    ...newTrip("Japan PNR: DEMO42"),
    intake: { notes: "Tokyo", reviewRequested: false },
  };
  keepDraft(storage, trip, null, "Documents", 100);
  assert.doesNotMatch(storage.getItem(recoveryKey)!, /DEMO42/);
  assert.equal(recoverDraft(storage, guest, 101)?.trip.title, "Japan [hidden]");
  const legacy = JSON.parse(storage.getItem(recoveryKey)!);
  legacy.trip.title = trip.title;
  storage.setItem(recoveryKey, JSON.stringify(legacy));
  const restored = recoverDraft(storage, guest, 102)!;
  assert.equal(restored.trip.title, "Japan [hidden]");
  assert.equal(restored.trip.intake?.notes, "Tokyo");
  assert.doesNotMatch(storage.getItem(recoveryKey)!, /DEMO42/);
  assert.equal(recoverDraft(storage, guest, 100 + recoveryLifetime), undefined);
  keepDraft(storage, { ...trip, title: "Spring in Kyoto" }, null, "Plan", 100);
  assert.equal(recoverDraft(storage, guest, 101)?.trip.title, "Spring in Kyoto");
});
