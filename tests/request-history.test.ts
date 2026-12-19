import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyEvidence,
  reopenTasks,
  sample,
  removeSource,
} from "../src/lib/trip";
import {
  duplicateSubmission,
  pendingReply,
  prepareReply,
  replyFor,
  requestCutoff,
  requestFor,
  responseBasis,
  saveReply,
  setRequest,
} from "../src/lib/filing";
import { tripSchema } from "../src/lib/types";

const bank =
  "Please provide a bank statement covering the last six months by 22 December 2026.";
const schedule =
  "Please now submit a corrected Schedule of Stay and updated flight confirmation by 3:00 pm IST on 24 December 2026.";
const today = "2026-12-19";

test("a new request has its own text, date and time, independent of prior completions on the same copy", () => {
  const t = sample();
  const filingId = t.filings[0].id;
  const first = setRequest(
    t,
    { filingId, request: bank, deadline: "2026-12-22" },
    "new",
    today,
  );
  const done = saveReply(first, filingId, "a", "Prior bank reply", true);
  const next = applyEvidence(
    done,
    { ...t.facts, request: schedule, deadline: "2026-12-24" },
    { ...t.origins, request: "manual", deadline: "manual" },
    [],
    false,
    [],
    { mode: "new", filingId },
  );
  const saved = tripSchema.parse(JSON.parse(JSON.stringify(next)));
  assert.equal(saved.requestHistory?.length, 1);
  assert.equal(saved.requestHistory?.[0].request, bank);
  assert.equal(saved.requestHistory?.[0].deadline, "2026-12-22");
  assert.equal(saved.requestHistory?.[0].text, "Prior bank reply");
  assert.equal(saved.requestHistory?.[0].done, true);
  assert.equal(requestFor(saved, filingId).cutoff, "3:00 pm IST");
  assert.equal(saved.response, "");
  assert.equal(saved.requestDone, false);
  assert.equal(pendingReply(saved), filingId);
  const reply = prepareReply(saved, t.filings[0]);
  assert.match(reply, /Schedule of Stay.*updated flight confirmation/);
  assert.doesNotMatch(reply, /bank statement/i);
});

test("finishing a bank request on another copy keeps the first reply, signature and durable completion", () => {
  const t = sample(),
    a = t.filings[0],
    b = { ...a, id: "b", days: t.days };
  t.filings.push(b);
  const first = setRequest(
    t,
    { filingId: a.id, request: schedule, deadline: "2026-12-24" },
    "new",
    today,
  );
  const done = saveReply(first, a.id, "prior", "A response", true);
  const next = setRequest(
    done,
    { filingId: b.id, request: bank, deadline: "2026-12-22" },
    "new",
    today,
  );
  assert.equal(pendingReply(next), b.id);
  assert.equal(responseBasis(next, a.id), responseBasis(first, a.id));
  const reply = prepareReply(
    next,
    b,
    "I can provide the requested six months of statements.",
  );
  assert.match(reply, /six months of statements/);
  assert.doesNotMatch(
    reply,
    /departure|schedule|flight confirmation|attached/i,
  );
  const finished = tripSchema.parse(saveReply(next, b.id, "new", reply, true));
  assert.equal(pendingReply(finished), undefined);
  assert.equal(replyFor(finished, a.id)?.done, true);
  assert.equal(requestFor(finished, a.id).request, schedule);
  assert.equal(requestFor(finished, b.id).request, bank);
  const changed = reopenTasks(
    finished,
    removeSource(finished, t.sources[1].id),
  );
  assert.equal(pendingReply(changed), undefined);
  assert.equal(changed.requestHistory?.length, 2);
  assert.ok(changed.requestHistory?.every((h) => h.done && h.completedAt));
  assert.notEqual(responseBasis(changed, a.id), responseBasis(finished, a.id));
  assert.equal(replyFor(changed, a.id)?.text, "A response");
});

test("unlinked and linked requests stay distinct, with the earliest outstanding deadline first", () => {
  const t = sample();
  const filingId = t.filings[0].id;
  const first = setRequest(
    t,
    { filingId: "", request: bank, deadline: "2026-12-22" },
    "new",
    today,
  );
  const next = setRequest(
    first,
    { filingId, request: schedule, deadline: "2026-12-24" },
    "new",
    today,
  );
  assert.equal(pendingReply(next), "");
  const done = saveReply(next, "", "signature", "Bank", true);
  assert.equal(pendingReply(done), filingId);
  assert.equal(requestFor(done, "").deadline, "2026-12-22");
  assert.doesNotMatch(
    prepareReply(done, undefined, "", ""),
    /schedule|submitted/i,
  );
  assert.ok(
    prepareReply(done, undefined, "", "").includes("financial records"),
  );
});

test("no new date, completed time or time zone is inferred", () => {
  assert.equal(requestCutoff(schedule), "3:00 pm IST");
  assert.equal(requestCutoff("Due by 17:00 JST on 9 January."), "17:00 JST");
  assert.equal(requestCutoff("Due 3 pm."), "3 pm");
  assert.equal(requestCutoff("By 17:00 or 19:00."), "");
  assert.equal(requestCutoff("Due 2026-12-24."), "");
  const t = sample();
  t.requestDone = true;
  t.facts.request = bank;
  t.facts.deadline = "2026-12-22";
  const update = setRequest(
    t,
    { filingId: t.filings[0].id, request: schedule },
    "new",
    today,
  );
  assert.equal(update.facts.deadline, undefined);
  assert.equal(update.requestHistory?.[0]?.completedAt, undefined);
  assert.equal(update.requestHistory?.[0]?.done, true);
  assert.equal(update.requestHistory?.[0]?.deadline, "2026-12-22");
});

test("equivalent rows for the same date and traveler match a duplicate, distinct copies do not", () => {
  const t = sample(),
    copy = t.filings[0];
  assert.equal(
    duplicateSubmission(
      t,
      copy.personId,
      copy.submittedAt,
      structuredClone(copy.days),
    ),
    0,
  );
  assert.equal(
    duplicateSubmission(t, t.people[0].id, copy.submittedAt, copy.days),
    -1,
  );
  assert.equal(
    duplicateSubmission(t, copy.personId, "2026-12-16", copy.days),
    -1,
  );
  assert.equal(
    duplicateSubmission(t, copy.personId, copy.submittedAt, t.days),
    -1,
  );
});
