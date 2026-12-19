import type { Trip } from "./types";

export type SaveStatus = "idle" | "saving" | "saved" | "error";

// One writer per mounted workspace. A response can advance the revision of
// a newer edit, but must never replace its content. No browser draft storage.
export class DraftWriter {
  private queued?: Trip;
  private timer?: ReturnType<typeof setTimeout>;
  private working?: Promise<Trip | false>;
  constructor(
    private persist: (draft: Trip) => Promise<Trip>,
    private change: (status: SaveStatus, draft: Trip, message?: string) => void,
    private delay = 550,
  ) {}
  get pending() {
    return !!(this.queued || this.working);
  }
  edit(trip: Trip) {
    this.queued = trip;
    this.change("saving", trip);
    clearTimeout(this.timer);
    if (!this.working)
      this.timer = setTimeout(() => void this.flush(), this.delay);
  }
  flush() {
    clearTimeout(this.timer);
    if (this.working) return this.working;
    if (!this.queued) return Promise.resolve(undefined);
    this.working = this.drain().finally(() => {
      this.working = undefined;
    });
    return this.working;
  }
  private async drain(): Promise<Trip | false> {
    let current = this.queued!;
    for (;;) {
      this.change("saving", current);
      try {
        const saved = await this.persist(current);
        if (this.queued === current) {
          this.queued = undefined;
          this.change("saved", saved);
          return saved;
        }
        current = this.queued = { ...this.queued!, version: saved.version };
      } catch (error) {
        this.change(
          "error",
          this.queued!,
          error instanceof Error ? error.message : "Couldn’t save the draft.",
        );
        return false;
      }
    }
  }
}
