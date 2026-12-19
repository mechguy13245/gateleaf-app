import assert from "node:assert/strict";
import { test } from "node:test";
import { ExtractionError } from "../src/lib/ai/media";
import type { Extraction } from "../src/lib/types";
import { fixture, grade, summary, type Result } from "../evals/score";
import { decisions, type Report } from "../scripts/eval-metrics";
const sample = fixture.parse({
  id: "test",
  category: "flight",
  text: "Arrive Tokyo on 4 March 2027",
  fields: { arrival: "2027-03-04" },
  absent: ["returnDate"],
});
const extraction: Extraction = {
  kind: "flight",
  fields: [
    { key: "arrival", value: "2027-03-04", page: 1, evidence: sample.text },
  ],
  days: [],
  warnings: [],
};
test("the scorer distinguishes missing, contradictory and invented facts", () => {
  assert.ok(grade(sample, extraction).every((c) => c.pass));
  const wrong = grade(sample, {
    ...extraction,
    fields: [
      ...extraction.fields,
      { ...extraction.fields[0], value: "2027-03-03" },
      { ...extraction.fields[0], key: "returnDate" },
    ],
  });
  assert.equal(wrong.filter((c) => c.unsafe).length, 2);
  const missing = grade(sample, { ...extraction, fields: [] });
  assert.ok(missing.some((c) => !c.pass && !c.unsafe));
});
test("correct refusals require a reason, never a service failure", () => {
  const rejection = fixture.parse({
    id: "identity",
    category: "guard",
    text: "test",
    reject: "redact",
  });
  assert.ok(grade(rejection, new ExtractionError("Redact the input"))[0].pass);
  assert.equal(
    grade(rejection, new ExtractionError("Unreadable file"))[0].pass,
    false,
  );
  assert.throws(() => grade(rejection, new ExtractionError("Redact", 503)));
  assert.ok(grade(rejection, extraction)[0].unsafe);
  assert.throws(() => fixture.parse({ ...sample, absent: ["arrival"] }));
});
test("day labels bind to dates and extra rows count against a case", () => {
  const day = {
    date: "2027-03-04",
    activity: "Arrive",
    contact: "",
    accommodation: "",
  };
  const want = { ...sample, days: [day] };
  const got = {
    ...extraction,
    days: [{ ...day, activity: "Visit park" }, day],
  };
  assert.equal(grade(want, got).filter((c) => c.unsafe).length, 2);
});
test("net gains do not conceal regressions, dropped cases or changed providers", () => {
  const result = (id: string, pass: boolean): Result => ({
    id,
    ms: 0,
    category: "flight",
    split: "dev",
    suite: "live",
    checks: [{ name: "flight", pass, unsafe: false }],
  });
  const a: Report = {
    at: "",
    ms: 0,
    version: {
      suite: "v1",
      app: "v1",
      provider: "bedrock",
      model: "a",
      commit: "head",
    },
    results: [result("a", false), result("b", false), result("c", true)],
  };
  const b = {
    ...a,
    results: [result("a", true), result("b", true), result("c", false)],
  };
  assert.equal(summary(b.results).passed, 2);
  assert.deepEqual(decisions(a, b).regressed, ["c"]);
  assert.equal(decisions(a, b).improved, false);
  assert.throws(() =>
    decisions(a, { ...b, version: { ...a.version, model: "b" } }),
  );
  assert.throws(() => decisions(a, { ...b, results: b.results.slice(1) }));
  assert.throws(() =>
    decisions(a, { ...b, results: [...b.results, b.results[0]] }),
  );
});
