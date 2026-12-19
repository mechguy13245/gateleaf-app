import assert from "node:assert/strict";
import test from "node:test";
import { newTrip } from "../src/lib/trip";
import {
  budgetOptions,
  dayEstimate,
  formatInr,
  inrRange,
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
    estimateInr: { low: 3000, high: 5000 },
  },
  { day: 2, place: "Tokyo", activity: "Yanaka lanes.", base: "Tokyo" },
  {
    day: 3,
    place: "Tokyo to Kyoto",
    activity: "Shinkansen, then Higashiyama.",
    base: "Kyoto",
    estimateInr: { low: 12000, high: 15000 },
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

test("rupee estimates read as rough ranges and totals only add supplied days", () => {
  assert.equal(formatInr(800), "₹800");
  assert.equal(formatInr(5500), "₹5.5k");
  assert.equal(formatInr(38400), "₹38k");
  assert.equal(formatInr(125000), "₹1.3 lakh");
  assert.equal(inrRange(5000, 7000), "₹5k–7k");
  assert.equal(inrRange(120000, 160000), "₹1.2–1.6 lakh");
  assert.equal(inrRange(80000, 110000), "₹80k–1.1 lakh");
  assert.equal(inrRange(5000, 5000), "₹5k");
  assert.equal(dayEstimate(days[0]), "≈ ₹3k–5k per person · estimate");
  assert.equal(dayEstimate(days[1]), "");
  assert.deepEqual(tripEstimate(days), { low: 15000, high: 20000, days: 2 });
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
    budgetOptions.every((option) => /lakh|Not sure/.test(option.label)),
  );
  assert.deepEqual(
    [...paceOptions],
    ["Relaxed", "Balanced", "Packed", "Not sure yet"],
  );
});
