import { useEffect, useState } from "react";
import type { Trip } from "@/lib/types";
import { fmt } from "@/lib/trip";
import { validDate } from "@/lib/stays";
import { download, Notice, tripDates, type App } from "./shared";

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
export function Retention({
  trip,
  expiry,
  app,
}: {
  trip: Trip;
  expiry: number;
  app: App;
}) {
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
  const date = expiresOn(expiry);
  return (
    <div className="retention">
      {expiry - now > 7 * 86400000 ? (
        <small className="muted">Auto-deletes {date} unless edited</small>
      ) : (
        <Notice>
          {expiry > now
            ? "This trip is due for deletion on " +
              date +
              ". Save a private copy before then."
            : "This trip has expired. Download your open copy before leaving."}{" "}
          <button className="link" onClick={() => exportTrip(trip)}>
            Download JSON backup
          </button>
        </Notice>
      )}
      {expiry > now && <ExtendTrip trip={trip} expiry={expiry} app={app} />}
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
}: {
  trip: Trip;
  expiry: number;
  app: App;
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
  return open ? (
    <form
      className="stack small"
      onSubmit={async (e) => {
        e.preventDefault();
        const end = String(new FormData(e.currentTarget).get("end"));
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
          app.notice("Trip kept through " + fmt(end));
        }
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
  ) : (
    <button className="link" onClick={() => setOpen(true)}>
      Keep longer
    </button>
  );
}
