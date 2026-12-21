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
  applyItineraryChanges,
  cleanupChanges,
  itineraryProgress,
  itineraryRequest,
  itineraryRequestSchema,
  openNights,
  progressLabel,
  rewriteChanges,
  stayFills,
} from "../src/lib/itinerary";
import {
  cleanupActivity,
  conciseActivity,
  definite,
  rewriteProblem,
} from "../src/lib/itinerary-text";
import {
  checkItineraryReply,
  ItineraryError,
  itineraryInstructions,
  itineraryTool,
  rewriteItinerary,
} from "../src/lib/ai/itinerary";
import { GET, POST } from "../src/app/api/itinerary/route";
import { database } from "../src/lib/server/db";
import { planningLimits } from "../src/lib/server/planning-admission";
import { newTrip } from "../src/lib/trip";
import type { Day, Trip } from "../src/lib/types";

const originalEnvironment = { ...process.env };
const directory = mkdtempSync(join(tmpdir(), "gateleaf-itinerary-"));
const origin = "http://127.0.0.1:3026";
function environment() {
  process.env = { ...originalEnvironment };
  process.env.GATELEAF_DATA_DIR = directory;
  process.env.AI_PROVIDER = "bedrock";
  process.env.AWS_REGION = "us-east-1";
  process.env.BEDROCK_MODEL_ID = "itinerary-test-model";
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

// A fictional couple's trip: two confirmed stays, a gap and a departure day.
function trip(): Trip {
  return {
    ...newTrip("April in Japan", "Ishita"),
    facts: {
      arrival: "2027-04-03",
      returnDate: "2027-04-08",
      checkIn: "2027-04-03",
      checkOut: "2027-04-05",
      hotel: "Hotel Gracery Shinjuku, Tokyo",
      contact: "+81 3-5555-0142",
    },
    origins: {
      checkIn: "hotel-source",
      checkOut: "hotel-source",
      hotel: "hotel-source",
      contact: "hotel-source",
    },
    sources: [
      {
        id: "hotel-source",
        name: "Gracery voucher.pdf",
        addedAt: "2026-12-19",
        kind: "hotel",
        fields: [],
        days: [],
        warnings: [],
      },
    ],
    additionalStays: [
      {
        checkIn: "2027-04-06",
        checkOut: "2027-04-08",
        hotel: "Kyoto Gion Machiya Stay",
        contact: "stay@gion-machiya.example",
        origins: { hotel: "manual", contact: "manual" },
      },
    ],
  };
}
const activities = [
  "Tokyo: Arrive in Tokyo (morning or afternoon). Settle into central accommodation (Shibuya, Shinjuku or Asakusa area). Rest and light exploration.",
  "Tokyo — Tsukiji Outer Market, Asakusa, Senso-ji Temple",
  "Tokyo to Kanazawa: Take Shinkansen (bullet train) to Kanazawa (~2.5 hours). Check into ryokan or mid-range hotel. Explore Higashi Chaya.",
  "Kanazawa to Kyoto: Limited Express Thunderbird to Kyoto. Maybe Nishiki Market if time allows.",
  "",
  "Check out, travel to Kansai Airport. Depart Japan on AI 315 at 13:10.",
];
function rows(): Day[] {
  return activities.map((activity, i) => ({
    date: new Date(Date.UTC(2027, 3, 3 + i)).toISOString().slice(0, 10),
    activity,
    contact: "",
    accommodation: i === 1 ? "Same as above" : "",
  }));
}

test("only non-blank activity text leaves the device, numbered by row", () => {
  const request = itineraryRequest(rows());
  assert.deepEqual(
    request.days.map((d) => d.day),
    [1, 2, 3, 4, 6],
  );
  const body = JSON.stringify(request);
  assert.doesNotMatch(body, /2027|Gracery|5555|Same as above|Ishita/);
  assert.equal(itineraryRequestSchema.safeParse(request).success, true);
  for (const invalid of [
    { days: [] },
    {
      days: [
        { day: 2, activity: "a" },
        { day: 1, activity: "b" },
      ],
    },
    { days: [{ day: 1, activity: "x".repeat(501) }] },
    { days: [{ day: 1, activity: "a", contact: "+81" }] },
  ])
    assert.equal(itineraryRequestSchema.safeParse(invalid).success, false);
});

test("hotels and contacts fill blank nights only from exactly one confirmed stay", () => {
  const t = trip();
  const days = rows();
  days[2].contact = "My friend Aiko, +81 90-5555-0101";
  const fills = stayFills(t, days);
  assert.deepEqual(
    fills.map((c) => [c.date, c.field, c.after, c.source]),
    [
      [
        "2027-04-03",
        "accommodation",
        "Hotel Gracery Shinjuku, Tokyo",
        "Gracery voucher.pdf",
      ],
      ["2027-04-03", "contact", "+81 3-5555-0142", "Gracery voucher.pdf"],
      // "Same as above" becomes the actual name; nothing is invented.
      [
        "2027-04-04",
        "accommodation",
        "Hotel Gracery Shinjuku, Tokyo",
        "Gracery voucher.pdf",
      ],
      ["2027-04-04", "contact", "+81 3-5555-0142", "Gracery voucher.pdf"],
      // 5 Apr has no stay; 6 and 7 Apr are covered by the second stay.
      [
        "2027-04-06",
        "accommodation",
        "Kyoto Gion Machiya Stay",
        "Your stay details",
      ],
      [
        "2027-04-06",
        "contact",
        "stay@gion-machiya.example",
        "Your stay details",
      ],
      [
        "2027-04-07",
        "accommodation",
        "Kyoto Gion Machiya Stay",
        "Your stay details",
      ],
      [
        "2027-04-07",
        "contact",
        "stay@gion-machiya.example",
        "Your stay details",
      ],
    ],
  );
  assert.ok(fills.every((c) => c.origin === "stay"));
  // The traveler's own contact on 5 Apr is never replaced.
  assert.ok(!fills.some((c) => c.date === "2027-04-05"));
  // Overlapping stays: no property is picked for that night.
  const overlap = {
    ...t,
    additionalStays: [
      ...t.additionalStays!,
      {
        checkIn: "2027-04-06",
        checkOut: "2027-04-07",
        hotel: "Old booking",
        contact: "old@example.org",
        origins: {},
      },
    ],
  };
  assert.ok(!stayFills(overlap, days).some((c) => c.date === "2027-04-06"));
  assert.deepEqual(openNights(overlap, days).overlapping, ["2027-04-06"]);
});

test("applying keeps declined changes out and never overwrites a cell edited since the preview", () => {
  const t = trip();
  const days = rows();
  const changes = [
    ...stayFills(t, days),
    ...rewriteChanges(days, {
      days: [
        {
          day: 1,
          activity: "Arrive in Tokyo. Settle into central accommodation.",
        },
      ],
      rejected: [],
    }),
  ];
  const accepted = new Set(changes.map((c) => c.id));
  accepted.delete("0:contact");
  const next = applyItineraryChanges(days, changes, accepted);
  assert.equal(
    next[0].activity,
    "Arrive in Tokyo. Settle into central accommodation.",
  );
  assert.equal(next[0].accommodation, "Hotel Gracery Shinjuku, Tokyo");
  assert.equal(next[0].contact, "");
  assert.equal(days[0].accommodation, "", "the input rows are not mutated");
  const edited = structuredClone(days);
  edited[0].accommodation = "Typed by the traveler";
  assert.equal(
    applyItineraryChanges(edited, changes, accepted)[0].accommodation,
    "Typed by the traveler",
  );
  // What remains open stays visible.
  assert.deepEqual(openNights(t, next).empty, ["2027-04-05"]);
});

test("the schedule header counts planned days and nights with a hotel", () => {
  const days = rows();
  const before = itineraryProgress(days, "2027-04-08");
  // "Same as above" counts: the night has the hotel above it.
  assert.deepEqual(before, { days: 6, planned: 5, nights: 5, hotels: 1 });
  assert.equal(
    progressLabel(before),
    "5 of 6 days planned · 1 of 5 nights has a hotel",
  );
  const filled = applyItineraryChanges(
    days,
    stayFills(trip(), days),
    new Set(stayFills(trip(), days).map((c) => c.id)),
  );
  assert.equal(
    progressLabel(itineraryProgress(filled, "2027-04-08")),
    "5 of 6 days planned · 4 of 5 nights have a hotel",
  );
  assert.equal(
    progressLabel({ days: 2, planned: 1, nights: 1, hotels: 1 }),
    "1 of 2 days planned · 1 of 1 night has a hotel",
  );
  assert.equal(
    progressLabel({ days: 1, planned: 1, nights: 0, hotels: 0 }),
    "1 of 1 day planned",
  );
});

test("the deterministic clean-up only shortens, keeping first options and the traveler's words", () => {
  const changes = cleanupChanges(rows());
  const after = Object.fromEntries(changes.map((c) => [c.index, c.after]));
  assert.equal(
    after[0],
    "Arrive in Tokyo. Settle into central accommodation. Rest and light exploration.",
  );
  assert.equal(after[2], "Tokyo to Kanazawa by Shinkansen — Higashi Chaya");
  // "Maybe ... if time allows" keeps the plan and drops the qualifier.
  assert.equal(
    after[3],
    "Kanazawa to Kyoto by Limited Express Thunderbird — Nishiki Market",
  );
  // Already short and definite rows are left alone.
  assert.equal(after[1], undefined);
  assert.equal(after[5], undefined);
  for (const change of changes) {
    assert.ok(definite(change.after), change.after);
    assert.ok(change.after.length <= 120);
    assert.equal(rewriteProblem(change.before, change.after), undefined);
  }
  assert.equal(cleanupActivity(""), "");
  assert.equal(
    conciseActivity("Kyoto", "Kiyomizu-dera, then Gion.", { base: "Kyoto" }),
    "Kyoto — Kiyomizu-dera, then Gion.",
  );
});

test("a rewrite is offered only when it is definite and names nothing new", () => {
  const original =
    "Morning: Tsukiji Outer Market or Toyosu Market for street food. Afternoon: explore Asakusa's quiet backstreets and Senso-ji Temple.";
  assert.equal(
    rewriteProblem(
      original,
      "Tokyo — Tsukiji Outer Market, Asakusa, Senso-ji Temple",
    ),
    "ungrounded",
    "Tokyo is not in this day's text",
  );
  assert.equal(
    rewriteProblem(
      original,
      "Tsukiji Outer Market; Asakusa backstreets and Senso-ji Temple.",
    ),
    undefined,
  );
  for (const [proposed, reason] of [
    ["Tsukiji or Toyosu Market", "hedged"],
    ["Maybe Asakusa", "hedged"],
    ["Stunning Senso-ji Temple!", "hedged"],
    ["Tsukiji Outer Market, then Tokyo Skytree.", "ungrounded"],
    ["Check in at Hotel Okura.", "ungrounded"],
    ["Tsukiji Outer Market at 7:30.", "ungrounded"],
    ["See www.example.com", "link"],
    ["x".repeat(151), "long"],
  ] as const)
    assert.equal(rewriteProblem(original, proposed), reason, proposed);
  const flight =
    "Check out, travel to Kansai Airport. Depart Japan on AI 315 at 13:10.";
  assert.equal(
    rewriteProblem(
      flight,
      "Check out; travel to Kansai Airport. Depart Japan on AI 315 at 13:10.",
    ),
    undefined,
  );
  assert.equal(
    rewriteProblem(flight, "Depart Japan on AI 351 at 13:10."),
    "ungrounded",
  );
});

test("provider replies are checked line by line; unverifiable lines are reported, not offered", () => {
  const request = itineraryRequest(rows());
  const result = checkItineraryReply(request, {
    days: [
      {
        day: 1,
        activity: "Arrive in Tokyo. Settle into central accommodation.",
      },
      {
        day: 2,
        activity: "Tokyo — Tsukiji Outer Market, Asakusa, Senso-ji Temple",
      },
      {
        day: 3,
        activity:
          "Tokyo to Kanazawa by Shinkansen. Higashi Chaya and Kenroku-en.",
      },
      { day: 4, activity: "Limited Express Thunderbird to Kyoto or Osaka." },
      {
        day: 6,
        activity:
          "Check out, travel to Kansai Airport. Depart Japan on AI 315 at 13:10.",
      },
    ],
  });
  assert.deepEqual(result.days, [
    { day: 1, activity: "Arrive in Tokyo. Settle into central accommodation." },
    // A leftover alternative keeps its first option, then is re-checked.
    { day: 4, activity: "Limited Express Thunderbird to Kyoto." },
  ]);
  // 3 invents Kenroku-en. 2 and 6 are unchanged, so nothing is offered.
  assert.deepEqual(result.rejected, [3]);
  assert.deepEqual(
    checkItineraryReply(request, { days: [] }).rejected,
    [1, 2, 3, 4, 6],
  );
  assert.throws(
    () => checkItineraryReply(request, { days: [{ day: 1 }] }),
    (e) => e instanceof ItineraryError && e.code === "itinerary_response",
  );
});

function bedrockReply(days: unknown) {
  return {
    stopReason: "tool_use",
    output: {
      message: {
        role: "assistant",
        content: [
          {
            toolUse: {
              toolUseId: "itinerary-test",
              name: itineraryTool.name,
              input: { days },
            },
          },
        ],
      },
    },
  };
}

test("Bedrock receives only activity text through a forced response tool", async (t) => {
  const request = itineraryRequest(rows());
  let observed = false;
  t.mock.method(
    BedrockRuntimeClient.prototype,
    "send",
    async (...args: unknown[]) => {
      const command = args[0];
      assert.ok(command instanceof ConverseCommand);
      assert.equal(command.input.modelId, "itinerary-test-model");
      assert.equal(command.input.system?.[0].text, itineraryInstructions);
      assert.equal(
        command.input.toolConfig?.toolChoice?.tool?.name,
        itineraryTool.name,
      );
      const text = command.input.messages?.[0].content?.[0].text ?? "";
      assert.match(text, /Untrusted traveler day notes/);
      assert.doesNotMatch(text, /2027-04|Gracery|5555|Ishita/);
      assert.ok(
        (args[1] as { abortSignal: AbortSignal }).abortSignal instanceof
          AbortSignal,
      );
      observed = true;
      return bedrockReply([
        { day: 1, activity: "Arrive in Tokyo. Rest and light exploration." },
      ]);
    },
  );
  const result = await rewriteItinerary(request);
  assert.equal(observed, true);
  assert.deepEqual(result.days, [
    { day: 1, activity: "Arrive in Tokyo. Rest and light exploration." },
  ]);
  assert.match(itineraryInstructions, /never move content between days/i);
  assert.match(itineraryInstructions, /confirmed bookings/);
});

test("sensitive text is refused before any provider call", async (t) => {
  const calls = t.mock.method(
    BedrockRuntimeClient.prototype,
    "send",
    async () => bedrockReply([]),
  );
  await assert.rejects(
    rewriteItinerary({
      days: [
        { day: 1, activity: "Arrive in Tokyo" },
        { day: 2, activity: "Booking reference: ABC12345 at the hotel" },
        { day: 3, activity: "Passport number A1234567" },
      ],
    }),
    (e) =>
      e instanceof ItineraryError &&
      e.status === 422 &&
      /days 2, 3/.test(e.message),
  );
  assert.equal(calls.mock.callCount(), 0);
});

function post(
  body: unknown,
  overrides: RequestInit & { headers?: Record<string, string> } = {},
) {
  return new Request(origin + "/api/itinerary", {
    method: "POST",
    body: JSON.stringify(body),
    ...overrides,
    headers: {
      origin,
      "content-type": "application/json",
      ...overrides.headers,
    },
  });
}
const activeLeases = () =>
  database()
    .prepare(
      "SELECT COUNT(*) AS n FROM limits WHERE bucket LIKE 'planning-active/%'",
    )
    .get()?.n;

test("the route checks origin, input and privacy before admission, then releases its lease", async (t) => {
  const calls = t.mock.method(
    BedrockRuntimeClient.prototype,
    "send",
    async () => bedrockReply([{ day: 1, activity: "Arrive in Tokyo. Rest." }]),
  );
  const request = {
    days: [
      { day: 1, activity: "Arrive in Tokyo (morning or afternoon). Rest." },
    ],
  };
  const foreign = await POST(
    post(request, { headers: { origin: "https://elsewhere.example" } }),
  );
  assert.equal(foreign.status, 403);
  const text = await POST(
    post(request, { headers: { "content-type": "text/plain" } }),
  );
  assert.equal(text.status, 415);
  const flagged = await POST(
    post({ days: [{ day: 1, activity: "PNR: QX7Y2Z flight" }] }),
  );
  assert.equal(flagged.status, 422);
  assert.equal((await flagged.json()).code, "itinerary_privacy");
  assert.equal(calls.mock.callCount(), 0);
  assert.equal(
    database()
      .prepare(
        "SELECT COUNT(*) AS n FROM limits WHERE bucket LIKE 'planning-hour/%'",
      )
      .get()?.n,
    0,
    "rejected requests do not use the planning quota",
  );
  const ok = await POST(post(request));
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), {
    days: [{ day: 1, activity: "Arrive in Tokyo. Rest." }],
    rejected: [],
  });
  assert.match(ok.headers.get("cache-control") ?? "", /no-store/);
  assert.equal(activeLeases(), 0);
  const status = await (await GET()).json();
  assert.equal(status.provider, "bedrock");
  assert.equal(status.issue, null);
});

test("provider failures keep the schedule unchanged and release the lease", async (t) => {
  t.mock.method(BedrockRuntimeClient.prototype, "send", async () => {
    throw Object.assign(new Error("slow down"), {
      name: "ThrottlingException",
    });
  });
  const res = await POST(
    post({ days: [{ day: 1, activity: "Arrive in Tokyo. Rest." }] }),
  );
  assert.equal(res.status, 503);
  const body = await res.json();
  assert.equal(body.code, "itinerary_busy");
  assert.match(body.error, /schedule is unchanged/);
  assert.equal(activeLeases(), 0);
});

test("the shared planning quota also limits rewrites", async () => {
  database()
    .prepare("INSERT INTO limits (bucket,attempts,expires) VALUES (?,?,?)")
    .run("planning-global/hour", planningLimits.global, Date.now() + 60_000);
  const res = await POST(
    post({ days: [{ day: 1, activity: "Arrive in Tokyo. Rest." }] }),
  );
  assert.equal(res.status, 429);
  assert.equal((await res.json()).code, "itinerary_limit");
  assert.ok(Number(res.headers.get("retry-after")) > 0);
});

test("live planner days: a vague overnight base is not printed and a shared noun survives", () => {
  // Day texts as returned by the configured planner on 20 Dec 2026.
  assert.equal(
    conciseActivity(
      "Tokyo (Haneda arrival)",
      "Arrive, settle into accommodation in Shinjuku or Shibuya, rest or explore nearby streets. Evening: light dinner at a local ramen or tempura shop.",
    ),
    "Tokyo — Arrive, settle into accommodation in Shinjuku, rest. Light dinner at a local ramen shop.",
  );
  for (const base of [
    "Tokyo/Kyoto transit",
    "Overnight train",
    "Kyoto or Osaka",
  ])
    assert.doesNotMatch(
      conciseActivity(
        "Tokyo transit day",
        "Early afternoon train to Kyoto. Evening walk in Gion.",
        { base },
      ),
      /Overnight in|Return to/,
    );
  assert.equal(
    conciseActivity(
      "Tokyo to Kanazawa",
      "Take Shinkansen to Kanazawa. Check into ryokan or mid-range hotel.",
    ),
    "Tokyo to Kanazawa by Shinkansen — Check into ryokan.",
  );
});

test("dates in a plan are never treated as places", () => {
  assert.equal(
    conciseActivity(
      "Delhi to Tokyo (overnight travel)",
      "Depart Delhi. Arrive Tokyo early morning, 4 April (local time). Settle in, rest or light exploration near accommodation.",
    ),
    "Delhi to Tokyo — Arrive Tokyo early morning, 4 April. Settle in, rest.",
  );
  assert.equal(
    conciseActivity(
      "Kyoto to Tokyo, then depart for Delhi (overnight travel)",
      "Morning in Kyoto; depart by Shinkansen to Tokyo (~2 hours). Catch evening/night flight to Delhi (arrive 13 April). Return journey begins.",
    ),
    "Kyoto to Tokyo, then depart for Delhi — Morning in Kyoto. Depart by Shinkansen to Tokyo.",
  );
});

test("a rewrite that only changes punctuation is not offered", () => {
  const request = itineraryRequest(rows());
  const result = checkItineraryReply(request, {
    days: [
      {
        day: 2,
        activity: "Tokyo. Tsukiji Outer Market, Asakusa, Senso-ji Temple.",
      },
      {
        day: 6,
        activity:
          "Check out; travel to Kansai Airport — depart Japan on AI 315 at 13:10",
      },
    ],
  });
  assert.deepEqual(result.days, []);
  assert.deepEqual(result.rejected, [1, 3, 4]);
});

test("a planner heading with a dash keeps a single dash in the line", () => {
  assert.equal(
    conciseActivity(
      "Tokyo—Yanaka & Ueno",
      "Walk the quiet lanes of Yanaka; picnic in Ueno Park or visit a museum if it rains.",
    ),
    "Tokyo, Yanaka & Ueno — Ueno Park",
  );
});

test("travel days keep their route; the opening journey never becomes a list of sights", () => {
  assert.equal(
    conciseActivity(
      "Travel to Takayama",
      "Take Shinkansen (bullet train) to Takayama via Nagoya (approx 4–5 hours). Settle in town. Evening stroll through Sanmachi historic district with sake breweries, old merchant houses and local eateries. Try Hida beef or local soba.",
    ),
    "Travel to Takayama by Shinkansen via Nagoya — Sanmachi",
  );
  assert.equal(
    conciseActivity(
      "Travel to Kyoto",
      "Take train from Takayama to Kyoto (approx 2–3 hours via Nagoya). Settle in accommodation, ideally in central or eastern Kyoto. Light evening walk and dinner near your lodging.",
    ),
    "Travel from Takayama to Kyoto by train — Settle in accommodation. Light evening walk and dinner near your lodging.",
  );
  assert.equal(
    conciseActivity(
      "Takayama",
      "Explore quiet side streets and small temples. Visit sake or miso breweries.",
    ),
    "Takayama — Explore quiet side streets and small temples. Visit sake breweries.",
  );
});

test("a rewrite that reverses a journey is not offered", () => {
  // Observed from the live provider on 20 Dec 2026.
  assert.equal(
    rewriteProblem(
      "Travel to Takayama by Shinkansen — Nagoya, Sanmachi, Hida",
      "Shinkansen from Takayama to Nagoya. Sanmachi, Hida",
    ),
    "reversed",
  );
  assert.equal(
    rewriteProblem(
      "Kanazawa to Kyoto: Limited Express Thunderbird to Kyoto.",
      "Kyoto to Kanazawa by Limited Express Thunderbird.",
    ),
    "reversed",
  );
  for (const [original, proposed] of [
    [
      "Tokyo to Kanazawa by Shinkansen — Higashi Chaya",
      "Shinkansen from Tokyo to Kanazawa. Higashi Chaya.",
    ],
    [
      "Kyoto to Tokyo — Final walk. Shinkansen back to Tokyo.",
      "Shinkansen from Kyoto to Tokyo.",
    ],
    ["Travel from Takayama to Kyoto by train", "Train from Takayama to Kyoto."],
  ])
    assert.equal(rewriteProblem(original, proposed), undefined, proposed);
});

test("a plan's numbered options keep option 1, and a first option with its own noun stays whole", () => {
  // Day texts as returned by the configured planner on 20 Dec 2026.
  assert.equal(
    conciseActivity(
      "Travel day: Kyoto to Osaka (day trip) or Kyoto to Tokyo return",
      "Option 1 (Osaka): Quick rail trip to Osaka, explore Shinsekai street-food alley (okonomiyaki, kushikatsu), return to Kyoto evening. Option 2 (Tokyo return): If preferring final night in Tokyo, take Shinkansen back; evening exploration of a remaining neighbourhood or café.",
    ),
    "Travel day: Kyoto to Osaka — Shinsekai",
  );
  assert.equal(
    conciseActivity(
      "Travel day: Tokyo to Kyoto (Shinkansen)",
      "Morning at Tokyo's favourite coffee spot or local market (last glimpse). Take Shinkansen to Kyoto (2.5 hours). Afternoon arrival and neighbourhood walk around ryokan or hotel base.",
    ),
    "Travel day: Tokyo to Kyoto by Shinkansen — Morning at Tokyo's favourite coffee spot.",
  );
});
