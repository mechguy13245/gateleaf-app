import { readFileSync } from "node:fs";
import { compare, passed, summary, type Result } from "../evals/score";
export type Report = {
  version: {
    suite: string;
    app: string;
    model: string | null;
    provider: string;
    commit: string;
  };
  at: string;
  ms: number;
  results: Result[];
};
export function readReport(path: string): Report {
  const report: Report = JSON.parse(readFileSync(path, "utf8"));
  if (!report.version?.suite || !report.version.app || !report.results?.length)
    throw Error("Empty eval report");
  return report;
}
export function differences(before: Report, after: Report) {
  for (const k of ["suite", "model", "provider"] as const)
    if (before.version[k] !== after.version[k])
      throw Error("Changed " + k + " invalidates this comparison");
  return compare(before.results, after.results);
}
export const select = (report: Report, split: "dev" | "holdout"): Report => ({
  ...report,
  results: report.results.filter((r) => r.split === split),
});
export function failures(report: Report) {
  return report.results
    .filter((r) => !passed(r))
    .map(({ id, category, suite, checks }) => ({
      id,
      category,
      suite,
      failed: checks.filter((c) => !c.pass),
    }));
}
export function decisions(before: Report, after: Report) {
  const diff = differences(before, after);
  const a = summary(before.results),
    b = summary(after.results);
  return {
    ...diff,
    passed: b.passed,
    total: b.total,
    unsafe: b.unsafe,
    improved:
      b.passed > a.passed && !diff.regressed.length && b.unsafe <= a.unsafe,
    clean: !b.failed,
  };
}
