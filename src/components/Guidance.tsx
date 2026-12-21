import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { ArrowRight, Undo2 } from "lucide-react";
import { nextStep, nextStepForSection, type Step } from "@/lib/guidance";
import { reopenTasks } from "@/lib/trip";
import { fieldKeys, type Trip } from "@/lib/types";
import type { App, Section } from "./shared";
import styles from "./Guidance.module.css";

type Guide = {
  target: Step | null;
  visit: (step: Step) => void;
  close: () => void;
  saveChange: App["save"];
  preview: (draft: Trip | null) => void;
};
const GuideContext = createContext<Guide | null>(null);
export function useGuide() {
  const guide = useContext(GuideContext);
  if (!guide) throw Error("Guidance must wrap the trip workspace.");
  return guide;
}

export function focusField(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  const details = el.closest("details");
  if (details) details.open = true;
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: "center", inline: "nearest" });
}

// Compare values rather than object identity. A completed server save returns
// a fresh trip and can reorder fields. Never undo over a later edit or export.
function draftKey(t: Trip) {
  return JSON.stringify([
    t.id,
    fieldKeys.map((k) => [t.facts[k], t.origins[k]]),
    t.additionalStays?.map((s) => [
      s.checkIn,
      s.checkOut,
      s.hotel,
      s.contact,
    ]) ?? [],
    t.days.map((d) => [d.date, d.activity, d.contact, d.accommodation]),
    t.hotelExceptions,
    t.activityReview,
    t.reviewed,
    t.filings.length,
    t.lastPrint,
    t.sources.map((s) => s.id),
    t.response,
    t.responseContext,
    t.requestDone,
    t.otherReplies,
    t.requests,
    t.requestHistory,
  ]);
}

export default function Guidance({
  app,
  section,
  started,
  children,
}: {
  app: App;
  section: Section;
  started: boolean;
  children: ReactNode;
}) {
  const { trip } = app;
  const [target, aim] = useState<Step | null>(null);
  const [previousSection, setPrevious] = useState(section);
  if (section !== previousSection) {
    setPrevious(section);
    if (target && target.section !== section) aim(null);
  }
  const [undo, remember] = useState<{ before: Trip; key: string } | null>(null);
  const [local, preview] = useState<Trip | null>(null);
  const step = started
    ? nextStepForSection(
        section === "Schedule" && local ? local : trip,
        section,
        section === "Travelers" ? app.travelerId : undefined,
      )
    : null;
  const tripWide =
    (step?.filingId !== undefined && section !== "Filing") ||
    (section === "Travelers" && step?.personId !== app.travelerId);
  const newlyJoined =
    section === "Documents" &&
    !trip.days.length &&
    !trip.sources.length &&
    !Object.keys(trip.facts).length &&
    // GL-041: while the organizer shares details, the shared panel explains.
    !app.workspace.shared?.[trip.id] &&
    app.workspace.members[trip.id]?.some(
      (m) => !m.owner && m.username === app.workspace.user?.username,
    );
  const canUndo = !local && undo && draftKey(trip) === undo.key;
  function visit(next: Step) {
    window.dispatchEvent(new Event("gateleaf:guidance"));
    if (next.personId) app.selectTraveler(next.personId);
    aim(next);
    if (section !== next.section) app.go(next.section);
  }
  const active = target?.section === section ? target : null;
  // A new object represents a deliberate tap. Do not refocus on every save.
  useEffect(() => {
    if (!active) return;
    focusField(active.focus);
  }, [active]);

  async function saveChange(next: Trip, tab?: Section, message?: string) {
    const updated = reopenTasks(trip, next);
    const changed = draftKey(updated) !== draftKey(trip);
    const upcoming = active?.editor && changed ? nextStep(updated) : null;
    const advance = upcoming && upcoming.focus !== active?.focus;
    if (!(await app.save(next, advance ? upcoming.section : tab, message)))
      return false;
    const sameRequest =
      JSON.stringify([trip.requests, trip.requestHistory]) ===
      JSON.stringify([updated.requests, updated.requestHistory]);
    if (
      changed &&
      sameRequest &&
      (trip.days.length || Object.keys(trip.facts).length)
    )
      remember({ before: trip, key: draftKey(updated) });
    else if (!sameRequest) remember(null);
    if (advance && upcoming.personId) app.selectTraveler(upcoming.personId);
    aim(advance ? upcoming : null);
    return true;
  }
  async function revert() {
    if (!undo || !canUndo) return;
    // Restore only the edited details, never replace people, evidence,
    // submitted snapshots, or the current workspace revision.
    const {
      facts,
      origins,
      additionalStays,
      days,
      hotelExceptions,
      activityReview,
      reviewed,
    } = undo.before;
    if (
      await app.save(
        {
          ...trip,
          facts,
          origins,
          additionalStays,
          days,
          hotelExceptions,
          activityReview,
          reviewed,
        },
        "Checks",
        "Correction undone. Review the restored details.",
      )
    ) {
      remember(null);
      aim(null);
    }
  }
  return (
    <GuideContext.Provider
      value={{
        target: active,
        visit,
        close: () => aim((current) => (current === active ? null : current)),
        saveChange,
        preview,
      }}
    >
      {step && (
        <section
          aria-label="Next step"
          className={
            styles.next + (section === "Schedule" ? " " + styles.taskNext : "")
          }
        >
          <div className="grow">
            <strong className="eyebrow">
              {tripWide ? "Trip-wide reminder" : "Next step"}
            </strong>
            <p>
              {newlyJoined &&
                "This is your private copy. The organizer’s bookings stay in their account. "}
              {step.message}
            </p>
          </div>
          <div className="row wrap">
            {canUndo && (
              <button
                type="button"
                className="link"
                disabled={app.busy}
                onClick={revert}
                data-guide-leave
              >
                <Undo2 />
                Undo correction
              </button>
            )}
            <button
              type="button"
              disabled={app.busy}
              className="primary compact"
              data-guide-leave={
                section !== step.section || step.filingId !== undefined
                  ? ""
                  : undefined
              }
              onClick={() => visit(step)}
            >
              {step.action}
              <ArrowRight />
            </button>
          </div>
        </section>
      )}
      {children}
    </GuideContext.Provider>
  );
}
