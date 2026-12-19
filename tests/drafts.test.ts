import assert from "node:assert/strict";
import { test } from "node:test";
import { DraftWriter } from "../src/lib/drafts";
import { newTrip } from "../src/lib/trip";
import type { Trip } from "../src/lib/types";

test("a slow first save cannot overwrite later keystrokes, and rapid typing coalesces", async () => {
  const sent: Trip[] = [];
  const trip = newTrip();
  let finish!: () => void;
  const blocked = new Promise<void>((resolve) => (finish = resolve));
  const writer = new DraftWriter(
    async (t) => {
      sent.push(t);
      await blocked;
      return { ...t, version: t.version + 1 };
    },
    () => {},
  );
  writer.edit(trip);
  const first = writer.flush();
  writer.edit({ ...trip, title: "Tok" });
  writer.edit({ ...trip, title: "Tokyo" });
  assert.equal(writer.flush(), first);
  finish();
  const saved = await first;
  assert.deepEqual(
    sent.map((t) => [t.title, t.version]),
    [
      ["Japan", 0],
      ["Tokyo", 1],
    ],
  );
  assert.ok(saved);
  assert.equal(saved.version, 2);
  assert.equal(writer.pending, false);
});

test("failed writes retain the latest edit for explicit retry", async () => {
  const trip = newTrip();
  let offline = true;
  const states: string[] = [];
  const writer = new DraftWriter(
    async (t) => {
      if (offline) throw Error("Offline");
      return { ...t, version: t.version + 1 };
    },
    (s) => states.push(s),
  );
  writer.edit(trip);
  const saving = writer.flush();
  writer.edit({ ...trip, title: "Nara" });
  assert.equal(await saving, false);
  assert.equal(states.at(-1), "error");
  assert.equal(writer.pending, true);
  offline = false;
  assert.deepEqual(await writer.flush(), {
    ...trip,
    title: "Nara",
    version: 1,
  });
  assert.equal(states.at(-1), "saved");
});
