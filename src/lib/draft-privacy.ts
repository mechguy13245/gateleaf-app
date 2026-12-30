import { checkPrivacy } from "./ai/redaction";
import type { Trip } from "./types";

// Trip names are editable independently of the AI plan. Only the private
// workspace keeps the original when a name contains a booking reference.
export function safeTripTitle(title: string) {
  const checked = checkPrivacy(title.normalize("NFKC").trim());
  return checked.removeRecord ? "Japan" : checked.masked || "Japan";
}

export function privateDraftText(text: string) {
  const result = checkPrivacy(text.normalize("NFKC"));
  return result.removeRecord || result.count > 0;
}

export function privateDraft(trip: Trip) {
  const planning = trip.planning;
  const plan = planning?.plan;
  return [
    trip.intake?.notes,
    planning?.prompt,
    planning?.refinement,
    planning?.generatedFrom,
    planning?.briefFrom,
    ...Object.values(planning?.context ?? {}),
    plan?.title,
    plan?.summary,
    ...(plan?.assumptions ?? []),
    ...(plan?.questions ?? []),
    plan?.transport,
    ...(plan?.tips ?? []),
    ...(plan?.days.flatMap((day) => [day.place, day.activity, day.base]) ??
      []),
  ].some((text) => !!text && privateDraftText(text));
}
