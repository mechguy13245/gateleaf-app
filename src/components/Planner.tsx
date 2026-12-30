import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from "react";
import {
  ArrowRight,
  BedDouble,
  Info,
  Lightbulb,
  MapPinned,
  Pencil,
  TrainFront,
} from "lucide-react";
import {
  planningBriefSchema,
  planningPlanSchema,
  missingPlanningContext,
} from "@/lib/planning";
import {
  refinePrompt,
  applyPlanningDays,
  planTripTitle,
  requestText,
  routeStops,
  dayEstimate,
  tripEstimate,
  usdRange,
  refineExample,
} from "@/lib/planning-draft";
import { briefChips } from "@/lib/brief-format";
import { privateDraft } from "@/lib/draft-privacy";
import type { App } from "./shared";
import PlanShare from "./PlanShare";
import PlanningQuestions from "./PlanningQuestions";
import { completeDateDuration } from "@/lib/planning-dates";
import PlanningProgress from "./PlanningProgress";
import PlanSample from "./PlanSample";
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
  // The request editor stays open only for the plan it was opened on, so a
  // newly built plan arrives with the request folded away again.
  const [requestOpenFor, setRequestOpenFor] = useState<string | null>(null);
  const [provider, setProvider] = useState("the configured AI provider");
  const controller = useRef<AbortController | null>(null);
  const latest = useRef(app);
  const result = useRef<HTMLElement>(null);
  const started = useRef<{
    phase: PlanningPhase | null;
    plan: NonNullable<App["trip"]["planning"]>["plan"];
  }>({ phase: null, plan: undefined });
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
  // When a generated or reworked plan replaces the outline, bring its title
  // into view after the loader has gone, then let the days arrive in order.
  // Runs before paint so the reveal starts from its first frame.
  const landedPlan = app.trip.planning?.plan;
  useLayoutEffect(() => {
    const before = started.current;
    if (phase) {
      if (!before.phase) started.current = { phase, plan: landedPlan };
      return;
    }
    started.current = { phase: null, plan: landedPlan };
    if (!before.phase || before.phase === "brief") return;
    if (!landedPlan || landedPlan === before.plan) return;
    const node = result.current;
    const title = document.getElementById("plan-result-title");
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (node && !still) {
      // A data attribute outside React's props, so later saves of the same
      // plan don't cut the animation short.
      node.dataset.reveal = "true";
      window.setTimeout(() => delete node.dataset.reveal, 2200);
    }
    title?.focus({ preventScroll: true });
    title?.scrollIntoView({
      block: "start",
      behavior: still ? "auto" : "smooth",
    });
  }, [phase, landedPlan]);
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
        owner,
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
          title: planTripTitle(current.trip, parsed.data),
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
  const reviewing =
    !working &&
    !!planning.collecting &&
    !!planning.context &&
    planning.briefFrom === planning.prompt.trim();
  const composing = !working && !reviewing && !outline;
  const requestChanged =
    !!outline && planning.generatedFrom !== planning.prompt.trim();
  const planKey = outline ? JSON.stringify(outline) : "";
  const requestOpen = !!outline && requestOpenFor === planKey;
  const requestVisible = composing || requestOpen || requestChanged;
  const stops = outline ? routeStops(outline.days) : [];
  const total = outline ? tripEstimate(outline.days) : null;
  const chips = briefChips(planning.context);
  const detailParts = outline
    ? [
        "Summary",
        outline.assumptions.length
          ? `${outline.assumptions.length} ${outline.assumptions.length === 1 ? "assumption" : "assumptions"}`
          : "",
        outline.questions.length
          ? `${outline.questions.length} ${outline.questions.length === 1 ? "question" : "questions"} for you`
          : "",
      ].filter(Boolean)
    : [];
  const disclosures = (
    <div className={styles.disclosures}>
      {app.workspace.user && <small>Briefs are free. Each successful plan or refinement costs 1 credit.</small>}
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
        Starting or building a plan sends your request and choices to {provider}
        . Leave out passport numbers and other private identifiers.
      </small>
    </div>
  );
  const alert = problem && (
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
  );
  const refineProblem = retryPhase === "refine" && !working && !!outline;
  const requestForm = (
    <form
      id="planning-request"
      hidden={!requestVisible}
      onSubmit={(event) => {
        setRequestOpenFor(null);
        void plan("brief", event);
      }}
      className={composing ? styles.prompt : `${styles.prompt} ${styles.edit}`}
    >
      {editing !== null && (
        <p role="status">
          Finish or cancel your day edit below before generating a new plan.
        </p>
      )}
      <label htmlFor="planning-prompt">
        What would you like to do in Japan?
      </label>
      {!composing && (
        <p className={styles.hint}>
          Change dates, trip length or who’s going here. We’ll update your brief
          with you before building a fresh plan.
        </p>
      )}
      <textarea
        id="planning-prompt"
        rows={composing ? 3 : 4}
        maxLength={6000}
        value={requestText(planning.prompt)}
        disabled={working}
        placeholder="Ten days in April with my partner: street food, quiet temples and one night at an onsen. Dates are flexible."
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
      <div className={styles.actions}>
        <button
          className={`primary ${styles.cta}`}
          disabled={working || app.busy || editing !== null}
          type="submit"
          data-analytics-event="trip planning clicked"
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
        {composing && (
          <button
            type="button"
            className={styles.bookings}
            onClick={() => app.go("Documents")}
          >
            I already have bookings <ArrowRight />
          </button>
        )}
      </div>
    </form>
  );
  return (
    <section className={styles.planner} aria-label="Plan your Japan trip">
      {composing ? (
        <div className={styles.home}>
          <div className={styles.homeMain}>
            <div className={styles.heading}>
              <span className="eyebrow">
                <MapPinned size={16} /> Start with an idea
              </span>
              <h1>
                Let’s plan your <em>Japan trip.</em>
              </h1>
              <p>
                Tell us the trip you have in mind. We’ll ask about anything
                missing, then build a day-by-day plan you can change. Flexible
                dates are welcome; no bookings or uploads needed.
              </p>
            </div>
            {requestForm}
            {disclosures}
            {alert}
          </div>
          <PlanSample />
        </div>
      ) : outline && !working && !reviewing ? (
        <div className={styles.requestBar}>
          <div className={styles.requestSummary}>
            <span>Your request</span>
            {!requestVisible && (
              <p>
                {requestText(planning.prompt)
                  .trim()
                  .split(/\n\s*\n/)
                  .join(" · ")}
              </p>
            )}
          </div>
          {!requestChanged && (
            <button
              type="button"
              className="link"
              aria-expanded={requestVisible}
              aria-controls="planning-request"
              onClick={() => {
                setRequestOpenFor(requestOpen ? null : planKey);
                if (!requestOpen)
                  requestAnimationFrame(() =>
                    document
                      .getElementById("planning-prompt")
                      ?.focus({ preventScroll: true }),
                  );
              }}
            >
              <Pencil /> {requestOpen ? "Close" : "Edit request"}
            </button>
          )}
          {requestForm}
          {!refineProblem && alert}
        </div>
      ) : (
        <>
          <div className={`${styles.heading} ${styles.compact}`}>
            <span className="eyebrow">
              <MapPinned size={16} /> Start with an idea
            </span>
            <h1>
              {outline
                ? "Your Japan trip, taking shape."
                : "Let’s plan your Japan trip."}
            </h1>
          </div>
          {working ? (
            <p className={styles.request}>
              <strong>Your idea</strong>
              {requestText(planning.prompt)}
            </p>
          ) : (
            <div className={styles.brief}>
              <p className={styles.request}>
                <strong>Your idea</strong>
                {requestText(planning.prompt)}
              </p>
              <PlanningQuestions
                key={planning.briefFrom}
                context={planning.context!}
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
            </div>
          )}
          {phase && (
            <PlanningProgress
              phase={phase}
              context={phase === "brief" ? undefined : planning.context}
              onCancel={() => controller.current?.abort()}
            />
          )}
          {disclosures}
          {!refineProblem && alert}
        </>
      )}
      {outline && (
        <article
          ref={result}
          className={styles.result}
          aria-labelledby="plan-result-title"
        >
          <header className={styles.resultHead}>
            <div className={styles.titleBlock}>
              <span className="eyebrow">
                Provisional plan · {outline.days.length}{" "}
                {outline.days.length === 1 ? "day" : "days"}
              </span>
              <h2 id="plan-result-title" tabIndex={-1}>
                {outline.title}
              </h2>
            </div>
            {/* Plan sharing (GL-051 to GL-053): Download PDF and Share. */}
            <div className={styles.share}>
              <PlanShare
                plan={outline}
                tripId={app.trip.id}
                tripSaved={!!app.workspace.user && app.trip.version > 0}
                username={app.workspace.user?.username ?? null}
                demo={app.demo}
                onSignIn={app.auth}
              />
            </div>
          </header>
          <p className={styles.provisional}>
            <Info aria-hidden="true" />
            <span>
              <strong>Provisional ideas — no bookings are confirmed.</strong>{" "}
              Check opening times, transport and availability before you book.
              {(app.trip.sources.length > 0 ||
                Object.keys(app.trip.facts).length > 0) &&
                " Your document facts haven’t changed."}
            </span>
          </p>
          {(stops.length > 0 || total) && (
            <div className={styles.glance}>
              {stops.length > 0 && (
                <ol className={styles.route} aria-label="Where you’ll stay">
                  {stops.map((stop, index) => (
                    <li
                      key={index}
                      style={{ "--nights": stop.nights } as CSSProperties}
                      aria-label={`${stop.base}, ${stop.nights} ${stop.nights === 1 ? "night" : "nights"}`}
                    >
                      <b>{stop.base}</b>
                      <span>
                        {" · "}
                        {index
                          ? stop.nights
                          : `${stop.nights} ${stop.nights === 1 ? "night" : "nights"}`}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
              {total && (
                <p className={styles.total}>
                  <strong>
                    ≈ {usdRange(total.low, total.high)} per person
                  </strong>{" "}
                  <span>
                    · estimate for{" "}
                    {total.days === outline.days.length
                      ? `${total.days} ${total.days === 1 ? "day" : "days"}`
                      : `${total.days} of ${outline.days.length} days`}{" "}
                    of food, local travel and entry fees. Excludes flights and
                    hotels; not live prices.
                  </span>
                </p>
              )}
            </div>
          )}
          {requestChanged && (
            <p role="status" className={styles.changed}>
              You changed the request. Rework the plan when you’re ready; the
              outline below is your previous version.
            </p>
          )}
          <div className={styles.body}>
            <ol className={styles.days}>
              {outline.days.map((day, index) => (
                <li
                  key={day.day}
                  style={{ "--i": Math.min(index, 12) } as CSSProperties}
                >
                  <div className={styles.dayHead}>
                    <h3>
                      <span className={styles.dayNumber}>Day {day.day}</span>
                      <span className={styles.srOnly}> · </span>
                      <span className={styles.place}>{day.place}</span>
                    </h3>
                    <button
                      className={`link ${styles.editDay}`}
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
                    <div className={styles.dayEditor}>
                      <label>
                        Day {day.day} ideas
                        <textarea
                          rows={4}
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
                    </div>
                  ) : (
                    <p className={styles.activity}>{day.activity}</p>
                  )}
                  {(day.base || day.estimateUsd) && (
                    <p className={styles.dayMeta}>
                      {day.base && (
                        <span>
                          <BedDouble aria-hidden="true" /> Night in {day.base}
                        </span>
                      )}
                      {day.estimateUsd && <span>{dayEstimate(day)}</span>}
                    </p>
                  )}
                </li>
              ))}
            </ol>
            {(outline.transport || !!outline.tips?.length) && (
              <aside className={styles.rail} aria-label="Trip notes">
                {outline.transport && (
                  <section>
                    <h3>
                      <TrainFront aria-hidden="true" /> Getting around
                    </h3>
                    <p>{outline.transport}</p>
                  </section>
                )}
                {!!outline.tips?.length && (
                  <section>
                    <h3>
                      <Lightbulb aria-hidden="true" /> Good to know
                    </h3>
                    <ul>
                      {outline.tips.map((tip, i) => (
                        <li key={i}>{tip}</li>
                      ))}
                    </ul>
                  </section>
                )}
                <p className={styles.railNote}>
                  Advice only. Fares, timetables and passes weren’t checked
                  live.
                </p>
              </aside>
            )}
            <details className={styles.details}>
              <summary>
                <span>Details</span>
                <small>{detailParts.join(" · ")}</small>
              </summary>
              <div className={styles.detailsBody}>
                <p>{outline.summary}</p>
                {chips.length > 0 && (
                  <p className={styles.fromBrief}>
                    <strong>Built from your brief:</strong> {chips.join(" · ")}
                  </p>
                )}
                {!!outline.assumptions.length && (
                  <>
                    <h4>What we assumed</h4>
                    <ul>
                      {outline.assumptions.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </>
                )}
                {!!outline.questions.length && (
                  <>
                    <h4>Questions for you</h4>
                    <ul>
                      {outline.questions.map((q, i) => (
                        <li key={i}>{q}</li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            </details>
            <form
              className={styles.refine}
              onSubmit={(event) => void plan("refine", event)}
            >
              <h3>Rework this plan</h3>
              {app.workspace.user && <small>1 credit per successful refinement.</small>}
              <p>
                Tell us what to change and we’ll keep the rest.
                {outline.questions.length
                  ? " The planner’s questions are under Details."
                  : ""}
              </p>
              <label htmlFor="planning-answer">
                Your answers or changes — “not sure yet” is fine
              </label>
              <textarea
                id="planning-answer"
                rows={3}
                maxLength={2000}
                disabled={working}
                value={planning.refinement ?? ""}
                placeholder={refineExample(planning.context, outline)}
                onChange={(event) => change({ refinement: event.target.value })}
              />
              <button
                className={`primary ${styles.cta}`}
                disabled={
                  working ||
                  planning.collecting ||
                  editing !== null ||
                  !planning.refinement?.trim()
                }
              >
                Update my plan <ArrowRight />
              </button>
              {refineProblem && alert}
            </form>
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
                    Turn these ideas into editable days. Accommodation and
                    contact details will stay blank until you add them.
                  </p>
                  <div className={styles.convert}>
                    <label htmlFor="planning-arrival">
                      <span>
                        Proposed arrival in Japan{" "}
                        <span className="muted">(optional for now)</span>
                      </span>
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
                  </div>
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
              {!composing && !reviewing && !working && disclosures}
            </div>
          </div>
        </article>
      )}
    </section>
  );
}
