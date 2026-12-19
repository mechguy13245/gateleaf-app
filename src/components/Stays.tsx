import { factId } from "@/lib/guidance";
import { Plus, MapPin, Trash2 } from "lucide-react";
import {
  type Facts,
  type Source,
  type Stay,
  type Trip,
  stayKeys,
} from "@/lib/types";
import { isDate, fmt, labels } from "@/lib/trip";
import { primaryStay, staysFor, staySummary, hasStay } from "@/lib/stays";
import { incompleteContact } from "@/lib/schedule-review";
import styles from "./Stays.module.css";

function SourceNotes({ stay, sources }: { stay: Stay; sources: Source[] }) {
  const matches = sources.filter((source) =>
    Object.values(stay.origins).includes(source.id),
  );
  if (!matches.length) return null;
  return (
    <details className={styles.source}>
      <summary>{matches.map((m) => m.name).join(", ")}</summary>
      {matches.map((s) =>
        s.fields
          // One source can list several stays: show only this stay's excerpts.
          .filter((f) => {
            const key = f.key as keyof Stay["origins"];
            return stay.origins[key] === s.id && stay[key] === f.value;
          })
          .map((f, i) => (
            <p key={s.id + i}>
              {s.name} · p. {f.page} · {f.evidence}
            </p>
          )),
      )}
    </details>
  );
}
export function StayEditor({
  manual = false,
  items,
  set,
  facts,
  sources,
}: {
  manual?: boolean;
  items: Stay[];
  set: (stays: Stay[]) => void;
  facts: Facts;
  sources: Source[];
}) {
  const { nights, covered, conflicts, gaps } = staySummary(items, facts);
  const next = items.at(-1);
  return (
    <div className="stack small">
      <p className="fine">
        Add each place separately, including a change of hotels on the same day.
        Use local check-in and checkout dates.
      </p>
      {items.map((stay, i) => (
        <div className={styles.stay} key={i}>
          <div className="row split">
            <b>Stay {i + 1}</b>
            <button
              type="button"
              className="icon"
              aria-label={"Remove stay " + (i + 1)}
              onClick={() => set(items.filter((_, j) => j !== i))}
            >
              <Trash2 />
            </button>
          </div>
          <SourceNotes stay={stay} sources={sources} />
          <div className="grid2">
            {stayKeys.map((k) => {
              const source = sources.find((s) => s.id === stay.origins[k]);
              const field = source?.fields.find(
                (f) => f.key === k && f.value === stay[k],
              );
              return (
                <label key={k}>
                  {labels[k]}
                  <input
                    id={manual ? factId(k, i) : undefined}
                    type={isDate(k) ? "date" : "text"}
                    aria-label={labels[k] + (i ? " " + (i + 1) : "")}
                    value={stay[k]}
                    aria-invalid={
                      k === "contact" && incompleteContact(stay.contact)
                        ? true
                        : undefined
                    }
                    maxLength={500}
                    placeholder={
                      k === "hotel"
                        ? "Property name and city"
                        : k === "contact"
                          ? "Phone or email"
                          : undefined
                    }
                    onChange={(e) => {
                      const val = e.currentTarget.value;
                      set(
                        items.map((s, j) =>
                          j === i
                            ? {
                                ...s,
                                [k]: val,
                                origins: { ...s.origins, [k]: "manual" },
                              }
                            : s,
                        ),
                      );
                    }}
                  />
                  {k === "contact" && incompleteContact(stay.contact) && (
                    <small className={styles.quote}>
                      This looks incomplete. Check the full number or email
                      before export.
                    </small>
                  )}
                  {field?.evidence && source && (
                    <small className={styles.quote}>
                      “{field.evidence}”
                      <span>
                        {source.name} · p. {field.page} ·{" "}
                        {source.textPages?.includes(field.page)
                          ? "Matched to text"
                          : "Check original"}
                      </span>
                    </small>
                  )}
                </label>
              );
            })}
          </div>
        </div>
      ))}
      <button
        type="button"
        className="link"
        disabled={items.length >= 30}
        onClick={() =>
          set([
            ...items,
            primaryStay({ checkIn: next?.checkOut || facts.arrival }),
          ])
        }
      >
        <Plus />
        {items.length ? "Add another stay" : "Add stay"}
      </button>
      {nights.length > 0 && items.some(hasStay) && (
        <div className={styles.coverage}>
          <b>
            {covered} of {nights.length} nights with one stay
          </b>
          {gaps.length > 0 && (
            <p>Missing stay · {gaps.map((n) => fmt(n.date)).join(", ")}</p>
          )}
          {conflicts.length > 0 && (
            <p>
              Overlapping stays · {conflicts.map((n) => fmt(n.date)).join(", ")}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
export function StayList({ trip }: { trip: Trip }) {
  const list = staysFor(trip);
  if (!list.length) return null;
  return (
    <div className="stack small">
      {list.map((s, i) => (
        <div key={i} className={styles.item}>
          <div className="row">
            <MapPin />
            <strong>{s.hotel || "Stay " + (i + 1)}</strong>
          </div>
          <small>
            {fmt(s.checkIn)} → {fmt(s.checkOut)}
          </small>
          {s.contact && <small>{s.contact}</small>}
          <SourceNotes stay={s} sources={trip.sources} />
        </div>
      ))}
    </div>
  );
}
