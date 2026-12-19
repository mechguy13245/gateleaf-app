import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as wait } from "node:timers/promises";

// A single local instance owns the database. The monitor never invokes an AI
// provider, opens an external interface or includes a response body in logs.
export async function supervise({
  port = 3026,
  interval = 15_000,
  backoff = 1_000,
  signal,
  command = [
    "node_modules/next/dist/bin/next",
    "start",
    "-p",
    String(port),
    "-H",
    "127.0.0.1",
  ],
  log = console.info,
}) {
  const url = "http://127.0.0.1:" + port + "/api/health";
  let delay = backoff;
  while (!signal.aborted) {
    const child = spawn(process.execPath, command, {
      stdio: ["ignore", "inherit", "inherit"],
    });
    const ended = new AbortController();
    const exited = new Promise((resolve) => {
      child.once("close", () => {
        ended.abort();
        resolve();
      });
      child.once("error", () => log("App start failed."));
    });
    const stop = AbortSignal.any([signal, ended.signal]);
    let misses = 0;
    while (!stop.aborted) {
      await wait(interval, null, { signal: stop }).catch(() => {});
      if (stop.aborted) break;
      try {
        const res = await fetch(url, {
          signal: AbortSignal.any([stop, AbortSignal.timeout(5000)]),
          redirect: "error",
        });
        if (!res.ok || (await res.json()).status !== "ready") throw Error();
        misses = 0;
        delay = backoff;
      } catch {
        if (++misses >= 3) {
          log("Three readiness checks failed.");
          break;
        }
      }
    }
    if (!ended.signal.aborted) {
      child.kill("SIGTERM");
      const hardStop = setTimeout(() => child.kill("SIGKILL"), 10_000);
      await exited;
      clearTimeout(hardStop);
    }
    if (signal.aborted) return;
    log("Restarting Gateleaf in " + delay + "ms.");
    await wait(delay, null, { signal }).catch(() => {});
    delay = Math.min(60000, delay * 2);
  }
}

if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  const stop = new AbortController();
  process.once("SIGTERM", () => stop.abort());
  process.once("SIGINT", () => stop.abort());
  await supervise({ signal: stop.signal });
}
