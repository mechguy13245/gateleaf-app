import { useGuide } from "./Guidance";
import {
  activeWarnings,
  fieldForWarning,
  sourceLabel,
} from "@/lib/evidence-review";
import { factId, stepForFinding } from "@/lib/guidance";
import { ChangePreview } from "./ChangePreview";
import { StayList } from "./Stays";
import { useState } from "react";
import {
  Check,
  TriangleAlert,
  ArrowRight,
  PenLine,
  MessageCircleQuestion,
} from "lucide-react";
import { type Finding, findings, validDate, describesExit } from "@/lib/rules";
import { fmt, labels, makeDays } from "@/lib/trip";
import type { FieldKey } from "@/lib/types";
import { type App, Modal, Notice, PanelTitle } from "./shared";
import { FactsList } from "./Documents";
import { Manual } from "./Manual";
const align: Record<string, FieldKey> = {
  draftArrival: "arrival",
  draftReturn: "returnDate",
  draftHotel: "hotel",
};
function Correction({
  app,
  issue,
  close,
}: {
  app: App;
  issue: Finding;
  close: () => void;
}) {
  const { trip } = app;
  const guide = useGuide();
  const key = issue.id as FieldKey;
  const source = align[key],
    value = trip.facts[source]!;
  const facts = { ...trip.facts, [key]: value };
  const [days, setDays] = useState(() =>
    makeDays(facts, trip.days, key === "draftHotel", trip.additionalStays),
  );
  const changed = days.filter(
    (d) => d.date === trip.facts[key] || d.date === value,
  );
  const earlier =
    key === "draftReturn"
      ? days.find(
          (d) =>
            d.date === trip.facts.draftReturn &&
            d.date < value &&
            describesExit(d.activity),
        )
      : undefined;
  const removed = trip.days.filter((d) => !days.some((n) => n.date === d.date));
  return (
    <Modal title="Preview the correction" close={close}>
      <p id="correction-start" tabIndex={-1}>
        Change {labels[key].toLowerCase()} from <b>{fmt(trip.facts[key])}</b> to{" "}
        <b>{fmt(value)}</b>. Copies you already printed won’t change.
      </p>
      {removed.length > 0 && (
        <Notice>
          This removes rows outside the confirmed stay from the new draft. Check{" "}
          {removed.map((d) => fmt(d.date)).join(", ")}.
        </Notice>
      )}
      {earlier && (
        <Notice>
          The activity on {fmt(earlier.date)} still mentions departure. Check
          both days before applying this change.
          {!days.find((d) => d.date === value)?.activity.trim() && (
            <button
              className="link"
              onClick={() =>
                setDays(
                  days.map((d) =>
                    d === earlier
                      ? { ...d, activity: "" }
                      : d.date === value
                        ? { ...d, activity: earlier.activity }
                        : d,
                  ),
                )
              }
            >
              Move departure plan to {fmt(value)}
            </button>
          )}
        </Notice>
      )}
      {key === "draftHotel" ? (
        <p>
          Replace the overnight stay and contact fields with the confirmed
          booking for covered nights. Check any uncovered nights in the editor.
        </p>
      ) : (
        changed.map((d) => (
          <label key={d.date}>
            Activity on {fmt(d.date)}
            <textarea
              maxLength={500}
              placeholder="Add your actual plans"
              value={d.activity}
              onChange={(e) =>
                setDays(
                  days.map((row) =>
                    row.date === d.date
                      ? { ...row, activity: e.target.value }
                      : row,
                  ),
                )
              }
            />
          </label>
        ))
      )}
      <ChangePreview trip={trip} days={days} />
      <button
        className="primary"
        disabled={app.busy}
        onClick={async () => {
          if (
            await guide.saveChange(
              {
                ...trip,
                facts,
                days,
                origins: { ...trip.origins, [key]: "manual" },
                reviewed: false,
              },
              "Schedule",
              "Draft corrected. Review the schedule before printing.",
            )
          )
            close();
        }}
      >
        Apply to draft <ArrowRight />
      </button>
    </Modal>
  );
}
export default function Checks({ app }: { app: App }) {
  const { trip } = app;
  const guide = useGuide();
  const list = findings(trip);
  const [manual, setManual] = useState(false),
    [correction, setCorrection] = useState<Finding | null>(null);
  const guided = guide.target;
  const editing = guided?.editor === "correction" ? guided.finding : correction;
  const concerns = list.filter((f) => f.level !== "match").length;
  const canAlign =
    validDate(trip.facts.arrival) &&
    validDate(trip.facts.returnDate) &&
    makeDays(trip.facts).length > 0;
  return (
    <div className="columns">
      <div className="stack">
        <section className="card pad stack">
          <PanelTitle
            title={
              concerns
                ? concerns === 1
                  ? "One item to review"
                  : concerns + " items to review"
                : trip.sources.some((s) => activeWarnings(trip, s).length)
                  ? "Check the source notes"
                  : "Your details agree"
            }
          >
            These checks compare the information you provided. They don’t
            determine visa eligibility.
          </PanelTitle>
          {trip.sources.flatMap((s) =>
            activeWarnings(trip, s).map((w, i) => {
              const field = fieldForWarning(w);
              return (
                <Notice key={s.id + i}>
                  <b>{sourceLabel(s, trip.sources)}</b> · {w}{" "}
                  {field && (
                    <button
                      className="link"
                      onClick={() =>
                        guide.visit({
                          section: "Checks",
                          editor: "manual",
                          focus: factId(field),
                          action: "Check " + labels[field],
                          message: w,
                        })
                      }
                    >
                      Check {labels[field].toLowerCase()}
                    </button>
                  )}
                </Notice>
              );
            }),
          )}
          {list.map((f) => {
            const step = f.level !== "match" ? stepForFinding(trip, f) : null;
            const good = f.level === "match",
              Icon = good
                ? Check
                : f.level === "issue"
                  ? TriangleAlert
                  : MessageCircleQuestion;
            return (
              <div className={"finding " + f.level} key={f.id}>
                <div className="row">
                  <Icon />
                  <h3>{f.title}</h3>
                </div>
                <p>{f.detail}</p>
                {f.keys.some((k) => trip.facts[k]) && (
                  <details className="proof" open={f.level === "issue"}>
                    <summary>Source details</summary>
                    <FactsList trip={trip} keys={f.keys} />
                    {f.id === "stay" && !!trip.additionalStays?.length && (
                      <StayList trip={trip} />
                    )}
                  </details>
                )}
                {step && (
                  <div className="row wrap">
                    {align[f.id] && canAlign && (
                      <button
                        className="primary compact"
                        onClick={() => setCorrection(f)}
                      >
                        Review correction
                      </button>
                    )}
                    {step.section === "Schedule" ? (
                      <button
                        className="link"
                        onClick={() => guide.visit(step)}
                      >
                        Edit schedule <ArrowRight />
                      </button>
                    ) : (
                      <button
                        className="link"
                        onClick={() =>
                          guide.visit(
                            step.editor === "correction"
                              ? {
                                  ...step,
                                  editor: "manual",
                                  focus: "details-" + f.id + "-0",
                                }
                              : step,
                          )
                        }
                      >
                        Edit details
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          <button className="primary" onClick={() => app.go("Schedule")}>
            Open schedule <ArrowRight />
          </button>
        </section>
      </div>
      <aside className="stack">
        <section className="card pad stack">
          <PanelTitle
            title="Travel dates"
            action={
              <button className="link" onClick={() => setManual(true)}>
                <PenLine />
                Edit
              </button>
            }
          />
          <FactsList
            trip={trip}
            keys={["departure", "arrival", "returnDate"]}
          />
          <StayList trip={trip} />
          <button className="link" onClick={() => setManual(true)}>
            Edit stays
          </button>
          <button className="border-btn" onClick={() => app.go("Documents")}>
            Add documents
          </button>
        </section>
        {trip.filings.length > 0 && (
          <Notice>
            Editing your draft won’t change the {trip.filings.length}{" "}
            {trip.filings.length === 1 ? "copy" : "copies"} you already
            submitted.{" "}
            <button className="link" onClick={() => app.go("Filing")}>
              Open After VFS
            </button>
          </Notice>
        )}
      </aside>
      {(manual || guided?.editor === "manual") && (
        <Manual
          key={guided?.focus}
          app={app}
          close={() => {
            setManual(false);
            guide.close();
          }}
        />
      )}
      {editing && (
        <Correction
          app={app}
          key={editing.id}
          issue={editing}
          close={() => {
            setCorrection(null);
            guide.close();
          }}
        />
      )}
    </div>
  );
}
