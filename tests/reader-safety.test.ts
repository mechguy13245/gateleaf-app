import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFDocument } from "pdf-lib";
import { BedrockRuntimeClient } from "@aws-sdk/client-bedrock-runtime";
import { readFile } from "node:fs/promises";
import { ExtractionError, readerIssue, readDocument } from "../src/lib/ai";
import { checkPrivacy } from "../src/lib/ai/redaction";
import { prepareDocument } from "../src/lib/ai/media";

const text = "Arrive Tokyo 12 January 2027";
const png = async () => ({
  file: {
    bytes: await readFile("public/samples/stay.png"),
    mime: "image/png",
  },
});

test("local masking hides personal identifiers and keeps property contacts and dates", async () => {
  const source = [
    "Guest: Test Person",
    "Passport number: Z0000000",
    "Booking reference: A1BCDEF",
    "Aadhaar 0000 0000 0000",
    "PAN ABCDE0000F",
    "Property phone +81 3 0000 0000",
    text,
  ].join("\n");
  const preview = checkPrivacy(source);
  assert.equal(preview.removeRecord, false);
  assert.equal(preview.count, 5);
  assert.doesNotMatch(
    preview.masked,
    /Test Person|Z0000000|A1BCDEF|0000 0000 0000|ABCDE0000F/,
  );
  assert.ok(preview.masked.includes("Property phone +81 3 0000 0000"));
  assert.ok(preview.masked.includes(text));
  assert.equal(checkPrivacy(preview.masked).count, 0);
  await assert.rejects(prepareDocument({ text: source }), /redacted/);
  assert.equal(
    (await prepareDocument({ text: preview.masked })).text,
    preview.masked,
  );
});

test("records require removal and cannot be cleaned up by hiding a single ID", async () => {
  for (const record of [
    "Bank statement for October\nAccount no: 11111111",
    "Closing balance: 10",
    "P<INDTEST<<<<<<<<<<<<<<<<<<<<<<<<<<<",
  ]) {
    const preview = checkPrivacy(record);
    assert.equal(preview.removeRecord, true);
    assert.equal(preview.count, 0);
    await assert.rejects(prepareDocument({ text: record }), /redacted/);
  }
  assert.equal(
    checkPrivacy("Bank statement requested by 12 June 2027").removeRecord,
    false,
  );
});

test("decoder cancellation and damaged images fail without disclosing details, then recover", async () => {
  // A stopped review is the traveler's choice, not a decoder failure.
  await assert.rejects(
    prepareDocument(await png(), AbortSignal.abort()),
    (e: unknown) =>
      e instanceof ExtractionError &&
      /stopped/.test(e.message) &&
      e.code === undefined,
  );
  await assert.rejects(
    prepareDocument({
      file: { mime: "image/jpeg", bytes: Buffer.from("ffd8ff112233", "hex") },
    }),
    (e: unknown) =>
      e instanceof ExtractionError && !e.message.includes("112233"),
  );
  const input = await prepareDocument(await png());
  assert.equal(input.pages.length, 1);
  assert.deepEqual([...input.pages[0].slice(0, 3)], [255, 216, 255]);
});

test("expired temporary credentials fail before invocation or on SDK rejection without leaking errors", async (t) => {
  const env = { ...process.env };
  t.after(() => {
    process.env = env;
  });
  process.env.AI_PROVIDER = "bedrock";
  process.env.AWS_ACCESS_KEY_ID = "example";
  process.env.AWS_SECRET_ACCESS_KEY = "example";
  process.env.AWS_CREDENTIAL_EXPIRATION = "2020-01-01T00:00:00Z";
  delete process.env.AWS_PROFILE;
  const send = t.mock.method(
    BedrockRuntimeClient.prototype,
    "send",
    async () => {
      throw Object.assign(new Error("private token content"), {
        name: "ExpiredTokenException",
      });
    },
  );
  const expired = (e: unknown) =>
    e instanceof ExtractionError &&
    e.code === "reader_expired" &&
    e.status === 503 &&
    !e.message.includes("private token");
  assert.equal(readerIssue(), "reader_expired");
  await assert.rejects(readDocument({ text }), expired);
  assert.equal(send.mock.callCount(), 0);
  delete process.env.AWS_CREDENTIAL_EXPIRATION;
  assert.equal(readerIssue(), undefined);
  await assert.rejects(readDocument({ text }), expired);
  assert.equal(send.mock.callCount(), 1);
});

test("only a locally matched text layer can mark a page as checked", async (t) => {
  const env = { ...process.env };
  t.after(() => {
    process.env = env;
  });
  process.env.AI_PROVIDER = "bedrock";
  delete process.env.AWS_CREDENTIAL_EXPIRATION;
  t.mock.method(BedrockRuntimeClient.prototype, "send", async () => ({
    stopReason: "tool_use",
    output: {
      message: {
        content: [
          {
            toolUse: {
              name: "record_paperwork",
              input: {
                kind: "flight",
                status: "ok",
                warnings: [],
                days: [],
                fields: [
                  {
                    key: "arrival",
                    evidence: text,
                    value: "2027-01-12",
                    page: 1,
                  },
                ],
                textPages: [1, 2, 3],
              },
            },
          },
        ],
      },
    },
  }));
  assert.deepEqual((await readDocument({ text })).textPages, [1]);
  assert.deepEqual((await readDocument(await png())).textPages, []);
  const doc = await PDFDocument.create();
  doc.addPage().drawText(text);
  doc.addPage();
  const result = await readDocument({
    file: { mime: "application/pdf", bytes: await doc.save() },
  });
  assert.deepEqual(result.textPages, [1]);
});

test("multi-part booking codes and guest contacts cannot survive in a masked note", () => {
  const original = [
    "PNR Number: AAA111",
    "PNR No. B8_111",
    "PNR code: 123456",
    "Booking ID: TRAVEL/12345678",
    "Guest contact number: +91 60000 00000",
    "Guests: Avery + Robin",
    "Property phone: +81 3 0000 0000",
  ].join("\n");
  const preview = checkPrivacy(original);
  assert.equal(preview.count, 6);
  assert.doesNotMatch(
    preview.masked,
    /AAA111|B8_111|123456|TRAVEL|60000|Avery|Robin/,
  );
  assert.match(preview.masked, /Property phone: \+81 3 0000 0000/);
  assert.equal(checkPrivacy(preview.masked).count, 0);
});

test("reference labels consume the full identifier and leave instructions alone", () => {
  assert.equal(checkPrivacy("Ticket reference no: TEST123").masked, "[hidden]");
  assert.equal(checkPrivacy("Booking reference").count, 0);
  assert.equal(
    checkPrivacy("Please send the booking reference and flight dates.").count,
    0,
  );
});

test("guest counts on vouchers are allowed without exposing named guests or phone numbers", async () => {
  for (const line of [
    "Guests: 2 adults",
    "Guests: 1",
    "Passengers: 1 adult + 2 children",
    "Travelers: 3 people",
  ]) {
    const note = "Hotel: Test Kyoto\n" + line;
    assert.deepEqual(checkPrivacy(note), {
      count: 0,
      masked: note,
      removeRecord: false,
    });
    assert.equal((await prepareDocument({ text: note })).text, note);
  }
  for (const line of [
    "Guests: 2 adults, Test Person",
    "Guest name: 22",
    "Guests: 0300123456",
    "Guests: 1 adult / Avery",
    "Guest phone: 123456",
  ]) {
    assert.equal(checkPrivacy(line).masked, "[hidden]");
    await assert.rejects(prepareDocument({ text: line }), /redacted/);
  }
});

test("concurrent Bedrock reads reuse the credential provider and keep each input separate", async (t) => {
  const env = { ...process.env };
  t.after(() => {
    process.env = env;
  });
  process.env.AI_PROVIDER = "bedrock";
  delete process.env.AWS_CREDENTIAL_EXPIRATION;
  const clients = new Set<BedrockRuntimeClient>();
  const commands = new Set<unknown>();
  t.mock.method(
    BedrockRuntimeClient.prototype,
    "send",
    async function (this: BedrockRuntimeClient, command: unknown) {
      clients.add(this);
      commands.add(command);
      throw Object.assign(new Error("test unavailable"), {
        name: "AccessDeniedException",
      });
    },
  );
  const results = await Promise.allSettled(
    [text, "Stay at fictional hotel", "Visit the museum"].map((sentence) =>
      readDocument({ text: sentence }),
    ),
  );
  assert.equal(clients.size, 1);
  assert.equal(commands.size, 3);
  assert.ok(
    results.every(
      (r) => r.status === "rejected" && r.reason.code === "reader_access",
    ),
  );
});
