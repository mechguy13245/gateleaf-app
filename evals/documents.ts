import { readFileSync } from "node:fs";
import { createCanvas } from "@napi-rs/canvas";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { extractDocument, ExtractionError } from "../src/lib/ai";
import type { DocumentInput } from "../src/lib/ai/media";
import { fixture, grade, type Fixture, type Result, type Split } from "./score";

export function documents(split: Split): Fixture[] {
  return fixture
    .array()
    .nonempty()
    .parse(
      JSON.parse(
        readFileSync(new URL("./" + split + ".json", import.meta.url), "utf8"),
      ),
    );
}
function wrap(text: string, width: number) {
  return text.split("\n").flatMap((line) => {
    const lines = [""];
    for (const word of line.split(/\s+/)) {
      const i = lines.length - 1;
      if (lines[i].length + word.length + 1 > width) lines.push(word);
      else lines[i] += (lines[i] ? " " : "") + word;
    }
    return lines;
  });
}
export async function inputFor(f: Fixture): Promise<DocumentInput> {
  if (f.format === "pdf") {
    const file = await PDFDocument.create();
    const font = await file.embedFont(StandardFonts.Helvetica);
    const page = file.addPage([620, 800]);
    const lines = wrap(f.text, 65);
    if (lines.length > 32) throw Error("Fixture too long for one PDF page");
    for (const [i, line] of lines.entries()) {
      if (font.widthOfTextAtSize(line, 13) > 550)
        throw Error("Fixture does not fit PDF");
      page.drawText(line, { x: 30, y: 750 - i * 22, font, size: 13 });
    }
    return { file: { mime: "application/pdf", bytes: await file.save() } };
  }
  if (f.format === "png") {
    const lines = wrap(f.text, 64);
    const canvas = createCanvas(1400, 100 + lines.length * 54);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.font = "32px sans-serif";
    ctx.fillStyle = "#111";
    lines.forEach((line, i) => ctx.fillText(line, 50, 70 + i * 54, 1290));
    return { file: { mime: "image/png", bytes: await canvas.encode("png") } };
  }
  return { text: f.text };
}
export async function readCase(f: Fixture, split: Split): Promise<Result> {
  const start = Date.now();
  const input = await inputFor(f);
  const result = await extractDocument(input).catch((e: unknown) => {
    if (!(e instanceof ExtractionError) || e.status >= 500) throw e;
    return e;
  });
  return {
    suite: "live",
    id: f.id,
    category: f.category,
    split,
    ms: Date.now() - start,
    checks: grade(f, result),
  };
}
