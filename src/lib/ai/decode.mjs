// @ts-check
// One file, one process. Only a MIME type and the private stdin pipe enter
// this decoder. Never echo library errors or untrusted text to a log.
import path from "node:path";
import { readFileSync } from "node:fs";

const pixelLimit = 25_000_000;
const longestSide = 1568;
const maxBytes = 12 * 1024 * 1024;
const maxText = 128_000;

async function image() {
  const { default: sharp } = await import("sharp");
  sharp.cache(false);
  sharp.concurrency(1);
  const img = sharp(bytes, { limitInputPixels: pixelLimit, failOn: "error" });
  const meta = await img.metadata();
  if ("image/" + meta.format !== mime || (meta.pages ?? 1) > 1)
    return { error: "format" };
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
}

async function pdf() {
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
    if (error instanceof Error && error.name === "PasswordException")
      return { error: "locked" };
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
} catch {
  process.stdout.write(JSON.stringify({ error: "decode" }));
}
