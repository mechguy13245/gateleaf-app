// Live planner evaluation against the configured provider. Runs the real
// draft → check → repair pipeline on synthetic traveler briefs and reports
// success, latency, streamed-day timing and the issues the check found.
//
//   BEDROCK_PLANNING_MODEL_ID=<model> npx tsx scripts/planning-live.ts \
//     --runs 2 --cases couple,parents --out /tmp/planning-live
//
// It makes real provider calls (cost) and prints no credentials. Outputs
// contain only the synthetic inputs below and the generated outlines.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  planJourney,
  planningModel,
  PlanningError,
  type PlanningEvent,
} from "../src/lib/ai/planning";
import { completeDateDuration } from "../src/lib/planning-dates";
import type { PlanningContext, PlanningPlan } from "../src/lib/planning";

const empty: PlanningContext = {
  timing: "",
  duration: "",
  party: "",
  departure: "",
  interests: "",
  budget: "",
  pace: "",
};

const couplePlan: PlanningPlan = {
  title: "April in Japan: street food, coffee and quiet heritage",
  summary:
    "A relaxed ten days for two: Tokyo's food streets and coffee bars, Kanazawa's old districts and a Kyoto finish.",
  assumptions: ["Dates in April are flexible.", "Nothing is booked."],
  days: [
    { day: 1, place: "Tokyo", base: "Tokyo", activity: "Arrive and settle in; an easy evening in Shinjuku's Omoide Yokocho." },
    { day: 2, place: "Tokyo", base: "Tokyo", activity: "Tsukiji Outer Market snacks, then Asakusa's backstreets and Senso-ji." },
    { day: 3, place: "Tokyo", base: "Tokyo", activity: "Coffee in Omotesando and design shops in Aoyama; Meiji Shrine at dusk." },
    { day: 4, place: "Tokyo to Kanazawa", base: "Kanazawa", activity: "Shinkansen to Kanazawa; Higashi Chaya in the late afternoon." },
    { day: 5, place: "Kanazawa", base: "Kanazawa", activity: "Kenroku-en early, Omicho Market lunch, Nagamachi samurai lanes." },
    { day: 6, place: "Kanazawa to Takayama", base: "Takayama", activity: "Bus via Shirakawa-go to Takayama; evening in Sanmachi Suji." },
    { day: 7, place: "Takayama", base: "Takayama", activity: "Miyagawa Morning Market and Takayama Jinya; sake tasting." },
    { day: 8, place: "Takayama to Kyoto", base: "Kyoto", activity: "Train to Kyoto via Nagoya; Gion and Pontocho in the evening." },
    { day: 9, place: "Kyoto", base: "Kyoto", activity: "Philosopher's Path and Nanzen-ji; coffee near Demachiyanagi." },
    { day: 10, place: "Kyoto", activity: "Nishiki Market and a last coffee before you fly home from Kansai Airport." },
  ],
  questions: [],
};

export const scenarios: Record<
  string,
  { prompt: string; context: PlanningContext; previousPlan?: PlanningPlan }
> = {
  couple: {
    prompt:
      "japan trip in april with my boyfriend, 10 days, we love street food, coffee and quiet heritage, maybe kanazawa and naoshima",
    context: {
      ...empty,
      timing: "april",
      duration: "10 days",
      party: "my boyfriend",
      interests: "street food, coffee and quiet heritage, maybe kanazawa and naoshima",
    },
  },
  dates: {
    prompt:
      "3 to 13 april 2027, tokyo kyoto osaka, food anime photography, 2 lakh each, me and my girlfriend",
    context: completeDateDuration({
      ...empty,
      timing: "3 to 13 april 2027",
      party: "me and my girlfriend",
      interests: "tokyo kyoto osaka, food anime photography",
      budget: "2 lakh each",
    }),
  },
  parents: {
    prompt:
      "7 days in november with my parents, 60s, vegetarian, autumn leaves, not too much walking",
    context: {
      ...empty,
      timing: "november",
      duration: "7 days",
      party: "my parents, 60s",
      interests: "vegetarian, autumn leaves",
      pace: "not too much walking",
    },
  },
  vague: {
    prompt: "Help me plan a journey to Japan.",
    context: {
      ...empty,
      timing: "Flexible",
      duration: "10 days",
      party: "Partner",
      departure: "Delhi",
      interests: "Food, Temples & gardens",
      pace: "Relaxed",
    },
  },
  refine: {
    prompt:
      "japan trip in april with my boyfriend, 10 days, we love street food, coffee and quiet heritage\n\nMy preferences / answers: skip takayama and add one ryokan night",
    context: {
      ...empty,
      timing: "april",
      duration: "10 days",
      party: "my boyfriend",
      interests: "street food, coffee and quiet heritage",
    },
    previousPlan: couplePlan,
  },
};

function option(name: string, fallback: string) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

const runs = Number(option("runs", "1"));
const names = option("cases", Object.keys(scenarios).join(",")).split(",");
const out = option("out", "/tmp/planning-live");
mkdirSync(out, { recursive: true });
const model = planningModel();
const results: unknown[] = [];

for (let run = 0; run < runs; run++)
  for (const name of names) {
    const scenario = scenarios[name];
    const started = Date.now();
    const events: { at: number; event: PlanningEvent }[] = [];
    try {
      const plan = await planJourney(
        scenario.prompt,
        undefined,
        scenario.previousPlan,
        scenario.context,
        (event) => events.push({ at: Date.now() - started, event }),
      );
      const ms = Date.now() - started;
      const firstDay = events.find((item) => item.event.type === "day")?.at;
      const repair = events.find(
        (item) => item.event.type === "stage" && item.event.stage === "repairing",
      );
      const retries = events.filter(
        (item) => item.event.type === "stage" && item.event.stage === "retrying",
      ).length;
      const flagged = [
        ...plan.days.filter((day) => day.activity.includes(" Check: ")).map((day) => `Day ${day.day}`),
        ...plan.assumptions.filter((item) => item.startsWith("Check: ")),
      ];
      const row = {
        model,
        run,
        name,
        ok: true,
        ms,
        firstDayMs: firstDay ?? null,
        retries,
        repairIssues:
          repair && repair.event.type === "stage" && repair.event.stage === "repairing"
            ? repair.event.issues
            : [],
        flagged,
        days: plan.days.length,
        bases: plan.days.map((day) => day.base ?? "-").join(" › "),
        estimates: plan.days.filter((day) => day.estimateUsd).length,
        tips: plan.tips?.length ?? 0,
        transport: !!plan.transport,
      };
      results.push({ ...row, plan, events });
      console.log(JSON.stringify(row));
    } catch (error) {
      const row = {
        model,
        run,
        name,
        ok: false,
        ms: Date.now() - started,
        code: error instanceof PlanningError ? error.code : "unexpected",
        message: error instanceof Error ? error.message : String(error),
      };
      results.push({ ...row, events });
      console.log(JSON.stringify(row));
    }
  }

const file = join(out, `planning-live-${model.replace(/[^a-z0-9.-]/gi, "_")}-${Date.now()}.json`);
writeFileSync(file, JSON.stringify(results, null, 1));
const ok = results.filter((row) => (row as { ok: boolean }).ok).length;
console.log(`${ok}/${results.length} succeeded · ${file}`);
