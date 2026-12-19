import { PDFDocument, StandardFonts } from "pdf-lib";
import { writeFile } from "node:fs/promises";
import sharp from "sharp";
const pdf = await PDFDocument.create(),
  font = await pdf.embedFont(StandardFonts.Helvetica);
for (const [header, first, second] of [
  [
    "Outbound flight confirmation",
    "Depart Delhi 11 January 2027 at 22:00",
    "Arrive Tokyo 12 January 2027 at 08:30",
  ],
  [
    "Return flight confirmation",
    "Depart Tokyo 14 January 2027 at 10:00",
    "Arrive Delhi 14 January 2027 at 17:00",
  ],
]) {
  const p = pdf.addPage([480, 240]);
  p.drawText("Fictional test document - no travel value", {
    font,
    x: 22,
    y: 20,
    size: 12,
  });
  [header, first, second].forEach((text, i) =>
    p.drawText(text, { font, x: 22, y: 182 - i * 48, size: 16 }),
  );
}
const image = await sharp(
  Buffer.from(
    '<svg width="1100" height="500" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="white"/><g font-family="sans-serif" font-size="36" fill="black"><text x="44" y="84">Hotel reservation confirmation</text><text x="44" y="154">Property: Sample Lantern Hotel</text><text x="44" y="224">Check in: 12 January 2027</text><text x="44" y="294">Check out: 14 January 2027</text><text x="44" y="364">Hotel contact: desk@example.org</text><text x="44" y="450" font-size="24">Fictional test document - no travel value</text></g></svg>',
  ),
)
  .png()
  .toBuffer();

await writeFile("public/samples/itinerary.pdf", await pdf.save());
await writeFile("public/samples/stay.png", image);
