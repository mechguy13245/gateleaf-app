import { useEffect, useRef } from "react";
import type { SaveStatus } from "@/lib/drafts";
import type { Metric } from "@/lib/metrics";
import type { Trip } from "@/lib/types";
import type { Section } from "./shared";

export const metricsEnabled = process.env.NEXT_PUBLIC_GATELEAF_METRICS === "1";

export function useMetrics(
  trip: Trip | null,
  section: Section,
  demo: boolean,
  status: SaveStatus,
) {
  const sent = useRef(new Set<Metric>());
  const start = useRef(0);
  const initialTrip = useRef("");
  useEffect(() => {
    if (
      !metricsEnabled ||
      !trip ||
      demo ||
      navigator.doNotTrack === "1" ||
      ("globalPrivacyControl" in navigator && navigator.globalPrivacyControl)
    )
      return;
    const record = (event: Metric) => {
      if (sent.current.has(event)) return;
      sent.current.add(event);
      void fetch("/api/metrics", {
        method: "POST",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        keepalive: true,
        headers: { "X-Gateleaf-Event": event },
      }).catch(() => {});
    };
    if (!sent.current.size) {
      start.current = performance.now();
      initialTrip.current = trip.id;
      record(trip.version ? "returning" : "opened");
    }
    if (status === "error") record("draft_error");
    if (section === "Schedule") record("schedule");
    if (section === "Travelers") record("checklist");
    if (section === "Filing") record("filing");
    if (sent.current.has("opened") && trip.id === initialTrip.current) {
      const elapsed = performance.now() - start.current;
      if (trip.version) record("saved");
      if (
        (Object.keys(trip.facts).length ||
          trip.days.length ||
          trip.people.some((p) => p.scopeConfirmed)) &&
        !sent.current.has("first_under_60s") &&
        !sent.current.has("first_later")
      )
        record(elapsed < 60_000 ? "first_under_60s" : "first_later");
      if (
        trip.reviewed &&
        !sent.current.has("review_under_5m") &&
        !sent.current.has("review_later")
      )
        record(elapsed < 300_000 ? "review_under_5m" : "review_later");
      if (trip.lastPrint.length) record("reviewed_pdf");
    }
    const guided = () => record("guided_fix");
    window.addEventListener("gateleaf:guidance", guided);
    return () => window.removeEventListener("gateleaf:guidance", guided);
  }, [demo, trip, section, status]);
}
