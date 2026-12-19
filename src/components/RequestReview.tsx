import { requestFor, requestCutoff } from "@/lib/requests";
import { fmt } from "@/lib/trip";
import { sourceLabel } from "@/lib/evidence-review";
import type { Trip, Source } from "@/lib/types";
import { Notice } from "./shared";

export function requestSources(sources: Source[]) {
  return sources.filter(
    (s) =>
      s.kind === "request" ||
      s.fields.some((f) => f.key === "request" || f.key === "deadline"),
  );
}

// Start both fields from one message. A missing or ambiguous field is
// intentionally left blank rather than borrowing an older submission's value.
export function messageDraft(source: Source, filingId: string) {
  const single = (key: "request" | "deadline") => {
    const values = source.fields.filter((f) => f.key === key);
    return new Set(values.map((f) => f.value)).size === 1
      ? values[0]
      : undefined;
  };
  const request = single("request"),
    deadline = single("deadline");
  return {
    source,
    filingId,
    mode: "new" as "new" | "update",
    request: request?.value || "",
    deadline: deadline?.value || "",
    cutoff:
      requestCutoff(deadline?.evidence ?? "") ||
      requestCutoff(request?.value ?? ""),
  };
}
type Message = ReturnType<typeof messageDraft>;
export function requestIssue(message: Message) {
  if (!message.request.trim())
    return "Enter the requested paperwork from the original message. A date alone can’t replace an earlier request.";
  const due = message.source.fields.filter((f) => f.key === "deadline");
  if (!message.deadline && due.length)
    return "Choose or enter the deadline from this message.";
  if (!message.deadline && message.cutoff.trim())
    return "Add the requested date for this time, or clear the time.";
  return "";
}

export function RequestReview({
  message,
  sources,
  trip,
  change,
}: {
  message: Message;
  sources: Source[];
  trip: Trip;
  change: (message: Message) => void;
}) {
  const prior = requestFor(trip, message.filingId);
  const evidence = message.source.fields.filter(
    (f) => f.key === "deadline" || f.key === "request",
  );
  return (
    <fieldset className="stack small">
      <legend>Check this request</legend>
      {sources.length > 1 && (
        <label>
          Message to use
          <select
            value={message.source.id}
            onChange={(e) =>
              change(
                messageDraft(
                  sources.find((s) => s.id === e.target.value)!,
                  message.filingId,
                ),
              )
            }
          >
            {sources.map((s) => (
              <option value={s.id} key={s.id}>
                {sourceLabel(s, sources)}
              </option>
            ))}
          </select>
          <small>
            Save one request at a time. Other messages stay in saved evidence.
          </small>
        </label>
      )}
      {trip.filings.length > 0 && (
        <label>
          Related submission
          <select
            value={message.filingId}
            onChange={(e) =>
              change({ ...message, filingId: e.target.value, mode: "new" })
            }
          >
            <option value="">No submission linked</option>
            {trip.filings.map((f, i) => (
              <option key={f.id} value={f.id}>
                {f.name} · {fmt(f.submittedAt)} · Copy {i + 1}
              </option>
            ))}
          </select>
        </label>
      )}
      {(prior.request || prior.deadline) && (
        <>
          <p className="fine">
            Previous request · {prior.request || "Text missing"} ·{" "}
            {fmt(prior.deadline)}
          </p>
          <label>
            How should this be saved?
            <select
              value={message.mode}
              onChange={(e) =>
                change({
                  ...message,
                  mode: e.target.value === "new" ? "new" : "update",
                })
              }
            >
              <option value="new">
                New request · keep the previous record
              </option>
              <option value="update">Update existing request</option>
            </select>
          </label>
        </>
      )}
      {evidence.map((field, i) => (
        <button
          className="source"
          key={i}
          onClick={() =>
            change({
              ...message,
              [field.key]: field.value,
              cutoff:
                field.key === "deadline"
                  ? requestCutoff(field.evidence) ||
                    requestCutoff(message.request)
                  : message.cutoff,
            })
          }
        >
          <b>
            {message.source.name} · p. {field.page} ·{" "}
            {field.key === "deadline" ? "Requested by" : "Document request"}
          </b>{" "}
          {field.evidence}
        </button>
      ))}
      <label>
        Document request
        <textarea
          id="incoming-request"
          rows={4}
          maxLength={2000}
          value={message.request}
          onChange={(e) => change({ ...message, request: e.target.value })}
        />
      </label>
      <div className="grid2">
        <label>
          Requested by
          <input
            id="incoming-deadline"
            type="date"
            value={message.deadline}
            onChange={(e) => change({ ...message, deadline: e.target.value })}
          />
        </label>
        <label>
          Time and time zone
          <input
            maxLength={80}
            value={message.cutoff}
            placeholder="Only if stated"
            onChange={(e) => change({ ...message, cutoff: e.target.value })}
          />
        </label>
      </div>
      {requestIssue(message) && <Notice>{requestIssue(message)}</Notice>}
    </fieldset>
  );
}
