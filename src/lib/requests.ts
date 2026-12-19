import type { RequestRecord, Trip } from "./types";

type Reply = NonNullable<Trip["otherReplies"]>[number];
type History = NonNullable<Trip["requestHistory"]>[number];

export type RequestUpdate = {
  mode: "new" | "update";
  filingId?: string;
  cutoff?: string;
};

// Keep older trips readable without attaching a single legacy request to every
// future copy. An empty filingId explicitly means an unlinked follow-up.
export function defaultFiling(t: Trip) {
  return (
    t.responseContext?.filingId ??
    t.requests?.[0]?.filingId ??
    (t.filings.length === 1 ? t.filings[0].id : "")
  );
}

export function replyFor(t: Trip, filingId: string): Reply | undefined {
  if (defaultFiling(t) === filingId)
    return {
      filingId,
      signature: t.responseContext?.signature ?? "",
      completedAt: t.responseContext?.completedAt,
      text: t.response,
      done: t.requestDone,
    };
  return t.otherReplies?.find((r) => r.filingId === filingId);
}

function legacyRequests(t: Trip): RequestRecord[] {
  const { request, deadline } = t.facts;
  if (!request && !deadline) return [];
  const ids = new Set([
    defaultFiling(t),
    ...(t.otherReplies ?? []).map((r) => r.filingId),
  ]);
  return Array.from(ids, (filingId) => ({ filingId, request, deadline }));
}

export function requestFor(t: Trip, filingId: string): RequestRecord {
  if (!t.requests)
    return { filingId, request: t.facts.request, deadline: t.facts.deadline };
  return t.requests.find((r) => r.filingId === filingId) ?? { filingId };
}

export function pendingReply(t: Trip) {
  const open = (t.requests ?? legacyRequests(t)).filter(
    (r) => (r.request || r.deadline) && !replyFor(t, r.filingId)?.done,
  );
  return open.sort((a, b) =>
    (a.deadline || "9999-12-31").localeCompare(b.deadline || "9999-12-31"),
  )[0]?.filingId;
}

// Retain the exact time wording, without guessing a time zone or treating
// an ordinary date/flight number as a time. Only one clear cutoff is suggested.
export function requestCutoff(text: string) {
  const times = text.match(
    /\b(?:(?:0?[1-9]|1[0-2])(?::[0-5]\d)?\s*[ap]\.?m\.?|(?:[01]?\d|2[0-3]):[0-5]\d)(?:\s*(?:(?:utc|gmt)(?:\s*[+-]\d{1,2}(?::?\d{2})?)?|ist|jst|bst|cet|cest|e[ds]t|c[ds]t|p[ds]t|indian standard time|japan standard time|local time))?\b/gi,
  );
  return times?.length === 1 ? times[0].slice(0, 80) : "";
}

function writeReply(t: Trip, next: Reply): Trip {
  const prior = replyFor(t, defaultFiling(t));
  const otherReplies = (t.otherReplies ?? []).filter(
    (r) => r.filingId !== next.filingId,
  );
  if (prior && prior.filingId !== next.filingId && (prior.text || prior.done))
    otherReplies.push(prior);
  return {
    ...t,
    responseContext: {
      filingId: next.filingId,
      signature: next.signature,
      completedAt: next.completedAt,
    },
    response: next.text,
    requestDone: next.done,
    otherReplies,
  };
}

function snapshot(
  t: Trip,
  record: RequestRecord,
  reply: Reply,
  today: string,
): History[] {
  const entry = {
    ...record,
    recordedAt: today,
    completedAt: reply.completedAt,
    done: reply.done,
    text: reply.text,
  };
  return [...(t.requestHistory ?? []), entry];
}

// The text becomes stale when its evidence changes. A completed action is
// historical, so keep a dated copy even after the user revises that text.
export function recordReply(t: Trip, next: Reply, today: string): Trip {
  const prior = replyFor(t, next.filingId);
  const saved = writeReply(t, {
    ...next,
    completedAt: next.done
      ? prior?.done
        ? prior.completedAt
        : today
      : undefined,
  });
  if (next.done && !prior?.done) {
    saved.requestHistory = snapshot(
      t,
      requestFor(t, next.filingId),
      { ...next, completedAt: today },
      today,
    );
  }
  return saved;
}

// Apply the two request fields together. The main facts mirror the last
// edited request for the document viewer. Other copies keep their own pair.
export function setRequest(
  t: Trip,
  request: RequestRecord,
  mode: RequestUpdate["mode"],
  today: string,
): Trip {
  const { filingId } = request;
  const active = t.requests ?? legacyRequests(t);
  const previous = active.find((r) => r.filingId === filingId);
  const oldReply = replyFor(t, filingId);
  const fresh = mode === "new" || !request.request;
  const next = writeReply(t, {
    filingId,
    text: fresh ? "" : (oldReply?.text ?? ""),
    signature: fresh ? "" : (oldReply?.signature ?? ""),
    done: false,
  });
  // Completed records already have an immutable snapshot. Older trips may
  // have no completion timestamp, so never infer it from today's date.
  if (
    (oldReply?.done && !oldReply.completedAt) ||
    (fresh && !oldReply?.done && (previous || oldReply?.text))
  )
    next.requestHistory = snapshot(
      t,
      previous ?? { filingId },
      oldReply ?? { filingId, text: "", done: false, signature: "" },
      today,
    );
  next.requests = active.filter((r) => r.filingId !== filingId);
  if (request.request || request.deadline) next.requests.unshift(request);
  next.facts = { ...t.facts };
  next.origins = { ...t.origins };
  for (const k of ["request", "deadline"] as const) {
    const value = next.requests[0]?.[k];
    if (value) {
      next.facts[k] = value;
      next.origins[k] = "manual";
    } else {
      delete next.facts[k];
      delete next.origins[k];
    }
  }
  return next;
}
