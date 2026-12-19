import { useState } from "react";
import {
  ArrowRight,
  BedDouble,
  CalendarDays,
  Check,
  Copy,
  LockKeyhole,
  MapPinned,
  Plane,
  TriangleAlert,
} from "lucide-react";
import type { App, Section } from "./shared";
import { fmt } from "@/lib/trip";
import {
  changedSinceCopy,
  copySharedTrip,
  copyWouldReplace,
  hasSharedDetails,
} from "@/lib/shared-trip";
import type { SharedTrip as Shared } from "@/lib/types";
import styles from "./SharedTrip.module.css";

const sectionNames = {
  flights: "flight dates",
  stays: "stays",
  days: "itinerary",
  plan: "plan",
} as const;
function list(items: string[]) {
  return items.length < 2
    ? items.join("")
    : items.slice(0, -1).join(", ") + " and " + items.at(-1);
}
// Google aliases are random, so they are not shown as a person's name.
export function displayName(alias?: string) {
  return alias && !alias.includes("+") ? alias : "Your organizer";
}
export function possessive(name: string) {
  if (name === "Your organizer") return "your organizer’s";
  return name + (/s$/i.test(name) ? "’" : "’s");
}
// Only the generic fallback is capitalized; usernames keep their own case.
function capitalize(text: string) {
  return text.startsWith("your organizer") ? "Y" + text.slice(1) : text;
}
// The local calendar day a copy was made.
function copiedDay(copiedAt: string) {
  const time = Date.parse(copiedAt);
  return Number.isFinite(time)
    ? new Date(time).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : fmt(copiedAt.slice(0, 10));
}
function range(dates: string[]) {
  const sorted = [...dates].sort();
  if (!sorted.length) return "";
  return sorted.length === 1
    ? fmt(sorted[0])
    : fmt(sorted[0]) + " – " + fmt(sorted.at(-1));
}

function Flights({ shared }: { shared: Shared }) {
  const rows = (
    [
      ["departure", "Leave India"],
      ["arrival", "Arrive in Japan"],
      ["returnDate", "Leave Japan"],
    ] as const
  ).filter(([key]) => shared.flights[key]);
  if (!rows.length) return null;
  return (
    <div className={styles.fact}>
      <span className={styles.icon}>
        <Plane />
      </span>
      <div>
        <h3>Flights</h3>
        <dl className={styles.pairs}>
          {rows.map(([key, label]) => (
            <div key={key}>
              <dt>{label}</dt>
              <dd>{fmt(shared.flights[key])}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

function Stays({ shared }: { shared: Shared }) {
  if (!shared.stays.length) return null;
  return (
    <div className={styles.fact}>
      <span className={styles.icon}>
        <BedDouble />
      </span>
      <div>
        <h3>{shared.stays.length === 1 ? "Stay" : "Stays"}</h3>
        <ul className={styles.stays}>
          {shared.stays.map((stay, index) => (
            <li key={index}>
              <strong>{stay.hotel || "Accommodation to confirm"}</strong>
              <span>
                {stay.checkIn || stay.checkOut
                  ? fmt(stay.checkIn) + " – " + fmt(stay.checkOut)
                  : "Dates to confirm"}
              </span>
              {stay.contact && <span>{stay.contact}</span>}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function Plan({ shared, open }: { shared: Shared; open: boolean }) {
  const plan = shared.plan;
  if (!plan) return null;
  return (
    <details className={styles.more} open={open}>
      <summary>
        <MapPinned />
        <span>
          <strong>Plan</strong> · {plan.days.length}{" "}
          {plan.days.length === 1 ? "day" : "days"}
        </span>
      </summary>
      <div className={styles.body}>
        {plan.title !== shared.title && <h3>{plan.title}</h3>}
        <p className={styles.provisional}>
          Suggestions, not bookings. Check times, prices and opening days
          yourself.
        </p>
        {plan.summary && <p>{plan.summary}</p>}
        <ol className={styles.days}>
          {plan.days.map((d) => (
            <li key={d.day}>
              <span className={styles.dayNo}>
                Day {d.day} · {d.place}
              </span>
              <p>{d.activity}</p>
              {d.base && d.base !== d.place && (
                <small>Overnight in {d.base}</small>
              )}
            </li>
          ))}
        </ol>
        {plan.transport && (
          <p>
            <strong>Getting around:</strong> {plan.transport}
          </p>
        )}
        {!!plan.tips?.length && (
          <ul className={styles.tips}>
            {plan.tips.map((tip) => (
              <li key={tip}>{tip}</li>
            ))}
          </ul>
        )}
        {!!plan.assumptions.length && (
          <details>
            <summary>What this plan assumes</summary>
            <ul className={styles.tips}>
              {plan.assumptions.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </details>
  );
}

function Itinerary({ shared, open }: { shared: Shared; open: boolean }) {
  if (!shared.days.length) return null;
  return (
    <details className={styles.more} open={open}>
      <summary>
        <CalendarDays />
        <span>
          <strong>Itinerary</strong> · {shared.days.length}{" "}
          {shared.days.length === 1 ? "day" : "days"},{" "}
          {range(shared.days.map((d) => d.date))}
        </span>
      </summary>
      <div className={styles.body}>
        <ol className={styles.itinerary}>
          {shared.days.map((d, index) => (
            <li key={d.date + index}>
              <span className={styles.date}>{fmt(d.date)}</span>
              <div>
                <p>{d.activity || "No plans yet"}</p>
                {(d.accommodation || d.contact) && (
                  <small>
                    {[d.accommodation, d.contact].filter(Boolean).join(" · ")}
                  </small>
                )}
              </div>
            </li>
          ))}
        </ol>
      </div>
    </details>
  );
}

export default function SharedTrip({
  app,
  section,
  home,
  ownPlan,
}: {
  app: App;
  section: Section;
  // The companion's Plan tab before they start a plan of their own.
  home: boolean;
  ownPlan: () => void;
}) {
  const { trip, workspace } = app;
  const members = workspace.members[trip.id] ?? [];
  const self = members.find((m) => m.username === workspace.user?.username);
  const shared = workspace.shared?.[trip.id];
  const name = displayName(
    shared?.from ?? members.find((m) => m.owner)?.username,
  );
  const changes = shared ? changedSinceCopy(trip, shared) : [];
  const upToDate = !!trip.sharedCopy && !changes.length;
  const [expanded, setExpanded] = useState(false);
  const [confirming, setConfirming] = useState<string[] | null>(null);
  if (app.demo || !self || self.owner) return null;
  if (!shared) {
    if (workspace.sharing?.[trip.id] !== false) return null;
    return (
      <section
        className={styles.off}
        aria-label={"Shared by " + name}
        role="status"
      >
        <LockKeyhole />
        <p>
          {name} isn’t sharing trip details right now. Anything you copied stays
          in your trip, and your own documents and checklist are unchanged.
        </p>
      </section>
    );
  }
  const details = hasSharedDetails(shared);
  const compact = upToDate && !home && !expanded;
  async function copy() {
    if (!shared) return;
    const next = copySharedTrip(trip, shared, new Date().toISOString());
    if (
      await app.save(
        next,
        undefined,
        "Copied " + possessive(name) + " flights, stays and itinerary",
      )
    )
      setConfirming(null);
  }
  function start() {
    if (!shared) return;
    const replaced = copyWouldReplace(trip, shared);
    if (replaced.length) setConfirming(replaced.map((k) => sectionNames[k]));
    else void copy();
  }
  if (compact)
    return (
      <section className={styles.slim} aria-label={"Shared by " + name}>
        <Check />
        <p>
          <strong>Shared by {name}.</strong> You copied the trip details on{" "}
          {copiedDay(trip.sharedCopy!.copiedAt)}; they’re up to date.
        </p>
        <button className="link" onClick={() => setExpanded(true)}>
          View {possessive(name)} trip
        </button>
      </section>
    );
  const copiedOn = trip.sharedCopy ? copiedDay(trip.sharedCopy.copiedAt) : "";
  return (
    <section className={styles.panel} aria-label={"Shared by " + name}>
      <div className={styles.head}>
        <div className="stack tiny">
          <span className="eyebrow">Shared by {name} · Read-only</span>
          <h2>{capitalize(possessive(name))} trip details</h2>
          {shared.title && shared.title !== trip.title && (
            <strong className={styles.title}>{shared.title}</strong>
          )}
          <p className="muted">
            You see {possessive(name)} plan, flights, hotels and itinerary as
            they change. Your own documents and checklist stay private.
          </p>
        </div>
        {upToDate && expanded && (
          <button className="link" onClick={() => setExpanded(false)}>
            Hide
          </button>
        )}
      </div>
      {details ? (
        <>
          {(Object.keys(shared.flights).length > 0 ||
            shared.stays.length > 0) && (
            <div className={styles.facts}>
              <Flights shared={shared} />
              <Stays shared={shared} />
            </div>
          )}
        </>
      ) : (
        <p className={styles.empty}>
          {name} hasn’t added a plan, flights or hotels yet. They’ll show up
          here automatically.
        </p>
      )}
      {details &&
        (Object.keys(shared.flights).length > 0 ||
          shared.stays.length > 0 ||
          shared.days.length > 0) && (
          <div
            className={
              styles.copy +
              (changes.length ? " " + styles.changed : "") +
              (upToDate ? " " + styles.done : "")
            }
          >
            {confirming ? (
              <div className="stack small" role="alert">
                <p>
                  <strong>
                    This replaces your {list(confirming)} with{" "}
                    {possessive(name)}.
                  </strong>{" "}
                  Your documents, checklist and filing records stay as they are.
                </p>
                <div className="row wrap">
                  <button
                    className="primary compact"
                    disabled={app.busy}
                    onClick={() => void copy()}
                  >
                    Replace with {possessive(name)} details
                  </button>
                  <button className="link" onClick={() => setConfirming(null)}>
                    Cancel
                  </button>
                </div>
              </div>
            ) : changes.length ? (
              <>
                <TriangleAlert />
                <p>
                  <strong>
                    {name} changed the{" "}
                    {list(changes.map((k) => sectionNames[k]))} after you copied
                    them on {copiedOn}.
                  </strong>{" "}
                  Your trip still has the earlier version.
                </p>
                <button
                  className="primary compact"
                  disabled={app.busy}
                  onClick={start}
                >
                  <Copy />
                  Copy the latest
                </button>
              </>
            ) : upToDate ? (
              <>
                <Check />
                <p>
                  <strong>Copied into your trip on {copiedOn}.</strong> Your
                  checks and visa itinerary use these details.
                </p>
                <div className="row wrap">
                  <button
                    className="border-btn compact"
                    onClick={() => app.go("Checks")}
                  >
                    Review checks <ArrowRight />
                  </button>
                  <button
                    className="border-btn compact"
                    onClick={() => app.go("Schedule")}
                  >
                    Visa itinerary <ArrowRight />
                  </button>
                </div>
              </>
            ) : (
              <>
                <p>
                  Copy the flights, stays and itinerary into your own trip so
                  your checks and visa itinerary use them.{" "}
                  {capitalize(possessive(name))} trip doesn’t change, and later
                  changes aren’t copied automatically.
                </p>
                <button className="primary" disabled={app.busy} onClick={start}>
                  <Copy />
                  Copy into my trip
                </button>
              </>
            )}
          </div>
        )}
      {details && (
        <>
          <Plan shared={shared} open={home || section === "Plan"} />
          <Itinerary
            shared={shared}
            open={section === "Schedule" || (home && !shared.plan)}
          />
        </>
      )}
      {home && (
        <button className="link" onClick={ownPlan}>
          Start a plan of your own <ArrowRight />
        </button>
      )}
    </section>
  );
}
