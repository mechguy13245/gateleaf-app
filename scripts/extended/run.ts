import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { passed, summary, type Result } from "../../evals/score";
import { modelInfo } from "../../src/lib/ai";
import { selectCases, score } from "./score";

const { values } = parseArgs({
  options: {
    live: { type: "boolean" },
    "live-all": { type: "boolean" },
    out: { type: "string" },
    split: { type: "string", default: "all" },
    sealed: { type: "boolean" },
  },
});
if (values.live && values["live-all"])
  throw Error("Pick either --live or --live-all.");
if (!["dev", "holdout", "all"].includes(values.split))
  throw Error("Use --split dev, holdout or all.");
const mode = values.live ? "live" : values["live-all"] ? "live-all" : "offline";
const cases = selectCases(mode).filter(
  (row) => values.split === "all" || row.split === values.split,
);
const provider = mode === "offline" ? null : modelInfo();
if (provider && !provider.configured)
  throw Error("Provider unavailable. No scores recorded.");

function fingerprint(files: string[]) {
  const hash = createHash("sha256");
  for (const path of files.sort())
    hash.update(path).update("\0").update(readFileSync(path)).update("\0");
  return hash.digest("hex");
}
function sources(dir: string) {
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((path) => /\.(?:tsx?|mjs|json)$/.test(path))
    .map((path) => join(dir, path));
}
function fingerprints() {
  return {
    suite: fingerprint([
      ...sources("scripts/extended"),
      "evals/documents.ts",
      "evals/score.ts",
    ]),
    app: fingerprint([...sources("src/lib"), "package-lock.json"]),
  };
}
const version = {
  ...fingerprints(),
  provider: provider?.provider ?? "offline",
  model: provider?.model ?? null,
  commit: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
};
const start = Date.now();
const results: Result[] = [];
console.log("Extended", mode, cases.length, "cases on", version.provider);
for (let i = 0; i < cases.length; i += 3) {
  const batch = await Promise.all(
    cases.slice(i, i + 3).map((row) => score(row, !!provider)),
  );
  for (const row of batch) {
    if (!passed(row) && (!values.sealed || row.split === "dev"))
      console.error(
        "FAIL",
        row.id,
        row.checks.filter((c) => !c.pass),
      );
    results.push(row);
  }
  if (provider) console.log(results.length + "/" + cases.length);
}
const end = fingerprints();
if (end.app !== version.app || end.suite !== version.suite)
  throw Error(
    "The reader, rules or evaluator changed during the run. Repeat before comparing.",
  );
for (const [category, rows] of Map.groupBy(results, (r) => r.category)) {
  const s = summary(rows);
  console.log(category, s.passed + "/" + s.total, "unsafe:", s.unsafe);
}
const totals = summary(results);
const at = new Date().toISOString();
const path =
  values.out ??
  ".eval-runs/extended-" + mode + "-" + at.replaceAll(":", "-") + ".json";
mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
writeFileSync(
  path,
  JSON.stringify(
    { version, at, mode, ms: Date.now() - start, totals, results },
    null,
    2,
  ) + "\n",
  { flag: "wx", mode: 0o600 },
);
console.log("Saved", path, totals);
if (totals.failed) process.exitCode = 1;
