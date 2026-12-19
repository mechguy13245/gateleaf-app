import type { PlanningPlan } from "./planning";
import type { Trip } from "./types";
import { staysAt, staysFor, validDate } from "./stays";
import { conciseActivity } from "./itinerary-text";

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
