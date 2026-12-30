import { ChangePreview } from "./ChangePreview";
import { EmbassyReady } from "./EmbassyReady";
import { focusField, useGuide } from "./Guidance";
import { QuickPlans } from "./QuickPlans";
import styles from "./Schedule.module.css";
import { staysAt, staysFor } from "@/lib/stays";
import { useState, useEffect } from "react";
import {
  ArrowRight,
  Download,
  FileDown,
  Printer,
  ClipboardPaste,
  Trash2,
  Plus,
  RotateCcw,
  Stamp,
} from "lucide-react";
import type { Day, Trip } from "@/lib/types";
import {
  acceptHotel,
  confirmOldHotel,
  conflictingPlan,
  incompleteContact,
  oldHotel,
  scheduleFilename,
} from "@/lib/schedule-review";
import { stepForFinding } from "@/lib/guidance";
import { type App, download, Modal, Notice, PanelTitle } from "./shared";
import {
  bookingContactForReview,
  blocksReview,
  conflictedHotel,
  readyForReview,
  findings,
  pageDiff,
  sources,
  missing,
  validDate,
} from "@/lib/rules";
import { fmt, makeDays } from "@/lib/trip";
import { itineraryProgress, progressLabel, stayFills } from "@/lib/itinerary";
import { activityLimit, definite, tidy } from "@/lib/itinerary-text";
import { Manual } from "./Manual";

export function useDirty(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const before = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    function click(e: MouseEvent) {
      if (
        e.target instanceof Element &&
        e.target.closest(
          ".bar button,.tabs button,.tripHead button,footer button,[data-guide-leave]",
        ) &&
        !confirm("Discard your unsaved edits? Save first to keep them.")
      ) {
        e.preventDefault();
        e.stopPropagation();
      }
    }
    window.addEventListener("beforeunload", before);
    document.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("beforeunload", before);
      document.removeEventListener("click", click, true);
    };
  }, [dirty]);
}
export function Changes({
  before,
  after,
  filed = false,
}: {
  before: Day[];
  after: Day[];
  filed?: boolean;
}) {
  if (!before.length || !after.length) return null;
  const diff = pageDiff(before, after);
  return (
    <div className="subtle">
      <b>
        {!diff.pages.length
          ? "Rows match the saved copy"
          : filed
            ? "Working schedule differs from this submitted copy"
            : diff.all
              ? "Reprint the full schedule"
              : "Changed PDF " +
                (diff.pages.length === 1 ? "page " : "pages ") +
                diff.pages.join(", ")}
      </b>
      {!!diff.changedDates.length && (
        <p>Review {diff.changedDates.map(fmt).join(", ")}.</p>
      )}
    </div>
  );
}
export default function Schedule({ app }: { app: App }) {
  const { trip } = app;
  const [bulk, setBulk] = useState(false);
  const [manual, setManual] = useState(false);
  // Guest changes stay in the tab so Save trip captures the field being
  // edited. Only the fictional example keeps a separate local scratch copy.
  const automatic = !app.demo;
  const { preview, visit, target, close: closeGuide } = useGuide();
  useEffect(() => () => preview(null), [preview]);
  const [local, setLocal] = useState(trip);
  const [rebuild, confirmRebuild] = useState(false);
  const working = automatic
    ? trip
    : {
        ...trip,
        days: local.days,
        reviewed: local.reviewed,
        activityReview: local.activityReview,
        hotelExceptions: local.hotelExceptions,
      };
  const { days, reviewed: checked } = working;
  const undo =
    app.scheduleUndo?.tripId === trip.id &&
    JSON.stringify(app.scheduleUndo.after) === JSON.stringify(days)
      ? app.scheduleUndo.before
      : null;
  const [loading, setLoading] = useState("");
  const [exportError, setExportError] = useState("");
  // A snapshot, so a background save cannot restart or redirect the preview.
  const [embassy, setEmbassy] = useState<{ trip: Trip; days: Day[]; username?: string } | null>(
    null,
  );
  const [provider, setProvider] = useState("the configured AI provider");
  useEffect(() => {
    const request = new AbortController();
    void fetch("/api/itinerary", { signal: request.signal })
      .then((r) => r.json())
      .then((info) => {
        if (info?.provider === "bedrock") setProvider("Amazon Bedrock");
        else if (info?.provider === "anthropic") setProvider("Anthropic");
      })
      .catch(() => {});
    return () => request.abort();
  }, []);
  const dirty =
    JSON.stringify(days) !== JSON.stringify(trip.days) ||
    JSON.stringify(working.hotelExceptions) !==
      JSON.stringify(trip.hotelExceptions) ||
    JSON.stringify(working.activityReview) !==
      JSON.stringify(trip.activityReview) ||
    checked !== trip.reviewed;
  useDirty(dirty);
  const checks = findings(working);
  const issues = checks.filter(blocksReview);
  const places = staysFor(trip);
  const contacts = days.map((d) =>
    bookingContactForReview(d, places, trip.facts.returnDate),
  );
  const ready = readyForReview(working, checks);
  const draft = !(ready && checked);
  const hotels = days.map((day) => conflictedHotel(working, day, places));
  const changed =
    !!trip.lastPrint.length && pageDiff(trip.lastPrint, days).pages.length > 0;
  function change(next: Trip) {
    setExportError("");
    if (automatic) app.autosave(next);
    else {
      setLocal(next);
      preview(next);
    }
  }
  function update(next: Day[], reversible = false) {
    app.setScheduleUndo(
      reversible ? { tripId: trip.id, before: days, after: next } : null,
    );
    change({
      ...working,
      days: next,
      reviewed: false,
      hotelExceptions: working.hotelExceptions?.filter((h) =>
        next.some(
          (row) => row.date === h.date && row.accommodation === h.actual,
        ),
      ),
    });
  }
  function review(value: boolean) {
    change({ ...working, reviewed: value && ready });
  }
  function edit(index: number, key: keyof Day, value: string) {
    update(days.map((d, i) => (i === index ? { ...d, [key]: value } : d)));
  }
  async function save() {
    const saved = await app.save(
      { ...working, reviewed: !draft },
      undefined,
      "Schedule saved",
    );
    if (saved) {
      preview(null);
      focusIncomplete();
    }
    return saved;
  }
  async function exportFile(type: "pdf" | "docx") {
    setLoading(type);
    setExportError("");
    try {
      const lib = await import("@/lib/export");
      const bytes =
        type === "pdf"
          ? await lib.schedulePDF(days, draft)
          : await lib.scheduleDocx(days, draft);
      if (
        !(await app.save(
          {
            ...working,
            reviewed: !draft,
            ...(type === "pdf" && !draft ? { lastPrint: days } : {}),
          },
          undefined,
          "Saved and prepared " + type.toUpperCase(),
        ))
      ) {
        setExportError(
          "The schedule could not be saved. Check your connection and review the latest draft before trying again.",
        );
        return;
      }
      preview(null);
      download(scheduleFilename(days, draft, type), bytes);
      app.setScheduleUndo(null);
    } catch (e) {
      setExportError(
        e instanceof Error ? e.message : "Couldn’t download. Try again.",
      );
    } finally {
      setLoading("");
    }
  }
  const incomplete = days.flatMap((day, i) => {
    const fields = validDate(day.date)
      ? missing(
          day,
          i === days.length - 1 ||
            (validDate(trip.facts.returnDate) &&
              day.date >= trip.facts.returnDate),
        )
      : ["date"];
    return fields.length ? [{ i, field: fields[0] }] : [];
  });
  const focusIncomplete = () => {
    const first = incomplete[0];
    if (!first) return;
    focusField("schedule-" + first.field + "-" + first.i);
  };
  const template = makeDays(trip.facts, days, true, trip.additionalStays);
  const progress = itineraryProgress(days, trip.facts.returnDate);
  const wordy = days.filter(
    (d) =>
      !!tidy(d.activity) &&
      (tidy(d.activity).length > activityLimit || !definite(d.activity)),
  ).length;
  const fillable = new Set(stayFills(working, days).map((c) => c.index)).size;
  const hint = [
    wordy
      ? wordy + (wordy === 1 ? " day reads" : " days read") + " like notes"
      : "",
    fillable
      ? fillable +
        (fillable === 1
          ? " night can take its hotel"
          : " nights can take their hotel") +
        " from your stays"
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="stack">
      <section className="card pad stack" inert={app.busy || !!loading}>
        {/* The VFS name first; MOFA's "Schedule of Stay" stays recognisable. */}
        <div className="panel-heading">
          <h2 className={styles.title}>
            Japan visa itinerary <span>(Schedule&nbsp;of&nbsp;Stay)</span>
          </h2>
        </div>
        <div className="row split wrap schedule-tools">
          <div className="row wrap">
            {days.length > 1 && (
              <button className="link" onClick={() => setBulk(true)}>
                <ClipboardPaste />
                Paste daily plans
              </button>
            )}
            {days.length > 0 && (
              <button
                className="link"
                id="schedule-embassy-link"
                disabled={app.busy || !!loading}
                onClick={() => setEmbassy({ trip: working, days, username: app.workspace.user?.username })}
              >
                <Stamp />
                Make it embassy-ready{app.workspace.user && " · 1 credit per successful rewrite"}
              </button>
            )}
            {template.length > 0 && (
              <button
                className="link"
                id="schedule-rebuild"
                onClick={() => {
                  if (days.length) confirmRebuild(true);
                  else update(template, true);
                }}
              >
                <RotateCcw />
                Use confirmed dates &amp; stay
              </button>
            )}
            {undo && (
              <button className="link" onClick={() => update(undo)}>
                <RotateCcw /> Undo schedule change
              </button>
            )}
            {!template.length && (
              <button
                className="link"
                id="schedule-dates"
                onClick={() => setManual(true)}
              >
                Enter travel dates
              </button>
            )}
          </div>
          <button
            className="link"
            id="schedule-add"
            disabled={days.length >= 100}
            onClick={() =>
              update([
                ...days,
                { date: "", activity: "", contact: "", accommodation: "" },
              ])
            }
          >
            <Plus />
            Add row
          </button>
        </div>
        {!!days.length && (
          <div className="daytable">
            <div className="row split wrap schedule-progress">
              <b className={styles.progress}>
                {progressLabel(progress)
                  .split(" · ")
                  .map((part, i) => (
                    <span key={i}>
                      {i ? <i aria-hidden> · </i> : null}
                      {part}
                    </span>
                  ))}
              </b>
              <button
                className="border-btn"
                onClick={save}
                disabled={app.busy || !!loading || !days.length}
              >
                Save schedule
              </button>
              <div className="row wrap schedule-jumps">
                <select
                  aria-label="Jump to day"
                  value=""
                  onChange={(event) => {
                    if (event.target.value !== "")
                      focusField("schedule-date-" + event.target.value);
                  }}
                >
                  <option value="" disabled>
                    Jump to day…
                  </option>
                  {days.map((day, index) => (
                    <option key={index} value={index}>
                      Day {index + 1}
                      {validDate(day.date)
                        ? " · " + fmt(day.date)
                        : " · Date to confirm"}
                    </option>
                  ))}
                </select>
                {incomplete.length > 0 && (
                  <button className="link" onClick={focusIncomplete}>
                    First incomplete day
                  </button>
                )}
                <button
                  className="link"
                  onClick={() => focusField("schedule-pdf")}
                >
                  Jump to export
                </button>
              </div>
            </div>
            <div className="dayrow titles">
              <span>Date</span>
              <span>Activity plan</span>
              <span>Contact</span>
              <span>Accommodation</span>
            </div>
            {days.map((d, i) => (
              <div key={i} className="dayrow">
                {(
                  ["date", "activity", "contact", "accommodation"] as const
                ).map((k, index) => {
                  const heading = [
                    "Date",
                    "Activity",
                    "Contact",
                    "Accommodation",
                  ][index];
                  const booking =
                    k === "accommodation"
                      ? "hotel"
                      : k === "contact"
                        ? "contact"
                        : undefined;
                  const properties = staysAt(places, d.date);
                  const stay = properties.length === 1 ? properties[0] : null;
                  const mismatch =
                    k === "activity" ? conflictingPlan(d) : undefined;
                  const previous =
                    k === "activity" ? oldHotel(working, d) : undefined;
                  const invalidContact =
                    k === "contact" && incompleteContact(d.contact);
                  const differentHotel = k === "accommodation" && hotels[i];
                  const source =
                    trip.sources.find((s) =>
                      s.days.some(
                        (r) => r.date === d.date && d[k] && r[k] === d[k],
                      ),
                    ) ??
                    (booking && stay && d[k] && d[k] === stay[booking]
                      ? trip.sources.find((s) => s.id === stay.origins[booking])
                      : undefined);
                  return (
                    <label key={k}>
                      <span className="mobileOnly">
                        {k === "date"
                          ? "Day " + (i + 1) + " · " + fmt(d.date)
                          : heading}
                      </span>
                      {k === "date" ? (
                        <input
                          id={"schedule-date-" + i}
                          aria-label={"Date " + (i + 1)}
                          value={d.date}
                          type="date"
                          onChange={(e) => edit(i, k, e.target.value)}
                        />
                      ) : (
                        <textarea
                          id={"schedule-" + k + "-" + i}
                          aria-label={heading + " " + (i + 1)}
                          rows={2}
                          maxLength={500}
                          aria-invalid={
                            !!(
                              mismatch ||
                              previous ||
                              invalidContact ||
                              differentHotel
                            ) || undefined
                          }
                          value={d[k]}
                          onChange={(e) => edit(i, k, e.target.value)}
                          placeholder={
                            k === "activity"
                              ? "Actual plans"
                              : i === days.length - 1
                                ? "If applicable"
                                : heading
                          }
                        />
                      )}
                      {source && <small>{source.name}</small>}
                      {mismatch && (
                        <small>
                          Check “{mismatch.label}” against {fmt(d.date)}.
                        </small>
                      )}
                      {previous && (
                        <small>
                          This plan mentions the previous hotel, {previous}.
                          Review it before exporting.
                        </small>
                      )}
                      {invalidContact && (
                        <small>Check the full phone number or email.</small>
                      )}
                      {differentHotel && (
                        <small>
                          The booking lists {differentHotel.hotel}. Choose the
                          right hotel before exporting.
                        </small>
                      )}
                    </label>
                  );
                })}
                <button
                  className="icon"
                  aria-label={"Delete row " + (i + 1)}
                  onClick={() => {
                    if (
                      (d.activity || d.contact || d.accommodation) &&
                      !confirm(
                        "Remove the schedule entry for " + fmt(d.date) + "?",
                      )
                    )
                      return;
                    update(
                      days.filter((_, idx) => i !== idx),
                      true,
                    );
                  }}
                >
                  <Trash2 />
                </button>
                {contacts[i] && (
                  <div
                    style={{ gridColumn: "1 / -1", overflowWrap: "anywhere" }}
                  >
                    <Notice>
                      The booking for {fmt(d.date)} lists <b>{contacts[i]}</b>.
                      Keep your contact if intended.{" "}
                      <button
                        className="link"
                        aria-label={"Use booking contact for " + fmt(d.date)}
                        onClick={() => edit(i, "contact", contacts[i]!)}
                      >
                        Use booking contact
                      </button>
                    </Notice>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
        {!days.length && (
          <Notice>
            Enter your travel dates above to create daily rows. If dates are
            still undecided, you can add a row and leave its date blank.
          </Notice>
        )}
        <details className="schedule-help">
          <summary>How to fill the schedule</summary>
          <p>
            Use your real plans, such as a neighborhood visit or a train
            journey. Put the overnight stay on the day you check in. Leave the
            final night blank if you leave Japan that day. You can download a
            draft while details are incomplete.
          </p>
          <a
            className="link"
            target="_blank"
            rel="noreferrer"
            href={sources.schedule}
          >
            Official template ↗
          </a>
        </details>
        <div className="row split wrap">
          <div className="row">
            {dirty && <span className="tag">Unsaved edits</span>}
          </div>
          <button
            className="link"
            onClick={async () => {
              if (!dirty || (await save())) app.go("Travelers");
            }}
          >
            Personal checklists <ArrowRight />
          </button>
        </div>
      </section>
      {!!days.length && (
        <section className="card pad stack" id="export">
          <PanelTitle
            title="Review & export"
            action={
              issues.length > 0 && (
                <button
                  className="link"
                  onClick={() => {
                    if (!dirty || confirm("Leave without saving your edits?"))
                      app.go("Checks");
                  }}
                >
                  Review checks
                </button>
              )
            }
          >
            Downloads include the schedule only. Applied at VFS?{" "}
            <button
              type="button"
              className="link"
              onClick={() => {
                if (!dirty || confirm("Leave without saving your edits?"))
                  app.go("Filing");
              }}
            >
              Record what you submitted
            </button>
          </PanelTitle>
          <div className={styles.ready}>
            <h3>Make it embassy-ready</h3>
            <p>
              {hint ? <span className={styles.hint}>{hint}. </span> : null}
              Rewrites each day as one or two definite lines with {provider},
              and fills hotels and contacts from your confirmed stays, never
              from AI. You review every change first.
              {app.workspace.user && " A successful rewrite costs 1 credit for the whole itinerary."}
            </p>
            <button
              className={(hint ? "primary " : "border-btn ") + styles.action}
              id="schedule-embassy"
              disabled={app.busy || !!loading}
              onClick={() => setEmbassy({ trip: working, days, username: app.workspace.user?.username })}
            >
              <Stamp />
              Make it embassy-ready
            </button>
          </div>
          <Changes before={trip.lastPrint} after={days} />
          {issues
            .filter(
              (f) => f.id !== "row-hotel" && f.id !== "row-activity-hotel",
            )
            .map((issue) => {
              const step = stepForFinding(working, issue);
              return (
                <Notice key={issue.id}>
                  <strong>{issue.title}</strong> {issue.detail}{" "}
                  <button
                    className="link"
                    disabled={app.busy || !!loading}
                    onClick={async () => {
                      if (step.section === "Schedule") focusField(step.focus);
                      else if (!dirty || (await save())) visit(step);
                    }}
                  >
                    {step.section === "Schedule"
                      ? "Edit affected row"
                      : "Review the details"}
                  </button>
                </Notice>
              );
            })}
          {days.map((day, i) => {
            const hotel = hotels[i];
            const previous = oldHotel(working, day);
            const source =
              hotel && trip.sources.find((s) => s.id === hotel.origins.hotel);
            if (!hotel && !previous) return null;
            return (
              <div
                key={i}
                className="stack small"
                inert={app.busy || !!loading}
              >
                {hotel && (
                  <Notice>
                    <strong>
                      {fmt(day.date)} · Choose the correct accommodation
                    </strong>
                    <p>Schedule · {day.accommodation}</p>
                    <p>
                      Booking{source ? " (" + source.name + ")" : ""} ·{" "}
                      {hotel.hotel}
                    </p>
                    <p>
                      Check that the contact also belongs to your chosen stay.
                    </p>
                    <div className="row wrap">
                      <button
                        className="link"
                        aria-label={"Use booking hotel for " + fmt(day.date)}
                        onClick={() => edit(i, "accommodation", hotel.hotel)}
                      >
                        Use booking hotel
                      </button>
                      <button
                        className="link"
                        aria-label={
                          "Keep my accommodation for " + fmt(day.date)
                        }
                        onClick={() => change(acceptHotel(working, day, hotel))}
                      >
                        Keep my accommodation
                      </button>
                      <button
                        className="link"
                        onClick={() =>
                          focusField("schedule-accommodation-" + i)
                        }
                      >
                        Edit this row
                      </button>
                    </div>
                  </Notice>
                )}
                {previous && (
                  <Notice>
                    <strong>{fmt(day.date)} · Previous hotel</strong>
                    <p>Does the plan still include “{previous}”?</p>
                    <p>{day.activity}</p>
                    <div className="row wrap">
                      <button
                        className="link"
                        onClick={() => focusField("schedule-activity-" + i)}
                      >
                        Edit activity
                      </button>
                      <button
                        className="link"
                        onClick={() => change(confirmOldHotel(working, day))}
                      >
                        I still plan to visit
                      </button>
                    </div>
                  </Notice>
                )}
              </div>
            );
          })}
          {checks
            .filter((f) => f.id === "row-contact" || f.id === "row-departure")
            .map((f) => (
              <Notice key={f.id}>
                {f.detail}{" "}
                <button
                  className="link"
                  onClick={() => focusField(stepForFinding(working, f).focus)}
                >
                  Review entry
                </button>
              </Notice>
            ))}
          {ready ? (
            <label className="check">
              <input
                type="checkbox"
                id="schedule-review"
                disabled={app.busy || !!loading}
                checked={checked}
                onChange={(e) => review(e.target.checked)}
              />
              I reviewed the dates, activities, accommodation and contacts.
            </label>
          ) : (
            <Notice>
              Draft only. Complete the dates and daily plans, add lodging and
              contacts for each night, and resolve conflicts for a reviewed PDF.
            </Notice>
          )}
          {exportError && (
            <div role="alert">
              <Notice>{exportError}</Notice>
            </div>
          )}
          <div className="row wrap">
            <button
              className="primary"
              disabled={!!loading || app.busy}
              id="schedule-pdf"
              onClick={() => exportFile("pdf")}
            >
              <Printer />
              {loading === "pdf"
                ? "Preparing PDF…"
                : draft
                  ? "Download draft PDF"
                  : "Download PDF"}
            </button>
            <button
              className="border-btn"
              disabled={!!loading || app.busy}
              onClick={() => exportFile("docx")}
            >
              <FileDown />
              Editable DOCX
            </button>
            {!!trip.lastPrint.length && !exportError && (
              <span
                className="fine row"
                role="status"
                aria-label="Last PDF status"
              >
                <Download />
                <span>
                  <b>
                    {changed
                      ? "Previous PDF is out of date"
                      : draft
                        ? "Last PDF · review needed"
                        : "Last reviewed PDF"}
                  </b>
                  {" · "}
                  {fmt(trip.lastPrint[0].date)} –{" "}
                  {fmt(trip.lastPrint.at(-1)?.date)}
                  {" · "}
                  {trip.lastPrint.length}{" "}
                  {trip.lastPrint.length === 1 ? "day" : "days"}
                </span>
              </span>
            )}
          </div>
        </section>
      )}
      {rebuild && (
        <Modal
          title="Preview the rebuilt schedule"
          close={() => confirmRebuild(false)}
        >
          <p>
            Keep plans on matching dates. Replace lodging and contacts with
            confirmed stays. Rows outside the trip will be removed.
          </p>
          <ChangePreview trip={{ ...trip, days }} days={template} />
          <div className="modal-actions">
            <button
              className="primary"
              disabled={app.busy}
              onClick={() => {
                update(template, true);
                confirmRebuild(false);
              }}
            >
              Use these rows
            </button>
          </div>
        </Modal>
      )}
      {embassy && (
        <EmbassyReady
          username={embassy.username}
          trip={embassy.trip}
          days={embassy.days}
          provider={provider}
          close={() => setEmbassy(null)}
          apply={(next, count) => {
            setEmbassy(null);
            if (JSON.stringify(days) !== JSON.stringify(embassy.days)) {
              app.error(
                "Your schedule changed while the preview was open. Open Make it embassy-ready again to see the latest rows.",
              );
              return;
            }
            update(next, true);
            app.notice(
              count +
                (count === 1 ? " change applied" : " changes applied") +
                (automatic
                  ? ". Review each day, then tick the review box."
                  : ". Save to keep your edits."),
            );
          }}
        />
      )}
      {bulk && days.length > 0 && (
        <QuickPlans
          days={days}
          close={() => setBulk(false)}
          apply={(next) => {
            update(next, true);
            setBulk(false);
            app.notice(
              automatic
                ? "Activities added to the draft."
                : "Activities added to this draft. Save to keep your edits.",
            );
          }}
        />
      )}
      {(manual || target?.editor === "manual") && (
        <Manual
          key={target?.focus}
          app={app}
          close={() => {
            setManual(false);
            closeGuide();
          }}
        />
      )}
    </div>
  );
}
