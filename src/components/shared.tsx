import { useEffect, useRef, type ReactNode } from "react";
import { X, ChevronRight, LoaderCircle, Check, CircleHelp } from "lucide-react";
import { fmt } from "@/lib/trip";
import type { Day, Trip, Action, Reply, Workspace } from "@/lib/types";
export const sections = [
  "Plan",
  "Documents",
  "Checks",
  "Schedule",
  "Travelers",
  "Filing",
] as const;
export type Section = (typeof sections)[number];
export type App = {
  trip: Trip;
  travelerId: string;
  selectTraveler: (id: string) => void;
  filingId?: string;
  selectFiling: (id: string) => void;
  scheduleUndo: { tripId: string; before: Day[]; after: Day[] } | null;
  setScheduleUndo: (undo: App["scheduleUndo"]) => void;
  workspace: Workspace;
  busy: boolean;
  demo: boolean;
  autosave: (next: Trip) => void;
  saveStatus: import("@/lib/drafts").SaveStatus;
  save: (next: Trip, section?: Section, message?: string) => Promise<boolean>;
  go: (section: Section) => void;
  notice: (message: string) => void;
  error: (message: string) => void;
  send: (action?: Action) => Promise<Reply | null>;
  auth: () => void;
  plan?: (prompt: string) => void;
  pendingInput: (hasInput: boolean) => void;
};
export function Modal({
  title,
  close,
  children,
  wide = false,
  className = "",
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    d.showModal();
    return () => {
      d.close();
      const remaining = document.querySelector("dialog[open]");
      if (
        opener?.isConnected &&
        opener.getClientRects().length > 0 &&
        (!remaining || remaining.contains(opener))
      )
        opener.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      className={wide ? `wide ${className}` : className}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        const controls = Array.from(
          event.currentTarget.querySelectorAll<HTMLElement>(
            "a[href],button,input,textarea,select,summary,[tabindex]",
          ),
        ).filter(
          (element) =>
            element.tabIndex >= 0 &&
            !element.matches(":disabled") &&
            !element.closest("[inert]") &&
            element.getClientRects().length > 0,
        );
        const first = controls[0];
        const last = controls.at(-1);
        if (event.shiftKey && document.activeElement === first && last) {
          event.preventDefault();
          last.focus();
        } else if (
          !event.shiftKey &&
          document.activeElement === last &&
          first
        ) {
          event.preventDefault();
          first.focus();
        }
      }}
      aria-label={title}
      onClick={(event) => {
        if (event.target === ref.current) close();
      }}
    >
      <div className="modalbody">
        <div className="row split modalhead">
          <h2>{title}</h2>
          <button
            className="icon"
            type="button"
            aria-label="Close"
            onClick={close}
          >
            <X />
          </button>
        </div>
        <div className="modalcontent">{children}</div>
      </div>
    </dialog>
  );
}
export function PanelTitle({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="panel-heading">
      <div className="row split">
        <h2>{title}</h2>
        {action}
      </div>
      {children && <div className="muted">{children}</div>}
    </div>
  );
}
export const spin = <LoaderCircle className="spin" size={17} />;
export function Notice({
  children,
  good = false,
}: {
  children: ReactNode;
  good?: boolean;
}) {
  return (
    <div className={"notice " + (good ? "good" : "")}>
      {good ? <Check /> : <CircleHelp />}
      <div>{children}</div>
    </div>
  );
}
export function Next({
  label,
  onClick,
  disabled = false,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button className="primary" disabled={disabled} onClick={onClick}>
      {label}
      <ChevronRight />
    </button>
  );
}
export function download(file: string, bytes: Uint8Array | string) {
  const mime = file.endsWith(".pdf")
    ? "application/pdf"
    : file.endsWith(".docx")
      ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      : file.endsWith(".json")
        ? "application/json"
        : "text/plain";
  const href = URL.createObjectURL(
    new Blob([typeof bytes === "string" ? bytes : new Uint8Array(bytes)], {
      type: mime,
    }),
  );
  const a = document.createElement("a");
  a.download = file;
  a.href = href;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 30000);
}
export const tripDates = (t: Trip) =>
  t.facts.arrival && t.facts.returnDate
    ? fmt(t.facts.arrival) + " – " + fmt(t.facts.returnDate)
    : "Dates to confirm";
