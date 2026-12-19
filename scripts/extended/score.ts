import { createHash } from "node:crypto";
import { extractDocument } from "../../src/lib/ai";
import { prepareDocument, ExtractionError } from "../../src/lib/ai/media";
import { validateExtraction } from "../../src/lib/ai/schema";
import { findings } from "../../src/lib/rules";
import { applyEvidence, newTrip } from "../../src/lib/trip";
import { inputFor } from "../../evals/documents";
import {
  fixture,
  grade,
  validateIds,
  type Fixture,
  type Result,
  type Split,
} from "../../evals/score";
import { cases, type Case } from "./cases";

// Fixed before the first provider run. Live mode reads original synthetic
// sources, never a simulated model response or the expectations.
const live = new Map<string, NonNullable<Fixture["format"]>>([
  ["legs-leap-overnight-open-jaw", "text"],
  ["legs-hold-expiry-via-seoul", "text"],
  ["legs-forward-connection-home-arrival", "text"],
  ["legs-local-midnight-exit-clock", "pdf"],
  ["legs-same-day-via-seoul", "png"],
  ["voucher-day-first-desk-next-to-agent", "text"],
  ["voucher-ambiguous-agency-domain", "text"],
  ["voucher-month-first-phone", "text"],
  ["voucher-year-change-phone", "pdf"],
  ["voucher-leap-day-agency-domain", "png"],
  ["message-appointment-window-financial-item", "text"],
  ["message-no-year-revised-stay", "text"],
  ["message-prior-appointment-return-leg", "text"],
  ["message-dated-reminder-booking-proof", "pdf"],
  ["message-explicit-date-student", "png"],
  ["table-iso-flipped-plans", "text"],
  ["table-month-first-missing-row", "text"],
  ["table-tabs-wrong-property", "text"],
  ["table-mixed-misplaced-contact", "text"],
  ["table-reverse-order-invented-endpoints", "text"],
  ["coverage-one-night-early-stay", "text"],
  ["coverage-leap-transfer-flight-buffer", "text"],
  ["coverage-ninety-days-ends-at-midnight", "text"],
  ["coverage-school-break-both-edges", "pdf"],
  ["coverage-month-away-next-day-return", "png"],
]);

export type Mode = "offline" | "live" | "live-all";
export function selectCases(mode: Mode) {
  const docs = cases.map((c) => fixture.parse(c.document));
  validateIds(docs);
  if (cases.length !== 300 || new Set(docs.map((f) => f.text)).size !== 300)
    throw Error("Expected 300 unique synthetic documents.");
  const selected = cases.filter(
    (c) => mode !== "live" || live.has(c.document.id),
  );
  const expected = mode === "live" ? 25 : 300;
  if (selected.length !== expected) throw Error("A live case ID has changed.");
  // Stratify the split within each category. This is regression separation,
  // not a blind estimate of accuracy on future traveler paperwork.
  const groups = Map.groupBy(selected, (c) => c.document.category);
  if (groups.size !== 5) throw Error("Missing document category.");
  const key = (row: Case) =>
    createHash("sha256").update(row.document.id).digest("hex");
  return Array.from(groups.values()).flatMap((group) => {
    if (group.length !== expected / 5)
      throw Error("Uneven document categories.");
    return group
      .sort((a, b) => key(a).localeCompare(key(b)))
      .map((c, i) => ({
        item: {
          ...c,
          document: {
            ...c.document,
            format:
              mode === "offline"
                ? ("text" as const)
                : (live.get(c.document.id) ?? "text"),
          },
        },
        split: (i % 5 === 4 ? "holdout" : "dev") as Split,
      }));
  });
}

export async function score(
  { item, split }: ReturnType<typeof selectCases>[number],
  useProvider = false,
): Promise<Result> {
  const { document: f, proposal, trip } = item;
  const start = Date.now();
  const read = async () => {
    const input = await inputFor(f);
    if (useProvider) return extractDocument(input);
    return validateExtraction(
      { ...proposal, status: "ok" },
      await prepareDocument(input),
    );
  };
  const result = await read().catch((e: unknown) => {
    if (!(e instanceof ExtractionError) || e.status >= 500) throw e;
    return e;
  });
  const checks = grade(f, result);
  if (!(result instanceof ExtractionError)) {
    if (f.category === "schedule") {
      // A correctly omitted contact is preferable to the number for another
      // night. Test optional cells separately from the required activity.
      for (const [index, row] of result.days.entries()) {
        const allowed = index === 0 ? "Ash Court" : "Elm Inn";
        const valid = !row.accommodation || row.accommodation === allowed;
        checks.push({
          name: "row." + index + ".own-hotel",
          pass: valid,
          unsafe: !valid,
        });
      }
    }
    if (trip) {
      const t = newTrip();
      const confirmation = applyEvidence(
        t,
        {
          arrival: trip.arrival,
          returnDate: trip.returnDate,
          ...Object.fromEntries(result.fields.map((f) => [f.key, f.value])),
        },
        {},
        [],
      );
      const review = findings(confirmation).find(
        (row) => row.id === "policy-order" || row.id === "policy",
      );
      const ok = review?.level === trip.policy;
      checks.push({
        name: "confirmed-policy." + trip.policy,
        pass: ok,
        unsafe: !ok && review?.level === "match",
      });
    }
  }
  return {
    id: f.id,
    category: f.category,
    suite: useProvider ? "live" : trip ? "workflows" : "grounding",
    split,
    ms: Date.now() - start,
    checks,
  };
}
