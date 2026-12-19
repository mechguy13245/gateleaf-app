import { useState } from "react";
import {
  ArrowRight,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Link2,
  LockKeyhole,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { type App, Modal, Notice, PanelTitle, download } from "./shared";
import { checklist, sources, validDate } from "@/lib/rules";
import { fmt, isoToday, person, uid, responseText } from "@/lib/trip";
import type { Person } from "@/lib/types";
import { Changes, useDirty } from "./Schedule";
import { Manual } from "./Documents";
function Sharing({ app }: { app: App }) {
  const { workspace, trip, busy, send } = app;
  const members = workspace.members[trip.id] || [];
  const self = members.find((m) => m.username === workspace.user?.username);
  const [link, show] = useState("");
  async function invite() {
    const r = await send({ action: "invite", tripId: trip.id });
    if (r?.token)
      show(location.origin + "/#join=" + encodeURIComponent(r.token));
  }
  return (
    <section className="card pad stack">
      <PanelTitle title="Private invitations">
        Invite another adult to a separate workspace. Only your trip name,
        usernames and shared progress are visible.
      </PanelTitle>
      {app.demo ? (
        <Notice>Invitations are disabled for this example.</Notice>
      ) : !self ? (
        <button
          className="border-btn"
          onClick={() => (workspace.user ? app.save(trip) : app.auth())}
        >
          Save a trip to invite
        </button>
      ) : (
        <>
          {members.map((m) => (
            <div className="row split" key={m.username}>
              <strong>
                {m.username}
                {m.owner ? " · Organizer" : ""}
              </strong>
              <small>{m.done ? "Complete" : "In progress"}</small>
            </div>
          ))}
          <button
            disabled={busy}
            className="border-btn"
            onClick={() =>
              send({ action: "status", tripId: trip.id, done: !self.done })
            }
          >
            {self.done ? "Mark in progress" : "Share as complete"}
          </button>
          {self.owner && members.length < 5 && (
            <>
              {!link ? (
                <button className="primary" disabled={busy} onClick={invite}>
                  <Link2 />
                  Share private link
                </button>
              ) : (
                <>
                  <label>
                    Invitation link
                    <input
                      readOnly
                      value={link}
                      onFocus={(e) => e.target.select()}
                    />
                  </label>
                  <button
                    className="border-btn"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(link);
                        app.notice("Link copied");
                      } catch {
                        app.error("Select and copy the invitation link above.");
                      }
                    }}
                  >
                    <Copy />
                    Copy link
                  </button>
                </>
              )}
              <p className="fine">
                Anyone with the unused link can join once within 24 hours. A new
                link replaces your previous invitation.
              </p>
              <button
                disabled={busy}
                className="link"
                onClick={async () => {
                  if (await send({ action: "revoke", tripId: trip.id })) {
                    show("");
                    app.notice("Unused link revoked");
                  }
                }}
              >
                Revoke unused link
              </button>
            </>
          )}
          <button
            className="link"
            onClick={async () => {
              const r = await send();
              if (r) {
                show("");
                app.notice("Progress refreshed");
              }
            }}
          >
            <RefreshCw />
            Refresh progress
          </button>
        </>
      )}
    </section>
  );
}
export function People({ app }: { app: App }) {
  const { trip, busy, save } = app;
  const [id, select] = useState(trip.people[0].id);
  const current = trip.people.find((p) => p.id === id) || trip.people[0];
  const [dialog, setDialog] = useState<"add" | "rename" | null>(null);
  const [working, setWorking] = useState(false);
  const items = checklist(current),
    done = items.filter((i) => current.checked.includes(i.id)).length;
  function patch(change: Partial<Person>) {
    return save({
      ...trip,
      people: trip.people.map((p) =>
        p.id === current.id ? { ...p, ...change } : p,
      ),
    });
  }
  async function report() {
    setWorking(true);
    try {
      const { reportPDF } = await import("@/lib/export");
      download("Gateleaf-private-checks.pdf", await reportPDF(trip, current));
    } catch (e) {
      app.error(e instanceof Error ? e.message : "Download failed.");
    } finally {
      setWorking(false);
    }
  }
  return (
    <div className="columns">
      <div className="stack">
        <section className="card pad stack">
          <PanelTitle title="Personal checklists">
            Use aliases for travelers you manage here. For separate private
            files, send an invitation.
          </PanelTitle>
          <div className="row wrap">
            {trip.people.map((p) => (
              <button
                key={p.id}
                aria-pressed={current.id === p.id}
                className="pill"
                onClick={() => select(p.id)}
              >
                {p.name}
              </button>
            ))}
            {trip.people.length < 5 && (
              <button className="link" onClick={() => setDialog("add")}>
                <Plus />
                Add traveler
              </button>
            )}
          </div>
          <div className="row split">
            <h3>{current.name}</h3>
            <div className="row">
              <button className="link" onClick={() => setDialog("rename")}>
                Rename
              </button>
              {trip.people.length > 1 &&
                !trip.filings.some((f) => f.personId === current.id) && (
                  <button
                    className="icon"
                    aria-label="Remove traveler"
                    disabled={busy}
                    onClick={() => {
                      if (
                        confirm(
                          "Remove this traveler and their local checklist?",
                        )
                      )
                        save({
                          ...trip,
                          people: trip.people.filter(
                            (p) => p.id !== current.id,
                          ),
                        });
                    }}
                  >
                    <Trash2 />
                  </button>
                )}
            </div>
          </div>
          <label className="check subtle">
            <input
              type="checkbox"
              disabled={busy}
              checked={trip.scopeConfirmed}
              onChange={(e) =>
                save({ ...trip, scopeConfirmed: e.target.checked })
              }
            />
            Everyone on this checklist is a self-funded adult with an ordinary
            Indian passport applying for Japan tourism under New Delhi
            jurisdiction, without a guarantor.
          </label>
          {trip.scopeConfirmed ? (
            <>
              <label>
                Has {current.name} had a previous passport?
                <select
                  disabled={busy}
                  value={current.previousPassport}
                  onChange={(e) =>
                    patch({
                      previousPassport: e.target
                        .value as Person["previousPassport"],
                      checked: current.checked.filter(
                        (x) => x !== "history" && x !== "previous",
                      ),
                    })
                  }
                >
                  <option value="unknown">Choose an answer</option>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </select>
              </label>
              <div className="row split">
                <strong>
                  {done} of {items.length} checked
                </strong>
                <a
                  className="link"
                  href={sources.checklist}
                  target="_blank"
                  rel="noreferrer"
                >
                  VFS list <ExternalLink />
                </a>
              </div>
              <progress max={items.length} value={done} />
              <div>
                {items.map((item) => (
                  <div className="row task" key={item.id}>
                    <label className="check grow">
                      <input
                        type="checkbox"
                        disabled={busy || item.id === "history"}
                        checked={current.checked.includes(item.id)}
                        onChange={(e) =>
                          patch({
                            checked: e.target.checked
                              ? [...current.checked, item.id]
                              : current.checked.filter((c) => c !== item.id),
                          })
                        }
                      />
                      <span>
                        {item.title}
                        <small>{item.detail}</small>
                      </span>
                    </label>
                    <a
                      href={item.url}
                      aria-label={"Source for " + item.title}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <ExternalLink />
                    </a>
                  </div>
                ))}
              </div>
              <div className="fine">
                Guidance reviewed {fmt(sources.checkedOn)}. Check current VFS
                instructions before submitting. Checked items reflect your own
                confirmation.
              </div>
              <button
                className="border-btn"
                disabled={working}
                onClick={report}
              >
                <Download />
                Download private checklist
              </button>
            </>
          ) : (
            <Notice>
              Confirm the scope above to view this list. Check the{" "}
              <a href={sources.embassy} target="_blank" rel="noreferrer">
                embassy’s guidance
              </a>{" "}
              for other circumstances.
            </Notice>
          )}
          <button className="primary" onClick={() => app.go("Filing")}>
            Review filing record <ArrowRight />
          </button>
        </section>
      </div>
      <aside className="stack">
        <Sharing app={app} />
        <div className="fine row">
          <LockKeyhole />
          Keep passport and financial documents offline. Mark them on your list
          without uploading them.
        </div>
      </aside>
      {dialog && (
        <Modal
          title={dialog === "add" ? "Add traveler" : "Rename traveler"}
          close={() => setDialog(null)}
        >
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault();
              const name = String(
                new FormData(e.currentTarget).get("name"),
              ).trim();
              if (!name) return;
              if (dialog === "rename") {
                if (await patch({ name })) setDialog(null);
              } else {
                const p = person(name);
                if (await save({ ...trip, people: [...trip.people, p] })) {
                  select(p.id);
                  setDialog(null);
                }
              }
            }}
          >
            <label>
              Traveler name or alias
              <input
                name="name"
                required
                maxLength={60}
                defaultValue={dialog === "rename" ? current.name : ""}
              />
            </label>
            <button className="primary" disabled={busy}>
              Save traveler
            </button>
          </form>
        </Modal>
      )}
    </div>
  );
}
export function Filing({ app }: { app: App }) {
  const { trip, save, busy } = app;
  const [edit, setEdit] = useState(false);
  const [manual, setManual] = useState(false);
  const [text, setText] = useState(trip.response);
  const [recordError, setRecordError] = useState("");
  const [useLast, chooseLast] = useState(false);
  const recording = useLast ? trip.lastPrint : trip.days;
  useDirty(text !== trip.response);
  return (
    <div className="columns">
      <div className="stack">
        <section className="card pad stack">
          <PanelTitle title="Filing record">
            Keep a dated copy of what each person actually submitted. Nothing is
            sent to an authority.
          </PanelTitle>
          {!trip.filings.length && (
            <div className="empty">
              <FileText />
              <h3>No submissions recorded</h3>
              <p>Printing a schedule doesn’t mark it submitted.</p>
            </div>
          )}
          {trip.filings.map((f, i) => (
            <div className="stack small" key={f.id}>
              <div className="row split">
                <h3>
                  {f.name} · {fmt(f.submittedAt)}
                </h3>
                <span className="tag mutedtag">Copy {i + 1}</span>
              </div>
              <Changes filed before={f.days} after={trip.days} />
              <details>
                <summary>View submitted copy</summary>
                <p>{f.note}</p>
                {f.days.map((d, j) => (
                  <p key={j}>
                    <b>{fmt(d.date)}</b> ·{" "}
                    {[d.activity, d.contact, d.accommodation]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                ))}
                <button
                  className="link"
                  onClick={async () => {
                    try {
                      const { schedulePDF } = await import("@/lib/export");
                      download(
                        "Recorded-schedule.pdf",
                        await schedulePDF(f.days),
                      );
                    } catch (e) {
                      app.error((e as Error).message);
                    }
                  }}
                >
                  Download recorded schedule
                </button>
              </details>
            </div>
          ))}
          {trip.days.length ? (
            <button
              className="border-btn"
              onClick={() => {
                chooseLast(false);
                setEdit(true);
              }}
            >
              <Plus />
              Record a submission
            </button>
          ) : (
            <button className="link" onClick={() => app.go("Schedule")}>
              Prepare schedule
            </button>
          )}
        </section>
        <section className="card pad stack">
          <PanelTitle title="Follow-up request">
            Paste a redacted message in Documents for AI extraction, or add the
            request and deadline yourself.
          </PanelTitle>
          {trip.facts.request && (
            <div className="subtle">
              <b>
                Request{" "}
                {trip.facts.deadline ? "· By " + fmt(trip.facts.deadline) : ""}
              </b>
              <p>{trip.facts.request}</p>
            </div>
          )}
          <div className="row wrap">
            <button className="link" onClick={() => setManual(true)}>
              Edit request
            </button>
            <button
              className="link"
              onClick={() => {
                if (
                  text === trip.response ||
                  confirm("Discard the unsaved response?")
                )
                  app.go("Documents");
              }}
            >
              Import message <ArrowRight />
            </button>
          </div>
          <button
            className="border-btn"
            onClick={() => {
              if (!text || confirm("Replace your response draft?"))
                setText(responseText(trip));
            }}
          >
            Prepare response draft
          </button>
          <label>
            Your response
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={text ? 9 : 3}
              placeholder="Review the exact request and edit the draft before sending."
              maxLength={6000}
            />
          </label>
          <div className="row wrap">
            <button
              className="primary"
              disabled={busy || trip.response === text}
              onClick={() =>
                save({ ...trip, response: text, requestDone: false })
              }
            >
              Save response
            </button>
            <button
              className="link"
              disabled={!text.trim()}
              onClick={() => download("Gateleaf-response.txt", text)}
            >
              <Download />
              Download text
            </button>
          </div>
          {(trip.facts.request || trip.response) && (
            <label className="check">
              <input
                type="checkbox"
                disabled={busy || trip.response !== text}
                checked={trip.requestDone}
                onChange={(e) =>
                  save({ ...trip, requestDone: e.target.checked })
                }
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
              if (
                text === trip.response ||
                confirm("Discard the unsaved response?")
              )
                app.go("Schedule");
            }}
          >
            Open schedule <ArrowRight />
          </button>
        </section>
        <Notice>
          Confirm any amendment instructions with the filing office. Keep your
          original records offline.{" "}
          <a href={sources.embassy} target="_blank" rel="noreferrer">
            Official contacts
          </a>
        </Notice>
      </aside>
      {manual && <Manual app={app} close={() => setManual(false)} />}
      {edit && (
        <Modal title="Record a submission" close={() => setEdit(false)}>
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              const p = trip.people.find((p) => p.id === data.get("traveler"))!;
              const submittedAt = String(data.get("date"));
              if (!validDate(submittedAt) || submittedAt > isoToday()) {
                setRecordError("Check the submission date.");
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
                setEdit(false);
              else
                setRecordError(
                  "Unable to save. Close this dialog to see the issue.",
                );
            }}
          >
            <label>
              Traveler
              <select name="traveler">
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
              />
            </label>
            {!!trip.lastPrint.length && (
              <label>
                Schedule version
                <select
                  value={useLast ? "print" : "current"}
                  onChange={(e) => chooseLast(e.target.value === "print")}
                >
                  <option value="current">Current schedule</option>
                  <option value="print">Last reviewed PDF</option>
                </select>
              </label>
            )}
            <details>
              <summary>Review {recording.length} submitted rows</summary>
              {recording.map((d, i) => (
                <p key={i}>
                  {fmt(d.date)} · {d.activity} · {d.accommodation} · {d.contact}
                </p>
              ))}
            </details>
            <label>
              Notes on any changes made by hand
              <textarea name="note" maxLength={500} rows={2} />
            </label>
            <label className="check">
              <input required type="checkbox" />I submitted this version. The
              recorded copy cannot be edited.
            </label>
            {recordError && <Notice>{recordError}</Notice>}
            <button className="primary" disabled={busy}>
              <Check />
              Save submitted copy
            </button>
          </form>
        </Modal>
      )}
    </div>
  );
}
