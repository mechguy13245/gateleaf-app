import assert from "node:assert/strict";
import { test } from "node:test";
import type { PlanningContext, PlanningPlan } from "../src/lib/planning";
import { planningPlanSchema } from "../src/lib/planning";
import {
  bookingClaim,
  checkPlan,
  eSimTip,
  findPlaces,
  flagRemaining,
  tidyPlan,
} from "../src/lib/plan-check";
import { cleanText, clip, normalizeDay, normalizePlan, readPlanReply } from "../src/lib/plan-normalize";
import { createPlanScanner } from "../src/lib/ai/plan-stream";

const context = (values: Partial<PlanningContext> = {}): PlanningContext => ({
  timing: "april",
  duration: "",
  party: "my boyfriend",
  departure: "New Delhi",
  interests: "",
  budget: "",
  pace: "",
  ...values,
});
const outline = (days: PlanningPlan["days"], summary = "A provisional outline."): PlanningPlan => ({
  title: "Japan draft",
  summary,
  assumptions: [],
  days,
  questions: [],
});
const kinds = (plan: PlanningPlan, values: Partial<PlanningContext> = {}, request = "Japan trip") =>
  checkPlan(plan, { request, context: context(values) }).map((issue) => `${issue.kind}:${issue.day ?? "-"}`);

test("the ICP test's route mistakes are found: a ferry island on the way and a route that doubles back", () => {
  const plan = outline([
    { day: 1, place: "Tokyo to Kanazawa", base: "Kanazawa", activity: "Shinkansen to Kanazawa." },
    { day: 2, place: "Kanazawa to Hiroshima via Naoshima", base: "Hiroshima", activity: "Chichu Art Museum on the way." },
    { day: 3, place: "Naoshima to Kyoto (via Hiroshima)", base: "Kyoto", activity: "Evening in Gion." },
  ], "Kanazawa, Naoshima, Hiroshima and Kyoto.");
  const issues = checkPlan(plan, { request: "x", context: context() });
  const day2 = issues.filter((issue) => issue.day === 2);
  assert.equal(day2.length, 1, "one issue per island per day");
  assert.equal(day2[0].kind, "route");
  assert.match(day2[0].detail, /Naoshima.*ferry from Uno \(Okayama\) or Takamatsu/);
  assert.ok(issues.some((issue) => issue.day === 3 && /doubles back/.test(issue.detail)));
  // Reached through a ferry town, the same island is fine.
  assert.deepEqual(
    kinds(outline([
      { day: 1, place: "Okayama", base: "Okayama", activity: "Korakuen garden." },
      { day: 2, place: "Okayama to Naoshima", base: "Naoshima", activity: "Train to Uno, ferry to Naoshima, Chichu Art Museum." },
      { day: 3, place: "Naoshima", base: "Naoshima", activity: "Ferry to Teshima Art Museum and back." },
    ], "Okayama, Naoshima and Teshima.")),
    [],
  );
});

test("a summary that mentions a day trip the days don't contain is found", () => {
  const plan = outline(
    [
      { day: 1, place: "Tokyo", base: "Tokyo", activity: "Asakusa." },
      { day: 2, place: "Kyoto", base: "Kyoto", activity: "Gion." },
    ],
    "Tokyo and Kyoto form the main bases; a Hiroshima day-trip and a mountain stay offer variety without rushing.",
  );
  assert.deepEqual(kinds(plan), ["summary:-"]);
  // Dropped or arrival-only places are not claims about the days.
  assert.deepEqual(
    kinds(outline(plan.days, "We skipped Takayama. Fly into Osaka, then Tokyo and Kyoto.")),
    [],
  );
});

test("booking claims are found, but advice to book and plain choices are not", () => {
  assert.ok(bookingClaim("Check into your booked ryokan."));
  assert.ok(bookingClaim("Your hotel in Shinjuku has been reserved."));
  assert.ok(bookingClaim("We've booked a kaiseki dinner."));
  for (const fine of [
    "Nothing is booked; check availability yourself.",
    "Book the ryokan early in April.",
    "Reserved seats on the Shinkansen are worth it.",
    "Duration of 10 days is confirmed by the traveler.",
    "Keep your booking confirmation handy.",
  ])
    assert.equal(bookingClaim(fine), undefined, fine);
});

test("places in the wrong city or neighbourhood are found", () => {
  const plan = outline([
    { day: 1, place: "Tokyo", base: "Tokyo", activity: "Morning coffee at Koffee Mameya in Shimokitazawa, then vintage shops." },
    { day: 2, place: "Tokyo", base: "Tokyo", activity: "Fushimi Inari at dawn." },
    { day: 3, place: "Tokyo to Kyoto", base: "Kyoto", activity: "Café Bibliotic Hello! on the Philosopher's Path, then Nanzen-ji." },
    { day: 4, place: "Kyoto to Osaka", base: "Osaka", activity: "Visit Kofuku-ji and walk Dotonbori." },
  ], "Tokyo, Kyoto and Osaka.");
  const issues = checkPlan(plan, { request: "x", context: context() });
  const text = issues.map((issue) => issue.detail).join("\n");
  assert.match(text, /Koffee Mameya at Shimokitazawa, but it is in Omotesando/);
  assert.match(text, /Bibliotic Hello at Philosopher's Path, but it is on Nijo-dori in central Kyoto/);
  assert.match(text, /Kofuku-ji under (?:Kyoto|Osaka), but Kofuku-ji is in Nara/);
  assert.match(text, /Day 2 sleeps in Tokyo but includes Fushimi Inari, which is in Kyoto/);
  assert.equal(issues.length, 4);
});

test("repeats, low-walking stairs and vegetarian gaps are found for the parents' brief", () => {
  const parents = { duration: "3 days", party: "my parents, 60s", interests: "vegetarian, autumn leaves", pace: "not too much walking" };
  const plan = outline([
    { day: 1, place: "Kyoto", base: "Kyoto", activity: "Arashiyama: bamboo grove and Tenryu-ji. Sushi dinner in Gion." },
    { day: 2, place: "Kyoto", base: "Kyoto", activity: "Fushimi Inari's full hike to the summit." },
    { day: 3, place: "Kyoto", base: "Kyoto", activity: "Arashiyama again for the river." },
  ], "Kyoto in autumn.");
  assert.deepEqual(kinds(plan, parents, "7 days with my parents"), [
    "diet:1",
    "mobility:2",
    "repeat:3",
  ]);
  // A caveat that keeps to the easy part is enough.
  const easy = outline([
    { day: 1, place: "Kyoto", base: "Kyoto", activity: "Fushimi Inari: stay at the lower gates near the main shrine. Tofu lunch." },
    { day: 2, place: "Kyoto", base: "Kyoto", activity: "Shojin ryori lunch and the Tofuku-ji maples." },
    { day: 3, place: "Nara day trip", base: "Kyoto", activity: "Todai-ji and Kofuku-ji, vegetarian lunch." },
  ], "Kyoto and a Nara day trip.");
  assert.deepEqual(kinds(easy, parents, "7 days with my parents"), []);
});

test("live false alarms stay quiet: comparisons, airports, shared names and unknown towns", () => {
  const plan = outline([
    { day: 1, place: "Tokyo", base: "Tokyo", activity: "Nezu Shrine, quieter than major Kyoto shrines. Kobe beef or Hiroshima-style okonomiyaki for dinner." },
    { day: 2, place: "Kamakura day trip", base: "Tokyo", activity: "The Great Buddha at Kotoku-in and Hase-dera." },
    { day: 3, place: "Tokyo to Kyoto", base: "Kyoto", activity: "Shinkansen west." },
    { day: 4, place: "Nara day trip", base: "Kyoto", activity: "Todai-ji's Great Buddha and Nara Park." },
    { day: 5, place: "Kyoto to Hiroshima", base: "Hiroshima", activity: "Stop at Himeji Castle on the way." },
    { day: 6, place: "Hiroshima to Yamashiro Onsen", base: "Yamashiro Onsen", activity: "Ryokan night; no need to route through Kyoto." },
    { day: 7, place: "Kanazawa", base: "Kanazawa", activity: "Higashiyama's Higashi Chaya district and Kenroku-en." },
    { day: 8, place: "Kanazawa", activity: "Last stroll, then Shinkansen to Tokyo for your flight home." },
  ], "Tokyo (3 days), Kamakura, Kyoto, Nara, Hiroshima and Kanazawa.");
  assert.deepEqual(kinds(plan, { duration: "8 days" }), []);
});

test("a travel day that passes beyond its destination is found", () => {
  const plan = outline([
    { day: 1, place: "Kyoto", base: "Kyoto", activity: "Gion." },
    { day: 2, place: "Kyoto to Hakone", base: "Hakone", activity: "Shinkansen to Tokyo, then back to Hakone by train." },
  ], "Kyoto and Hakone.");
  assert.deepEqual(kinds(plan), ["route:2"]);
});

test("trip length must match the brief, up to the 21-day draft limit", () => {
  const days = (count: number) =>
    Array.from({ length: count }, (_, index) => ({ day: index + 1, place: "Tokyo", base: "Tokyo", activity: "A walk." }));
  assert.deepEqual(kinds(outline(days(10)), { duration: "11 days" }), ["length:-"]);
  assert.deepEqual(kinds(outline(days(21)), { duration: "30 days" }), []);
  assert.deepEqual(
    kinds({ ...outline(days(11)), title: "A 10-day trip" }, { duration: "11 days" }),
    ["length:-"],
  );
  // A refinement that changes the length is not held to the old brief.
  assert.deepEqual(
    checkPlan(outline(days(7)), { request: "Make it 7 days", context: context({ duration: "10 days" }), refining: true }),
    [],
  );
});

test("tidying drops questions about details already given, offers to book and fills bases and vetted tips", () => {
  const plan: PlanningPlan = {
    ...outline([
      { day: 1, place: "Tokyo", activity: "Arrive." },
      { day: 2, place: "Tokyo to Kyoto", activity: "Shinkansen." },
      { day: 3, place: "Nara day trip", activity: "Todai-ji." },
      { day: 4, place: "Kyoto", base: "Kyoto (Gion)", activity: "Fly home from Kansai Airport." },
    ]),
    questions: [
      "How many days do you have?",
      "Would you like us to book a ryokan?",
      "Do you prefer gardens or markets?",
    ],
  };
  const tidied = tidyPlan(plan, { request: "Japan", context: context({ duration: "4 days", interests: "vegetarian" }) });
  assert.deepEqual(tidied.days.map((day) => day.base), ["Tokyo", "Kyoto", "Kyoto", undefined]);
  assert.deepEqual(tidied.questions, ["Do you prefer gardens or markets?"]);
  assert.match(tidied.tips?.[0] ?? "", /dashi.*shojin ryori/i);
  assert.ok(tidied.tips?.includes(eSimTip));
  assert.equal(planningPlanSchema.safeParse(tidied).success, true);
});

test("issues the repair couldn't fix are flagged where the traveler reads them", () => {
  const plan = outline(
    [
      { day: 1, place: "Tokyo", base: "Tokyo", activity: "Asakusa." },
      { day: 2, place: "Osaka", base: "Osaka", activity: "Visit Kofuku-ji." },
    ],
    "Tokyo and Osaka. A Hiroshima day trip.",
  );
  const issues = checkPlan(plan, { request: "x", context: context() });
  const flagged = flagRemaining(plan, issues);
  assert.equal(flagged.summary, "Tokyo and Osaka.");
  assert.match(flagged.days[1].activity, /^Visit Kofuku-ji\. Check: Kofuku-ji is in Nara, not Osaka\.$/);
  assert.equal(planningPlanSchema.safeParse(flagged).success, true);
});

test("place matching prefers the longest name and ignores food named after a city", () => {
  const names = (text: string) => findPlaces(text).map((match) => match.entry.name);
  assert.deepEqual(names("Ohara Museum of Art"), ["Ohara Museum of Art"]);
  assert.deepEqual(names("Kobe beef in Ginza"), ["Ginza"]);
  assert.deepEqual(names("Kōfuku-ji and Kofukuji"), ["Kofuku-ji", "Kofuku-ji"]);
});

test("normalization clips at word boundaries and strips links instead of failing", () => {
  assert.equal(clip("One two three four five", 12), "One two…");
  assert.equal(clip("First sentence. Second sentence is longer.", 30), "First sentence.");
  assert.equal(cleanText("See [this](https://x.invalid) and www.y.invalid now", 200), "See this and now");
  assert.equal(cleanText("Mobile data: get an eSIM", 200), "Mobile data – get an eSIM");
  assert.equal(normalizeDay({ day: 9, place: "Day 3: Kyoto", activity: "" }, 2)?.activity, "Time to explore Kyoto at your own pace.");
  assert.equal(normalizePlan({ title: "x", days: [] }), null);
  assert.deepEqual(readPlanReply({ outcome: "outside_scope", plan: null }), { outcome: "outside_scope" });
  assert.deepEqual(readPlanReply({ outcome: "outside_scope", plan: { days: [] } }), { outcome: "invalid" });
  const flat = readPlanReply({ title: "Flat", summary: "s", days: [{ place: "Tokyo", activity: "Walk." }] });
  assert.equal(flat.outcome, "plan");
});

test("the stream scanner returns each finished day once, whatever the chunking", () => {
  const json = JSON.stringify({
    outcome: "plan",
    plan: {
      title: 'A "quoted" title',
      days: [
        { day: 1, place: "Tokyo", activity: 'Say "days": [ in a string, {not} a key.' },
        { day: 2, place: "Kyoto", activity: "Gion." },
      ],
      summary: "Two days.",
    },
  });
  for (const size of [1, 3, 17, json.length]) {
    const scanner = createPlanScanner();
    const days: unknown[] = [];
    let title: string | undefined;
    let done = false;
    for (let at = 0; at < json.length; at += size) {
      const parts = scanner.push(json.slice(at, at + size));
      days.push(...parts.days);
      title ??= parts.title;
      done ||= !!parts.daysDone;
    }
    assert.equal(days.length, 2, `chunk ${size}`);
    assert.equal((days[0] as { activity: string }).activity, 'Say "days": [ in a string, {not} a key.');
    assert.equal(title, 'A "quoted" title');
    assert.equal(done, true);
  }
  // A plan sent as one JSON string has no streamable days, and that's fine.
  const quoted = createPlanScanner();
  assert.deepEqual(quoted.push(JSON.stringify({ plan: JSON.stringify({ days: [{ day: 1 }] }) })).days, []);
});

test("known rail transfers through the mountains are not mistaken for detours", () => {
  const plan = outline([
    { day: 1, place: "Tokyo", base: "Tokyo", activity: "Asakusa." },
    { day: 2, place: "Tokyo to Takayama", base: "Takayama", activity: "Shinkansen to Nagoya, then the Hida limited express to Takayama." },
    { day: 3, place: "Takayama to Kanazawa", base: "Kanazawa", activity: "Bus via Shirakawa-go." },
  ], "Tokyo, Takayama, Shirakawa-go and Kanazawa.");
  assert.deepEqual(kinds(plan), []);
  // Tokyo is not a transfer for Hakone when arriving from Kyoto.
  assert.deepEqual(
    kinds(outline([
      { day: 1, place: "Kyoto", base: "Kyoto", activity: "Gion." },
      { day: 2, place: "Kyoto to Hakone", base: "Hakone", activity: "Change at Odawara for Hakone-Yumoto." },
    ], "Kyoto and Hakone.")),
    [],
  );
});

test("a near-miss spelling of a nearby place is found, but a real town elsewhere is not 'corrected'", () => {
  const plan = outline([
    { day: 1, place: "Kyoto", base: "Kyoto", activity: "Kurama/Kibibe hike, then Tenryu temple in Arashiyama." },
    { day: 2, place: "Hikone day trip", base: "Kyoto", activity: "Hikone Castle and the lake shore." },
  ], "Kyoto and a Hikone day trip.");
  const issues = checkPlan(plan, { request: "x", context: context() });
  assert.deepEqual(issues.map((issue) => `${issue.kind}:${issue.day}`), ["place:1"]);
  assert.match(issues[0].detail, /"Kibibe".*misspelling of Kibune/);
});

test("in a refinement only the latest paragraph can change the trip length", () => {
  const days = Array.from({ length: 7 }, (_, index) => ({ day: index + 1, place: "Tokyo", base: "Tokyo", activity: "A walk." }));
  const request = "10 days in Japan with my boyfriend\n\nskip takayama and add one ryokan night";
  assert.deepEqual(
    checkPlan(outline(days), { request, context: context({ duration: "10 days" }), refining: true }).map((issue) => issue.kind),
    ["length"],
  );
});

test("a flight home from Osaka Itami, which has no international flights, is found", () => {
  const home = outline([
    { day: 1, place: "Kyoto", base: "Kyoto", activity: "Fushimi Inari early, then Gion." },
    {
      day: 2,
      place: "Kyoto to Delhi",
      activity:
        "Morning free in Kyoto. Travel to Osaka-Itami or Kansai International Airport by limousine bus or Haruka Express, then fly home to Delhi.",
    },
  ]);
  const issues = checkPlan(home, { request: "Japan trip", context: context() }).filter((issue) =>
    /Itami/.test(issue.detail),
  );
  assert.equal(issues.length, 1);
  assert.equal(issues[0].kind, "route");
  assert.equal(issues[0].day, 2);
  assert.match(issues[0].caution, /Kansai International \(KIX\)/);
  // A domestic hop from Itami that connects in Tokyo is a real option.
  const hop = outline([
    { day: 1, place: "Osaka", base: "Osaka", activity: "Dotonbori in the evening." },
    {
      day: 2,
      place: "Osaka to Delhi",
      activity: "Fly from Itami to Haneda, then connect to your flight home to Delhi.",
    },
  ]);
  assert.equal(
    checkPlan(hop, { request: "Japan trip", context: context() }).filter((issue) => /Itami/.test(issue.detail)).length,
    0,
  );
});

test("an explicit new length supersedes the old brief and is checked", () => {
  const plan = outline([{ day: 1, place: "Tokyo", activity: "Explore Ueno." }]);
  const input = { request: "Japan for one day\n\nMake it three days", context: context({ duration: "1 day" }), refining: true };
  const length = checkPlan(plan, input).find((issue) => issue.kind === "length");
  assert.match(length?.caution ?? "", /brief says 3/);
});
