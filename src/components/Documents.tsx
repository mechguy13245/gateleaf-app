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
import { useState, useEffect, useRef } from "react";
import {
  ArrowRight,
  CheckCheck,
  ClipboardList,
  FileText,
  FileUp,
  ListChecks,
  LockKeyhole,
  PenLine,
  Plus,
  ScanLine,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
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
import { type App, Notice, PanelTitle, spin } from "./shared";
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
  remainingNotes,
}: {
  active: boolean;
  saved: () => void;
  retry?: () => void;
  sources: Source[];
  app: App;
  cancel: () => void;
  remainingNotes: string;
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
    <section className="card pad stack">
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
        </Notice>
      )}
      {sources.flatMap((s) =>
        s.warnings.map((w, i) => (
          <Notice key={s.id + i}>
            {sourceLabel(s, sources)} ·{" "}
            {w === contextualWarnings.multiple_stays ? (
              <>
                This file covers multiple stays. Enter each stay below or upload
                separate confirmations.{" "}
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
          <p className="fine">
            Keep separate stays for different nights. If a voucher replaces an
            older booking, remove the old stay here. Your earlier submissions
            stay intact.
          </p>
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
export default function Documents({
  active = true,
  app,
  started,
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
  started: boolean;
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
      message: string;
    } | null>(null),
    [files, setFiles] = useState<File[]>([]),
    [localNotes, setLocalNotes] = useState(""),
    [progress, setProgress] = useState(""),
    [drag, setDrag] = useState(false);
  const [masking, setMasking] = useState<number | null>(null);
  const [originalNote, setOriginalNote] = useState<string>();
  const [issue, setIssue] = useState("");
  const [readerErrors, setReaderErrors] = useState<string[]>([]);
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
  const reviewButton = useRef<HTMLButtonElement>(null);
  const readerErrorBox = useRef<HTMLDivElement>(null);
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
        setProvider(i.provider === "anthropic" ? "Anthropic" : "AWS Bedrock");
        if (i.issue) setIssue(i.issue);
      })
      .catch(() => {});
    return () => cancel.current?.abort();
  }, []);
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
    onPlan(prompt);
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
  async function analyze() {
    if (cancel.current) return;
    if (planning) {
      startPlanning();
      return;
    }
    if (privacy.count || privacy.removeRecord) {
      app.error("");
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
    setOriginalNote(undefined);
    const results: Source[] = [];
    const failed: string[] = [];
    const retryItems: (File | string)[] = [];
    app.error("");
    try {
      for (const [index, item] of inputs.entries()) {
        if (controller.signal.aborted) return;
        const form = new FormData();
        const name = typeof item === "string" ? "Pasted notes" : item.name;
        if (typeof item === "string") form.set("text", item);
        else form.set("file", item);
        setProgress(
          "Reading " + (index + 1) + " of " + inputs.length + " · " + name,
        );
        try {
          const res = await fetch("/api/analyze", {
            method: "POST",
            headers: {
              "X-Gateleaf-User": encodeURIComponent(workspace.user.username),
            },
            body: form,
            signal: controller.signal,
          });
          const data = await res.json();
          if (controller.signal.aborted) return;
          if (res.ok)
            results.push({ ...data, id: uid(), name, addedAt: isoToday() });
          else {
            retryItems.push(item);
            failed.push(name + " — " + (data.error || "Try again."));
            if (data.code || [401, 409, 429].includes(res.status)) {
              // This applies to the whole queue. Do not transmit more
              // documents or discard the ones we haven't reached.
              retryItems.push(...inputs.slice(index + 1));
              if (data.code || res.status === 429)
                setIssue(data.code || "reader_busy");
              break;
            }
          }
        } catch {
          if (controller.signal.aborted) return;
          retryItems.push(...inputs.slice(index));
          failed.push(
            name + " — Could not connect. Retry or enter details manually.",
          );
          setIssue("reader_busy");
          break;
        }
      }
      if (failed.length) setReaderErrors(failed);
      if (results.length) {
        setReview({
          sources: results,
          failed: retryItems,
          message: failed.join(" "),
        });
        window.scrollTo(0, 0);
      } else if (failed.length) {
        requestAnimationFrame(() =>
          readerErrorBox.current?.focus({ preventScroll: true }),
        );
      }
    } finally {
      setProgress("");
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
            saved={() => {
              setLocalNotes("");
              setFiles([]);
              setReview(null);
              pendingInput(false);
            }}
            app={app}
            sources={review.sources}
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
                    setReaderErrors([
                      "Confirmed items saved. Retry or remove the remaining items. " +
                        review.message,
                    ]);
                  }
                : undefined
            }
          />
        ) : (
          <section className="card pad stack">
            <PanelTitle
              title={
                started
                  ? "Add evidence"
                  : "Already have bookings or document text?"
              }
              action={
                <div className="row wrap intake-choices">
                  <button
                    id={started ? undefined : "details-start"}
                    className="link"
                    disabled={!!progress}
                    onClick={() => setManual(true)}
                  >
                    <PenLine />
                    Enter manually
                  </button>
                  {!started && (
                    <button
                      className="link"
                      disabled={!!progress}
                      onClick={() => app.go("Travelers")}
                    >
                      <ListChecks /> Build my checklist
                    </button>
                  )}
                </div>
              }
            >
              {started
                ? "Add a flight, a hotel confirmation, a draft schedule or a message from the filing office."
                : "Review existing flight and hotel details here. You can start planning without uploading anything."}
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
                        Use one file per stay. Remove names, IDs and booking
                        codes. You can cover details on JPG and PNG images here.
                        For a PDF, remove private details first, paste just the
                        travel text or redact a screenshot.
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
                <button
                  disabled={!!progress}
                  className={"drop " + (drag ? "over" : "")}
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
                    <b>Choose files</b> or drop them here
                  </span>
                  <small>PDF up to 4 MiB · JPG or PNG up to 3.5 MiB</small>
                  <small>Up to six files · one confirmation per stay</small>
                </button>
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
                {!!files.length && (
                  <div>
                    {files.map((f, i) => (
                      <div className="row entry" key={i}>
                        <FileText />
                        <span className="grow">{f.name}</span>
                        {f.type !== "application/pdf" && (
                          <button
                            className="link"
                            disabled={!!progress}
                            aria-label={"Redact " + f.name}
                            onClick={() => setMasking(i)}
                          >
                            Redact
                          </button>
                        )}
                        <button
                          className="icon"
                          aria-label={"Remove " + f.name}
                          disabled={!!progress}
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
                    Private details in a PDF? Remove the file and paste just the
                    travel text, or use Redact on a screenshot.
                  </p>
                )}
                <label>
                  Notes or document text{" "}
                  <span className="optional">Optional</span>
                  <textarea
                    disabled={!!progress}
                    maxLength={16000}
                    rows={3}
                    aria-describedby="document-notes-storage"
                    value={notes}
                    onChange={(e) => {
                      setOriginalNote(undefined);
                      setNotes(e.target.value);
                      setReaderErrors([]);
                    }}
                    placeholder="Paste confirmed travel dates, hotel details or a request from the filing office…"
                  />
                </label>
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
                {hasInput && (
                  <p className="fine">
                    Check for names, IDs and booking codes before sending.
                    Automatic checks can miss details, especially in scans.
                  </p>
                )}
                {(issue || readerErrors.length > 0) &&
                  !progress &&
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
                              : "These items weren’t reviewed yet."}
                        </strong>
                        {readerErrors.length > 0 && (
                          <ul>
                            {readerErrors.map((message, index) => (
                              <li key={index}>{message}</li>
                            ))}
                          </ul>
                        )}
                        <p>
                          Your notes and selected files are still here. Retry,
                          enter the details you know, or start a plan without
                          bookings.
                        </p>
                        <div className="row wrap">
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
                {awaitingReview && !progress && (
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
                {progress ? (
                  <div className="progress row" role="status">
                    {spin}
                    <span className="grow">
                      {progress}
                      <small className="fine">
                        {" "}
                        Large files can take up to 90 seconds each. Stop keeps
                        your input.
                      </small>
                    </span>
                    <button
                      className="link"
                      onClick={() => {
                        cancel.current?.abort();
                        setReaderErrors([
                          "Review stopped. Your notes and selected files are unchanged. Retry when ready.",
                        ]);
                      }}
                    >
                      Stop
                    </button>
                  </div>
                ) : (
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
        {started ? (
          <section className="card pad stack">
            <PanelTitle
              title="Trip details"
              action={
                <button
                  id="details-start"
                  className="link"
                  disabled={!!progress}
                  onClick={() => setManual(true)}
                >
                  <Plus />
                  Edit
                </button>
              }
            />
            <FactsList
              trip={trip}
              keys={fieldKeys.filter((k) => !isStayKey(k))}
            />
            <StayList trip={trip} />
            <button className="border-btn" onClick={() => app.go("Checks")}>
              View checks <ArrowRight />
            </button>
          </section>
        ) : (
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
