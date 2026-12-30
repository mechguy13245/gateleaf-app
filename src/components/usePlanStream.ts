"use client";

import { useSyncExternalStore } from "react";
import type { PlanningPlan } from "@/lib/planning";

// Live state of the plan request that is running now, shared by the planner's
// request function and the waiting screen. Every field reflects an event the
// server actually sent; nothing here is timed or simulated.

type Day = PlanningPlan["days"][number];
export type PlanStage =
  | "drafting"
  | "finishing"
  | "retrying"
  | "checking"
  | "repairing";
export type PlanStreamState = {
  id: number;
  // True once the server answers with a stream (not every provider streams).
  streaming: boolean;
  stage: PlanStage | null;
  title?: string;
  days: Day[];
  // Day numbers rewritten by the check's repair request.
  repaired: number[];
  // What the check found and the repair request is fixing.
  fixing: string[];
  lastEventAt: number;
};

const idle: PlanStreamState = {
  id: 0,
  streaming: false,
  stage: null,
  days: [],
  repaired: [],
  fixing: [],
  lastEventAt: 0,
};
let state = idle;
let next = 0;
const listeners = new Set<() => void>();

function set(id: number, change: (current: PlanStreamState) => PlanStreamState) {
  if (state.id !== id) return; // A stale or stopped request cannot write.
  state = change(state);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePlanStream() {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => idle,
  );
}

type PlanEvent =
  | { type: "stage"; stage: PlanStage; issues?: string[] }
  | { type: "title"; title: string }
  | { type: "day"; day: Day; repaired?: boolean }
  | { type: "plan"; plan: unknown }
  | { type: "error"; error?: string; code?: string; status?: number };

function apply(id: number, event: PlanEvent) {
  set(id, (current) => {
    const now = Date.now();
    if (event.type === "stage") {
      if (event.stage === "retrying")
        // A retry starts a fresh draft: the earlier preview is discarded.
        return { ...current, stage: "retrying", title: undefined, days: [], repaired: [], fixing: [], lastEventAt: now };
      if (event.stage === "drafting" && current.stage === "retrying")
        return { ...current, stage: "retrying", lastEventAt: now };
      return {
        ...current,
        stage: event.stage,
        fixing: event.stage === "repairing" ? (event.issues ?? []) : current.fixing,
        lastEventAt: now,
      };
    }
    if (event.type === "title") return { ...current, title: event.title, lastEventAt: now };
    if (event.type === "day") {
      const days = [...current.days];
      const at = days.findIndex((day) => day.day === event.day.day);
      if (at >= 0) days[at] = event.day;
      else days.push(event.day);
      days.sort((a, b) => a.day - b.day);
      return {
        ...current,
        // After a retry, the first new day means drafting has resumed.
        stage: current.stage === "retrying" ? "drafting" : current.stage,
        days,
        repaired:
          event.repaired && !current.repaired.includes(event.day.day)
            ? [...current.repaired, event.day.day]
            : current.repaired,
        lastEventAt: now,
      };
    }
    return current;
  });
}

/**
 * Send a planning request. Plan and refinement requests ask for a stream of
 * events; the result has the same shape as the single JSON response, so the
 * caller handles both alike. Aborting `signal` stops reading immediately.
 */
export async function sendPlanRequest(
  body: Record<string, unknown>,
  signal: AbortSignal,
  owner?: string,
): Promise<{ ok: boolean; result: Record<string, unknown> | null }> {
  const id = ++next;
  const streamed = body.mode === "plan";
  state = { ...idle, id, lastEventAt: Date.now() };
  for (const listener of listeners) listener();
  const stopListening = () => set(id, () => ({ ...idle, id }));
  signal.addEventListener("abort", stopListening, { once: true });
  try {
    const response = await fetch("/api/plan", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Gateleaf-User": encodeURIComponent(owner ?? ""),
        "Idempotency-Key": crypto.randomUUID(),
        ...(streamed
          ? { Accept: "application/x-ndjson, application/json" }
          : {}),
      },
      body: JSON.stringify(body),
      signal,
    });
    if (
      !response.ok ||
      !response.body ||
      !/application\/x-ndjson/i.test(response.headers.get("content-type") ?? "")
    ) {
      const result = (await response.json().catch(() => null)) as Record<
        string,
        unknown
      > | null;
      return { ok: response.ok, result };
    }
    set(id, (current) => ({ ...current, streaming: true }));
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let outcome: { ok: boolean; result: Record<string, unknown> | null } | null = null;
    const handle = (line: string) => {
      if (!line.trim()) return;
      let event: PlanEvent;
      try {
        event = JSON.parse(line) as PlanEvent;
      } catch {
        return;
      }
      if (event.type === "plan") outcome = { ok: true, result: { plan: event.plan } };
      else if (event.type === "error")
        outcome = { ok: false, result: { error: event.error, code: event.code } };
      else apply(id, event);
    };
    while (!outcome) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newline = buffer.indexOf("\n");
      while (newline >= 0 && !outcome) {
        handle(buffer.slice(0, newline));
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf("\n");
      }
    }
    if (!outcome) handle(buffer + decoder.decode());
    void reader.cancel().catch(() => {});
    return outcome ?? { ok: false, result: null };
  } finally {
    signal.removeEventListener("abort", stopListening);
  }
}

/** Forget the finished request so the next wait starts empty. */
export function resetPlanStream() {
  state = { ...idle, id: ++next };
  for (const listener of listeners) listener();
}
