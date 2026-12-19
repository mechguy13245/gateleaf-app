import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isPlanningRequest,
  selectTravelFiles,
  type IntakeFile,
} from "../src/lib/intake-recovery";

function file(
  name: string,
  type = "image/png",
  size = 100,
  lastModified = 100,
): IntakeFile {
  return { name, type, size, lastModified };
}

test("a mixed selection preserves existing and newly valid files and names every rejected file", () => {
  const previous = file("previous.pdf", "application/pdf");
  const image = file("stay.png");
  const selected = selectTravelFiles(
    [previous],
    [
      file("planning-notes.txt", "text/plain"),
      image,
      file("empty.pdf", "application/pdf", 0),
      file("large.jpg", "image/jpeg", 4 * 1048576),
    ],
  );
  assert.deepEqual(selected.files, [previous, image]);
  assert.equal(selected.accepted, 1);
  assert.deepEqual(
    selected.rejected.map((item) => item.name),
    ["planning-notes.txt", "empty.pdf", "large.jpg"],
  );
  assert.match(selected.rejected[0].reason, /Paste.*text/);
  assert.match(selected.rejected[1].reason, /empty/);
  assert.match(selected.rejected[2].reason, /3\.5 MiB/);
});

test("duplicates within a batch and against queued files do not use another slot", () => {
  const first = file("stay.png");
  const second = file("flight.pdf", "application/pdf");
  const selected = selectTravelFiles(
    [first],
    [{ ...first }, second, { ...second }],
  );
  assert.deepEqual(selected.files, [first, second]);
  assert.equal(selected.accepted, 1);
  assert.equal(selected.rejected.length, 2);
  assert.ok(
    selected.rejected.every((item) => /Already in your list/.test(item.reason)),
  );
});

test("six-file capacity is filled with usable files and each overflow item is identified", () => {
  const existing = Array.from({ length: 5 }, (_, n) => file(`stay-${n}.png`));
  const last = file("last.pdf", "application/pdf");
  const selected = selectTravelFiles(existing, [
    file("bad.txt", "text/plain"),
    last,
    file("overflow.png"),
  ]);
  assert.deepEqual(selected.files, [...existing, last]);
  assert.deepEqual(
    selected.rejected.map((item) => item.name),
    ["bad.txt", "overflow.png"],
  );
  assert.match(selected.rejected[1].reason, /six-file limit/);
});

test("format-specific size boundaries are inclusive and distinguish document copies", () => {
  const selected = selectTravelFiles(
    [],
    [
      file("limit.pdf", "application/pdf", 4 * 1048576),
      file("limit.png", "image/png", 3.5 * 1048576),
      file("over.pdf", "application/pdf", 4 * 1048576 + 1),
      file("over.png", "image/png", 3.5 * 1048576 + 1),
    ],
  );
  assert.deepEqual(
    selected.files.map((item) => item.name),
    ["limit.pdf", "limit.png"],
  );
  assert.deepEqual(
    selected.rejected.map((item) => item.name),
    ["over.pdf", "over.png"],
  );
  assert.match(selected.rejected[0].reason, /4 MiB/);
});

test("natural planning requests are recognized without classifying factual confirmations as plans", () => {
  for (const prompt of [
    "help me plan a journey to Japan",
    "Can you plan a trip to Japan? I have no dates.",
    "Please suggest an itinerary for Japan",
    "I want to visit Japan next spring",
    "I’d like to explore Japan with my family",
  ])
    assert.equal(isPlanningRequest(prompt), true, prompt);
  for (const evidence of [
    "Arrive in Japan 12 January 2027. Depart 13 January 2027.",
    "Draft visa Schedule of Stay in Japan\n12 January 2027 | Arrive Tokyo | Sample Lantern Hotel",
    "Hotel plan: breakfast included. Check-in 12 January 2027.",
    "Request from filing office: please create an updated itinerary with confirmed dates.",
    "",
    "Tokyo 12 January 2027, Kyoto 13 January 2027",
  ])
    assert.equal(isPlanningRequest(evidence), false, evidence);
});
