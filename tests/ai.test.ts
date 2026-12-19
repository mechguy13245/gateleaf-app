import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import { extractDocument, ExtractionError, modelInfo } from "../src/lib/ai";
import { prepareDocument } from "../src/lib/ai/media";
import { validateExtraction, tool } from "../src/lib/ai/schema";

const arrival = {
  key: "arrival",
  value: "2027-01-12",
  evidence: "Arrive in Tokyo 12 January 2027",
  page: 1,
};
const raw = {
  kind: "flight",
  status: "ok",
  fields: [arrival],
  days: [],
  warnings: [],
};
const text = arrival.evidence;

test("dates retain local days, including overnight arrivals with offsets", () => {
  const result = validateExtraction(
    { ...raw, fields: [{ ...arrival, value: "2027-01-12T00:05:00+09:00" }] },
    { text, pages: [] },
  );
  assert.deepEqual(result.fields, [arrival]);
  for (const [value, evidence] of [
    ["2027-01-12", "Jan 12, 2027"],
    ["2027-01-12", "2027-01-12"],
    ["2027-01-12", "12 January 2027"],
    ["2027-01-21", "21/01/2027"],
    ["2027-01-21", "01/21/2027"],
    ["2027-01-21", "21st January, 2027"],
  ]) {
    const item = { ...arrival, value, evidence };
    assert.deepEqual(
      validateExtraction(
        { ...raw, fields: [item] },
        { text: evidence, pages: [] },
      ).fields,
      [item],
    );
  }
});

test("reject ambiguous, absent, unsupported and impossible dates even if a model guessed", () => {
  for (const [value, evidence] of [
    ["2027-01-12", "12/01/2027"],
    ["2027-01-12", "01/12/2027"],
    ["2027-01-12", "January 12"],
    ["2027-01-12", "Arrive 13 January 2027 at 12:30"],
    ["2027-01-12", "12 January 2026"],
    ["2027-02-29", "29 February 2027"],
    ["2027-01-12", "2027-01-14"],
  ]) {
    assert.throws(
      () =>
        validateExtraction(
          { ...raw, fields: [{ ...arrival, value, evidence }] },
          { text: evidence, pages: [] },
        ),
      ExtractionError,
    );
  }
});

test("unmatched excerpts and page references are dropped and missing activities stay blank", () => {
  const result = validateExtraction(
    {
      ...raw,
      kind: "mixed",
      fields: [
        arrival,
        { ...arrival, page: 2 },
        { ...arrival, evidence: "12 Jan 2027" },
        { key: "hotel", value: "Imaginary Hotel", evidence: text, page: 1 },
      ],
      days: [
        {
          date: "2027-01-12",
          activity: "Sightseeing",
          contact: "555",
          accommodation: "Imaginary Hotel",
        },
      ],
    },
    { text, pages: [] },
  );
  assert.deepEqual(result.fields, [arrival]);
  assert.deepEqual(result.days, [
    { date: arrival.value, activity: "", contact: "", accommodation: "" },
  ]);
  assert.ok(result.warnings.length);
});

test("draft values cannot replace confirmed facts and a policy cannot insert itinerary rows", () => {
  const draft = validateExtraction(
    { ...raw, kind: "schedule" },
    { text, pages: [] },
  );
  assert.deepEqual(draft.fields, [{ ...arrival, key: "draftArrival" }]);
  const policy = validateExtraction(
    {
      ...raw,
      kind: "policy",
      fields: [{ ...arrival, key: "policyStart" }, arrival],
      days: [
        { date: arrival.value, activity: text, contact: "", accommodation: "" },
      ],
    },
    { text, pages: [] },
  );
  assert.deepEqual(policy.fields, [{ ...arrival, key: "policyStart" }]);
  assert.deepEqual(policy.days, []);
});

test("both provider outputs are schema checked and unsupported or sensitive sources fail closed", () => {
  for (const status of ["unsupported", "sensitive", "illegible", "bad"]) {
    assert.throws(
      () => validateExtraction({ ...raw, status }, { text, pages: [] }),
      ExtractionError,
    );
  }
  for (const candidate of [
    null,
    {},
    { ...raw, fields: [{ ...arrival, key: "send_email" }] },
    { ...raw, warnings: ["Visa approved"] },
  ])
    assert.throws(
      () => validateExtraction(candidate, { text, pages: [] }),
      ExtractionError,
    );
});

test("local checks reject oversize, empty, unsupported, disguised and sensitive input", async () => {
  await assert.rejects(
    prepareDocument({ text: "Passport no: K1234567" }),
    /redacted/,
  );
  await assert.rejects(
    prepareDocument({ text: "Bank statement for January" }),
    /redacted/,
  );
  const request = "Please submit a bank statement for the last six months.";
  assert.equal((await prepareDocument({ text: request })).text, request);
  await assert.rejects(prepareDocument({ text: "" }), /nonempty/);
  await assert.rejects(prepareDocument({ text: "X".repeat(16_001) }), /16,000/);
  const bytes = Buffer.from("<svg></svg>");
  await assert.rejects(
    prepareDocument({ file: { bytes, mime: "image/svg+xml" } }),
    /PDF, JPEG or PNG/,
  );
  await assert.rejects(
    prepareDocument({ file: { bytes, mime: "image/png" } }),
    /does not match/,
  );
  await assert.rejects(
    prepareDocument({ file: { bytes, mime: "application/pdf" } }),
    /appear to be a PDF/,
  );
  await assert.rejects(
    prepareDocument({
      file: {
        bytes: Buffer.alloc(4 * 1024 * 1024 + 1),
        mime: "application/pdf",
      },
    }),
    /up to 4/,
  );
  await assert.rejects(
    prepareDocument({
      file: { bytes: Buffer.alloc(4 * 1024 * 1024), mime: "image/jpeg" },
    }),
    /up to 3.5/,
  );
});

test("PDF page limits and local ID checks apply before sending rendered pages", async () => {
  const pdf = await PDFDocument.create();
  const file = async () => ({
    file: { mime: "application/pdf", bytes: await pdf.save() },
  });
  pdf.addPage([200, 100]).drawText("Depart Delhi", { x: 24, y: 40, size: 18 });
  const prepared = await prepareDocument(await file());
  assert.equal(prepared.pages.length, 1);
  assert.equal((await sharp(prepared.pages[0]).metadata()).format, "jpeg");
  pdf
    .addPage([200, 100])
    .drawText("Passport no: K1234567", { x: 24, y: 40, size: 12 });
  await assert.rejects(prepareDocument(await file()), /redacted/);
  for (let n = 0; n < 11; n++) pdf.addPage([200, 100]);
  await assert.rejects(prepareDocument(await file()), /1–12/);
});

test("switching to direct Claude uses the Anthropic SDK, selected model, key and constrained tool", async (t) => {
  const env = { ...process.env };
  t.after(() => {
    process.env = env;
  });
  delete process.env.AI_PROVIDER;
  assert.equal(modelInfo().provider, "bedrock");
  process.env.AI_PROVIDER = "anthropic";
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_AUTH_TOKEN;
  delete process.env.ANTHROPIC_BASE_URL;
  assert.equal(modelInfo().configured, false);
  await assert.rejects(extractDocument({ text }), /not configured/);

  process.env.ANTHROPIC_API_KEY = "mock-key-only";
  process.env.ANTHROPIC_MODEL_ID = "test-direct-model";
  assert.deepEqual(modelInfo(), {
    provider: "anthropic",
    model: "test-direct-model",
    configured: true,
  });
  const requests: Request[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (input: RequestInfo | URL, init: RequestInit) => {
      requests.push(new Request(input, init));
      if (requests.length === 3)
        return Response.json(
          {
            type: "error",
            error: {
              type: "authentication_error",
              message: "private provider message",
            },
          },
          { status: 401 },
        );
      return Response.json({
        id: "test",
        type: "message",
        role: "assistant",
        model: "test-direct-model",
        content: [
          { type: "tool_use", id: "test-call", name: tool.name, input: raw },
        ],
        stop_reason: "tool_use",
        usage: { input_tokens: 1, output_tokens: 1 },
      });
    },
  );
  assert.deepEqual((await extractDocument({ text })).fields, [arrival]);
  const request = requests[0];
  assert.equal(new URL(request.url).host, "api.anthropic.com");
  assert.equal(request.headers.get("authorization"), "Bearer mock-key-only");
  const body = await request.json();
  assert.equal(body.model, "test-direct-model");
  assert.equal(body.tool_choice.name, tool.name);
  assert.equal(body.tools.length, 1);
  assert.equal(body.tools[0].input_schema.type, "object");
  assert.ok(body.messages[0].content[0].text.includes(text));
  const source = await sharp({
    create: { width: 123, height: 42, channels: 3, background: "#fff" },
  })
    .withMetadata()
    .png()
    .toBuffer();
  await extractDocument({ file: { bytes: source, mime: "image/png" } });
  const image = (await requests[1].json()).messages[0].content[0];
  assert.equal(image.type, "image");
  assert.equal(image.source.media_type, "image/jpeg");
  const media = await sharp(
    Buffer.from(image.source.data, "base64"),
  ).metadata();
  assert.equal(media.width, 123);
  assert.equal(media.exif, undefined);
  await assert.rejects(
    extractDocument({ text }),
    (error: unknown) =>
      error instanceof ExtractionError &&
      error.status === 503 &&
      !error.message.includes("private provider message"),
  );
  process.env.AI_PROVIDER = "typo";
  await assert.rejects(extractDocument({ text }), /supported document reader/);
  assert.equal(requests.length, 3);
});
