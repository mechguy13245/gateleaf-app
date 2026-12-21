import { pendingFiling } from "@/lib/guidance";
import { useGuide } from "./Guidance";
import { useEffect, useState } from "react";
import { Check, Plus, FileText, ArrowRight, Download } from "lucide-react";
import { type App, Modal, Notice, PanelTitle, download } from "./shared";
import { sources, validDate } from "@/lib/rules";
import { fmt, isoToday, uid } from "@/lib/trip";
import { Changes, useDirty } from "./Schedule";
import type { Day, Filing as Submitted, Trip } from "@/lib/types";
import {
  basisSignature,
  defaultFiling,
  duplicateSubmission,
  requestFor,
  requestCutoff,
  requestDateWarning,
  setRequest,
  replyFor,
  saveReply,
  changedFields,
  dateDifferences,
  deadlineLabel,
  prepareReply,
  responseBasis,
} from "@/lib/filing";
import styles from "./Filing.module.css";

function FiledCopy({
  app,
  copy,
  index,
  select,
}: {
  app: App;
  copy: Submitted;
  index: number;
  select: () => void;
}) {
  const { trip } = app;
  const dates = dateDifferences(trip, copy);
  const changes = changedFields(copy.days, trip.days);
  return (
    <article className={"stack small " + styles.record}>
      <div className="row split">
        <h3>
          {copy.name} · {fmt(copy.submittedAt)}
        </h3>
        <span className="tag mutedtag">Copy {index + 1}</span>
      </div>
      {dates.map((d) => (
        <Notice key={d.field}>
          <strong>{d.field} date differs</strong>
          <div>
            Submitted schedule {d.edge} on <b>{fmt(d.filed)}</b>. Current{" "}
            {d.field.toLowerCase()} is <b>{fmt(d.now)}</b>.
          </div>
        </Notice>
      ))}
      {changes.length ? (
        <details open={index === trip.filings.length - 1}>
          <summary>
            Compare {changes.length}{" "}
            {changes.length === 1 ? "change" : "changes"} with the working
            schedule
          </summary>
          <div className={styles.difference}>
            {changes.map((d, i) => (
              <div key={i}>
                <strong>
                  {fmt(d.date)} · {d.field}
                </strong>
                <div className={styles.pair}>
                  <div>
                    <small>Submitted</small>
                    {d.before}
                  </div>
                  <div>
                    <small>Working schedule</small>
                    {d.after}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </details>
      ) : (
        <p>Rows match the working schedule.</p>
      )}
      <details>
        <summary>View submitted copy</summary>
        {copy.note && <p>{copy.note}</p>}
        {copy.days.map((d, j) => (
          <p key={j}>
            <b>{fmt(d.date)}</b> ·{" "}
            {[d.activity, d.contact, d.accommodation]
              .filter(Boolean)
              .join(" · ")}
          </p>
        ))}
        <p className="fine">
          The PDF reconstructs the recorded rows. Keep your original submission
          separately.
        </p>
        <button
          className="link"
          onClick={async () => {
            try {
              const { schedulePDF } = await import("@/lib/export");
              download(
                "Recorded-schedule-" + (index + 1) + ".pdf",
                await schedulePDF(copy.days),
              );
            } catch (e) {
              app.error((e as Error).message);
            }
          }}
        >
          Download recorded schedule
        </button>
      </details>
      <button className="link" onClick={select}>
        Follow up for {copy.name} · Copy {index + 1}
        <ArrowRight />
      </button>
    </article>
  );
}

function copyLabel(trip: Trip, id: string) {
  const i = trip.filings.findIndex((f) => f.id === id);
  return i < 0
    ? "No submission linked"
    : trip.filings[i].name + " · Copy " + (i + 1);
}

function RequestHistory({ trip }: { trip: Trip }) {
  if (!trip.requestHistory?.length) return null;
  return (
    <section className="card pad stack">
      <PanelTitle title="Earlier requests">
        A finished request stays on record, even if your bookings change.
      </PanelTitle>
      {trip.requestHistory.toReversed().map((record, index) => (
        <details className={styles.history} key={index}>
          <summary>
            {copyLabel(trip, record.filingId)} ·{" "}
            {record.done
              ? record.completedAt
                ? "Completed " + fmt(record.completedAt)
                : "Completed · date unknown"
              : "Archived " + fmt(record.recordedAt)}
          </summary>
          {record.deadline && (
            <p>
              Due {fmt(record.deadline)} {record.cutoff}
            </p>
          )}
          {record.request && <p>{record.request}</p>}
          {record.text && <p className={styles.savedText}>{record.text}</p>}
          {!record.done && (
            <p className="fine">
              Replaced by a newer request. No completion recorded.
            </p>
          )}
        </details>
      ))}
    </section>
  );
}

function RequestEditor({
  app,
  selected,
  mode,
  close,
  saved,
}: {
  app: App;
  selected: string;
  mode: "new" | "update";
  close: () => void;
  saved: () => void;
}) {
  const [error, setError] = useState("");
  const { trip } = app;
  const prior = requestFor(trip, selected);
  const fresh = mode === "new";
  const [body, setBody] = useState(fresh ? "" : (prior.request ?? ""));
  const [deadline, setDeadline] = useState(fresh ? "" : (prior.deadline ?? ""));
  const [cutoff, setCutoff] = useState(
    fresh ? "" : (prior.cutoff ?? requestCutoff(prior.request ?? "")),
  );
  const conflict = requestDateWarning(body, deadline);
  const changed =
    body !== (fresh ? "" : (prior.request ?? "")) ||
    deadline !== (fresh ? "" : (prior.deadline ?? "")) ||
    cutoff !==
      (fresh ? "" : (prior.cutoff ?? requestCutoff(prior.request ?? "")));
  return (
    <Modal
      title={fresh ? "New request" : "Edit request"}
      close={() => {
        if (!changed || confirm("Discard the unsaved request?")) close();
      }}
    >
      <form
        className="stack"
        onChange={() => setError("")}
        onSubmit={async (e) => {
          e.preventDefault();
          if (!changed && !fresh) {
            close();
            return;
          }
          if (!body.trim()) {
            setError(
              "Enter the wording of this request before saving the deadline.",
            );
            return;
          }
          if (conflict) {
            e.currentTarget
              .querySelector<HTMLInputElement>('input[name="deadline"]')
              ?.focus();
            return;
          }
          if (cutoff.trim() && !deadline) {
            setError("Enter the due date for this time or leave both blank.");
            return;
          }
          const next = setRequest(
            trip,
            {
              filingId: selected,
              request: body.trim(),
              deadline: deadline || undefined,
              cutoff: cutoff.trim() || undefined,
            },
            mode,
            isoToday(),
          );
          if (
            await app.save(
              next,
              undefined,
              fresh ? "New request saved" : "Request updated",
            )
          )
            saved();
          else
            setError(
              "The request wasn’t saved. Close this window to review the problem.",
            );
        }}
      >
        <strong>{copyLabel(trip, selected)}</strong>
        <p>
          Copy the relevant wording from the filing office. Leave out names, IDs
          and case numbers.
        </p>
        {fresh && (
          <p className="fine">
            The previous request and response will stay in Request history.
          </p>
        )}
        <label>
          Document request
          <textarea
            required
            name="request"
            rows={5}
            maxLength={2000}
            value={body}
            onChange={(e) => {
              const next = e.target.value;
              if (!cutoff || cutoff === requestCutoff(body))
                setCutoff(requestCutoff(next));
              setBody(next);
            }}
          />
        </label>
        <label>
          Requested by
          <input
            type="date"
            name="deadline"
            aria-invalid={!!conflict}
            aria-describedby={conflict ? "request-conflict" : undefined}
            value={deadline}
            onChange={(e) => setDeadline(e.target.value)}
          />
        </label>
        {conflict && (
          <Notice>
            <span id="request-conflict">{conflict}</span>
          </Notice>
        )}
        <label>
          Time and time zone
          <input
            value={cutoff}
            maxLength={80}
            placeholder="For example, 3 pm IST"
            onChange={(e) => setCutoff(e.target.value)}
          />
        </label>
        <p className="fine">
          Leave missing details blank. Verify the deadline against the original
          message.
        </p>
        {error && <Notice>{error}</Notice>}
        <button className="primary" disabled={app.busy}>
          Save request
        </button>
      </form>
    </Modal>
  );
}

function SubmissionEditor({
  app,
  close,
  added,
  preferredTraveler,
}: {
  app: App;
  close: () => void;
  added: (copy: Submitted) => void;
  preferredTraveler: string;
}) {
  const { trip, save, busy } = app;
  const [recordError, setError] = useState("");
  const [traveler, setTraveler] = useState(preferredTraveler);
  const [submittedAt, setSubmittedAt] = useState(isoToday);
  const [allowDuplicate, setAllowDuplicate] = useState(false);
  const versions = [
    { id: "current", label: "Current schedule", days: trip.days },
    { id: "print", label: "Last reviewed PDF", days: trip.lastPrint },
    ...trip.sources
      .filter((s) => s.kind === "schedule" || s.kind === "mixed")
      .map((s) => ({ id: s.id, label: "Imported · " + s.name, days: s.days })),
  ].filter((v) => v.days.length > 0);
  const [version, setVersion] = useState(versions[0]?.id);
  const [recording, setRows] = useState(versions[0]?.days ?? []);
  const [modified, setModified] = useState(false);
  function update(rows: Day[]) {
    setRows(rows);
    setModified(true);
  }
  const [verified, verify] = useState(false);
  const setVerified = (value: boolean) => {
    if (!value) setAllowDuplicate(false);
    verify(value);
  };
  const duplicate = duplicateSubmission(trip, traveler, submittedAt, recording);
  const person = trip.people.find((p) => p.id === traveler);
  return (
    <Modal title="Record a submission" close={close}>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const p = person;
          if (!p || !verified || (duplicate >= 0 && !allowDuplicate)) return;
          if (!validDate(submittedAt) || submittedAt > isoToday()) {
            setError("Check the submission date.");
            return;
          }
          if (!recording.length || recording.some((d) => !validDate(d.date))) {
            setError("Check the dates on the submitted rows.");
            return;
          }
          const filing = {
            id: uid(),
            name: p.name,
            personId: p.id,
            submittedAt,
            days: recording,
            note: String(data.get("note")),
          };
          if (
            await save(
              { ...trip, filings: [...trip.filings, filing] },
              undefined,
              "A separate copy was recorded.",
            )
          )
            added(filing);
          else setError("Unable to save. Close this dialog to see the issue.");
        }}
      >
        <label>
          Traveler
          <select
            name="traveler"
            value={traveler}
            onChange={(e) => {
              setTraveler(e.target.value);
              setVerified(false);
            }}
          >
            {trip.people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Date submitted
          <input
            required
            type="date"
            name="date"
            value={submittedAt}
            max={isoToday()}
            onChange={(e) => {
              setSubmittedAt(e.target.value);
              setVerified(false);
            }}
          />
        </label>
        {versions.length > 1 && (
          <label>
            Schedule version
            <select
              value={version}
              onChange={(e) => {
                if (
                  modified &&
                  !confirm(
                    "Discard your changes to this copy and switch versions?",
                  )
                )
                  return;
                const next = versions.find((v) => v.id === e.target.value)!;
                setRows(next.days);
                setVersion(next.id);
                setModified(false);
                setVerified(false);
              }}
            >
              {versions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <details className={styles.edits}>
          <summary>Review or adjust {recording.length} submitted rows</summary>
          <p>
            Match the copy actually filed, even if it contains a mistake.
            Changes here leave the working schedule untouched.
          </p>
          {recording.map((d, i) => (
            <details className={styles.edit} key={i}>
              <summary>
                {fmt(d.date)} · {d.activity || "No activity entered"}
              </summary>
              {(["date", "activity", "contact", "accommodation"] as const).map(
                (k) => (
                  <label key={k}>
                    {k[0].toUpperCase() + k.slice(1)}
                    <input
                      type={k === "date" ? "date" : "text"}
                      maxLength={500}
                      value={d[k]}
                      onChange={(e) => {
                        update(
                          recording.map((row, j) =>
                            i === j ? { ...row, [k]: e.target.value } : row,
                          ),
                        );
                        setVerified(false);
                      }}
                    />
                  </label>
                ),
              )}
              <button
                type="button"
                className="link red"
                disabled={recording.length === 1}
                onClick={() => {
                  update(recording.filter((_, j) => j !== i));
                  setVerified(false);
                }}
              >
                Remove this row
              </button>
            </details>
          ))}
          <button
            type="button"
            className="link"
            disabled={recording.length >= 100}
            onClick={() => {
              update([
                ...recording,
                { date: "", activity: "", contact: "", accommodation: "" },
              ]);
              setVerified(false);
            }}
          >
            Add submitted row
          </button>
        </details>
        <label>
          Notes on any changes made by hand
          <textarea name="note" maxLength={500} rows={2} />
        </label>
        <p className="subtle">
          <strong>
            {person?.name} · {fmt(submittedAt)}
          </strong>
          <br />
          {versions.find((v) => v.id === version)?.label}
          {modified ? " with your edits" : ""} · {fmt(recording[0]?.date)} –{" "}
          {fmt(recording.at(-1)?.date)}
        </p>
        {duplicate >= 0 && (
          <Notice>
            <strong>
              Copy {duplicate + 1} already has these same rows for{" "}
              {person?.name} on {fmt(submittedAt)}.
            </strong>
            <label className="check">
              <input
                type="checkbox"
                checked={allowDuplicate}
                onChange={(e) => setAllowDuplicate(e.target.checked)}
              />
              I submitted these rows again and need a separate record.
            </label>
          </Notice>
        )}
        <label className="check">
          <input
            required
            type="checkbox"
            checked={verified}
            onChange={(e) => setVerified(e.target.checked)}
          />
          I submitted this version. The recorded copy cannot be edited.
        </label>
        {recordError && <Notice>{recordError}</Notice>}
        <button
          className="primary"
          disabled={busy || !verified || (duplicate >= 0 && !allowDuplicate)}
        >
          <Check />
          Save submitted copy
        </button>
      </form>
    </Modal>
  );
}

export function Filing({ app }: { app: App }) {
  const { trip, save, busy } = app;
  const [edit, setEdit] = useState(false);
  const [manual, setManual] = useState<"new" | "update" | null>(null);
  const [draftNote, setDraftNote] = useState<{
    copy: string;
    value: string;
  } | null>(null);
  const guide = useGuide();
  const [chosen, choose] = useState(() =>
    trip.editing === "filing-response"
      ? defaultFiling(trip)
      : (app.filingId ??
        pendingFiling(trip) ??
        trip.filings.findLast((f) => f.personId === app.travelerId)?.id ??
        defaultFiling(trip)),
  );
  const selected = guide.target?.filingId ?? chosen;
  function select(
    id: string,
    personId = trip.filings.find((f) => f.id === id)?.personId,
  ) {
    guide.close();
    choose(id);
    if (personId) app.selectTraveler(personId);
    app.selectFiling(id);
    setDraftNote(null);
  }
  const [editing, changeReply] = useState<{
    filingId: string;
    basis: string;
    text: string;
  } | null>(null);
  const reply = editing?.filingId === selected ? editing : null;
  const [digest, setDigest] = useState<{
    basis: string;
    signature: string;
  } | null>(null);
  const linked = trip.filings.find((f) => f.id === selected);
  const entry = replyFor(trip, selected);
  const saved = entry?.text ?? "";
  const basis = responseBasis(trip, selected);
  useEffect(() => {
    let current = true;
    basisSignature(basis)
      .then((signature) => {
        if (current) setDigest({ basis, signature });
      })
      .catch(() => {
        if (current) setDigest({ basis, signature: "" });
      });
    return () => {
      current = false;
    };
  }, [basis]);
  const ready = digest?.basis === basis;
  const text = reply?.text ?? saved;
  const stale = reply
    ? reply.basis !== basis
    : !!saved &&
      ready &&
      (!digest.signature || entry?.signature !== digest.signature);
  const dirty =
    !!reply &&
    (text !== saved ||
      (reply.basis === basis && entry?.signature !== digest?.signature));
  const automatic = !app.demo && ready && !!digest.signature;
  function editReply(value: string) {
    changeReply({ filingId: selected, basis, text: value });
    if (automatic)
      app.autosave(saveReply(trip, selected, digest.signature, value, false));
  }
  const completed = !!entry?.done;
  const { request, deadline, cutoff } = requestFor(trip, selected);
  // Before anyone has applied, keep the reply tools out of the way.
  const followUp = !!(
    trip.filings.length ||
    request ||
    deadline ||
    saved ||
    text ||
    completed
  );
  const note = draftNote?.copy === selected ? draftNote.value : "";
  useDirty(dirty);
  const discard = () => !dirty || confirm("Discard the unsaved response?");
  function switchCopy(id: string) {
    if (id === selected) {
      if (linked) app.selectTraveler(linked.personId);
      app.selectFiling(id);
      return true;
    }
    if (!discard()) return false;
    select(id);
    changeReply(null);
    return true;
  }
  function follow(id: string) {
    if (switchCopy(id)) document.getElementById("follow-up")?.focus();
  }
  return (
    <div className="columns">
      <div className="stack">
        <section className="card pad stack">
          <div id="filing-record" tabIndex={-1}>
            <PanelTitle title="What you submitted">
              Keep a dated copy of what each person handed in at VFS. Gateleaf
              never sends anything to VFS or the embassy.
            </PanelTitle>
          </div>
          {deadline && !completed && (
            <button className="link" onClick={() => follow(selected)}>
              {copyLabel(trip, selected)} ·{" "}
              {deadlineLabel(deadline, isoToday())} · {fmt(deadline)} {cutoff}
              <ArrowRight />
            </button>
          )}
          {!trip.filings.length && (
            <div className="empty">
              <FileText />
              <h3>Nothing recorded yet</h3>
              <p>
                After you apply, record what each person handed in. If the
                embassy asks for more, you’ll have the exact copy to compare.
                Printing your schedule doesn’t count as applying.
              </p>
            </div>
          )}
          {trip.filings.map((f, i) => (
            <FiledCopy
              key={f.id}
              app={app}
              copy={f}
              index={i}
              select={() => follow(f.id)}
            />
          ))}
          {trip.filings.length >= 30 ? (
            <Notice>
              This trip has reached the 30-copy limit. Download any records you
              need to keep.
            </Notice>
          ) : trip.days.length ||
            trip.lastPrint.length ||
            trip.sources.some(
              (s) =>
                s.days.length && (s.kind === "schedule" || s.kind === "mixed"),
            ) ? (
            <button
              className="border-btn"
              onClick={() => {
                if (discard()) setEdit(true);
              }}
            >
              <Plus />
              Record a submission
            </button>
          ) : (
            <button
              className="link"
              onClick={() => {
                if (discard()) app.go("Schedule");
              }}
            >
              Prepare schedule
            </button>
          )}
        </section>
        {!followUp ? (
          <section id="follow-up" tabIndex={-1} className="card pad stack">
            <PanelTitle title="If the embassy asks for more">
              Sometimes the embassy asks for another document after you apply.
              When that happens, note what they asked for and the due date here,
              and prepare your reply.
            </PanelTitle>
            <div className="row wrap">
              <button
                className="link"
                onClick={() => {
                  if (discard()) setManual("update");
                }}
              >
                Note a request
              </button>
              <button
                className="link"
                onClick={() => {
                  if (discard()) {
                    app.selectFiling(selected);
                    app.go("Documents");
                  }
                }}
              >
                Add their message <ArrowRight />
              </button>
            </div>
          </section>
        ) : (
          <section id="follow-up" tabIndex={-1} className="card pad stack">
            <PanelTitle title="If the embassy asks for more">
              Note what VFS or the embassy asked for and when it’s due, then
              prepare your reply. Each submitted copy keeps its own request and
              reply.
            </PanelTitle>
            {!!trip.filings.length && (
              <label>
                Related submission
                <select
                  value={selected}
                  onChange={(e) => switchCopy(e.target.value)}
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
            {completed && (
              <p className="subtle" role="status">
                <strong>
                  {entry.completedAt
                    ? "Completed " + fmt(entry.completedAt)
                    : "Completed · date unknown"}
                </strong>{" "}
                · Recorded outside Gateleaf
              </p>
            )}
            {(request || deadline) && (
              <div className="subtle">
                {deadline && (
                  <>
                    <b>
                      {completed
                        ? "Due"
                        : deadlineLabel(deadline, isoToday()) + " ·"}{" "}
                      {fmt(deadline)} {cutoff}
                    </b>
                    <p className="fine">
                      Check the exact time and time zone in the original
                      message.
                    </p>
                  </>
                )}
                {request && <p>{request}</p>}
                {request && /schedule of stay|itinerary/i.test(request) && (
                  <button
                    className="link"
                    onClick={() => {
                      if (discard()) app.go("Schedule");
                    }}
                  >
                    Review schedule for this request <ArrowRight />
                  </button>
                )}
                {!deadline && (
                  <p className="fine">
                    No deadline recorded. Check the original message.
                  </p>
                )}
              </div>
            )}
            <div className="row wrap">
              {(request || deadline || completed) && (
                <button
                  className="link"
                  onClick={() => {
                    if (discard()) setManual("new");
                  }}
                >
                  New request
                </button>
              )}
              <button
                className="link"
                onClick={() => {
                  if (discard()) setManual("update");
                }}
              >
                Edit request
              </button>
              <button
                className="link"
                onClick={() => {
                  if (discard()) {
                    app.selectFiling(selected);
                    app.go("Documents");
                  }
                }}
              >
                Import message <ArrowRight />
              </button>
            </div>
            {stale && (
              <Notice>
                The paperwork changed.{" "}
                {completed && "Your previous completion stays on record. "}
                Review and edit the response or prepare a new draft before
                downloading it.
              </Notice>
            )}
            {ready && !digest.signature && (
              <Notice>
                Use a secure connection to verify the response against this
                copy.
              </Notice>
            )}
            {request && (
              <label>
                What are you providing? (optional)
                <textarea
                  rows={2}
                  maxLength={1200}
                  value={note}
                  onChange={(e) =>
                    setDraftNote({ copy: selected, value: e.target.value })
                  }
                  placeholder="Write a sentence to include in your draft. Omit account numbers and IDs."
                />
                <span className="fine">
                  Your wording is included when you prepare a draft. Add any
                  files separately when you send it.
                </span>
              </label>
            )}
            <button
              className="border-btn"
              disabled={busy || !ready}
              onClick={() => {
                if (
                  !text.trim() ||
                  (!automatic && !dirty) ||
                  confirm("Replace this response with a fresh draft?")
                ) {
                  editReply(prepareReply(trip, linked, note, selected));
                  setDraftNote(null);
                }
              }}
            >
              Prepare response draft
            </button>
            <label>
              Your response
              <textarea
                id="filing-response"
                disabled={busy || !ready}
                value={text}
                onChange={(e) => editReply(e.target.value)}
                rows={text ? 10 : 3}
                placeholder="Add your own wording or prepare a draft above."
                maxLength={6000}
              />
            </label>
            <p className="fine">
              Check the recipient and exact request before sending. Names,
              reference numbers and files aren’t added automatically.
            </p>
            <div className="row wrap">
              <button
                className="primary"
                disabled={
                  busy ||
                  !ready ||
                  !digest.signature ||
                  stale ||
                  (!dirty && !(automatic && reply))
                }
                onClick={async () => {
                  if (!ready || !digest.signature || stale) return;
                  if (
                    await save(
                      saveReply(trip, selected, digest.signature, text, false),
                    )
                  )
                    changeReply(null);
                }}
              >
                Save response
              </button>
              <button
                className="link"
                disabled={!ready || !digest.signature || !text.trim() || stale}
                onClick={() =>
                  download(
                    "Gateleaf-response" +
                      (linked
                        ? "-copy-" +
                          (trip.filings.findIndex((f) => f.id === selected) + 1)
                        : "") +
                      ".txt",
                    text,
                  )
                }
              >
                <Download />
                Download text
              </button>
            </div>
            {(request || deadline || saved) && (
              <label className="check">
                <input
                  type="checkbox"
                  disabled={
                    busy || dirty || stale || !ready || !digest.signature
                  }
                  checked={completed}
                  onChange={(e) => {
                    if (ready)
                      save(
                        saveReply(
                          trip,
                          selected,
                          digest.signature,
                          saved,
                          e.target.checked,
                        ),
                      );
                  }}
                />
                I completed this follow-up outside Gateleaf.
              </label>
            )}
          </section>
        )}
      </div>
      <aside className="stack">
        <RequestHistory trip={trip} />
        <section className="card pad stack">
          <PanelTitle title="Changes since your last PDF">
            Compared with the last schedule you reviewed and downloaded.
          </PanelTitle>
          {trip.lastPrint.length ? (
            <Changes before={trip.lastPrint} after={trip.days} />
          ) : (
            <p>No reviewed PDF saved yet.</p>
          )}
          <button
            className="border-btn"
            onClick={() => {
              if (discard()) app.go("Schedule");
            }}
          >
            Open schedule
            <ArrowRight />
          </button>
        </section>
        <Notice>
          Need to change something you submitted? Ask VFS or the embassy how to
          send it. Keep your original documents offline.{" "}
          <a href={sources.embassy} target="_blank" rel="noreferrer">
            Official contacts
          </a>
        </Notice>
      </aside>
      {manual && (
        <RequestEditor
          app={app}
          selected={selected}
          mode={manual}
          close={() => setManual(null)}
          saved={() => {
            changeReply(null);
            setDraftNote(null);
            setManual(null);
            select(selected);
          }}
        />
      )}
      {edit && (
        <SubmissionEditor
          app={app}
          close={() => setEdit(false)}
          preferredTraveler={
            guide.target?.filingId && linked ? linked.personId : app.travelerId
          }
          added={(copy) => {
            setEdit(false);
            select(copy.id, copy.personId);
            changeReply(null);
          }}
        />
      )}
    </div>
  );
}
