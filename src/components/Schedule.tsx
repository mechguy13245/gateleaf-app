import { ChangePreview } from "./ChangePreview";
import { focusField, useGuide } from "./Guidance";
import { QuickPlans } from "./QuickPlans";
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
} from "lucide-react";
import type { Day } from "@/lib/types";
import { type App, download, Modal, Notice, PanelTitle } from "./shared";
import {
  bookingContactForReview,
  daysComplete,
  findings,
  pageDiff,
  sources,
  missing,
  validDate,
} from "@/lib/rules";
import { fmt, makeDays } from "@/lib/trip";
import { Manual } from "./Documents";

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
  const { preview } = useGuide();
  useEffect(() => () => preview(null), [preview]);
  const [localDays, setDays] = useState<Day[]>(trip.days);
  const [localChecked, check] = useState(trip.reviewed);
  const [rebuild, confirmRebuild] = useState(false);
  const [undo, remember] = useState<Day[] | null>(null);
  const days = automatic ? trip.days : localDays;
  const checked = automatic ? trip.reviewed : localChecked;
  const [loading, setLoading] = useState("");
  const dirty =
    JSON.stringify(days) !== JSON.stringify(trip.days) ||
    checked !== trip.reviewed;
  useDirty(dirty);
  const checks = findings({ ...trip, days });
  const issues = checks.filter((f) => f.level === "issue");
  const exitWarning = checks.find((f) => f.id === "row-departure");
  const places = staysFor(trip);
  const contacts = days.map((d) =>
    bookingContactForReview(d, places, trip.facts.returnDate),
  );
  const ready =
    daysComplete(days) &&
    !issues.length &&
    !!trip.facts.arrival &&
    !!trip.facts.returnDate;
  const draft = !(ready && checked);
  function update(next: Day[], reversible = false) {
    remember(reversible ? days : null);
    if (automatic) app.autosave({ ...trip, days: next, reviewed: false });
    else {
      setDays(next);
      check(false);
      preview({ ...trip, days: next, reviewed: false });
    }
  }
  function review(value: boolean) {
    remember(null);
    if (automatic) app.autosave({ ...trip, reviewed: value });
    else {
      check(value);
      preview({ ...trip, days, reviewed: value });
    }
  }
  function edit(index: number, key: keyof Day, value: string) {
    update(days.map((d, i) => (i === index ? { ...d, [key]: value } : d)));
  }
  async function save() {
    const saved = await app.save(
      { ...trip, days, reviewed: !draft },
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
    try {
      const lib = await import("@/lib/export");
      const bytes =
        type === "pdf"
          ? await lib.schedulePDF(days, draft)
          : await lib.scheduleDocx(days, draft);
      if (
        !(await app.save(
          {
            ...trip,
            days,
            reviewed: !draft,
            ...(type === "pdf" && !draft ? { lastPrint: days } : {}),
          },
          undefined,
          "Saved and prepared " + type.toUpperCase(),
        ))
      )
        return;
      preview(null);
      download(
        "Gateleaf-Schedule" + (draft ? "-Draft" : "") + "." + type,
        bytes,
      );
    } catch (e) {
      app.error(
        e instanceof Error ? e.message : "Couldn’t download. Try again.",
      );
    } finally {
      setLoading("");
    }
  }
  const incomplete = days.flatMap((day, i) => {
    const fields = validDate(day.date)
      ? missing(day, i === days.length - 1)
      : ["date"];
    return fields.length ? [{ i, field: fields[0] }] : [];
  });
  const focusIncomplete = () => {
    const first = incomplete[0];
    if (!first) return;
    focusField("schedule-" + first.field + "-" + first.i);
  };
  const template = makeDays(trip.facts, days, true, trip.additionalStays);
  return (
    <div className="stack">
      <section className="card pad stack" inert={app.busy || !!loading}>
        <PanelTitle
          title="Schedule of Stay"
          action={
            <a
              className="link"
              target="_blank"
              rel="noreferrer"
              href={sources.schedule}
            >
              Official template ↗
            </a>
          }
        >
          Use your real plans, such as a neighborhood visit or a train journey.
          The overnight stay belongs on the day you check in. Leave the last
          night blank if you leave Japan that day.
        </PanelTitle>
        {exitWarning && (
          <Notice>
            {exitWarning.title}. {exitWarning.detail}
          </Notice>
        )}
        {!!issues.length && (
          <Notice>
            {issues[0].title}.{" "}
            <button
              className="link"
              onClick={() => {
                if (!dirty || confirm("Leave without saving your edits?"))
                  app.go("Checks");
              }}
            >
              Review checks
            </button>
          </Notice>
        )}
        <div className="row split wrap">
          <div className="row wrap">
            {days.length > 1 && (
              <button className="link" onClick={() => setBulk(true)}>
                <ClipboardPaste />
                Paste daily plans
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
              <button className="link" onClick={() => setManual(true)}>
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
              <b>
                {days.length - incomplete.length} of {days.length} days filled
              </b>
              {incomplete.length > 0 ? (
                <button className="link" onClick={focusIncomplete}>
                  Go to missing field
                </button>
              ) : (
                <button
                  className="link"
                  onClick={() =>
                    document
                      .getElementById("export")
                      ?.scrollIntoView({ block: "start" })
                  }
                >
                  Jump to export
                </button>
              )}
              <button
                className="border-btn"
                onClick={save}
                disabled={app.busy || !!loading || !days.length}
              >
                Save schedule
              </button>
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
            Add your dates under Documents to start a daily schedule. You can
            also add rows here.
          </Notice>
        )}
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
          <PanelTitle title="Review & export">
            Downloads include the schedule only. Recording a submission is a
            separate step in Filing.
          </PanelTitle>
          <Changes before={trip.lastPrint} after={days} />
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
            {!!trip.lastPrint.length && (
              <span className="fine row">
                <Download />
                Reviewed PDF saved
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
        </Modal>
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
      {manual && <Manual app={app} close={() => setManual(false)} />}
    </div>
  );
}
