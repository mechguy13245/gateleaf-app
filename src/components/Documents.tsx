import MaskImage from "./MaskImage";
import { checkPrivacy, sensitiveMessage } from "@/lib/ai/redaction";
import { factId, alignChangedStays } from "@/lib/guidance";
import { useGuide } from "./Guidance";
import { ChangePreview } from "./ChangePreview";
import { StayEditor, StayList } from "./Stays";
import { isStayKey, primaryStay, splitStays, withStays } from "@/lib/stays";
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
import {
  fieldKeys,
  type Source,
  type Facts,
  type FieldKey,
  type Trip,
} from "@/lib/types";
import {
  applyEvidence,
  fmt,
  isoToday,
  isDate,
  kinds,
  labels,
  removeSource,
  uid,
} from "@/lib/trip";
import { type App, Modal, Notice, PanelTitle, spin } from "./shared";
import { validDate } from "@/lib/rules";

const groups: [string, FieldKey[]][] = [
  ["Journey", ["departure", "arrival", "returnDate"]],
  ["Stay", ["checkIn", "checkOut", "hotel", "contact"]],
  [
    "Existing schedule (optional)",
    ["draftArrival", "draftReturn", "draftHotel"],
  ],
  ["Optional policy dates", ["policyStart", "policyEnd"]],
  ["Document request (optional)", ["deadline", "request"]],
];
export function FactInput({
  id,
  field,
  value,
  change,
}: {
  id?: string;
  field: FieldKey;
  value: string;
  change: (s: string) => void;
}) {
  const props = {
    id,
    "aria-label": labels[field],
    value,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      change(e.target.value),
  };
  return field === "request" ? (
    <textarea {...props} rows={4} maxLength={2000} />
  ) : (
    <input {...props} type={isDate(field) ? "date" : "text"} maxLength={500} />
  );
}
export function Manual({ app, close }: { app: App; close: () => void }) {
  const { trip } = app;
  const [facts, setFacts] = useState<Facts>(trip.facts);
  const [stays, setStays] = useState(() => [
    primaryStay(trip.facts, trip.origins),
    ...(trip.additionalStays ?? []),
  ]);
  const [error, setErr] = useState("");
  const guide = useGuide();
  const [replace, setReplace] = useState(false);
  function preview() {
    const origins = { ...trip.origins },
      next: Facts = {};
    for (const key of fieldKeys) {
      const value = facts[key]?.trim();
      if (value) {
        next[key] = value;
        if (trip.facts[key] !== value) origins[key] = "manual";
      } else delete origins[key];
    }
    const result = withStays(next, origins, stays);
    return applyEvidence(
      trip,
      result.facts,
      result.origins,
      [],
      false,
      result.additionalStays,
    );
  }
  const proposed = preview();
  const aligned = alignChangedStays(trip, proposed);
  const draft = replace && aligned ? aligned : proposed;
  async function submit() {
    if (!Object.keys(draft.facts).length && !trip.version) {
      setErr("Enter at least one detail.");
      return;
    }
    if (draft.days.length > 100) {
      setErr(
        "This change would leave more than 100 days. Review your existing rows in Schedule first.",
      );
      return;
    }
    if (await guide.saveChange(draft, "Checks")) close();
    else setErr("Couldn’t save. Close this dialog to see the issue.");
  }
  return (
    <Modal title="Travel details" close={close} wide>
      <p>
        Use local calendar dates from your documents. Leave unknown fields
        blank.
      </p>
      {groups.map(([heading, keys]) => {
        if (heading === "Stay")
          return (
            <fieldset key={heading}>
              <legend>Places to stay</legend>
              <StayEditor
                items={stays}
                manual
                set={(next) => {
                  setStays(next);
                  setReplace(false);
                }}
                facts={facts}
                sources={trip.sources}
              />
            </fieldset>
          );
        const grid = (
          <div className="grid2">
            {keys.map((k) => (
              <label key={k} className={k === "request" ? "full" : ""}>
                {labels[k]}
                <FactInput
                  id={factId(k)}
                  field={k}
                  value={facts[k] || ""}
                  change={(value) => {
                    setFacts({ ...facts, [k]: value });
                    setReplace(false);
                  }}
                />
              </label>
            ))}
          </div>
        );
        return heading === "Journey" ? (
          <fieldset key={heading}>
            <legend>Journey</legend>
            {grid}
            <p className="fine inlinehint">
              Leaving India at night? Use the day you land in Japan for arrival.
              Use the day you leave Japan for departure, even if you reach home
              later.
            </p>
          </fieldset>
        ) : (
          <details
            className="manualgroup"
            key={heading}
            open={keys.some((k) => !!trip.facts[k])}
          >
            <summary>{heading}</summary>
            {grid}
          </details>
        );
      })}
      {aligned && (
        <label className="check">
          <input
            type="checkbox"
            checked={replace}
            onChange={(e) => setReplace(e.target.checked)}
          />
          <span>
            Use the updated stay throughout the draft, including custom entries
            on affected nights.
            {aligned.facts.draftHotel !== proposed.facts.draftHotel && (
              <small>
                {" "}
                Draft accommodation will change from {
                  proposed.facts.draftHotel
                }{" "}
                to {aligned.facts.draftHotel}.
              </small>
            )}
          </span>
        </label>
      )}
      <ChangePreview trip={trip} days={draft.days} />
      {error && <Notice>{error}</Notice>}
      <button disabled={app.busy} onClick={submit} className="primary">
        Check details <ArrowRight />
      </button>
    </Modal>
  );
}

function candidate(t: Trip, ss: Source[]) {
  const facts = { ...t.facts },
    origins = { ...t.origins };
  for (const s of ss)
    for (const f of s.fields) {
      if (!facts[f.key] && (!isDate(f.key) || validDate(f.value))) {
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
}: {
  active: boolean;
  saved: () => void;
  retry?: () => void;
  sources: Source[];
  app: App;
  cancel: () => void;
}) {
  const { trip } = app;
  const [data, set] = useState(() => candidate(trip, sources));
  const [separateStays, setSeparateStays] = useState(() =>
    splitStays(trip, sources),
  );
  const [override, setOverride] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [resolved, resolve] = useState<Partial<Record<FieldKey, boolean>>>({});
  if (!active) return null;
  const fields = fieldKeys.filter(
    (k) =>
      !(separateStays && isStayKey(k)) &&
      sources.some((s) => s.fields.some((f) => k === f.key)),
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
    );
    if (
      !trip.version &&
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
        retry ? undefined : fields.includes("request") ? "Filing" : "Checks",
        "Confirmed details saved",
      )
    )
      (retry ?? saved)();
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
        Check these details against your originals. Existing values stay
        selected when documents disagree.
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
            {s.name} · {w}
          </Notice>
        )),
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
              value={data.facts[key] || ""}
              field={key}
              change={(v) => update(key, v, "manual")}
            />
          </div>
        );
      })}
      {separateStays && (
        <section className="stack small">
          <h3>Review your stays</h3>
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
      {!fields.length && !days.length && !separateStays?.length ? (
        <Notice>
          No usable details found. Go back and try a clearer file or enter the
          details yourself.
        </Notice>
      ) : (
        <>
          <label className="check">
            <input
              type="checkbox"
              disabled={!!unanswered.length}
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
            disabled={!confirmed || !!unanswered.length || app.busy}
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
}: {
  app: App;
  active?: boolean;
  started: boolean;
  example: () => void;
}) {
  const { trip, workspace } = app;
  const [manual, setManual] = useState(false),
    [review, setReview] = useState<{
      sources: Source[];
      failed: (File | string)[];
      message: string;
    } | null>(null),
    [files, setFiles] = useState<File[]>([]),
    [notes, setNotes] = useState(""),
    [progress, setProgress] = useState(""),
    [drag, setDrag] = useState(false);
  const [masking, setMasking] = useState<number | null>(null);
  const [originalNote, setOriginalNote] = useState<string>();
  const [issue, setIssue] = useState("");
  const privacy = checkPrivacy(notes.normalize("NFKC"));
  const [provider, setProvider] = useState("the AI provider");
  const cancel = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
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
    const fresh = Array.from(items);
    if (
      fresh.some(
        (f) =>
          !["application/pdf", "image/jpeg", "image/png"].includes(f.type) ||
          !f.size ||
          f.size > (f.type === "application/pdf" ? 4 : 3.5) * 1048576,
      )
    ) {
      app.error("Choose a PDF up to 4 MiB or a JPG or PNG up to 3.5 MiB.");
      return;
    }
    if (fresh.length + files.length > 6) {
      app.error("Add up to six files at once.");
      return;
    }
    setFiles([...files, ...fresh]);
    app.error("");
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
      setNotes(
        "Draft visa Schedule of Stay in Japan\n12 January 2027 | Arrive Tokyo | Sample Lantern Hotel\n13 January 2027 | Depart Japan from Tokyo",
      );
      app.notice("Fictional sample loaded. Review with AI when ready.");
    } catch {
      app.error("Could not load the example. Try the offline sample instead.");
    }
  }
  async function analyze() {
    if (cancel.current) return;
    if (privacy.count || privacy.removeRecord) {
      app.error(sensitiveMessage);
      return;
    }
    if (!workspace.user) {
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
      app.error("A trip can hold 35 sources. Remove an old source first.");
      return;
    }
    const controller = new AbortController();
    cancel.current = controller;
    setIssue("");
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
      if (failed.length) app.error(failed.join(" "));
      if (results.length) {
        setReview({
          sources: results,
          failed: retryItems,
          message: failed.join(" "),
        });
        window.scrollTo(0, 0);
      } else if (failed.length) window.scrollTo(0, 0);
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
              setNotes("");
              setFiles([]);
              setReview(null);
              pendingInput(false);
            }}
            app={app}
            sources={review.sources}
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
                    setNotes(
                      review.failed.some((item) => typeof item === "string")
                        ? notes
                        : "",
                    );
                    app.error(
                      "Confirmed items saved. Retry or remove the remaining items. " +
                        review.message,
                    );
                    window.scrollTo(0, 0);
                  }
                : undefined
            }
          />
        ) : (
          <section className="card pad stack">
            <PanelTitle
              title={started ? "Add evidence" : "Add your documents"}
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
                ? "Add confirmations and a draft itinerary. Use one file per stay."
                : "Use one file per stay. You can start a checklist before booking."}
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
                </button>
                {!started && !hasInput && (
                  <div className="sampletip">
                    No files handy?{" "}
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
                    value={notes}
                    onChange={(e) => {
                      setOriginalNote(undefined);
                      setNotes(e.target.value);
                    }}
                    placeholder="Paste your plans, travel dates or a request from the visa office…"
                  />
                </label>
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
                <div className="fine row">
                  <LockKeyhole />
                  <p>
                    Check for names, IDs and booking codes. Automatic checks can
                    miss details, especially in scans. AI review sends your
                    input to {provider}. Raw files aren’t saved.
                  </p>
                </div>
                {issue && !progress && (
                  <Notice>
                    <strong>
                      {issue === "reader_expired"
                        ? "AI access has expired."
                        : "AI review is temporarily unavailable."}
                    </strong>{" "}
                    {hasInput &&
                      "Your pending items stay in this tab. Return to Documents to retry before leaving the page. "}
                    <button className="link" onClick={() => setManual(true)}>
                      Continue manually
                    </button>
                  </Notice>
                )}
                {progress ? (
                  <div className="progress row" role="status">
                    {spin}
                    <span className="grow">{progress}</span>
                    <button
                      className="link"
                      onClick={() => cancel.current?.abort()}
                    >
                      Stop
                    </button>
                  </div>
                ) : (
                  <button
                    className="primary full"
                    disabled={app.busy}
                    onClick={() =>
                      hasInput ? analyze() : input.current?.click()
                    }
                  >
                    <ScanLine />
                    {hasInput && !workspace.user
                      ? "Sign in to review"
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
                  <summary>
                    {s.name} · {kinds[s.kind]}
                  </summary>
                  {s.warnings.map((w, i) => (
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
                  aria-label={"Remove " + s.name}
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
                <small>FICTIONAL TRIP</small>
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
      {manual && active && <Manual app={app} close={() => setManual(false)} />}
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
