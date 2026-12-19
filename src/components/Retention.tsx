import { useEffect, useState } from "react";
import type { RetentionBasis, Trip } from "@/lib/types";
import { fmt } from "@/lib/trip";
import { validDate } from "@/lib/stays";
import {
  keptUntil,
  retentionReason,
  warningWindow,
  day,
} from "@/lib/retention";
import { download, Notice, tripDates, type App } from "./shared";
import styles from "./Retention.module.css";

export function expiresOn(expiry: number) {
  return new Date(expiry).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
export function exportTrip(t: Trip) {
  if (
    confirm(
      "This JSON backup includes private details, document excerpts and filing history in plain text. Keep it on a trusted device. Restore it from My trips. Original files and invitations are excluded.",
    )
  ) {
    download("Gateleaf-private-trip.json", JSON.stringify(t, null, 2));
  }
}
export function OpenCopy({ trip }: { trip: Trip }) {
  return (
    <Notice>
      <strong>{trip.title}</strong> is no longer in your workspace. Download the
      copy in this tab before leaving.{" "}
      <button className="link" onClick={() => exportTrip(trip)}>
        Download JSON backup
      </button>
    </Notice>
  );
}
function useNow() {
  const [now, tick] = useState(() => Date.now());
  useEffect(() => {
    const update = () => tick(Date.now());
    const interval = setInterval(update, 60_000);
    window.addEventListener("focus", update);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", update);
    };
  }, []);
  return now;
}
// Calendar days in the traveler's own time zone: "today", "tomorrow" or
// "in 5 days".
function daysLeft(expiry: number, now: number) {
  const midnight = (time: number) => {
    const date = new Date(time);
    return new Date(
      date.getFullYear(),
      date.getMonth(),
      date.getDate(),
    ).getTime();
  };
  const days = Math.round((midnight(expiry) - midnight(now)) / day);
  return days <= 0 ? "today" : days === 1 ? "tomorrow" : "in " + days + " days";
}
// GL-042: the open trip states its deletion date and reason plainly. From
// seven days before deletion it warns, with Keep longer one tap away.
export function Retention({
  trip,
  expiry,
  app,
}: {
  trip: Trip;
  expiry: number;
  app: App;
}) {
  const now = useNow();
  const date = keptUntil(expiry);
  const reason = retentionReason(app.workspace.retention?.[trip.id]);
  if (expiry > now && expiry - now <= warningWindow)
    return (
      <div className="retention">
        <Notice>
          <span>
            <strong>
              This trip will be deleted on {expiresOn(expiry)} (
              {daysLeft(expiry, now)}).
            </strong>{" "}
            Keep it longer or download a backup.
          </span>
          <span className={"row wrap " + styles.actions}>
            <ExtendTrip trip={trip} expiry={expiry} app={app} quick />
            <button className="link" onClick={() => exportTrip(trip)}>
              Download JSON backup
            </button>
          </span>
        </Notice>
      </div>
    );
  return (
    <div className="retention">
      {expiry > now ? (
        <small className="muted">
          Kept until {date}
          {reason ? " (" + reason + ")" : ""}
        </small>
      ) : (
        <Notice>
          This trip has expired. Download your open copy before leaving.{" "}
          <button className="link" onClick={() => exportTrip(trip)}>
            Download JSON backup
          </button>
        </Notice>
      )}
      {expiry > now && <ExtendTrip trip={trip} expiry={expiry} app={app} />}
    </div>
  );
}

// My trips: the date inside each trip's button, and a warning row beside it.
export function TripListRetention({
  expiry,
  basis,
}: {
  expiry: number;
  basis?: RetentionBasis;
}) {
  const now = useNow();
  if (expiry <= now)
    return <small className={styles.warning}>Due for deletion</small>;
  if (expiry - now <= warningWindow)
    return (
      <small className={styles.warning}>
        Deletes {keptUntil(expiry)} ({daysLeft(expiry, now)})
      </small>
    );
  const reason = retentionReason(basis);
  return (
    <small className="muted">
      Kept until {keptUntil(expiry)}
      {reason ? " · " + reason : ""}
    </small>
  );
}
export function TripListWarning({
  trip,
  expiry,
  app,
}: {
  trip: Trip;
  expiry: number;
  app: App;
}) {
  const now = useNow();
  if (expiry <= now || expiry - now > warningWindow) return null;
  return (
    <div className={"retention " + styles.row}>
      <ExtendTrip trip={trip} expiry={expiry} app={app} quick />
    </div>
  );
}

export function RestoreTrip({
  restore,
  busy,
}: {
  restore: (t: Trip) => Promise<void>;
  busy: boolean;
}) {
  const [copy, setCopy] = useState<Trip>();
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  return (
    <details>
      <summary>Restore from a backup</summary>
      <div className="stack small">
        <p>
          Use a private backup you trust. This creates a separate trip with your
          saved details, checklist and filing history. Original uploads and
          group access are excluded.
        </p>
        <label>
          Gateleaf backup (.json)
          <input
            disabled={busy || reading}
            type="file"
            accept=".json,application/json"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              setError("");
              setCopy(undefined);
              setReading(true);
              try {
                // Legacy exports were pretty-printed, so allow extra whitespace.
                if (file.size > 6 * 1024 * 1024) throw Error();
                const { recoverTrip } = await import("@/lib/restore");
                setCopy(recoverTrip(await file.text()));
              } catch {
                setError(
                  "That file couldn’t be restored. Choose a complete Gateleaf trip backup in JSON format.",
                );
              } finally {
                setReading(false);
              }
            }}
          />
        </label>
        {reading && <span role="status">Checking the backup…</span>}
        {error && <p role="alert">{error}</p>}
        {copy && (
          <>
            <strong>{copy.title}</strong>
            <p>
              {tripDates(copy)} · {copy.people.length} traveler(s) ·{" "}
              {copy.filings.length} filed copies. Check the details against your
              originals before using them.
            </p>
            <button
              className="border-btn"
              disabled={busy}
              onClick={() => restore(copy)}
            >
              Restore as a new trip
            </button>
          </>
        )}
      </div>
    </details>
  );
}

function localDate(date: Date) {
  return new Date(+date - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
}
export function ExtendTrip({
  trip,
  expiry,
  app,
  quick = false,
}: {
  trip: Trip;
  expiry: number;
  app: App;
  quick?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const next = new Date(expiry);
  next.setDate(next.getDate() + 1);
  const min = localDate(next);
  next.setDate(next.getDate() + 29);
  const fallback = localDate(next);
  const departure = trip.facts.returnDate;
  const suggested =
    validDate(departure) && departure > fallback ? departure : fallback;
  async function extend(end: string) {
    if (!validDate(end) || end < min) return;
    const expires = +new Date(end + "T23:59:59");
    const result = await app.send({
      action: "extend",
      tripId: trip.id,
      expires,
      previous: expiry,
    });
    if (result) {
      setOpen(false);
      app.notice("Trip kept until " + fmt(end));
    }
  }
  return open ? (
    <form
      className="stack small"
      onSubmit={async (e) => {
        e.preventDefault();
        await extend(String(new FormData(e.currentTarget).get("end")));
      }}
    >
      <label>
        Keep this private trip through
        <input
          type="date"
          min={min}
          required
          name="end"
          defaultValue={suggested}
        />
      </label>
      <div className="row wrap">
        <button className="border-btn" disabled={app.busy}>
          Extend storage
        </button>
        <button type="button" className="link" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  ) : quick ? (
    <>
      <button
        className="border-btn compact"
        disabled={app.busy}
        aria-label={"Keep " + trip.title + " until " + fmt(fallback)}
        onClick={() => void extend(fallback)}
      >
        Keep until {fmt(fallback)}
      </button>
      <button className="link" onClick={() => setOpen(true)}>
        Keep longer
      </button>
    </>
  ) : (
    <button className="link" onClick={() => setOpen(true)}>
      Keep longer
    </button>
  );
}
