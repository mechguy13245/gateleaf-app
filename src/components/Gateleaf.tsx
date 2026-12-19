"use client";
import {
  useEffect,
  useLayoutEffect,
  useState,
  useRef,
  type FormEvent,
} from "react";
import {
  ArrowRight,
  Check,
  ChevronDown,
  CircleHelp,
  FileCheck2,
  Files,
  FolderOpen,
  History,
  Leaf,
  LockKeyhole,
  LogOut,
  Plus,
  TableProperties,
  Trash2,
  Users,
  X,
} from "lucide-react";
import {
  type App,
  type Section,
  sections,
  Modal,
  spin,
  tripDates,
  Notice,
} from "./shared";
import {
  draftField,
  type Trip,
  type Action,
  type Reply,
  type Workspace,
} from "@/lib/types";
import { newTrip, sample, reopenTasks } from "@/lib/trip";
import { findings } from "@/lib/rules";
import Documents from "./Documents";
import { useMetrics, metricsEnabled } from "./useMetrics";
import { Recovery } from "./Recovery";
import {
  Retention,
  expiresOn,
  exportTrip,
  OpenCopy,
  RestoreTrip,
} from "./Retention";
import { DraftWriter, type SaveStatus } from "@/lib/drafts";
import {
  position,
  remember,
  forgetPosition,
  editor,
  focusEditor,
} from "./resume";
import Guidance from "./Guidance";
import { nextStep } from "@/lib/guidance";
import Checks from "./Checks";
import Schedule from "./Schedule";
import { People, Filing, InvitationPreview } from "./People";

type Dialog =
  | "login"
  | "recovery"
  | "register"
  | "account"
  | "trips"
  | "privacy"
  | "erase"
  | "invite"
  | "rename"
  | "delete"
  | null;
const clean: Workspace = { user: null, trips: [], members: {} };
const icons = [Files, FileCheck2, TableProperties, Users, History];
const screens = { Checks, Schedule, Travelers: People, Filing };
async function request(action?: Action, username?: string): Promise<Reply> {
  const res = await fetch(
    "/api/workspace",
    action
      ? {
          signal: AbortSignal.timeout(20000),
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(username
              ? { "X-Gateleaf-User": encodeURIComponent(username) }
              : {}),
          },
          body: JSON.stringify(action),
        }
      : { cache: "no-store", signal: AbortSignal.timeout(20000) },
  );
  if (!res.headers.get("content-type")?.includes("application/json"))
    throw Error("Workspace unavailable. Try again.");
  const result = await res.json();
  if (!res.ok)
    throw Error(
      result.error || "Couldn’t save. Refresh to load the latest copy.",
    );
  return result;
}
function hasWork(t: Trip) {
  return !!(
    t.version ||
    t.sources.length ||
    t.days.length ||
    t.filings.length ||
    Object.keys(t.facts).length ||
    t.people.length > 1 ||
    t.title !== "Japan" ||
    t.people.some(
      (p) =>
        p.scopeConfirmed !== undefined ||
        p.checked.length ||
        p.name !== "Traveler 1",
    ) ||
    t.response
  );
}

function copyAtRisk(unavailable: boolean, expiry?: number) {
  return unavailable || (expiry !== undefined && expiry <= Date.now());
}

export default function Gateleaf() {
  const [workspace, setWorkspace] = useState<Workspace>(clean);
  const [selected, select] = useState<Trip | null>(null);
  const latest = useRef<Trip | null>(null);
  useLayoutEffect(() => {
    latest.current = selected;
  }, [selected]);
  const [section, setSection] = useState<Section>("Documents");
  const [travelerId, setTravelerId] = useState("");
  const [filingId, selectFiling] = useState<string>();
  const [signupCode, setSignupCode] = useState("");
  const [scheduleUndo, setScheduleUndo] = useState<App["scheduleUndo"]>(null);
  const [entered, setEntered] = useState(false);
  const [demo, setDemo] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [invite, setInvite] = useState("");
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [info, setInfo] = useState("");
  const [pending, setPending] = useState<Trip | null>(null);
  const lock = useRef(false);
  const pendingInput = useRef(false);
  const writer = useRef<DraftWriter | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [saveAfterLogin, setSaveAfterLogin] = useState(false);
  const active = workspace.user;
  const expiry = selected ? workspace.expires?.[selected.id] : undefined;
  // Refreshing the trip list can remove an expired row while its last copy
  // is still open in this tab. Keep that copy available for a local backup.
  const unavailable =
    !!active &&
    !!selected?.version &&
    !demo &&
    !workspace.trips.some((t) => t.id === selected.id);
  useMetrics(selected, section, demo, saveStatus);
  const error = (s: string) => {
    setProblem(s);
    setInfo("");
  };
  const notice = (s: string) => {
    setInfo(s);
    setProblem("");
  };
  const open = (key: Dialog) => {
    setProblem("");
    setDialog(key);
  };
  function discardPending() {
    if (
      copyAtRisk(unavailable, expiry) &&
      !confirm(
        "This trip may only exist in this tab. Leave without keeping the open copy? Cancel to download a JSON backup.",
      )
    )
      return false;
    return (
      !pendingInput.current ||
      confirm("Discard the unconfirmed files and notes from this trip?")
    );
  }
  function autosave(t: Trip) {
    if (demo || t.id !== selected?.id) return;
    const field = document.activeElement?.id;
    t = { ...t, editing: field && draftField.test(field) ? field : undefined };
    if (!active) {
      select(reopenTasks(selected, t));
      return;
    }
    writer.current ??= new DraftWriter(
      async (draft) => {
        const result = await request(
          { action: "save", trip: draft },
          active.username,
        );
        const saved = result.trips.find((a) => a.id === draft.id);
        if (!saved) throw Error("Draft was not saved.");
        setWorkspace(result);
        // Retain object order for comparing an export started before this acknowledgment.
        return { ...draft, version: saved.version };
      },
      (status, draft, message) => {
        setSaveStatus(status);
        select(draft);
        setProblem(message ?? "");
      },
    );
    writer.current.edit(reopenTasks(selected, t));
  }
  function go(key: Section) {
    if (writer.current?.pending && saveStatus !== "error")
      void writer.current.flush();
    setInfo("");
    if (key !== "Documents") setEntered(true);
    setSection(key);
    if (saveStatus !== "error") setProblem("");
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  function choose(t: Trip, tab?: Section, fiction = false) {
    writer.current = null;
    setTravelerId("");
    selectFiling(undefined);
    setScheduleUndo(null);
    setSaveStatus("idle");
    select(t);
    setDemo(fiction);
    setEntered(false);
    open(null);
    go(tab ?? editor(t) ?? (t.version ? nextStep(t).section : "Documents"));
    if (!tab) focusEditor(t.editing);
    setInfo("");
  }
  useEffect(() => {
    const flush = () => {
      if (writer.current?.pending) void writer.current.flush();
    };
    const hide = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("online", flush);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("online", flush);
      document.removeEventListener("visibilitychange", hide);
    };
  }, []);
  useEffect(() => {
    if (!selected?.version || demo) return;
    const capture = () =>
      remember(selected, section, document.activeElement?.id);
    capture();
    document.addEventListener("focusin", capture);
    return () => document.removeEventListener("focusin", capture);
  }, [selected, section, demo]);
  useEffect(() => {
    let current = true;
    request()
      .then((w) => {
        if (!current) return;
        setWorkspace(w);
        const resume = position(w.trips);
        const start = location.hash === "#start";
        const signin = location.hash === "#signin";
        const initial = start
          ? newTrip()
          : (resume?.trip ?? w.trips[0] ?? newTrip());
        select(initial);
        setSection(
          start
            ? "Documents"
            : (resume?.section ??
                editor(initial) ??
                (initial.version ? nextStep(initial).section : "Documents")),
        );
        if (!location.hash) focusEditor(resume?.field ?? initial.editing);
        const code = new URLSearchParams(location.hash.slice(1)).get("join");
        if (start || signin) {
          if (signin && !w.user) setDialog("login");
          history.replaceState(null, "", location.pathname + location.search);
        } else if (code) {
          setInvite(code);
          setDialog(w.user ? "invite" : "login");
          history.replaceState(null, "", location.pathname);
        }
      })
      .catch(() => {
        if (current) {
          select(newTrip());
          setProblem(
            "Couldn’t connect to your workspace. Guest mode is still available.",
          );
        }
      })
      .finally(() => {
        if (current) setReady(true);
      });
    return () => {
      current = false;
    };
  }, []);
  useEffect(() => {
    if (!info) return;
    const timer = setTimeout(() => setInfo(""), 4600);
    return () => clearTimeout(timer);
  }, [info]);
  const unsavedGuest =
    !!selected && !demo && !selected.version && hasWork(selected);
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (
        unsavedGuest ||
        copyAtRisk(unavailable, expiry) ||
        pendingInput.current ||
        writer.current?.pending ||
        lock.current
      ) {
        event.preventDefault();
        event.returnValue = true;
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [unsavedGuest, unavailable, expiry]);
  async function send(action?: Action, username = active?.username) {
    if (lock.current) return null;
    lock.current = true;
    setBusy(true);
    setProblem("");
    try {
      if (writer.current?.pending) {
        const saved = await writer.current.flush();
        if (
          saved === false &&
          ((action?.action !== "logout" && action?.action !== "erase") ||
            !confirm(
              "This draft couldn’t be saved. Discard your unsaved edits and continue?",
            ))
        )
          return null;
        if (saved && action?.action === "save" && action.trip.id === saved.id) {
          action = {
            ...action,
            trip: { ...action.trip, version: saved.version },
          };
        }
      }
      const r = await request(action, username);
      if (!action && active?.username !== r.user?.username) {
        if (!r.user && copyAtRisk(unavailable, expiry)) {
          error(
            "Your session ended. Download the open copy before reloading to sign in.",
          );
          return null;
        }
        location.reload();
        return null;
      }
      if (!r.user) forgetPosition();
      setWorkspace({
        user: r.user,
        trips: r.trips,
        members: r.members,
        expires: r.expires,
      });
      return r;
    } catch (e) {
      error(e instanceof Error ? e.message : "Try again.");
      return null;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function save(t: Trip, tab?: Section, message?: string) {
    const current = latest.current;
    if (!current || t.id !== current.id) return false;
    if (selected !== current) {
      // A PDF can take longer than the autosave. Advance only if this exact
      // edit was acknowledged, never if the user has since typed something else.
      if (
        !selected ||
        JSON.stringify({ ...selected, version: current.version }) !==
          JSON.stringify(current)
      ) {
        error(
          "The draft changed. Please review the latest version and try again.",
        );
        return false;
      }
      t = { ...t, version: current.version };
    }
    t = reopenTasks(current, { ...t, editing: undefined });
    let next = t;
    if (active && !demo) {
      if (lock.current) return false;
      // Reflect changes to controlled inputs immediately. A rejected write restores the last accepted revision.
      const optimistic =
        !writer.current?.pending &&
        t.version > 0 &&
        !tab &&
        selected?.id === t.id;
      if (optimistic) select(t);
      const r = await send({ action: "save", trip: t });
      if (!r) {
        if (optimistic) select(current);
        return false;
      }
      const record = r.trips.find((a) => a.id === t.id);
      if (!record) {
        if (optimistic) select(current);
        error("Trip was not saved.");
        return false;
      }
      next = record;
      setSaveStatus("idle");
    }
    select(next);
    if (tab) go(tab);
    notice(
      message ??
        (demo
          ? "Updated in the example"
          : active
            ? "Saved to your private trip"
            : "Updated in this tab only"),
    );
    return true;
  }
  async function authenticate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const r = await send({
      action: dialog === "register" ? "register" : "login",
      ...(dialog === "register" && data.get("offerRecovery")
        ? { offerRecovery: true }
        : {}),
      username: String(data.get("username")).trim(),
      password: String(data.get("password")),
    });
    if (!r) return;
    const requestedSave = saveAfterLogin;
    setSaveAfterLogin(false);
    open(null);
    if (invite) {
      select(r.trips[0] ?? newTrip());
      setDialog("invite");
    } else if (requestedSave && selected && !demo && r.user) {
      const stored = await send(
        { action: "save", trip: selected },
        r.user.username,
      );
      const saved = stored?.trips.find((t) => t.id === selected.id);
      if (saved) {
        select(saved);
        notice("Saved to your private trip");
      }
    } else if (selected && hasWork(selected) && !demo) {
      notice("Signed in. Save this guest trip to keep it in your account.");
    } else if (r.trips.length && !demo && !pendingInput.current)
      choose(r.trips[0]);
    else notice("Signed in as " + r.user?.username);
    if (r.recoveryCode) {
      setSignupCode(r.recoveryCode);
      setDialog("recovery");
    }
  }
  async function erase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      await send({
        action: "erase",
        password: String(new FormData(event.currentTarget).get("password")),
      })
    ) {
      choose(newTrip());
      notice("Account deleted");
    }
  }
  if (!ready || !selected)
    return <main className="startup">{spin} Opening Gateleaf…</main>;
  const trip = selected;
  const started = demo || entered || section !== "Documents" || hasWork(trip);
  const count = started
    ? findings(trip).filter((f) => f.level !== "match").length
    : 0;
  const Screen = section === "Documents" ? null : screens[section];
  const app: App = {
    travelerId:
      trip.people.find((p) => p.id === travelerId)?.id ?? trip.people[0].id,
    selectTraveler: (id) => {
      setTravelerId(id);
      selectFiling(undefined);
    },
    filingId:
      filingId === "" ? "" : trip.filings.find((f) => f.id === filingId)?.id,
    selectFiling,
    scheduleUndo,
    setScheduleUndo,
    autosave,
    saveStatus,
    pendingInput: (has) => {
      pendingInput.current = has;
    },
    trip,
    workspace,
    demo,
    busy,
    save,
    go,
    notice,
    error,
    send,
    auth: () => open("login"),
  };
  const warning = problem && (
    <div className="problem" role="alert">
      <span>{problem}</span>
      <button type="button" aria-label="Dismiss" onClick={() => setProblem("")}>
        <X size={16} />
      </button>
    </div>
  );
  async function switchTrip(next: Trip, isSample = false) {
    if (lock.current) return;
    if (writer.current?.pending && (await writer.current.flush()) === false)
      return;
    if (!discardPending()) return;
    if (
      !trip.version &&
      hasWork(trip) &&
      !demo &&
      !confirm("Discard changes in this unsaved guest trip?")
    )
      return;
    choose(next, isSample ? "Checks" : undefined, isSample);
  }
  return (
    <>
      <a href="#content" className="skip">
        Skip to workspace
      </a>
      <header className="bar">
        <div className="shell row split">
          <button
            disabled={busy}
            className="brand"
            onClick={() => go("Documents")}
            aria-label="Gateleaf home"
          >
            <svg viewBox="0 0 42 42" aria-hidden>
              <path
                d="M2 22 40 2 28 39 19 26 34 9 15 24Z"
                fill="currentColor"
              />
              <path d="M15 28C9 28 6 31 4 38c7 0 11-3 11-10Z" fill="#ca4a24" />
            </svg>
            Gateleaf
          </button>
          <nav className="row nav">
            <button
              disabled={busy}
              onClick={async () => {
                if (active && !(await send())) return;
                open("trips");
              }}
            >
              <FolderOpen />
              My trips
            </button>
            <button
              className="help"
              aria-label="Help and privacy"
              onClick={() => open("privacy")}
            >
              <CircleHelp />
              <span>Help</span>
            </button>
            <button
              className={active ? "account" : "border-btn"}
              onClick={() => open(active ? "account" : "login")}
            >
              {active ? (
                <>
                  <span className="avatar">
                    {active.username.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="user">{active.username}</span>
                  <ChevronDown />
                </>
              ) : (
                "Sign in"
              )}
            </button>
          </nav>
        </div>
      </header>
      <main id="content" className="shell" inert={busy}>
        {started ? (
          <>
            <div className="tripHead row split">
              <div>
                <div className="eyebrow">
                  {demo
                    ? "Fictional example"
                    : unavailable
                      ? "Open copy · This tab only"
                      : trip.version
                        ? "Private workspace"
                        : "Guest trip · This tab only"}
                </div>
                <button className="tripName" onClick={() => open("rename")}>
                  <h1>{trip.title}</h1>
                  <ChevronDown />
                </button>
                <div className="muted">{tripDates(trip)}</div>
                {unavailable ? (
                  <OpenCopy trip={trip} />
                ) : expiry ? (
                  <Retention
                    key={trip.id}
                    app={app}
                    trip={trip}
                    expiry={expiry}
                  />
                ) : null}
                {saveStatus !== "idle" && (
                  <div className="save-state" role="status">
                    {saveStatus === "saving" ? (
                      "Saving draft…"
                    ) : saveStatus === "saved" ? (
                      "Draft saved"
                    ) : (
                      <>
                        Draft not saved. Keep this tab open.{" "}
                        <button
                          className="link"
                          onClick={() => void writer.current?.flush()}
                        >
                          Retry save
                        </button>{" "}
                        ·{" "}
                        <button
                          className="link"
                          onClick={() => exportTrip(trip)}
                        >
                          Download my draft
                        </button>
                        {" · "}
                        <button
                          className="link"
                          onClick={() => {
                            if (
                              !confirm(
                                "Discard the unsaved draft and unconfirmed documents in this tab? The last saved trip will reopen.",
                              )
                            )
                              return;
                            writer.current = null;
                            pendingInput.current = false;
                            window.location.reload();
                          }}
                        >
                          Discard draft and reload
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
              {demo ? (
                <button className="primary" onClick={() => choose(newTrip())}>
                  Start my trip <ArrowRight />
                </button>
              ) : !trip.version ? (
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => {
                    if (active) void save(trip);
                    else {
                      setSaveAfterLogin(true);
                      open("login");
                    }
                  }}
                >
                  Save trip
                </button>
              ) : (
                <button
                  className="border-btn"
                  onClick={() => switchTrip(newTrip())}
                >
                  <Plus />
                  New trip
                </button>
              )}
            </div>
            <nav className="tabs" aria-label="Trip sections">
              {sections.map((s, i) => {
                const Icon = icons[i];
                return (
                  <button
                    key={s}
                    aria-current={section === s ? "page" : undefined}
                    onClick={(e) => {
                      go(s);
                      e.currentTarget.scrollIntoView({
                        block: "nearest",
                        inline: "nearest",
                      });
                    }}
                  >
                    <Icon />
                    {s}
                    {s === "Checks" && count > 0 && (
                      <span className="count">{count}</span>
                    )}
                  </button>
                );
              })}
            </nav>
          </>
        ) : (
          <section className="hero">
            <div className="eyebrow">
              <span className="dash" /> Japan • Tourist visa • New Delhi
            </div>
            <h1>
              Your paperwork,
              <br />
              <em>in order.</em>
            </h1>
            <p>
              Prepare a Schedule of Stay for Japan.
              <br className="desktop" /> For self-funded adults without a
              guarantor.
            </p>
          </section>
        )}
        {!dialog && warning}
        <Guidance key={trip.id} app={app} section={section} started={started}>
          <div hidden={section !== "Documents"}>
            <Documents
              active={section === "Documents"}
              app={app}
              started={started}
              example={() => switchTrip(sample(), true)}
            />
          </div>
          {Screen && <Screen key={section} app={app} />}
        </Guidance>
        <footer className="row split">
          <span className="row">
            <Leaf /> Gateleaf · Independent paperwork assistant
          </span>
          <button onClick={() => open("privacy")}>Privacy &amp; help</button>
        </footer>
      </main>
      {info && !dialog && (
        <div className="toast" role="status">
          <Check />
          {info}
        </div>
      )}
      {dialog === "recovery" && (
        <Recovery
          app={app}
          warning={warning}
          initialCode={signupCode}
          close={() => {
            setSignupCode("");
            open(signupCode && invite ? "invite" : null);
          }}
          login={() => open("login")}
        />
      )}
      {(dialog === "login" || dialog === "register") && (
        <Modal
          title={
            dialog === "login" ? "Welcome back" : "Create a private workspace"
          }
          close={() => {
            setSaveAfterLogin(false);
            open(null);
          }}
        >
          <p>
            {invite
              ? "Sign in to accept your invitation."
              : saveAfterLogin
                ? "We’ll save this guest trip to your account after you sign in. Unconfirmed files and notes stay in this tab."
                : dialog === "login"
                  ? "Sign in to save trips and review documents with AI."
                  : "Use an alias and save your recovery code somewhere private."}
          </p>
          <form onSubmit={authenticate} className="stack">
            {warning}
            <label>
              Username
              <input
                required
                minLength={3}
                maxLength={40}
                name="username"
                autoComplete="username"
                placeholder="At least 3 characters"
              />
            </label>
            <label>
              Password
              <input
                type="password"
                name="password"
                required
                minLength={10}
                maxLength={128}
                placeholder="At least 10 characters"
                autoComplete={
                  dialog === "login" ? "current-password" : "new-password"
                }
              />
            </label>
            {dialog === "register" && (
              <div className="stack tiny">
                <label className="check">
                  <input
                    type="checkbox"
                    name="offerRecovery"
                    aria-describedby="recovery-note"
                  />
                  Show my one-time recovery code after sign-up
                </label>
                <small className="muted" id="recovery-note">
                  You can get it later in Account. Without a code, a forgotten
                  password means losing your saved trips.
                </small>
              </div>
            )}
            <button className="primary" disabled={busy}>
              {busy && spin}
              {dialog === "login" ? "Sign in" : "Create account"}
            </button>
          </form>
          {dialog === "login" && (
            <button className="link" onClick={() => open("recovery")}>
              Forgot password?
            </button>
          )}
          <button
            className="link"
            onClick={() => open(dialog === "login" ? "register" : "login")}
          >
            {dialog === "login"
              ? "New here? Create account"
              : "Already registered? Sign in"}
          </button>
        </Modal>
      )}
      {dialog === "erase" && (
        <Modal title="Delete account?" close={() => open(null)}>
          <p>
            All saved documents, filing records and access for this account will
            be removed. Other travelers keep their own copies.
          </p>
          <form onSubmit={erase} className="stack">
            {warning}
            <label>
              Confirm password
              <input
                type="password"
                autoComplete="current-password"
                name="password"
                required
              />
            </label>
            <button className="danger" disabled={busy}>
              Permanently delete account
            </button>
          </form>
        </Modal>
      )}
      {dialog === "account" && (
        <Modal title={active?.username || "Account"} close={() => open(null)}>
          {warning}
          <p>Documents and filing records are private to this account.</p>
          <button className="border-btn" onClick={() => open("recovery")}>
            <LockKeyhole />
            Get recovery code
          </button>
          <button
            className="border-btn"
            onClick={async () => {
              if (discardPending() && (await send({ action: "logout" }))) {
                choose(newTrip());
                notice("Signed out");
              }
            }}
          >
            <LogOut />
            Sign out
          </button>
          <button className="link red" onClick={() => open("erase")}>
            Delete account
          </button>
        </Modal>
      )}
      {dialog === "rename" && (
        <Modal title="Trip name" close={() => open(null)}>
          {warning}
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault();
              const title = String(
                new FormData(e.currentTarget).get("title"),
              ).trim();
              if (title && (await save({ ...trip, title }))) open(null);
            }}
          >
            <label>
              Name
              <input
                name="title"
                defaultValue={trip.title}
                maxLength={90}
                required
              />
            </label>
            <button className="primary" disabled={busy}>
              Save name
            </button>
          </form>
        </Modal>
      )}
      {dialog === "trips" && (
        <Modal title="My trips" close={() => open(null)}>
          {warning}
          {unavailable && <OpenCopy trip={trip} />}
          {!active && (
            <Notice>
              Guest work stays in this tab.{" "}
              <button className="link" onClick={() => open("login")}>
                Sign in to save
              </button>
            </Notice>
          )}
          {workspace.trips.map((t) => (
            <div className="row split entry" key={t.id}>
              <button className="stack tiny" onClick={() => switchTrip(t)}>
                <strong>{t.title}</strong>
                <span className="muted">{tripDates(t)}</span>
                {workspace.expires?.[t.id] && (
                  <small className="muted">
                    Deletes {expiresOn(workspace.expires[t.id])}
                  </small>
                )}
              </button>
              <button
                className="link"
                onClick={() => exportTrip(t)}
                aria-label={"Download " + t.title + " backup (JSON)"}
              >
                Backup (JSON)
              </button>
              <button
                className="icon"
                aria-label={"Delete " + t.title}
                onClick={() => {
                  setPending(t);
                  open("delete");
                }}
              >
                <Trash2 />
              </button>
            </div>
          ))}
          {active && !workspace.trips.length && <p>No trips saved yet.</p>}
          {active && (
            <RestoreTrip
              busy={busy}
              restore={async (copy) => {
                if (
                  !discardPending() ||
                  (unsavedGuest &&
                    !confirm(
                      "Leave this unsaved trip and open the restored copy?",
                    ))
                )
                  return;
                const result = await send({ action: "save", trip: copy });
                const saved = result?.trips.find((t) => t.id === copy.id);
                if (saved) {
                  choose(saved, "Checks");
                  notice(
                    "Restored a separate private trip. Review the details before using it.",
                  );
                }
              }}
            />
          )}
          <button className="primary" onClick={() => switchTrip(newTrip())}>
            <Plus />
            New Japan trip
          </button>
          <button className="link" onClick={() => switchTrip(sample(), true)}>
            Explore example trip
          </button>
        </Modal>
      )}
      {dialog === "delete" && pending && (
        <Modal title="Delete this trip?" close={() => open(null)}>
          {warning}
          <p>
            This clears {pending.title}, its documents and all filing records
            from this account. Other accounts keep their own work.
          </p>
          <button
            className="danger"
            disabled={busy}
            onClick={async () => {
              const r = await send({
                action: "delete",
                tripId: pending.id,
                version: pending.version,
              });
              if (r) {
                if (trip.id === pending.id) choose(r.trips[0] || newTrip());
                else open(null);
                notice("Trip deleted");
              }
            }}
          >
            Delete trip
          </button>
        </Modal>
      )}
      {dialog === "invite" && active && (
        <Modal
          title="Join this trip?"
          close={() => {
            setInvite("");
            open(null);
          }}
        >
          {warning}
          <InvitationPreview
            token={invite}
            username={active.username}
            request={request}
            busy={busy}
            accept={async () => {
              const r = await send({ action: "accept", token: invite });
              if (r) {
                const t = r.trips.find(
                  (t) => !workspace.trips.some((old) => old.id === t.id),
                );
                choose(t ?? r.trips[0] ?? newTrip(), "Documents");
                setInvite("");
              }
            }}
          />
        </Modal>
      )}
      {dialog === "privacy" && (
        <Modal title="Privacy & help" close={() => open(null)}>
          <p>
            <strong>Prepare and check your paperwork.</strong> Start with
            redacted booking confirmations or type dates yourself. Gateleaf
            never signs or submits applications. Verify the current requirements
            with the filing office.
          </p>
          <p>
            <strong>Private by default.</strong> When you choose AI, your input
            is processed by the displayed provider. Remove personal identifiers
            first. Gateleaf keeps no raw uploads. Confirmed details, file names
            and evidence excerpts are encrypted in your workspace. Trip records
            expire 30 days after the last save, or on a later date you choose
            with Keep longer. Signed-in schedule edits and replies save
            automatically. Files and unconfirmed notes stay in this tab. Use My
            trips to download a private JSON backup, restore a copy or delete a
            trip.
          </p>
          {metricsEnabled && (
            <p>
              <strong>Usage counts.</strong> Gateleaf counts visits to each step
              and broad timing ranges. These totals contain no account IDs or
              document information. We honor Do Not Track and Global Privacy
              Control.
            </p>
          )}
          <p>
            <strong>Working with others.</strong> A traveler added to your own
            checklist is visible in your account. Use a private invitation when
            another adult needs their own workspace. A shared status does not
            include documents.
          </p>
          <p>
            For product help,{" "}
            <a href="mailto:team@helion.agency">contact Helion</a>. Don’t email
            travel documents.
          </p>
          <button className="border-btn" onClick={() => open(null)}>
            <LockKeyhole />
            Got it
          </button>
        </Modal>
      )}
    </>
  );
}
