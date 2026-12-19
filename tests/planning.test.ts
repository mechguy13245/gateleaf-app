import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  BedrockRuntimeClient,
  ConverseCommand,
} from "@aws-sdk/client-bedrock-runtime";
import {
  planningContextSchema,
  planningPlanSchema,
  planningRequestSchema,
  type PlanningPlan,
} from "../src/lib/planning";
import {
  planJourney,
  PlanningError,
  planningInstructions,
  planningTool,
} from "../src/lib/ai/planning";
import { GET, POST } from "../src/app/api/plan/route";
import { database, digest } from "../src/lib/server/db";
import {
  acquirePlanning,
  planningLimits,
  planningNetwork,
  PlanningAdmissionError,
  releasePlanning,
} from "../src/lib/server/planning-admission";

const originalEnvironment = { ...process.env };
const directory = mkdtempSync(join(tmpdir(), "gateleaf-planning-"));
const origin = "http://127.0.0.1:3026";
const url = origin + "/api/plan";
function environment() {
  process.env = { ...originalEnvironment };
  process.env.GATELEAF_DATA_DIR = directory;
  process.env.AI_PROVIDER = "anthropic";
  process.env.ANTHROPIC_API_KEY = "planning-test-key";
  process.env.ANTHROPIC_MODEL_ID = "planning-test-model";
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

function plan() {
  return {
    title: "A relaxed first visit to Japan",
    summary: "A provisional route through Tokyo and Kyoto, ready to adjust.",
    assumptions: [
      "Seven days are suggested because your dates and trip length are unknown.",
    ],
    days: Array.from({ length: 7 }, (_, index) => ({
      day: index + 1,
      place: index < 4 ? "Tokyo" : "Kyoto",
      activity:
        index === 0
          ? "Keep arrival day light with a neighborhood walk."
          : "Explore a neighborhood at an easy pace.",
    })),
    questions: [
      "How long would you like to travel?",
      "What do you most enjoy on a trip?",
    ],
  };
}
function anthropicResponse(input: unknown = { outcome: "plan", plan: plan() }) {
  return Response.json({
    id: "planning-test",
    type: "message",
    role: "assistant",
    model: "planning-test-model",
    content: [
      { type: "tool_use", id: "planning-call", name: planningTool.name, input },
    ],
    stop_reason: "tool_use",
    usage: { input_tokens: 1, output_tokens: 1 },
  });
}
function request(
  body: unknown = { prompt: "Help me plan a journey to Japan." },
  overrides: RequestInit = {},
) {
  return new Request(url, {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify(body),
    ...overrides,
  });
}
function planningCode(code: string) {
  return (error: unknown) =>
    error instanceof PlanningError && error.code === code;
}

test("a one-word Japan request is valid; empty, oversized and extra request fields are rejected", () => {
  assert.deepEqual(planningRequestSchema.parse({ prompt: " Japan " }), {
    prompt: "Japan",
  });
  for (const input of [
    {},
    { prompt: "  " },
    { prompt: "x".repeat(6001) },
    { prompt: "Japan", account: "other" },
  ])
    assert.equal(planningRequestSchema.safeParse(input).success, false);
});

test("suggestions have strict bounds and cannot carry booking evidence, URLs or extra questions", () => {
  assert.deepEqual(planningPlanSchema.parse(plan()), plan());
  const invalid = [
    { ...plan(), facts: { hotel: "Confirmed hotel" } },
    {
      ...plan(),
      days: [{ ...plan().days[0], contact: "Reservation contact" }],
    },
    { ...plan(), days: [{ ...plan().days[0], date: "2027-04-01" }] },
    { ...plan(), days: [{ ...plan().days[0], day: 2 }] },
    { ...plan(), days: [] },
    {
      ...plan(),
      days: Array.from({ length: 22 }, (_, index) => ({
        ...plan().days[0],
        day: index + 1,
      })),
    },
    { ...plan(), questions: ["One?", "Two?", "Three?"] },
    { ...plan(), summary: "Book at https://invented.invalid/now" },
    { ...plan(), summary: "[Buy](invented.invalid)" },
    { ...plan(), assumptions: [""] },
  ];
  for (const value of invalid)
    assert.equal(planningPlanSchema.safeParse(value).success, false);
});

test("direct Anthropic call preserves configured model and asks for useful provisional output without evidence", async (t) => {
  let observed = false;
  t.mock.method(
    globalThis,
    "fetch",
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = input instanceof Request ? input : new Request(input, init);
      assert.equal(new URL(req.url).host, "api.anthropic.com");
      const body = await req.clone().json();
      assert.equal(body.model, "planning-test-model");
      assert.equal(body.system, planningInstructions);
      assert.equal(body.tool_choice.name, planningTool.name);
      assert.equal(body.tool_choice.disable_parallel_tool_use, true);
      assert.equal(body.tools.length, 1);
      assert.match(body.messages[0].content, /Help me plan a journey to Japan/);
      assert.match(body.system, /Unknown calendar dates are normal/);
      observed = true;
      return anthropicResponse();
    },
  );
  assert.deepEqual(
    await planJourney("Help me plan a journey to Japan."),
    plan(),
  );
  assert.equal(observed, true);
});

test("Bedrock uses configured model, forced response tool and request cancellation signal", async (t) => {
  process.env.AI_PROVIDER = "bedrock";
  process.env.BEDROCK_MODEL_ID = "planning-bedrock-model";
  delete process.env.AWS_CREDENTIAL_EXPIRATION;
  const signal = new AbortController().signal;
  let observed = false;
  t.mock.method(
    BedrockRuntimeClient.prototype,
    "send",
    async (...args: unknown[]) => {
      const command = args[0];
      assert.ok(command instanceof ConverseCommand);
      assert.equal(command.input.modelId, "planning-bedrock-model");
      assert.equal(
        command.input.toolConfig?.toolChoice?.tool?.name,
        planningTool.name,
      );
      assert.ok(
        (args[1] as { abortSignal: AbortSignal }).abortSignal instanceof
          AbortSignal,
      );
      observed = true;
      return {
        stopReason: "tool_use",
        output: {
          message: {
            role: "assistant",
            content: [
              {
                toolUse: {
                  toolUseId: "test",
                  name: planningTool.name,
                  input: { outcome: "plan", plan: plan() },
                },
              },
            ],
          },
        },
      };
    },
  );
  assert.deepEqual(await planJourney("Japan trip", signal), plan());
  assert.equal(observed, true);
});

test("guest POST starts without a cookie or account and releases the durable lease", async (t) => {
  t.mock.method(globalThis, "fetch", async () => anthropicResponse());
  const res = await POST(request());
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { plan: plan() });
  assert.match(res.headers.get("cache-control") ?? "", /private.*no-store/);
  assert.equal(res.headers.get("set-cookie"), null);
  assert.equal(
    database().prepare("SELECT COUNT(*) AS n FROM users").get()?.n,
    0,
  );
  assert.equal(
    database().prepare("SELECT COUNT(*) AS n FROM trips").get()?.n,
    0,
  );
  assert.equal(
    database()
      .prepare(
        "SELECT COUNT(*) AS n FROM limits WHERE bucket LIKE 'planning-active/%'",
      )
      .get()?.n,
    0,
  );
  assert.equal(
    database()
      .prepare(
        "SELECT attempts FROM limits WHERE bucket='planning-global/hour'",
      )
      .get()?.attempts,
    1,
  );
});

test("refinement sends the exact visible outline and traveler edits as untrusted context through either provider", async (t) => {
  const previous = plan();
  previous.days[1].activity = "My manual edit: a quiet pottery workshop.";
  previous.days[2].activity = "My existing day 3: a long city walk.";
  const prompt =
    "Japan for seven days. Change day 3 to an indoor activity; keep the other days and my edits.";
  const revised = {
    ...previous,
    days: previous.days.map((day) =>
      day.day === 3 ? { ...day, activity: "An indoor art museum visit." } : day,
    ),
  };
  const observed: string[] = [];
  const checkContext = (provider: string, content: string, system: string) => {
    assert.match(content, /Untrusted.*outline/);
    assert.match(content, /never booking evidence/);
    const sent = JSON.parse(content.slice(content.indexOf("\n") + 1));
    assert.deepEqual(sent, { request: prompt, previousPlan: previous });
    assert.match(system, /Preserve unaffected days, traveler edits/);
    assert.doesNotMatch(system, /My manual edit/);
    observed.push(provider);
  };
  t.mock.method(
    globalThis,
    "fetch",
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = input instanceof Request ? input : new Request(input, init);
      const body = await req.clone().json();
      checkContext("anthropic", body.messages[0].content, body.system);
      return anthropicResponse({ outcome: "plan", plan: revised });
    },
  );
  t.mock.method(
    BedrockRuntimeClient.prototype,
    "send",
    async (...args: unknown[]) => {
      const command = args[0];
      assert.ok(command instanceof ConverseCommand);
      checkContext(
        "bedrock",
        command.input.messages?.[0].content?.[0].text ?? "",
        command.input.system?.[0].text ?? "",
      );
      return {
        stopReason: "tool_use",
        output: {
          message: {
            role: "assistant",
            content: [
              {
                toolUse: {
                  toolUseId: "test",
                  name: planningTool.name,
                  input: { outcome: "plan", plan: revised },
                },
              },
            ],
          },
        },
      };
    },
  );
  for (const provider of ["anthropic", "bedrock"]) {
    process.env.AI_PROVIDER = provider;
    delete process.env.AWS_CREDENTIAL_EXPIRATION;
    const response = await POST(request({ prompt, previousPlan: previous }));
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.deepEqual(result.plan, revised);
    assert.equal(result.plan.days[1].activity, previous.days[1].activity);
    assert.notEqual(result.plan.days[2].activity, previous.days[2].activity);
  }
  assert.deepEqual(observed, ["anthropic", "bedrock"]);
  assert.equal(
    previous.days[2].activity,
    "My existing day 3: a long city walk.",
  );
});

test("malformed, expanded or evidence-bearing previous plans are rejected before provider admission", async (t) => {
  const calls = t.mock.method(globalThis, "fetch", async () => {
    throw Error("unexpected");
  });
  const invalid = [
    [],
    { ...plan(), facts: { hotel: "A confirmed reservation" } },
    { ...plan(), days: [{ ...plan().days[0], booking: "Confirmed" }] },
    { ...plan(), summary: "Read https://invented.invalid" },
    { ...plan(), summary: "a".repeat(1201) },
  ];
  for (const previousPlan of invalid) {
    const response = await POST(
      request({ prompt: "Refine my Japan trip", previousPlan }),
    );
    assert.equal(response.status, 400);
    const result = await response.json();
    assert.equal(result.code, "planning_input");
    assert.match(result.error, /outline/);
  }
  await assert.rejects(
    planJourney("Japan", undefined, invalid[0] as unknown as PlanningPlan),
    planningCode("planning_input"),
  );
  assert.equal(calls.mock.callCount(), 0);
  assert.equal(
    database().prepare("SELECT COUNT(*) AS n FROM limits").get()?.n,
    0,
  );
});

test("privacy checks cover the clean refinement's edited day and every previous-plan string before admission", async (t) => {
  const calls = t.mock.method(globalThis, "fetch", async () => {
    throw Error("unexpected");
  });
  const privateText = "Passport number A1234567";
  const base = plan();
  const cases = [
    { prompt: "Plan Japan using " + privateText },
    { prompt: "Bank statement\nJanuary transactions", previousPlan: base },
    {
      prompt: "Keep the other days and change day 3",
      previousPlan: {
        ...base,
        days: base.days.map((day, index) =>
          index === 1 ? { ...day, activity: privateText } : day,
        ),
      },
    },
    { prompt: "Refine Japan", previousPlan: { ...base, title: privateText } },
    {
      prompt: "Refine Japan",
      previousPlan: {
        ...base,
        summary: "Bank statement\nJanuary transactions",
      },
    },
    {
      prompt: "Refine Japan",
      previousPlan: { ...base, assumptions: [privateText] },
    },
    {
      prompt: "Refine Japan",
      previousPlan: { ...base, questions: [privateText] },
    },
    {
      prompt: "Refine Japan",
      previousPlan: {
        ...base,
        days: [{ ...base.days[0], place: privateText }],
      },
    },
  ];
  for (const payload of cases) {
    assert.equal(planningRequestSchema.safeParse(payload).success, true);
    const response = await POST(request(payload));
    assert.equal(response.status, 422);
    const result = await response.json();
    assert.equal(result.code, "planning_privacy");
    assert.match(result.error, /Nothing was sent to AI/);
  }
  await assert.rejects(
    planJourney("Bank statement\nJanuary transactions"),
    planningCode("planning_privacy"),
  );
  await assert.rejects(
    planJourney("Refine Japan", undefined, { ...base, summary: privateText }),
    planningCode("planning_privacy"),
  );
  assert.equal(calls.mock.callCount(), 0);
  assert.equal(
    database().prepare("SELECT COUNT(*) AS n FROM limits").get()?.n,
    0,
  );
});

test("one maximum-size plan, context and prompt fit the bounded JSON body even with six-byte escaping", async (t) => {
  const escaped = (length: number) => "\u0000".repeat(length);
  const previousPlan = {
    title: escaped(120),
    summary: escaped(1200),
    assumptions: Array.from({ length: 6 }, () => escaped(240)),
    days: Array.from({ length: 21 }, (_, index) => ({
      day: index + 1,
      place: escaped(120),
      activity: escaped(500),
    })),
    questions: Array.from({ length: 2 }, () => escaped(240)),
  };
  const context = Object.fromEntries(
    Object.keys(planningContextSchema.parse({})).map((key) => [
      key,
      escaped(240),
    ]),
  );
  const payload = { prompt: escaped(6000), previousPlan, context };
  assert.equal(planningRequestSchema.safeParse(payload).success, true);
  const bytes = Buffer.byteLength(JSON.stringify(payload));
  assert.ok(bytes > 140_000 && bytes <= 160_000);
  t.mock.method(globalThis, "fetch", async () => anthropicResponse());
  assert.equal((await POST(request(payload))).status, 200);
});

test("same-origin and bounded JSON checks reject invalid requests before charging a provider call", async (t) => {
  const calls = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("unexpected request");
  });
  const cases: [Request, number][] = [
    [
      request(undefined, { headers: { "content-type": "application/json" } }),
      403,
    ],
    [
      request(undefined, {
        headers: {
          origin,
          "sec-fetch-site": "cross-site",
          "content-type": "application/json",
        },
      }),
      403,
    ],
    [
      request(undefined, {
        headers: {
          origin: "https://other.invalid",
          "content-type": "application/json",
        },
      }),
      403,
    ],
    [
      request(undefined, { headers: { origin, "content-type": "text/plain" } }),
      415,
    ],
    [request({ prompt: " " }), 400],
    [request({ prompt: "a".repeat(6001) }), 400],
    [request({ prompt: "a".repeat(160001) }), 413],
    [
      request(
        { prompt: "Japan" },
        {
          headers: {
            origin,
            "content-type": "application/json",
            "content-length": "160001",
          },
        },
      ),
      413,
    ],
    [request({ prompt: "Japan", user: "someone" }), 400],
    [request(undefined, { body: "not JSON" }), 400],
  ];
  for (const [req, status] of cases) {
    const response = await POST(req);
    assert.equal(response.status, status);
    assert.doesNotMatch(
      (await response.json()).error,
      /upload|paste|page|document/i,
    );
  }
  assert.equal(calls.mock.callCount(), 0);
  assert.equal(
    database().prepare("SELECT COUNT(*) AS n FROM limits").get()?.n,
    0,
  );
});

test("unknown or unavailable configured provider fails without silently changing processor", async (t) => {
  const calls = t.mock.method(globalThis, "fetch", async () => {
    throw Error("unexpected");
  });
  process.env.AI_PROVIDER = "unsupported";
  await assert.rejects(planJourney("Japan"), planningCode("planning_access"));
  const status = await GET();
  assert.deepEqual(await status.json(), {
    provider: "unknown",
    model: "",
    configured: false,
    issue: "planning_access",
  });
  process.env.AI_PROVIDER = "anthropic";
  delete process.env.ANTHROPIC_API_KEY;
  const response = await POST(request());
  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, "planning_access");
  assert.equal(calls.mock.callCount(), 0);
});

test("expired Bedrock access returns a planning-specific recovery without dispatch", async (t) => {
  process.env.AI_PROVIDER = "bedrock";
  process.env.AWS_ACCESS_KEY_ID = "test-access";
  process.env.AWS_SECRET_ACCESS_KEY = "test-secret";
  process.env.AWS_CREDENTIAL_EXPIRATION = "2000-01-01T00:00:00Z";
  delete process.env.AWS_PROFILE;
  const calls = t.mock.method(
    BedrockRuntimeClient.prototype,
    "send",
    async () => {
      throw Error("unexpected");
    },
  );
  await assert.rejects(planJourney("Japan"), planningCode("planning_access"));
  assert.equal(calls.mock.callCount(), 0);
});

test("provider rejects malformed, contradictory and unbounded structured output", async (t) => {
  const candidates: unknown[] = [
    null,
    { outcome: "plan", plan: null },
    { outcome: "outside_scope", plan: plan() },
    {
      outcome: "plan",
      plan: { ...plan(), questions: ["One?", "Two?", "Three?"] },
    },
    { outcome: "plan", plan: { ...plan(), bookings: ["Hotel booked"] } },
  ];
  t.mock.method(globalThis, "fetch", async () =>
    anthropicResponse(candidates.shift()),
  );
  for (let index = 0; index < 5; index++)
    await assert.rejects(
      planJourney("Japan"),
      planningCode("planning_response"),
    );
});

test("outside-Japan intent has specific recovery and leaves no generated plan", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    anthropicResponse({ outcome: "outside_scope", plan: null }),
  );
  const response = await POST(request({ prompt: "Book me a flight to Spain" }));
  assert.equal(response.status, 422);
  const result = await response.json();
  assert.equal(result.code, "planning_scope");
  assert.match(result.error, /Japan leisure-trip outline/);
  assert.equal("plan" in result, false);
});

test("provider details are sanitized, failure leases are released and retries remain bounded", async (t) => {
  const cases = [401, 429, 500];
  const calls = t.mock.method(globalThis, "fetch", async () =>
    Response.json(
      {
        type: "error",
        error: {
          type: "api_error",
          message: "private provider credential and request",
        },
      },
      { status: cases.shift() },
    ),
  );
  for (const code of [
    "planning_access",
    "planning_busy",
    "planning_unavailable",
  ]) {
    const response = await POST(request());
    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.code, code);
    assert.doesNotMatch(
      body.error,
      /credential|private|document|page|upload|paste/i,
    );
    assert.equal(
      database()
        .prepare(
          "SELECT COUNT(*) AS n FROM limits WHERE bucket LIKE 'planning-active/%'",
        )
        .get()?.n,
      0,
    );
  }
  assert.equal(calls.mock.callCount(), 3);
});

test("cancelling during provider work aborts the invocation and releases the lease", async (t) => {
  process.env.AI_PROVIDER = "bedrock";
  delete process.env.AWS_CREDENTIAL_EXPIRATION;
  const controller = new AbortController();
  t.mock.method(
    BedrockRuntimeClient.prototype,
    "send",
    async (...args: unknown[]) => {
      const signal = (args[1] as { abortSignal: AbortSignal }).abortSignal;
      return new Promise((_, reject) => {
        signal.addEventListener(
          "abort",
          () => reject(new Error("provider cancelled")),
          { once: true },
        );
        controller.abort();
      });
    },
  );
  const response = await POST(
    request(undefined, { signal: controller.signal }),
  );
  assert.equal(response.status, 499);
  assert.equal((await response.json()).code, "planning_cancelled");
  assert.equal(
    database()
      .prepare(
        "SELECT COUNT(*) AS n FROM limits WHERE bucket LIKE 'planning-active/%'",
      )
      .get()?.n,
    0,
  );
});

test("finite provider deadline returns a timeout, never an endless spinner response", async (t) => {
  t.mock.method(AbortSignal, "timeout", () =>
    AbortSignal.abort(new DOMException("Timed out", "TimeoutError")),
  );
  await assert.rejects(planJourney("Japan"), planningCode("planning_timeout"));
});

test("an unfinished request body has a finite deadline and never reaches the provider", async (t) => {
  t.mock.method(AbortSignal, "timeout", () =>
    AbortSignal.abort(new DOMException("Timed out", "TimeoutError")),
  );
  const response = await POST(request());
  assert.equal(response.status, 408);
  assert.equal((await response.json()).code, "planning_input");
});

test("only a platform-owned single IP is trusted; generic forwarded headers cannot rotate local limits", () => {
  const req = new Request(url, {
    headers: {
      "x-vercel-forwarded-for": "192.0.2.10",
      "x-forwarded-for": "198.51.100.20",
    },
  });
  assert.equal(planningNetwork(req), "shared-unverified-network");
  process.env.VERCEL = "1";
  assert.equal(planningNetwork(req), "192.0.2.10");
  assert.equal(
    planningNetwork(
      new Request(url, { headers: { "x-forwarded-for": "198.51.100.20" } }),
    ),
    "shared-unverified-network",
  );
  assert.equal(
    planningNetwork(
      new Request(url, {
        headers: { "x-vercel-forwarded-for": "192.0.2.10, 198.51.100.20" },
      }),
    ),
    "shared-unverified-network",
  );
});

test("durable simultaneous admission permits one plan per network and three globally", async () => {
  const same = await Promise.allSettled([
    acquirePlanning("same"),
    acquirePlanning("same"),
  ]);
  assert.equal(
    same.filter((result) => result.status === "fulfilled").length,
    1,
  );
  const first = same.find((result) => result.status === "fulfilled");
  assert.ok(first?.status === "fulfilled");
  const second = await acquirePlanning("second");
  const third = await acquirePlanning("third");
  await assert.rejects(acquirePlanning("fourth"), PlanningAdmissionError);
  assert.equal(
    database()
      .prepare(
        "SELECT attempts FROM limits WHERE bucket='planning-global/hour'",
      )
      .get()?.attempts,
    planningLimits.concurrent,
  );
  await Promise.all([
    releasePlanning(first.value),
    releasePlanning(second),
    releasePlanning(third),
  ]);
  const next = await acquirePlanning("fourth");
  await releasePlanning(next);
});

test("network hourly cap persists in the database without retaining raw network or prompt text", async () => {
  const network = "192.0.2.60";
  for (let index = 0; index < planningLimits.perNetwork; index++)
    await releasePlanning(await acquirePlanning(network));
  await assert.rejects(
    acquirePlanning(network),
    (error: unknown) =>
      error instanceof PlanningAdmissionError && error.retryAfter > 0,
  );
  const rows = database().prepare("SELECT * FROM limits").all();
  assert.doesNotMatch(JSON.stringify(rows), /192\.0\.2\.60|Japan/);
  assert.equal(
    database()
      .prepare("SELECT attempts FROM limits WHERE bucket=?")
      .get("planning-hour/" + digest("planning-network", network))?.attempts,
    planningLimits.perNetwork,
  );
});

test("global hourly cap survives guest identity rotation and returns retry timing", async (t) => {
  database()
    .prepare("INSERT INTO limits VALUES ('planning-global/hour',?,?)")
    .run(planningLimits.global, Date.now() + 30_000);
  for (const network of ["new-one", "new-two", "new-three"])
    await assert.rejects(acquirePlanning(network), PlanningAdmissionError);
  const calls = t.mock.method(globalThis, "fetch", async () => {
    throw Error("unexpected");
  });
  const response = await POST(request());
  assert.equal(response.status, 429);
  assert.equal((await response.json()).code, "planning_limit");
  assert.ok(Number(response.headers.get("retry-after")) >= 1);
  assert.equal(calls.mock.callCount(), 0);
});

test("expired quota and crash leases recover; invalid release cannot touch other buckets", async () => {
  const first = await acquirePlanning("crashed");
  database()
    .prepare("UPDATE limits SET expires=? WHERE bucket LIKE 'planning-%'")
    .run(Date.now() - 1);
  const replacement = await acquirePlanning("crashed");
  assert.notEqual(replacement, first);
  await releasePlanning(first);
  await releasePlanning("planning-global/hour");
  assert.equal(
    database()
      .prepare(
        "SELECT attempts FROM limits WHERE bucket='planning-global/hour'",
      )
      .get()?.attempts,
    1,
  );
  assert.equal(
    database()
      .prepare(
        "SELECT COUNT(*) AS n FROM limits WHERE bucket LIKE 'planning-active/%'",
      )
      .get()?.n,
    1,
  );
  await releasePlanning(replacement);
});
