// Derives the static plan-sharing images from the app's own painted artwork.
// Run with `npx tsx scripts/plan-share-assets.ts` after `scripts/plan-fonts.py`.
// Outputs are committed: the social preview, the PDF header band and the
// smaller train print used by the shared page's call to action.
import { readFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import fontkit from "@pdf-lib/fontkit";
import sharp from "sharp";

const root = process.cwd();
const out = join(root, "public", "plan-share");
const font = (name: string) =>
  fontkit.create(readFileSync(join(root, "public", "fonts", "plan", name)));
const display = font("Newsreader-Medium.ttf");
const italic = font("Newsreader-Italic.ttf");
const sans = font("DMSans-SemiBold.ttf");

// Text becomes outlines so the preview does not depend on server fonts.
function words(
  face: ReturnType<typeof font>,
  text: string,
  x: number,
  baseline: number,
  size: number,
  fill: string,
  tracking = 0,
) {
  const run = face.layout(text);
  const scale = size / face.unitsPerEm;
  let cursor = 0;
  const paths = run.glyphs.map((glyph, index) => {
    const path = `<path transform="translate(${(x + cursor).toFixed(2)} ${baseline}) scale(${scale} ${-scale})" d="${glyph.path.toSVG()}"/>`;
    cursor += run.positions[index].xAdvance * scale + tracking;
    return path;
  });
  return `<g fill="${fill}">${paths.join("")}</g>`;
}

const plane = (x: number, y: number, size: number) => `
  <g transform="translate(${x} ${y}) scale(${size / 42})">
    <path d="M2 22 40 2 28 39 19 26 34 9 15 24Z" fill="#133e33"/>
    <path d="M15 28C9 28 6 31 4 38c7 0 11-3 11-10Z" fill="#ca4a24"/>
  </g>`;

async function main() {
  await mkdir(out, { recursive: true });
  const painting = join(root, "public", "kawaguchi.webp");

  // 1200×630 social card: keep Fuji, the sun and the torii on the right and
  // put the brand on the quiet painted sky.
  const card = await sharp(painting)
    .resize({ height: 630 })
    .extract({ left: 312, top: 0, width: 1200, height: 630 })
    .toBuffer();
  const overlay = Buffer.from(`
    <svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
      <defs>
        <linearGradient id="sky" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stop-color="#fff8ea" stop-opacity="0.92"/>
          <stop offset="0.44" stop-color="#fff5df" stop-opacity="0.74"/>
          <stop offset="0.66" stop-color="#fff5df" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <rect width="1200" height="630" fill="url(#sky)"/>
      ${plane(72, 66, 44)}
      ${words(display, "Gateleaf", 126, 104, 44, "#133e33")}
      <rect x="74" y="214" width="34" height="3" fill="#b84222"/>
      ${words(sans, "A SHARED JAPAN PLAN", 124, 222, 19, "#133e33", 2.4)}
      ${words(display, "A Japan trip,", 70, 330, 82, "#133e33")}
      ${words(italic, "taking shape.", 72, 418, 82, "#b84222")}
      ${words(sans, "Provisional ideas · nothing booked yet", 74, 492, 25, "#385147")}
    </svg>`);
  await sharp(card)
    .composite([{ input: overlay }])
    .jpeg({ quality: 82, mozjpeg: true })
    .toFile(join(out, "og.jpg"));

  // A4-width PDF band (595 × 168 pt) at about 2.7×: the painting's own empty
  // sky on the left leaves room for the wordmark.
  await sharp(painting)
    .extract({ left: 0, top: 150, width: 1942, height: 548 })
    .resize({ width: 1600 })
    .jpeg({ quality: 78, mozjpeg: true })
    .toFile(join(out, "header.jpg"));

  // The family-by-train print, small enough for a lazy call-to-action image.
  await sharp(join(root, "public", "journey.webp"))
    .resize({ width: 720 })
    .webp({ quality: 78 })
    .toFile(join(out, "journey.webp"));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
