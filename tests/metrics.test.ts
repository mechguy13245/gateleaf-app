import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { database } from "../src/lib/server/db";
import { report } from "../src/lib/server/metrics";
import { POST } from "../src/app/api/metrics/route";
const dir = mkdtempSync(join(tmpdir(), "gateleaf-metrics-"));
process.env.GATELEAF_DATA_DIR = dir;
delete process.env.GATELEAF_ORIGIN;
delete process.env.NEXT_PUBLIC_GATELEAF_METRICS;
after(() => {
  database().close();
  rmSync(dir, { recursive: true, force: true });
});
test("only fixed anonymous counters can be recorded and only when enabled", async () => {
  const origin = "http://127.0.0.1:3026";
  const send = async (
    event: string,
    headers: Record<string, string> = {},
    body?: string,
  ) =>
    (
      await POST(
        new Request(origin + "/api/metrics", {
          method: "POST",
          headers: { origin, "X-Gateleaf-Event": event, ...headers },
          body,
        }),
      )
    ).status;
  assert.equal(await send("opened"), 404);
  process.env.NEXT_PUBLIC_GATELEAF_METRICS = "1";
  assert.equal(await send("opened", { origin: "https://example.com" }), 403);
  assert.equal(await send("opened", { DNT: "1" }), 204);
  assert.equal(await send("opened", { "Sec-GPC": "1" }), 204);
  assert.equal(await send("arbitrary content"), 400);
  assert.equal(await send("opened", {}, "some text"), 400);
  assert.deepEqual(await report(), []);
  assert.equal(await send("opened"), 204);
  database().exec("INSERT INTO metrics VALUES('2020-01-01','old',42)");
  assert.equal(await send("opened"), 204);
  const rows = await report();
  assert.equal(rows.length, 1);
  assert.deepEqual(
    { ...rows[0] },
    { day: new Date().toISOString().slice(0, 10), event: "opened", n: 2 },
  );
  assert.equal(
    database().prepare("SELECT 1 FROM metrics WHERE event='old'").get(),
    undefined,
  );
});
