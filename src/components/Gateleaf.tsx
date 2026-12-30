"use client";

import { ResumeLandingCheckout } from "@/lib/payments/landing-checkout";
import {
  useEffect,
  useLayoutEffect,
  useState,
  useRef,
  type FormEvent,
} from "react";
import {
  ArrowRight,
  BadgeIndianRupee,
  ChevronDown,
  CircleHelp,
  FileCheck2,
  Files,
  FolderOpen,
  History,
  Leaf,
  LockKeyhole,
  MapPinned,
  Plus,
  TableProperties,
  Trash2,
  Users,
  UserRound,
  X,
} from "lucide-react";
import {
  type App,
  type Section,
  sections,
  Modal,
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
import Documents from "./Documents";
import Planner from "./Planner";
import { forgetDraft, keepDraft, recoverDraft } from "@/lib/draft-recovery";
import {
  adoptGuestDraft,
  inAppBrowser,
  rememberGoogleReturn,
  takeGoogleReturn,
  type GoogleReturn,
} from "@/lib/google-return";
import { privateDraft } from "@/lib/draft-privacy";
import { useMetrics, metricsEnabled } from "./useMetrics";
import { Recovery } from "./Recovery";
import {
  Retention,
  exportTrip,
  OpenCopy,
  RestoreTrip,
  TripListRetention,
  TripListWarning,
} from "./Retention";
import AuthDialog, {
  joinTitle,
  unfinishedDraft,
  type AuthContext,
  type JoinPreview,
} from "./AuthDialog";
import SharedTrip from "./SharedTrip";
import { DraftWriter, type SaveStatus } from "@/lib/drafts";
import {
  position,
  remember,
  forgetPosition,
  editor,
  focusEditor,
} from "./resume";
import Guidance from "./Guidance";
import { checksBadge, nextStep } from "@/lib/guidance";
import Checks from "./Checks";
import Schedule from "./Schedule";
import { People, Filing, InvitationPreview } from "./People";
import Pricing from "./Pricing";
import { useBillingStatus } from "@/lib/payments/client";
import { useBillingPreview } from "./useBillingPreview";
import AccountDialog from "./AccountDialog";
import {
  Mark,
  MobileMenu,
  Startup,
  Toast,
  TripTabs,
  type TabItem,
} from "./Shell";
import { afterVfsStarted } from "@/lib/filing";

type Dialog =
  | "login"
  | "recovery"
  | "register"
  | "account"
  | "pricing"
  | "trips"
  | "privacy"
  | "erase"
  | "invite"
  | "rename"
  | "delete"
  | null;
const clean: Workspace = { user: null, trips: [], members: {} };
const googleChannel = "gateleaf-google-sign-in";
const googleError = (result: string) =>
  result === "google-expired"
    ? "Google sign-in expired. Please try again."
    : "Google sign-in wasn’t completed. Please try again.";
const icons = [MapPinned, Files, FileCheck2, TableProperties, Users, History];
// "Filing" stays the internal section key (saved positions, guidance and
// recovery use it). Travelers see the plainer "After VFS".
const sectionLabels: Record<Section, string> = {
  Plan: "Plan",
  Documents: "Documents",
  Checks: "Checks",
  Schedule: "Schedule",
  Travelers: "Travelers",
  Filing: "After VFS",
};
const screens = { Checks, Schedule, Travelers: People, Filing };

async function cancelGoogleFlow(flow: string) {
  const response = await fetch("/auth/google/cancel", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ flow }),
    signal: AbortSignal.timeout(20000),
  }).catch(() => {
    throw Error(
      "Couldn’t confirm cancellation. Close the Google window and try cancelling again. Your work is still here.",
    );
  });
  const result = await response.json();
  if (!response.ok || result.cancelled !== true) {
    const error = Error(
      response.status === 409
        ? "Google sign-in already finished. Sign out of Gateleaf if you no longer want to use that account. Your work is still in this tab."
        : "Couldn’t confirm cancellation. Close the Google window and try cancelling again. Your work is still here.",
    );
    if (response.status === 409) error.name = "GoogleAlreadyCompleted";
    throw error;
  }
}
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
        p.residence !== undefined ||
        p.checked.length ||
        p.name !== "Traveler 1",
    ) ||
    t.response ||
    t.planning?.prompt ||
    t.planning?.plan ||
    t.intake?.notes ||
    t.intake?.reviewRequested
  );
}

function copyAtRisk(unavailable: boolean, expiry?: number) {
  return unavailable || (expiry !== undefined && expiry <= Date.now());
}

export default function Gateleaf() {
  const [workspace, setWorkspace] = useState<Workspace>(clean);
  const accountOwner = useRef<string | null>(null);
  const workspaceKnown = useRef(false);
  const [selected, select] = useState<Trip | null>(null);
  const latest = useRef<Trip | null>(null);
  useLayoutEffect(() => {
    latest.current = selected;
  }, [selected]);
  const [section, setSection] = useState<Section>("Plan");
  const [storageAvailable, setStorageAvailable] = useState(true);
  const [travelerId, setTravelerId] = useState("");
  const [filingId, selectFiling] = useState<string>();
  const [signupCode, setSignupCode] = useState("");
  const [scheduleUndo, setScheduleUndo] = useState<App["scheduleUndo"]>(null);
  const [entered, setEntered] = useState(false);
  const [demo, setDemo] = useState(false);
  const [dialog, setDialog] = useState<Dialog>(null);
  useEffect(() => {
    if (dialog === "pricing") {
      window.dispatchEvent(new CustomEvent("helion:analytics", { detail: { event: "pricing viewed" } }));
    }
  }, [dialog]);
  const pricingButton = useRef<HTMLButtonElement>(null);
  const packsButton = useRef<HTMLButtonElement>(null);
  const accountButton = useRef<HTMLButtonElement>(null);
  const pricingFromAccount = useRef(false);
  const [invite, setInvite] = useState("");
  const [ready, setReady] = useState(false);
  const [afterVisited, setAfterVisited] = useState<string>();
  const menuToggle = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [info, setInfo] = useState("");
  const [pending, setPending] = useState<Trip | null>(null);
  const lock = useRef(false);
  const pendingInput = useRef(false);
  const writer = useRef<DraftWriter | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [saveAfterLogin, setSaveAfterLogin] = useState(false);
  const [googlePending, setGooglePending] = useState(false);
  const [googleCancelling, setGoogleCancelling] = useState(false);
  const [googleNotice, setGoogleNotice] = useState("");
  const [googleReturn, setGoogleReturn] = useState(false);
  const [googleConfirmed, setGoogleConfirmed] = useState(false);
  // GL-043: why the sign-in dialog opened, and the invitation it is about.
  const [authContext, setAuthContext] = useState<AuthContext>("signin");
  const [joinPreview, setJoinPreview] = useState<JoinPreview>();
  const joinRequest = useRef(0);
  // GL-044: work a same-tab Google redirect cannot bring back, awaiting a
  // choice, and the context restored after this tab's own redirect returns.
  const [googleLosing, setGoogleLosing] = useState<string[] | null>(null);
  const [googleResume, setGoogleResume] = useState<GoogleReturn | null>(null);
  // GL-041: a companion who chose to start a plan of their own.
  const [ownPlan, setOwnPlan] = useState<string | null>(null);
  const googleFlow = useRef<string | null>(null);
  const googleCancellation = useRef<string | null>(null);
  const googlePopup = useRef<Window | null>(null);
  // Set only for a deliberate same-tab Google redirect the traveler chose.
  const redirecting = useRef(false);
  const googleCompletion = useRef<Promise<{
    auth: string;
    username?: string;
  }> | null>(null);
  const finishGoogle = useRef<
    (result: string, username?: string) => Promise<void>
  >(async () => {});
  const active = workspace.user;
  const deletionBilling = useBillingStatus(dialog === "erase");
  const billingPreview = useBillingPreview(active?.username);
  const [showPacks, setShowPacks] = useState(false);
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
    setGoogleLosing(null);
    if (key === "login" || key === "register") setAuthContext("signin");
    setShowPacks(false);
    setDialog(key);
  };
  // A guest saving, an invitation or a feature gate starts with an account;
  // only an explicit sign-in opens on the sign-in form.
  const openAuth = (context: AuthContext, mode?: "login" | "register") => {
    open(mode ?? (context === "signin" ? "login" : "register"));
    setAuthContext(context);
  };
  async function loadJoinPreview(token: string, username: string | null) {
    const attempt = ++joinRequest.current;
    setJoinPreview({ token });
    try {
      const { invitation } = await request(
        { action: "previewInvite", token },
        username ?? undefined,
      );
      if (!invitation) throw Error("Invitation unavailable.");
      if (attempt === joinRequest.current)
        setJoinPreview({ token, invitation });
    } catch (e) {
      if (attempt === joinRequest.current)
        setJoinPreview({
          token,
          error:
            e instanceof Error ? e.message : "Couldn’t check the invitation.",
        });
    }
  }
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
    if (t.id !== selected?.id) return;
    const field = document.activeElement?.id;
    t = { ...t, editing: field && draftField.test(field) ? field : undefined };
    latest.current = t;
    if (demo) {
      select(t);
      return;
    }
    if (!active) {
      select(reopenTasks(selected, t));
      return;
    }
    if (!writer.current) {
      const owner = active.username;
      const ownedWriter: DraftWriter = new DraftWriter(
        async (draft) => {
          if (
            writer.current !== ownedWriter ||
            accountOwner.current !== owner ||
            latest.current?.id !== draft.id
          )
            throw Error("This draft is no longer open.");
          if (privateDraft(draft))
            throw Error(
              "Remove private identifiers or financial records before saving this draft. The unfinished text stays in this page.",
            );
          const result = await request({ action: "save", trip: draft }, owner);
          if (
            writer.current !== ownedWriter ||
            accountOwner.current !== owner ||
            latest.current?.id !== draft.id
          )
            throw Error("This draft is no longer open.");
          const saved = result.trips.find((a) => a.id === draft.id);
          if (!saved) throw Error("Draft was not saved.");
          setWorkspace(result);
          // Retain object order for comparing an export started before this acknowledgment.
          return { ...draft, version: saved.version };
        },
        (status, draft, message) => {
          if (
            writer.current !== ownedWriter ||
            accountOwner.current !== owner ||
            latest.current?.id !== draft.id
          )
            return;
          latest.current = draft;
          setSaveStatus(status);
          select(draft);
          setProblem(message ?? "");
        },
      );
      writer.current = ownedWriter;
    }
    writer.current.edit(reopenTasks(selected, t));
  }
  function go(key: Section) {
    if (writer.current?.pending && saveStatus !== "error")
      void writer.current.flush();
    setInfo("");
    if (key !== "Documents") setEntered(true);
    if (key === "Filing") setAfterVisited(latest.current?.id);
    setSection(key);
    if (saveStatus !== "error") setProblem("");
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  function choose(t: Trip, tab?: Section, fiction = false) {
    try {
      forgetDraft(sessionStorage);
    } catch {}
    writer.current = null;
    setTravelerId("");
    selectFiling(undefined);
    setScheduleUndo(null);
    setSaveStatus("idle");
    latest.current = t;
    select(t);
    setDemo(fiction);
    setEntered(false);
    open(null);
    go(
      tab ??
        editor(t) ??
        (t.planning?.prompt || !hasWork(t)
          ? "Plan"
          : t.version
            ? nextStep(t).section
            : "Documents"),
    );
    if (!tab) focusEditor(t.editing);
    setInfo("");
  }
  useEffect(() => {
    if (!googlePending) return;
    const timeout = setTimeout(() => {
      const flow = googleFlow.current ?? googleCancellation.current;
      googleFlow.current = null;
      googleCancellation.current = null;
      googlePopup.current?.close();
      googlePopup.current = null;
      setGooglePending(false);
      setInfo("");
      setProblem(
        "Google sign-in timed out. Your work is still here. Please try again.",
      );
      if (flow)
        void cancelGoogleFlow(flow).catch(() =>
          setProblem(
            "Google sign-in timed out. Close its window before trying again. Your work is still here.",
          ),
        );
    }, 10 * 60_000);
    return () => clearTimeout(timeout);
  }, [googlePending]);
  useEffect(() => {
    // Coming back from Google's page through the back button restores this
    // page as it was; it is no longer leaving for a redirect.
    const restored = (event: PageTransitionEvent) => {
      if (!event.persisted || !redirecting.current) return;
      redirecting.current = false;
      setGooglePending(false);
    };
    window.addEventListener("pageshow", restored);
    return () => window.removeEventListener("pageshow", restored);
  }, []);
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
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(googleChannel);
    channel.onmessage = (event: MessageEvent<unknown>) => {
      const data = event.data;
      if (
        data &&
        typeof data === "object" &&
        "flow" in data &&
        "auth" in data &&
        data.flow === googleFlow.current &&
        typeof data.auth === "string" &&
        ["google-success", "google-error", "google-expired"].includes(
          data.auth,
        ) &&
        (data.auth !== "google-success" ||
          ("username" in data && typeof data.username === "string"))
      )
        void finishGoogle.current(
          data.auth,
          "username" in data && typeof data.username === "string"
            ? data.username
            : undefined,
        );
    };
    return () => channel.close();
  }, []);
  useEffect(() => {
    let current = true;
    const query = new URLSearchParams(location.search);
    let auth = query.get("auth");
    const flow = query.get("flow");
    let completedUsername: string | undefined;
    async function load() {
      if (auth === "google-ready") {
        googleCompletion.current ??= (async () => {
          try {
            const result = await fetch("/auth/google/complete", {
              method: "POST",
              credentials: "same-origin",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ flow }),
              signal: AbortSignal.timeout(20000),
            });
            const data = await result.json();
            return result.ok &&
              data.ok === true &&
              data.flow === flow &&
              typeof data.username === "string"
              ? { auth: "google-success", username: data.username }
              : { auth: "google-error" };
          } catch {
            return { auth: "google-error" };
          }
        })();
        const completed = await googleCompletion.current;
        auth = completed.auth;
        completedUsername = completed.username;
      }
      return request();
    }
    load()
      .then((w) => {
        if (!current) return;
        setWorkspace(w);
        workspaceKnown.current = true;
        accountOwner.current = w.user?.username ?? null;
        const resume = position(w.trips);
        const entry = query.get("entry");
        const start = entry === "start" || location.hash === "#start";
        const signin = entry === "signin" || location.hash === "#signin";
        const pricing = location.hash === "#pricing";
        // GL-044: this tab's own same-page Google redirect has returned.
        let returned: GoogleReturn | undefined;
        try {
          returned = auth ? takeGoogleReturn(sessionStorage, flow) : undefined;
          if (
            returned &&
            auth === "google-success" &&
            w.user?.provider === "google" &&
            w.user.username === completedUsername
          )
            adoptGuestDraft(sessionStorage, w.user.username);
        } catch {
          returned = undefined;
        }
        let recovered: ReturnType<typeof recoverDraft>;
        try {
          recovered = start ? undefined : recoverDraft(sessionStorage, w);
        } catch {
          setStorageAvailable(false);
        }
        const initial = start
          ? newTrip()
          : (recovered?.trip ?? resume?.trip ?? w.trips[0] ?? newTrip());
        select(initial);
        setSection(
          start
            ? "Plan"
            : ((recovered && sections.includes(recovered.section as Section)
                ? (recovered.section as Section)
                : undefined) ??
                resume?.section ??
                editor(initial) ??
                (initial.planning?.prompt || !hasWork(initial)
                  ? "Plan"
                  : initial.version
                    ? nextStep(initial).section
                    : "Documents")),
        );
        if (recovered)
          setInfo(
            "Your unfinished request is back. Continue where you left off.",
          );
        if (!location.hash) focusEditor(resume?.field ?? initial.editing);
        const code = new URLSearchParams(location.hash.slice(1)).get("join");
        if (start || signin || pricing) {
          if (signin && !w.user) setDialog("login");
          if (pricing) setDialog("pricing");
          if (entry === "signin" || entry === "start") query.delete("entry");
          history.replaceState(
            null,
            "",
            location.pathname + (query.size ? "?" + query.toString() : ""),
          );
        } else if (code) {
          setInvite(code);
          void loadJoinPreview(code, w.user?.username ?? null);
          // GL-043: a new visitor is invited to create an account and join.
          if (w.user) setDialog("invite");
          else {
            setAuthContext("join");
            setDialog("register");
          }
          history.replaceState(null, "", location.pathname);
        }
        if (
          auth &&
          ["google-success", "google-error", "google-expired"].includes(auth)
        ) {
          query.delete("auth");
          query.delete("flow");
          history.replaceState(
            null,
            "",
            location.pathname +
              (query.size ? "?" + query.toString() : "") +
              location.hash,
          );
          const result =
            auth === "google-success" &&
            (w.user?.provider !== "google" ||
              w.user.username !== completedUsername)
              ? "google-error"
              : auth;
          if (flow && typeof BroadcastChannel !== "undefined") {
            const channel = new BroadcastChannel(googleChannel);
            channel.postMessage({
              auth: result,
              flow,
              ...(result === "google-success"
                ? { username: completedUsername }
                : {}),
            });
            channel.close();
          }
          if (result === "google-success") {
            if (returned) setGoogleResume(returned);
            else setGoogleReturn(true);
          } else {
            setProblem(googleError(result));
            if (returned?.invite) {
              setInvite(returned.invite);
              void loadJoinPreview(returned.invite, w.user?.username ?? null);
              setAuthContext("join");
              setDialog(w.user ? "invite" : "register");
            } else if (returned?.context === "erase" && w.user) {
              setDialog("erase");
            } else {
              setDialog(
                returned && returned.context !== "signin"
                  ? "register"
                  : "login",
              );
              if (returned && returned.context !== "erase")
                setAuthContext(returned.context);
            }
          }
        }
      })
      .catch(() => {
        if (current) {
          setStorageAvailable(false);
          select(newTrip());
          if (location.hash === "#pricing") {
            setDialog("pricing");
            history.replaceState(null, "", location.pathname + location.search);
          }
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
    if (!ready || !selected || demo || !workspaceKnown.current) return;
    try {
      keepDraft(sessionStorage, selected, active?.username ?? null, section);
    } catch {
      queueMicrotask(() => setStorageAvailable(false));
    }
  }, [ready, selected, active?.username, section, demo]);
  useEffect(() => {
    if (!info) return;
    const timer = setTimeout(() => setInfo(""), 4600);
    return () => clearTimeout(timer);
  }, [info]);
  useEffect(() => {
    if (!ready || !googleResume) return;
    const pending = googleResume;
    queueMicrotask(() => {
      setGoogleResume(null);
      void resumeAfterGoogle(pending);
    });
    // resumeAfterGoogle reads the current render's workspace and trip.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, googleResume]);
  // GL-041: an invited traveler sees the organizer's changes without
  // reloading. Refresh only the shared view and group, never the open trip.
  const companionTrip =
    !!selected &&
    !demo &&
    !!active &&
    !!workspace.members[selected.id]?.some(
      (m) => !m.owner && m.username === active.username,
    );
  useEffect(() => {
    if (!companionTrip || !active) return;
    const owner = active.username;
    let stopped = false;
    const refresh = async () => {
      if (document.visibilityState !== "visible" || lock.current) return;
      try {
        const r = await request();
        if (
          stopped ||
          r.user?.username !== owner ||
          accountOwner.current !== owner
        )
          return;
        setWorkspace((w) => ({
          ...w,
          members: r.members,
          sharing: r.sharing,
          shared: r.shared,
        }));
      } catch {
        /* The next explicit action reports connection problems. */
      }
    };
    const timer = setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [companionTrip, active]);
  const unsavedGuest =
    !!selected && !demo && !selected.version && hasWork(selected);
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (redirecting.current) return;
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
      if (!r.user) {
        forgetPosition();
        if (action?.action === "logout" || action?.action === "erase") {
          try {
            forgetDraft(sessionStorage);
          } catch {}
        }
      }
      setWorkspace({
        user: r.user,
        googleSignIn: r.googleSignIn,
        trips: r.trips,
        members: r.members,
        expires: r.expires,
        retention: r.retention,
        sharing: r.sharing,
        shared: r.shared,
      });
      accountOwner.current = r.user?.username ?? null;
      workspaceKnown.current = true;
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
    if (privateDraft(t)) {
      error(
        "Remove private identifiers or financial records from your unfinished request before saving. The text is still in this page.",
      );
      return false;
    }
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
    latest.current = next;
    select(next);
    if (tab) go(tab);
    notice(
      demo
        ? message
          ? message.replace(/saved/gi, "updated") + " · Fictional example only"
          : "Updated in the fictional example"
        : !active
          ? message
            ? message.replace(/saved/gi, "updated") + " · This tab only"
            : "Updated in this tab only"
          : message
            ? message + " · Saved to your private trip"
            : "Saved to your private trip",
    );
    return true;
  }
  async function signedIn(r: Reply) {
    const signedInNotice = r.user?.provider === "google" ? "Signed in with Google"
      : r.user ? `Signed in as ${r.user.username}` : "Signed in";
    // A different sign-in must never carry an existing account's private copy
    // into the new account. Guest work stays in this tab throughout Google.
    if (active && r.user?.username !== active.username) {
      try {
        forgetDraft(sessionStorage);
      } catch {}
      pendingInput.current = false;
      setSaveAfterLogin(false);
      choose(r.trips[0] ?? newTrip());
      notice(signedInNotice);
      return;
    }
    if (active?.provider === "google" && r.user?.username === active.username) {
      setGoogleConfirmed(true);
      notice("Google sign-in confirmed.");
      return;
    }
    const requestedSave = saveAfterLogin;
    const joining = authContext === "join";
    setSaveAfterLogin(false);
    open(null);
    if (invite && joining && r.user) {
      // The traveler created an account or signed in to join this trip.
      await joinInvite(invite, r.user.username, r.trips);
    } else if (invite) {
      select(r.trips[0] ?? newTrip());
      if (r.user) void loadJoinPreview(invite, r.user.username);
      setDialog("invite");
    } else if (selected && !demo && privateDraft(selected)) {
      notice(
        "Signed in. Remove private identifiers from your unfinished text before it can be saved.",
      );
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
      if (r.user && (selected.planning || selected.intake)) {
        const stored = await send(
          { action: "save", trip: selected },
          r.user.username,
        );
        const saved = stored?.trips.find((t) => t.id === selected.id);
        if (saved) {
          latest.current = saved;
          select(saved);
          notice(
            "Signed in. Your unfinished request is saved; continue when ready.",
          );
        }
      } else
        notice("Signed in. Save this guest trip to keep it in your account.");
    } else if (r.trips.length && !demo && !pendingInput.current)
      choose(r.trips[0]);
    else notice(signedInNotice);
    if (r.recoveryCode) {
      setSignupCode(r.recoveryCode);
      setDialog("recovery");
    }
  }
  async function joinInvite(token: string, username: string, known: Trip[]) {
    const r = await send({ action: "accept", token }, username);
    if (!r) {
      setDialog("invite");
      return false;
    }
    const before = new Set(known.map((t) => t.id));
    const joined = r.trips.find((t) => !before.has(t.id));
    choose(joined ?? r.trips[0] ?? newTrip(), "Plan");
    setInvite("");
    setJoinPreview(undefined);
    notice(
      r.shared?.[joined?.id ?? ""]
        ? "You joined the trip. The shared details are at the top."
        : "You joined the trip",
    );
    return true;
  }
  // GL-044: finish what this tab was doing before its Google redirect.
  async function resumeAfterGoogle(pending: GoogleReturn) {
    const user = workspace.user;
    if (!user) return;
    if (pending.context === "erase") {
      setGoogleConfirmed(true);
      setDialog("erase");
      return;
    }
    if (pending.invite && pending.context === "join") {
      setInvite(pending.invite);
      setAuthContext("join");
      await joinInvite(pending.invite, user.username, workspace.trips);
      return;
    }
    const t = latest.current;
    if (t && !t.version && !demo && hasWork(t)) {
      if (privateDraft(t)) {
        notice(
          "Signed in. Remove private identifiers from your unfinished text before it can be saved.",
        );
        return;
      }
      const stored = await send({ action: "save", trip: t }, user.username);
      const saved = stored?.trips.find((x) => x.id === t.id);
      if (saved) {
        latest.current = saved;
        select(saved);
        notice("Signed in with Google. Your trip is saved.");
      }
      return;
    }
    notice("Signed in with Google");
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
    if (r) await signedIn(r);
  }
  async function cancelGoogle(cancelServer = true) {
    const flow = googleFlow.current ?? googleCancellation.current;
    googleFlow.current = null;
    googlePopup.current?.close();
    googlePopup.current = null;
    if (!cancelServer || !flow) {
      googleCancellation.current = null;
      setGooglePending(false);
      return;
    }
    googleCancellation.current = flow;
    setGoogleCancelling(true);
    setGoogleNotice("Cancelling Google sign-in…");
    try {
      await cancelGoogleFlow(flow);
      googleCancellation.current = null;
      setGoogleNotice(
        "Google sign-in cancelled. Close the Google window if your browser keeps it open.",
      );
    } catch (e) {
      if (e instanceof Error && e.name === "GoogleAlreadyCompleted")
        googleCancellation.current = null;
      setGoogleNotice("");
      error(e instanceof Error ? e.message : "Couldn’t confirm cancellation.");
    } finally {
      setGoogleCancelling(false);
      setGooglePending(!!googleCancellation.current);
    }
  }
  // GL-044: what a same-tab redirect cannot bring back. Planning and note
  // drafts return through the existing tab recovery (GL-020); confirmed
  // facts, schedules, checklists and selected files deliberately do not.
  function redirectLoses(t: Trip | null) {
    const items: string[] = [];
    // Unsent notes come back with tab recovery; selected files never do.
    if (pendingInput.current)
      items.push(
        t?.intake?.notes ? "any files you selected" : "selected files",
      );
    if (!t || demo || t.version) return items;
    // Tab recovery refuses text the privacy check flags (GL-022).
    if (privateDraft(t)) items.push(unfinishedDraft);
    if (Object.keys(t.facts).length || t.additionalStays?.length)
      items.push("the dates and hotels you entered");
    if (t.days.length) items.push("your Schedule of Stay");
    if (t.sources.length) items.push("reviewed documents");
    if (
      t.people.length > 1 ||
      t.people.some(
        (p) =>
          p.checked.length ||
          p.scopeConfirmed !== undefined ||
          p.name !== "Traveler 1",
      )
    )
      items.push("checklist answers");
    return items;
  }
  async function googleRedirect(confirmed = false) {
    if (busy) return;
    const t = latest.current ?? selected;
    const losing = redirectLoses(t);
    // Deleting an account needs no warning about tab-only work.
    if (!confirmed && dialog !== "erase" && losing.length) {
      setGoogleLosing(losing);
      return;
    }
    setGoogleLosing(null);
    setProblem("");
    setGooglePending(true);
    try {
      if (writer.current?.pending && (await writer.current.flush()) === false)
        throw Error(
          "Your latest change isn’t saved yet. Retry the save, then sign in with Google.",
        );
      const res = await fetch("/auth/google", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          ...(active
            ? { "X-Gateleaf-User": encodeURIComponent(active.username) }
            : {}),
        },
        body: "{}",
        signal: AbortSignal.timeout(20000),
      });
      const result = await res.json();
      if (
        !res.ok ||
        typeof result.url !== "string" ||
        typeof result.flow !== "string"
      )
        throw Error(
          result.error || "Google sign-in is unavailable. Please try again.",
        );
      const url = new URL(result.url);
      if (url.protocol !== "https:")
        throw Error("Google sign-in is unavailable. Please try again.");
      try {
        if (t && !demo)
          keepDraft(sessionStorage, t, active?.username ?? null, section);
        rememberGoogleReturn(sessionStorage, {
          flow: result.flow,
          context: dialog === "erase" ? "erase" : authContext,
          ...(invite && authContext === "join" && dialog !== "erase"
            ? { invite }
            : {}),
        });
      } catch {
        void cancelGoogleFlow(result.flow).catch(() => {});
        throw Error(
          "This browser is blocking storage, so Google can’t bring you back here. Use a username instead.",
        );
      }
      redirecting.current = true;
      location.assign(url.href);
    } catch (e) {
      setGooglePending(false);
      error(e instanceof Error ? e.message : "Google sign-in is unavailable.");
    }
  }
  async function googleSignIn() {
    if (googlePending || busy) return;
    setProblem("");
    setGoogleNotice("");
    setGoogleConfirmed(false);
    // In-app browsers (Instagram, WhatsApp and similar) often block or break
    // popups, so they use a same-tab redirect. Elsewhere, open the popup
    // during the click and fall back to the redirect if it is blocked.
    const popup = inAppBrowser(navigator.userAgent)
      ? null
      : window.open("about:blank", "_blank", "popup,width=520,height=700");
    if (!popup) {
      await googleRedirect();
      return;
    }
    popup.opener = null;
    googlePopup.current = popup;
    setGooglePending(true);
    try {
      const res = await fetch("/auth/google", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          ...(active
            ? { "X-Gateleaf-User": encodeURIComponent(active.username) }
            : {}),
        },
        body: "{}",
        signal: AbortSignal.timeout(20000),
      });
      const result = await res.json();
      if (
        !res.ok ||
        typeof result.url !== "string" ||
        typeof result.flow !== "string"
      )
        throw Error("Google sign-in is unavailable. Please try again.");
      const url = new URL(result.url);
      if (url.protocol !== "https:")
        throw Error("Google sign-in is unavailable. Please try again.");
      // Closing the dialog while the start request runs cancels this attempt.
      if (googlePopup.current !== popup) {
        try {
          await cancelGoogleFlow(result.flow);
        } catch (e) {
          error(
            e instanceof Error ? e.message : "Couldn’t confirm cancellation.",
          );
        }
        return;
      }
      googleFlow.current = result.flow;
      popup.location.assign(url.href);
    } catch (e) {
      if (googlePopup.current !== popup) return;
      void cancelGoogle(false);
      error(e instanceof Error ? e.message : "Google sign-in is unavailable.");
    }
  }
  useEffect(() => {
    finishGoogle.current = async (result: string, username?: string) => {
      if (!googleFlow.current || lock.current) return;
      if (result !== "google-success") {
        void cancelGoogle(false);
        error(googleError(result));
        return;
      }
      lock.current = true;
      setBusy(true);
      setProblem("");
      try {
        const r = await request();
        if (r.user?.provider !== "google" || r.user.username !== username) {
          void cancelGoogle(false);
          error(
            "The signed-in account changed. Your work is still in this tab. Start Google sign-in again.",
          );
          return;
        }
        void cancelGoogle(false);
        setWorkspace(r);
        accountOwner.current = r.user?.username ?? null;
        // signedIn may save the retained guest trip with the new identity.
        lock.current = false;
        await signedIn(r);
      } catch {
        error(
          "Couldn’t check Google sign-in. Keep this tab open and try again.",
        );
      } finally {
        lock.current = false;
        setBusy(false);
      }
    };
  });
  async function erase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      await send(
        active?.provider === "google"
          ? { action: "erase", confirmation: "DELETE" }
          : {
              action: "erase",
              password: String(
                new FormData(event.currentTarget).get("password"),
              ),
            },
      )
    ) {
      choose(newTrip());
      notice("Account deleted");
    }
  }
  if (!ready || !selected) return <Startup />;
  const trip = selected;
  // GL-041: before a companion starts a plan of their own, their Plan tab
  // shows the organizer's shared trip instead of a blank planner.
  const sharedHome =
    companionTrip &&
    section === "Plan" &&
    !!workspace.shared?.[trip.id] &&
    !trip.planning?.prompt &&
    !trip.planning?.plan &&
    ownPlan !== trip.id;
  const started =
    demo ||
    entered ||
    companionTrip ||
    section !== "Plan" ||
    !!trip.planning?.plan ||
    !!trip.sources.length ||
    !!trip.days.length;
  const badge = started ? checksBadge(trip) : undefined;
  // A plan named after the trip shows that title on the Plan tab itself, so
  // the header doesn't repeat it there.
  const titleBelow =
    section === "Plan" &&
    !!trip.planning?.plan &&
    trip.planning.plan.title.trim() === trip.title.trim();
  // Keep "After VFS" out of the way until someone has applied. It stays
  // visible while open, and for the rest of the visit once opened.
  const tabs: TabItem[] = sections
    .map((key, i) => ({ key, label: sectionLabels[key], icon: icons[i] }))
    .filter(
      ({ key }) =>
        key !== "Filing" ||
        section === "Filing" ||
        afterVisited === trip.id ||
        afterVfsStarted(trip),
    );
  const Screen =
    section === "Documents" || section === "Plan" ? null : screens[section];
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
    auth: () => openAuth("account"),
    plan: (prompt) => startPlanning(prompt),
  };
  const warning = problem && (
    <div className="problem" role="alert">
      <span>{problem}</span>
      <button type="button" aria-label="Dismiss" onClick={() => setProblem("")}>
        <X size={16} />
      </button>
    </div>
  );
  const updateIntake = (changes: Partial<NonNullable<Trip["intake"]>>) => {
    const current = latest.current ?? trip;
    autosave({
      ...current,
      intake: {
        notes: "",
        reviewRequested: false,
        ...current.intake,
        ...changes,
      },
    });
  };
  const startPlanning = (prompt: string) => {
    const current = latest.current ?? trip;
    autosave({
      ...current,
      planning: {
        ...current.planning,
        prompt: (
          prompt ||
          current.planning?.prompt ||
          "Help me plan a journey to Japan."
        ).slice(0, 6000),
      },
      intake: { notes: "", reviewRequested: false },
    });
    go("Plan");
    requestAnimationFrame(() =>
      document
        .getElementById("planning-prompt")
        ?.focus({ preventScroll: true }),
    );
  };
  async function openTrips() {
    if (active && !(await send())) return;
    open("trips");
  }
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
            onClick={() => go("Plan")}
            aria-label="Gateleaf home"
          >
            <Mark />
            Gateleaf
          </button>
          <nav className="row nav" aria-label="Gateleaf">
            <div className="nav-items">
              <button disabled={busy} onClick={openTrips}>
                <FolderOpen />
                My trips
              </button>
              <button
                ref={pricingButton}
                onClick={() => open("pricing")}
                aria-haspopup="dialog"
              >
                Pricing
              </button>
              <button
                className="help"
                aria-label="Help and privacy"
                onClick={() => open("privacy")}
              >
                <CircleHelp />
                <span>Help</span>
              </button>
            </div>
            {billingPreview?.current && <button ref={packsButton} className="primary top-up" type="button" aria-haspopup="dialog"
              onClick={() => { open("pricing"); setShowPacks(true); }}>Buy credits</button>}
            <button
              className={active ? "account" : "border-btn"}
              onClick={() => open(active ? "account" : "login")}
              ref={accountButton}
              aria-haspopup="dialog"
              aria-label={active?.provider === "google" ? "My account" : active ? `My account · ${active.username}` : undefined}
            >
              {active ? (
                <>
                  <span className="avatar" aria-hidden="true">
                    {active.provider === "google"
                      ? <UserRound size={17} />
                      : active.username.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="user">{active.provider === "google" ? "My account" : active.username}</span>
                  <ChevronDown aria-hidden="true" />
                </>
              ) : (
                "Sign in"
              )}
            </button>
            <MobileMenu
              toggle={menuToggle}
              items={[
                {
                  label: "My trips",
                  icon: <FolderOpen />,
                  select: openTrips,
                  disabled: busy,
                },
                {
                  label: "Pricing",
                  icon: <BadgeIndianRupee />,
                  select: () => open("pricing"),
                },
                {
                  label: "Help & privacy",
                  icon: <CircleHelp />,
                  select: () => open("privacy"),
                },
              ]}
            />
          </nav>
        </div>
      </header>
      <main id="content" className="shell" inert={busy}>
        {started ? (
          <>
            <div
              className={
                "tripHead row split" +
                (section === "Schedule" ? " schedule-trip-head" : "")
              }
            >
              <div>
                <div className="eyebrow">
                  {demo
                    ? "Fictional example"
                    : unavailable
                      ? "Open copy · This tab only"
                      : trip.version
                        ? "Private workspace"
                        : active
                          ? "Private draft"
                          : "Guest trip · This tab only"}
                </div>
                {titleBelow ? (
                  // The plan below already shows this title as its heading.
                  <h1 className="sr-only">{trip.title}</h1>
                ) : (
                  <button
                    className="tripName"
                    title={trip.title}
                    onClick={() => open("rename")}
                  >
                    <h1>{trip.title}</h1>
                    <ChevronDown />
                  </button>
                )}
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
                      openAuth("save");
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
            <TripTabs items={tabs} current={section} go={go} badge={badge} />
          </>
        ) : null}
        {!dialog && warning}
        {googleReturn && (
          <Notice good>
            You’re signed in with Google. You can close this window and return
            to your original Gateleaf tab, or continue here.
          </Notice>
        )}
        {companionTrip && (
          <SharedTrip
            key={"shared-" + trip.id}
            app={app}
            section={section}
            home={sharedHome}
            ownPlan={() => setOwnPlan(trip.id)}
          />
        )}
        <Guidance
          key={trip.id}
          app={app}
          section={section}
          started={started && section !== "Plan"}
        >
          {section === "Plan" && !sharedHome && (
            <Planner
              key={trip.id}
              app={app}
              storageAvailable={storageAvailable}
            />
          )}
          {/* The Plan home keeps one task; its quiet "I already have
              bookings" link opens this intake in the Documents tab. Stay
              mounted so selected files survive switching tabs. */}
          <div hidden={section !== "Documents"}>
            <Documents
              active={section === "Documents"}
              app={app}
              started={started}
              example={() => switchTrip(sample(), true)}
              onPlan={startPlanning}
              storageAvailable={storageAvailable}
              pendingNotes={trip.intake?.notes ?? ""}
              onPendingNotesChange={(notes) => updateIntake({ notes })}
              reviewRequested={trip.intake?.reviewRequested ?? false}
              onReviewRequestedChange={(reviewRequested) =>
                updateIntake({ reviewRequested })
              }
            />
          </div>
          {Screen && <Screen key={section} app={app} />}
        </Guidance>
        <footer className="row split">
          <span className="row">
            <Leaf /> Gateleaf · Japan trip planning and visa papers
          </span>
          <button onClick={() => open("privacy")}>Help &amp; privacy</button>
        </footer>
      </main>
      {info && !dialog && <Toast key={info} message={info} />}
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
        <AuthDialog
          mode={dialog}
          context={authContext}
          join={authContext === "join" ? joinPreview : undefined}
          google={{
            enabled: !!workspace.googleSignIn,
            pending: googlePending,
            cancelling: googleCancelling,
            notice: googleNotice,
            inApp: inAppBrowser(navigator.userAgent),
            losing: googleLosing,
            start: () => void googleSignIn(),
            confirmRedirect: () => void googleRedirect(true),
            cancelRedirect: () => setGoogleLosing(null),
            cancel: () => void cancelGoogle(),
          }}
          busy={busy}
          warning={warning}
          submit={authenticate}
          switchMode={(mode) => {
            setProblem("");
            setGoogleLosing(null);
            setDialog(mode);
          }}
          forgot={() => open("recovery")}
          retryJoin={() => {
            if (invite) void loadJoinPreview(invite, null);
          }}
          close={() => {
            if (googleCancelling) return;
            void cancelGoogle();
            setSaveAfterLogin(false);
            // Closing the join dialog declines the invitation for now; a
            // later sign-in must never join it without asking.
            if (authContext === "join") {
              setInvite("");
              setJoinPreview(undefined);
            }
            open(null);
          }}
        />
      )}
      {dialog === "erase" && (
        <Modal
          title="Delete account?"
          close={() => {
            if (googleCancelling) return;
            void cancelGoogle();
            open(null);
          }}
        >
          <p>
            All saved documents, filing records and access for this account will
            be removed. Other travelers keep their own copies.
          </p>
          <p>
            {deletionBilling.failed
              ? "We couldn’t check renewal status. "
              : deletionBilling.status?.subscription?.cancelAtPeriodEnd
                ? "Renewal is already stopped. "
                : deletionBilling.status?.subscription?.status === "active"
                  ? "Your plan renews automatically. "
                  : ""}
            Stop renewal and resolve pending payments before deleting your account.
            You will lose access to any remaining credits.{" "}
            <button type="button" className="link" disabled={busy || googlePending}
              onClick={() => open("pricing")}>Manage billing</button>{" "}
            or <a href="mailto:team@helion.agency">request deletion by email</a>.
          </p>
          {active?.provider === "google" && (
            <>
              <p>
                This deletes your Gateleaf account only. Your Google account and
                other apps are unaffected. Sign in with Google again if your
                last sign-in was more than ten minutes ago.
              </p>
              {workspace.googleSignIn && (
                <>
                  {googleNotice && <p role="status">{googleNotice}</p>}
                  {googleConfirmed && (
                    <Notice good>
                      Google sign-in confirmed. You can now confirm deletion.
                    </Notice>
                  )}
                  <button
                    className="border-btn"
                    disabled={busy || googlePending}
                    onClick={() => void googleSignIn()}
                  >
                    Sign in with Google again
                  </button>
                  {googlePending && (
                    <>
                      <p role="status">
                        Finish signing in with Google, then return here.
                      </p>
                      <button
                        className="link"
                        disabled={busy || googleCancelling}
                        onClick={() => void cancelGoogle()}
                      >
                        Cancel Google sign-in
                      </button>
                    </>
                  )}
                </>
              )}
            </>
          )}
          <form onSubmit={erase} className="stack">
            {warning}
            {active?.provider === "google" ? (
              <label>
                Type DELETE to confirm
                <input
                  name="confirmation"
                  autoComplete="off"
                  required
                  pattern="DELETE"
                  title="Type DELETE in capital letters"
                />
              </label>
            ) : (
              <label>
                Confirm password
                <input
                  type="password"
                  autoComplete="current-password"
                  name="password"
                  required
                />
              </label>
            )}
            <button className="danger" disabled={busy || googlePending}>
              Permanently delete account
            </button>
          </form>
        </Modal>
      )}
      <ResumeLandingCheckout enabled={!!active} />
      {dialog === "pricing" && (
        <Pricing
          preview={billingPreview}
          startWithCredits={showPacks}
          signIn={() => open("login")}
          close={() => {
            open(null);
            const fromAccount = pricingFromAccount.current;
            pricingFromAccount.current = false;
            requestAnimationFrame(() => {
              const opener = showPacks ? packsButton.current : fromAccount ? accountButton.current : pricingButton.current;
              // On a phone, the menu holds the Pricing action.
              (opener?.getClientRects().length ? opener : menuToggle.current)?.focus();
            });
          }}
        />
      )}
      {dialog === "account" && active && (
        <AccountDialog
          user={active}
          warning={warning}
          busy={busy}
          close={() => open(null)}
          pricing={() => {
            pricingFromAccount.current = true;
            open("pricing");
          }}
          recovery={() => open("recovery")}
          signOut={async () => {
            if (discardPending() && (await send({ action: "logout" }))) {
              choose(newTrip());
              notice("Signed out");
            }
          }}
          erase={() => open("erase")}
        />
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
                  <TripListRetention
                    expiry={workspace.expires[t.id]}
                    basis={workspace.retention?.[t.id]}
                  />
                )}
              </button>
              <button
                className="link"
                onClick={() => exportTrip(t)}
                aria-label={"Download a backup of " + t.title}
              >
                Download a backup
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
              {workspace.expires?.[t.id] && (
                <TripListWarning
                  trip={t}
                  expiry={workspace.expires[t.id]}
                  app={app}
                />
              )}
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
          title={joinTitle(
            joinPreview?.token === invite ? joinPreview : undefined,
          )}
          close={() => {
            setInvite("");
            setJoinPreview(undefined);
            open(null);
          }}
        >
          {warning}
          <InvitationPreview
            preview={joinPreview?.token === invite ? joinPreview : undefined}
            busy={busy}
            retry={() => void loadJoinPreview(invite, active.username)}
            accept={async () => {
              await joinInvite(invite, active.username, workspace.trips);
            }}
          />
        </Modal>
      )}
      {dialog === "privacy" && (
        <Modal title="Help & privacy" close={() => open(null)}>
          <section className="help-section">
            <h3>What Gateleaf does</h3>
            <p>
              Gateleaf helps you plan a Japan trip, check your travel dates and
              prepare your visa papers for VFS New Delhi.
            </p>
            <p>
              It never signs, submits or decides a visa application. You sign
              and hand in your application at VFS Global, and the Japanese
              embassy or consulate decides it. Check the latest requirements
              with VFS before you apply.
            </p>
          </section>
          <section className="help-section">
            <h3>What leaves your device</h3>
            <p>
              When you use AI, your text goes to the AI service named on the
              screen. Leave out passport numbers, bank details and other private
              identifiers.
            </p>
            <p>
              Gateleaf never keeps the files you upload. It keeps the details
              you confirm, with each file’s name and the matching excerpt,
              encrypted in your workspace.
            </p>
          </section>
          <section className="help-section">
            <h3>What is saved</h3>
            <p>
              When you’re signed in, your trip is saved privately and encrypted.
              Schedule edits, replies and unfinished plans save as you go. As a
              guest, your work stays in this browser tab.
            </p>
            <p>
              Unfinished plans and notes are also kept in this tab for up to 24
              hours, so a reload doesn’t lose them. They clear when you sign
              out. Files you chose need to be added again after a reload.
            </p>
          </section>
          <section className="help-section">
            <h3>How long trips are kept</h3>
            <p>
              Saved trips are kept until 30 days after your trip ends, and
              always at least 30 days after your last change. A trip with no
              dates yet is kept 90 days after your last change.
            </p>
            <p>
              The exact date shows on the trip and in My trips, with a warning
              from 7 days before. You can keep a trip longer at any time.
            </p>
            <p>
              To keep your own copy, choose Download a backup in My trips. The
              file contains your private details in readable form, so store it
              somewhere safe.
            </p>
          </section>
          <section className="help-section">
            <h3>Traveling together</h3>
            <p>
              People you add to your checklist are visible in your account. To
              give another adult a private space of their own, send an
              invitation.
            </p>
            <p>
              While you share, invited travelers see a read-only view of the
              plan outline, flights, hotels and Japan visa itinerary days.
              Documents and excerpts, the travelers you manage, checklists,
              filing records, notes and planning answers stay private. You can
              stop sharing at any time, and they can copy the shared details
              into their own trip.
            </p>
          </section>
          {metricsEnabled && (
            <section className="help-section">
              <h3>Usage counts</h3>
              <p>
                Gateleaf counts visits to each step and broad timing ranges. The
                totals contain no account IDs or document details. We honor Do
                Not Track and Global Privacy Control.
              </p>
            </section>
          )}
          <section className="help-section">
            <h3>Need help?</h3>
            <p>
              <a href="mailto:team@helion.agency">Email Helion</a> for help with
              Gateleaf. Please don’t email travel documents.
            </p>
          </section>
          <button className="border-btn" onClick={() => open(null)}>
            <LockKeyhole />
            Got it
          </button>
        </Modal>
      )}
    </>
  );
}
