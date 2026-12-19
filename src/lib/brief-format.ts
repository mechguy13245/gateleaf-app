import type { PlanningContext } from "./planning";

// Short display labels for a trip brief, for example
// ["3–13 Apr 2027", "11 days", "You + partner", "From Delhi"].
// Display text only: never feed these labels back to the planner or treat
// them as confirmed facts. Missing or unanswered fields are left out.
// Owned by the planner-engine work stream (natural dates and tidy party
// labels); other callers should only import it.
export function briefChips(context?: Partial<PlanningContext> | null) {
  return (
    [
      "timing",
      "duration",
      "party",
      "departure",
      "interests",
      "budget",
      "pace",
    ] as const
  )
    .map((key) => context?.[key]?.trim() ?? "")
    .filter(Boolean);
}
