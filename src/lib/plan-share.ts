import { z } from "zod";
import {
  planningDaySchema,
  planningPlanSchema,
  type PlanningPlan,
} from "./planning";
import { privateDraftText } from "./draft-privacy";
import { dollarRange, withDollarEstimate } from "./money";

// A shared plan (PDF, share sheet or link) carries only the provisional
// outline: its title, numbered days and the optional overnight base, rough
// spend, transport advice and tips. The summary and assumptions restate the
// traveler's brief, so they stay out, as do the follow-up questions, prompt,
// brief answers, documents, facts, people and account data. GL-051/GL-052.
const plan = planningPlanSchema.shape;
const day = planningDaySchema.shape;

export const sharedDaySchema = z.strictObject({
  day: day.day,
  place: day.place,
  activity: day.activity,
  base: day.base,
  estimateUsd: day.estimateUsd,
});
export const sharedPlanSchema = z
  .strictObject({
    title: plan.title,
    // Links saved before 20 Dec 2026 hold rupee estimates (GL-060).
    days: z
      .array(z.preprocess(withDollarEstimate, sharedDaySchema))
      .min(1)
      .max(21),
    transport: plan.transport,
    tips: plan.tips,
  })
  .refine(
    (value) => value.days.every((entry, index) => entry.day === index + 1),
    "Number the days consecutively from 1.",
  );
export type SharedPlan = z.infer<typeof sharedPlanSchema>;
export type SharedDay = SharedPlan["days"][number];

// Controls and bidirectional overrides could disguise text on a public page
// or in a PDF. Line breaks collapse because every surface shows paragraphs.
const hidden = /[\p{Cc}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/gu;
function tidy(value: string) {
  return value
    .normalize("NFC")
    .replace(hidden, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

export function normalizeSharedPlan(value: SharedPlan): SharedPlan {
  return {
    title: tidy(value.title),
    days: value.days.map((entry) => ({
      day: entry.day,
      place: tidy(entry.place),
      activity: tidy(entry.activity),
      ...(entry.base && tidy(entry.base) ? { base: tidy(entry.base) } : {}),
      ...(entry.estimateUsd
        ? {
            estimateUsd: {
              low: entry.estimateUsd.low,
              high: entry.estimateUsd.high,
            },
          }
        : {}),
    })),
    ...(value.transport && tidy(value.transport)
      ? { transport: tidy(value.transport) }
      : {}),
    ...(value.tips?.some((tip) => tidy(tip))
      ? { tips: value.tips.map(tidy).filter(Boolean) }
      : {}),
  };
}

// Explicit field picking: a field added to the planning schema later does not
// silently become public.
export function sharedPlanFrom(source: PlanningPlan): SharedPlan {
  return normalizeSharedPlan({
    title: source.title,
    days: source.days.map(({ day, place, activity, base, estimateUsd }) => ({
      day,
      place,
      activity,
      ...(base ? { base } : {}),
      ...(estimateUsd ? { estimateUsd } : {}),
    })),
    ...(source.transport ? { transport: source.transport } : {}),
    ...(source.tips?.length ? { tips: source.tips } : {}),
  });
}

export function sharedPlanStrings(value: SharedPlan): string[] {
  return [
    value.title,
    ...value.days.flatMap((entry) => [
      entry.place,
      entry.activity,
      entry.base ?? "",
    ]),
    value.transport ?? "",
    ...(value.tips ?? []),
  ].filter(Boolean);
}

// The same partial detector as planning drafts (GL-022): any flagged string
// keeps the whole plan out of a share.
export function sharedPlanIsPrivate(value: SharedPlan) {
  return sharedPlanStrings(value).some(privateDraftText);
}
export const privateShareMessage =
  "Remove passport numbers, booking references, personal identifiers and financial details from the plan before sharing it.";

export type RouteStop = { place: string; nights: number };

// The overnight base of each day, in order. Consecutive nights in one place
// form a stop; days without a base (older outlines, departure days) are skipped.
export function routeStops(days: SharedDay[]): RouteStop[] {
  const stops: RouteStop[] = [];
  for (const entry of days) {
    const place = entry.base?.trim();
    if (!place) continue;
    const last = stops.at(-1);
    if (last && last.place.toLowerCase() === place.toLowerCase()) last.nights++;
    else stops.push({ place, nights: 1 });
  }
  return stops;
}
export const nightsLabel = (nights: number) =>
  nights === 1 ? "1 night" : `${nights} nights`;
export const routeLine = (stops: RouteStop[]) =>
  stops.map((stop) => stop.place).join(" → ");

// Day estimates are per person in US dollars, excluding international
// flights and stays. A total is only meaningful when every day has one.
export function tripEstimate(days: SharedDay[]) {
  if (!days.length || days.some((entry) => !entry.estimateUsd)) return null;
  return days.reduce(
    (sum, entry) => ({
      low: sum.low + entry.estimateUsd!.low,
      high: sum.high + entry.estimateUsd!.high,
    }),
    { low: 0, high: 0 },
  );
}
export function estimateRange(range: { low: number; high: number }) {
  return dollarRange(range.low, range.high);
}

export const dayCount = (count: number) =>
  count === 1 ? "1 day" : `${count} days`;

export function planFileName(title: string) {
  const words = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  let slug = "";
  for (const word of words) {
    const next = slug ? `${slug}-${word}` : word.slice(0, 32);
    if (next.length > 32) break;
    slug = next;
  }
  return slug ? `Japan-trip-plan-${slug}.pdf` : "Japan-trip-plan.pdf";
}

export function shareSummary(value: SharedPlan) {
  const stops = routeStops(value.days);
  const length = `${dayCount(value.days.length)} in Japan`;
  return stops.length ? `${length} · ${routeLine(stops)}` : length;
}

// Short, plain text for a share sheet or WhatsApp. It never repeats the
// traveler's request or brief.
export function shareText(
  value: SharedPlan,
  url?: string,
  { whatsapp = false } = {},
) {
  const title =
    whatsapp && !/[*_~]/.test(value.title) ? `*${value.title}*` : value.title;
  return [
    title,
    shareSummary(value),
    "Provisional ideas, nothing booked yet.",
    url,
  ]
    .filter(Boolean)
    .join("\n");
}
export const whatsappShareUrl = (text: string) =>
  "https://wa.me/?text=" + encodeURIComponent(text);

export const shareTokenPattern = /^[A-Za-z0-9_-]{22}$/;
export const shareLifetimeDays = 30;

export const shareDate = (ms: number, timeZone?: string) =>
  new Date(ms).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(timeZone ? { timeZone } : {}),
  });

export function samePlan(a: SharedPlan, b: SharedPlan) {
  return JSON.stringify(a) === JSON.stringify(b);
}
