import { z } from "zod";
import { tripSchema, type Trip, type Workspace } from "./types";
import { newTrip } from "./trip";
import { privateDraft } from "./draft-privacy";

export const recoveryKey = "gateleaf.intake-draft.v1";
export const recoveryLifetime = 24 * 60 * 60 * 1000;
const recordSchema = z.object({
  owner: z.string().nullable(),
  expires: z.number(),
  section: z.string(),
  trip: tripSchema.pick({
    id: true,
    title: true,
    version: true,
    planning: true,
    intake: true,
  }),
});
type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;

// Recover only planning and unconfirmed text. Raw files, document excerpts,
// confirmed travel facts and credentials never enter this browser cache.
export function keepDraft(
  storage: Storage,
  trip: Trip,
  owner: string | null,
  section: string,
  now = Date.now(),
) {
  if (privateDraft(trip)) {
    storage.removeItem(recoveryKey);
    return;
  }
  if (
    !trip.planning?.prompt &&
    !trip.planning?.plan &&
    !trip.intake?.notes &&
    !trip.intake?.reviewRequested
  ) {
    storage.removeItem(recoveryKey);
    return;
  }
  storage.setItem(
    recoveryKey,
    JSON.stringify({
      owner,
      expires: now + recoveryLifetime,
      section,
      trip: {
        id: trip.id,
        title: trip.title,
        version: trip.version,
        planning: trip.planning,
        intake: trip.intake,
      },
    }),
  );
}

export function recoverDraft(
  storage: Storage,
  workspace: Workspace,
  now = Date.now(),
) {
  try {
    const parsed = recordSchema.safeParse(
      JSON.parse(storage.getItem(recoveryKey) ?? "null"),
    );
    if (!parsed.success) {
      storage.removeItem(recoveryKey);
      return;
    }
    const value = parsed.data;
    if (
      value.owner !== (workspace.user?.username ?? null) ||
      value.expires <= now
    ) {
      storage.removeItem(recoveryKey);
      return;
    }
    const saved = workspace.trips.find((t) => t.id === value.trip.id);
    // Never resurrect a deleted/expired saved trip or overwrite a newer server copy.
    if (!saved && value.trip.version > 0) {
      storage.removeItem(recoveryKey);
      return;
    }
    if (saved && saved.version > value.trip.version)
      return { trip: saved, section: value.section };
    return {
      trip: { ...(saved ?? newTrip()), ...value.trip } as Trip,
      section: value.section,
    };
  } catch {
    return;
  }
}

export function forgetDraft(storage: Storage) {
  storage.removeItem(recoveryKey);
}
