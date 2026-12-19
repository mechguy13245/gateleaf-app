import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, Download, MapPinned } from "lucide-react";
import {
  planningBriefSchema,
  planningPlanSchema,
  missingPlanningContext,
} from "@/lib/planning";
import {
  planText,
  refinePrompt,
  applyPlanningDays,
} from "@/lib/planning-draft";
import { privateDraft } from "@/lib/draft-privacy";
import { download, type App } from "./shared";
import PlanningQuestions from "./PlanningQuestions";
import { completeDateDuration } from "@/lib/planning-dates";
import PlanningProgress from "./PlanningProgress";
import { resetPlanStream, sendPlanRequest } from "./usePlanStream";

type PlanningPhase = "brief" | "plan" | "refine";
import styles from "./Planner.module.css";

export default function Planner({
  app,
  storageAvailable,
}: {
  app: App;
  storageAvailable: boolean;
}) {
  const planning = app.trip.planning ?? { prompt: "" };
  const [phase, setPhase] = useState<PlanningPhase | null>(null);
  const working = phase !== null;
  const [retryPhase, setRetryPhase] = useState<PlanningPhase>("brief");
  const [problem, setProblem] = useState("");
  const [arrival, setArrival] = useState("");
  const [conversionError, setConversionError] = useState("");
  const [editing, setEditing] = useState<number | null>(null);
  const [dayText, setDayText] = useState("");
  const [dayError, setDayError] = useState("");
  const [provider, setProvider] = useState("the configured AI provider");
  const controller = useRef<AbortController | null>(null);
  const latest = useRef(app);
  useEffect(() => {
    latest.current = app;
  });
  useEffect(() => {
    if (app.busy) controller.current?.abort();
  }, [app.busy]);
  useEffect(() => {
    const request = new AbortController();
    void fetch("/api/plan", { signal: request.signal })
      .then((r) => r.json())
      .then((info) => {
        if (typeof info.provider === "string")
          setProvider(
            info.provider === "bedrock"
              ? "Amazon Bedrock"
              : info.provider === "anthropic"
                ? "Anthropic"
                : "the configured AI provider",
          );
      })
      .catch(() => {});
    return () => {
      request.abort();
      controller.current?.abort();
    };
  }, []);
  function change(next: Partial<NonNullable<App["trip"]["planning"]>>) {
    app.autosave({ ...app.trip, planning: { ...planning, ...next } });
  }
  async function plan(action: PlanningPhase, event?: FormEvent) {
    event?.preventDefault();
    if (controller.current || app.busy) return;
    setRetryPhase(action);
    if (editing !== null) {
      setProblem(
        "Finish or cancel your day edit before asking for a new plan.",
      );
      return;
    }
    const refine = action === "refine";
    const prompt = refine
      ? refinePrompt(planning.prompt, planning.refinement ?? "")
      : planning.prompt.trim();
    const inputTrip = {
      ...app.trip,
      intake: undefined,
      planning: action === "brief" ? { prompt } : { ...planning, prompt },
    };
    if (privateDraft(inputTrip)) {
      setProblem(
        "Remove passport numbers, personal identifiers and financial records before planning. This text stays in the current page and isn’t saved or sent to AI.",
      );
      return;
    }
    if (prompt.length < 3) {
      setProblem(
        "Tell us a little about the trip you want — ‘Japan’ is enough to begin.",
      );
      return;
    }
    if (prompt.length > 6000) {
      setProblem(
        "Your request and answers are too long. Shorten them to 6,000 characters in total.",
      );
      return;
    }
    if (
      action === "brief" &&
      planning.context &&
      planning.briefFrom === prompt
    ) {
      setProblem("");
      change({ collecting: true });
      return;
    }
    if (action === "plan" && missingPlanningContext(planning.context).length) {
      setProblem(
        "Tell us when, how long and who you’re travelling with first. Flexible or not sure yet is fine.",
      );
      return;
    }
    const request = new AbortController();
    // Re-extract only refinements made since the reviewed brief. Older prompt
    // wording must not replace a choice the traveler corrected in that review.
    const extractionPrompt =
      action === "brief" &&
      planning.context &&
      planning.briefFrom &&
      // Either refinement format: with or without the older answers label.
      prompt.startsWith(`${planning.briefFrom}\n\n`)
        ? `Japan trip changes:\n${prompt.slice(planning.briefFrom.length).trim()}`
        : prompt;
    controller.current = request;
    setPhase(action);
    setProblem("");
    const tripId = app.trip.id;
    const owner = app.workspace.user?.username;
    const isCurrent = () =>
      latest.current.trip.id === tripId &&
      latest.current.workspace.user?.username === owner;
    try {
      // Plans stream day by day when the server can; the result has the
      // same shape either way. Stop and stale checks below still apply.
      const { ok, result } = await sendPlanRequest(
        {
          mode: action === "brief" ? "brief" : "plan",
          prompt: action === "brief" ? extractionPrompt : prompt,
          ...(action !== "brief" && planning.context
            ? { context: planning.context }
            : {}),
          ...(refine && planning.plan ? { previousPlan: planning.plan } : {}),
        },
        AbortSignal.any([
          request.signal,
          AbortSignal.timeout(action === "brief" ? 35000 : 95000),
        ]),
      );
      if (!ok)
        throw Error(
          typeof result?.error === "string"
            ? result.error
            : "The planner hit a snag and couldn’t finish. Your request and choices are still here — try again.",
        );
      if (request.signal.aborted || !isCurrent()) return;
      const current = latest.current;
      if (action === "brief") {
        const parsed = planningBriefSchema.safeParse(result?.brief);
        if (!parsed.success)
          throw Error(
            "We couldn’t read your trip details. Your request is still here — try again.",
          );
        current.autosave({
          ...current.trip,
          planning: {
            ...current.trip.planning,
            prompt,
            context: completeDateDuration({
              ...parsed.data.context,
              ...current.trip.planning?.context,
              ...Object.fromEntries(
                Object.entries(parsed.data.context).filter(
                  ([, value]) => value,
                ),
              ),
            }),
            briefFrom: prompt,
            collecting: true,
          },
        });
      } else {
        const parsed = planningPlanSchema.safeParse(result?.plan);
        if (!parsed.success)
          throw Error(
            "The plan was incomplete. Your request and choices are still here — try again.",
          );
        current.autosave({
          ...current.trip,
          title:
            current.trip.title === "Japan"
              ? parsed.data.title
              : current.trip.title,
          planning: {
            ...current.trip.planning,
            prompt,
            refinement: "",
            plan: parsed.data,
            generatedFrom: prompt,
            briefFrom: refine ? planning.briefFrom : prompt,
            collecting: false,
          },
        });
        setEditing(null);
        setDayText("");
        setDayError("");
        requestAnimationFrame(() => {
          const result = document.getElementById("plan-result-title");
          result?.focus({ preventScroll: true });
          result?.scrollIntoView({ block: "start", behavior: "smooth" });
        });
      }
    } catch (error) {
      if (!isCurrent()) return;
      if (request.signal.aborted)
        setProblem(
          "Planning stopped. Your request and choices are still here; try again whenever you’re ready.",
        );
      else
        setProblem(
          error instanceof Error &&
            error.name !== "TimeoutError" &&
            error.name !== "TypeError"
            ? error.message
            : "The planner couldn’t connect or took too long. Your request and choices are still here. Try again.",
        );
    } finally {
      if (controller.current === request) {
        controller.current = null;
        resetPlanStream();
        setPhase(null);
      }
    }
  }
  const outline = planning.plan;
  return (
    <section className={styles.planner} aria-label="Plan your Japan trip">
      <div className={styles.heading}>
        <span className="eyebrow">
          <MapPinned size={16} /> Start with an idea
        </span>
        <h1>
          {outline
            ? "Your Japan trip, taking shape."
            : "Let’s plan your Japan trip."}
        </h1>
        <p>
          Start with an idea. We’ll ask about any missing details before
          building your plan. Flexible dates are welcome; no bookings or uploads
          needed.
        </p>
      </div>
      {working ? (
        <p className={styles.request}>
          <strong>Your idea</strong>
          {planning.prompt}
        </p>
      ) : planning.collecting &&
        planning.context &&
        planning.briefFrom === planning.prompt.trim() ? (
        <div className={styles.brief}>
          <p className={styles.request}>
            <strong>Your idea</strong>
            {planning.prompt}
          </p>
          {!working && (
            <PlanningQuestions
              key={planning.briefFrom}
              context={planning.context}
              onChange={(context) => {
                setProblem("");
                change({ context });
              }}
              onSubmit={() => void plan("plan")}
              onBack={() => {
                setProblem("");
                change({ collecting: false });
              }}
              disabled={app.busy}
            />
          )}
        </div>
      ) : (
        <form
          onSubmit={(event) => void plan("brief", event)}
          className={styles.prompt}
        >
          {editing !== null && (
            <p role="status">
              Finish or cancel your day edit below before generating a new plan.
            </p>
          )}
          <label htmlFor="planning-prompt">
            What would you like to do in Japan?
          </label>
          <textarea
            id="planning-prompt"
            rows={3}
            maxLength={6000}
            value={planning.prompt}
            disabled={working}
            placeholder="Help me plan a journey to Japan. I like food and quiet neighborhoods, but haven’t chosen dates."
            onChange={(event) => {
              setProblem("");
              change({
                prompt: event.target.value,
                context: undefined,
                briefFrom: undefined,
                collecting: false,
              });
            }}
            aria-describedby="planning-storage"
          />
          <div className="row wrap">
            <button
              className="primary"
              disabled={working || app.busy || editing !== null}
              type="submit"
            >
              {working ? (
                "Getting your trip started…"
              ) : (
                <>
                  {outline ? "Rework my plan" : "Plan my trip"}
                  <ArrowRight />
                </>
              )}
            </button>
            {!working && (
              <button
                type="button"
                className="link"
                onClick={() => app.go("Documents")}
              >
                Review documents
              </button>
            )}
          </div>
        </form>
      )}
      {phase && (
        <PlanningProgress
          phase={phase}
          context={phase === "brief" ? undefined : planning.context}
          onCancel={() => controller.current?.abort()}
        />
      )}
      <div className={styles.disclosures}>
        <small id="planning-storage" className="muted">
          {privateDraft({ ...app.trip, intake: undefined })
            ? "Private identifiers were detected. This unfinished text stays in the current page; remove them before saving, reloading or planning."
            : app.demo
              ? "Changes stay in the fictional example."
              : app.workspace.user
                ? "Your request, choices and plan save to your private workspace."
                : storageAvailable
                  ? "Your planning draft stays in this tab for up to 24 hours, including after reload. Sign in to save it across devices."
                  : "Browser draft recovery is unavailable. Keep this tab open or download your plan."}
        </small>
        <small className="muted">
          Starting or building a plan sends your request and choices to{" "}
          {provider}. Leave out passport numbers and other private identifiers.
        </small>
      </div>
      {problem && (
        <div className={styles.error} role="alert">
          <p>{problem}</p>
          <button
            type="button"
            className="border-btn"
            disabled={working || app.busy}
            onClick={() => void plan(retryPhase)}
          >
            Try planning again
          </button>
        </div>
      )}
      {outline && (
        <div className={styles.result}>
          <div className="row split wrap">
            <div>
              <span className="eyebrow">
                Provisional plan · {outline.days.length} days
              </span>
              <h2 id="plan-result-title" tabIndex={-1}>
                {outline.title}
              </h2>
            </div>
            <button
              type="button"
              className="border-btn"
              onClick={() => download("Japan-trip-plan.txt", planText(outline))}
            >
              <Download /> Download plan
            </button>
          </div>
          <p>{outline.summary}</p>
          <p className={styles.disclaimer}>
            These are suggestions, not confirmed bookings. Check opening times,
            transport and availability before you book. Your document facts
            haven’t changed.
          </p>
          {planning.generatedFrom !== planning.prompt.trim() && (
            <p role="status">
              You changed the request. Rework the plan when you’re ready; the
              outline below is your previous version.
            </p>
          )}
          {!!outline.assumptions.length && (
            <details open className={styles.assumptions}>
              <summary>What we assumed</summary>
              <ul>
                {outline.assumptions.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </details>
          )}
          <form
            className={styles.refine}
            onSubmit={(event) => void plan("refine", event)}
          >
            <h3>Make it yours</h3>
            {!!outline.questions.length && (
              <ul>
                {outline.questions.map((q, i) => (
                  <li key={i}>{q}</li>
                ))}
              </ul>
            )}
            <label htmlFor="planning-answer">
              Your answers or changes — “not sure yet” is fine
            </label>
            <textarea
              id="planning-answer"
              rows={2}
              maxLength={2000}
              disabled={working}
              value={planning.refinement ?? ""}
              placeholder="Seven days, a relaxed pace, and more time for food. Dates are still open."
              onChange={(event) => change({ refinement: event.target.value })}
            />
            <button
              className="border-btn"
              disabled={
                working ||
                planning.collecting ||
                editing !== null ||
                !planning.refinement?.trim()
              }
            >
              Update my plan <ArrowRight />
            </button>
          </form>
          <h3>Your route</h3>
          <ol className={styles.days}>
            {outline.days.map((day, index) => (
              <li key={day.day}>
                <div className="row split">
                  <strong>
                    Day {day.day} · {day.place}
                  </strong>
                  <button
                    className="link"
                    type="button"
                    disabled={working}
                    onClick={() => {
                      if (editing === index) {
                        const next = {
                          ...outline,
                          days: outline.days.map((d, i) =>
                            i === index
                              ? { ...d, activity: dayText.trim() }
                              : d,
                          ),
                        };
                        if (!planningPlanSchema.safeParse(next).success) {
                          setDayError(
                            "Keep a short activity description without links, or cancel to keep the previous ideas.",
                          );
                          return;
                        }
                        change({ plan: next });
                        setEditing(null);
                        setDayError("");
                      } else {
                        setEditing(index);
                        setDayText(day.activity);
                        setDayError("");
                      }
                    }}
                  >
                    {editing === index ? "Done" : "Edit day"}
                  </button>
                </div>
                {editing === index ? (
                  <>
                    <label>
                      Day {day.day} ideas
                      <textarea
                        rows={3}
                        disabled={working}
                        maxLength={500}
                        value={dayText}
                        onChange={(event) => setDayText(event.target.value)}
                      />
                    </label>
                    {dayError && <p role="alert">{dayError}</p>}
                    <button
                      type="button"
                      className="link"
                      onClick={() => {
                        setEditing(null);
                        setDayError("");
                      }}
                    >
                      Cancel edit
                    </button>
                  </>
                ) : (
                  <p>{day.activity}</p>
                )}
              </li>
            ))}
          </ol>
          <div className={styles.next}>
            <h3>When you know your dates</h3>
            {app.trip.days.length ? (
              <>
                <p>
                  You already have a schedule. Your new ideas are kept here;
                  existing dates and stays are preserved.
                </p>
                <button
                  className="border-btn"
                  onClick={() => app.go("Schedule")}
                >
                  Open my schedule <ArrowRight />
                </button>
              </>
            ) : (
              <>
                <p>
                  Turn these ideas into editable days. Accommodation and contact
                  details will stay blank until you add them.
                </p>
                <label htmlFor="planning-arrival">
                  Proposed arrival in Japan{" "}
                  <span className="muted">(optional for now)</span>
                  <input
                    id="planning-arrival"
                    type="date"
                    value={arrival}
                    onChange={(event) => setArrival(event.target.value)}
                  />
                </label>
                <button
                  className="border-btn"
                  disabled={!arrival || working || editing !== null}
                  onClick={async () => {
                    try {
                      setConversionError("");
                      await app.save(
                        applyPlanningDays(app.trip, outline, arrival),
                        "Schedule",
                        "Provisional days added",
                      );
                    } catch (error) {
                      setConversionError(
                        error instanceof Error
                          ? error.message
                          : "Couldn’t add the days.",
                      );
                    }
                  }}
                >
                  Use these ideas in my schedule <ArrowRight />
                </button>
                {conversionError && <p role="alert">{conversionError}</p>}
              </>
            )}
            <p>
              Keep planning without dates, or{" "}
              <button className="link" onClick={() => app.go("Documents")}>
                add existing bookings
              </button>{" "}
              when you have them.
            </p>
            {!app.workspace.user && (
              <button className="link" onClick={app.auth}>
                Sign in to save across devices
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
