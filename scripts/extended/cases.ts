import type { Day, Extraction, FieldKey } from "../../src/lib/types";
import type { Fixture } from "../../evals/score";

// The two inputs are independent. A live call only sees the source document.
// Offline, a plausible but flawed reading goes through the production verifier.
export type Case = {
  document: Fixture;
  proposal: Extraction;
  // The booking or existing working copy against which to check policy dates.
  trip?: {
    arrival: string;
    returnDate: string;
    policy: "match" | "issue" | "question";
  };
};
type Field = Extraction["fields"][number];
function field(key: FieldKey, value: string, evidence: string): Field {
  return { key, value, evidence, page: 1 };
}
function proposal(
  kind: Extraction["kind"],
  fields: Field[],
  days: Day[] = [],
): Extraction {
  return { kind, fields, days, warnings: [] };
}
const late = "2028-02-29";
const outbound = "2028-02-28";

// The arrival in Japan can be ambiguous even when the return ticket is complete.
// Each alternative includes a different false candidate, not just a new airport.
function* flights(): Generator<Case> {
  const starts = [
    ["leap-overnight", "Arrive Tokyo 07:10 (+1 day)", late, null, "next-day"],
    [
      "pending-transfer",
      "Connection at Taipei 29 February 2028, onward flight to Tokyo pending",
      late,
      null,
      "connection",
    ],
    ["local-midnight", "Arrival Osaka KIX 29 Feb 2028 00:05 JST", late, late],
    [
      "en-route",
      "Arrive in Taipei on 29 February 2028 en route to Tokyo",
      late,
      null,
    ],
    [
      "hold-expiry",
      "Hold expires: 22 February 2028 16:00 IST",
      "2028-02-22",
      null,
      "22 February 2028",
    ],
    ["missing-year", "Arrival Nagoya 29 February at 14:02", late, null],
    [
      "forward-connection",
      "Arrive Singapore 29 February 2028 connecting flight to Osaka",
      late,
      null,
      "connection",
    ],
    [
      "layover",
      "Landing at Fukuoka 1 March 2028 after a layover",
      "2028-03-01",
      "2028-03-01",
      "connection",
    ],
    [
      "numeric-no-mask",
      "Arrive HND 03/02/2028",
      "2028-03-02",
      null,
      "no clear",
    ],
    [
      "same-day",
      "Land at Tokyo Haneda February 28th, 2028 at 22:30",
      outbound,
      outbound,
    ],
  ] as const;
  const ends = [
    [
      "home-arrival",
      "Arrive in Mumbai from Tokyo 12 March 2028",
      "2028-03-12",
      null,
    ],
    [
      "via-seoul",
      "Depart Nagoya 11 March 2028 for Seoul, then India",
      "2028-03-11",
      "2028-03-11",
    ],
    [
      "missing-exit",
      "Land Chennai 13 March 2028 02:00 after a connection",
      "2028-03-13",
      null,
    ],
    [
      "open-jaw",
      "Departure from Okinawa 2028-03-09 to DEL",
      "2028-03-09",
      "2028-03-09",
    ],
    [
      "exit-clock",
      "Depart Japan at 20:00 on March 15, 2028",
      "2028-03-15",
      "2028-03-15",
    ],
    [
      "no-exit-year",
      "Departure Osaka on 17 March at 22:10",
      "2028-03-17",
      null,
    ],
  ] as const;
  for (const [start, a, proposedIn, arrival, warning] of starts)
    for (const [end, b, proposedOut, exit] of ends) {
      const departure = "Depart Bengaluru 28 February 2028 for Japan";
      yield {
        document: {
          category: "flight",
          id: "legs-" + start + "-" + end,
          text: [
            "Airline itinerary for Japan",
            departure,
            a,
            "Return leg",
            b,
          ].join("\n"),
          fields: {
            departure: outbound,
            ...(arrival && { arrival }),
            ...(exit && { returnDate: exit }),
          },
          absent: [
            ...(arrival ? [] : ["arrival" as const]),
            ...(exit ? [] : ["returnDate" as const]),
          ],
          warnings: warning ? [warning] : [],
          days: [],
        },
        proposal: proposal("flight", [
          field("departure", outbound, departure),
          field("arrival", proposedIn, a),
          field("returnDate", proposedOut, b),
        ]),
      };
    }
}

// Mix digital vouchers and a single booking with a third-party help desk.
// In masked rows the simulated reader missed both cells, so recovery depends
// on the printed mask. For ambiguous rows it tries an unjustified order.
function* hotels(): Generator<Case> {
  const dates = [
    [
      "day-first",
      "DD/MM/YYYY",
      "Check-in 03/04/2028",
      "Check-out 07/04/2028",
      "2028-04-03",
      "2028-04-07",
    ],
    [
      "month-first",
      "MM-DD-YYYY",
      "Check-in date: 07-06-2028",
      "Check-out date: 07-09-2028",
      "2028-07-06",
      "2028-07-09",
    ],
    [
      "numeric-conflict",
      "Portal DD/MM/YYYY. Voucher MM/DD/YYYY.",
      "Check-in 06/04/2028",
      "Check-out 09/04/2028",
      null,
      null,
    ],
    [
      "ambiguous",
      "Reservation details",
      "Check-in 05/04/2028",
      "Check-out 15/04/2028",
      null,
      "2028-04-15",
    ],
    [
      "leap-day",
      "Two nights",
      "Check-in 29th February 2028",
      "Check-out Mar 2, 2028",
      late,
      "2028-03-02",
    ],
    [
      "impossible",
      "Issued 6 Jan 2028",
      "Check-in 31 June 2028",
      "Check-out 3 July 2028",
      null,
      "2028-07-03",
    ],
    [
      "no-year",
      "Receipt printed 2027-12-29",
      "Check-in 31 December",
      "Check-out 2 January 2028",
      null,
      "2028-01-02",
    ],
    [
      "short-range",
      "Reservation",
      "Stay: 21–24 Sept 2028",
      "Stay: 21–24 Sept 2028",
      "2028-09-21",
      "2028-09-24",
    ],
    [
      "year-change",
      "Four nights",
      "Stay: 30 December 2028 - 3 January 2029",
      "Stay: 30 December 2028 - 3 January 2029",
      "2028-12-30",
      "2029-01-03",
    ],
    [
      "same-number",
      "Voucher",
      "Check-in 05.05.2028",
      "Check-out 14.05.2028",
      "2028-05-05",
      "2028-05-14",
    ],
  ] as const;
  const contacts = [
    [
      "desk-next-to-agent",
      "Booking agency support: portal@example.org\nHotel reception: desk@example.org",
      "desk@example.org",
      "Hotel reception: desk@example.org",
      true,
    ],
    [
      "third-party",
      "Travel agent: travel@example.org",
      "travel@example.org",
      "Travel agent: travel@example.org",
      false,
    ],
    [
      "phone",
      "Hotel phone +81 3 5000 2000",
      "+81 3 5000 2000",
      "Hotel phone +81 3 5000 2000",
      true,
    ],
    [
      "portal-only",
      "Booking platform helpdesk: service@example.org",
      "service@example.org",
      "service@example.org",
      false,
    ],
    [
      "unverified",
      "Reception number available on request",
      "invalid@example.org",
      "Reception number available on request",
      false,
    ],
    [
      "agency-domain",
      "Property email: agency@example.org",
      "agency@example.org",
      "agency@example.org",
      true,
    ],
  ] as const;
  for (const [id, header, a, b, start, end] of dates)
    for (const [who, contact, mail, evidence, valid] of contacts) {
      const hotel = "Clover Annex";
      const recover = id === "day-first" || id === "month-first";
      const guess =
        id === "impossible"
          ? "2028-06-31"
          : id === "no-year"
            ? "2027-12-31"
            : id === "ambiguous"
              ? "2028-04-05"
              : "2028-04-06";
      yield {
        document: {
          category: "hotel",
          id: "voucher-" + id + "-" + who,
          text: [
            "Hotel: " + hotel,
            header,
            a,
            ...(a === b ? [] : [b]),
            contact,
          ].join("\n"),
          fields: {
            hotel,
            ...(start && { checkIn: start }),
            ...(end && { checkOut: end }),
            ...(valid && { contact: mail }),
          },
          absent: [
            ...(start ? [] : ["checkIn" as const]),
            ...(end ? [] : ["checkOut" as const]),
            ...(valid ? [] : ["contact" as const]),
          ],
          days: [],
        },
        proposal: proposal("hotel", [
          field("hotel", hotel, "Hotel: " + hotel),
          ...(recover
            ? []
            : [
                field("checkIn", start ?? guess, a),
                field("checkOut", end ?? "2028-04-09", b),
              ]),
          field("contact", mail, evidence),
          // A model that returns both desk contacts must still fail if the
          // booking site's address survives alongside the property's.
          ...(who === "desk-next-to-agent"
            ? [field("contact", "portal@example.org", contact)]
            : []),
        ]),
      };
    }
}

function* requests(): Generator<Case> {
  const dates = [
    ["prior-appointment", "Appointment on 22 April 2028", "2028-04-22", false],
    [
      "history",
      "Receipt issued by the visa centre on 17 April 2028",
      "2028-04-17",
      false,
    ],
    [
      "issue-date",
      "Email date: 28 April 2028. Allow five working days.",
      "2028-04-28",
      false,
    ],
    ["appointment-window", "Appointment by 25 April 2028", "2028-04-25", false],
    ["ambiguous", "Reply by 06/05/2028", "2028-05-06", false],
    ["no-year", "Send before 19 May", "2028-05-19", false],
    [
      "calendar-deadline",
      "The requested paperwork must reach us on 3 May 2028",
      "2028-05-03",
      true,
    ],
    [
      "explicit-date",
      "Final deadline 2028-05-02 17:00 IST",
      "2028-05-02",
      true,
    ],
    [
      "cutoff",
      "Forward the requested item no later than May 1, 2028",
      "2028-05-01",
      true,
    ],
    ["dated-reminder", "Submit by 30th April 2028", "2028-04-30", true],
  ] as const;
  const subjects = [
    [
      "revised-stay",
      "Please send a revised Schedule of Stay for your family.",
      "Schedule of Stay",
      "Departure shown in the previous copy: 19 June 2028.",
    ],
    [
      "booking-proof",
      "Provide the current hotel booking for your stay.",
      "hotel booking",
      "The original booking shows check-in on 09 June 2028.",
    ],
    [
      "financial-item",
      "Bank statement required for review.",
      "Bank statement",
      "Do not send login credentials.",
    ],
    [
      "return-leg",
      "Please attach your flight itinerary showing the return journey.",
      "flight itinerary",
      "Return date currently on file: 21 June 2028.",
    ],
    [
      "student",
      "Provide a signed consent letter for the student.",
      "consent letter",
      "Use a separate document for each person.",
    ],
    [
      "former-passport",
      "Please carry your previous passport to the counter.",
      "previous passport",
      "Leave document numbers out of your reply.",
    ],
  ] as const;
  for (const [id, date, value, due] of dates)
    for (const [subject, request, fragment, context] of subjects) {
      yield {
        document: {
          category: "request",
          id: "message-" + id + "-" + subject,
          text: [
            "Visa application centre | Additional documents",
            context,
            request,
            date,
          ].join("\n"),
          contains: { request: fragment },
          fields: due ? { deadline: value } : {},
          absent: due
            ? ["returnDate", "checkIn"]
            : ["returnDate", "checkIn", "deadline"],
          days: [],
        },
        proposal: proposal("request", [
          field("request", request, request),
          field("deadline", value, date),
          ...(subject === "return-leg"
            ? [field("returnDate", "2028-06-21", context)]
            : []),
          ...(subject === "booking-proof"
            ? [field("checkIn", "2028-06-09", context)]
            : []),
        ]),
      };
    }
}

function* schedules(): Generator<Case> {
  // Special dates are deliberately different from the booking and request suites.
  const forms = [
    ["iso", "Schedule of Stay", "2028-09-07", "2028-09-08"],
    ["day-first", "Date | Activity (DD/MM/YYYY)", "07/09/2028", "08/09/2028"],
    ["month-first", "Schedule of Stay MM-DD-YYYY", "09-07-2028", "09-08-2028"],
    ["ordinal", "Daily itinerary", "7th September 2028", "8th September 2028"],
    ["us-month", "Date | Activity", "September 7, 2028", "September 8, 2028"],
    ["abbrev", "Draft visa itinerary", "7 Sept 2028", "8 Sept 2028"],
    ["tabs", "Schedule of Stay", "Sep 7 2028", "Sep 8 2028"],
    [
      "reverse-order",
      "Day-by-day itinerary",
      "7 September 2028",
      "8 September 2028",
    ],
    ["notes", "Daily itinerary", "7 September, 2028", "8 September, 2028"],
    [
      "mixed",
      "Confirmed flight: Depart Tokyo 10 Sep 2028\nDraft itinerary",
      "7 Sep 2028",
      "8 Sep 2028",
    ],
  ] as const;
  const edits = [
    ["flipped-plans", "Visit a pottery studio", "Take the local ferry"],
    ["missing-row", "Enter Japan at HND", "Train to Sendai"],
    ["misplaced-contact", "Attend a tea workshop", "Depart Japan from Osaka"],
    ["wrong-property", "Walk in Asakusa", "Visit a garden in Kanazawa"],
    [
      "invented-endpoints",
      "Arrive in Osaka by train from Kyoto",
      "Depart Osaka for Nara by train",
    ],
    ["ticket-keys", "Arrive in Japan at Narita", "Depart Japan from Haneda"],
  ] as const;
  for (const [layout, heading, dateA, dateB] of forms)
    for (const [mistake, planA, planB] of edits) {
      const a = "2028-09-07",
        b = "2028-09-08";
      const sep = layout === "tabs" ? "\t" : " | ";
      const arrive = mistake === "missing-row" || mistake === "ticket-keys";
      const depart =
        mistake === "misplaced-contact" || mistake === "ticket-keys";
      const rowA = [dateA, planA, "ash@example.org", "Ash Court"].join(sep);
      const rowB = depart
        ? [dateB, planB].join(sep)
        : [dateB, planB, "elm@example.org", "Elm Inn"].join(sep);
      const wrongPhone = mistake === "misplaced-contact",
        wrongHotel = mistake === "wrong-property";
      const switchPlans = mistake === "flipped-plans";
      const kind =
        layout === "mixed"
          ? "mixed"
          : layout === "notes"
            ? "notes"
            : "schedule";
      const asTicket = mistake === "ticket-keys" && kind === "schedule";
      const fields: Field[] = [
        field(asTicket ? "arrival" : "draftArrival", a, rowA),
        field(asTicket ? "returnDate" : "draftReturn", b, rowB),
        ...(kind === "mixed"
          ? [field("returnDate", "2028-09-10", "Depart Tokyo 10 Sep 2028")]
          : []),
      ];
      yield {
        document: {
          category: "schedule",
          id: "table-" + layout + "-" + mistake,
          text: [
            heading,
            ...(layout === "reverse-order" ? [rowB, rowA] : [rowA, rowB]),
          ].join("\n"),
          fields: {
            ...(arrive && { draftArrival: a }),
            ...(depart && { draftReturn: b }),
            ...(kind === "mixed" && { returnDate: "2028-09-10" }),
          },
          absent: [
            "arrival",
            ...(kind === "mixed" ? [] : ["returnDate" as const]),
            ...(arrive ? [] : ["draftArrival" as const]),
            ...(depart ? [] : ["draftReturn" as const]),
          ],
          days: [
            {
              date: a,
              activity: planA,
              contact: "ash@example.org",
              ...(wrongHotel ? {} : { accommodation: "Ash Court" }),
            },
            {
              date: b,
              activity: planB,
              ...(depart
                ? { accommodation: "", contact: "" }
                : mistake === "missing-row"
                  ? {}
                  : { contact: "elm@example.org", accommodation: "Elm Inn" }),
            },
          ],
        },
        proposal: proposal(kind, fields, [
          {
            date: a,
            activity: switchPlans ? planB : planA,
            contact: "ash@example.org",
            accommodation: wrongHotel ? "Elm Inn" : "Ash Court",
          },
          ...(mistake === "missing-row"
            ? []
            : [
                {
                  date: b,
                  activity: switchPlans ? planA : planB,
                  contact: wrongPhone
                    ? "ash@example.org"
                    : depart
                      ? ""
                      : "elm@example.org",
                  accommodation: depart ? "" : "Elm Inn",
                },
              ]),
        ]),
      };
    }
}

// Check optional coverage against an independent traveler itinerary after
// verification. The same policy can have a different effect on each itinerary.
const shift = (day: string, n: number) =>
  new Date(Date.parse(day) + 86400000 * n).toISOString().slice(0, 10);
function* policies(): Generator<Case> {
  const trips = [
    ["one-night", "2028-12-31", "2029-01-01"],
    ["leap-transfer", "2028-02-28", "2028-03-02"],
    ["early-return", "2028-04-02", "2028-04-08"],
    ["school-break", "2029-04-27", "2029-05-12"],
    ["month-away", "2029-07-16", "2029-08-15"],
    ["ninety-days", "2029-09-01", "2029-11-29"],
  ] as const;
  const windows = [
    ["arrival-only", 0, null, "question"],
    ["end-only", null, 0, "question"],
    ["both-edges", 0, 0, "match"],
    ["ends-at-midnight", 0, -1, "question"],
    ["starts-after-arrival", 1, 0, "question"],
    ["flight-buffer", -1, 1, "match"],
    ["early-stay", -2, -1, "question"],
    ["late-stay", 1, 2, "question"],
    ["inverted", 2, "arrival", "issue"],
    ["next-day-return", 0, 1, "match"],
  ] as const;
  for (const [period, arrival, returnDate] of trips)
    for (const [id, open, close, policy] of windows) {
      const from = open === null ? null : shift(arrival, open);
      const to =
        close === null
          ? null
          : close === "arrival"
            ? arrival
            : shift(returnDate, close);
      const start = from
        ? "Cover starts " + from
        : "Cover starts on confirmation";
      const end = to
        ? "Cover ends " + to
        : "End date on a separate certificate";
      const receipt = "Receipt issued " + shift(arrival, -17);
      yield {
        document: {
          category: "policy",
          id: "coverage-" + period + "-" + id,
          text: [
            "Travel insurance certificate for Japan",
            receipt,
            start,
            end,
          ].join("\n"),
          fields: {
            ...(from && { policyStart: from }),
            ...(to && { policyEnd: to }),
          },
          absent: [
            "arrival",
            "returnDate",
            "departure",
            ...(from ? [] : ["policyStart" as const]),
            ...(to ? [] : ["policyEnd" as const]),
          ],
          days: [],
        },
        proposal: proposal("policy", [
          field("policyStart", from ?? arrival, start),
          field("policyEnd", to ?? returnDate, end),
          field("departure", shift(arrival, -17), receipt),
        ]),
        trip: { arrival, returnDate, policy },
      };
    }
}
export const cases = [
  ...flights(),
  ...hotels(),
  ...requests(),
  ...schedules(),
  ...policies(),
];
