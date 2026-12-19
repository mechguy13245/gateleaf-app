import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  mkdtempSync,
  existsSync,
  rmSync,
  statSync,
  readFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { GET as health } from "../src/app/api/health/route";
import { database } from "../src/lib/server/db";
import { handleWorkspace } from "../src/lib/store";
import { currentUser } from "../src/lib/server/auth";
import { shareTrip } from "../src/lib/server/shares";
import { newTrip } from "../src/lib/trip";
const dir = mkdtempSync(join(tmpdir(), "gateleaf-ops-"));
process.env.GATELEAF_DATA_DIR = dir;
const secret = randomBytes(32).toString("base64");
process.env.GATELEAF_ENCRYPTION_KEY = secret;
delete process.env.GATELEAF_ORIGIN;
after(() => {
  database().close();
  rmSync(dir, { recursive: true, force: true });
});
function archive(args: string[], key = secret) {
  return spawnSync(
    process.execPath,
    ["--import", "tsx", "scripts/archive.ts", ...args],
    { encoding: "utf8", env: { ...process.env, GATELEAF_ENCRYPTION_KEY: key } },
  );
}
test("readiness reveals no configuration or personal details", async () => {
  const res = await health();
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { status: "ready" });
  assert.equal(res.headers.get("cache-control"), "no-store");
});
test("restore to a fresh directory validates every trip and drops stale credentials", async () => {
  const input = join(dir, "archive"),
    out = join(dir, "restored");
  const origin = "http://127.0.0.1:3026";
  let cookie = "";
  async function send(body: unknown) {
    const r = await handleWorkspace(
      new Request(origin + "/api/workspace", {
        method: "POST",
        headers: { origin, cookie, "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
    cookie = r.headers.get("set-cookie")?.split(";")[0] ?? cookie;
    assert.equal(r.status, 200);
  }
  const password = randomBytes(24).toString("hex");
  await send({ action: "register", username: "PrivateOperator", password });
  await send({ action: "recoveryCode", password });
  const trip = newTrip("Private Nara trip");
  await send({ action: "save", trip });
  await send({ action: "invite", tripId: trip.id });
  const owner = await currentUser(new Request(origin, { headers: { cookie } }));
  await shareTrip(owner!, trip.id, {
    title: "Synthetic Nara plan",
    days: [{ day: 1, place: "Nara", activity: "Deer park walk." }],
  });
  const empty = mkdtempSync(join(dir, "other-"));
  new DatabaseSync(join(empty, "gateleaf.sqlite")).close();
  assert.equal(archive(["restore", empty, out]).status, 1);
  assert.equal(existsSync(out), false);
  const b = archive(["backup", input]);
  assert.equal(b.status, 0, b.stderr);
  assert.equal(archive(["backup", input]).status, 1);
  assert.equal(existsSync(join(input, "local.key")), false);
  assert.equal(
    archive(["restore", input, out], randomBytes(32).toString("base64")).status,
    1,
  );
  assert.equal(existsSync(out), false);
  const result = archive(["restore", input, out]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Readable trips: 1/);
  const file = join(out, "gateleaf.sqlite");
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.ok(!readFileSync(file).includes(trip.title));
  const restored = new DatabaseSync(file, { readOnly: true });
  for (const name of ["sessions", "recovery", "invitations", "plan_shares"]) {
    assert.ok(
      database()
        .prepare("SELECT 1 FROM " + name)
        .get(),
    );
    assert.equal(restored.prepare("SELECT 1 FROM " + name).get(), undefined);
  }
  restored.close();
  const corrupted = new DatabaseSync(join(input, "gateleaf.sqlite"));
  corrupted.exec("UPDATE trips SET data='corrupt'");
  corrupted.close();
  assert.equal(archive(["restore", input, join(dir, "invalid")]).status, 1);
  assert.equal(existsSync(join(dir, "invalid")), false);
});
test(
  "the supervisor recovers from both a crash and repeated unhealthy probes",
  { timeout: 15000 },
  async () => {
    const { supervise } = await import("../scripts/supervise.mjs");
    const { createServer } = await import("node:net");
    const server = createServer();
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    const addr = server.address();
    assert.ok(addr && typeof addr !== "string");
    const { port } = addr;
    await new Promise<void>((r) => server.close(() => r()));
    const attempts = join(dir, "attempts");
    const script = `
 const fs=require('node:fs');
 const path=process.argv[1];
 fs.appendFileSync(path,'x');
 const n=fs.statSync(path).size;
 if(n===1)process.exit(1);
 require('node:http').createServer((req,res)=>{
   if(n===2){res.writeHead(503);res.end();return}
   if(req.url==='/api/health')fs.appendFileSync(path,'y');
   res.end(JSON.stringify({status:'ready'}));
 }).listen(${port},'127.0.0.1');
 `;
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 8000);
    const observer = setInterval(() => {
      if (existsSync(attempts) && readFileSync(attempts, "utf8").includes("yy"))
        stop.abort();
    }, 50);
    const messages: string[] = [];
    try {
      await supervise({
        command: ["-e", script, attempts],
        port,
        interval: 180,
        backoff: 50,
        signal: stop.signal,
        log: (m: string) => messages.push(m),
      });
    } finally {
      clearInterval(observer);
      clearTimeout(timer);
    }
    assert.match(readFileSync(attempts, "utf8"), /^xxxyy+$/);
    assert.ok(
      messages.some((m) => m.includes("Three readiness checks failed")),
    );
  },
);
