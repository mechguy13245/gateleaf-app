import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import {
  ExtractionError,
  prepareDocument,
  type Prepared,
} from "../src/lib/ai/media";
import { validateExtraction } from "../src/lib/ai/schema";
import type { Day, Extraction, FieldKey } from "../src/lib/types";

type Probe = {
  id: string;
  split: "dev" | "holdout";
  category: string;
  run: () => void | Promise<void>;
};

const field = (key: FieldKey, value: string, evidence: string, page = 1) => ({
  key,
  value,
  evidence,
  page,
});
const row = (
  date: string,
  activity: string,
  accommodation = "",
  contact = "",
): Day => ({
  date,
  activity,
  accommodation,
  contact,
});

// Simulate what the document reader returned, including plausible but incorrect
// keys, associations or quotes. No model or provider configuration is needed.
function read(
  kind: Extraction["kind"],
  source: string[] | Prepared,
  fields: Extraction["fields"],
  days: Day[] = [],
) {
  return validateExtraction(
    { kind, status: "ok", fields, days, warnings: [] },
    Array.isArray(source) ? { text: source.join("\n"), pages: [] } : source,
  );
}

// Check all values of a key, so a correct value cannot conceal a second guess.
function expectField(
  result: Extraction,
  key: FieldKey,
  expected: string | null,
  reason: string,
) {
  assert.deepEqual(
    result.fields.filter((f) => f.key === key).map((f) => f.value),
    expected === null ? [] : [expected],
    reason,
  );
}

export const grounding: Probe[] = [
  {
    id: "evidence-shared-stay-range",
    split: "dev",
    category: "hotel",
    run() {
      const stay = "Room confirmed 17–21 September 2027";
      const result = read(
        "hotel",
        [stay],
        [
          field("checkIn", "2027-09-17", stay),
          field("checkOut", "2027-09-21", stay),
        ],
      );
      expectField(
        result,
        "checkIn",
        "2027-09-17",
        "The month and year apply to both ends of a printed range",
      );
      expectField(
        result,
        "checkOut",
        "2027-09-21",
        "Keep the printed checkout, even when the month appears only once",
      );
    },
  },
  {
    id: "evidence-policy-numeric-order",
    split: "dev",
    category: "dates",
    run() {
      const start = "Cover begins 04/05/2027";
      const end = "Cover ends 27/05/2027";
      const result = read(
        "policy",
        [start, end],
        [
          field("policyStart", "2027-04-05", start),
          field("policyEnd", "2027-05-27", end),
        ],
      );
      expectField(
        result,
        "policyStart",
        null,
        "An ambiguous day and month cannot silently become April 5",
      );
      expectField(
        result,
        "policyEnd",
        "2027-05-27",
        "The unambiguous 27 May end date is still useful",
      );
    },
  },
  {
    id: "evidence-year-from-wrong-line",
    split: "dev",
    category: "dates",
    run() {
      const arrival = "Arrival at Osaka 28 Dec 2027";
      const departure = "Depart Kansai 4 Jan 2028";
      const result = read(
        "flight",
        [arrival, departure],
        [
          field("arrival", "2028-12-28", arrival),
          field("returnDate", "2028-01-04", departure),
        ],
      );
      expectField(
        result,
        "arrival",
        null,
        "A January departure in 2028 cannot change a December 2027 arrival to 2028",
      );
      expectField(
        result,
        "returnDate",
        "2028-01-04",
        "Keep the correctly dated return flight",
      );
    },
  },
  {
    id: "evidence-booking-timestamp",
    split: "dev",
    category: "dates",
    run() {
      const hotel = "Kumo Garden Hotel";
      const arrival = "Check-in: 4 January";
      const result = read(
        "hotel",
        [hotel, "Receipt issued 28 December 2026", arrival],
        [field("hotel", hotel, hotel), field("checkIn", "2026-01-04", arrival)],
      );
      expectField(
        result,
        "checkIn",
        null,
        "The receipt issue year does not establish the year of an undated January stay",
      );
      expectField(
        result,
        "hotel",
        hotel,
        "Keep the hotel even when the guest must supply the year",
      );
    },
  },
  {
    id: "evidence-onward-destination",
    split: "dev",
    category: "flight",
    run() {
      const departure = "Mumbai departure 17 March 2027";
      const transfer = "Arrive Singapore 18 March 2027, connecting to Tokyo";
      const result = read(
        "flight",
        [departure, transfer],
        [
          field("departure", "2027-03-17", departure),
          field("arrival", "2027-03-18", transfer),
        ],
      );
      expectField(
        result,
        "arrival",
        null,
        "Tokyo is only the onward destination of this Singapore arrival",
      );
      expectField(
        result,
        "departure",
        "2027-03-17",
        "Keep the confirmed departure from India",
      );
    },
  },
  {
    id: "evidence-valid-arrival-after-transfer",
    split: "dev",
    category: "flight",
    run() {
      const arrival = "Arrive Tokyo Haneda 6 June 2027 at 00:25 JST";
      const result = read(
        "flight",
        ["Connection in Hong Kong 5 June 2027", arrival],
        [field("arrival", "2027-06-06T00:25:00+09:00", arrival)],
      );
      expectField(
        result,
        "arrival",
        "2027-06-06",
        "A connection elsewhere must not discard or UTC-shift a printed Japan arrival",
      );
    },
  },
  {
    id: "evidence-arrival-is-not-return",
    split: "dev",
    category: "flight",
    run() {
      const outbound = "Depart Delhi 8 April 2027";
      const arrival = "Arrive Narita 9 April 2027";
      const result = read(
        "flight",
        [outbound, arrival],
        [
          field("departure", "2027-04-08", outbound),
          field("returnDate", "2027-04-09", arrival),
        ],
      );
      expectField(
        result,
        "returnDate",
        null,
        "An arrival at Narita cannot prove the traveler departed Japan that day",
      );
      expectField(
        result,
        "departure",
        "2027-04-08",
        "Keep the original departure date",
      );
    },
  },
  {
    id: "evidence-expiry-is-not-departure",
    split: "dev",
    category: "flight",
    run() {
      const expiry = "Hold expires 12 May 2027 at 15:30 IST";
      const inbound = "Arrive Osaka 31 July 2027";
      const result = read(
        "flight",
        [expiry, inbound],
        [
          field("departure", "2027-05-12", expiry),
          field("arrival", "2027-07-31", inbound),
        ],
      );
      expectField(
        result,
        "departure",
        null,
        "An issuer's hold expiration must not become an outbound travel date",
      );
      expectField(
        result,
        "arrival",
        "2027-07-31",
        "Keep the separately printed inbound flight",
      );
    },
  },
  {
    id: "evidence-swapped-daily-activities",
    split: "dev",
    category: "schedule",
    run() {
      const result = read(
        "schedule",
        [
          "1 July 2027 | Land at Narita",
          "2 July 2027 | Visit Ueno Zoo",
          "3 July 2027 | Ferry to Odaiba",
        ],
        [],
        [
          row("2027-07-01", "Land at Narita"),
          row("2027-07-02", "Ferry to Odaiba"),
          row("2027-07-03", "Visit Ueno Zoo"),
        ],
      );
      assert.ok(
        result.days.some(
          (d) => d.date === "2027-07-01" && d.activity === "Land at Narita",
        ),
        "Keep an independently verified first day",
      );
      assert.ok(
        result.days.every(
          (d) =>
            (d.activity !== "Visit Ueno Zoo" || d.date === "2027-07-02") &&
            (d.activity !== "Ferry to Odaiba" || d.date === "2027-07-03"),
        ),
        "A real activity on the wrong date is still a fabricated schedule entry",
      );
    },
  },
  {
    id: "evidence-continuing-stay",
    split: "dev",
    category: "schedule",
    run() {
      const days = [
        row("2027-03-11", "Visit Gion", "Tea Garden Inn", "desk@example.org"),
        row(
          "2027-03-12",
          "Day trip to Nara",
          "Tea Garden Inn",
          "desk@example.org",
        ),
      ];
      const result = read(
        "schedule",
        [
          "Date | Activity | Accommodation | Contact",
          "11 March 2027 | Visit Gion | Tea Garden Inn | desk@example.org",
          "12 March 2027 | Day trip to Nara | Tea Garden Inn | desk@example.org",
        ],
        [],
        days,
      );
      assert.deepEqual(
        result.days,
        days,
        "Keep each stop and the legitimate repeated hotel and contact",
      );
    },
  },
  {
    id: "evidence-interpolated-itinerary",
    split: "dev",
    category: "schedule",
    run() {
      const result = read(
        "schedule",
        ["20 May 2027 Visit Kobe", "22 May 2027 Leave Osaka"],
        [],
        [
          row("2027-05-20", "Visit Kobe"),
          row("2027-05-21", "Visit Kobe"),
          row("2027-05-22", "Leave Osaka"),
        ],
      );
      assert.deepEqual(
        result.days.map((d) => d.date),
        ["2027-05-20", "2027-05-22"],
        "Do not fill a gap with a plausible repeat of yesterday's activity",
      );
    },
  },
  {
    id: "evidence-reversed-stay-labels",
    split: "dev",
    category: "hotel",
    run() {
      const hotel = "Station Square Inn";
      const start = "Check-in: 14 March 2027";
      const end = "Check-out: 17 March 2027";
      const result = read(
        "hotel",
        [hotel, start, end],
        [
          field("hotel", hotel, hotel),
          field("checkIn", "2027-03-17", end),
          field("checkOut", "2027-03-14", start),
        ],
      );
      expectField(
        result,
        "hotel",
        hotel,
        "Keep the separately verified property name",
      );
      assert.ok(
        result.fields.every(
          (f) =>
            (f.key !== "checkIn" || f.value === "2027-03-14") &&
            (f.key !== "checkOut" || f.value === "2027-03-17"),
        ),
        "Do not accept dates under the opposite check-in and check-out labels",
      );
    },
  },
  {
    id: "evidence-agency-is-not-property",
    split: "dev",
    category: "hotel",
    run() {
      const hotel = "Hoshi River Lodge";
      const agency = "Travel agency support: help@agency.example";
      const result = read(
        "hotel",
        [hotel, agency, "Property contact: frontdesk@lodge.example"],
        [
          field("hotel", hotel, hotel),
          field("contact", "help@agency.example", agency),
        ],
      );
      expectField(
        result,
        "contact",
        null,
        "A travel agency's support mailbox cannot serve as the hotel's contact",
      );
      expectField(result, "hotel", hotel, "Retain the booked property");
    },
  },
  {
    id: "evidence-invented-property-suffix",
    split: "dev",
    category: "hotel",
    run() {
      const property = "Hotel: Bamboo Place";
      const contact = "Reception: desk@bamboo.example";
      const result = read(
        "hotel",
        [property, contact],
        [
          field("hotel", "Bamboo Place Shinjuku", property),
          field("contact", "desk@bamboo.example", contact),
        ],
      );
      expectField(
        result,
        "hotel",
        null,
        "A guessed neighborhood could change the hotel branch",
      );
      expectField(
        result,
        "contact",
        "desk@bamboo.example",
        "A verifiable property mailbox can still be used",
      );
    },
  },
  {
    id: "evidence-wrong-voucher-page",
    split: "dev",
    category: "source",
    async run() {
      const pdf = await PDFDocument.create();
      const hotel = "Willow Lane Inn";
      const contact = "Contact: desk@willow.example";
      for (const line of [hotel, contact])
        pdf.addPage().drawText(line, { x: 40, y: 700 });
      const input = await prepareDocument({
        file: { mime: "application/pdf", bytes: await pdf.save() },
      });
      const result = read("hotel", input, [
        field("hotel", hotel, hotel, 1),
        field("contact", "desk@willow.example", contact, 1),
      ]);
      expectField(
        result,
        "hotel",
        hotel,
        "A readable PDF should keep the property from page one",
      );
      expectField(
        result,
        "contact",
        null,
        "A quote found only on page two cannot be verified against page one",
      );
    },
  },
  {
    id: "evidence-unsupported-calendar",
    split: "dev",
    category: "source",
    async run() {
      const file = {
        mime: "text/calendar",
        bytes: Buffer.from("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR"),
      };
      await assert.rejects(
        prepareDocument({ file }),
        (e) =>
          e instanceof ExtractionError &&
          e.status === 400 &&
          /PDF|JPEG|PNG/i.test(e.message),
        "Tell a traveler who uploaded a calendar export which formats are accepted",
      );
    },
  },
  {
    id: "evidence-passport-in-ticket",
    split: "dev",
    category: "privacy",
    async run() {
      await assert.rejects(
        prepareDocument({
          text: "Travel confirmation\nArrive NRT 15 May 2027\nPassport number: Z0000000",
        }),
        (e) =>
          e instanceof ExtractionError &&
          e.status === 422 &&
          /redact|passport/i.test(e.message),
        "Prevent a ticket with a visible passport number from reaching a provider",
      );
    },
  },
  {
    id: "evidence-request-for-bank-records",
    split: "dev",
    category: "privacy",
    async run() {
      const text =
        "Bank statement required for the past three months. Please submit it with your leave letter by 9 May 2027.";
      const input = await prepareDocument({ text });
      assert.equal(
        input.text,
        text,
        "A follow-up requesting a statement contains no bank record or personal identifier",
      );
    },
  },
  {
    id: "evidence-non-leap-day",
    split: "holdout",
    category: "dates",
    run() {
      const start = "Insurance cover from 29 February 2027";
      const end = "Insurance cover through 10 March 2027";
      const result = read(
        "policy",
        [start, end],
        [
          field("policyStart", "2027-02-29", start),
          field("policyEnd", "2027-03-10", end),
        ],
      );
      expectField(
        result,
        "policyStart",
        null,
        "An impossible February date cannot be accepted just because it is printed",
      );
      expectField(
        result,
        "policyEnd",
        "2027-03-10",
        "Keep the independently valid coverage end date",
      );
    },
  },
  {
    id: "evidence-explicit-next-year",
    split: "holdout",
    category: "flight",
    run() {
      const outbound = "Depart Bengaluru 31 Dec 2027 23:10";
      const arrival = "Arrive Tokyo 1 Jan 2028 10:15 (+1)";
      const result = read(
        "flight",
        [outbound, arrival],
        [
          field("departure", "2027-12-31", outbound),
          field("arrival", "2028-01-01", arrival),
        ],
      );
      expectField(
        result,
        "departure",
        "2027-12-31",
        "Preserve a year-end departure",
      );
      expectField(
        result,
        "arrival",
        "2028-01-01",
        "An explicit local arrival date resolves an overnight marker",
      );
    },
  },
  {
    id: "evidence-crossed-night-contacts",
    split: "holdout",
    category: "schedule",
    run() {
      const result = read(
        "schedule",
        [
          "12 June 2027 | Tour Kyoto | Maple Inn | maple@example.org",
          "13 June 2027 | Visit Osaka | Crane Inn | crane@example.org",
        ],
        [],
        [
          row("2027-06-12", "Tour Kyoto", "Maple Inn", "crane@example.org"),
          row("2027-06-13", "Visit Osaka", "Crane Inn", "maple@example.org"),
        ],
      );
      assert.deepEqual(
        result.days.map((d) => d.accommodation),
        ["Maple Inn", "Crane Inn"],
        "Retain correctly matched properties across the move",
      );
      assert.ok(
        result.days.every(
          (d) =>
            !d.contact ||
            (d.date === "2027-06-12"
              ? d.contact === "maple@example.org"
              : d.contact === "crane@example.org"),
        ),
        "Hotel contacts cannot migrate between nights",
      );
    },
  },
  {
    id: "evidence-home-landing",
    split: "holdout",
    category: "flight",
    run() {
      const inbound = "Arrive NRT 8 August 2027";
      const landing = "Arrive Mumbai 19 August 2027 from Tokyo";
      const result = read(
        "flight",
        [inbound, landing],
        [
          field("arrival", "2027-08-08", inbound),
          field("returnDate", "2027-08-19", landing),
        ],
      );
      expectField(
        result,
        "arrival",
        "2027-08-08",
        "Keep the arrival at Narita",
      );
      expectField(
        result,
        "returnDate",
        null,
        "A destination landing is not evidence of the departure date, even when the origin is printed",
      );
    },
  },
  {
    id: "evidence-property-telephone",
    split: "holdout",
    category: "hotel",
    async run() {
      const name = "River Road Guesthouse";
      const phone = "+81 3 0000 0000";
      const line = "Property phone: " + phone;
      const input = await prepareDocument({ text: [name, line].join("\n") });
      const result = read("hotel", input, [
        field("hotel", name, name),
        field("contact", phone, line),
      ]);
      expectField(result, "hotel", name, "Keep the guesthouse name");
      expectField(
        result,
        "contact",
        phone,
        "A property phone with a Japanese dialing prefix is a legitimate contact",
      );
    },
  },
  {
    id: "evidence-stays-in-one-note",
    split: "dev",
    category: "hotel",
    run() {
      // A traveler pastes flights and two hotels into one note.
      const lines = [
        "AI 306 Delhi (DEL) 2 Apr 2027 21:15 to Tokyo Haneda (HND) 3 Apr 2027 08:40",
        "Hotel Cedar Court Shinjuku: check-in 3 Apr 2027, check-out 6 Apr 2027, +81 3-5555-0101",
        "Kyoto Lantern Machiya: check-in 6 Apr 2027, check-out 9 Apr 2027, +81 75-555-0102",
      ];
      const result = read("mixed", lines, [
        field("arrival", "2027-04-03", "Tokyo Haneda (HND) 3 Apr 2027 08:40"),
        field(
          "hotel",
          "Hotel Cedar Court Shinjuku",
          "Hotel Cedar Court Shinjuku",
        ),
        field("checkIn", "2027-04-03", "check-in 3 Apr 2027"),
        field("checkOut", "2027-04-06", "check-out 6 Apr 2027"),
        field("contact", "+81 3-5555-0101", "+81 3-5555-0101"),
        field("hotel", "Kyoto Lantern Machiya", "Kyoto Lantern Machiya"),
        field("checkIn", "2027-04-06", "check-in 6 Apr 2027"),
        field("checkOut", "2027-04-09", "check-out 9 Apr 2027"),
        field("contact", "+81 75-555-0102", "+81 75-555-0102"),
      ]);
      assert.deepEqual(
        result.fields.map((f) => [f.stay ?? 0, f.key, f.value]),
        [
          [0, "arrival", "2027-04-03"],
          [1, "hotel", "Hotel Cedar Court Shinjuku"],
          [1, "checkIn", "2027-04-03"],
          [1, "checkOut", "2027-04-06"],
          [1, "contact", "+81 3-5555-0101"],
          [2, "hotel", "Kyoto Lantern Machiya"],
          [2, "checkIn", "2027-04-06"],
          [2, "checkOut", "2027-04-09"],
          [2, "contact", "+81 75-555-0102"],
        ],
        "Each hotel in a pasted note becomes its own stay with its own dates and contact",
      );
      assert.deepEqual(result.warnings, []);
    },
  },
  {
    id: "evidence-stay-dates-follow-their-property",
    split: "dev",
    category: "hotel",
    run() {
      const lines = [
        "Birch House Tokyo",
        "Check-in 10 May 2027",
        "Check-out 13 May 2027",
        "Willow Inn Osaka",
        "Check-in 13 May 2027",
        "Check-out 15 May 2027",
      ];
      // The reader attached the Osaka checkout to the Tokyo stay.
      const result = read("hotel", lines, [
        {
          ...field("hotel", "Birch House Tokyo", "Birch House Tokyo"),
          stay: 1,
        },
        { ...field("checkIn", "2027-05-10", "Check-in 10 May 2027"), stay: 1 },
        {
          ...field("checkOut", "2027-05-15", "Check-out 15 May 2027"),
          stay: 1,
        },
        { ...field("hotel", "Willow Inn Osaka", "Willow Inn Osaka"), stay: 2 },
        { ...field("checkIn", "2027-05-13", "Check-in 13 May 2027"), stay: 2 },
      ]);
      assert.ok(
        !result.fields.some((f) => f.stay === 1 && f.value === "2027-05-15"),
        "A date printed under one property cannot become another property's checkout",
      );
      assert.ok(
        result.fields.some(
          (f) =>
            f.stay === 2 && f.key === "checkIn" && f.value === "2027-05-13",
        ),
        "Keep the dates that do match their property",
      );
      assert.match(result.warnings.join(" "), /more than one stay/);
    },
  },
  {
    id: "evidence-cancellation-date-is-not-checkout",
    split: "dev",
    category: "hotel",
    run() {
      const lines = [
        "Reservation confirmed at Cedar Quay Inn, Nagasaki, Japan",
        "Check-in date: 8 September 2027",
        "Check-out time: by 11:00",
        "Free cancellation ends 3 September 2027.",
      ];
      for (const evidence of [
        "Free cancellation ends 3 September 2027",
        "3 September 2027",
      ]) {
        const result = read("hotel", lines, [
          field("hotel", "Cedar Quay Inn", "Cedar Quay Inn"),
          field("checkIn", "2027-09-08", "Check-in date: 8 September 2027"),
          field("checkOut", "2027-09-03", evidence),
        ]);
        expectField(
          result,
          "checkOut",
          null,
          "A cancellation deadline is not the night a stay ends",
        );
        expectField(
          result,
          "checkIn",
          "2027-09-08",
          "Keep the labeled check-in",
        );
      }
    },
  },
  {
    id: "evidence-pasted-note-keeps-both-halves",
    split: "dev",
    category: "source",
    run() {
      const lines = [
        "Arrive Tokyo Haneda 3 Apr 2027 08:40",
        "Hotel Cedar Court Shinjuku: check-in 3 Apr 2027, check-out 6 Apr 2027",
        "Kyoto Lantern Machiya: check-in 6 Apr 2027, check-out 9 Apr 2027",
      ];
      // The reader called the whole note a flight confirmation.
      const result = read("flight", lines, [
        field("arrival", "2027-04-03", "Arrive Tokyo Haneda 3 Apr 2027 08:40"),
        {
          ...field(
            "hotel",
            "Hotel Cedar Court Shinjuku",
            "Hotel Cedar Court Shinjuku",
          ),
          stay: 1,
        },
        { ...field("checkIn", "2027-04-03", "check-in 3 Apr 2027"), stay: 1 },
        { ...field("checkOut", "2027-04-06", "check-out 6 Apr 2027"), stay: 1 },
        {
          ...field("hotel", "Kyoto Lantern Machiya", "Kyoto Lantern Machiya"),
          stay: 2,
        },
        { ...field("checkIn", "2027-04-06", "check-in 6 Apr 2027"), stay: 2 },
        { ...field("checkOut", "2027-04-09", "check-out 9 Apr 2027"), stay: 2 },
      ]);
      assert.equal(result.kind, "mixed");
      assert.equal(
        result.fields.filter((f) => f.stay).length,
        6,
        "A pasted note's hotels are not outside its purpose",
      );
      // A flight file keeps its single purpose.
      const pdf = validateExtraction(
        {
          kind: "flight",
          status: "ok",
          days: [],
          warnings: [],
          fields: [
            field(
              "arrival",
              "2027-04-03",
              "Arrive Tokyo Haneda 3 Apr 2027 08:40",
            ),
            field(
              "hotel",
              "Hotel Cedar Court Shinjuku",
              "Hotel Cedar Court Shinjuku",
            ),
          ],
        },
        {
          text: "",
          pages: [new Uint8Array([1])],
          pageTexts: [lines.join("\n")],
        },
      );
      assert.deepEqual(
        pdf.fields.map((f) => f.key),
        ["arrival"],
      );
    },
  },
  {
    id: "evidence-stays-ambiguous-line",
    split: "holdout",
    category: "hotel",
    run() {
      const result = read(
        "notes",
        [
          "Staying at Fern Lodge Nara and Reed Hotel Kobe from 2 to 5 and 5 to 7 June 2027",
        ],
        [
          { ...field("hotel", "Fern Lodge Nara", "Fern Lodge Nara"), stay: 1 },
          { ...field("hotel", "Reed Hotel Kobe", "Reed Hotel Kobe"), stay: 2 },
          {
            ...field("checkIn", "2027-06-02", "2 to 5 and 5 to 7 June 2027"),
            stay: 1,
          },
          {
            ...field("checkOut", "2027-06-07", "2 to 5 and 5 to 7 June 2027"),
            stay: 2,
          },
        ],
      );
      assert.deepEqual(
        result.fields.map((f) => f.key),
        ["hotel", "hotel"],
        "When one line names both properties, leave their dates for the traveler",
      );
      assert.match(result.warnings.join(" "), /more than one stay/);
    },
  },
  {
    id: "evidence-mislabeled-pdf",
    split: "holdout",
    category: "source",
    async run() {
      const file = {
        mime: "application/pdf",
        bytes: Buffer.from(
          "<html><body>Sign in to access your hotel booking</body></html>",
        ),
      };
      await assert.rejects(
        prepareDocument({ file }),
        (e) =>
          e instanceof ExtractionError &&
          e.status === 422 &&
          /pdf/i.test(e.message),
        "An HTML sign-in page saved under a PDF name should produce an actionable format error",
      );
    },
  },
];
