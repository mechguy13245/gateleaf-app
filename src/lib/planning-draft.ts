import type { PlanningPlan } from "./planning";
import type { Trip } from "./types";
import { validDate } from "./stays";

export function refinePrompt(prompt: string, answer: string) {
  return answer.trim()
    ? `${prompt.trim()}\n\nMy preferences / answers: ${answer.trim()}`
    : prompt.trim();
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
  const days = plan.days.map((day, index) => {
    const date = new Date(Date.parse(arrival) + index * 86400000)
      .toISOString()
      .slice(0, 10);
    const activity = `${day.place}: ${day.activity}`;
    if (!validDate(date))
      throw Error(
        "Choose an arrival date that leaves room for every day in the plan.",
      );
    if (activity.length > 500)
      throw Error(
        `Shorten Day ${day.day}'s ideas before adding them to the schedule (500 characters including the place). Your full plan is still here.`,
      );
    return { date, activity, contact: "", accommodation: "" };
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
