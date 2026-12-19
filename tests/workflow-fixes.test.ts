import assert from "node:assert/strict";
import { test } from "node:test";
import {
  bookingContactForReview,
  daysComplete,
  describesExit,
  findings,
  missing,
  pageDiff,
} from "../src/lib/rules";
import { primaryStay, staysFor } from "../src/lib/stays";
import { applyEvidence, newTrip, removeSource } from "../src/lib/trip";
import { stayKeys, type Source, type Trip } from "../src/lib/types";

const booking = {
  hotel: "Harbor Lodge",
  contact: "front.desk@example.test",
  checkIn: "2027-09-14",
  checkOut: "2027-09-16",
};
function bookedTrip(): Trip {
  const file: Source = {
    id: "voucher",
    name: "Original booking.pdf",
    addedAt: "2027-08-01",
    kind: "hotel",
    days: [],
    warnings: [],
    fields: stayKeys.map((key) => ({
      key,
      page: 1,
      value: booking[key],
      evidence: booking[key],
    })),
  };
  const t = applyEvidence(
    newTrip(),
    {
      arrival: booking.checkIn,
      returnDate: booking.checkOut,
      ...booking,
    },
    Object.fromEntries(stayKeys.map((key) => [key, file.id])),
    [file],
  );
  t.days[0].activity = "Arrive in Kobe";
  t.days[1].activity = "Walk around the harbor";
  t.days[2].activity = "Depart for home";
  return t;
}

test("departure wording handles optional prepositions and avoids domestic connections", () => {
  for (const plan of [
    "Depart from Japan after lunch",
    "Departing from   Japan to Singapore",
    "Departure from Japan via Haneda",
    "Fly out of Japan on the afternoon flight",
    "Departing from Osaka for Mumbai",
  ])
    assert.ok(describesExit(plan), plan);
  for (const plan of [
    "Depart from Kobe for Kyoto",
    "Fly from Fukuoka to Sapporo",
    "Departure from Japan Airlines lounge",
    "Leaving Japan Rail office before lunch",
  ])
    assert.equal(describesExit(plan), false, plan);
  const t = bookedTrip();
  t.days[1].activity = "Depart from Japan on an overnight flight";
  const exit = findings(t).find((f) => f.id === "row-departure");
  assert.equal(exit?.level, "question");
  assert.match(exit!.title, /15 Sept? 2027/);
});

test("whole-field placeholders prevent review, including spaced or full-width punctuation", () => {
  const t = bookedTrip();
  const original = structuredClone(t.days);
  assert.ok(daysComplete(original));
  for (const field of ["contact", "activity", "accommodation"] as const) {
    for (const text of [
      "t. b. c.",
      "Ｔ．Ｂ．Ｄ．",
      "To be determined",
      "N / A",
      "Pending",
      "…",
    ]) {
      t.days[1] = { ...original[1], [field]: text };
      assert.deepEqual(missing(t.days[1], false), [field], text);
      assert.equal(daysComplete(t.days), false, text);
      assert.equal(pageDiff(original, t.days).all, true);
      assert.ok(findings(t).some((f) => f.id === "row-gaps"));
      assert.ok(!findings(t).some((f) => f.id === "row-contact"));
    }
  }
  t.days[1] = {
    ...original[1],
    activity: "Visit the museum, lunch booking pending",
  };
  assert.ok(daysComplete(t.days));
});

test("reissuing a removed voucher offers the new contact for each night, preserving traveler edits", () => {
  const t = bookedTrip();
  t.days[1].contact = "host@example.test";
  const without = removeSource(t, "voucher");
  const next = applyEvidence(
    without,
    { ...without.facts, ...booking, contact: "frontdesk@example.test" },
    without.origins,
    [],
  );
  const places = staysFor(next);
  const review = () =>
    next.days.map((d) =>
      bookingContactForReview(d, places, next.facts.returnDate),
    );
  const question = () => findings(next).find((f) => f.id === "row-contact");
  assert.equal(question()?.level, "question");
  assert.deepEqual(
    next.days.map((d) => d.contact),
    [booking.contact, "host@example.test", ""],
  );
  assert.deepEqual(review(), [
    next.facts.contact,
    next.facts.contact,
    undefined,
  ]);
  next.days[0].contact = review()[0]!;
  assert.equal(next.days[1].contact, "host@example.test");
  assert.deepEqual(review(), [undefined, next.facts.contact, undefined]);
  assert.match(question()!.title, /15 Sept? 2027/);
  next.days[1].contact = review()[1]!;
  assert.equal(question(), undefined);
  assert.equal(t.days[0].contact, booking.contact);
});

test("contact comparisons ignore cosmetic formatting and keep email punctuation meaningful", () => {
  const t = bookedTrip();
  const stay = primaryStay(t.facts);
  const row = t.days[0];
  const compare = (a: string, b: string) =>
    bookingContactForReview({ ...row, contact: a }, [{ ...stay, contact: b }]);
  assert.equal(compare("+81 (78) 000-0000", "+81 78 000 0000"), undefined);
  assert.equal(
    compare("ＯＦＦＩＣＥ@example.test", "office@example.test"),
    undefined,
  );
  assert.equal(
    compare("desk.1@example.test", "desk1@example.test"),
    "desk1@example.test",
  );
  assert.equal(compare("", "desk@example.test"), undefined);
  assert.equal(compare("host@example.test", ""), undefined);
  assert.equal(compare("host@example.test", "TBC"), undefined);
});

test("the editor cannot propose a stay during overlapping bookings or after departure", () => {
  const t = bookedTrip();
  const first = primaryStay({ ...booking, checkOut: "2027-09-18" });
  const second = primaryStay({
    ...booking,
    hotel: "Hill Lodge",
    contact: "hill@example.test",
  });
  const night = { ...t.days[0], contact: "host@example.test" };
  const last = { ...t.days[2], contact: "host@example.test" };
  assert.equal(bookingContactForReview(night, [first, second]), undefined);
  assert.equal(
    bookingContactForReview(last, [first], t.facts.returnDate),
    undefined,
  );
  assert.equal(
    bookingContactForReview(night, [second], t.facts.returnDate),
    second.contact,
  );
});
