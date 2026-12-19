import type { PDFDocument } from "pdf-lib";

const fontPath = "/fonts/ZenKakuGothicNew-Regular.ttf";

// Exports stay on the traveler's device. Only the fixed, local font asset
// is fetched, and only when a document needs glyphs outside Helvetica.
async function bytes() {
  if (typeof window === "undefined") {
    const fs = process.getBuiltinModule("fs");
    return fs.promises.readFile(process.cwd() + "/public" + fontPath);
  }
  const response = await fetch(fontPath, { credentials: "omit" });
  if (!response.ok) throw Error("Japanese font unavailable.");
  return new Uint8Array(await response.arrayBuffer());
}

export async function japaneseFont(doc: PDFDocument) {
  const [{ default: fontkit }, font] = await Promise.all([
    import("@pdf-lib/fontkit"),
    bytes(),
  ]);
  doc.registerFontkit(fontkit);
  return doc.embedFont(font, { subset: true });
}
