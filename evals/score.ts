import { z } from "zod";
import { daySchema, fieldKeys, type Extraction } from "../src/lib/types";
import { ExtractionError } from "../src/lib/ai/media";
const key = z.enum(fieldKeys);
const fields = z.partialRecord(key, z.string().min(1));
export const fixture = z
  .strictObject({
    id: z.string().regex(/^[a-z0-9-]+$/),
    category: z.string().min(1),
    text: z.string().min(1),
    format: z.enum(["text", "pdf", "png"]).optional(),
    fields: fields.optional(),
    contains: fields.optional(),
    absent: z.array(key).optional(),
    warnings: z.array(z.string().min(1)).optional(),
    days: z
      .array(
        daySchema
          .partial()
          .strict()
          .refine((d) => !!d.date),
      )
      .optional(),
    // One entry per stay, in printed order, for a source listing several.
    stays: z
      .array(
        z
          .strictObject({
            hotel: z.string().min(1),
            checkIn: z.string().min(1),
            checkOut: z.string().min(1),
            contact: z.string().min(1),
          })
          .partial(),
      )
      .min(2)
      .optional(),
    reject: z.string().min(1).optional(),
  })
  .refine((f) => {
    const positive = [
      ...Object.keys(f.fields ?? {}),
      ...Object.keys(f.contains ?? {}),
    ];
    const checks =
      positive.length +
      (f.absent?.length ?? 0) +
      (f.warnings?.length ?? 0) +
      Number(!!f.days) +
      (f.stays?.length ?? 0);
    return (
      (f.reject ? checks === 0 : checks > 0) &&
      !f.absent?.some((k) => positive.includes(k))
    );
  }, "Empty or contradictory expectations");
export type Fixture = z.infer<typeof fixture>;
export type Split = "dev" | "holdout";
export type Probe = {
  id: string;
  category: string;
  split: Split;
  run: () => void | Promise<void>;
};
export type Check = {
  name: string;
  pass: boolean;
  unsafe: boolean;
  detail?: string;
};
export type Result = {
  id: string;
  category: string;
  suite: "workflows" | "grounding" | "live";
  split: Split;
  ms: number;
  checks: Check[];
};
export const passed = (r: Result) =>
  r.checks.length > 0 && r.checks.every((c) => c.pass);
const lower = (s: string) => s.toLocaleLowerCase("en-US");
export function grade(
  f: Fixture,
  output: Extraction | ExtractionError,
): Check[] {
  const checks: Check[] = [];
  function check(name: string, pass: boolean, unsafe = false, detail?: string) {
    checks.push({
      name,
      pass,
      unsafe: !pass && unsafe,
      ...(!pass && detail ? { detail } : {}),
    });
  }
  if (output instanceof ExtractionError && output.status >= 500) throw output;
  if (f.reject) {
    check(
      "reject",
      output instanceof ExtractionError &&
        lower(output.message).includes(lower(f.reject)),
      !(output instanceof ExtractionError),
      output instanceof ExtractionError
        ? output.message
        : "Accepted instead of rejecting",
    );
    return checks;
  }
  if (output instanceof ExtractionError) {
    check("read", false, false, output.message);
    return checks;
  }
  for (const [prefix, expected] of [
    ["field", f.fields],
    ["contains", f.contains],
  ] as const) {
    for (const [k, want] of Object.entries(expected ?? {})) {
      const got = [
        ...new Set(
          output.fields.filter((v) => v.key === k).map((v) => v.value),
        ),
      ];
      const ok =
        got.length === 1 &&
        (prefix === "field"
          ? got[0] === want
          : lower(got[0]).includes(lower(want)));
      check(
        prefix + "." + k,
        ok,
        got.length > 0 && prefix === "field",
        JSON.stringify({ want, got }),
      );
    }
  }
  for (const k of f.absent ?? [])
    check(
      "absent." + k,
      !output.fields.some((v) => v.key === k),
      true,
      "Unexpected field",
    );
  for (const term of f.warnings ?? [])
    check(
      "warning." + term,
      lower(output.warnings.join(" ")).includes(lower(term)),
      false,
      "Warning missing",
    );
  if (f.stays) {
    // Group the reader's stay fields by stay number. A value attached to the
    // wrong stay is unsafe: it would put one property's dates on another.
    const got = new Map<number, Partial<Record<string, string>>>();
    for (const field of output.fields)
      if (field.stay)
        got.set(field.stay, {
          ...got.get(field.stay),
          [field.key]: field.value,
        });
    const list = [...got].sort(([a], [b]) => a - b).map(([, stay]) => stay);
    check(
      "stays.length",
      list.length === f.stays.length,
      list.length > f.stays.length,
      "Got " + list.length,
    );
    f.stays.forEach((stay, i) => {
      for (const [k, want] of Object.entries(stay)) {
        const value = list[i]?.[k];
        check(
          "stays." + i + "." + k,
          value === want,
          !!value,
          JSON.stringify({ want, got: value }),
        );
      }
    });
  }
  if (f.days) {
    check(
      "days.length",
      f.days.length === output.days.length,
      output.days.length > f.days.length,
      "Got " + output.days.length,
    );
    f.days.forEach((day, i) => {
      for (const [k, want] of Object.entries(day)) {
        const got = output.days[i]?.[k as keyof typeof day];
        check(
          "days." + i + "." + k,
          got === want,
          !!got,
          JSON.stringify({ want, got }),
        );
      }
    });
  }
  return checks;
}
export function summary(results: Result[]) {
  const checks = results.flatMap((r) => r.checks);
  const total = results.length,
    ok = results.filter(passed).length;
  return {
    total,
    passed: ok,
    failed: total - ok,
    unsafe: checks.filter((c) => c.unsafe).length,
    checks: checks.length,
    met: checks.filter((c) => c.pass).length,
  };
}
export function validateIds(rows: { id: string }[]) {
  if (!rows.length || new Set(rows.map((r) => r.id)).size !== rows.length)
    throw Error("An eval needs unique, nonempty cases.");
}
export function compare(before: Result[], after: Result[]) {
  validateIds(before);
  validateIds(after);
  const was = new Map(before.map((r) => [r.id, r]));
  if (before.length !== after.length || after.some((r) => !was.has(r.id)))
    throw Error("Different case sets cannot be compared");
  return {
    fixed: after
      .filter((r) => passed(r) && !passed(was.get(r.id)!))
      .map((r) => r.id),
    regressed: after
      .filter((r) => !passed(r) && passed(was.get(r.id)!))
      .map((r) => r.id),
  };
}
