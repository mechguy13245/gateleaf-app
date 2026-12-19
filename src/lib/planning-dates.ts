import type { PlanningContext } from "./planning";

// Only unambiguous, complete ISO ranges can supply a length without another
// question. Count both arrival and departure days; never replace a stated length.
export function calendarDays(timing: string) {
  const match = timing
    .trim()
    .match(
      /^(?:from\s+)?(\d{4}-\d{2}-\d{2})\s+(?:to|through|until|–|-)\s+(\d{4}-\d{2}-\d{2})$/i,
    );
  if (!match) return null;
  const dates = match.slice(1).map((value) => {
    const date = new Date(value + "T00:00:00Z");
    return Number.isFinite(date.getTime()) &&
      date.toISOString().slice(0, 10) === value
      ? date.getTime()
      : null;
  });
  if (dates[0] === null || dates[1] === null || dates[1] < dates[0])
    return null;
  return (dates[1] - dates[0]) / 86400000 + 1;
}

export function completeDateDuration(
  context: PlanningContext,
): PlanningContext {
  const days = calendarDays(context.timing);
  return days && (!context.duration || calendarDays(context.duration) === days)
    ? { ...context, duration: `${days} days` }
    : context;
}
