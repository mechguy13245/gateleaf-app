import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { Check, Menu, X, type LucideIcon } from "lucide-react";
import type { Section } from "./shared";

// The Gateleaf mark: a paper plane with a leaf. Used by the header and the
// startup screen, so both stay inline SVG with no image download.
export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 42 42" aria-hidden className={className}>
      <path d="M2 22 40 2 28 39 19 26 34 9 15 24Z" fill="currentColor" />
      <path d="M15 28C9 28 6 31 4 38c7 0 11-3 11-10Z" fill="#ca4a24" />
    </svg>
  );
}

// Shown while the workspace loads, including in the server-rendered HTML,
// so a slow connection sees the brand instead of a bare spinner. CSS only;
// the global reduced-motion rule stops the animation.
export function Startup() {
  return (
    <main className="startup" aria-busy="true">
      <div className="startup-mark" aria-hidden>
        <span className="startup-halo" />
        <svg viewBox="0 0 120 120" className="startup-trail">
          <path d="M8 108C18 102 24 90 40 76" />
        </svg>
        <Mark className="startup-plane" />
      </div>
      <p className="startup-name">Gateleaf</p>
      <p className="startup-status" role="status">
        Opening Gateleaf…
      </p>
    </main>
  );
}

// Keep a toast clear of what the person is doing. It sits bottom-centre
// above the safe area unless that would cover more of the controls on screen
// than the top would: the focused one counts most, and while typing the
// on-screen keyboard is assumed to hide the bottom.
function toastPlace(toast: HTMLElement) {
  const box = toast.getBoundingClientRect();
  const margin = 10;
  const zones = {
    bottom: [box.top - margin, box.bottom + margin],
    top: [0, box.height + 2 * margin + 12],
  } as const;
  const active =
    document.activeElement instanceof HTMLElement &&
    document.activeElement !== document.body
      ? document.activeElement
      : null;
  const typing = !!active?.matches(
    "input:not([type=checkbox]):not([type=radio]):not([type=file]), textarea, [contenteditable='true']",
  );
  const controls = document.querySelectorAll<HTMLElement>(
    ":is(header, main) :is(a[href], button, input, select, textarea, summary)",
  );
  const cost = ([top, bottom]: readonly [number, number]) => {
    let total = 0;
    for (const control of controls) {
      const r = control.getBoundingClientRect();
      if (
        r.width &&
        r.bottom > top &&
        r.top < bottom &&
        r.right > box.left &&
        r.left < box.right
      )
        total += control === active ? 10 : 1;
    }
    return total;
  };
  return cost(zones.top) < cost(zones.bottom) + (typing ? 10 : 0)
    ? "top"
    : "bottom";
}

export function Toast({ message }: { message: string }) {
  const toast = useRef<HTMLDivElement>(null);
  // Measure after the commit, once any focus move has happened, and before
  // paint so the toast never jumps. The parent keys the toast by its text.
  useLayoutEffect(() => {
    if (toast.current) toast.current.dataset.place = toastPlace(toast.current);
  }, []);
  return (
    <div className="toast" role="status" ref={toast}>
      <Check aria-hidden />
      <span>{message}</span>
    </div>
  );
}

export type TabItem = { key: Section; label: string; icon: LucideIcon };
export type Badge = { count: number; alert: boolean; label: string };

// Trip sections. On a narrow screen the row scrolls sideways: the edges fade
// when more tabs are hidden, and the selected tab is always scrolled into view.
export function TripTabs({
  items,
  current,
  go,
  badge,
}: {
  items: TabItem[];
  current: Section;
  go: (section: Section) => void;
  badge?: Badge;
}) {
  const nav = useRef<HTMLElement>(null);
  const [edges, setEdges] = useState({ start: false, end: false });
  const measure = useCallback(() => {
    const el = nav.current;
    if (!el) return;
    const start = el.scrollLeft > 2;
    const end = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setEdges((was) =>
      was.start === start && was.end === end ? was : { start, end },
    );
  }, []);
  useLayoutEffect(() => {
    const el = nav.current;
    const active = el?.querySelector<HTMLElement>("[aria-current]");
    if (el && active) {
      // Scroll the row only. scrollIntoView can also move the page.
      const pad = 28;
      const left = active.offsetLeft - pad;
      const right = active.offsetLeft + active.offsetWidth + pad;
      if (left < el.scrollLeft) el.scrollLeft = Math.max(0, left);
      else if (right > el.scrollLeft + el.clientWidth)
        el.scrollLeft = right - el.clientWidth;
    }
    const frame = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(frame);
  }, [current, items.length, badge?.count, measure]);
  useEffect(() => {
    const el = nav.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [measure]);
  return (
    <div
      className="tabs-wrap"
      data-start={edges.start || undefined}
      data-end={edges.end || undefined}
    >
      <nav
        className="tabs"
        aria-label="Trip sections"
        ref={nav}
        onScroll={measure}
      >
        {items.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            aria-current={current === key ? "page" : undefined}
            onClick={() => go(key)}
          >
            <Icon />
            {label}
            {key === "Checks" && badge && (
              <span className={"count" + (badge.alert ? " alert" : "")}>
                <span aria-hidden>{badge.count}</span>
                <span className="sr-only">{badge.label}</span>
              </span>
            )}
          </button>
        ))}
      </nav>
    </div>
  );
}

export type MenuItem = {
  label: string;
  icon: ReactNode;
  select: () => void;
  disabled?: boolean;
};

// Narrow screens fold My trips, Pricing and Help into one menu so the header
// stays a single row. Desktop keeps them inline.
export function MobileMenu({
  items,
  toggle,
}: {
  items: MenuItem[];
  toggle: RefObject<HTMLButtonElement | null>;
}) {
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const away = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!panel.current?.contains(target) && !toggle.current?.contains(target))
        setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      toggle.current?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [open, toggle]);
  return (
    <>
      <button
        ref={toggle}
        type="button"
        className="icon menu-toggle"
        aria-label="Menu"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((was) => !was)}
      >
        {open ? <X /> : <Menu />}
      </button>
      {open && (
        <div
          className="menu-panel"
          id={id}
          ref={panel}
          onBlur={(event) => {
            const next = event.relatedTarget as Node | null;
            if (
              next &&
              !event.currentTarget.contains(next) &&
              next !== toggle.current
            )
              setOpen(false);
          }}
        >
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              disabled={item.disabled}
              onClick={() => {
                // Dialogs return focus to the menu button, not a closed item.
                toggle.current?.focus();
                setOpen(false);
                item.select();
              }}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
