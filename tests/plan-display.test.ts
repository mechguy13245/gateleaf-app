import assert from "node:assert/strict";
import test from "node:test";
import { newTrip } from "../src/lib/trip";
import {
  budgetOptions,
  dayEstimate,
  interestOptions,
  joinInterests,
  paceOptions,
  planTripTitle,
  refineExample,
  refinePrompt,
  requestText,
  routeLabel,
  routeStops,
  splitInterests,
  tripEstimate,
  usdRange,
} from "../src/lib/planning-draft";
import {
  planningContextSchema,
  planningPlanSchema,
  type PlanningPlan,
} from "../src/lib/planning";

const days: PlanningPlan["days"] = [
  {
    day: 1,
    place: "Tokyo · Asakusa",
    activity: "Arrive and walk to Sensō-ji.",
    base: "Tokyo",
    estimateUsd: { low: 35, high: 55 },
  },
  { day: 2, place: "Tokyo", activity: "Yanaka lanes.", base: "Tokyo" },
  {
    day: 3,
    place: "Tokyo to Kyoto",
    activity: "Shinkansen, then Higashiyama.",
    base: "Kyoto",
    estimateUsd: { low: 130, high: 165 },
  },
  { day: 4, place: "Kyoto", activity: "Philosopher's Path.", base: "kyoto" },
  { day: 5, place: "Osaka to Kansai Airport", activity: "Fly home." },
];
const plan: PlanningPlan = {
  title: "April in Japan: Street Food, Coffee & Quiet Heritage",
  summary: "A relaxed route.",
  assumptions: ["Dates are flexible."],
  days,
  questions: [],
};

test("a reworked request keeps the traveler's own words, without machine labels", () => {
  const prompt = refinePrompt(
    "japan trip in april with my boyfriend",
    "  skip takayama, swap in naoshima  ",
  );
  assert.equal(
    prompt,
    "japan trip in april with my boyfriend\n\nskip takayama, swap in naoshima",
  );
  assert.doesNotMatch(prompt, /My preferences|answers:/);
  assert.equal(refinePrompt(" Japan ", "  "), "Japan");
  // Older drafts saved the label; the request box shows only their words.
  assert.equal(
    requestText("Japan\n\nMy preferences / answers: Tokyo only, please."),
    "Japan\n\nTokyo only, please.",
  );
});

test("a new plan renames the trip unless the traveler named it", () => {
  const fresh = newTrip();
  assert.equal(planTripTitle(fresh, plan), plan.title);
  const planned = {
    ...fresh,
    title: plan.title,
    planning: { prompt: "Japan", plan },
  };
  assert.equal(
    planTripTitle(planned, { title: "April in Japan: Coffee, Food & Art" }),
    "April in Japan: Coffee, Food & Art",
  );
  assert.equal(
    planTripTitle(
      { ...planned, title: "Our April trip" },
      { title: "April in Japan: Coffee, Food & Art" },
    ),
    "Our April trip",
  );
});

test("the route strip groups consecutive overnight cities and skips days without one", () => {
  const stops = routeStops(days);
  assert.deepEqual(stops, [
    { base: "Tokyo", nights: 2 },
    { base: "Kyoto", nights: 2 },
  ]);
  assert.equal(routeLabel(stops), "Tokyo · 2 nights → Kyoto · 2");
  assert.equal(routeLabel([{ base: "Hakone", nights: 1 }]), "Hakone · 1 night");
  assert.deepEqual(
    routeStops([
      { day: 1, place: "Tokyo", activity: "x", base: "Tokyo" },
      { day: 2, place: "Kyoto", activity: "x", base: "Kyoto" },
      { day: 3, place: "Tokyo", activity: "x", base: "Tokyo" },
    ]).map((stop) => stop.base),
    ["Tokyo", "Kyoto", "Tokyo"],
  );
});

test("dollar estimates read as rough ranges and totals only add supplied days", () => {
  assert.equal(usdRange(45, 70), "$45–70");
  assert.equal(usdRange(1240, 1980), "$1,240–1,980");
  assert.equal(usdRange(60, 60), "$60");
  assert.equal(usdRange(59.6, 60.2), "$60");
  assert.equal(dayEstimate(days[0]), "≈ $35–55 per person · estimate");
  assert.equal(dayEstimate(days[1]), "");
  assert.deepEqual(tripEstimate(days), { low: 165, high: 220, days: 2 });
});

test("outlines saved with rupee estimates read as dollars at the fixed rate", () => {
  const saved = {
    ...plan,
    days: [
      { ...days[0], estimateUsd: undefined, estimateInr: { low: 3000, high: 5000 } },
      { day: 2, place: "Tokyo", activity: "Yanaka lanes.", estimateInr: { low: 0, high: 0 } },
      { day: 3, place: "Kyoto", activity: "Gion.", estimateInr: { low: 12000, high: 15000 }, estimateUsd: { low: 120, high: 170 } },
    ],
  };
  delete (saved.days[0] as { estimateUsd?: unknown }).estimateUsd;
  const result = planningPlanSchema.parse(saved);
  assert.deepEqual(result.days[0].estimateUsd, { low: 32, high: 54 });
  assert.equal("estimateInr" in result.days[0], false);
  // A zero estimate is dropped; a day that already has dollars keeps them.
  assert.equal(result.days[1].estimateUsd, undefined);
  assert.deepEqual(result.days[2].estimateUsd, { low: 120, high: 170 });
  assert.equal(dayEstimate(result.days[0]), "≈ $32–54 per person · estimate");
});

test("older outlines without bases, estimates, transport or tips stay valid and show no extras", () => {
  const older = {
    ...plan,
    days: days.map((day) => ({
      day: day.day,
      place: day.place,
      activity: day.activity,
    })),
  };
  assert.equal(planningPlanSchema.safeParse(older).success, true);
  assert.deepEqual(routeStops(older.days), []);
  assert.equal(tripEstimate(older.days), null);
  assert.equal(dayEstimate(older.days[0]), "");
});

test("the rework placeholder follows this brief and never suggests another trip length", () => {
  const example = refineExample(
    {
      duration: "10 days",
      interests: "street food, coffee and quiet heritage",
    },
    plan,
  );
  assert.equal(
    example,
    "More time in Kyoto, a slower Day 3 and more street food.",
  );
  assert.doesNotMatch(example, /seven|\b\d+ days?\b/i);
  assert.equal(
    refineExample(
      {},
      {
        days: [
          { day: 1, place: "Tokyo (Narita or Haneda)", activity: "x" },
          { day: 2, place: "Kanazawa to Takayama", activity: "x" },
        ],
      },
    ),
    "More time in Kanazawa, a slower Day 1 and one free afternoon.",
  );
  assert.equal(
    refineExample({ interests: "Not sure yet" }, { days: [days[0]] }),
    "More time in Tokyo, a slower Day 1 and one free afternoon.",
  );
});

test("interest chips keep the traveler's other words and fit the brief field", () => {
  const split = splitInterests(
    "food, Onsen, street food and izakayas, good coffee",
  );
  assert.deepEqual(split, {
    chosen: ["Food", "Onsen"],
    other: "street food and izakayas, good coffee",
  });
  assert.equal(
    joinInterests(["Onsen", "Food"], split.other),
    "Food, Onsen, street food and izakayas, good coffee",
  );
  assert.deepEqual(splitInterests("street food, coffee and quiet heritage"), {
    chosen: [],
    other: "street food, coffee and quiet heritage",
  });
  assert.equal(
    joinInterests([...interestOptions], "x".repeat(400)).length,
    240,
  );
  assert.equal(joinInterests([], "  "), "");
});

test("budget and pace choices are plain, optional brief text", () => {
  for (const { value } of budgetOptions)
    assert.equal(
      planningContextSchema.safeParse({ budget: value }).success,
      true,
      value,
    );
  assert.ok(budgetOptions.some((option) => option.value === "Not sure yet"));
  assert.ok(
    budgetOptions.every((option) => /^(?:Under )?\$[\d,]+(?:–[\d,]+|\+)?$|^Not sure yet$/.test(option.label)),
  );
  assert.deepEqual(
    budgetOptions.map((option) => option.label),
    ["Under $1,000", "$1,000–2,000", "$2,000–3,000", "$3,000+", "Not sure yet"],
  );
  assert.deepEqual(
    [...paceOptions],
    ["Relaxed", "Balanced", "Packed", "Not sure yet"],
  );
});
