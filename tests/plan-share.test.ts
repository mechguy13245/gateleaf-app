import assert from "node:assert/strict";
import test from "node:test";
import { PDFDocument } from "pdf-lib";
import type { PlanningPlan } from "../src/lib/planning";
import {
  estimateRange,
  normalizeSharedPlan,
  planFileName,
  routeStops,
  sharedPlanFrom,
  sharedPlanIsPrivate,
  sharedPlanSchema,
  shareSummary,
  shareText,
  tripEstimate,
  whatsappShareUrl,
  type SharedPlan,
} from "../src/lib/plan-share";
import { planPdf } from "../src/lib/plan-pdf";

// Synthetic outline with markers in every field that must never be shared.
export const outline: PlanningPlan = {
  title: "April in Japan: Street Food, Coffee & Quiet Heritage (10 days)",
  summary: "SUMMARY-MARKER relaxed couple from New Delhi on a 2.5 lakh budget",
  assumptions: ["ASSUMPTION-MARKER travelling with a partner"],
  questions: ["QUESTION-MARKER Would you like a ryokan night?"],
  days: [
    {
      day: 1,
      place: "Tokyo",
      activity: "Arrive and settle in near Shibuya. Early ramen dinner.",
      base: "Tokyo",
      estimateUsd: { low: 35, high: 55 },
    },
    {
      day: 2,
      place: "Tokyo",
      activity: "Tsukiji Outer Market, then Sensō-ji and Asakusa backstreets.",
      base: "Tokyo",
      estimateUsd: { low: 45, high: 70 },
    },
    {
      day: 3,
      place: "Tokyo to Kyoto",
      activity: "Shinkansen to Kyoto, then an evening walk in Gion.",
      base: "Kyoto",
      estimateUsd: { low: 100, high: 130 },
    },
    {
      day: 4,
      place: "Kyoto",
      activity: "Philosopher’s Path and a vegetarian temple lunch.",
      base: "Kyoto",
      estimateUsd: { low: 40, high: 65 },
    },
  ],
  transport:
    "Buy single Shinkansen tickets for Tokyo → Kyoto; a JR Pass is unlikely to pay off.",
  tips: [
    "Ask for dashi-free dishes if you are vegetarian.",
    "Carry some cash for small shops and temples.",
  ],
};

async function pdfText(bytes: Uint8Array) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({
    data: bytes.slice(),
    useSystemFonts: false,
    verbosity: 0,
  });
  try {
    const pdf = await task.promise;
    const pages: string[] = [];
    for (let index = 1; index <= pdf.numPages; index++) {
      const content = await (await pdf.getPage(index)).getTextContent();
      pages.push(
        content.items
          .map((item) => ("str" in item ? item.str : ""))
          .join(" ")
          .replace(/\s+/g, " "),
      );
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

test("a share keeps only the outline, never the brief, summary or questions", () => {
  const shared = sharedPlanFrom({
    ...outline,
    // A field added to the planning schema later must not become public.
    ...({ notes: "PRIVATE-MARKER" } as object),
  });
  assert.deepEqual(Object.keys(shared), ["title", "days", "transport", "tips"]);
  assert.deepEqual(Object.keys(shared.days[0]), [
    "day",
    "place",
    "activity",
    "base",
    "estimateUsd",
  ]);
  const json = JSON.stringify(shared);
  for (const marker of ["SUMMARY", "ASSUMPTION", "QUESTION", "PRIVATE"])
    assert.ok(!json.includes(marker), marker);
  assert.ok(sharedPlanSchema.safeParse(shared).success);
  assert.equal(
    sharedPlanSchema.safeParse({ ...shared, summary: "x" }).success,
    false,
  );
  assert.equal(
    sharedPlanSchema.safeParse({
      ...shared,
      days: [{ ...shared.days[0], notes: "x" }],
    }).success,
    false,
  );
});

test("older outlines without the optional fields still share", () => {
  const shared = sharedPlanFrom({
    ...outline,
    days: outline.days.map(({ day, place, activity }) => ({
      day,
      place,
      activity,
    })),
    transport: undefined,
    tips: undefined,
  });
  assert.deepEqual(Object.keys(shared), ["title", "days"]);
  assert.deepEqual(routeStops(shared.days), []);
  assert.equal(tripEstimate(shared.days), null);
  assert.equal(shareSummary(shared), "4 days in Japan");
});

test("shared text is tidied: no hidden controls, links or broken numbering", () => {
  const tidy = normalizeSharedPlan({
    title: " Kyoto\u202E reversed\n\n plan ",
    days: [{ day: 1, place: "Kyoto\u200F", activity: "Line one.\nLine two." }],
  });
  assert.equal(tidy.title, "Kyoto reversed plan");
  assert.equal(tidy.days[0].place, "Kyoto");
  assert.equal(tidy.days[0].activity, "Line one. Line two.");
  for (const activity of [
    "Book at https://example.com",
    "See www.example.com",
    "[map](somewhere)",
  ])
    assert.equal(
      sharedPlanSchema.safeParse({
        title: "Plan",
        days: [{ day: 1, place: "Tokyo", activity }],
      }).success,
      false,
      activity,
    );
  assert.equal(
    sharedPlanSchema.safeParse({
      title: "Plan",
      days: [{ day: 2, place: "Tokyo", activity: "Walk." }],
    }).success,
    false,
  );
});

test("the privacy detector blocks identifiers anywhere in a share", () => {
  const shared = sharedPlanFrom(outline);
  assert.equal(sharedPlanIsPrivate(shared), false);
  const variants: SharedPlan[] = [
    { ...shared, title: "Passport number A1234567 trip" },
    {
      ...shared,
      days: [{ ...shared.days[0], activity: "Flight PNR: QX7Z2K at 9am." }],
    },
    {
      ...shared,
      days: [{ ...shared.days[0], base: "Card 4111 1111 1111 1111" }],
    },
    { ...shared, transport: "Aadhaar 1234 5678 9012 for the ticket." },
    { ...shared, tips: ["Passenger name: Synthetic Traveller"] },
  ];
  for (const variant of variants)
    assert.equal(sharedPlanIsPrivate(variant), true);
});

test("route, nights and rough dollar estimates", () => {
  const shared = sharedPlanFrom(outline);
  assert.deepEqual(routeStops(shared.days), [
    { place: "Tokyo", nights: 2 },
    { place: "Kyoto", nights: 2 },
  ]);
  assert.deepEqual(
    routeStops([
      { day: 1, place: "A", activity: "x", base: "Tokyo" },
      { day: 2, place: "B", activity: "x", base: "tokyo " },
      { day: 3, place: "C", activity: "x" },
      { day: 4, place: "D", activity: "x", base: "Hakone" },
      { day: 5, place: "E", activity: "x", base: "Tokyo" },
    ]),
    [
      { place: "Tokyo", nights: 2 },
      { place: "Hakone", nights: 1 },
      { place: "Tokyo", nights: 1 },
    ],
  );
  assert.deepEqual(tripEstimate(shared.days), { low: 220, high: 320 });
  assert.equal(estimateRange({ low: 45, high: 70 }), "$45–70");
  assert.equal(estimateRange({ low: 1240, high: 1980 }), "$1,240–1,980");
  assert.equal(estimateRange({ low: 20, high: 20 }), "$20");
  assert.equal(
    tripEstimate([
      ...shared.days.slice(0, 1),
      { day: 2, place: "Kyoto", activity: "x" },
    ]),
    null,
  );
});

test("links saved with rupee estimates show dollars", () => {
  const saved = {
    title: "Older link",
    days: [
      { day: 1, place: "Tokyo", activity: "Asakusa.", base: "Tokyo", estimateInr: { low: 4000, high: 6500 } },
      { day: 2, place: "Kyoto", activity: "Gion." },
    ],
  };
  const parsed = sharedPlanSchema.parse(saved);
  assert.deepEqual(parsed.days[0], {
    day: 1,
    place: "Tokyo",
    activity: "Asakusa.",
    base: "Tokyo",
    estimateUsd: { low: 43, high: 70 },
  });
  assert.equal(estimateRange(parsed.days[0].estimateUsd!), "$43–70");
  assert.equal(sharedPlanSchema.safeParse({ ...saved, days: [{ ...saved.days[0], estimateInr: { low: "x" } }] }).success, true);
});

test("file names are short and safe", () => {
  assert.equal(
    planFileName(outline.title),
    "Japan-trip-plan-April-in-Japan-Street-Food.pdf",
  );
  assert.equal(
    planFileName("Tōkyō & Kyōto"),
    "Japan-trip-plan-Tokyo-Kyoto.pdf",
  );
  assert.equal(planFileName("東京"), "Japan-trip-plan.pdf");
  assert.equal(
    planFileName("Supercalifragilisticexpialidocious-and-more-words"),
    "Japan-trip-plan-Supercalifragilisticexpialidocio.pdf",
  );
});

test("WhatsApp and share-sheet text: a short summary and the link only", () => {
  const shared = sharedPlanFrom(outline);
  const url = "https://gateleaf-app.vercel.app/p/AbCdEfGhIjKlMnOpQrStUv";
  const text = shareText(shared, url, { whatsapp: true });
  assert.equal(
    text,
    [
      `*${outline.title}*`,
      "4 days in Japan · Tokyo → Kyoto",
      "Provisional ideas, nothing booked yet.",
      url,
    ].join("\n"),
  );
  const href = whatsappShareUrl(text);
  assert.ok(href.startsWith("https://wa.me/?text="));
  assert.equal(
    decodeURIComponent(href.slice("https://wa.me/?text=".length)),
    text,
  );
  assert.ok(!/[\s&#?]/.test(href.slice("https://wa.me/?text=".length)));
  assert.equal(shareText(shared).split("\n")[0], outline.title);
  assert.equal(shareText(shared).split("\n").length, 3);
});

test("the plan PDF is designed, provisional and free of private context", async () => {
  const pdf = await planPdf(sharedPlanFrom(outline));
  assert.equal(pdf.fileName, "Japan-trip-plan-April-in-Japan-Street-Food.pdf");
  assert.equal(pdf.missingCharacters, false);
  assert.equal(Buffer.from(pdf.bytes.subarray(0, 5)).toString(), "%PDF-");
  const doc = await PDFDocument.load(pdf.bytes);
  assert.equal(doc.getTitle(), outline.title);
  assert.equal(doc.getAuthor(), "Gateleaf");
  assert.ok(doc.getPageCount() >= 1);
  for (const page of doc.getPages()) {
    assert.equal(page.getWidth(), 595.28);
    assert.equal(page.getHeight(), 841.89);
  }
  const text = (await pdfText(pdf.bytes)).join(" ");
  for (const expected of [
    "Provisional ideas — no bookings are confirmed.",
    "PROVISIONAL JAPAN PLAN · 4 DAYS",
    "April in Japan",
    "YOUR ROUTE",
    "2 nights",
    "$220–320",
    "DAY BY DAY",
    "Tsukiji Outer Market",
    "Sensō-ji",
    "Overnight: Kyoto",
    "Rough spend: $45–70 per person",
    "Rough dollar figures are per person",
    "GETTING AROUND",
    "JR Pass",
    "GOOD TO KNOW",
    "dashi-free",
    "Made with Gateleaf",
    "Page 1 of",
  ])
    assert.ok(text.includes(expected), expected);
  assert.match(text, /Tokyo → Kyoto/);
  for (const forbidden of ["SUMMARY", "ASSUMPTION", "QUESTION", "lakh", "₹"])
    assert.ok(!text.includes(forbidden), forbidden);
});

test("an older outline renders without route, estimates or advice", async () => {
  const pdf = await planPdf({
    title: "A relaxed first visit to Japan",
    days: [
      {
        day: 1,
        place: "Tokyo",
        activity: "Explore Asakusa and the riverside.",
      },
      { day: 2, place: "Tokyo", activity: "Spend time in Ueno Park." },
    ],
  });
  assert.equal(
    pdf.fileName,
    "Japan-trip-plan-A-relaxed-first-visit-to-Japan.pdf",
  );
  const [page, ...rest] = await pdfText(pdf.bytes);
  assert.equal(rest.length, 0);
  assert.ok(page.includes("Provisional ideas — no bookings are confirmed."));
  assert.ok(page.includes("Ueno Park"));
  for (const absent of [
    "YOUR ROUTE",
    "$",
    "₹",
    "Rough",
    "Overnight",
    "GETTING AROUND",
    "GOOD TO KNOW",
  ])
    assert.ok(!page.includes(absent), absent);
});

test("long plans paginate, Japanese text falls back and emoji are reported", async () => {
  const days = Array.from({ length: 21 }, (_, index) => ({
    day: index + 1,
    place: index === 4 ? "Kanazawa (兼六園)" : `Stop ${index + 1}`,
    activity:
      `Day ${index + 1}: ${"A slow morning walk, a long lunch and a quiet garden visit before dinner. ".repeat(6)}`.slice(
        0,
        500,
      ),
    base: index % 3 ? "Kyoto" : "Osaka",
    estimateUsd: { low: 25, high: 45 },
  }));
  const pdf = await planPdf({ title: "Three weeks slowly", days });
  const pages = await pdfText(pdf.bytes);
  assert.ok(pages.length >= 4, String(pages.length));
  const text = pages.join(" ");
  for (const day of days)
    assert.ok(text.includes(`Day ${day.day}:`), String(day.day));
  assert.ok(text.includes("兼六園"));
  assert.equal(pdf.missingCharacters, false);
  assert.ok(pages.at(-1)!.includes(`Page ${pages.length} of ${pages.length}`));

  const emoji = await planPdf({
    title: "Sushi trip 🍣",
    days: [{ day: 1, place: "Tokyo", activity: "Sushi 🍣 breakfast." }],
  });
  assert.equal(emoji.missingCharacters, true);
  assert.ok((await pdfText(emoji.bytes))[0].includes("Sushi trip"));
});

test("the PDF tidies raw text itself instead of reporting line breaks as missing", async () => {
  const pdf = await planPdf({
    title: "Line\nbreaks",
    days: [{ day: 1, place: "Tokyo", activity: "First line.\nSecond line." }],
  });
  assert.equal(pdf.missingCharacters, false);
  assert.ok((await pdfText(pdf.bytes))[0].includes("First line. Second line."));
});

test("the PDF refuses anything but a valid shared outline", async () => {
  await assert.rejects(
    planPdf({ title: "", days: [] } as unknown as SharedPlan),
  );
  await assert.rejects(
    planPdf({
      ...sharedPlanFrom(outline),
      summary: "x",
    } as unknown as SharedPlan),
  );
});
