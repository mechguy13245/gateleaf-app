import { useState } from "react";
import type { Day } from "@/lib/types";
import { fmt } from "@/lib/trip";
import { conflictingPlan, matchByDate } from "@/lib/schedule-review";
import { Modal, Notice } from "./shared";

export function QuickPlans({
  days,
  close,
  apply,
}: {
  days: Day[];
  close: () => void;
  apply: (days: Day[]) => void;
}) {
  const [input, set] = useState(""),
    [replace, allow] = useState(false);
  const lines = input
    .trimEnd()
    .split(/\r?\n/)
    .map((s) => s.trim());
  const invalid =
    lines.length > days.length || lines.some((s) => s.length > 500);
  const preview = days.map((day, i) => {
    const proposed = lines[i] || "";
    const conflict =
      !!day.activity.trim() && day.activity !== proposed && !!proposed;
    const write =
      !!proposed && proposed !== day.activity && (!conflict || replace);
    const mismatch = conflictingPlan({ ...day, activity: proposed });
    return { day, conflict, proposed, write, mismatch };
  });
  const n = preview.filter((row) => row.write).length;
  const mismatch = preview.some((row) => row.mismatch);
  const matched = mismatch && !invalid ? matchByDate(lines, days) : undefined;
  return (
    <Modal close={close} title="Paste daily plans" wide>
      <p>
        One line per day in schedule order, starting {fmt(days[0].date)}. Leave
        a blank line to skip a date. Check the preview before applying.
      </p>
      <label>
        Daily activities
        <textarea
          rows={6}
          value={input}
          placeholder={
            "Arrive in Tokyo and check in\nVisit Ueno Park\nTravel to Kyoto by train"
          }
          onChange={(e) => {
            set(e.target.value);
            allow(false);
          }}
        />
      </label>
      {invalid && (
        <Notice>
          Use up to {days.length} lines and at most 500 characters on any one
          day.
        </Notice>
      )}
      {mismatch && (
        <Notice>
          <strong>Check the dates in your plans.</strong>{" "}
          {matched ? (
            <>
              Some lines are out of order. Review the matched preview before
              applying.{" "}
              <button
                className="link"
                type="button"
                onClick={() => {
                  set(matched.join("\n"));
                  allow(false);
                }}
              >
                Match written dates
              </button>
            </>
          ) : (
            "Check the highlighted lines. Spell out months, use one plan per day, and put each line on its schedule date."
          )}
        </Notice>
      )}
      {preview.some((p) => p.conflict) && (
        <label className="check">
          <input
            type="checkbox"
            checked={replace}
            onChange={(e) => allow(e.target.checked)}
          />
          Replace existing activities where I supplied a different plan.
        </label>
      )}
      <div className="plans-preview">
        {preview.map(({ day, write, conflict, proposed, mismatch }, i) => (
          <div key={i}>
            <b>{fmt(day.date)}</b>
            <span>
              {mismatch ? (
                <mark>{proposed}</mark>
              ) : write ? (
                proposed
              ) : (
                day.activity || "Unfilled"
              )}
              {mismatch && (
                <small>
                  {" "}
                  · {mismatch.ambiguous ? "Unclear date" : "Different date"}
                </small>
              )}
              {conflict && !write && <small> · Existing plan kept</small>}
            </span>
          </div>
        ))}
      </div>
      <button
        disabled={!n || invalid || mismatch}
        className="primary"
        onClick={() =>
          apply(
            preview.map(({ day, write, proposed }) =>
              write ? { ...day, activity: proposed } : day,
            ),
          )
        }
      >
        Apply {n} {n === 1 ? "activity" : "activities"}
      </button>
    </Modal>
  );
}
