import { useEffect, useState } from "react";
import type { Trip } from "@/lib/types";
import { download, Notice } from "./shared";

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
      "This copy includes private trip details, document excerpts and filing history in plain text. Save it only on a trusted device.",
    )
  ) {
    download("Gateleaf-private-trip.json", JSON.stringify(t, null, 2));
  }
}
export function Retention({ trip, expiry }: { trip: Trip; expiry: number }) {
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
  return expiry - now > 7 * 86400000 ? (
    <small className="muted">Auto-deletes {date} unless edited</small>
  ) : (
    <Notice>
      {expiry > now
        ? "This trip is due for deletion on " +
          date +
          ". Save a private copy before then."
        : "This trip has expired. Download your open copy before leaving."}{" "}
      <button className="link" onClick={() => exportTrip(trip)}>
        Download trip
      </button>
    </Notice>
  );
}
