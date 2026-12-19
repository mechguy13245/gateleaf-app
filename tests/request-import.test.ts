import assert from "node:assert/strict";
import { test } from "node:test";
import { unverifiedField } from "../src/lib/evidence-review";
import {
  messageDraft,
  requestIssue,
  requestSources,
} from "../src/components/RequestReview";
import {
  conflictingDeadline,
  requestFor,
  pendingReply,
  recordReply,
  setRequest,
} from "../src/lib/requests";
import { applyEvidence, sample } from "../src/lib/trip";
import { tripSchema, type Source } from "../src/lib/types";

function chain(
  page: number,
  request = "Please provide bank statements.",
): Source {
  return {
    id: "mail",
    kind: "request",
    name: "Forwarded messages.pdf",
    addedAt: "2026-12-19",
    warnings: [],
    days: [],
    fields: [
      { key: "request", value: request, evidence: request, page },
      {
        key: "deadline",
        value: "2026-12-24",
        evidence: "Send a corrected schedule by 3 pm IST on 24 December 2026.",
        page: 1,
      },
    ],
  };
}

test("separate pages need explicit confirmation, which cannot override contradictory dates", () => {
  const message = messageDraft(chain(2), "a");
  assert.match(requestIssue(message), /different pages/);
  assert.equal(requestIssue({ ...message, verifiedPages: true }), "");
  assert.equal(requestIssue(messageDraft(chain(1), "a")), "");
  const conflict = "Please provide bank statements by 22 December 2026.";
  for (const p of [1, 2]) {
    const mixed = messageDraft(chain(p, conflict), "a");
    assert.match(
      requestIssue({ ...mixed, verifiedPages: true }),
      /22 Dec 2026.*24 Dec 2026/,
    );
    assert.equal(requestIssue({ ...mixed, deadline: "2026-12-22" }), "");
  }
});

test("explicit deadlines tolerate ISO, English dates, local time zones and unambiguous numeric formats", () => {
  for (const text of [
    "by 2026-12-24",
    "by 3:00 pm IST on 24 December 2026",
    "Deadline: 24 Dec 2026",
    "Due date is December 24, 2026",
    "due on 24/12/2026",
    "by 12/24/2026",
    "no later than 17:00 JST on Thursday, 24th Dec 2026",
  ]) {
    assert.equal(conflictingDeadline(text, "2026-12-22"), "2026-12-24", text);
    assert.equal(conflictingDeadline(text, "2026-12-24"), undefined, text);
  }
  for (const text of [
    "issued 23 December 2026",
    "due on 03/04/2026",
    "by the office on 23 December 2026",
    "no deadline given",
    "by 29 February 2026",
    "due 24 December",
    "Appointment on 22 December 2026. The statement covers November 2026.",
    "Due 20 Dec 2026 or due 22 Dec 2026.",
    "Due 20 Dec 2026 or 22 Dec 2026.",
    "Original deadline: 20 Dec 2026. An extension has been granted.",
  ]) {
    assert.equal(conflictingDeadline(text, "2026-12-24"), undefined, text);
  }
});

test("a deadline-only import requires the traveler to enter the new request", () => {
  const source = chain(1);
  source.fields = source.fields.filter((f) => f.key === "deadline");
  const message = messageDraft(source, "");
  assert.equal(message.request, "");
  assert.match(requestIssue(message), /A date alone/);
  assert.equal(message.cutoff, "3 pm IST");
  assert.equal(
    requestIssue({
      ...message,
      request: "Please provide a corrected schedule.",
    }),
    "",
  );
});

test("updating identical details preserves completion, reply, timestamp and history while refreshing evidence", () => {
  const t = sample(),
    filingId = t.filings[0].id;
  const source = chain(1);
  const { request, deadline, cutoff } = messageDraft(source, filingId);
  const active = setRequest(
    t,
    { filingId, request, deadline, cutoff },
    "new",
    "2026-12-18",
  );
  const prior = recordReply(
    active,
    { filingId, text: "Bank information", done: true, signature: "A" },
    "2026-12-19",
  );
  const next = tripSchema.parse(
    applyEvidence(
      prior,
      { ...prior.facts },
      { ...prior.origins, request: source.id, deadline: source.id },
      [source],
      false,
      [],
      { mode: "update", filingId, cutoff },
    ),
  );
  assert.equal(next.requestDone, true);
  assert.equal(next.response, "Bank information");
  assert.equal(next.responseContext?.completedAt, "2026-12-19");
  assert.deepEqual(next.requestHistory, prior.requestHistory);
  assert.equal(next.origins.deadline, source.id);
  assert.equal(pendingReply(next), undefined);
  const changed = setRequest(
    next,
    { ...requestFor(next, filingId), cutoff: "4 pm IST" },
    "update",
    "2026-12-20",
  );
  assert.equal(changed.requestDone, false);
  assert.equal(pendingReply(changed), filingId);
  assert.deepEqual(changed.requestHistory, next.requestHistory);
});

test("an unverified request in mixed evidence has a reachable editor without borrowing an earlier request", () => {
  const mixed: Source = {
    ...chain(1),
    kind: "mixed",
    fields: [
      {
        key: "arrival",
        value: "2027-02-03",
        evidence: "Arrive 3 February 2027",
        page: 1,
      },
    ],
    warnings: [unverifiedField("request")],
  };
  assert.deepEqual(requestSources([mixed]), [mixed]);
  const draft = messageDraft(mixed, "first");
  assert.equal(draft.request, "");
  assert.match(requestIssue(draft), /Enter the requested paperwork/);
});
