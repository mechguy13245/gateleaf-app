"use client";
import { useEffect, useState } from "react";
import { Download, LoaderCircle } from "lucide-react";
import type { SharedPlan } from "@/lib/plan-share";
import styles from "./share.module.css";

// Local formatting keeps the plan schema (and zod) out of the page's first load.
const localDate = (ms: number) =>
  new Date(ms).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

function save(bytes: Uint8Array, name: string) {
  const href = URL.createObjectURL(
    new Blob([new Uint8Array(bytes)], { type: "application/pdf" }),
  );
  const link = document.createElement("a");
  link.download = name;
  link.href = href;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 30_000);
}

// Recipients can keep a PDF copy. The signed-in owner, recognised only by the
// existing same-site session, can stop the link here as well as in the planner.
export function SharedPlanActions({
  token,
  plan,
  until,
}: {
  token: string;
  plan: SharedPlan;
  until: string;
}) {
  const [preparing, setPreparing] = useState(false);
  const [problem, setProblem] = useState("");
  const [owner, setOwner] = useState<number | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [ownerProblem, setOwnerProblem] = useState("");

  useEffect(() => {
    const request = new AbortController();
    void fetch("/api/share", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "owner", token }),
      signal: request.signal,
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((result) => {
        if (result?.owner && typeof result.expires === "number")
          setOwner(result.expires);
      })
      .catch(() => {});
    return () => request.abort();
  }, [token]);

  async function downloadPdf() {
    setPreparing(true);
    setProblem("");
    try {
      const { planPdf } = await import("@/lib/plan-pdf");
      const pdf = await planPdf(plan);
      save(pdf.bytes, pdf.fileName);
      if (pdf.missingCharacters)
        setProblem(
          "A few characters, such as emoji, can’t be printed and were left out of the PDF.",
        );
    } catch {
      setProblem(
        "Couldn’t prepare the PDF. Check your connection and try again.",
      );
    } finally {
      setPreparing(false);
    }
  }

  async function stop() {
    setStopping(true);
    setOwnerProblem("");
    try {
      const response = await fetch("/api/share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "stop", token }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok)
        throw Error(result?.error ?? "Couldn’t stop sharing. Try again.");
      setStopped(true);
      setConfirming(false);
    } catch (error) {
      setOwnerProblem(
        error instanceof Error && error.name !== "TypeError"
          ? error.message
          : "Couldn’t reach Gateleaf. Check your connection and try again.",
      );
    } finally {
      setStopping(false);
    }
  }

  return (
    <>
      <div className={styles.actions}>
        <button
          type="button"
          className={styles.darkButton}
          onClick={() => void downloadPdf()}
          disabled={preparing}
        >
          {preparing ? (
            <LoaderCircle className="spin" aria-hidden />
          ) : (
            <Download aria-hidden />
          )}
          {preparing ? "Preparing PDF…" : "Download PDF"}
        </button>
        <span className={styles.until}>Link works until {until}</span>
      </div>
      {problem && (
        <p className={styles.problem} role="status">
          {problem}
        </p>
      )}
      {owner !== null && (
        <div
          className={styles.ownerBar}
          role="region"
          aria-label="Your shared link"
        >
          {stopped ? (
            <p role="status">
              <strong>Sharing stopped.</strong> This link no longer works for
              anyone, including you.
            </p>
          ) : confirming ? (
            <>
              <p>
                <strong>Stop sharing this link?</strong> People who open it will
                see that it’s no longer available.
              </p>
              <div className={styles.ownerButtons}>
                <button
                  type="button"
                  className={styles.stopButton}
                  onClick={() => void stop()}
                  disabled={stopping}
                >
                  {stopping ? "Stopping…" : "Stop sharing"}
                </button>
                <button
                  type="button"
                  className={styles.quietButton}
                  onClick={() => setConfirming(false)}
                  disabled={stopping}
                >
                  Keep sharing
                </button>
              </div>
            </>
          ) : (
            <>
              <p>
                <strong>You shared this plan.</strong> Anyone with the link can
                view it until {localDate(owner)}.
              </p>
              <div className={styles.ownerButtons}>
                <button
                  type="button"
                  className={styles.quietButton}
                  onClick={() => setConfirming(true)}
                >
                  Stop sharing
                </button>
              </div>
            </>
          )}
          {ownerProblem && <p role="alert">{ownerProblem}</p>}
        </div>
      )}
    </>
  );
}
