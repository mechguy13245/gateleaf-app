import { requestDateWarning, requestFor, requestCutoff } from "@/lib/filing";
import { fmt } from "@/lib/trip";
import { fieldForWarning, sourceLabel } from "@/lib/evidence-review";
import type { Trip, Source } from "@/lib/types";
import { Notice } from "./shared";

export function requestSources(sources: Source[]) {
  return sources.filter(
    (s) =>
      s.kind === "request" ||
      s.warnings.some((w) => {
        const key = fieldForWarning(w);
        return key === "request" || key === "deadline";
      }) ||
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
    verifiedPages: false,
    mode: "new" as "new" | "update",
    request: request?.value || "",
    deadline: deadline?.value || "",
    cutoff:
      requestCutoff(deadline?.evidence ?? "") ||
      requestCutoff(request?.value ?? ""),
  };
}
type Message = ReturnType<typeof messageDraft>;
function differentPages(m: Message) {
  const pages = (key: "request" | "deadline") =>
    m.source.fields
      .filter((f) => f.key === key && f.value === m[key].trim())
      .map((f) => f.page);
  const wording = pages("request"),
    due = pages("deadline");
  if (
    wording.length &&
    due.length &&
    !wording.some((page) => due.includes(page))
  )
    return { wording: wording[0], due: due[0] };
}
export function requestIssue(message: Message) {
  if (!message.request.trim())
    return "Enter the requested paperwork from the original message. A date alone can’t replace an earlier request.";
  const due = message.source.fields.filter((f) => f.key === "deadline");
  if (!message.deadline && due.length)
    return "Choose or enter the deadline from this message.";
  if (!message.deadline && message.cutoff.trim())
    return "Add the requested date for this time, or clear the time.";
  const conflict = requestDateWarning(message.request, message.deadline);
  if (conflict) return conflict;
  if (!message.verifiedPages && differentPages(message))
    return "The wording and deadline came from different pages. Confirm they belong together.";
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
  const pages = differentPages(message);
  const issue = requestIssue(message);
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
            id="incoming-message"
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
              change({
                ...message,
                filingId: e.target.value,
                mode: "new",
                verifiedPages: false,
              })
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
              verifiedPages: false,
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
          onChange={(e) =>
            change({
              ...message,
              request: e.target.value,
              verifiedPages: false,
            })
          }
        />
      </label>
      <div className="grid2">
        <label>
          Requested by
          <input
            id="incoming-deadline"
            type="date"
            value={message.deadline}
            onChange={(e) =>
              change({
                ...message,
                deadline: e.target.value,
                cutoff:
                  message.cutoff ===
                  messageDraft(message.source, message.filingId).cutoff
                    ? requestCutoff(message.request)
                    : message.cutoff,
                verifiedPages: false,
              })
            }
          />
        </label>
        <label>
          Time and time zone
          <input
            maxLength={80}
            value={message.cutoff}
            placeholder="Only if stated"
            onChange={(e) =>
              change({
                ...message,
                cutoff: e.target.value,
                verifiedPages: false,
              })
            }
          />
        </label>
      </div>
      {pages && (
        <label className="check">
          <input
            type="checkbox"
            checked={message.verifiedPages}
            onChange={(e) =>
              change({ ...message, verifiedPages: e.target.checked })
            }
          />
          I checked that the request on page {pages.wording} and the deadline on
          page {pages.due} belong to the same message.
        </label>
      )}
      {issue && <Notice>{issue}</Notice>}
    </fieldset>
  );
}
