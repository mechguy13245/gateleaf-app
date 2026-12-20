import { planningPlanSchema, type PlanningPlan } from "./planning";
import { dollarsFromRupees, maxDayEstimateUsd } from "./money";

// Model output is untrusted and often slightly outside the stored schema: a
// transport note 30 characters too long, a seventh assumption, an empty base
// on the departure day, a plan sent as a JSON string, or days numbered from
// 0. Those are recoverable. Normalize them into the stored schema instead of
// failing the traveler's request; reject only output with no usable days.

type Day = PlanningPlan["days"][number];
type Loose = Record<string, unknown>;

export type PlanReply =
  | { outcome: "plan"; plan: PlanningPlan }
  | { outcome: "outside_scope" }
  | { outcome: "invalid" };

const isObject = (value: unknown): value is Loose =>
  !!value && typeof value === "object" && !Array.isArray(value);

function parsed(value: unknown) {
  if (typeof value !== "string") return value;
  const text = value.trim();
  if (!/^[[{]/.test(text)) return value;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return value;
  }
}

// Cut at a sentence end when one is close to the limit, otherwise at a word
// boundary with an ellipsis. Never returns more than `max` characters.
export function clip(text: string, max: number) {
  if (text.length <= max) return text;
  const window = text.slice(0, max);
  const sentence = Math.max(
    window.lastIndexOf(". "),
    window.lastIndexOf("! "),
    window.lastIndexOf("? "),
    window.endsWith(".") ? max - 1 : -1,
  );
  if (sentence >= max * 0.4) return window.slice(0, sentence + 1).trim();
  const room = text.slice(0, max - 1);
  const space = room.lastIndexOf(" ");
  const cut = space >= max * 0.4 ? room.slice(0, space) : room;
  return `${cut.replace(/[\s,;:–—-]+$/, "")}…`;
}

// Plain text without links, markup or executable schemes; the stored schema
// rejects any of them, so strip rather than fail.
export function cleanText(value: unknown, max: number) {
  if (typeof value === "number" && Number.isFinite(value))
    value = String(value);
  if (typeof value !== "string") return "";
  const text = value
    .normalize("NFC")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<\/?[a-z][^>]*>/gi, " ")
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S*/gi, " ")
    .replace(/\bwww\.\S*/gi, " ")
    .replace(/\b(?:mailto|javascript):\S*/gi, " ")
    .replace(/\bdata:(?=\S)\S*/gi, " ")
    .replace(/\b(data|mailto|javascript):/gi, "$1 –")
    .replace(/[[\]]/g, "")
    .replace(/\*\*|__|`/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return clip(text, max);
}

function cleanList(value: unknown, max: number, limit: number) {
  let items: unknown[] = [];
  const source = parsed(value);
  if (Array.isArray(source)) items = source;
  else if (typeof source === "string")
    items = source.split(/\n+|\s+(?=•)/);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of items) {
    const text = cleanText(
      typeof item === "string"
        ? item.replace(/^\s*(?:[-*•·]|\d{1,2}[.)]|q\d+[:.)])\s+/i, "")
        : item,
      max,
    );
    const key = text.toLowerCase();
    if (!text || seen.has(key)) continue;
    seen.add(key);
    result.push(text);
    if (result.length === limit) break;
  }
  return result;
}

function amount(value: unknown, max: number) {
  const number =
    typeof value === "number"
      ? value
      : typeof value === "string"
        ? Number(value.replace(/[^\d.]/g, ""))
        : NaN;
  return Number.isFinite(number)
    ? Math.min(max, Math.max(0, Math.round(number)))
    : null;
}

// Whole US dollars (GL-060). A stray rupee estimate is read with the rupee
// ceiling and then converted.
function estimate(
  value: unknown,
  max = maxDayEstimateUsd,
): Day["estimateUsd"] | undefined {
  const source = parsed(value);
  let low: number | null = null;
  let high: number | null = null;
  if (isObject(source)) {
    low = amount(source.low ?? source.min, max);
    high = amount(source.high ?? source.max, max);
  } else if (Array.isArray(source)) {
    low = amount(source[0], max);
    high = amount(source[1] ?? source[0], max);
  } else if (typeof source === "number") low = high = amount(source, max);
  if (low === null && high !== null) low = high;
  if (high === null && low !== null) high = low;
  if (low === null || high === null || (low === 0 && high === 0))
    return undefined;
  return low <= high ? { low, high } : { low: high, high: low };
}

function fromRupees(value: unknown): Day["estimateUsd"] | undefined {
  const rupees = estimate(value, 500_000);
  if (!rupees) return undefined;
  const low = Math.min(dollarsFromRupees(rupees.low), maxDayEstimateUsd);
  const high = Math.min(dollarsFromRupees(rupees.high), maxDayEstimateUsd);
  return high > 0 ? { low, high } : undefined;
}

function activityText(item: Loose) {
  const value = item.activity ?? item.activities ?? item.description ?? item.plan;
  if (Array.isArray(value)) return value.filter((part) => typeof part === "string").join(" ");
  return value;
}

/** One day as it streams in, numbered by its position. */
export function normalizeDay(raw: unknown, index: number): Day | null {
  const item = parsed(raw);
  if (!isObject(item)) return null;
  const base = cleanText(item.base ?? item.overnight, 80);
  const place = cleanText(
    typeof item.place === "string"
      ? item.place.replace(/^\s*day\s*\d+\s*[:·.–-]\s*/i, "")
      : (item.place ?? item.city ?? item.location),
    120,
  );
  let activity = cleanText(activityText(item), 500);
  if (!place && !activity) return null;
  const name = place || base || "Japan";
  if (!activity) activity = `Time to explore ${name} at your own pace.`;
  const day: Day = { day: index + 1, place: name, activity };
  if (base) day.base = base;
  const money = estimate(item.estimateUsd ?? item.estimate) ?? fromRupees(item.estimateInr);
  if (money) day.estimateUsd = money;
  return day;
}

function normalizeDays(value: unknown) {
  const source = parsed(value);
  const list = Array.isArray(source)
    ? source
    : isObject(source)
      ? Object.values(source)
      : [];
  const items = list.map(parsed).map((item, index) => ({
    item,
    index,
    number: isObject(item) ? Number(item.day) : NaN,
  }));
  // Respect the model's own day order when every item carries a number.
  if (items.length && items.every((entry) => Number.isFinite(entry.number)))
    items.sort((a, b) => a.number - b.number || a.index - b.index);
  const days: Day[] = [];
  for (const { item } of items) {
    const day = normalizeDay(item, days.length);
    if (day) days.push(day);
    if (days.length === 21) break;
  }
  return days;
}

/** Normalize a plan object, or return null when it has no usable days. */
export function normalizePlan(raw: unknown): PlanningPlan | null {
  const source = parsed(raw);
  if (!isObject(source)) return null;
  const days = normalizeDays(source.days ?? source.itinerary);
  if (!days.length) return null;
  const bases = [...new Set(days.map((day) => day.base ?? day.place))];
  const plan: PlanningPlan = {
    title: cleanText(source.title, 120) || "Your Japan trip outline",
    summary:
      cleanText(source.summary, 1_200) ||
      clip(
        `A provisional ${days.length}-day outline through ${bases.slice(0, 4).join(", ")}.`,
        1_200,
      ),
    assumptions: cleanList(source.assumptions, 240, 6),
    days,
    questions: cleanList(source.questions, 240, 2),
  };
  const transport = cleanText(source.transport, 400);
  if (transport) plan.transport = transport;
  const tips = cleanList(source.tips, 240, 4);
  if (tips.length) plan.tips = tips;
  const result = planningPlanSchema.safeParse(plan);
  return result.success ? result.data : null;
}

/** Read the tool reply: a plan, an out-of-scope answer, or unusable output. */
export function readPlanReply(raw: unknown): PlanReply {
  const reply = parsed(raw);
  if (!isObject(reply)) return { outcome: "invalid" };
  const plan = parsed(reply.plan);
  if (reply.outcome === "outside_scope")
    return plan === null || plan === undefined
      ? { outcome: "outside_scope" }
      : { outcome: "invalid" };
  if (reply.outcome !== undefined && reply.outcome !== "plan")
    return { outcome: "invalid" };
  // Some replies put the plan's fields at the top level.
  const normalized = normalizePlan(
    isObject(plan) ? plan : "days" in reply ? reply : null,
  );
  return normalized ? { outcome: "plan", plan: normalized } : { outcome: "invalid" };
}
