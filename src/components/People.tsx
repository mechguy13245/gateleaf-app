import { useGuide } from "./Guidance";
import { printList } from "@/lib/print-list";
import {
  scheduleState,
  unfinishedWork,
  updateChecklist,
} from "@/lib/traveler-progress";
import { useRef, useState } from "react";
import {
  ArrowRight,
  Copy,
  Download,
  ExternalLink,
  Link2,
  LockKeyhole,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { type App, Modal, Notice, PanelTitle, download } from "./shared";
import {
  checklist,
  sources,
  confirmedFor,
  groupBookingReminder,
} from "@/lib/rules";
import { fmt, person } from "@/lib/trip";
import type { Person } from "@/lib/types";
import { shareTrip } from "@/lib/shared-trip";
import { JoinSummary, type JoinPreview } from "./AuthDialog";
import { displayName, possessive } from "./SharedTrip";
import styles from "./People.module.css";

function aliasKey(name: string) {
  return name.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

// GL-041/GL-043: a signed-in traveler confirms joining. The summary says what
// they will see and what the organizer sees about them.
export function InvitationPreview({
  preview,
  busy,
  accept,
  retry,
}: {
  preview?: JoinPreview;
  busy: boolean;
  accept: () => Promise<void>;
  retry: () => void;
}) {
  if (!preview?.invitation && !preview?.error)
    return <p role="status">Checking the invitation…</p>;
  if (!preview.invitation)
    return (
      <>
        <p role="alert">{preview.error}</p>
        {/expired|already been used/i.test(preview.error ?? "") ? (
          <p>Ask the person who invited you for a new link.</p>
        ) : (
          <button className="border-btn" onClick={retry}>
            Try again
          </button>
        )}
      </>
    );
  return (
    <>
      <JoinSummary invitation={preview.invitation} />
      <button className="primary" disabled={busy} onClick={accept}>
        Join trip
      </button>
    </>
  );
}

function ScopeHelp() {
  return (
    <div className="subtle stack small">
      <strong>Unsure which list to use?</strong>
      <p>
        For another region, use the{" "}
        <a href={sources.consulates} target="_blank" rel="noreferrer">
          consulate directory
        </a>
        . Confirm your filing office based on where you live.
      </p>
      <p>
        For a parent-funded trip, a guarantor or another application type, check
        with{" "}
        <a href={sources.embassy} target="_blank" rel="noreferrer">
          VFS or the embassy
        </a>{" "}
        about consent, relationship documents and whose financial evidence to
        provide.
      </p>
      <p>You can still check dates and prepare your Schedule of Stay here.</p>
    </div>
  );
}

function ProgressCount({ person }: { person: Person }) {
  const items = checklist(person);
  return (
    <span className={styles.count}>
      {items.filter((i) => person.checked.includes(i.id)).length}/{items.length}
    </span>
  );
}

const details = [
  ["student", "I’m a student using the standard tourism checklist"],
  ["withDependent", "A dependent is traveling with me"],
  [
    "explanation",
    "I need to explain a special circumstance in a covering letter",
  ],
] as const;

const sharedParts = (trip: App["trip"]) => {
  const view = shareTrip(trip, "");
  return [
    view.plan &&
      "Plan · " +
        view.plan.days.length +
        (view.plan.days.length === 1 ? " day" : " days"),
    Object.keys(view.flights).length && "Flight dates",
    view.stays.length &&
      view.stays.length + (view.stays.length === 1 ? " stay" : " stays"),
    view.days.length &&
      "Itinerary · " +
        view.days.length +
        (view.days.length === 1 ? " day" : " days"),
  ].filter((part): part is string => !!part);
};
function names(list: string[]) {
  const shown = list.map((name) => (name.includes("+") ? "A traveler" : name));
  return shown.length < 2
    ? shown.join("")
    : shown.slice(0, -1).join(", ") + " and " + shown.at(-1);
}

function Sharing({ app }: { app: App }) {
  const { workspace, trip, busy, send } = app;
  const members = workspace.members[trip.id] || [];
  const self = members.find((m) => m.username === workspace.user?.username);
  const companions = members.filter((m) => !m.owner);
  const organizer = displayName(members.find((m) => m.owner)?.username);
  const sharing = workspace.sharing?.[trip.id] ?? true;
  const [link, show] = useState("");
  const [pending, setPending] = useState<string[]>([]);
  const [leaving, setLeaving] = useState(false);
  async function share(done: boolean) {
    setPending([]);
    await send({ action: "status", tripId: trip.id, done });
  }
  async function invite() {
    const r = await send({ action: "invite", tripId: trip.id });
    if (r?.token)
      show(location.origin + "/#join=" + encodeURIComponent(r.token));
  }
  async function toggle(shared: boolean) {
    if (await send({ action: "sharing", tripId: trip.id, shared }))
      app.notice(
        shared
          ? "Trip details are shared with your group"
          : "Trip details are no longer shared",
      );
  }
  const owner = !!self?.owner;
  const parts = owner && sharing ? sharedParts(trip) : [];
  return (
    <section className="card pad stack">
      <PanelTitle
        title={self && !owner ? "Travelling together" : "Share this trip"}
      >
        {self && !owner
          ? sharing
            ? organizer +
              " shares the plan, flights, hotels and itinerary with you. " +
              organizer +
              " sees your username and the progress you share — never your documents or checklist."
            : organizer +
              " isn’t sharing trip details right now. " +
              organizer +
              " sees your username and the progress you share — never your documents or checklist."
          : !sharing
            ? "Trip details aren’t shared. People in this trip see only its name, usernames and progress. Your documents and checklist stay private."
            : companions.length
              ? names(companions.map((m) => m.username)) +
                " will see your plan, flights, hotels and itinerary. Your documents and checklist stay private."
              : "People you invite get their own private account and will see your plan, flights, hotels and itinerary. Your documents and checklist stay private."}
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
          {owner && (
            <div className={styles.shared}>
              {sharing ? (
                <>
                  <strong>What they see</strong>
                  <p>
                    {parts.length
                      ? parts.join(" · ")
                      : "Nothing yet. Your plan, flights, hotels and itinerary appear for them as you add them."}
                  </p>
                  <button
                    className="link"
                    disabled={busy}
                    onClick={() => void toggle(false)}
                  >
                    Stop sharing trip details
                  </button>
                </>
              ) : (
                <button
                  className="border-btn"
                  disabled={busy}
                  onClick={() => void toggle(true)}
                >
                  Share plan, flights, hotels and itinerary
                </button>
              )}
            </div>
          )}
          {members.map((m) => (
            <div className="row split wrap" key={m.username}>
              <strong>
                {m.username}
                {m.owner ? " · Organizer" : ""}
              </strong>
              <small>
                {m.done ? "Marked complete by traveler" : "In progress"}
              </small>
            </div>
          ))}
          <button
            disabled={busy}
            className="border-btn"
            onClick={() => {
              const open = self.done ? [] : unfinishedWork(trip);
              if (open.length) setPending(open);
              else void share(!self.done);
            }}
          >
            {self.done ? "Mark in progress" : "Share as complete"}
          </button>
          {pending.length > 0 && (
            <Modal
              title="Share with items still open?"
              close={() => setPending([])}
            >
              <p>
                These details stay private. Others will see “Marked complete by
                traveler.”
              </p>
              <ul className={styles.unfinished}>
                {pending.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <button className="primary" onClick={() => setPending([])}>
                Keep in progress
              </button>
              <button
                className="border-btn"
                disabled={busy}
                onClick={() => share(true)}
              >
                Share anyway
              </button>
            </Modal>
          )}
          {owner && members.length < 5 && (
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
                Anyone with the unused link can join once within 24 hours
                {sharing ? " and will see the trip details above" : ""}. A new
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
          {!owner && (
            <button className="link red" onClick={() => setLeaving(true)}>
              Leave this trip
            </button>
          )}
          {leaving && (
            <Modal
              title={"Leave " + possessive(organizer) + " trip?"}
              close={() => setLeaving(false)}
            >
              <p>
                You’ll keep your own trip, documents and checklist, including
                anything you copied. You’ll stop seeing {possessive(organizer)}{" "}
                updates, and{" "}
                {organizer === "Your organizer" ? "they" : organizer} will no
                longer see your progress.
              </p>
              <button
                className="danger"
                disabled={busy}
                onClick={async () => {
                  if (await send({ action: "leave", tripId: trip.id })) {
                    setLeaving(false);
                    app.notice(
                      "You left the trip. Your own copy is still here.",
                    );
                  }
                }}
              >
                Leave trip
              </button>
              <button className="border-btn" onClick={() => setLeaving(false)}>
                Stay in the trip
              </button>
            </Modal>
          )}
        </>
      )}
    </section>
  );
}
export function People({ app }: { app: App }) {
  const { trip, busy, save } = app;
  const guide = useGuide();
  function select(id: string) {
    guide.close();
    setChanged(null);
    app.selectTraveler(id);
  }
  const current =
    trip.people.find((p) => p.id === app.travelerId) || trip.people[0];
  const [dialog, setDialog] = useState<"add" | "rename" | null>(null);
  const [working, setWorking] = useState(false);
  const [nameError, setNameError] = useState("");
  const [changed, setChanged] = useState<{
    id: string;
    question: "passport" | "tax" | "other";
    message: string;
  } | null>(null);
  const changeNotice = (question: NonNullable<typeof changed>["question"]) =>
    changed?.id === current.id && changed.question === question ? (
      <div role="status" className={styles.answerNotice}>
        {changed.message}
      </div>
    ) : null;
  const inScope = confirmedFor(trip, current);
  const ordinal = trip.people.indexOf(current) + 1;
  const nextPerson = trip.people[ordinal % trip.people.length];
  const switcher = useRef<HTMLDivElement>(null);
  const nextButton = useRef<HTMLButtonElement>(null);
  const items = checklist(current),
    done = items.filter((i) => current.checked.includes(i.id)).length;
  async function patch(change: Partial<Person>) {
    const { next, message } = updateChecklist(current, change);
    const saved = await save({
      ...trip,
      people: trip.people.map((p) => (p.id === current.id ? next : p)),
    });
    if (saved)
      setChanged(
        message
          ? {
              id: current.id,
              message,
              question: change.taxReturn
                ? "tax"
                : change.previousPassport
                  ? "passport"
                  : "other",
            }
          : null,
      );
    return saved;
  }
  async function report() {
    setWorking(true);
    try {
      const [{ reportPDF }, { checklistFilename }] = await Promise.all([
        import("@/lib/export"),
        import("@/lib/packet/filenames"),
      ]);
      download(
        checklistFilename(trip, current),
        await reportPDF(trip, current),
      );
    } catch (e) {
      app.error(e instanceof Error ? e.message : "Download failed.");
    } finally {
      setWorking(false);
    }
  }
  function openDialog(mode: "add" | "rename") {
    setNameError("");
    setDialog(mode);
  }
  return (
    <div className="columns">
      <div className="stack">
        <section className="card pad stack">
          <PanelTitle title="Personal checklists">
            Use aliases for travelers you manage here. For separate private
            files, send an invitation.
          </PanelTitle>
          <div
            className="row wrap"
            ref={switcher}
            role="group"
            aria-label="Choose traveler"
          >
            {trip.people.map((p) => (
              <button
                key={p.id}
                ref={p.id === nextPerson.id ? nextButton : undefined}
                aria-pressed={current.id === p.id}
                className={"pill " + styles.person}
                aria-label={p.name}
                onClick={() => select(p.id)}
              >
                <span>{p.name}</span>
                {confirmedFor(trip, p) && <ProgressCount person={p} />}
              </button>
            ))}
            {trip.people.length < 5 && (
              <button className="link" onClick={() => openDialog("add")}>
                <Plus />
                Add traveler
              </button>
            )}
          </div>
          <div className="row split">
            <h3>
              {current.name === `Traveler ${ordinal}`
                ? current.name
                : `Traveler ${ordinal} · ${current.name}`}
            </h3>
            <div className="row">
              <button className="link" onClick={() => openDialog("rename")}>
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
          <details className="subtle">
            <summary>Student or graduate? Compare the two lists</summary>
            <div className="stack small">
              <p>
                <strong>Standard tourism.</strong> This app uses the{" "}
                <a href={sources.checklist} target="_blank" rel="noreferrer">
                  Delhi tourism checklist
                </a>
                . If it fits your situation, confirm below and select the
                student option if applicable.
              </p>
              <p>
                <strong>Indian university students and graduates.</strong> VFS
                lists a{" "}
                <a href={sources.guidance} target="_blank" rel="noreferrer">
                  separate category
                </a>
                . Check the{" "}
                <a
                  href={sources.universityRequirements}
                  target="_blank"
                  rel="noreferrer"
                >
                  university requirements
                </a>
                . If you apply through that route, leave the box below unchecked
                and use its{" "}
                <a href={sources.students} target="_blank" rel="noreferrer">
                  official student checklist
                </a>
                .
              </p>
            </div>
          </details>
          <label className="check subtle">
            <input
              id="traveler-scope"
              type="checkbox"
              disabled={busy}
              checked={inScope}
              onChange={(e) => patch({ scopeConfirmed: e.target.checked })}
            />
            {trip.people.length === 1
              ? "Everyone on this checklist"
              : current.name}{" "}
            is a self-funded adult with an ordinary Indian passport applying for
            Japan tourism under New Delhi jurisdiction, without a guarantor.
          </label>
          {inScope ? (
            <>
              <label>
                Has {current.name} had a previous passport?
                <select
                  disabled={busy}
                  id="passport-history"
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
              {changeNotice("passport")}
              <fieldset className={styles.answers}>
                <legend>
                  Is {current.name}’s latest income tax return (ITR) available?
                </legend>
                <div className="row wrap">
                  {(
                    [
                      ["yes", "Yes"],
                      ["no", "No ITR"],
                      ["unknown", "Not sure"],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      className="pill"
                      disabled={busy}
                      aria-pressed={(current.taxReturn || "unknown") === value}
                      onClick={() => patch({ taxReturn: value })}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {changeNotice("tax")}
                <small>
                  Keep financial records offline. No amounts or account details
                  needed.
                </small>
              </fieldset>
              <fieldset className={styles.answers}>
                <legend>Anything else to account for?</legend>
                {details.map(([key, label]) => (
                  <label className="check" key={key}>
                    <input
                      disabled={busy}
                      type="checkbox"
                      checked={!!current[key]}
                      onChange={(e) => patch({ [key]: e.target.checked })}
                    />
                    {label}
                  </label>
                ))}
                {changeNotice("other")}
                <small>
                  If a career break needs explanation, a brief factual note can
                  give context. The standard list asks for a letter only when
                  clarification is needed.
                </small>
                {current.student && (
                  <Notice>
                    The tax question is about {current.name}’s own records. The
                    standard list also names a parent’s or spouse’s records for
                    students. Confirm with VFS whether both sets apply to you.
                  </Notice>
                )}
              </fieldset>
              {trip.people.length > 1 && (
                <div className="subtle">
                  <strong>Shared hotel booking</strong>
                  <p>{groupBookingReminder}</p>
                </div>
              )}
              <div className="row split wrap">
                <strong aria-live="polite">
                  Checklist · {done} of {items.length} checked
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
              <progress
                max={items.length}
                value={done}
                aria-label={current.name + " checklist"}
              />
              <div className={styles.readiness}>
                <strong>{scheduleState(trip)}</strong>
                <button
                  type="button"
                  className="link"
                  onClick={() =>
                    app.go(trip.days.length ? "Schedule" : "Documents")
                  }
                >
                  {trip.days.length
                    ? "View schedule"
                    : "Add dates and bookings"}{" "}
                  <ArrowRight />
                </button>
              </div>
              <div>
                {items.map((item) => (
                  <div className="row task" key={item.id}>
                    <label className="check grow">
                      <input
                        type="checkbox"
                        id={"task-" + item.id}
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
                    {item.id === "history" && (
                      <button
                        type="button"
                        className="link"
                        onClick={() =>
                          document.getElementById("passport-history")?.focus()
                        }
                      >
                        Answer
                      </button>
                    )}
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
              <details className="subtle">
                <summary id="print-list">
                  See what to print for {current.name}
                </summary>
                <div className="stack small">
                  {printList(trip, current).map(({ title, detail }) => (
                    <div key={title}>
                      <strong>{title}</strong>
                      <p>{detail}</p>
                    </div>
                  ))}
                  <small>
                    Included in your private checklist. Keep this list for
                    yourself and verify the current instructions before filing.
                  </small>
                </div>
              </details>
              <button
                className="border-btn"
                disabled={working || busy}
                onClick={report}
              >
                <Download />
                Download {current.name}’s checklist (PDF)
              </button>
            </>
          ) : (
            <ScopeHelp />
          )}
          {trip.people.length > 1 && (
            <button
              className="link"
              disabled={busy}
              onClick={() => {
                select(nextPerson.id);
                nextButton.current?.focus();
                switcher.current?.scrollIntoView({ block: "start" });
              }}
            >
              Review {nextPerson.name}’s checklist <ArrowRight />
            </button>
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
              if (!name) {
                setNameError("Enter an alias for this traveler.");
                return;
              }
              if (
                trip.people.some(
                  (p) =>
                    (dialog === "add" || p.id !== current.id) &&
                    aliasKey(name) === aliasKey(p.name),
                )
              ) {
                setNameError(
                  "This name is already in use. Add an initial so you can tell the checklists apart.",
                );
                return;
              }
              if (dialog === "rename") {
                if (await patch({ name })) setDialog(null);
              } else {
                const p = { ...person(name), scopeConfirmed: false };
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
                onChange={() => setNameError("")}
                defaultValue={dialog === "rename" ? current.name : ""}
              />
            </label>
            {nameError && (
              <div role="alert" className="problem">
                {nameError}
              </div>
            )}
            <button className="primary" disabled={busy}>
              Save traveler
            </button>
          </form>
        </Modal>
      )}
    </div>
  );
}
export { Filing } from "./Filing";
