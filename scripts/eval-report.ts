import { decisions, failures, readReport } from "./eval-metrics";
import { summary } from "../evals/score";
const args = process.argv.slice(2);
if (!args.length || args.length > 2)
  throw Error("Provide one report or a baseline and candidate JSON file");
const after = readReport(args.at(-1)!);
const before = args.length === 2 ? readReport(args[0]) : null;
const diff = before ? decisions(before, after) : null;
console.log(after.version.provider, after.version.model ?? "", after.at);
for (const level of ["suite", "category"] as const) {
  const groups = [...new Set(after.results.map((r) => r[level]))].sort();
  console.table(
    groups.map((key) => {
      const pick = (report: typeof after) =>
        summary(report.results.filter((r) => r[level] === key));
      const row = pick(after);
      return {
        [level]: key,
        ...(before ? { baseline: pick(before).passed } : {}),
        passed: row.passed,
        total: row.total,
        unsafe: row.unsafe,
      };
    }),
  );
}
console.log(diff ?? summary(after.results));
for (const failure of failures(after))
  console.log("FAIL", failure.id, failure.failed);
if (diff?.regressed.length || summary(after.results).failed)
  process.exitCode = 1;
