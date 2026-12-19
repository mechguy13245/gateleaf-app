import { validDate, staySummary, staysFor, staysAt } from "./stays";
import type { Day, FieldKey, Person, Stay, Trip } from "./types";
import { clean, compareLayout, dayCells, unsafeText } from "./packet/layout";
import {
  conflictingPlan,
  hotelConfirmed,
  incompleteContact,
  oldHotel,
} from "./schedule-review";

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
  consulates:
    "https://www.in.emb-japan.go.jp/itpr_en/Contact-US-ConsulatesInIndia.html",
  students:
    "https://www.vfsglobal.com/one-pager/japan/india/delhi/pdf/document-checklist-single-entry.pdf",
  universityRequirements:
    "https://www.vfsglobal.com/one-pager/japan/india/delhi/pdf/requsite.pdf",
  checkedOn: "2026-12-19",
};

// Old saved trips have a single answer. New applicants must confirm individually.
export function confirmedFor(trip: Trip, applicant: Person) {
  return applicant.scopeConfirmed ?? trip.scopeConfirmed;
}

export const groupBookingReminder =
  "Optional organizer check. If only the lead guest is named, check who the reservation covers. Ask the hotel to confirm the guest list if needed.";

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
    "Check the current VFS specifications. Use a color photo on a white background taken in the last six months.",
    sources.guidance,
  );
  if (person.explanation) {
    put(
      "explanation",
      "Covering letter",
      "Explain only the special circumstance that needs context. Check dates and supporting facts against the application.",
    );
  }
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
  if (person.taxReturn === "yes") {
    put(
      "tax-return",
      "Income tax return" + (person.student ? " (applicant)" : ""),
      "Set aside your latest income tax return. Keep it offline.",
    );
  } else if (person.taxReturn === "no") {
    put(
      "bank-statement",
      "Six months of bank statements" + (person.student ? " (applicant)" : ""),
      "Use the applicant’s own statements if their latest income tax return is unavailable. Keep them offline.",
    );
  } else {
    put(
      "financial",
      "Financial records" + (person.student ? " (applicant)" : ""),
      "Keep your latest income tax return offline, or six months of bank statements if it is unavailable.",
    );
  }
  if (person.student) {
    put(
      "student-consent",
      "Student consent",
      "The standard Delhi tourism list includes consent from parents or a spouse for a student. Confirm which route applies with VFS.",
    );
    put(
      "student-finances",
      "Parent or spouse financial records",
      "These are the parent’s or spouse’s records. Check their latest tax return or, if unavailable, six months of their bank statements. Confirm with VFS which records apply to your situation.",
    );
  }
  if (person.withDependent) {
    put(
      "relationship",
      "Proof of relationship",
      "When accompanied by a dependent, check VFS examples such as a passport copy or marriage or birth certificate.",
    );
  }
  if (!person.student && !person.explanation && !person.withDependent) {
    put(
      "circumstances",
      "Check special circumstances",
      "Confirm whether any special circumstance applies. Students and adults traveling with a dependent should check their specific list.",
    );
  }
  return items;
}

export { validDate };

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

// A change of cities in Japan is not an exit. Only flag explicit international departures.
export function describesExit(activity: string) {
  const plan = clean(activity);
  return (
    /\b(?:depart(?:ing)?(?: from)?|departure from|leav(?:e|ing)|fly(?:ing)? (?:out of|from)) Japan\b(?! (?:Airlines|Rail(?:ways)?)\b)/i.test(
      plan,
    ) ||
    /\b(?:return(?:ing)?|fly(?:ing)?|flight)(?: back)? to (?:India|Delhi|Mumbai|Bengaluru)\b/i.test(
      plan,
    ) ||
    /\bdepart(?:ing)?(?: from)? (?:Tokyo|Osaka) for (?:India|Delhi|Mumbai|Bengaluru)\b/i.test(
      plan,
    )
  );
}

// Consider only whole-field placeholders. A longer plan can include a note
// about a pending reservation without losing its actual itinerary.
function blank(value: string) {
  const compact = value.normalize("NFKC").replace(/[\s./_?–—-]+/gu, "");
  return /^(?:tbd|tbc|tobeconfirmed|tobedecided|tobedetermined|todo|na|pending|unknown)?$/i.test(
    compact,
  );
}

function contactKey(value: string) {
  const text = clean(value.normalize("NFKC")).toLowerCase();
  // Strip visual separators only for phone numbers, never in an email address.
  return /^\+?[\d ().-]+$/.test(text) ? text.replace(/[ ().-]/g, "") : text;
}

// A traveler may have deliberately entered a different contact. Offer the
// booking value for review only when exactly one booking covers this night.
export function bookingContactForReview(
  day: Day,
  places: Stay[],
  returnDate?: string,
) {
  if (
    !validDate(day.date) ||
    (validDate(returnDate) && day.date >= returnDate) ||
    blank(day.contact)
  )
    return;
  const booked = staysAt(places, day.date);
  if (booked.length !== 1) return;
  const contact = booked[0].contact;
  if (
    !blank(contact) &&
    !incompleteContact(contact) &&
    contactKey(day.contact) !== contactKey(contact)
  )
    return contact;
}

export function missing(day: Day, last: boolean) {
  const fields = [];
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
        !incompleteContact(day.contact) &&
        !conflictingPlan(day) &&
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

export function bookingHotelDiffers(day: Day, places: Stay[]) {
  const booked = staysAt(places, day.date);
  if (booked.length !== 1 || !booked[0].hotel.trim()) return false;
  const hotel = property(booked[0].hotel);
  const name = property(day.accommodation);
  return (
    validDate(day.date) &&
    name &&
    name !== "same as above" &&
    name !== hotel &&
    !name.startsWith(hotel + " ") &&
    !hotel.startsWith(name + " ")
  );
}

export function conflictedHotel(trip: Trip, day: Day, places = staysFor(trip)) {
  if (!bookingHotelDiffers(day, places)) return;
  const booking = staysAt(places, day.date)[0];
  if (!hotelConfirmed(trip, day, booking.hotel)) return booking;
}

export function reviewField(
  trip: Trip,
  id: string,
): [number, keyof Day] | undefined {
  const places = staysFor(trip);
  for (const [i, row] of trip.days.entries()) {
    if (id === "row-hotel" && conflictedHotel(trip, row, places))
      return [i, "accommodation"];
    if (id === "row-activity-date" && conflictingPlan(row))
      return [i, "activity"];
    if (id === "row-activity-hotel" && oldHotel(trip, row))
      return [i, "activity"];
    if (id === "row-contact-format" && incompleteContact(row.contact))
      return [i, "contact"];
  }
}

export function blocksReview(f: Finding) {
  return f.level === "issue" || f.id === "row-hotel";
}

export function readyForReview(trip: Trip, checks = findings(trip)) {
  return (
    validDate(trip.facts.arrival) &&
    validDate(trip.facts.returnDate) &&
    daysComplete(trip.days) &&
    !checks.some(blocksReview)
  );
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
  const places = staysFor(trip);
  const invalidContact = places.find((s) => incompleteContact(s.contact));
  if (invalidContact)
    add(
      "contact-format",
      "issue",
      "Check the contact for " + (invalidContact.hotel || "your stay"),
      "“" +
        invalidContact.contact +
        "” looks incomplete. Enter the full contact once in the stay to update matching nights.",
      ...(places.length === 1 ? ["contact" as const] : []),
    );
  if (places.length > 1) {
    const { nights, gaps, conflicts } = staySummary(places, f);
    const incomplete = places.filter(
      (s) =>
        !validDate(s.checkIn) ||
        !validDate(s.checkOut) ||
        s.checkOut <= s.checkIn,
    );
    const outside = places.filter(
      (s) =>
        validDate(arrival) &&
        validDate(returnDate) &&
        validDate(s.checkIn) &&
        validDate(s.checkOut) &&
        (s.checkIn < arrival || s.checkOut > returnDate),
    );
    if (incomplete.length)
      add(
        "stay-dates",
        "issue",
        "Check the dates for each stay",
        incomplete.map((s) => s.hotel || "Unnamed stay").join(", ") +
          ". Enter a check-in and later checkout for each place.",
      );
    if (outside.length)
      add(
        "stay-outside",
        "question",
        "Check nights outside your trip",
        outside.map((s) => s.hotel || "Unnamed stay").join(", ") +
          ". Confirm whether the extra nights are intentional.",
        "arrival",
        "returnDate",
      );
    if (gaps.length)
      add(
        "stay-gap",
        "issue",
        gaps.length === 1
          ? "One night has no stay"
          : gaps.length + " nights have no stay",
        "Where will you spend the night of " +
          gaps
            .slice(0, 5)
            .map((n) => show(n.date))
            .join(", ") +
          (gaps.length > 5 ? " and " + (gaps.length - 5) + " more" : "") +
          "? Add the actual stay or overnight travel details.",
      );
    if (conflicts.length)
      add(
        "stay-overlap",
        "issue",
        "More than one stay on the same night",
        conflicts
          .slice(0, 3)
          .map(
            (n) =>
              show(n.date) +
              " — " +
              n.stays.map((s) => s.hotel || "Unnamed stay").join(" and "),
          )
          .join(". ") +
          ". Check for an old reservation or a date error. Gateleaf hasn’t picked a property for these nights.",
      );
    if (
      nights.length &&
      !gaps.length &&
      !conflicts.length &&
      !incomplete.length &&
      !outside.length
    )
      add(
        "stay",
        "match",
        "Every night has a stay",
        nights.length +
          " nights across " +
          places.length +
          " stays. Checkout is a departure day, so moving hotels that day leaves no gap.",
      );
  } else if (hotelInvalid) {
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
    !places.some((s) => property(s.hotel) === property(f.draftHotel!))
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
    // The date correction already prompts for both activities. Recheck
    // after alignment in case an earlier departure line was left in place.
    const earlyExit =
      validDate(returnDate) &&
      rows.at(-1)?.date === returnDate &&
      (!draftReturn || draftReturn === returnDate) &&
      rows.find(
        (d) =>
          validDate(d.date) && d.date < returnDate && describesExit(d.activity),
      );
    if (earlyExit)
      add(
        "row-departure",
        "question",
        "Check the departure plan on " + show(earlyExit.date),
        "This entry mentions leaving Japan before the recorded departure on " +
          show(returnDate!) +
          ". Check the activity on both days.",
        "returnDate",
      );
    const datedPlan = rows.find(conflictingPlan);
    if (datedPlan && validDate(datedPlan.date)) {
      const label = conflictingPlan(datedPlan)!;
      add(
        "row-activity-date",
        "issue",
        "Check the activity date on " + show(datedPlan.date),
        "This plan starts with “" +
          label.label +
          "”. " +
          (label.ambiguous
            ? "Spell out the month to make the date clear."
            : "Move the plan to its date or correct the date in the activity."),
      );
    }
    const previous = rows.find((row) => oldHotel(trip, row));
    if (previous && validDate(previous.date))
      add(
        "row-activity-hotel",
        "issue",
        "Check the previous hotel on " + show(previous.date),
        "The activity still mentions “" +
          oldHotel(trip, previous) +
          "”. Edit it or confirm you still plan to visit.",
      );
    const fragment = rows.find((row) => incompleteContact(row.contact));
    if (fragment && validDate(fragment.date) && !invalidContact)
      add(
        "row-contact-format",
        "issue",
        "Check the contact on " + show(fragment.date),
        "“" +
          fragment.contact +
          "” looks incomplete. Check the full number or email on your booking.",
      );
    const gaps = rows
      .map((day, index) => ({
        day,
        fields: missing(
          day,
          index === rows.length - 1 ||
            (validDate(returnDate) && day.date >= returnDate),
        ),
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
      !previous &&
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
    if (places.length) {
      const contacts = rows.filter((day) =>
        bookingContactForReview(day, places, returnDate),
      );
      if (contacts.length) {
        add(
          "row-contact",
          "question",
          contacts.length === 1
            ? "Check the contact on " + show(contacts[0].date)
            : "Check contacts for " + contacts.length + " nights",
          "The schedule and booking list different contacts" +
            (contacts.length === 1
              ? ""
              : " on " +
                contacts
                  .slice(0, 3)
                  .map((day) => show(day.date))
                  .join(", ") +
                (contacts.length > 3 ? " and other dates" : "")) +
            ". Keep your own contact if intended, or use the booking contact in the schedule.",
          ...(places.length === 1 ? ["contact" as const] : []),
        );
      }
      const changed = rows.find((day) => conflictedHotel(trip, day, places));
      if (changed) {
        add(
          "row-hotel",
          "question",
          "Check the accommodation on " + show(changed.date),
          "The working schedule says “" +
            changed.accommodation +
            "” and the hotel record says “" +
            staysAt(places, changed.date)[0].hotel +
            "”. Confirm which property to list.",
          ...(places.length === 1 ? ["hotel" as const] : []),
        );
      }
    }
  }

  const order = { issue: 0, question: 1, match: 2 };
  return list.sort((a, b) => order[a.level] - order[b.level]);
}
