/** Opt-in live smoke test. Uses synthetic travel data only. */
import assert from "node:assert/strict";
import { PDFDocument, StandardFonts } from "pdf-lib";
import sharp from "sharp";
import { extractDocument, modelInfo } from "../src/lib/ai";
import type { Extraction, FieldKey } from "../src/lib/types";

function check(output: Extraction, key: FieldKey, value: string, page = 1) {
  const field = output.fields.find(
    (field) => field.key === key && field.page === page,
  );
  assert.equal(field?.value, value, "Unexpected " + key + " on page " + page);
  assert.ok(field.evidence);
}

async function verify() {
  const { provider, model } = modelInfo();
  console.log(
    "Live document checks on %s / %s (4 synthetic requests)",
    provider,
    model,
  );

  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (const [heading, line1, line2] of [
    [
      "Outbound flight confirmation",
      "Depart Delhi 11 January 2027 at 22:00",
      "Arrive Tokyo 12 January 2027 at 08:30",
    ],
    [
      "Return flight confirmation",
      "Depart Tokyo 20 January 2027 at 10:00",
      "Arrive Delhi 20 January 2027 at 17:00",
    ],
  ]) {
    const page = pdf.addPage([480, 240]);
    page.drawText(heading, { font, x: 22, y: 182, size: 22 });
    page.drawText(line1, { font, x: 22, y: 124, size: 16 });
    page.drawText(line2, { font, x: 22, y: 86, size: 16 });
  }
  const flights = await extractDocument({
    file: { bytes: await pdf.save(), mime: "application/pdf" },
  });
  check(flights, "departure", "2027-01-11");
  check(flights, "arrival", "2027-01-12");
  check(flights, "returnDate", "2027-01-20", 2);
  console.log(
    "✓ Two-page PDF, overnight arrival, local return date and evidence pages",
  );

  const png = await sharp(
    Buffer.from(
      [
        '<svg width="1000" height="420" xmlns="http://www.w3.org/2000/svg">',
        '<rect width="100%" height="100%" fill="white"/>',
        '<g font-family="sans-serif" font-size="36" fill="black">',
        '<text x="44" y="84">Hotel reservation confirmation</text>',
        '<text x="44" y="154">Property: Sample Lantern Hotel</text>',
        '<text x="44" y="224">Check in: 12 January 2027</text>',
        '<text x="44" y="294">Check out: 20 January 2027</text>',
        "</g></svg>",
      ].join(""),
    ),
  )
    .png()
    .toBuffer();
  const stay = await extractDocument({
    file: { bytes: png, mime: "image/png" },
  });
  check(stay, "hotel", "Sample Lantern Hotel");
  check(stay, "checkIn", "2027-01-12");
  check(stay, "checkOut", "2027-01-20");
  assert.ok(!stay.fields.some((item) => item.key === "contact"));
  console.log("✓ Hotel screenshot, stay dates and no invented contact");

  const schedule = await extractDocument({
    text: [
      "Visa application, draft Schedule of Stay in Japan",
      "12 January 2027 | Arrive in Tokyo | Sample Lantern Hotel",
      "13 January 2027 | Visit the museum | Sample Lantern Hotel",
      "19 January 2027 | Depart Japan from Tokyo",
    ].join("\n"),
  });
  check(schedule, "draftArrival", "2027-01-12");
  check(schedule, "draftReturn", "2027-01-19");
  assert.ok(
    schedule.days.some(
      (day) => day.date === "2027-01-13" && /museum/i.test(day.activity),
    ),
  );
  assert.ok(!schedule.fields.some((item) => item.key === "returnDate"));
  console.log(
    "✓ Draft itinerary, actual activity and conflicting departure isolated from the ticket",
  );

  const followUp = await extractDocument({
    text: [
      "Visa application centre. Additional documents requested.",
      "Please submit a revised Schedule of Stay by 5 January 2027.",
    ].join("\n"),
  });
  check(followUp, "deadline", "2027-01-05");
  assert.match(
    followUp.fields.find((item) => item.key === "request")?.value ?? "",
    /schedule of stay/i,
  );
  assert.equal(followUp.days.length, 0);
  console.log("✓ Authority request, requested paperwork and deadline");
}

await verify();
