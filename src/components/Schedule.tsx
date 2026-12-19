import { useState, useEffect } from "react";
import {
  ArrowRight,
  Download,
  FileDown,
  Printer,
  Trash2,
  Plus,
  RotateCcw,
} from "lucide-react";
import type { Day } from "@/lib/types";
import { type App, download, Notice, PanelTitle } from "./shared";
import { daysComplete, findings, pageDiff, sources } from "@/lib/rules";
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
          ".bar button,.tabs button,.tripHead button,footer button",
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
  const [manual, setManual] = useState(false);
  const [days, setDays] = useState<Day[]>(trip.days);
  const [checked, check] = useState(trip.reviewed);
  const [loading, setLoading] = useState("");
  const dirty =
    JSON.stringify(days) !== JSON.stringify(trip.days) ||
    checked !== trip.reviewed;
  useDirty(dirty);
  const issues = findings({ ...trip, days }).filter((f) => f.level === "issue");
  const ready =
    daysComplete(days) &&
    !issues.length &&
    !!trip.facts.arrival &&
    !!trip.facts.returnDate;
  const draft = !(ready && checked);
  function update(next: Day[]) {
    setDays(next);
    check(false);
  }
  function edit(index: number, key: keyof Day, value: string) {
    update(days.map((d, i) => (i === index ? { ...d, [key]: value } : d)));
  }
  async function save() {
    return app.save(
      { ...trip, days, reviewed: !draft },
      undefined,
      "Schedule saved",
    );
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
  const template = makeDays(trip.facts, days, true);
  return (
    <div className="stack">
      <section className="card pad stack">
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
          Complete your plans in local time. Missing activities stay blank until
          you enter them.
        </PanelTitle>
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
            {template.length > 0 && (
              <button
                className="link"
                onClick={() => {
                  if (
                    !days.length ||
                    confirm(
                      "Rebuild the dates and accommodation from confirmed documents? This removes out-of-range days. Activities on matching dates are kept.",
                    )
                  )
                    update(template);
                }}
              >
                <RotateCcw />
                Use confirmed dates &amp; stay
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
                  const source =
                    trip.sources.find((s) =>
                      s.days.some(
                        (r) => r.date === d.date && d[k] && r[k] === d[k],
                      ),
                    ) ??
                    (booking && d[k] && d[k] === trip.facts[booking]
                      ? trip.sources.find((s) => s.id === trip.origins[booking])
                      : undefined);
                  return (
                    <label key={k}>
                      <span className="mobileOnly">{heading}</span>
                      {k === "date" ? (
                        <input
                          aria-label={"Date " + (i + 1)}
                          value={d.date}
                          type="date"
                          onChange={(e) => edit(i, k, e.target.value)}
                        />
                      ) : (
                        <textarea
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
                  onClick={() => update(days.filter((_, idx) => i !== idx))}
                >
                  <Trash2 />
                </button>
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
            <button
              className="border-btn"
              disabled={app.busy || !!loading || !days.length}
              onClick={save}
            >
              Save schedule
            </button>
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
        <section className="card pad stack">
          <PanelTitle title="Review & export">
            Downloads include the schedule only. Recording a submission is a
            separate step in Filing.
          </PanelTitle>
          <Changes before={trip.lastPrint} after={days} />
          {ready ? (
            <label className="check">
              <input
                type="checkbox"
                checked={checked}
                onChange={(e) => check(e.target.checked)}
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
      {manual && <Manual app={app} close={() => setManual(false)} />}
    </div>
  );
}
