import test from "node:test";
import assert from "node:assert/strict";
import { recoverTrip } from "../src/lib/restore";
import { sample } from "../src/lib/trip";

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
