// Isolated confirmation after a previous holdout becomes a regression test.
// No production user files or workspace data are read.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { modelInfo } from "../src/lib/ai";
import {
  fixture,
  validateIds,
  passed,
  summary,
  type Result,
} from "../evals/score";
import { readCase } from "../evals/documents";
const provider = modelInfo();
if (!provider.configured) throw Error("Live evaluation requires model access");
const data = readFileSync("tests/fixtures/travel-reserve.json", "utf8");
const cases = fixture.array().nonempty().parse(JSON.parse(data));
validateIds(cases);
const started = Date.now();
function source() {
  const hash = createHash("sha256");
  for (const file of readdirSync("src", {
    recursive: true,
    encoding: "utf8",
  }).sort()) {
    if (/\.(ts|tsx|json)$/.test(file))
      hash
        .update(file)
        .update("\0")
        .update(readFileSync("src/" + file))
        .update("\0");
  }
  return hash.digest("hex");
}
const revision = source();
const results: Result[] = [];
console.log(provider.provider, provider.model, "reserve cases", cases.length);
for (let i = 0; i < cases.length; i += 3)
  results.push(
    ...(await Promise.all(
      cases.slice(i, i + 3).map((f) => readCase(f, "holdout")),
    )),
  );
if (
  revision !== source() ||
  data !== readFileSync("tests/fixtures/travel-reserve.json", "utf8")
)
  throw Error(
    "Source changed during the audit. Repeat it on a stable revision.",
  );
const totals = summary(results);
const at = new Date().toISOString();
const file = ".eval-runs/reserve-" + at.replaceAll(":", "-") + ".json";
mkdirSync(".eval-runs", { recursive: true });
writeFileSync(
  file,
  JSON.stringify(
    {
      at,
      ms: Date.now() - started,
      version: {
        app: revision,
        suite: createHash("sha256").update(data).digest("hex"),
        provider: provider.provider,
        model: provider.model,
        commit: execFileSync("git", ["rev-parse", "HEAD"], {
          encoding: "utf8",
        }).trim(),
      },
      totals,
      results,
    },
    null,
    2,
  ),
  { mode: 0o600, flag: "wx" },
);
console.log(totals, file);
for (const row of results.filter((r) => !passed(r)))
  console.log(
    row.id,
    row.checks.filter((c) => !c.pass),
  );
if (totals.failed) process.exitCode = 1;
