import type { Day, FieldKey, Person, Trip } from "./types";
import { clean, compareLayout, dayCells, unsafeText } from "./packet/layout";

export type Finding = {
  id: string;
  level: "issue" | "question" | "match";
  title: string;
  detail: string;
  keys: FieldKey[];
};

export type ChecklistItem = {
  id: string;
  title: string;
  detail: string;
  url: string;
};

export const sources = {
  checklist:
    "https://www.vfsglobal.com/one-pager/japan/india/delhi/pdf/Tourism-Visa.pdf",
  schedule: "https://www.in.emb-japan.go.jp/PDF/schedule_of_stay.pdf",
  guidance: "https://www.vfsglobal.com/one-pager/japan/india/delhi/",
  embassy: "https://www.in.emb-japan.go.jp/itpr_en/Visa.html",
  checkedOn: "2026-12-19",
};

// This list is limited to the Delhi tourism checklist, without a guarantor.
// The calling screen verifies this scope before displaying the list.
export function checklist(person: Person): ChecklistItem[] {
  const items: ChecklistItem[] = [];
  const put = (
    id: string,
    title: string,
    detail: string,
    url = sources.checklist,
  ) => items.push({ id, title, detail, url });

  put(
    "passport",
    "Current passport",
    "Check validity and more than two blank pages. Keep your passport offline.",
  );
  if (person.previousPassport === "yes") {
    put(
      "previous",
      "Previous passports",
      "Set aside your earlier passports with your current one.",
    );
  } else if (person.previousPassport === "unknown") {
    put(
      "history",
      "Have you had another passport?",
      "Confirm your passport history to personalize this list.",
    );
  }
  put(
    "copies",
    "Passport copies",
    "Prepare A4 photocopies of the first and last pages of your current passport.",
  );
  put(
    "form",
    "Signed application form",
    "Complete and sign the current application form.",
    sources.guidance,
  );
  put(
    "photo",
    "Recent photograph",
    "Check VFS photo specifications and use a photo taken within the last six months.",
    sources.guidance,
  );
  put(
    "travel",
    "Travel dates",
    "Keep a document showing your journey into and out of Japan.",
  );
  put(
    "schedule",
    "Schedule of Stay",
    "Review each day, including accommodation details and a contact in Japan.",
    sources.schedule,
  );
  put(
    "financial",
    "Financial records",
    "Keep your latest income tax return offline, or six months of bank statements if it is unavailable.",
  );
  put(
    "circumstances",
    "Check special circumstances",
    "Check the official list for an explanatory letter, student or dependent documents, or proof of relationship if applicable.",
  );
  return items;
}

export function validDate(iso?: string): iso is string {
  return (
    !!iso &&
    /^[1-9]\d{3}-\d{2}-\d{2}$/.test(iso) &&
    Number.isFinite(Date.parse(iso)) &&
    new Date(iso).toISOString().slice(0, 10) === iso
  );
}

// Treat each input as an event-local calendar date, never a browser-local
// instant. UTC midnight is used only to count date boundaries, including DST.
function distance(start: string, end: string) {
  return (Date.parse(end) - Date.parse(start)) / 86_400_000;
}

function show(iso: string) {
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function calendarOK(days: Day[]) {
  return (
    days.length > 0 &&
    days.every(
      (day, index) =>
        validDate(day.date) &&
        (!index || distance(days[index - 1].date, day.date) === 1),
    )
  );
}

function missing(day: Day, last: boolean) {
  const fields = [];
  const blank = (s: string) =>
    /^(?:tbd|to be confirmed|todo|n\/?a|[-–—?]+)?$/i.test(clean(s));
  if (blank(day.activity)) fields.push("activity");
  if (!last && blank(day.contact)) fields.push("contact");
  if (!last && blank(day.accommodation)) fields.push("accommodation");
  return fields;
}

export function daysComplete(days: Day[]) {
  return (
    calendarOK(days) &&
    days.every(
      (day, i) =>
        !missing(day, i === days.length - 1).length &&
        !dayCells(day).some(unsafeText),
    )
  );
}

export function pageDiff(before: Day[], after: Day[]) {
  return compareLayout(
    before,
    after,
    daysComplete(before) !== daysComplete(after),
  );
}

export function changedPages(before: Day[], after: Day[]) {
  return pageDiff(before, after).pages;
}

function property(text: string) {
  return clean(text.toLowerCase().replace(/[,.]/g, " "));
}

export function findings(trip: Trip): Finding[] {
  const f = trip.facts;
  const rows = trip.days;
  const list: Finding[] = [];
  function add(
    id: string,
    level: Finding["level"],
    title: string,
    detail: string,
    ...keys: FieldKey[]
  ) {
    list.push({ id, level, title, detail, keys });
  }

  const dateFields: FieldKey[] = [
    "departure",
    "arrival",
    "returnDate",
    "checkIn",
    "checkOut",
    "draftArrival",
    "draftReturn",
    "policyStart",
    "policyEnd",
    "deadline",
  ];
  const invalid = dateFields.filter(
    (key) => f[key]?.trim() && !validDate(f[key]),
  );
  if (invalid.length) {
    add(
      "date-format",
      "issue",
      "Confirm unclear dates",
      "Use the full year, month and day from the original. Check ambiguous date order before entering a date.",
      ...invalid,
    );
  }

  const {
    departure,
    arrival,
    returnDate,
    checkIn,
    checkOut,
    draftArrival,
    draftReturn,
    policyStart,
    policyEnd,
  } = f;
  if (!arrival?.trim() || !returnDate?.trim()) {
    add(
      "journey",
      "question",
      "Confirm both travel dates",
      "Use your arrival in Japan and the day you depart Japan, each in local time.",
      "arrival",
      "returnDate",
    );
  }
  if (validDate(departure) && validDate(arrival)) {
    const gap = distance(departure, arrival);
    if (gap < 0) {
      add(
        "outbound",
        "issue",
        "Arrival precedes departure",
        "Check the dates printed for departure from India and arrival in Japan.",
        "departure",
        "arrival",
      );
    } else if (gap > 1) {
      add(
        "outbound",
        "question",
        "Check the journey length",
        "The outbound dates are more than a day apart. Check for a stop or a missing segment.",
        "departure",
        "arrival",
      );
    } else {
      add(
        "outbound",
        "match",
        gap ? "Overnight arrival accounted for" : "Travel dates are in order",
        "Leave India on " +
          show(departure) +
          " and arrive in Japan on " +
          show(arrival) +
          ".",
        "departure",
        "arrival",
      );
    }
  }
  const reversed =
    validDate(arrival) && validDate(returnDate) && returnDate < arrival;
  if (reversed) {
    add(
      "return",
      "issue",
      "Departure precedes arrival in Japan",
      "Check both local dates on your travel document.",
      "arrival",
      "returnDate",
    );
  }

  const hotelInvalid =
    validDate(checkIn) && validDate(checkOut) && checkIn >= checkOut;
  if (hotelInvalid) {
    add(
      "stay",
      "issue",
      "Check the order of the hotel dates",
      "Check-in must be before checkout for an overnight stay.",
      "checkIn",
      "checkOut",
    );
  } else if (!reversed) {
    if (!checkIn?.trim() || !checkOut?.trim()) {
      add(
        "hotel-dates",
        "question",
        "Check the hotel dates",
        "Add check-in and checkout to compare the nights in your schedule.",
        "checkIn",
        "checkOut",
      );
    }
    if (validDate(arrival) && validDate(checkIn) && arrival !== checkIn) {
      const earlier = arrival < checkIn;
      add(
        "first-night",
        earlier ? "issue" : "question",
        earlier
          ? "Where will you stay on arrival?"
          : "Check your later arrival",
        "You arrive on " +
          show(arrival) +
          " and check-in is " +
          show(checkIn) +
          ". " +
          (earlier
            ? "Add the actual lodging details for the gap."
            : "Confirm whether the earlier night is intentional and the hotel will hold the room."),
        "arrival",
        "checkIn",
      );
    }
    if (
      validDate(returnDate) &&
      validDate(checkOut) &&
      returnDate !== checkOut
    ) {
      const gap = returnDate > checkOut;
      add(
        "last-night",
        gap ? "issue" : "question",
        gap ? "Check the last night in Japan" : "Checkout is after departure",
        "Checkout is " +
          show(checkOut) +
          " and departure is " +
          show(returnDate) +
          ". " +
          (gap
            ? "Add the actual lodging details for the gap."
            : "Confirm whether that is intentional."),
        "checkOut",
        "returnDate",
      );
    }
    if (
      validDate(arrival) &&
      validDate(returnDate) &&
      checkIn === arrival &&
      checkOut === returnDate
    ) {
      const nights = distance(arrival, returnDate);
      add(
        "stay",
        "match",
        "Hotel dates align",
        nights +
          (nights === 1 ? " night" : " nights") +
          " from " +
          show(arrival) +
          " to checkout on " +
          show(returnDate) +
          ".",
        "arrival",
        "returnDate",
        "checkIn",
        "checkOut",
      );
    }
  }

  for (const [draftKey, factKey, label] of [
    ["draftArrival", "arrival", "Arrival"],
    ["draftReturn", "returnDate", "Departure"],
  ] as const) {
    const draft = f[draftKey];
    const confirmed = f[factKey];
    if (validDate(draft) && validDate(confirmed) && draft !== confirmed) {
      add(
        draftKey,
        "issue",
        label + " differs in the supplied schedule",
        "The schedule says " +
          show(draft) +
          " and the travel date is " +
          show(confirmed) +
          ". Confirm the current date before correcting a draft.",
        draftKey,
        factKey,
      );
    }
  }
  if (
    validDate(draftArrival) &&
    validDate(draftReturn) &&
    draftReturn < draftArrival
  ) {
    add(
      "draft-order",
      "issue",
      "The supplied schedule runs backwards",
      "Check the first and last dates in your source schedule.",
      "draftArrival",
      "draftReturn",
    );
  }

  if (
    f.hotel?.trim() &&
    f.draftHotel?.trim() &&
    property(f.hotel) !== property(f.draftHotel)
  ) {
    add(
      "draftHotel",
      "issue",
      "Check the property name",
      "The hotel is listed as “" +
        f.hotel +
        "” and “" +
        f.draftHotel +
        "”. Confirm the property and spelling.",
      "hotel",
      "draftHotel",
    );
  }
  if (policyStart || policyEnd) {
    const startsLate =
      validDate(policyStart) && validDate(arrival) && policyStart > arrival;
    const endsEarly =
      validDate(policyEnd) && validDate(returnDate) && policyEnd < returnDate;
    const disclaimer =
      " This compares dates only. Confirm terms and times with the insurer.";
    if (
      validDate(policyStart) &&
      validDate(policyEnd) &&
      policyStart > policyEnd
    ) {
      add(
        "policy-order",
        "issue",
        "Check the policy dates",
        "The listed end precedes the start.",
        "policyStart",
        "policyEnd",
      );
    } else if (startsLate || endsEarly) {
      add(
        "policy",
        "question",
        "Review optional policy dates",
        [
          startsLate ? "The policy starts after arrival." : "",
          endsEarly ? "The policy ends before departure." : "",
        ]
          .filter(Boolean)
          .join(" ") + disclaimer,
        "policyStart",
        "policyEnd",
        "arrival",
        "returnDate",
      );
    } else if (
      validDate(policyStart) &&
      validDate(policyEnd) &&
      validDate(arrival) &&
      validDate(returnDate) &&
      !reversed
    ) {
      add(
        "policy",
        "match",
        "Optional policy dates align",
        "The listed dates span the stay in Japan." + disclaimer,
        "policyStart",
        "policyEnd",
      );
    } else if (!policyStart || !policyEnd) {
      add(
        "policy",
        "question",
        "Optional policy dates are incomplete",
        "Check both dates before comparing the policy with your stay.",
        "policyStart",
        "policyEnd",
      );
    }
  }

  if (!rows.length) {
    add(
      "no-rows",
      "question",
      "Prepare your Schedule of Stay",
      "Add the dates and actual plans for each day.",
      "arrival",
      "returnDate",
    );
  } else {
    if (rows.some((day) => dayCells(day).some(unsafeText))) {
      add(
        "row-text",
        "issue",
        "Review hidden characters",
        "Retype the affected row in plain text before creating a document.",
      );
    }
    if (!calendarOK(rows)) {
      add(
        "row-order",
        "issue",
        "Check the schedule sequence",
        "Look for a repeated, missing or invalid date. Include a row for each day, in order.",
        "arrival",
        "returnDate",
      );
    } else if (
      (validDate(arrival) && rows[0].date !== arrival) ||
      (validDate(returnDate) && rows[rows.length - 1].date !== returnDate)
    ) {
      add(
        "row-dates",
        "issue",
        "Your working schedule has different dates",
        "The current rows run from " +
          show(rows[0].date) +
          " to " +
          show(rows[rows.length - 1].date) +
          ". Check the actual arrival and departure dates.",
        "arrival",
        "returnDate",
      );
    }
    const gaps = rows
      .map((day, index) => ({
        day,
        fields: missing(day, index === rows.length - 1),
      }))
      .filter((g) => g.fields.length);
    if (gaps.length) {
      const { day, fields } = gaps[0];
      const when = validDate(day.date) ? " on " + show(day.date) : "";
      add(
        "row-gaps",
        "question",
        gaps.length +
          (gaps.length === 1 ? " day needs details" : " days need details"),
        "Add " +
          fields.join(", ") +
          when +
          ". Use your actual plans and contact details.",
        "hotel",
        "contact",
      );
    } else if (
      daysComplete(rows) &&
      rows[0].date === arrival &&
      rows[rows.length - 1].date === returnDate
    ) {
      add(
        "rows",
        "match",
        "Daily entries are filled in",
        "Dates run in order from arrival through departure. Verify all details against the originals.",
        "arrival",
        "returnDate",
      );
    }
    if (validDate(checkIn) && validDate(checkOut) && f.hotel?.trim()) {
      const hotel = property(f.hotel);
      const changed = rows.find((day) => {
        const name = property(day.accommodation);
        return (
          validDate(day.date) &&
          day.date >= checkIn &&
          day.date < checkOut &&
          name &&
          name !== "same as above" &&
          name !== hotel &&
          !name.startsWith(hotel + " ") &&
          !hotel.startsWith(name + " ")
        );
      });
      if (changed) {
        add(
          "row-hotel",
          "question",
          "Check the accommodation on " + show(changed.date),
          "The working schedule says “" +
            changed.accommodation +
            "” and the hotel record says “" +
            f.hotel +
            "”. Confirm which property to list.",
          "hotel",
        );
      }
    }
  }

  const order = { issue: 0, question: 1, match: 2 };
  return list.sort((a, b) => order[a.level] - order[b.level]);
}
