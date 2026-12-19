import { useEffect, useMemo, useRef, useState } from "react";
import {
  Copy,
  Download,
  Link2,
  LoaderCircle,
  MessageCircle,
  Share2,
} from "lucide-react";
import type { PlanningPlan } from "@/lib/planning";
import {
  privateShareMessage,
  samePlan,
  shareDate,
  sharedPlanFrom,
  sharedPlanIsPrivate,
  shareText,
  whatsappShareUrl,
  type SharedPlan,
} from "@/lib/plan-share";
import { download, Modal } from "./shared";
import styles from "./PlanShare.module.css";

type Link = { url: string; token: string; plan: SharedPlan; expires: number };
// A prepared file remembers the outline it shows, so an edit is never stale.
type Pdf = { file: File; missingCharacters: boolean; source: SharedPlan };

const canShareFiles = () => {
  try {
    return (
      typeof navigator.canShare === "function" &&
      navigator.canShare({
        files: [new File([""], "plan.pdf", { type: "application/pdf" })],
      })
    );
  } catch {
    return false;
  }
};
const jsonHeaders = (username: string | null): HeadersInit => ({
  "Content-Type": "application/json",
  // The server rejects the request if another tab switched accounts.
  ...(username ? { "X-Gateleaf-User": encodeURIComponent(username) } : {}),
});
const missingNote =
  "A few characters, such as emoji, can’t be printed and were left out of the PDF.";

async function makePdf(plan: SharedPlan): Promise<Pdf> {
  const { planPdf } = await import("@/lib/plan-pdf");
  const pdf = await planPdf(plan);
  return {
    file: new File([new Uint8Array(pdf.bytes)], pdf.fileName, {
      type: "application/pdf",
    }),
    missingCharacters: pdf.missingCharacters,
    source: plan,
  };
}

// Download, share sheet and read-only link for the visible provisional plan
// (GL-051–GL-053). Only the outline leaves this component: never the prompt,
// brief, documents, people or account details.
export default function PlanShare({
  plan,
  tripId,
  tripSaved,
  username,
  demo,
  onSignIn,
}: {
  plan: PlanningPlan;
  tripId: string;
  // The trip exists on the server (signed in and saved at least once).
  tripSaved: boolean;
  username: string | null;
  demo: boolean;
  onSignIn: () => void;
}) {
  const shared = useMemo(() => sharedPlanFrom(plan), [plan]);
  const flagged = useMemo(() => sharedPlanIsPrivate(shared), [shared]);
  const [downloading, setDownloading] = useState(false);
  const [note, setNote] = useState("");
  const [open, setOpen] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [pdf, setPdf] = useState<Pdf | null>(null);
  const [pdfProblem, setPdfProblem] = useState("");
  // The owner's link for this trip, keyed so a result for another account or
  // trip is never shown. Undefined while it is being checked.
  const key = `${username ?? ""}/${tripId}`;
  const eligible = open && !!username && !demo && tripSaved;
  const [found, setFound] = useState<{ key: string; link: Link | null }>();
  const link = found?.key === key ? found.link : undefined;
  const [working, setWorking] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);
  const [status, setStatus] = useState("");
  const [problem, setProblem] = useState("");
  const loading = eligible && link === undefined && !problem;
  const generation = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  const create = useRef<HTMLButtonElement>(null);
  const owner = useRef(username);
  useEffect(() => {
    owner.current = username;
  });

  // Share sheets must open in the tap itself, so the file is prepared as the
  // dialog opens rather than after the tap on Share PDF.
  function openDialog() {
    const supported = canShareFiles();
    const run = ++generation.current;
    setSheet(supported);
    setStatus("");
    setProblem("");
    setConfirmStop(false);
    setPdf(null);
    setPdfProblem("");
    setOpen(true);
    if (!supported || flagged) return;
    makePdf(shared)
      .then((result) => generation.current === run && setPdf(result))
      .catch(
        () =>
          generation.current === run &&
          setPdfProblem("Couldn’t prepare the PDF. Close this and try again."),
      );
  }
  function closeDialog() {
    generation.current++;
    setOpen(false);
  }

  // A signed-in owner sees the trip's existing link after reloads too.
  useEffect(() => {
    if (!eligible) return;
    const controller = new AbortController();
    fetch("/api/share?trip=" + encodeURIComponent(tripId), {
      headers: jsonHeaders(username),
      signal: controller.signal,
    })
      .then(async (response) => {
        const result = await response.json().catch(() => null);
        if (!response.ok) throw Error(result?.error);
        setFound({ key, link: result?.link ?? null });
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setProblem(
          error instanceof Error && error.message
            ? error.message
            : "Couldn’t check for an existing link. Try again.",
        );
      });
    return () => controller.abort();
  }, [eligible, key, tripId, username]);

  async function downloadPdf() {
    setDownloading(true);
    setNote("");
    try {
      const result = pdf?.source === shared ? pdf : await makePdf(shared);
      download(
        result.file.name,
        new Uint8Array(await result.file.arrayBuffer()),
      );
      if (result.missingCharacters) setNote(missingNote);
    } catch {
      setNote("Couldn’t prepare the PDF. Check your connection and try again.");
    } finally {
      setDownloading(false);
    }
  }

  async function sharePdf() {
    if (pdf?.source !== shared) return;
    setProblem("");
    try {
      await navigator.share({
        files: [pdf.file],
        title: shared.title,
        text: shareText(shared, link?.url),
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setProblem(
        "Your browser couldn’t open the share sheet. Download the PDF and attach it instead.",
      );
    }
  }

  async function request(body: object) {
    const response = await fetch("/api/share", {
      method: "POST",
      headers: jsonHeaders(username),
      body: JSON.stringify(body),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok)
      throw Error(
        result?.error ??
          "Sharing is temporarily unavailable. Your plan is unchanged; try again.",
      );
    return result;
  }

  async function share() {
    setWorking(true);
    setProblem("");
    setStatus("");
    try {
      const result = await request({
        action: "share",
        trip: tripId,
        plan: shared,
      });
      if (owner.current !== username) return;
      setFound({ key, link: result });
      requestAnimationFrame(() => input.current?.focus());
      setStatus(
        result.created
          ? "Link created."
          : "Shared plan updated. The same link now shows this version.",
      );
    } catch (error) {
      setProblem(
        error instanceof Error && error.name !== "TypeError"
          ? error.message
          : "Couldn’t reach Gateleaf. Check your connection and try again.",
      );
    } finally {
      setWorking(false);
    }
  }

  async function stop() {
    if (!link) return;
    setWorking(true);
    setProblem("");
    try {
      await request({ action: "stop", token: link.token });
      setFound({ key, link: null });
      setConfirmStop(false);
      setStatus("Sharing stopped. The link no longer works for anyone.");
      requestAnimationFrame(() => create.current?.focus());
    } catch (error) {
      setProblem(
        error instanceof Error && error.name !== "TypeError"
          ? error.message
          : "Couldn’t reach Gateleaf. Check your connection and try again.",
      );
    } finally {
      setWorking(false);
    }
  }

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.url);
      setStatus("Link copied.");
    } catch {
      input.current?.select();
      setStatus("Select the link above and copy it.");
    }
  }

  async function shareLink() {
    if (!link) return;
    try {
      await navigator.share({
        title: shared.title,
        text: shareText(shared),
        url: link.url,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setProblem(
        "Your browser couldn’t open the share sheet. Copy the link instead.",
      );
    }
  }

  const changed = link && !samePlan(link.plan, shared);
  const pdfSection = (
    <section className={styles.section} aria-labelledby="share-pdf">
      <h3 id="share-pdf">Send the PDF</h3>
      {sheet ? (
        <>
          <p>Opens your phone’s share sheet. Choose WhatsApp to send it.</p>
          <button
            type="button"
            className="primary"
            disabled={!pdf || flagged}
            onClick={() => void sharePdf()}
          >
            {pdf || flagged || pdfProblem ? (
              <Share2 />
            ) : (
              <LoaderCircle className="spin" />
            )}
            {pdf || flagged || pdfProblem ? "Share PDF…" : "Preparing PDF…"}
          </button>
          {pdfProblem && <p role="alert">{pdfProblem}</p>}
          {pdf?.missingCharacters && <p>{missingNote}</p>}
        </>
      ) : (
        <>
          <p>Download it, then attach it in WhatsApp or email.</p>
          <button
            type="button"
            className="border-btn"
            disabled={downloading}
            onClick={() => void downloadPdf()}
          >
            {downloading ? <LoaderCircle className="spin" /> : <Download />}
            {downloading ? "Preparing PDF…" : "Download PDF"}
          </button>
        </>
      )}
    </section>
  );
  const linkSection = (
    <section className={styles.section} aria-labelledby="share-link">
      <h3 id="share-link">Share a link</h3>
      {demo ? (
        <p>Links aren’t available for the fictional example.</p>
      ) : !username ? (
        <>
          <p>
            Anyone can open a link without an account. Links belong to your
            Gateleaf account, so you can stop sharing at any time.
          </p>
          <button
            type="button"
            className="border-btn"
            onClick={() => {
              closeDialog();
              onSignIn();
            }}
          >
            <Link2 /> Sign in to create a link
          </button>
        </>
      ) : !tripSaved ? (
        <p role="status">
          Your trip is still saving. Wait for “Draft saved”, then create the
          link.
        </p>
      ) : loading ? (
        <p role="status">
          <LoaderCircle className="spin" /> Checking for an existing link…
        </p>
      ) : link ? (
        <>
          <label className={styles.linkField}>
            Your link
            <input
              ref={input}
              readOnly
              value={link.url}
              onFocus={(event) => event.target.select()}
            />
          </label>
          <div className={styles.buttons}>
            <a
              className={styles.whatsapp}
              href={whatsappShareUrl(
                shareText(shared, link.url, { whatsapp: true }),
              )}
              target="_blank"
              rel="noopener noreferrer"
            >
              <MessageCircle /> Share on WhatsApp
            </a>
            <button
              type="button"
              className="border-btn"
              onClick={() => void copy()}
            >
              <Copy /> Copy link
            </button>
            {sheet && (
              <button
                type="button"
                className="border-btn"
                onClick={() => void shareLink()}
              >
                <Share2 /> Share link…
              </button>
            )}
          </div>
          <p>
            Anyone with this link can view the plan until{" "}
            <strong>{shareDate(link.expires)}</strong>, unless you stop sharing
            or delete this trip first.
          </p>
          {changed && (
            <div className={styles.changed}>
              <p>Your plan has changed since you shared it.</p>
              <button
                type="button"
                className="border-btn compact"
                disabled={working || flagged}
                onClick={() => void share()}
              >
                Update the shared plan
              </button>
            </div>
          )}
          {confirmStop ? (
            <div className={styles.changed}>
              <p>
                Stop sharing? People who open the link will see that it’s no
                longer available.
              </p>
              <div className={styles.buttons}>
                <button
                  type="button"
                  className="danger compact"
                  disabled={working}
                  onClick={() => void stop()}
                >
                  Stop sharing
                </button>
                <button
                  type="button"
                  className="border-btn compact"
                  disabled={working}
                  onClick={() => setConfirmStop(false)}
                >
                  Keep sharing
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="link red"
              disabled={working}
              onClick={() => setConfirmStop(true)}
            >
              Stop sharing this link
            </button>
          )}
        </>
      ) : (
        <>
          <p>
            Creates a read-only page with these ideas. Anyone with the link can
            view it for 30 days, unless you stop sharing or delete this trip
            first.
          </p>
          <button
            ref={create}
            type="button"
            className="border-btn"
            disabled={working || flagged}
            onClick={() => void share()}
          >
            {working ? <LoaderCircle className="spin" /> : <Link2 />}
            {working ? "Creating link…" : "Create share link"}
          </button>
        </>
      )}
    </section>
  );

  return (
    <div className={styles.share}>
      <div className={styles.buttons}>
        <button
          type="button"
          className="border-btn"
          disabled={downloading}
          onClick={() => void downloadPdf()}
        >
          {downloading ? <LoaderCircle className="spin" /> : <Download />}
          {downloading ? "Preparing PDF…" : "Download PDF"}
        </button>
        <button
          type="button"
          className="border-btn"
          aria-haspopup="dialog"
          onClick={openDialog}
        >
          <Share2 /> Share
        </button>
      </div>
      {note && (
        <p className={styles.note} role="status">
          {note}
        </p>
      )}
      {open && (
        <Modal title="Share your plan" close={closeDialog}>
          <p>
            Shares the title and day-by-day ideas only: not your request,
            answers, documents or account. Nothing in it is booked.
          </p>
          {flagged && (
            <p className={styles.problem} role="alert">
              {privateShareMessage}
            </p>
          )}
          {sheet ? (
            <>
              {pdfSection}
              {linkSection}
            </>
          ) : (
            <>
              {linkSection}
              {pdfSection}
            </>
          )}
          {status && (
            <p className={styles.status} role="status">
              {status}
            </p>
          )}
          {problem && (
            <p className={styles.problem} role="alert">
              {problem}
            </p>
          )}
        </Modal>
      )}
    </div>
  );
}
