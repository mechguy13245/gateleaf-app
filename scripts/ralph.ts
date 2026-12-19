import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import {
  decisions,
  failures,
  readReport,
  select,
  type Report,
} from "./eval-metrics";
import { summary } from "../evals/score";

const { values } = parseArgs({
  options: {
    live: { type: "boolean" },
    extended: { type: "boolean" },
    rounds: { type: "string", default: "5" },
    confirm: { type: "string" },
    dir: { type: "string" },
    repair: { type: "string" },
    regression: { type: "string" },
  },
});
const limit = Number(values.rounds),
  repeats = Number(values.confirm ?? (values.live ? "2" : "1"));
if (
  !Number.isInteger(limit) ||
  limit < 1 ||
  limit > 12 ||
  !Number.isInteger(repeats) ||
  repeats < 1 ||
  repeats > 3
)
  throw Error("Use 1–12 rounds and 1–3 confirmation runs");
const folder = resolve(
  values.dir ??
    join(".eval-runs", new Date().toISOString().replaceAll(":", "-")),
);
if (existsSync(folder)) throw Error("Use a new report directory");
mkdirSync(folder, { recursive: true, mode: 0o700 });
console.log("Ralph run:", folder);
function score(label: string, split: "all" | "dev" | "holdout") {
  const path = join(folder, label + ".json");
  const run = spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      values.extended ? "scripts/extended/run.ts" : "evals/run.ts",
      "--out",
      path,
      "--split",
      split,
      ...(values.live ? ["--live"] : []),
      ...(label === "baseline" ? ["--sealed"] : []),
    ],
    { stdio: "inherit" },
  );
  if (!existsSync(path) || ![0, 1].includes(run.status ?? -1))
    throw Error("Incomplete eval. Stopped without accepting this round.");
  return readReport(path);
}
async function repair(round: number, report: Report) {
  const path = join(folder, "repair-" + round + ".json");
  writeFileSync(
    path,
    JSON.stringify(
      {
        instruction:
          "Improve the product in src/. Fix the root causes of the failed development cases without hardcoding fixture values. Do not edit evals, tests, or grading. Run regression tests.",
        round,
        failures: failures(report),
      },
      null,
      2,
    ),
    { mode: 0o600 },
  );
  if (values.repair) {
    const run = spawnSync(resolve(values.repair), [path], {
      stdio: "inherit",
      timeout: 15 * 60_000,
    });
    if (run.status !== 0) throw Error("Repair step failed or timed out");
    return true;
  }
  if (!process.stdin.isTTY) return false;
  const input = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    return (
      (
        await input.question(
          "Repair src/ using " +
            path +
            " then type next to score the new revision, or stop: ",
        )
      ).trim() === "next"
    );
  } finally {
    input.close();
  }
}
// Once a holdout has been inspected, all of its cases are regressions.
// This mode deliberately makes no claim of another blind evaluation.
async function regression(path: string) {
  const before = readReport(path);
  if (
    !before.results.some((r) => r.split === "holdout") ||
    !before.results.some((r) => r.split === "dev") ||
    (before.version.provider !== "offline") !== !!values.live
  )
    throw Error("Use a complete, matching baseline report and provider mode");
  let current = before;
  for (let round = 1; round <= limit; round++) {
    if (!(await repair(round, current))) break;
    const previous = current;
    for (let n = 1; n <= repeats; n++) {
      const previousHash = current.version.app;
      current = score(
        n === 1 ? "round-" + round : "confirm-" + round + "-" + n,
        "all",
      );
      if (n === 1 && current.version.app === previous.version.app)
        throw Error("No source change between repairs");
      if (n > 1 && current.version.app !== previousHash)
        throw Error("Code changed during confirmation");
      const delta = decisions(before, current);
      console.log("Regression vs previous campaign", delta);
      if (!delta.clean) break;
      if (n === repeats) {
        writeFileSync(
          join(folder, "final.json"),
          JSON.stringify(current, null, 2),
          { mode: 0o600 },
        );
        return true;
      }
    }
  }
  return false;
}
async function run() {
  const initial = score("baseline", "all");
  const baseline = select(initial, "dev");
  let current = baseline;
  for (let round = 0; round <= limit; round++) {
    if (round) {
      const old = current;
      current = score("round-" + round, "dev");
      if (current.version.app === old.version.app)
        throw Error("No source change between repairs");
    }
    const delta = decisions(baseline, current);
    console.log("Dev vs baseline", delta);
    if (delta.clean) {
      let clean = true;
      for (let n = 2; n <= repeats; n++) {
        const again = score("confirm-" + round + "-" + n, "dev");
        if (again.version.app !== current.version.app)
          throw Error("Source changed during confirmation");
        clean = decisions(baseline, again).clean;
        current = again;
        if (!clean) break;
      }
      if (clean) {
        const blind = score("holdout", "holdout");
        if (current.version.app !== blind.version.app)
          throw Error("Holdout was evaluated on different code");
        const test = decisions(select(initial, "holdout"), blind);
        const final = {
          ...current,
          ms: current.ms + blind.ms,
          results: [...current.results, ...blind.results],
        };
        const overall = decisions(initial, final);
        console.log("Holdout", test, "Overall", overall);
        writeFileSync(
          join(folder, "final.json"),
          JSON.stringify({ ...final, totals: summary(final.results) }, null, 2),
          { mode: 0o600 },
        );
        return test.clean && overall.clean;
      }
    }
    if (round === limit || !(await repair(round + 1, current))) break;
  }
  return false;
}
if (!(await (values.regression ? regression(values.regression) : run())))
  process.exitCode = 1;
