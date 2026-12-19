import { execFile } from "node:child_process";
import { realpathSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { checkPrivacy, sensitiveMessage } from "./redaction";

export { sensitiveMessage } from "./redaction";

export type DocumentInput = {
  text?: string;
  file?: { bytes: Uint8Array; mime: string };
};
export type Prepared = {
  text: string;
  pages: Uint8Array[];
  // Local grounding only. Neither adapter includes this in its request.
  pageTexts?: string[];
};

// reader_* codes pause the whole review queue. file_reader means only the
// file decoder failed; pasted text still works, so the queue continues.
export type ReaderCode =
  "reader_access" | "reader_expired" | "reader_busy" | "file_reader";

export class ExtractionError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 413 | 422 | 503 = 422,
    readonly code?: ReaderCode,
  ) {
    super(message);
    this.name = "ExtractionError";
  }
}

// When Gateleaf's own decoder fails, the traveler's file is not the problem.
// Say so, and point to the input that does not need the decoder.
export const fileReaderMessage =
  "We couldn’t read this file just now. Paste the booking text instead — that works.";
const readerFailure = () =>
  new ExtractionError(fileReaderMessage, 503, "file_reader");

const MiB = 1024 * 1024;

// This is a best-effort check of text, not OCR. A scan still needs visual review.
export function rejectSensitive(text: string) {
  const { removeRecord, count } = checkPrivacy(text.normalize("NFKC"));
  if (removeRecord || count) throw new ExtractionError(sensitiveMessage);
}

const output = z.union([
  z.object({ error: z.string() }),
  z.object({
    pages: z.array(z.string().min(4)).min(1).max(12),
    pageTexts: z.array(z.string().max(128_000)).max(12).optional(),
  }),
]);

function real(target: string) {
  try {
    return realpathSync(target);
  } catch {
    return target;
  }
}

// Node's permission model compares the paths a process actually opens, and
// its module loader opens real paths. A release folder can link node_modules,
// the worker or the whole checkout elsewhere, so allow each read location both
// as named and as resolved. The allowed set covers the same files either way.
export function decoderLaunch(root = process.cwd()) {
  const named = path.join(root, "src/lib/ai/decode.mjs");
  const worker = real(named);
  const cwd = real(root);
  const reads = new Set([named, worker]);
  // The worker resolves packages beside its own real location; the app
  // resolves them beside its working directory. These paths only become
  // the child's permission flags; outputFileTracingIncludes ships the files,
  // so keep the bundler from tracing the whole project for them.
  for (const base of new Set([
    root,
    cwd,
    path.resolve(path.dirname(worker), "../../.."),
  ]))
    for (const name of ["node_modules", "package.json"]) {
      const target = path.join(/*turbopackIgnore: true*/ base, name);
      reads.add(target);
      reads.add(real(target));
    }
  return { worker, cwd, reads: [...reads] };
}

// The decoder reports a fixed code, never library text or document content.
// Log only that code so a broken install is visible to whoever runs the app.
function decoderFault(code: string) {
  console.error("Gateleaf file decoder unavailable: " + code);
}

// A fresh process keeps native rendering and crashes out of Next. No secrets
// or original filenames are passed through, and output and wall time are
// bounded independently of the JS heap. Native codecs still need OS isolation
// and a container memory limit in production.
function render(bytes: Uint8Array, mime: string, signal?: AbortSignal) {
  const { worker, cwd, reads } = decoderLaunch();
  return new Promise<z.infer<typeof output>>((resolve, reject) => {
    const stopped = () =>
      new ExtractionError("Review stopped before this file was read.", 400);
    const child = execFile(
      process.execPath,
      [
        "--permission",
        "--allow-addons",
        ...reads.map((target) => "--allow-fs-read=" + target),
        "--disallow-code-generation-from-strings",
        "--max-old-space-size=192",
        "--no-warnings",
        worker,
        mime,
      ],
      {
        cwd,
        env: {
          NODE_ENV: "production",
          UV_THREADPOOL_SIZE: "1",
          RAYON_NUM_THREADS: "1",
        },
        maxBuffer: 18 * MiB,
        timeout: 18_000,
        killSignal: "SIGKILL",
        signal,
      },
      (error, stdout) => {
        if (signal?.aborted) return reject(stopped());
        if (error) {
          decoderFault(
            (error as { killed?: boolean }).killed ? "timeout" : "exit",
          );
          return reject(readerFailure());
        }
        try {
          resolve(output.parse(JSON.parse(stdout)));
        } catch {
          decoderFault("output");
          reject(readerFailure());
        }
      },
    );
    // A cancelled request can close the pipe before all bytes are written.
    child.stdin?.on("error", () =>
      reject(signal?.aborted ? stopped() : readerFailure()),
    );
    child.stdin?.end(bytes);
  });
}

export async function prepareDocument(
  { text, file }: DocumentInput,
  signal?: AbortSignal,
): Promise<Prepared> {
  const value = text?.trim();
  if (value && !file) {
    if (value.length > 16_000)
      throw new ExtractionError(
        "Paste at most 16,000 characters at once.",
        413,
      );
    rejectSensitive(value);
    return { text: value, pages: [] };
  }
  if (value || !file?.bytes.length)
    throw new ExtractionError(
      "Provide one nonempty travel document or paste travel details.",
      400,
    );
  const { bytes, mime } = file;
  const pdf = mime === "application/pdf";
  if (pdf) {
    if (bytes.length > 4 * MiB)
      throw new ExtractionError("Choose a PDF up to 4 MB.", 413);
    if (!Buffer.from(bytes.subarray(0, 5)).equals(Buffer.from("%PDF-")))
      throw new ExtractionError("This file does not appear to be a PDF.");
  } else {
    if (mime !== "image/png" && mime !== "image/jpeg")
      throw new ExtractionError("Use a PDF, JPEG or PNG file.", 400);
    if (bytes.length > 3.5 * MiB)
      throw new ExtractionError("Choose a JPEG or PNG up to 3.5 MB.", 413);
    const magic = Buffer.from(
      mime === "image/png" ? "89504e470d0a1a0a" : "ffd8ff",
      "hex",
    );
    if (!Buffer.from(bytes.subarray(0, magic.length)).equals(magic))
      throw new ExtractionError(
        "This file does not match its JPEG or PNG format.",
      );
  }
  const result = await render(bytes, mime, signal);
  if ("error" in result) {
    // Only name the file as the problem when the decoder established it.
    // Anything unexpected is Gateleaf's failure, not the traveler's.
    switch (result.error) {
      case "locked":
        throw new ExtractionError(
          "This PDF is password-protected. Remove the password, use a redacted screenshot, or paste the booking text instead.",
        );
      case "damaged":
        throw new ExtractionError(
          pdf
            ? "This PDF looks damaged or incomplete. Download it again, or paste the booking text instead."
            : "This image looks damaged or incomplete. Save it again, or paste the booking text instead.",
        );
      case "format":
        throw new ExtractionError(
          "Use a single JPEG or PNG image with the correct extension.",
        );
      case "pixels":
        throw new ExtractionError(
          "This image has too many pixels. Use a screenshot of the booking, or paste the booking text instead.",
          413,
        );
      case "pages":
        throw new ExtractionError(
          "Select a PDF with 1–12 pages or split it into smaller documents.",
          413,
        );
      case "large":
        throw new ExtractionError(
          "Split this PDF into smaller files or paste just the travel details.",
          413,
        );
      default:
        decoderFault(result.error === "reader" ? "reader" : "decode");
        throw readerFailure();
    }
  }
  const { pages, pageTexts } = result;
  for (const layer of pageTexts ?? []) rejectSensitive(layer);
  return {
    text: "",
    pages: pages.map((p) => Buffer.from(p, "base64")),
    pageTexts,
  };
}
