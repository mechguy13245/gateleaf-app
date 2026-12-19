// @ts-check
// One file, one process. Only a MIME type and the private stdin pipe enter
// this decoder. Never echo library errors or untrusted text to a log; report
// a fixed code instead. "reader" means this decoder could not start, so the
// traveler's file was never examined.
import path from "node:path";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const pixelLimit = 25_000_000;
const longestSide = 1568;
const maxBytes = 12 * 1024 * 1024;
const maxText = 128_000;

class ReaderUnavailable extends Error {}

/** @param {() => Promise<any>} load */
async function dependency(load) {
  try {
    return await load();
  } catch {
    throw new ReaderUnavailable();
  }
}

async function image() {
  const { default: sharp } = await dependency(() => import("sharp"));
  sharp.cache(false);
  sharp.concurrency(1);
  const img = sharp(bytes, { limitInputPixels: pixelLimit, failOn: "error" });
  let meta;
  try {
    meta = await img.metadata();
  } catch {
    // The library loaded, so it is the image data that could not be parsed.
    return { error: "damaged" };
  }
  if ("image/" + meta.format !== mime || (meta.pages ?? 1) > 1)
    return { error: "format" };
  if ((meta.width ?? 0) * (meta.height ?? 0) > pixelLimit)
    return { error: "pixels" };
  try {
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
    return { pages: [page.toString("base64")] };
  } catch (error) {
    // Inspect, never forward, the codec's message: a truncated or corrupt
    // body is the file's problem; anything else is the decoder's.
    const message = error instanceof Error ? error.message : "";
    if (
      /corrupt|premature|truncat|read error|bad (?:huffman|marker)/i.test(
        message,
      )
    )
      return { error: "damaged" };
    throw error;
  }
}

async function pdf() {
  // The canvas package is CommonJS. Load it the way pdf.js does, with
  // require: from a linked node_modules, Node 22's ESM import of it after
  // reading stdin returned an empty namespace.
  const { createCanvas } = await dependency(async () =>
    createRequire(import.meta.url)("@napi-rs/canvas"),
  );
  const pdfjs = await dependency(
    () => import("pdfjs-dist/legacy/build/pdf.mjs"),
  );
  if (typeof createCanvas !== "function") throw new ReaderUnavailable();
  // Use the fonts beside the package that actually loaded, wherever the
  // working directory or a linked node_modules points.
  const pdfjsRoot = path.resolve(
    path.dirname(
      fileURLToPath(import.meta.resolve("pdfjs-dist/legacy/build/pdf.mjs")),
    ),
    "../..",
  );
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    verbosity: pdfjs.VerbosityLevel.ERRORS,
    useWorkerFetch: false,
    useWasm: false,
    useSystemFonts: false,
    maxImageSize: pixelLimit,
    standardFontDataUrl: path.join(pdfjsRoot, "standard_fonts/"),
    cMapUrl: path.join(pdfjsRoot, "cmaps/"),
    cMapPacked: true,
    stopAtErrors: true,
  });
  try {
    const doc = await task.promise;
    if (!doc.numPages || doc.numPages > 12) return { error: "pages" };
    const pages = [];
    const pageTexts = [];
    let totalText = 0;
    let totalBytes = 0;
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const text = await page.getTextContent();
      const layer = text.items
        .map((item) =>
          "str" in item ? item.str + (item.hasEOL ? "\n" : "") : "",
        )
        .join(" ");
      totalText += layer.length;
      if (totalText > maxText) return { error: "large" };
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
          canvas: /** @type {HTMLCanvasElement} */ (
            /** @type {unknown} */ (canvas)
          ),
          viewport,
        }).promise;
        const pageBytes = await canvas.encode("jpeg", 90);
        totalBytes += pageBytes.length;
        if (totalBytes > maxBytes) return { error: "large" };
        pages.push(pageBytes.toString("base64"));
      } finally {
        canvas.width = canvas.height = 1;
        page.cleanup();
      }
    }
    return { pages, pageTexts };
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    if (name === "PasswordException") return { error: "locked" };
    if (name === "InvalidPDFException" || name === "MissingPDFException")
      return { error: "damaged" };
    return { error: "pdf" };
  } finally {
    await task.destroy();
  }
}

const mime = process.argv[2];
const bytes = readFileSync(0);
try {
  const result = await (mime === "application/pdf" ? pdf() : image());
  process.stdout.write(JSON.stringify(result));
} catch (error) {
  process.stdout.write(
    JSON.stringify({
      error: error instanceof ReaderUnavailable ? "reader" : "decode",
    }),
  );
}
