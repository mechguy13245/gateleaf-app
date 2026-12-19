import test from "node:test";
import assert from "node:assert/strict";
import { recoverTrip } from "../src/lib/restore";
import { newTrip, sample } from "../src/lib/trip";

test("restore copies submitted records into a fresh private trip and resets approvals", () => {
  const t = sample();
  const restored = recoverTrip(
    JSON.stringify({
      ...t,
      room: "never",
      user: { username: "no" },
      reviewed: true,
      editing: "filing-response",
      version: 10,
      hotelExceptions: [{ date: "2027-01-11", booked: "a", actual: "b" }],
    }),
  );
  assert.notEqual(restored.id, t.id);
  assert.equal(restored.version, 0);
  assert.equal(restored.editing, undefined);
  assert.equal(restored.reviewed, false);
  assert.equal("room" in restored, false);
  assert.equal("user" in restored, false);
  assert.equal(restored.hotelExceptions, undefined);
  assert.deepEqual(restored.filings, t.filings);
  assert.deepEqual(restored.days, t.days);
});
test("a full 1 MiB private trip can be restored without dropping any paperwork", () => {
  const t = newTrip("京都");
  t.version = 1;
  t.sources = Array.from({ length: 7 }, (_, i) => ({
    id: String(i),
    kind: "hotel",
    addedAt: "2027-04-01",
    name: "Reservations",
    fields: Array.from({ length: 80 }, () => ({
      key: "hotel",
      evidence: "",
      value: "",
      page: 1,
    })),
    days: [],
    warnings: [],
  }));
  const limit = 1024 * 1024;
  let remaining = limit - Buffer.byteLength(JSON.stringify(t));
  for (const field of t.sources.flatMap((source) => source.fields)) {
    field.value = "a".repeat(Math.min(remaining, 2000));
    remaining -= field.value.length;
  }
  const last = t.sources.at(-1)!.fields.at(-1)!;
  for (const reviewed of [false, true]) {
    t.reviewed = reviewed;
    last.value = reviewed ? "x" : "";
    assert.equal(Buffer.byteLength(JSON.stringify(t)), limit);
    const restored = recoverTrip(JSON.stringify(t, null, 2));
    assert.notEqual(restored.id, t.id);
    assert.equal(restored.title, t.title);
    assert.equal(restored.reviewed, false);
    assert.deepEqual(restored.sources, t.sources);
    assert.ok(Buffer.byteLength(JSON.stringify(restored)) <= limit);
  }
  last.value += "too much";
  assert.throws(() => recoverTrip(JSON.stringify(t)), /Trip too large/);
});
test("broken, duplicate or disconnected filing records cannot be restored", () => {
  const t = sample();
  assert.throws(() => recoverTrip("{"));
  assert.throws(() => recoverTrip("{}"));
  assert.throws(() =>
    recoverTrip(JSON.stringify({ ...t, people: [t.people[0], t.people[0]] })),
  );
  assert.throws(() =>
    recoverTrip(JSON.stringify({ ...t, people: [t.people[0]] })),
  );
});
