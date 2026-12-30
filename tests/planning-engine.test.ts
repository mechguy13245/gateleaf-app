import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  BedrockRuntimeClient,
  ConverseCommand,
  ConverseStreamCommand,
} from "@aws-sdk/client-bedrock-runtime";
import type { PlanningContext, PlanningPlan } from "../src/lib/planning";
import {
  defaultBedrockPlanningModel,
  planningBriefTool,
  planningRepairTool,
  planningTool,
} from "../src/lib/ai/planning";
import { GET, POST } from "../src/app/api/plan/route";
import { database } from "../src/lib/server/db";
import { eSimTip } from "../src/lib/plan-check";

const originalEnvironment = { ...process.env };
const directory = mkdtempSync(join(tmpdir(), "gateleaf-planning-engine-"));
const origin = "http://127.0.0.1:3026";
function environment() {
  process.env = { ...originalEnvironment };
  process.env.GATELEAF_DATA_DIR = directory;
  process.env.AI_PROVIDER = "bedrock";
  delete process.env.BEDROCK_MODEL_ID;
  delete process.env.BEDROCK_PLANNING_MODEL_ID;
  delete process.env.AWS_CREDENTIAL_EXPIRATION;
  delete process.env.GATELEAF_DATABASE_URL;
  delete process.env.GATELEAF_ENCRYPTION_KEY;
  delete process.env.GATELEAF_ORIGIN;
  delete process.env.VERCEL;
}
environment();
beforeEach(() => {
  environment();
  database().prepare("DELETE FROM limits WHERE bucket LIKE 'planning-%'").run();
});
after(() => {
  database().close();
  process.env = originalEnvironment;
  rmSync(directory, { recursive: true, force: true });
});

const context: PlanningContext = {
  timing: "april",
  duration: "3 days",
  party: "my boyfriend",
  departure: "New Delhi",
  interests: "food",
  budget: "",
  pace: "Relaxed",
};
const good = (): PlanningPlan => ({
  title: "Three relaxed days",
  summary: "Tokyo and Osaka at an easy pace.",
  assumptions: ["Dates in April are flexible."],
  days: [
    { day: 1, place: "Tokyo", base: "Tokyo", activity: "Asakusa and Senso-ji.", estimateUsd: { low: 35, high: 55 } },
    { day: 2, place: "Tokyo to Osaka", base: "Osaka", activity: "Shinkansen west; Dotonbori in the evening.", estimateUsd: { low: 90, high: 120 } },
    { day: 3, place: "Osaka", activity: "Osaka Castle, then fly home from Kansai Airport.", estimateUsd: { low: 20, high: 45 } },
  ],
  questions: [],
  transport: "Single Shinkansen tickets usually beat a JR Pass for this route.",
  tips: ["Carry some cash.", eSimTip],
});
// Kofuku-ji is in Nara, not Osaka: a known contradiction for the check.
const wrong = (): PlanningPlan => {
  const plan = good();
  plan.days[2] = { ...plan.days[2], activity: "Kofuku-ji, then fly home from Kansai Airport." };
  return plan;
};
const fixedDay = {
  day: 3,
  place: "Osaka",
  activity: "Osaka Castle, then fly home from Kansai Airport.",
  estimateUsd: { low: 20, high: 45 },
};

function request(body: unknown, init: RequestInit & { stream?: boolean } = {}) {
  const { stream = true, ...rest } = init;
  return new Request(origin + "/api/plan", {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/json",
      ...(stream ? { accept: "application/x-ndjson, application/json" } : {}),
    },
    body: JSON.stringify(body),
    ...rest,
  });
}
const planBody = { mode: "plan", prompt: "Three days in Japan with my boyfriend", context };

// A ConverseStream reply that writes the tool input in small pieces.
function streamed(input: unknown, name = planningTool.name, pieces = 9) {
  const text = JSON.stringify(input);
  const size = Math.max(1, Math.ceil(text.length / pieces));
  async function* events() {
    yield { messageStart: { role: "assistant" } };
    yield { contentBlockStart: { contentBlockIndex: 0, start: { toolUse: { toolUseId: "t", name } } } };
    for (let at = 0; at < text.length; at += size)
      yield { contentBlockDelta: { contentBlockIndex: 0, delta: { toolUse: { input: text.slice(at, at + size) } } } };
    yield { contentBlockStop: { contentBlockIndex: 0 } };
    yield { messageStop: { stopReason: "tool_use" } };
  }
  return { stream: events() };
}
function single(input: unknown, name = planningTool.name) {
  return {
    stopReason: "tool_use",
    output: { message: { role: "assistant", content: [{ toolUse: { toolUseId: "t", name, input } }] } },
  };
}
async function events(response: Response) {
  return (await response.text())
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record<string, unknown> & { type: string });
}
function activeLeases() {
  return database()
    .prepare("SELECT COUNT(*) AS n FROM limits WHERE bucket LIKE 'planning-active/%'")
    .get()?.n;
}
type Sent = { command: ConverseCommand | ConverseStreamCommand; signal: AbortSignal };
function mockBedrock(
  t: { mock: { method: (...args: never[]) => { mock: { callCount(): number } } } },
  reply: (sent: Sent, index: number) => unknown,
) {
  const sent: Sent[] = [];
  const mock = (t.mock.method as unknown as (
    object: unknown,
    name: string,
    fn: (...args: unknown[]) => unknown,
  ) => { mock: { callCount(): number } })(
    BedrockRuntimeClient.prototype,
    "send",
    async (...args: unknown[]) => {
      const item = {
        command: args[0] as ConverseCommand | ConverseStreamCommand,
        signal: (args[1] as { abortSignal: AbortSignal }).abortSignal,
      };
      sent.push(item);
      return reply(item, sent.length - 1);
    },
  );
  return { sent, mock };
}

test("a streamed plan sends real stages and each finished day before the validated plan", async (t) => {
  const { sent } = mockBedrock(t, () => streamed({ outcome: "plan", plan: good() }));
  const response = await POST(request(planBody));
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /application\/x-ndjson/);
  assert.match(response.headers.get("cache-control") ?? "", /no-store.*no-transform/);
  const list = await events(response);
  assert.deepEqual(
    list.map((event) => (event.type === "stage" ? `stage:${event.stage}` : event.type)),
    ["stage:drafting", "title", "day", "day", "day", "stage:finishing", "stage:checking", "plan"],
  );
  assert.deepEqual(
    list.filter((event) => event.type === "day").map((event) => (event.day as { day: number }).day),
    [1, 2, 3],
  );
  assert.deepEqual(list.at(-1)?.plan, good());
  // The default planning model, with fine-grained tool streaming so days
  // arrive as they are written rather than all at the end.
  assert.equal(sent.length, 1);
  assert.ok(sent[0].command instanceof ConverseStreamCommand);
  assert.equal(sent[0].command.input.modelId, defaultBedrockPlanningModel);
  assert.deepEqual(sent[0].command.input.additionalModelRequestFields, {
    anthropic_beta: ["fine-grained-tool-streaming-2025-05-14"],
  });
  assert.equal(activeLeases(), 0);
});

test("one targeted repair fixes a contradiction the check found, and the wait says so", async (t) => {
  const { sent } = mockBedrock(t, ({ command }, index) => {
    if (index === 0) return streamed({ outcome: "plan", plan: wrong() });
    assert.equal(command.input.toolConfig?.toolChoice?.tool?.name, planningRepairTool.name);
    const message = command.input.messages?.[0].content?.[0].text ?? "";
    assert.match(message, /Kofuku-ji is in Nara/);
    assert.match(message, /Return complete replacements only for the days you change/);
    return streamed({ days: [fixedDay] }, planningRepairTool.name);
  });
  const list = await events(await POST(request(planBody)));
  const repairing = list.find((event) => event.stage === "repairing");
  assert.deepEqual(repairing?.issues, ["Day 3 place"]);
  assert.ok(list.some((event) => event.type === "day" && event.repaired === true));
  const plan = list.at(-1)?.plan as PlanningPlan;
  assert.equal(plan.days[2].activity, fixedDay.activity);
  assert.ok(plan.days.every((day) => !day.activity.includes("Check:")));
  assert.equal(sent.length, 2);
});

test("a repair that doesn't resolve the problem leaves it flagged, never hidden", async (t) => {
  mockBedrock(t, (_, index) =>
    index === 0
      ? streamed({ outcome: "plan", plan: wrong() })
      : streamed({ days: [wrong().days[2]] }, planningRepairTool.name),
  );
  const plan = (await events(await POST(request(planBody)))).at(-1)?.plan as PlanningPlan;
  assert.match(plan.days[2].activity, /Check: Kofuku-ji is in Nara, not Osaka\./);
});

test("an unusable first draft is retried once with an honest notice", async (t) => {
  const { sent } = mockBedrock(t, (_, index) =>
    index === 0
      ? streamed({ outcome: "plan", plan: { days: [] } })
      : streamed({ outcome: "plan", plan: good() }),
  );
  const list = await events(await POST(request(planBody)));
  const stages = list.filter((event) => event.type === "stage").map((event) => event.stage);
  assert.deepEqual(stages.slice(0, 3), ["drafting", "retrying", "drafting"]);
  assert.deepEqual(list.at(-1)?.plan, good());
  assert.equal(sent.length, 2);
});

test("a second unusable draft ends with a clear in-stream error and a released lease", async (t) => {
  mockBedrock(t, () => streamed({ outcome: "plan", plan: null }));
  const last = (await events(await POST(request(planBody)))).at(-1);
  assert.equal(last?.type, "error");
  assert.equal(last?.code, "planning_response");
  assert.match(String(last?.error), /hit a snag/);
  assert.doesNotMatch(String(last?.error), /trip length/);
  assert.equal(activeLeases(), 0);
});

test("the planning model is explicit and never falls back to another model", async (t) => {
  process.env.BEDROCK_PLANNING_MODEL_ID = "unenabled-planning-model";
  const { sent } = mockBedrock(t, () => {
    const error = new Error("You don't have access to the model with the specified model ID.");
    error.name = "AccessDeniedException";
    throw error;
  });
  const last = (await events(await POST(request(planBody)))).at(-1);
  assert.equal(last?.type, "error");
  assert.equal(last?.code, "planning_access");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].command.input.modelId, "unenabled-planning-model");
  const status = await (await GET()).json();
  assert.equal(status.planningModel, "unenabled-planning-model");
});

test("brief extraction stays on the reader model while plans use the planning model", async (t) => {
  process.env.BEDROCK_MODEL_ID = "reader-model";
  const { sent } = mockBedrock(t, ({ command }) =>
    command.input.toolConfig?.toolChoice?.tool?.name === planningBriefTool.name
      ? single({ outcome: "brief", brief: { context: {} } }, planningBriefTool.name)
      : single({ outcome: "plan", plan: good() }),
  );
  const brief = await POST(request({ mode: "brief", prompt: "Japan" }, { stream: false }));
  assert.equal(brief.status, 200);
  const plan = await POST(request(planBody, { stream: false }));
  assert.deepEqual(await plan.json(), { plan: good() });
  assert.equal(sent[0].command.input.modelId, "reader-model");
  assert.ok(sent[1].command instanceof ConverseCommand);
  assert.equal(sent[1].command.input.modelId, defaultBedrockPlanningModel);
});

test("older clients keep one JSON response, with the same check and repair", async (t) => {
  const { sent } = mockBedrock(t, (_, index) =>
    index === 0
      ? single({ outcome: "plan", plan: wrong() })
      : single({ days: [fixedDay] }, planningRepairTool.name),
  );
  const response = await POST(request(planBody, { stream: false }));
  assert.match(response.headers.get("content-type") ?? "", /application\/json/);
  const { plan } = (await response.json()) as { plan: PlanningPlan };
  assert.equal(plan.days[2].activity, fixedDay.activity);
  assert.equal(sent.length, 2);
  assert.ok(sent.every((item) => item.command instanceof ConverseCommand));
});

test("stopping mid-stream aborts provider work, publishes no plan and releases the lease", async (t) => {
  const controller = new AbortController();
  mockBedrock(t, ({ signal }) => {
    async function* events() {
      yield { contentBlockStart: { contentBlockIndex: 0, start: { toolUse: { toolUseId: "t", name: planningTool.name } } } };
      yield { contentBlockDelta: { contentBlockIndex: 0, delta: { toolUse: { input: '{"outcome":"plan","plan":{"title":"Half' } } } };
      const cancelled = new Promise((_, reject) =>
        signal.addEventListener("abort", () => reject(new Error("provider cancelled")), { once: true }),
      );
      // The traveler presses Stop while the draft is being written.
      controller.abort();
      await cancelled;
    }
    return { stream: events() };
  });
  const response = await POST(request(planBody, { signal: controller.signal }));
  const list = await events(response).catch(() => []);
  assert.equal(list.some((event) => event.type === "plan"), false);
  for (let wait = 0; wait < 50 && activeLeases() !== 0; wait++)
    await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(activeLeases(), 0);
});

for (const [duration, count] of [["3 days", 2], ["three days", 4], ["3-day trip", 2]] as const) {
  test(`repair a ${count}-day outline for a brief of ${duration}`, async (t) => {
    const plan = good();
    if (count === 2) plan.days.pop();
    else plan.days.push({ day: 4, place: "Osaka", activity: "Explore Osaka." });
    mockBedrock(t, (_, index) => index === 0
      ? streamed({ outcome: "plan", plan })
      : streamed({ days: good().days }, planningRepairTool.name));
    const list = await events(await POST(request({ ...planBody, context: { ...context, duration } })));
    assert.deepEqual(list.at(-1)?.plan, good());
  });
}

test("a length repair missing a day's activity leaves the draft flagged", async (t) => {
  const plan = good();
  plan.days.pop();
  mockBedrock(t, (_, index) => index === 0
    ? streamed({ outcome: "plan", plan })
    : streamed({ days: [...plan.days, { day: 3, place: "Osaka" }] }, planningRepairTool.name));
  const result = (await events(await POST(request(planBody)))).at(-1)?.plan as PlanningPlan;
  assert.deepEqual(result.days, plan.days);
  assert.match(result.assumptions.join(" "), /2 days, but your brief says 3/);
});
