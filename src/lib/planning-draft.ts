import type { PlanningContext, PlanningPlan } from "./planning";
import type { Trip } from "./types";
import { staysAt, staysFor, validDate } from "./stays";
import { conciseActivity } from "./itinerary-text";

// The request box shows the traveler's own words: the original request, then
// each change on its own paragraph. The previous outline is sent separately,
// so the planner can still tell the latest change from the original request.
export function refinePrompt(prompt: string, answer: string) {
  return answer.trim() ? `${prompt.trim()}\n\n${answer.trim()}` : prompt.trim();
}

export function planText(plan: PlanningPlan) {
  return [
    plan.title,
    plan.summary,
    "Provisional ideas — no bookings are confirmed.",
    "Assumptions",
    ...plan.assumptions.map((a) => `• ${a}`),
    ...plan.days.map((d) => `Day ${d.day} · ${d.place}\n${d.activity}`),
    ...(plan.questions.length
      ? ["To tailor this plan", ...plan.questions]
      : []),
  ].join("\n\n");
}

// Explicit user action only. Arrival is the traveler's proposed date; do not
// create flight/hotel facts, source evidence, or a reviewed export.
// Each row gets one concise, definite line built from that day's own words
// (GL-048); the full ideas stay in the plan. Accommodation and contact stay
// blank unless a confirmed stay already covers that night.
export function applyPlanningDays(
  trip: Trip,
  plan: PlanningPlan,
  arrival: string,
): Trip {
  if (!validDate(arrival)) throw Error("Choose a proposed arrival date first.");
  if (trip.days.length)
    throw Error(
      "This trip already has a schedule. Keep it and edit its activities, or start a separate trip.",
    );
  const places = staysFor(trip);
  const leave = trip.facts.returnDate;
  const days = plan.days.map((day, index) => {
    const date = new Date(Date.parse(arrival) + index * 86400000)
      .toISOString()
      .slice(0, 10);
    if (!validDate(date))
      throw Error(
        "Choose an arrival date that leaves room for every day in the plan.",
      );
    const activity = conciseActivity(day.place, day.activity, {
      base: day.base,
      previousBase: plan.days[index - 1]?.base,
    });
    const booked =
      validDate(leave) && date >= leave ? [] : staysAt(places, date);
    const stay = booked.length === 1 ? booked[0] : undefined;
    return {
      date,
      activity,
      contact: stay?.contact.trim() ?? "",
      accommodation: stay?.hotel.trim() ?? "",
    };
  });
  return {
    ...trip,
    days,
    reviewed: false,
    facts: {
      ...trip.facts,
      draftArrival: arrival,
      draftReturn: days.at(-1)?.date,
    },
    origins: { ...trip.origins, draftArrival: "manual", draftReturn: "manual" },
  };
}

// ---------------------------------------------------------------------------
// Display helpers for the Plan screens. Display text only: never feed these
// labels back to the planner or treat them as confirmed facts.

// Older drafts stored refinements behind a machine label. Show the traveler's
// own words without changing what was saved until they edit the request.
export function requestText(prompt: string) {
  return prompt.replace(/\n\nMy preferences \/ answers: /g, "\n\n");
}

// A trip title that came from the default or from the previous plan follows
// the newest plan. A title the traveler typed themselves is kept.
export function planTripTitle(
  trip: Pick<Trip, "title" | "planning">,
  next: Pick<PlanningPlan, "title">,
) {
  const previous = trip.planning?.plan?.title;
  return trip.title === "Japan" || (!!previous && trip.title === previous)
    ? next.title
    : trip.title;
}

export type RouteStop = { base: string; nights: number };

// Consecutive nights in the same overnight city, from each day's optional
// `base`. Days without a base are skipped; older outlines return no stops.
export function routeStops(days: PlanningPlan["days"]): RouteStop[] {
  const stops: RouteStop[] = [];
  for (const day of days) {
    const base = day.base?.trim();
    if (!base) continue;
    const last = stops.at(-1);
    if (last && last.base.toLowerCase() === base.toLowerCase()) last.nights++;
    else stops.push({ base, nights: 1 });
  }
  return stops;
}

// "Tokyo · 4 nights → Kyoto · 3 → Osaka · 2"
export function routeLabel(stops: RouteStop[]) {
  return stops
    .map(({ base, nights }, index) =>
      index
        ? `${base} · ${nights}`
        : `${base} · ${nights} ${nights === 1 ? "night" : "nights"}`,
    )
    .join(" → ");
}

function decimal(value: number) {
  return String(Math.round(value * 10) / 10);
}

// Rough rupee amounts for estimates: ₹800, ₹5.5k, ₹38k, ₹1.2 lakh.
export function formatInr(value: number) {
  if (value >= 100_000) return `₹${decimal(value / 100_000)} lakh`;
  if (value >= 10_000) return `₹${Math.round(value / 1_000)}k`;
  if (value >= 1_000) return `₹${decimal(value / 1_000)}k`;
  return `₹${Math.round(value)}`;
}

// "₹5k–7k", "₹1.2–1.6 lakh", "₹80k–1.1 lakh" or a single "₹5k".
export function inrRange(low: number, high: number) {
  const from = formatInr(low);
  const to = formatInr(high);
  if (from === to) return from;
  if (low >= 100_000) return `${from.replace(/ lakh$/, "")}–${to.slice(1)}`;
  return `${from}–${to.slice(1)}`;
}

export function dayEstimate(day: PlanningPlan["days"][number]) {
  return day.estimateInr
    ? `≈ ${inrRange(day.estimateInr.low, day.estimateInr.high)} per person · estimate`
    : "";
}

// Sum of the per-day estimates that the outline supplies. Flights and hotels
// are excluded by definition; null when no day carries an estimate.
export function tripEstimate(days: PlanningPlan["days"]) {
  const priced = days.filter((day) => day.estimateInr);
  if (!priced.length) return null;
  return {
    low: priced.reduce((sum, day) => sum + day.estimateInr!.low, 0),
    high: priced.reduce((sum, day) => sum + day.estimateInr!.high, 0),
    days: priced.length,
  };
}

function shortCity(place: string) {
  return place.split(/\s+(?:to|via)\s+|\s*[(,·–—]\s*|\s+-\s+/i)[0].trim();
}

function firstInterest(interests = "") {
  const first = interests
    .split(/\s*(?:,|;|\band\b|&)\s*/i)
    .map((part) => part.trim().replace(/[.!]+$/, ""))
    .find(Boolean);
  if (!first || first.length > 28 || /^not sure/i.test(first)) return "";
  return first.charAt(0).toLowerCase() + first.slice(1);
}

// A rework suggestion that fits this brief and outline, never a trip length
// or date the traveler hasn't chosen.
export function refineExample(
  context: Partial<PlanningContext> | undefined,
  plan: Pick<PlanningPlan, "days">,
) {
  const stops = routeStops(plan.days).map((stop) => stop.base);
  const cities = stops.length
    ? stops
    : [
        ...new Set(
          plan.days.map((day) => shortCity(day.place)).filter(Boolean),
        ),
      ];
  const city = cities[1] ?? cities[0];
  const quiet = Math.min(
    plan.days.length,
    Math.max(1, Math.ceil(plan.days.length / 2)),
  );
  const interest = firstInterest(context?.interests);
  const parts = [
    city ? `More time in ${city}` : "",
    `a slower Day ${quiet}`,
    interest ? `more ${interest}` : "one free afternoon",
  ].filter(Boolean);
  const sentence = parts.join(", ").replace(/, ([^,]*)$/, " and $1");
  return sentence.charAt(0).toUpperCase() + sentence.slice(1) + ".";
}

export const interestOptions = [
  "Food",
  "Temples & gardens",
  "Anime & games",
  "Shopping",
  "Nature & walks",
  "Art & design",
  "Onsen",
  "Nightlife",
] as const;

// Split the brief's interests into chip choices and the traveler's other
// words. Text that isn't exactly a chip label stays as their own words.
export function splitInterests(value: string) {
  const parts = value
    .split(/\s*,\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
  const match = (part: string) =>
    interestOptions.find(
      (option) => option.toLowerCase() === part.toLowerCase(),
    );
  return {
    chosen: interestOptions.filter((option) =>
      parts.some((part) => match(part) === option),
    ) as string[],
    other: parts.filter((part) => !match(part)).join(", "),
  };
}

export function joinInterests(chosen: readonly string[], other: string) {
  return [
    ...interestOptions.filter((option) => chosen.includes(option)),
    other.trim(),
  ]
    .filter(Boolean)
    .join(", ")
    .slice(0, 240);
}

// Rough per-person totals, including flights. Stored as plain brief text.
export const budgetOptions = [
  {
    label: "Under ₹1 lakh",
    value: "Under ₹1 lakh per person, including flights",
  },
  { label: "₹1–2 lakh", value: "₹1–2 lakh per person, including flights" },
  { label: "₹2–3 lakh", value: "₹2–3 lakh per person, including flights" },
  { label: "₹3 lakh+", value: "₹3 lakh+ per person, including flights" },
  { label: "Not sure yet", value: "Not sure yet" },
] as const;

export const paceOptions = [
  "Relaxed",
  "Balanced",
  "Packed",
  "Not sure yet",
] as const;
