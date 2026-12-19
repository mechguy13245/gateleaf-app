import { pendingFiling } from "@/lib/guidance";
import { useGuide } from "./Guidance";
import { useEffect, useState } from "react";
import { Check, Plus, FileText, ArrowRight, Download } from "lucide-react";
import { type App, Modal, Notice, PanelTitle, download } from "./shared";
import { sources, validDate } from "@/lib/rules";
import { fmt, isoToday, uid, reopenRequest } from "@/lib/trip";
import { Changes, useDirty } from "./Schedule";
import type { Day, Filing as Submitted } from "@/lib/types";
import {
  basisSignature,
  defaultFiling,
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

function RequestEditor({ app, close }: { app: App; close: () => void }) {
  const [error, setError] = useState("");
  const { trip } = app;
  return (
    <Modal title="Edit request" close={close}>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const values = new FormData(e.currentTarget);
          const facts = { ...trip.facts },
            origins = { ...trip.origins };
          let changed = false;
          for (const field of ["request", "deadline"] as const) {
            const value = String(values.get(field) ?? "").trim();
            if (value === (facts[field] || "")) continue;
            changed = true;
            if (value) {
              facts[field] = value;
              origins[field] = "manual";
            } else {
              delete facts[field];
              delete origins[field];
            }
          }
          if (!changed) {
            close();
            return;
          }
          if (
            await app.save(
              { ...trip, facts, origins, ...reopenRequest(trip) },
              undefined,
              "Request updated",
            )
          )
            close();
          else
            setError(
              "The request wasn’t saved. Close this window to review the problem.",
            );
        }}
      >
        <p>
          Copy the relevant wording from the filing office. Leave out names, IDs
          and case numbers.
        </p>
        <label>
          Document request
          <textarea
            name="request"
            rows={5}
            maxLength={2000}
            defaultValue={trip.facts.request}
          />
        </label>
        <label>
          Requested by
          <input
            type="date"
            name="deadline"
            defaultValue={trip.facts.deadline}
          />
        </label>
        <p className="fine">
          Leave the date blank if none was given. Check the exact time and time
          zone in the original message.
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
}: {
  app: App;
  close: () => void;
  added: (id: string) => void;
}) {
  const { trip, save, busy } = app;
  const [recordError, setError] = useState("");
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
  const [verified, setVerified] = useState(false);
  return (
    <Modal title="Record a submission" close={close}>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const p = trip.people.find((p) => p.id === data.get("traveler"))!;
          const submittedAt = String(data.get("date"));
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
            added(filing.id);
          else setError("Unable to save. Close this dialog to see the issue.");
        }}
      >
        <label>
          Traveler
          <select name="traveler" onChange={() => setVerified(false)}>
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
            defaultValue={isoToday()}
            max={isoToday()}
            onChange={() => setVerified(false)}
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
        <button className="primary" disabled={busy || !verified}>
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
  const [manual, setManual] = useState(false);
  const guide = useGuide();
  const [chosen, choose] = useState(() =>
    trip.editing === "filing-response"
      ? defaultFiling(trip)
      : (pendingFiling(trip) ?? defaultFiling(trip)),
  );
  const selected = guide.target?.filingId ?? chosen;
  function select(id: string) {
    guide.close();
    choose(id);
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
  const completed =
    !!entry?.done &&
    ready &&
    !!digest.signature &&
    entry.signature === digest.signature &&
    !stale &&
    !dirty;
  const deadline = trip.facts.deadline;
  useDirty(dirty);
  const discard = () => !dirty || confirm("Discard the unsaved response?");
  function switchCopy(id: string) {
    if (id === selected) return true;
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
            <PanelTitle title="Filing record">
              Keep a dated copy of what each person actually submitted. Nothing
              is sent to an authority.
            </PanelTitle>
          </div>
          {deadline && !completed && (
            <button className="link" onClick={() => follow(selected)}>
              Follow-up · {deadlineLabel(deadline, isoToday())} ·{" "}
              {fmt(deadline)}
              <ArrowRight />
            </button>
          )}
          {!trip.filings.length && (
            <div className="empty">
              <FileText />
              <h3>No submissions recorded</h3>
              <p>Printing a schedule doesn’t mark it submitted.</p>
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
            <button className="border-btn" onClick={() => setEdit(true)}>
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
        <section id="follow-up" tabIndex={-1} className="card pad stack">
          <PanelTitle title="Follow-up request">
            The request and deadline apply to this trip. Each submission keeps
            its own response and completion status.
          </PanelTitle>
          {(trip.facts.request || deadline) && (
            <div className="subtle">
              {deadline && (
                <>
                  <b>
                    {completed
                      ? "Marked complete"
                      : deadlineLabel(deadline, isoToday())}{" "}
                    · {fmt(deadline)}
                  </b>
                  <p className="fine">
                    Check the exact time and time zone in the original message.
                  </p>
                </>
              )}
              {trip.facts.request && <p>{trip.facts.request}</p>}
              {trip.facts.request &&
                /schedule of stay|itinerary/i.test(trip.facts.request) && (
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
            <button className="link" onClick={() => setManual(true)}>
              Edit request
            </button>
            <button
              className="link"
              onClick={() => {
                if (discard()) app.go("Documents");
              }}
            >
              Import message <ArrowRight />
            </button>
          </div>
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
          {stale && (
            <Notice>
              The paperwork changed. Review and edit the response or prepare a
              new draft before downloading it.
            </Notice>
          )}
          {ready && !digest.signature && (
            <Notice>
              Use a secure connection to verify the response against this copy.
            </Notice>
          )}
          <button
            className="border-btn"
            disabled={busy || !ready}
            onClick={() => {
              if (
                !text.trim() ||
                (!automatic && !dirty) ||
                confirm("Replace this response with a fresh draft?")
              )
                editReply(prepareReply(trip, linked));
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
          {(trip.facts.request || deadline || saved) && (
            <label className="check">
              <input
                type="checkbox"
                disabled={busy || dirty || stale || !ready || !digest.signature}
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
      </div>
      <aside className="stack">
        <section className="card pad stack">
          <PanelTitle title="Print changes">
            Compared with your last reviewed PDF.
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
          Confirm amendment instructions with the filing office. Keep the
          original records offline.{" "}
          <a href={sources.embassy} target="_blank" rel="noreferrer">
            Official contacts
          </a>
        </Notice>
      </aside>
      {manual && <RequestEditor app={app} close={() => setManual(false)} />}
      {edit && (
        <SubmissionEditor
          app={app}
          close={() => setEdit(false)}
          added={(id) => {
            setEdit(false);
            if (!trip.response && !dirty && !trip.requestDone) {
              select(id);
              changeReply(null);
            }
          }}
        />
      )}
    </div>
  );
}
