import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { fieldKeys, type Facts } from "@/lib/types";
import { applyEvidence, fmt, labels } from "@/lib/trip";
import { defaultFiling, requestCutoff, requestDateWarning } from "@/lib/filing";
import { factId, alignChangedStays } from "@/lib/guidance";
import { primaryStay, withStays } from "@/lib/stays";
import { reconcileDates } from "@/lib/schedule-review";
import { focusField, useGuide } from "./Guidance";
import { FactInput, groups } from "./FactInput";
import { ChangePreview } from "./ChangePreview";
import { StayEditor } from "./Stays";
import { type App, Modal, Notice } from "./shared";
export function Manual({
  app,
  close,
  onPlan: plan,
  planningPrompt,
}: {
  app: App;
  close: () => void;
  onPlan?: (prompt: string) => void;
  planningPrompt?: string;
}) {
  const { trip } = app;
  const onPlan = plan ?? app.plan;
  const prompt =
    planningPrompt ?? (trip.intake?.notes || trip.planning?.prompt || "");
  const [facts, setFacts] = useState<Facts>(trip.facts);
  const [initialStays] = useState(() => [
    primaryStay(trip.facts, trip.origins),
    ...(trip.additionalStays ?? []),
  ]);
  const [stays, setStays] = useState(initialStays);
  const [trim, setTrim] = useState(false);
  function dismiss() {
    if (app.busy) return;
    const dirty =
      fieldKeys.some((k) => (trip.facts[k] || "") !== (facts[k] || "")) ||
      JSON.stringify(initialStays) !== JSON.stringify(stays);
    if (
      !dirty ||
      window.confirm("Discard these changes to your travel details?")
    )
      close();
  }
  const [error, setErr] = useState("");
  const guide = useGuide();
  const [replace, setReplace] = useState(false);
  const requestChanged = (["request", "deadline"] as const).some(
    (k) => (facts[k]?.trim() || "") !== (trip.facts[k] || ""),
  );
  const conflict = requestChanged
    ? requestDateWarning(facts.request ?? "", facts.deadline ?? "")
    : "";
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
      requestChanged
        ? {
            mode: "update",
            filingId: trip.requests?.[0]?.filingId ?? defaultFiling(trip),
            cutoff: requestCutoff(facts.request ?? ""),
          }
        : undefined,
    );
  }
  const proposed = preview();
  const aligned = alignChangedStays(trip, proposed);
  const adjusted = replace && aligned ? aligned : proposed;
  const update =
    trip.facts.arrival !== facts.arrival ||
    trip.facts.returnDate !== facts.returnDate
      ? reconcileDates(adjusted)
      : undefined;
  const draft = trim && update ? { ...adjusted, days: update.days } : adjusted;
  const noDetails =
    !Object.keys(draft.facts).length &&
    !Object.keys(trip.facts).length &&
    !trip.days.length;
  async function submit() {
    if (conflict) {
      focusField(factId("deadline"));
      return;
    }
    if (requestChanged && facts.deadline && !facts.request?.trim()) {
      setErr("Add the document request with its deadline.");
      return;
    }
    if (noDetails) {
      if (onPlan) {
        onPlan(prompt);
        close();
        return;
      }
      setErr(
        "No travel details to check yet. Leave unknown dates blank and return when you know a detail.",
      );
      return;
    }
    if (draft.days.length > 100) {
      setErr(
        "This change would leave more than 100 days. Review your existing rows in Schedule first.",
      );
      return;
    }
    if (await guide.saveChange(draft, "Checks")) close();
    else
      setErr(
        "Couldn’t save these details. Your edits are still here. Try Check details again.",
      );
  }
  return (
    <Modal title="Travel details" close={dismiss} wide>
      <p>
        Use local calendar dates from your documents. Leave unknown fields
        blank.
      </p>
      {noDetails && onPlan && (
        <Notice>
          Don’t know your dates or hotel yet? Choose Plan without dates below to
          start a suggested itinerary. Your original request will come with you;
          no bookings are needed.
        </Notice>
      )}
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
                  setErr("");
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
                    setErr("");
                    setReplace(false);
                    if (k === "arrival" || k === "returnDate") setTrim(false);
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
            {keys.includes("request") && (
              <p className="fine">
                For a different request or traveler, start a new request in
                Filing.
              </p>
            )}
            {grid}
            {keys.includes("request") && conflict && (
              <Notice>{conflict}</Notice>
            )}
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
      {update && (
        <Notice>
          <label className="check">
            <input
              type="checkbox"
              checked={trim}
              onChange={(e) => setTrim(e.target.checked)}
            />
            Update schedule to match my travel dates
          </label>
          <p>
            Keep activities on matching days. Check the following rows before
            removing them from the draft.
          </p>
          {update.removed.map((row, i) => (
            <p key={i}>
              <b>{fmt(row.date)}</b> · {row.activity || "No plan entered"}
            </p>
          ))}
          {!trim && (
            <p>Leaving this unchecked keeps all rows for manual review.</p>
          )}
        </Notice>
      )}
      <ChangePreview trip={trip} days={draft.days} />
      <div className="modal-actions">
        {error && (
          <div role="alert">
            <Notice>{error}</Notice>
          </div>
        )}
        <button disabled={app.busy} onClick={submit} className="primary">
          {noDetails && onPlan ? "Plan without dates" : "Check details"}{" "}
          <ArrowRight />
        </button>
      </div>
    </Modal>
  );
}
