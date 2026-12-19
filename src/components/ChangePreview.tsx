import { changedFields } from "@/lib/filing";
import { pageDiff } from "@/lib/rules";
import { fmt } from "@/lib/trip";
import type { Day, Trip } from "@/lib/types";

export function ChangePreview({ trip, days }: { trip: Trip; days: Day[] }) {
  if (!trip.days.length) return null;
  const changes = changedFields(trip.days, days);
  if (!changes.length) return null;
  const dates = [...new Set(changes.map((c) => c.date))];
  const diff = trip.lastPrint.length ? pageDiff(trip.lastPrint, days) : null;
  const affected = trip.filings.filter((copy) =>
    copy.days.some((row) => dates.includes(row.date)),
  );
  return (
    <section className="subtle stack small" aria-label="Change preview">
      <b>
        Schedule changes on {dates.length} {dates.length === 1 ? "day" : "days"}
      </b>
      <details>
        <summary>Compare the affected rows</summary>
        <div className="plans-preview">
          {changes.map((change, i) => (
            <div key={i}>
              <strong>
                {fmt(change.date)} · {change.field}
              </strong>
              <span>
                {change.before} → {change.after}
              </span>
            </div>
          ))}
        </div>
      </details>
      {diff && !!diff.pages.length && (
        <p>
          {diff.all
            ? "Review the new schedule before reprinting it in full."
            : "Check your last PDF against the new version on " +
              (diff.pages.length === 1 ? "page " : "pages ") +
              diff.pages.join(", ") +
              "."}
        </p>
      )}
      {!!affected.length && (
        <p>
          Copies you already submitted won’t change. Compare them in After VFS
          for{" "}
          {Array.from(new Set(affected.map((copy) => copy.name))).join(", ")}.
        </p>
      )}
      {trip.people.some((p) => p.checked.includes("schedule")) && (
        <p>Check the schedule again on your personal list after saving.</p>
      )}
      {trip.response || trip.otherReplies?.length ? (
        <p>Review any follow-up drafts again before using them.</p>
      ) : null}
    </section>
  );
}
