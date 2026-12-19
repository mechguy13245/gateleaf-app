import path from "node:path";
import sharp from "sharp";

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
  ) {
    super(message);
    this.name = "ExtractionError";
  }
}

const MiB = 1024 * 1024;
const pixelLimit = 25_000_000;
const longestSide = 1568;
export const sensitiveMessage =
  "Use a redacted travel document. Remove passport details, identity numbers, bank records and financial statements first.";

// Reject clear identifiers before a provider sees the text. This is a best-effort
// check, not OCR or a guarantee that an image contains no personal data.
export function rejectSensitive(text: string) {
  // A checklist can start with "Bank statement required". Never exempt the
  // rest of the text from the separate identifier and balance checks.
  const financialRecord =
    /^\s*(?:bank statement|statement of account|income tax return)\b(?!\s+(?:is\s+)?(?:required|requested|needed)\b)/im;
  if (
    financialRecord.test(text) ||
    /(?:\bP<[A-Z]{3}[A-Z<]{20,}|\b(?:passport|visa|aadhaar|account|card)\s*(?:no\.?|number|#|:)\s*[:#-]?\s*[A-Z]{0,3}[\d -]{6,}|\b[A-Z]{5}\d{4}[A-Z]\b|\b(?:closing balance|opening balance|taxable income)\s*[:₹$£\d]|\b(?:\d[ -]?){15,19}\b)/i.test(
      text,
    )
  )
    throw new ExtractionError(sensitiveMessage);
}

function validateText(text: string) {
  if (text.length > 16_000)
    throw new ExtractionError("Paste at most 16,000 characters at once.", 413);
  rejectSensitive(text);
  return { text, pages: [] };
}

async function prepareImage(bytes: Uint8Array, mime: string) {
  if (bytes.length > 3.5 * MiB)
    throw new ExtractionError("Choose a JPEG or PNG up to 3.5 MB.", 413);
  const magic =
    mime === "image/png"
      ? Buffer.from("89504e470d0a1a0a", "hex")
      : Buffer.from("ffd8ff", "hex");
  if (!Buffer.from(bytes.subarray(0, magic.length)).equals(magic))
    throw new ExtractionError(
      "This file does not match its JPEG or PNG format.",
    );
  try {
    const img = sharp(bytes, { limitInputPixels: pixelLimit, failOn: "error" });
    const meta = await img.metadata();
    if ("image/" + meta.format !== mime || (meta.pages ?? 1) > 1)
      throw new ExtractionError(
        "Use a single JPEG or PNG image with the correct extension.",
      );
    const page = await img
      .rotate()
      .flatten({ background: "white" })
      .resize({
        width: longestSide,
        height: longestSide,
        fit: "inside",
        withoutEnlargement: true,
      })
      .jpeg({ quality: 90 })
      .toBuffer();
    return { pages: [page], text: "" };
  } catch (error) {
    if (error instanceof ExtractionError) throw error;
    throw new ExtractionError(
      "This image could not be read. Try a smaller JPEG or PNG, or paste the travel details.",
    );
  }
}

// Render only visible content. No PDF scripts, attachments, filenames or hidden
// text are sent to the model. Each output image has the original 1-based page order.
async function preparePdf(bytes: Uint8Array) {
  if (bytes.length > 4 * MiB)
    throw new ExtractionError("Choose a PDF up to 4 MB.", 413);
  if (!Buffer.from(bytes.subarray(0, 5)).equals(Buffer.from("%PDF-")))
    throw new ExtractionError("This file does not appear to be a PDF.");
  const [{ createCanvas }, pdfjs] = await Promise.all([
    import("@napi-rs/canvas"),
    import("pdfjs-dist/legacy/build/pdf.mjs"),
  ]);
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    verbosity: pdfjs.VerbosityLevel.ERRORS,
    useWorkerFetch: false,
    useWasm: false,
    useSystemFonts: false,
    maxImageSize: pixelLimit,
    standardFontDataUrl: path.join(
      process.cwd(),
      "node_modules/pdfjs-dist/standard_fonts/",
    ),
    cMapUrl: path.join(process.cwd(), "node_modules/pdfjs-dist/cmaps/"),
    cMapPacked: true,
    stopAtErrors: true,
  });
  try {
    const doc = await task.promise;
    if (!doc.numPages || doc.numPages > 12)
      throw new ExtractionError(
        "Select a PDF with 1–12 pages or split it into smaller documents.",
        413,
      );
    const pages: Uint8Array[] = [];
    const pageTexts: string[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const text = await page.getTextContent();
      const layer = text.items
        .map((item) =>
          "str" in item ? item.str + (item.hasEOL ? "\n" : "") : "",
        )
        .join(" ");
      rejectSensitive(layer);
      pageTexts.push(layer);
      const size = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({
        scale: longestSide / Math.max(size.width, size.height),
      });
      const canvas = createCanvas(
        Math.ceil(viewport.width),
        Math.ceil(viewport.height),
      );
      try {
        await page.render({
          canvas: canvas as unknown as HTMLCanvasElement,
          viewport,
        }).promise;
        pages.push(await canvas.encode("jpeg", 90));
      } finally {
        canvas.width = canvas.height = 1;
        page.cleanup();
      }
    }
    return { pages, pageTexts, text: "" };
  } catch (error) {
    if (error instanceof ExtractionError) throw error;
    if (error instanceof Error && error.name === "PasswordException")
      throw new ExtractionError(
        "This PDF is locked. Use a redacted screenshot of the relevant page.",
      );
    throw new ExtractionError(
      "This PDF could not be read. Use an unlocked PDF, a cropped screenshot or typed details.",
    );
  } finally {
    await task.destroy();
  }
}

export async function prepareDocument({
  text,
  file,
}: DocumentInput): Promise<Prepared> {
  const value = text?.trim();
  if (value && !file) return validateText(value);
  if (value || !file?.bytes.length)
    throw new ExtractionError(
      "Provide one nonempty travel document or paste travel details.",
      400,
    );
  if (file.mime === "application/pdf") return preparePdf(file.bytes);
  if (file.mime === "image/png" || file.mime === "image/jpeg")
    return prepareImage(file.bytes, file.mime);
  throw new ExtractionError("Use a PDF, JPEG or PNG file.", 400);
}
