import { execFile } from "node:child_process";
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

export class ExtractionError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 413 | 422 | 503 = 422,
    readonly code?: "reader_access" | "reader_expired" | "reader_busy",
  ) {
    super(message);
    this.name = "ExtractionError";
  }
}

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

// A fresh process keeps native rendering and crashes out of Next. No secrets
// or original filenames are passed through, and output and wall time are
// bounded independently of the JS heap. Native codecs still need OS isolation
// and a container memory limit in production.
function render(bytes: Uint8Array, mime: string, signal?: AbortSignal) {
  const worker = path.join(process.cwd(), "src/lib/ai/decode.mjs");
  return new Promise<z.infer<typeof output>>((resolve, reject) => {
    const failed = new ExtractionError(
      "This file could not be processed. Try a smaller file or enter the details manually.",
    );
    const child = execFile(
      process.execPath,
      [
        "--permission",
        "--allow-addons",
        "--allow-fs-read=" + worker,
        "--allow-fs-read=" + path.join(process.cwd(), "node_modules"),
        "--allow-fs-read=" + path.join(process.cwd(), "package.json"),
        "--disallow-code-generation-from-strings",
        "--max-old-space-size=192",
        worker,
        mime,
      ],
      {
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
        if (error) return reject(failed);
        try {
          resolve(output.parse(JSON.parse(stdout)));
        } catch {
          reject(failed);
        }
      },
    );
    // A cancelled request can close the pipe before all bytes are written.
    child.stdin?.on("error", () => reject(failed));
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
    switch (result.error) {
      case "locked":
        throw new ExtractionError(
          "This PDF is locked. Use a redacted screenshot of the relevant page.",
        );
      case "format":
        throw new ExtractionError(
          "Use a single JPEG or PNG image with the correct extension.",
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
        throw new ExtractionError(
          pdf
            ? "This PDF could not be read. Use an unlocked PDF, a cropped screenshot or typed details."
            : "This image could not be read. Try a smaller JPEG or PNG, or paste the travel details.",
        );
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
