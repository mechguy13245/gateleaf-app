import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { ExtractionError, modelInfo } from "../src/lib/ai";
import { workflows } from "./workflows";
import { grounding } from "./grounding";
import { documents, readCase } from "./documents";
import {
  passed,
  summary,
  validateIds,
  type Probe,
  type Result,
  type Split,
} from "./score";
const { values: opt } = parseArgs({
  options: {
    live: { type: "boolean" },
    split: { type: "string", default: "all" },
    out: { type: "string" },
    sealed: { type: "boolean" },
  },
});
if (!["all", "holdout", "dev"].includes(opt.split))
  throw Error("Use --split dev, holdout or all");
const splits: Split[] =
  opt.split === "all" ? ["dev", "holdout"] : [opt.split as Split];
const provider = opt.live ? modelInfo() : null;
if (provider && !provider.configured)
  throw Error("Provider unavailable. No scores recorded.");
const stamp = () => new Date().toISOString().replaceAll(":", "-");
const file = opt.out ?? ".eval-runs/eval-" + stamp() + ".json";
function fingerprint(dir: string) {
  const h = createHash("sha256");
  for (const path of readdirSync(dir, {
    recursive: true,
    encoding: "utf8",
  }).sort()) {
    if (/\.(ts|tsx|json)$/.test(path))
      h.update(path)
        .update("\0")
        .update(readFileSync(join(dir, path)))
        .update("\0");
  }
  return h.digest("hex");
}
const version = {
  suite: fingerprint("evals"),
  app: fingerprint("src"),
  provider: provider?.provider ?? "offline",
  model: provider?.model ?? null,
  commit: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
};
const results: Result[] = [];
const start = Date.now();
async function local(suite: Result["suite"], probe: Probe) {
  const t = Date.now();
  let message: string | undefined;
  try {
    await probe.run();
  } catch (err) {
    if (
      !(err instanceof Error) ||
      !(
        err.name === "AssertionError" ||
        (err instanceof ExtractionError && err.status < 500)
      )
    )
      throw err;
    message = err.message.slice(0, 400);
  }
  return {
    id: probe.id,
    suite,
    split: probe.split,
    category: probe.category,
    ms: Date.now() - t,
    checks: [
      {
        name: probe.id,
        pass: message === undefined,
        unsafe: false,
        detail: message,
      },
    ],
  } satisfies Result;
}
function record(row: Result) {
  results.push(row);
  if ((!opt.sealed || row.split === "dev") && !passed(row))
    console.log(
      "FAIL",
      row.id,
      row.checks.filter((c) => !c.pass).map((c) => [c.name, c.detail]),
    );
}
for (const split of splits) {
  const live = documents(split);
  const probes = ([...workflows, ...grounding] as Probe[]).filter(
    (p) => p.split === split,
  );
  validateIds([...probes, ...live]);
  for (const [name, suite] of [
    ["workflows", workflows],
    ["grounding", grounding],
  ] as const) {
    const selected = suite.filter((p) => p.split === split);
    if (!selected.length) throw Error("Empty suite " + name + " " + split);
    for (const probe of selected) record(await local(name, probe));
  }
  if (opt.live) {
    console.log(
      "Reading",
      live.length,
      "synthetic",
      split,
      "inputs with",
      provider?.provider,
    );
    for (let i = 0; i < live.length; i += 3) {
      const batch = await Promise.all(
        live.slice(i, i + 3).map((f) => readCase(f, split)),
      );
      batch.forEach(record);
      console.log(split, Math.min(i + 3, live.length) + "/" + live.length);
    }
  }
}
validateIds(results);
if (
  version.suite !== fingerprint("evals") ||
  version.app !== fingerprint("src")
)
  throw Error("Code changed during scoring. Repeat the run.");
const totals = summary(results);
for (const split of splits)
  for (const suite of ["workflows", "grounding", "live"]) {
    const rows = results.filter((r) => r.split === split && r.suite === suite);
    if (rows.length) {
      const s = summary(rows);
      console.log(split, suite, s.passed + "/" + s.total, "unsafe:", s.unsafe);
    }
  }
mkdirSync(dirname(file), { recursive: true });
writeFileSync(
  file,
  JSON.stringify(
    {
      version,
      at: new Date().toISOString(),
      ms: Date.now() - start,
      totals,
      results,
    },
    null,
    2,
  ) + "\n",
  { flag: "wx", mode: 0o600 },
);
console.log("Saved", file);
if (totals.failed) process.exitCode = 1;
