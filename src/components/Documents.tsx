import MaskImage from "./MaskImage";
import { contextualWarnings } from "@/lib/ai/grounding";
import { checkPrivacy, sensitiveMessage } from "@/lib/ai/redaction";
import { StayEditor, StayList } from "./Stays";
import {
  isStayKey,
  splitStays,
  withStays,
  primaryStay,
  staysFor,
} from "@/lib/stays";
import { useState, useEffect, useRef, type RefObject } from "react";
import {
  ArrowRight,
  Ban,
  CheckCheck,
  CircleCheck,
  CircleDashed,
  CircleX,
  ClipboardList,
  ClipboardPaste,
  FileImage,
  FileText,
  FileUp,
  ListChecks,
  LoaderCircle,
  LockKeyhole,
  PenLine,
  Plus,
  ScanLine,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import styles from "./Documents.module.css";
import { fieldKeys, type Source, type FieldKey, type Trip } from "@/lib/types";
import {
  applyEvidence,
  fmt,
  isoToday,
  isDate,
  labels,
  removeSource,
  uid,
} from "@/lib/trip";
import { type App, Notice, PanelTitle } from "./shared";
import { validDate } from "@/lib/rules";
import {
  isPlanningRequest,
  selectTravelFiles,
  type FileRejection,
} from "@/lib/intake-recovery";

import {
  activeWarnings,
  sourceLabel,
  fieldForWarning,
  isMultipleStaysWarning,
  needsSeparateStays,
} from "@/lib/evidence-review";
import { defaultFiling } from "@/lib/requests";
import {
  messageDraft,
  RequestReview,
  requestIssue,
  requestSources,
} from "./RequestReview";
import { FactInput } from "./FactInput";
import { Manual } from "./Manual";
export { Manual, FactInput };

function candidate(t: Trip, ss: Source[]) {
  const facts = { ...t.facts },
    origins = { ...t.origins };
  for (const s of ss)
    for (const f of s.fields) {
      if (
        f.key !== "request" &&
        f.key !== "deadline" &&
        !facts[f.key] &&
        (!isDate(f.key) || validDate(f.value))
      ) {
        facts[f.key] = f.value;
        origins[f.key] = s.id;
      }
    }
  return { facts, origins };
}
function Confirm({
  active,
  saved,
  sources,
  app,
  cancel,
  retry,
  failures = [],
  remainingNotes,
  sectionRef,
}: {
  active: boolean;
  saved: () => void;
  retry?: () => void;
  failures?: Failure[];
  sources: Source[];
  app: App;
  cancel: () => void;
  remainingNotes: string;
  sectionRef?: RefObject<HTMLElement | null>;
}) {
  const { trip } = app;
  const messages = requestSources(sources);
  const [message, setMessage] = useState(() =>
    messages.length
      ? messageDraft(
          messages[0],
          app.filingId ?? trip.requests?.[0]?.filingId ?? defaultFiling(trip),
        )
      : null,
  );
  const missingRequest = !!message && !!requestIssue(message);
  const [data, set] = useState(() => candidate(trip, sources));
  const [separateStays, setSeparateStays] = useState(() => {
    const split = splitStays(trip, sources);
    if (split || !sources.some(needsSeparateStays)) return split;
    // A single separate voucher in the same batch is already in the
    // candidates, even though it is not a multi-stay itinerary by itself.
    const existing = staysFor({ ...trip, ...data });
    return [
      ...existing,
      ...Array.from({ length: Math.max(0, 2 - existing.length) }, () =>
        primaryStay({}),
      ),
    ];
  });
  const [override, setOverride] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [resolved, resolve] = useState<Partial<Record<FieldKey, boolean>>>({});
  if (!active) return null;
  const fields = fieldKeys.filter(
    (k) =>
      k !== "request" &&
      k !== "deadline" &&
      !(separateStays && isStayKey(k)) &&
      sources.some(
        (s) =>
          s.fields.some((f) => k === f.key) ||
          s.warnings.some((w) => fieldForWarning(w) === k),
      ),
  );
  const conflicting = fields.filter(
    (key) =>
      new Set(
        [
          trip.facts[key],
          ...sources.flatMap((s) =>
            s.fields.filter((f) => f.key === key).map((f) => f.value),
          ),
        ].filter(Boolean),
      ).size > 1,
  );
  const unanswered = conflicting.filter((key) => !resolved[key]);
  // Sources that listed several stays, so the traveler knows where each came from.
  const listing = sources
    .map((s) => ({
      name: s.name,
      count: new Set(
        s.fields.filter((f) => isStayKey(f.key) && f.stay).map((f) => f.stay),
      ).size,
    }))
    .filter((s) => s.count > 1);
  const days = sources.flatMap((s) => s.days);
  const repeatedDates = new Set(days.map((day) => day.date)).size < days.length;
  const overlapping = days.some((day) =>
    trip.days.some((r) => r.date === day.date),
  );
  function update(k: FieldKey, value: string, id: string) {
    resolve((prev) => ({ ...prev, [k]: true }));
    set({
      facts: { ...data.facts, [k]: value },
      origins: { ...data.origins, [k]: id },
    });
    setConfirmed(false);
  }
  async function commit() {
    const facts = { ...data.facts },
      origins = { ...data.origins };
    for (const k of fields)
      if (!facts[k]?.trim()) {
        delete facts[k];
        delete origins[k];
      }
    if (message) {
      if (missingRequest) return;
      for (const key of ["request", "deadline"] as const) {
        const value = message[key].trim();
        if (value) {
          facts[key] = value;
          origins[key] = message.source.fields.some(
            (f) => f.key === key && f.value === value,
          )
            ? message.source.id
            : "manual";
        } else {
          delete facts[key];
          delete origins[key];
        }
      }
    }
    const nextBookings = separateStays
      ? withStays(facts, origins, separateStays)
      : { facts, origins, additionalStays: trip.additionalStays };
    if ((nextBookings.additionalStays?.length ?? 0) > 29) {
      app.error(
        "Keep up to 30 stays. Remove duplicate accommodation before continuing.",
      );
      return;
    }
    const next = applyEvidence(
      trip,
      nextBookings.facts,
      nextBookings.origins,
      sources,
      override,
      nextBookings.additionalStays,
      message
        ? {
            mode: message.mode,
            filingId: message.filingId,
            cutoff: message.cutoff.trim(),
          }
        : undefined,
    );
    // Commit confirmed evidence and the remaining intake together. A second
    // draft write in the success callback could race the new saved revision.
    next.intake = {
      ...trip.intake,
      notes: remainingNotes,
      reviewRequested: false,
    };
    if (
      trip.title === "Japan" &&
      !trip.sources.length &&
      sources.some((s) => s.name === "Example itinerary.pdf")
    )
      next.title = "Sample Japan trip";
    if (next.days.length > 100) {
      app.error(
        "Keep up to 100 schedule rows per trip. Remove a source and try again.",
      );
      return;
    }
    if (
      await app.save(
        next,
        retry ? undefined : message ? "Filing" : "Checks",
        "Confirmed details saved",
      )
    ) {
      if (message) {
        const copy = trip.filings.find((f) => f.id === message.filingId);
        if (copy) app.selectTraveler(copy.personId);
        app.selectFiling(message.filingId);
      }
      (retry ?? saved)();
    }
  }
  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      aria-label="Confirm what we found"
      className={"card pad stack " + styles.found}
    >
      <PanelTitle
        title="Confirm what we found"
        action={
          <button
            className="icon"
            aria-label="Back to sources"
            onClick={cancel}
          >
            <X />
          </button>
        }
      >
        Check these details against your originals.{" "}
        {message
          ? "Check the new request and deadline together."
          : "Resolve any conflicting values before saving."}
      </PanelTitle>
      {retry && (
        <Notice>
          Only the successful items are shown. After you confirm them, you can
          retry the remaining items without sending these again.
          <FailureGroups failures={failures} />
        </Notice>
      )}
      {sources.flatMap((s) =>
        s.warnings.map((w, i) => (
          <Notice key={s.id + i}>
            {sourceLabel(s, sources)} ·{" "}
            {isMultipleStaysWarning(w) ? (
              <>
                {contextualWarnings.multiple_stays}{" "}
                <button
                  className="link"
                  onClick={() =>
                    document.getElementById("incoming-stays")?.focus()
                  }
                >
                  Review stays
                </button>
              </>
            ) : (
              w
            )}{" "}
            {fieldForWarning(w) && (
              <button
                className="link"
                onClick={() => {
                  const key = fieldForWarning(w)!;
                  if (
                    (key === "request" || key === "deadline") &&
                    message?.source.id !== s.id
                  ) {
                    // A warning from another message must never lead to an
                    // edit on the currently selected follow-up.
                    document.getElementById("incoming-message")?.focus();
                    return;
                  }
                  const target =
                    separateStays && isStayKey(key)
                      ? "incoming-stays"
                      : "incoming-" + key;
                  document.getElementById(target)?.focus();
                }}
              >
                Review {labels[fieldForWarning(w)!]}
              </button>
            )}
          </Notice>
        )),
      )}
      {message && (
        <RequestReview
          trip={trip}
          message={message}
          sources={messages}
          change={(value) => {
            setMessage(value);
            setConfirmed(false);
          }}
        />
      )}
      {fields.map((key) => {
        const old = trip.facts[key];
        const candidates = sources.flatMap((s) =>
          s.fields
            .filter((f) => f.key === key)
            .map((f) => ({
              ...f,
              name: s.name,
              id: s.id,
              matched: s.textPages?.includes(f.page),
            })),
        );
        const conflict = conflicting.includes(key);
        return (
          <div className="reviewField" key={key}>
            <div>
              <strong>{labels[key]}</strong>
              {conflict && (
                <span className="tag">
                  {resolved[key] ? "Value chosen" : "Choose a value"}
                </span>
              )}
              {old && (
                <button
                  className={
                    data.facts[key] === old ? "source chosen" : "source"
                  }
                  onClick={() =>
                    update(key, old, trip.origins[key] || "manual")
                  }
                >
                  Saved · {fmt(old)}
                </button>
              )}
              {candidates.map((c, i) => (
                <button
                  key={i}
                  className={
                    "source " +
                    (data.origins[key] === c.id && data.facts[key] === c.value
                      ? "chosen"
                      : "")
                  }
                  onClick={() => {
                    if (!isDate(key) || validDate(c.value))
                      update(key, c.value, c.id);
                  }}
                >
                  <b>
                    {c.name} · p. {c.page}
                  </b>{" "}
                  <span>{c.evidence || c.value}</span>
                  <small style={{ display: "block" }}>
                    {c.matched
                      ? "Matched source text"
                      : "Check against your original"}
                  </small>
                </button>
              ))}
            </div>
            <FactInput
              id={"incoming-" + key}
              value={data.facts[key] || ""}
              field={key}
              change={(v) => update(key, v, "manual")}
            />
          </div>
        );
      })}
      {separateStays && (
        <section className="stack small">
          <h3 id="incoming-stays" tabIndex={-1}>
            Review your stays
          </h3>
          {listing.length ? (
            <p className="fine">
              We found{" "}
              {listing.map((s) => s.count + " stays in " + s.name).join(", ")}.
              Each shows its own dates and excerpt; check them against your
              booking. If a booking replaced an older one, remove the old stay
              here.
            </p>
          ) : (
            <p className="fine">
              Keep separate stays for different nights. If a voucher replaces an
              older booking, remove the old stay here. Your earlier submissions
              stay intact.
            </p>
          )}
          <StayEditor
            items={separateStays}
            set={(list) => {
              setSeparateStays(list);
              setConfirmed(false);
            }}
            facts={data.facts}
            sources={[...trip.sources, ...sources]}
          />
        </section>
      )}
      {!!days.length && (
        <div className="stack small">
          <h3>Schedule entries</h3>
          {repeatedDates && (
            <Notice>
              More than one entry was supplied for the same day. The first
              nonempty value is kept for each field unless replacement is
              selected. Check the merged rows in Schedule.
            </Notice>
          )}
          {sources.map((s) =>
            s.days.map((d, i) => (
              <div className="subtle" key={s.id + i}>
                <b>
                  {fmt(d.date)} · {s.name}
                </b>
                <p>
                  {[d.activity, d.contact, d.accommodation]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
            )),
          )}
          {(overlapping || repeatedDates) && (
            <label className="check">
              <input
                type="checkbox"
                checked={override}
                onChange={(e) => {
                  setOverride(e.target.checked);
                  setConfirmed(false);
                }}
              />
              Replace overlapping draft entries with new details. Unchecked
              keeps existing entries.
            </label>
          )}
        </div>
      )}
      {!message && !fields.length && !days.length && !separateStays?.length ? (
        <Notice>
          No usable details found. Go back and try a clearer file or enter the
          details yourself.
        </Notice>
      ) : (
        <>
          <label className="check">
            <input
              type="checkbox"
              disabled={missingRequest || !!unanswered.length}
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            I checked the details against my documents.
          </label>
          {unanswered.length > 0 && (
            <Notice>
              Choose a source or edit the value for{" "}
              {unanswered.map((k) => labels[k]).join(", ")} before confirming.
            </Notice>
          )}
          <button
            className="primary"
            disabled={
              !confirmed || missingRequest || !!unanswered.length || app.busy
            }
            onClick={commit}
          >
            {retry ? "Save and review remaining items" : "Confirm & continue"}{" "}
            <ArrowRight />
          </button>
        </>
      )}
    </section>
  );
}
export function FactsList({
  trip,
  keys = fieldKeys,
}: {
  trip: Trip;
  keys?: readonly FieldKey[];
}) {
  return (
    <div>
      {keys.map((k) => {
        const v = trip.facts[k];
        if (!v) return null;
        const s = trip.sources.find((s) => s.id === trip.origins[k]);
        const f = s?.fields.find((f) => f.key === k && f.value === v);
        return (
          <div className="fact" key={k}>
            <div className="row split">
              <span>{labels[k]}</span>
              <strong>{fmt(v)}</strong>
            </div>
            {s && f ? (
              <details>
                <summary>
                  {s.name} · p. {f.page}
                  {s.textPages?.includes(f.page)
                    ? " · Matched source text"
                    : " · Check original"}
                </summary>
                <p>{f.evidence}</p>
              </details>
            ) : (
              <small>Entered by you</small>
            )}
          </div>
        );
      })}
    </div>
  );
}
type Failure = { name: string; message: string; code?: string };
type ReviewItem = {
  name: string;
  status: "queued" | "reading" | "done" | "failed" | "stopped" | "skipped";
  started?: number;
  finished?: number;
};
// These apply to every remaining item, so stop sending. A file decoder
// failure (file_reader) affects only files; pasted text still goes ahead.
const pausesQueue = (code: unknown, status: number) =>
  code === "reader_access" ||
  code === "reader_expired" ||
  code === "reader_busy" ||
  [401, 402, 409, 429].includes(status);
const stopNote =
  "Your notes and selected files are unchanged. Retry when ready.";
const secondsSince = (from = 0, to = Date.now()) =>
  Math.max(0, Math.round((to - from) / 1000));
function minutes(seconds: number) {
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}
function fileSize(bytes: number) {
  return bytes < 1024 * 1024
    ? Math.max(1, Math.round(bytes / 1024)) + " KB"
    : (bytes / 1024 / 1024).toFixed(1) + " MB";
}
// One line per reason, naming every item it applies to.
function FailureGroups({ failures }: { failures: Failure[] }) {
  if (!failures.length) return null;
  const groups = new Map<string, string[]>();
  for (const f of failures)
    groups.set(f.message, [...(groups.get(f.message) ?? []), f.name]);
  return (
    <ul className={styles.groups}>
      {[...groups].map(([message, names]) => (
        <li key={message}>
          <b>{names.join(", ")}</b> —{" "}
          {names.length > 1
            ? message.replace(/\bthis file\b/, "these files")
            : message}
        </li>
      ))}
    </ul>
  );
}
const stateIcon = {
  queued: <CircleDashed aria-hidden />,
  reading: <LoaderCircle className="spin" aria-hidden />,
  done: <CircleCheck aria-hidden />,
  failed: <CircleX aria-hidden />,
  stopped: <Ban aria-hidden />,
  skipped: <CircleDashed aria-hidden />,
};
function ReviewProgress({
  items,
  now,
  started,
  stop,
  announcement,
  panel,
  provider,
}: {
  provider: string;
  items: ReviewItem[];
  now: number;
  started: number;
  stop: () => void;
  announcement: string;
  panel: RefObject<HTMLDivElement | null>;
}) {
  const current = items.findIndex((i) => i.status === "reading");
  const label = (item: ReviewItem) =>
    item.status === "reading"
      ? "Reading · " + secondsSince(item.started, now) + " s"
      : item.status === "done"
        ? "Read · " + secondsSince(item.started, item.finished) + " s"
        : item.status === "failed"
          ? "Not read"
          : item.status === "stopped"
            ? "Stopped"
            : item.status === "skipped"
              ? "Not sent"
              : "Waiting";
  return (
    <div ref={panel} className={styles.progress}>
      <div className={styles.progressHead}>
        <div>
          <strong>
            {current >= 0
              ? "Reading " + (current + 1) + " of " + items.length
              : "Finishing your review"}
          </strong>
          <span className={styles.elapsed}>
            {minutes(secondsSince(started, now))} elapsed
          </span>
        </div>
        <button className="border-btn compact" onClick={stop}>
          Stop
        </button>
      </div>
      <ol className={styles.queue} aria-label="Review progress">
        {items.map((item, i) => (
          <li key={i} className={styles[item.status]}>
            {stateIcon[item.status]}
            <span className={styles.name}>{item.name}</span>
            <span className={styles.state}>{label(item)}</span>
          </li>
        ))}
      </ol>
      <p className={"fine " + styles.hint}>
        Each item goes to {provider} on its own, one after another. Most take a
        few seconds; a long PDF can take up to a minute. Stop keeps your text
        and files here.
      </p>
      <p className={styles.live} role="status" aria-live="polite">
        {announcement}
      </p>
    </div>
  );
}
export default function Documents({
  active = true,
  app,
  example,
  onPlan,
  pendingNotes,
  onPendingNotesChange,
  reviewRequested,
  onReviewRequestedChange,
  storageAvailable = true,
}: {
  app: App;
  active?: boolean;
  // Ignored. The tab always opens on its intake; an empty trip adds what the
  // tab is for (GL-032). Kept so existing callers still type-check.
  started?: boolean;
  example: () => void;
  onPlan?: (prompt: string) => void;
  pendingNotes?: string;
  onPendingNotesChange?: (notes: string) => void;
  reviewRequested?: boolean;
  onReviewRequestedChange?: (requested: boolean) => void;
  storageAvailable?: boolean;
}) {
  const { trip, workspace } = app;
  const [manual, setManual] = useState(false),
    [review, setReview] = useState<{
      sources: Source[];
      failed: (File | string)[];
      failures: Failure[];
    } | null>(null),
    [files, setFiles] = useState<File[]>([]),
    [localNotes, setLocalNotes] = useState(""),
    [drag, setDrag] = useState(false);
  const [queue, setQueue] = useState<ReviewItem[] | null>(null);
  const [reviewStarted, setReviewStarted] = useState(0);
  const [now, setNow] = useState(0);
  const [announcement, setAnnouncement] = useState("");
  const running = !!queue;
  const [masking, setMasking] = useState<number | null>(null);
  const [originalNote, setOriginalNote] = useState<string>();
  const [issue, setIssue] = useState("");
  const [readerErrors, setReaderErrors] = useState<string[]>([]);
  const [failures, setFailures] = useState<Failure[]>([]);
  const [rejectedFiles, setRejectedFiles] = useState<FileRejection[]>([]);
  const [localReviewRequested, setLocalReviewRequested] = useState(false);
  const notes = pendingNotes ?? localNotes;
  const awaitingReview = reviewRequested ?? localReviewRequested;
  const planning = !!onPlan && !files.length && isPlanningRequest(notes);
  function setNotes(value: string) {
    setLocalNotes(value);
    onPendingNotesChange?.(value);
  }
  function requestReview(value: boolean) {
    setLocalReviewRequested(value);
    onReviewRequestedChange?.(value);
  }
  const privacy = checkPrivacy(notes.normalize("NFKC"));
  const [provider, setProvider] = useState("the AI provider");
  const cancel = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const pasteBox = useRef<HTMLTextAreaElement>(null);
  const reviewButton = useRef<HTMLButtonElement>(null);
  const readerErrorBox = useRef<HTMLDivElement>(null);
  const progressPanel = useRef<HTMLDivElement>(null);
  const foundPanel = useRef<HTMLElement>(null);
  const resumeFocusedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!awaitingReview) resumeFocusedFor.current = null;
    if (!active || !awaitingReview || !workspace.user) return;
    const username = workspace.user.username;
    if (resumeFocusedFor.current === username) return;
    // Authentication can finish while its modal is still closing. Wait one
    // frame, then focus only our own visible continuation control.
    const frame = requestAnimationFrame(() => {
      if (document.querySelector("dialog[open]")) return;
      const button = reviewButton.current;
      button?.focus({ preventScroll: true });
      if (button && document.activeElement === button)
        resumeFocusedFor.current = username;
    });
    return () => cancelAnimationFrame(frame);
  });
  useEffect(() => {
    fetch("/api/analyze")
      .then((r) => r.json())
      .then((i) => {
        setProvider(
          i.provider === "anthropic" ? "Anthropic" : "Amazon Bedrock",
        );
        if (i.issue) setIssue(i.issue);
      })
      .catch(() => {});
    return () => cancel.current?.abort();
  }, []);
  // A live clock while the review runs, and the progress kept in view: the
  // traveler pressed Review at the bottom of a long card.
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    const frame = requestAnimationFrame(() =>
      progressPanel.current?.scrollIntoView({
        block: "nearest",
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
      }),
    );
    return () => {
      clearInterval(timer);
      cancelAnimationFrame(frame);
    };
  }, [running]);
  // Show what was found from its first line, wherever the review began.
  useEffect(() => {
    if (!review) return;
    const frame = requestAnimationFrame(() => {
      foundPanel.current?.scrollIntoView({ block: "start" });
      foundPanel.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [review]);
  function add(items: FileList | null) {
    if (!items || cancel.current) return;
    const selected = selectTravelFiles(files, Array.from(items));
    setFiles(selected.files);
    setRejectedFiles(selected.rejected);
    app.error("");
  }
  function startPlanning(prompt = notes) {
    if (!onPlan || cancel.current) return;
    requestReview(false);
    setManual(false);
    setReaderErrors([]);
    setFailures([]);
    onPlan(prompt);
  }
  function pasteInstead() {
    pasteBox.current?.scrollIntoView({ block: "center" });
    pasteBox.current?.focus({ preventScroll: true });
  }
  async function loadExample() {
    try {
      const [ticket, stay] = await Promise.all(
        ["itinerary.pdf", "stay.png"].map(async (name) => {
          const r = await fetch("/samples/" + name);
          if (!r.ok) throw Error();
          const blob = await r.blob();
          return new File([blob], "Example " + name, { type: blob.type });
        }),
      );
      setFiles([ticket, stay]);
      setRejectedFiles([]);
      setReaderErrors([]);
      setFailures([]);
      setNotes(
        "Draft visa Schedule of Stay in Japan\n12 January 2027 | Arrive Tokyo | Sample Lantern Hotel\n13 January 2027 | Depart Japan from Tokyo",
      );
      app.notice("Fictional sample loaded. Review with AI when ready.");
    } catch {
      setReaderErrors([
        "Could not load the example files. Try again or use the offline example.",
      ]);
    }
  }
  function stop() {
    cancel.current?.abort();
    setQueue(
      (items) =>
        items?.map((item) =>
          item.status === "reading"
            ? { ...item, status: "stopped", finished: Date.now() }
            : item.status === "queued"
              ? { ...item, status: "skipped" }
              : item,
        ) ?? null,
    );
  }
  async function analyze() {
    if (cancel.current) return;
    if (planning) {
      startPlanning();
      return;
    }
    if (privacy.count || privacy.removeRecord) {
      app.error("");
      setFailures([]);
      setReaderErrors([sensitiveMessage]);
      return;
    }
    if (!workspace.user) {
      requestReview(true);
      app.auth();
      return;
    }
    const inputs: (File | string)[] = [...files];
    if (notes.trim()) inputs.push(notes.trim());
    if (!inputs.length) {
      input.current?.click();
      return;
    }
    if (inputs.length + trip.sources.length > 35) {
      setFailures([]);
      setReaderErrors([
        "This trip already has too many saved sources for this batch. Remove an old source below or review fewer items; a trip can hold 35 sources.",
      ]);
      return;
    }
    requestReview(false);
    const controller = new AbortController();
    cancel.current = controller;
    setIssue("");
    setReaderErrors([]);
    setFailures([]);
    setOriginalNote(undefined);
    const nameOf = (item: File | string) =>
      typeof item === "string" ? "Pasted notes" : item.name;
    const mark = (index: number, change: Partial<ReviewItem>) =>
      setQueue(
        (items) =>
          items?.map((item, i) =>
            i === index ? { ...item, ...change } : item,
          ) ?? null,
      );
    setQueue(inputs.map((item) => ({ name: nameOf(item), status: "queued" })));
    const startedAt = Date.now();
    setReviewStarted(startedAt);
    setNow(startedAt);
    const results: Source[] = [];
    const failed: Failure[] = [];
    const retryItems: (File | string)[] = [];
    let stopped = false;
    app.error("");
    try {
      for (const [index, item] of inputs.entries()) {
        const name = nameOf(item);
        if (controller.signal.aborted) {
          stopped = true;
          retryItems.push(...inputs.slice(index));
          break;
        }
        const form = new FormData();
        if (typeof item === "string") form.set("text", item);
        else form.set("file", item);
        mark(index, { status: "reading", started: Date.now() });
        setAnnouncement(
          "Reading " + name + ", " + (index + 1) + " of " + inputs.length + ".",
        );
        try {
          const res = await fetch("/api/analyze", {
            method: "POST",
            headers: {
              "X-Gateleaf-User": encodeURIComponent(workspace.user.username),
              "Idempotency-Key": crypto.randomUUID(),
            },
            body: form,
            signal: controller.signal,
          });
          const data = await res.json();
          if (controller.signal.aborted) throw controller.signal.reason;
          if (res.ok) {
            results.push({ ...data, id: uid(), name, addedAt: isoToday() });
            mark(index, { status: "done", finished: Date.now() });
            setAnnouncement(name + " read.");
          } else {
            retryItems.push(item);
            failed.push({
              name,
              message: data.error || "Try again.",
              code: data.code,
            });
            mark(index, { status: "failed", finished: Date.now() });
            setAnnouncement(name + " couldn’t be read.");
            if (pausesQueue(data.code, res.status)) {
              // This applies to the whole queue. Do not transmit more
              // documents or discard the ones we haven't reached.
              retryItems.push(...inputs.slice(index + 1));
              setQueue(
                (items) =>
                  items?.map((entry, i) =>
                    i > index ? { ...entry, status: "skipped" } : entry,
                  ) ?? null,
              );
              if (data.code && data.code !== "file_reader") setIssue(data.code);
              break;
            }
          }
        } catch {
          if (controller.signal.aborted) {
            stopped = true;
            retryItems.push(...inputs.slice(index));
            break;
          }
          retryItems.push(...inputs.slice(index));
          failed.push({
            name,
            message: "Could not connect. Retry or enter details manually.",
          });
          setIssue("reader_busy");
          break;
        }
      }
      if (stopped) setReaderErrors([stopNote]);
      setFailures(failed);
      if (results.length) {
        setReview({ sources: results, failed: retryItems, failures: failed });
      } else if (failed.length || stopped) {
        requestAnimationFrame(() => {
          readerErrorBox.current?.scrollIntoView({ block: "nearest" });
          readerErrorBox.current?.focus({ preventScroll: true });
        });
      }
    } finally {
      setQueue(null);
      setAnnouncement("");
      cancel.current = null;
    }
  }
  const hasInput = !!(files.length || notes.trim());
  const { pendingInput } = app;
  useEffect(() => {
    pendingInput(hasInput);
    return () => pendingInput(false);
  }, [hasInput, pendingInput]);

  if (!active && !review) return null;
  // A trip with nothing in it yet shows what the tab is for; once details
  // exist, the side panel lists them.
  const blank =
    !app.demo &&
    !trip.sources.length &&
    !trip.days.length &&
    !Object.keys(trip.facts).length &&
    !trip.additionalStays?.length;
  const decoderDown = failures.some((f) => f.code === "file_reader");
  const stoppedOnly =
    !issue && !failures.length && readerErrors.join() === stopNote;
  return (
    <div className="columns">
      <div className="stack">
        {review ? (
          <Confirm
            key={JSON.stringify([
              trip.facts,
              trip.origins,
              trip.additionalStays,
            ])}
            active={active}
            sectionRef={foundPanel}
            saved={() => {
              setLocalNotes("");
              setFiles([]);
              setReview(null);
              setFailures([]);
              pendingInput(false);
            }}
            app={app}
            sources={review.sources}
            failures={review.failures}
            remainingNotes={
              review.failed.some((item) => typeof item === "string")
                ? notes
                : ""
            }
            cancel={() => setReview(null)}
            retry={
              review.failed.length
                ? () => {
                    setReview(null);
                    setFiles(
                      review.failed.filter(
                        (item): item is File => typeof item !== "string",
                      ),
                    );
                    setLocalNotes(
                      review.failed.some((item) => typeof item === "string")
                        ? notes
                        : "",
                    );
                    setFailures(review.failures);
                    setReaderErrors([
                      "Confirmed items saved. Retry or remove the remaining items.",
                    ]);
                  }
                : undefined
            }
          />
        ) : (
          <section className={"card pad stack " + styles.intake}>
            <PanelTitle
              title="Add your bookings"
              action={
                <div className="row wrap intake-choices">
                  <button
                    className="link"
                    disabled={running}
                    onClick={() => setManual(true)}
                  >
                    <PenLine />
                    Enter manually
                  </button>
                  {blank && (
                    <button
                      className="link"
                      disabled={running}
                      onClick={() => app.go("Travelers")}
                    >
                      <ListChecks /> Build my checklist
                    </button>
                  )}
                </div>
              }
            >
              Paste the text of a booking or choose the files. We’ll find the
              dates, stays and contacts for you to check.
            </PanelTitle>
            {app.demo ? (
              <Notice>
                This is an example trip.{" "}
                <button className="link" onClick={() => app.go("Checks")}>
                  Review the sample checks
                </button>
              </Notice>
            ) : (
              <>
                <div className="intake-note">
                  <LockKeyhole aria-hidden />
                  <div>
                    <strong>Keep passports and bank records offline.</strong>
                    <p>
                      {workspace.user
                        ? "AI review"
                        : "AI review requires sign-in and"}{" "}
                      sends your input to {provider}. Raw files aren’t saved.
                    </p>
                    <details>
                      <summary>How to prepare your files</summary>
                      <p>
                        Remove names, IDs and booking codes. One file can hold
                        several stays. You can cover details on JPG and PNG
                        images here. For a PDF, remove private details first,
                        paste just the travel text or redact a screenshot.
                      </p>
                    </details>
                  </div>
                </div>
                <input
                  ref={input}
                  hidden
                  type="file"
                  multiple
                  accept=".pdf,.jpg,.jpeg,.png"
                  aria-label="Travel documents"
                  onChange={(e) => {
                    add(e.target.files);
                    e.target.value = "";
                  }}
                />
                <div className={styles.choices}>
                  <div className={styles.paste}>
                    <div className={styles.head}>
                      <span className={styles.badge}>
                        <ClipboardPaste aria-hidden />
                      </span>
                      <div>
                        <label htmlFor="booking-text">Paste booking text</label>
                        <small id="booking-text-hint">
                          From a confirmation email, booking app or PDF. A
                          message from the filing office works too.
                        </small>
                      </div>
                    </div>
                    <textarea
                      id="booking-text"
                      ref={pasteBox}
                      disabled={running}
                      maxLength={16000}
                      rows={5}
                      aria-describedby="booking-text-hint document-notes-storage"
                      value={notes}
                      onChange={(e) => {
                        setOriginalNote(undefined);
                        setNotes(e.target.value);
                        setReaderErrors([]);
                        setFailures([]);
                      }}
                      placeholder="Flights, hotels and their dates. Leave out names and booking codes."
                    />
                  </div>
                  <button
                    disabled={running}
                    className={"drop " + styles.drop + (drag ? " over" : "")}
                    onClick={() => input.current?.click()}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDrag(true);
                    }}
                    onDragLeave={() => setDrag(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDrag(false);
                      add(e.dataTransfer.files);
                    }}
                  >
                    <span className="round">
                      <FileUp />
                    </span>
                    <span>
                      <b>Choose files</b>
                      <span className={styles.dragHint}>
                        {" "}
                        or drop them here
                      </span>
                    </span>
                    <small>PDF up to 4 MiB · JPG or PNG up to 3.5 MiB</small>
                    <small>Up to six files</small>
                  </button>
                </div>
                <p id="document-notes-storage" className="fine">
                  {privacy.count || privacy.removeRecord
                    ? "These notes include possible private details. They stay on this page until redacted and won’t be saved or restored after reload."
                    : pendingNotes === undefined
                      ? "Unconfirmed notes stay in this page until you leave or reload."
                      : workspace.user
                        ? "Unconfirmed notes save to your private workspace."
                        : storageAvailable
                          ? "Unconfirmed notes stay in this browser tab for up to 24 hours, including after reload. Sign in to save across devices."
                          : "Browser draft recovery is unavailable. Keep this tab open or copy your notes before leaving."}{" "}
                  Selected files must be chosen again after reload; raw files
                  aren’t saved.
                </p>
                {!!rejectedFiles.length && (
                  <div role="status" className="notice">
                    <div>
                      <strong>
                        {files.length
                          ? "Your accepted files are still queued."
                          : "These files need attention."}
                      </strong>
                      <ul>
                        {rejectedFiles.map((file, index) => (
                          <li key={file.name + index}>
                            <b>{file.name}</b> — {file.reason}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                )}
                {!hasInput &&
                  !trip.sources.length &&
                  !trip.days.length &&
                  !Object.keys(trip.facts).length && (
                    <div className="sampletip">
                      {workspace.user
                        ? "Try the AI reader."
                        : "Try the AI reader after sign-in."}{" "}
                      <button className="link" onClick={loadExample}>
                        Load sample files
                      </button>
                    </div>
                  )}
                {planning && (
                  <Notice>
                    This looks like a planning request. Start with your idea;
                    exact dates and bookings can wait. Your request will open in
                    the planner.
                  </Notice>
                )}
                {privacy.removeRecord ? (
                  <Notice>
                    Remove financial records or identity documents. Paste just
                    the travel details instead.
                  </Notice>
                ) : privacy.count > 0 ? (
                  <Notice>
                    {privacy.count === 1
                      ? "One possible private detail"
                      : privacy.count + " possible private details"}{" "}
                    found in your notes.{" "}
                    <button
                      className="link"
                      onClick={() => {
                        setOriginalNote(notes);
                        setNotes(privacy.masked);
                        app.error("");
                        setReaderErrors([]);
                        setFailures([]);
                      }}
                    >
                      Hide private details
                    </button>
                  </Notice>
                ) : originalNote ? (
                  <div className="row split fine">
                    Check the edited notes before sending.
                    <button
                      className="link"
                      onClick={() => {
                        setNotes(originalNote);
                        setOriginalNote(undefined);
                      }}
                    >
                      Undo masking
                    </button>
                  </div>
                ) : null}
                {running ? (
                  <ReviewProgress
                    items={queue}
                    now={now}
                    started={reviewStarted}
                    stop={stop}
                    announcement={announcement}
                    panel={progressPanel}
                    provider={provider}
                  />
                ) : (
                  <>
                    {!!files.length && (
                      <div className={styles.files}>
                        {files.map((f, i) => (
                          <div className={styles.file} key={i}>
                            {f.type === "application/pdf" ? (
                              <FileText aria-hidden />
                            ) : (
                              <FileImage aria-hidden />
                            )}
                            <span className={styles.name}>{f.name}</span>
                            <span className={styles.size}>
                              {fileSize(f.size)}
                            </span>
                            {f.type !== "application/pdf" && (
                              <button
                                className={"link " + styles.redact}
                                aria-label={"Redact " + f.name}
                                onClick={() => setMasking(i)}
                              >
                                Redact
                              </button>
                            )}
                            <button
                              className="icon"
                              aria-label={"Remove " + f.name}
                              onClick={() =>
                                setFiles(files.filter((_, idx) => idx !== i))
                              }
                            >
                              <X />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                    {files.some((file) => file.type === "application/pdf") && (
                      <p className="fine">
                        Private details in a PDF? Remove the file and paste just
                        the travel text, or use Redact on a screenshot.
                      </p>
                    )}
                    {hasInput && (
                      <p className="fine">
                        Check for names, IDs and booking codes before sending.
                        Automatic checks can miss details, especially in scans.
                      </p>
                    )}
                    {(issue ||
                      readerErrors.length > 0 ||
                      failures.length > 0) &&
                      !planning && (
                        <div
                          ref={readerErrorBox}
                          tabIndex={-1}
                          role="alert"
                          className="notice"
                        >
                          <div>
                            <strong>
                              {issue === "reader_expired"
                                ? "AI access has expired."
                                : issue
                                  ? "AI review is temporarily unavailable."
                                  : stoppedOnly
                                    ? "Review stopped."
                                    : "These items weren’t reviewed yet."}
                            </strong>
                            {readerErrors.length > 0 && (
                              <ul>
                                {readerErrors.map((message, index) => (
                                  <li key={index}>{message}</li>
                                ))}
                              </ul>
                            )}
                            <FailureGroups failures={failures} />
                            {!stoppedOnly && (
                              <p>
                                {decoderDown
                                  ? "Your files aren’t the problem: Gateleaf’s file reader failed. You can retry them later."
                                  : "Your notes and selected files are still here. Retry, enter the details you know, or start a plan without bookings."}
                              </p>
                            )}
                            <div className="row wrap">
                              {decoderDown && (
                                <button className="link" onClick={pasteInstead}>
                                  Paste booking text instead
                                </button>
                              )}
                              {hasInput && (
                                <button
                                  className="link"
                                  disabled={app.busy}
                                  onClick={analyze}
                                >
                                  Retry review
                                </button>
                              )}
                              <button
                                className="link"
                                onClick={() => setManual(true)}
                              >
                                Continue manually
                              </button>
                              {onPlan && (
                                <button
                                  className="link"
                                  onClick={() => startPlanning()}
                                >
                                  Start planning
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      )}
                    {awaitingReview && (
                      <div role="status" className="notice">
                        <div>
                          <strong>
                            {workspace.user
                              ? "Signed in — continue review."
                              : "Your review is waiting for sign-in."}
                          </strong>
                          <p>
                            {workspace.user
                              ? "Check the notes and file list, then choose Continue review to send them. If you left this page to sign in, reselect any missing files. Nothing is sent to the AI reader automatically."
                              : "Your input is still here. After signing in, you’ll confirm before sending it to the AI reader."}
                          </p>
                        </div>
                      </div>
                    )}
                    {!planning && <small>Each successfully reviewed file or pasted note costs 1 credit.</small>}
                    <button
                      ref={reviewButton}
                      className="primary full"
                      disabled={app.busy || (!hasInput && !awaitingReview)}
                      onClick={analyze}
                    >
                      <ScanLine />
                      {planning
                        ? "Start planning"
                        : !workspace.user
                          ? "Sign in to review"
                          : awaitingReview
                            ? hasInput
                              ? "Continue review"
                              : "Choose files to continue review"
                            : "Review with AI"}
                      <ArrowRight />
                    </button>
                  </>
                )}
              </>
            )}
          </section>
        )}
        {!!trip.sources.length && (
          <section className="card pad stack">
            <PanelTitle title="Saved evidence">
              Confirmed extracts only. Removing a source clears linked facts.
              Schedule rows and filing records stay intact.
            </PanelTitle>
            {trip.sources.map((s) => (
              <div className="row entry" key={s.id}>
                <details className="grow">
                  <summary>{sourceLabel(s, trip.sources)}</summary>
                  {activeWarnings(trip, s).map((w, i) => (
                    <Notice key={"warn" + i}>{w}</Notice>
                  ))}
                  {s.fields.map((f, i) => (
                    <p key={i}>
                      <b>{labels[f.key]}</b> · p. {f.page} ·{" "}
                      {f.evidence || fmt(f.value)}
                    </p>
                  ))}
                  {s.days.map((d, i) => (
                    <p key={i}>
                      {fmt(d.date)} · {d.activity} · {d.accommodation} ·{" "}
                      {d.contact}
                    </p>
                  ))}
                </details>
                <button
                  className="icon"
                  disabled={app.busy}
                  aria-label={
                    "Remove " +
                    (trip.sources.some(
                      (other) => other.name === s.name && other.id !== s.id,
                    )
                      ? sourceLabel(s, trip.sources)
                      : s.name)
                  }
                  onClick={() => {
                    if (
                      confirm(
                        "Remove this source and linked facts? Schedule rows and filing records remain.",
                      )
                    )
                      app.save(removeSource(trip, s.id));
                  }}
                >
                  <Trash2 />
                </button>
              </div>
            ))}
          </section>
        )}
      </div>
      <aside className="stack">
        <section className="card pad stack">
          <PanelTitle
            title="Trip details"
            action={
              <button
                id="details-start"
                className="link"
                disabled={running}
                onClick={() => setManual(true)}
              >
                <Plus />
                Edit
              </button>
            }
          />
          {blank && <p className="fine">No dates or stays yet.</p>}
          <FactsList
            trip={trip}
            keys={fieldKeys.filter((k) => !isStayKey(k))}
          />
          <StayList trip={trip} />
          <button className="border-btn" onClick={() => app.go("Checks")}>
            View checks <ArrowRight />
          </button>
        </section>
        {blank && (
          <>
            <section className="card pad stack">
              <h2>What you’ll get</h2>
              {[
                [
                  CheckCheck,
                  "Document checks",
                  "Spot conflicting dates and missing details.",
                ],
                [
                  ClipboardList,
                  "Schedule of Stay",
                  "Prepare an editable itinerary and a printable PDF.",
                ],
                [
                  ListChecks,
                  "Personal checklists",
                  "Track each traveler’s paperwork privately.",
                ],
              ].map(([Icon, title, detail]) => {
                const Symbol = Icon as typeof CheckCheck;
                return (
                  <div key={String(title)} className="row benefit">
                    <span>
                      <Symbol />
                    </span>
                    <div>
                      <b>{String(title)}</b>
                      <p>{String(detail)}</p>
                    </div>
                  </div>
                );
              })}
            </section>
            <button className="example" onClick={example}>
              <span>
                <small>FICTIONAL TRIP · NO SIGN-IN</small>
                <strong>
                  Explore an example <ArrowRight />
                </strong>
              </span>
            </button>
            <div className="fine row">
              <ShieldCheck />
              <p>
                For self-funded adults applying through New Delhi without a
                guarantor. Gateleaf doesn’t submit or approve visas.
              </p>
            </div>
          </>
        )}
      </aside>
      {manual && active && (
        <Manual
          app={app}
          close={() => setManual(false)}
          onPlan={onPlan ? startPlanning : undefined}
          planningPrompt={notes}
        />
      )}
      {active && masking !== null && files[masking] && (
        <MaskImage
          file={files[masking]}
          index={masking}
          close={() => setMasking(null)}
          apply={(copy) => {
            setFiles(files.map((file, i) => (i === masking ? copy : file)));
            setMasking(null);
            app.error("");
          }}
        />
      )}
    </div>
  );
}
