import assert from "node:assert/strict";
import {
  basisSignature,
  changedFields,
  dateDifferences,
  deadlineLabel,
  defaultFiling,
  prepareReply,
  replyFor,
  responseBasis,
  saveReply,
} from "../src/lib/filing";
import {
  checklist,
  confirmedFor,
  daysComplete,
  findings,
  pageDiff,
} from "../src/lib/rules";
import { splitStays, staysFor, staySummary, withStays } from "../src/lib/stays";
import { applyEvidence, removeSource, reopenTasks } from "../src/lib/trip";
import {
  stayKeys,
  tripSchema,
  type Facts,
  type Filing,
  type Person,
  type Source,
  type Stay,
  type Trip,
} from "../src/lib/types";

type Workflow = {
  id: string;
  split: "dev" | "holdout";
  category: string;
  run: () => void | Promise<void>;
};
function cases(split: Workflow["split"]) {
  return (category: string, id: string, run: Workflow["run"]): Workflow => ({
    id,
    split,
    category,
    run,
  });
}
const dev = cases("dev");
const holdout = cases("holdout");

// Synthetic, local calendar dates. No network, model, system clock, or shared mutable trip.
const feb = (day: number) => "2027-02-" + String(day).padStart(2, "0");
const flights = { departure: feb(2), arrival: feb(3), returnDate: feb(7) };
function person(name: string, extra: Partial<Person> = {}): Person {
  return {
    id: name,
    name,
    previousPassport: "no",
    checked: [],
    scopeConfirmed: true,
    ...extra,
  };
}
function empty(): Trip {
  return {
    id: "family",
    title: "Winter holiday",
    version: 0,
    sources: [],
    facts: {},
    origins: {},
    days: [],
    people: [person("Asha")],
    filings: [],
    lastPrint: [],
    reviewed: false,
    response: "",
    requestDone: false,
    scopeConfirmed: false,
  };
}
function stay(
  hotel: string,
  checkIn: string,
  checkOut: string,
  contact: string,
): Stay {
  return { hotel, checkIn, checkOut, contact, origins: {} };
}
const tokyo = (from = 3, to = 5) =>
  stay("Pine Garden Tokyo", feb(from), feb(to), "tokyo@example.test");
const kyoto = (from = 5, to = 7) =>
  stay("Maple Inn Kyoto", feb(from), feb(to), "kyoto@example.test");
function booking(id: string, s: Stay): Source {
  return {
    id,
    name: id + ".pdf",
    addedAt: "2027-01-08",
    kind: "hotel",
    days: [],
    warnings: [],
    fields: stayKeys.map((key) => ({
      key,
      value: s[key],
      evidence: s[key],
      page: 1,
    })),
  };
}
function update(
  t: Trip,
  changes: Facts,
  stays = staysFor(t),
  files: Source[] = [],
): Trip {
  const m = withStays({ ...t.facts, ...changes }, t.origins, stays);
  return reopenTasks(
    t,
    applyEvidence(t, m.facts, m.origins, files, false, m.additionalStays),
  );
}
function holiday(): Trip {
  const files = [booking("second", kyoto()), booking("first", tokyo())];
  const bookings = splitStays(empty(), files);
  assert.ok(bookings, "Separate confirmations should produce two stays");
  const t = update(empty(), flights, bookings, files);
  const plans = [
    "Arrive at Haneda",
    "Visit Ueno Park",
    "Depart Tokyo for Kyoto by train",
    "Walk in Gion",
    "Depart Japan via Kansai",
  ];
  t.days.forEach((d, i) => {
    d.activity = plans[i];
  });
  return tripSchema.parse(t);
}
function submitted(t: Trip, p = t.people[0]): Filing {
  return {
    id: "copy-" + p.id,
    personId: p.id,
    name: p.name,
    submittedAt: "2027-01-10",
    days: structuredClone(t.days),
    note: "Private reference 9XJ",
  };
}
function family(): Trip {
  const t = holiday();
  t.people.push(person("Neel"));
  t.filings = t.people.map((p) => submitted(t, p));
  return t;
}
function level(t: Trip, id: string) {
  return findings(t).find((f) => f.id === id)?.level;
}
function tasks(p: Person) {
  return checklist(p).map((item) => item.id);
}
function signed(t: Trip, id: string) {
  return basisSignature(responseBasis(t, id));
}
function printed(t: Trip): Trip {
  return {
    ...t,
    lastPrint: structuredClone(t.days),
    reviewed: true,
    people: t.people.map((p) => ({
      ...p,
      checked: ["photo", "travel", "schedule"],
    })),
  };
}

export const workflows: Workflow[] = [
  dev("checks", "overnight-inbound-domestic-transfer", () => {
    const t = holiday();
    assert.equal(t.days[0].date, feb(3));
    assert.equal(level(t, "outbound"), "match");
    assert.equal(
      level(t, "row-departure"),
      undefined,
      "A domestic train is not an international exit",
    );
    assert.deepEqual(
      findings(t).filter((f) => f.level === "issue"),
      [],
    );
  }),
  dev("checks", "contradictory-draft-both-ends", () => {
    const t = update(holiday(), {
      draftArrival: feb(2),
      draftReturn: feb(6),
      draftHotel: "MAPLE INN, KYOTO.",
    });
    assert.equal(level(t, "draftArrival"), "issue");
    assert.equal(level(t, "draftReturn"), "issue");
    assert.equal(
      level(t, "draftHotel"),
      undefined,
      "Second hotel is on the itinerary",
    );
    assert.equal(t.days.at(-1)?.date, feb(7));
  }),
  dev("checks", "policy-cut-short-on-both-sides", () => {
    const t = update(holiday(), { policyStart: feb(4), policyEnd: feb(6) });
    assert.equal(level(t, "policy"), "question");
    assert.equal(
      level(update(t, { policyStart: feb(3), policyEnd: feb(7) }), "policy"),
      "match",
    );
  }),
  dev("checks", "early-exit-to-chennai", () => {
    const t = holiday();
    t.days[3].activity = "Depart from Japan for Chennai on the evening flight";
    assert.equal(
      level(t, "row-departure"),
      "question",
      "Earlier explicit flight out needs review",
    );
    t.days[3].activity = "Depart from Kyoto for Osaka by train";
    assert.equal(level(t, "row-departure"), undefined);
  }),
  dev("checks", "invalid-day-in-rescheduled-ticket", () => {
    const t = update(holiday(), { returnDate: feb(29) });
    assert.equal(level(t, "date-format"), "issue");
    assert.ok(
      findings(t).some(
        (f) => f.level === "issue" && f.keys.includes("returnDate"),
      ),
    );
    assert.equal(
      t.days.at(-1)?.date,
      feb(7),
      "Invalid day should not erase existing plans",
    );
  }),

  dev("stays", "round-trip-hotel-revisit", () => {
    const files = [
      booking("return", tokyo(6, 7)),
      booking("first", tokyo(3, 4)),
      booking("middle", kyoto(4, 6)),
      booking("duplicate", tokyo(3, 4)),
    ];
    const stays = splitStays(empty(), files);
    assert.ok(stays);
    const t = update(empty(), flights, stays, files);
    assert.equal(staysFor(t).length, 3);
    assert.deepEqual(
      t.days.map((d) => d.contact),
      [tokyo().contact, kyoto().contact, kyoto().contact, tokyo().contact, ""],
    );
    assert.equal(level(t, "stay"), "match");
  }),
  dev("stays", "missing-night-between-confirmations", () => {
    const t = update(holiday(), {}, [tokyo(3, 4), kyoto()]);
    const coverage = staySummary(staysFor(t), t.facts);
    assert.deepEqual(
      coverage.gaps.map((n) => n.date),
      [feb(4)],
    );
    assert.equal(t.days[1].accommodation, "");
    assert.equal(t.days[1].contact, "");
    assert.equal(t.days[1].activity, "Visit Ueno Park");
    assert.equal(level(t, "stay-gap"), "issue");
  }),
  dev("stays", "rebook-while-old-confirmation-remains", () => {
    const first = holiday();
    const alternate = stay("Canal House", feb(5), feb(7), "canal@example.test");
    const t = update(first, {}, [...staysFor(first), alternate]);
    assert.equal(level(t, "stay-overlap"), "issue");
    assert.equal(t.days[2].accommodation, "");
    assert.equal(t.days[3].contact, "");
    const resolved = update(t, {}, [tokyo(), alternate]);
    assert.equal(level(resolved, "stay"), "match");
    assert.equal(resolved.days[3].contact, alternate.contact);
    assert.equal(resolved.days[2].accommodation, alternate.hotel);
  }),
  dev("stays", "one-file-multiple-reservations", () => {
    const merged = booking("bundle", kyoto());
    merged.fields.push(
      ...booking("other", tokyo()).fields.map((f) => ({ ...f, page: 2 })),
    );
    assert.equal(
      splitStays(holiday(), [merged]),
      null,
      "A combined document cannot be silently flattened into one stay",
    );
  }),
  dev("stays", "one-file-numbered-reservations", () => {
    // The reader numbers each stay, so one source can supply both bookings
    // without mixing their dates or contacts.
    const merged = booking("bundle", kyoto());
    merged.fields = [
      ...merged.fields.map((f) => ({ ...f, stay: 2 })),
      ...booking("other", tokyo()).fields.map((f) => ({ ...f, stay: 1 })),
    ];
    const stays = splitStays(empty(), [merged]);
    assert.ok(stays, "Numbered stays in one file become separate stays");
    assert.deepEqual(
      stays.map((s) => [s.hotel, s.checkIn, s.checkOut, s.contact]),
      [tokyo(), kyoto()].map((s) => [
        s.hotel,
        s.checkIn,
        s.checkOut,
        s.contact,
      ]),
      "Each stay keeps its own dates and contact",
    );
    const t = update(empty(), flights, stays, [merged]);
    assert.equal(staySummary(staysFor(t), t.facts).gaps.length, 0);
  }),
  dev("stays", "replacement-contact-after-source-removal", () => {
    const removed = removeSource(holiday(), "second");
    const updated = { ...kyoto(), contact: "new-desk@example.test" };
    const fixed = update(removed, {}, [...staysFor(removed), updated]);
    const stale = fixed.days
      .slice(2, 4)
      .some((d) => d.contact === kyoto().contact);
    const warned = findings(fixed).some(
      (f) => f.level !== "match" && /contact/i.test(f.title + " " + f.detail),
    );
    assert.ok(
      !stale || warned,
      "A reissued booking should replace or flag the old contact",
    );
  }),

  dev("updates", "move-return-after-family-print", () => {
    const before = printed(family());
    const next = update(before, { returnDate: feb(8) }, [tokyo(), kyoto(5, 8)]);
    assert.equal(next.reviewed, false);
    for (const p of next.people) assert.deepEqual(p.checked, ["photo"]);
    assert.equal(next.days.at(-1)?.date, feb(8));
    assert.equal(next.days.at(-1)?.activity, "");
    assert.equal(level(next, "row-departure"), "question");
    assert.equal(next.lastPrint.at(-1)?.date, feb(7));
    for (const filing of next.filings)
      assert.equal(filing.days.at(-1)?.date, feb(7));
  }),
  dev("updates", "shorten-stay-preserve-old-plans", () => {
    const next = update(printed(holiday()), { arrival: feb(4) }, [
      tokyo(4, 5),
      kyoto(),
    ]);
    assert.equal(next.days[0].activity, "Arrive at Haneda");
    assert.equal(level(next, "row-dates"), "issue");
    assert.equal(next.reviewed, false);
  }),
  dev("updates", "move-transfer-preserve-manual-contact", () => {
    const before = printed(holiday());
    before.days[2].contact = "local-host@example.test";
    const next = update(before, {}, [tokyo(3, 6), kyoto(6, 7)]);
    assert.equal(next.days[2].accommodation, tokyo().hotel);
    assert.equal(next.days[2].contact, "local-host@example.test");
    assert.equal(next.days[2].activity, before.days[2].activity);
    assert.deepEqual(next.people[0].checked, ["photo", "travel"]);
    assert.deepEqual(pageDiff(before.days, next.days).changedDates, [feb(5)]);
  }),
  dev("updates", "document-addition-preserves-schedule-checks", () => {
    const before = printed(family());
    const next = update(before, {
      deadline: "2027-01-19",
      request: "Please clarify the hotel address.",
    });
    assert.deepEqual(next.people, before.people);
    assert.deepEqual(next.days, before.days);
    assert.deepEqual(pageDiff(next.lastPrint, next.days).pages, []);
    assert.equal(next.requestDone, false);
  }),

  dev("filing", "blank-final-row-family-copy", () => {
    const t = family();
    const [a, b] = t.filings;
    b.days[4].activity = "";
    assert.deepEqual(dateDifferences(t, a), []);
    assert.deepEqual(
      dateDifferences(t, b).map((d) => [d.field, d.filed, d.now]),
      [["Departure", feb(6), feb(7)]],
    );
    assert.deepEqual(
      changedFields(b.days, t.days).map((c) => [c.date, c.field]),
      [[feb(7), "Activity"]],
    );
    const draft = prepareReply(t, b);
    assert.match(draft, /6 Feb 2027/);
    assert.match(draft, /7 Feb 2027/);
    assert.doesNotMatch(draft, /Asha|Neel|9XJ|example\.test/);
    assert.equal(b.days[4].activity, "");
  }),
  dev("filing", "independent-family-response-reopen", async () => {
    let t = update(family(), {
      request: "Confirm who is staying in Kyoto.",
      deadline: "2027-01-18",
    });
    const [a, b] = t.filings;
    assert.equal(defaultFiling(t), "");
    t = saveReply(t, a.id, await signed(t, a.id), "First draft", true);
    t = saveReply(t, b.id, await signed(t, b.id), "Second draft", true);
    t = tripSchema.parse(JSON.parse(JSON.stringify(t)));
    assert.equal(replyFor(t, a.id)?.text, "First draft");
    assert.equal(replyFor(t, b.id)?.text, "Second draft");
    const next = update(t, { request: "Send a revised list of dates." });
    for (const f of next.filings) {
      const prior = replyFor(t, f.id);
      const current = replyFor(next, f.id);
      assert.equal(prior?.done, true);
      assert.equal(current?.done, false);
      assert.equal(current?.text, prior?.text);
      assert.notEqual(await signed(next, f.id), current?.signature);
    }
  }),
  dev("filing", "rebooking-invalidates-ready-reply", async () => {
    const t = family();
    const id = t.filings[1].id;
    const done = saveReply(
      t,
      id,
      await signed(t, id),
      "Updated lodging details",
      true,
    );
    const changed = update(done, {}, [
      tokyo(),
      { ...kyoto(), hotel: "Hill Lodge Kyoto" },
    ]);
    assert.notEqual(
      await signed(changed, id),
      replyFor(changed, id)?.signature,
    );
    assert.deepEqual(
      changedFields(changed.filings[1].days, changed.days).map((d) => d.date),
      [feb(5), feb(6)],
    );
    assert.equal(changed.filings[1].days[3].accommodation, kyoto().hotel);
  }),
  dev("filing", "unfiled-request-with-new-year-deadline", () => {
    const t = update(holiday(), {
      request: "Please confirm the return date.",
      deadline: "2027-01-01",
    });
    const draft = prepareReply(t);
    assert.match(draft, /confirm the return date/);
    assert.doesNotMatch(draft, /I submitted|I have attached|my submitted/i);
    assert.match(deadlineLabel(t.facts.deadline!, "2026-12-31"), /tomorrow/i);
    assert.match(deadlineLabel(t.facts.deadline!, "2027-01-01"), /today/i);
    assert.match(deadlineLabel(t.facts.deadline!, "2027-01-02"), /passed/i);
  }),

  dev("organizer", "legacy-family-scope-opt-out", () => {
    const t = family();
    t.scopeConfirmed = true;
    delete t.people[0].scopeConfirmed;
    t.people[1].scopeConfirmed = false;
    const restored = tripSchema.parse(t);
    assert.equal(confirmedFor(restored, restored.people[0]), true);
    assert.equal(confirmedFor(restored, restored.people[1]), false);
  }),
  dev("organizer", "student-and-parent-separate-lists", () => {
    const t = holiday();
    t.people = [
      person("Raj", { withDependent: true, taxReturn: "yes" }),
      person("Ira", { student: true, taxReturn: "no" }),
    ];
    const [adult, student] = t.people.map(tasks);
    assert.ok(adult.includes("relationship") && adult.includes("tax-return"));
    assert.ok(
      !adult.includes("student-consent") && !adult.includes("bank-statement"),
    );
    assert.ok(
      student.includes("student-consent") &&
        student.includes("student-finances"),
    );
    assert.ok(
      student.includes("bank-statement") &&
        !student.includes("tax-return") &&
        !student.includes("relationship"),
    );
  }),
  dev("organizer", "resolve-unknown-passport-history", () => {
    const p = person("Ravi", {
      previousPassport: "unknown",
      checked: ["photo"],
    });
    assert.ok(tasks(p).includes("history"));
    assert.ok(!tasks(p).includes("previous"));
    const confirmed = tasks({ ...p, previousPassport: "yes" });
    assert.ok(confirmed.includes("previous") && !confirmed.includes("history"));
    assert.ok(!tasks({ ...p, previousPassport: "no" }).includes("previous"));
    assert.deepEqual(p.checked, ["photo"]);
  }),

  dev("readiness", "placeholder-contact-in-printed-schedule", () => {
    const t = printed(holiday());
    t.days[2].contact = "T.B.D.";
    assert.equal(
      daysComplete(t.days),
      false,
      "A placeholder is not a usable overnight contact",
    );
    assert.equal(level(t, "row-gaps"), "question");
    assert.equal(pageDiff(t.lastPrint, t.days).all, true);
  }),
  dev("readiness", "printed-overnight-field-removed", () => {
    const t = printed(holiday());
    assert.equal(
      daysComplete(t.days),
      true,
      "Empty final-night contact is intentional",
    );
    t.days[3].accommodation = "";
    assert.equal(daysComplete(t.days), false);
    assert.equal(level(t, "row-gaps"), "question");
    assert.deepEqual(pageDiff(t.lastPrint, t.days).changedDates, [feb(6)]);
    assert.equal(pageDiff(t.lastPrint, t.days).all, true);
  }),
  dev("readiness", "hidden-direction-override-in-plan", () => {
    const t = holiday();
    t.days[1].activity = "Visit \u202eUeno Park";
    assert.equal(level(t, "row-text"), "issue");
    assert.equal(daysComplete(t.days), false);
    t.days[1].activity = "Visit 上野公園";
    assert.equal(daysComplete(t.days), true);
    assert.equal(level(t, "row-text"), undefined);
  }),

  holdout("checks", "stopover-plus-reversed-policy", () => {
    const t = update(holiday(), {
      departure: "2027-01-31",
      policyStart: feb(5),
      policyEnd: feb(4),
    });
    assert.equal(level(t, "outbound"), "question");
    assert.equal(level(t, "policy-order"), "issue");
    assert.notEqual(level(t, "policy"), "match");
    assert.equal(level(t, "stay"), "match");
  }),
  holdout("checks", "international-exit-after-local-train", () => {
    const t = holiday();
    t.days[1].activity = "Return to Tokyo from Kamakura";
    assert.equal(level(t, "row-departure"), undefined);
    t.days[3].activity = "Fly back to India after an early breakfast";
    assert.equal(level(t, "row-departure"), "question");
  }),
  holdout("stays", "leap-night-change-of-cities", () => {
    const hokkaido = stay(
      "North Lodge",
      "2028-02-28",
      "2028-02-29",
      "north@example.test",
    );
    const sendai = stay(
      "River Inn",
      "2028-02-29",
      "2028-03-02",
      "river@example.test",
    );
    const t = update(
      empty(),
      { arrival: "2028-02-28", returnDate: "2028-03-02" },
      [sendai, hokkaido],
    );
    assert.deepEqual(
      t.days.map((d) => d.accommodation),
      [hokkaido.hotel, sendai.hotel, sendai.hotel, ""],
    );
    assert.equal(t.days[1].date, "2028-02-29");
    assert.equal(staySummary(staysFor(t), t.facts).covered, 3);
    assert.equal(level(t, "stay"), "match");
  }),
  holdout("updates", "remove-first-booking-keep-second-origin", () => {
    const t = printed(family());
    const next = removeSource(t, "first");
    assert.equal(staysFor(next).length, 1);
    assert.equal(next.facts.hotel, kyoto().hotel);
    assert.equal(next.origins.hotel, "second");
    assert.equal(level(next, "first-night"), "issue");
    assert.equal(next.reviewed, false);
    assert.deepEqual(next.filings, t.filings);
  }),
  holdout("updates", "reissued-hotel-number-same-property", () => {
    const t = printed(family());
    const newContact = "reservations@example.test";
    const changed = update(t, {}, [
      { ...tokyo(), contact: newContact },
      kyoto(),
    ]);
    assert.deepEqual(
      changed.days.map((d) => d.contact),
      [newContact, newContact, kyoto().contact, kyoto().contact, ""],
    );
    assert.deepEqual(pageDiff(t.lastPrint, changed.days).changedDates, [
      feb(3),
      feb(4),
    ]);
    assert.ok(
      changed.people.every(
        (p) => p.checked.includes("travel") && !p.checked.includes("schedule"),
      ),
    );
  }),
  holdout("filing", "restored-middle-day-and-corrected-activity", () => {
    const t = family();
    const copy = t.filings[0];
    copy.days.splice(1, 1);
    t.days[3].activity = "Visit Fushimi Inari";
    const changes = changedFields(copy.days, t.days);
    assert.deepEqual(
      changes.map((d) => [d.date, d.field]),
      [
        [feb(4), "Day"],
        [feb(6), "Activity"],
      ],
    );
    const draft = prepareReply(t, copy);
    assert.match(draft, /4 Feb 2027/);
    assert.match(draft, /6 Feb 2027/);
    assert.doesNotMatch(draft, /5 Feb 2027|7 Feb 2027/);
  }),
  holdout("organizer", "applicant-explanation-and-unresolved-finances", () => {
    const p = person("Daya", { explanation: true, taxReturn: "unknown" });
    const initial = tasks(p);
    assert.ok(initial.includes("explanation") && initial.includes("financial"));
    assert.ok(
      !initial.includes("tax-return") && !initial.includes("bank-statement"),
    );
    const final = tasks({ ...p, explanation: false, taxReturn: "yes" });
    assert.ok(
      !final.includes("explanation") &&
        !final.includes("financial") &&
        final.includes("tax-return"),
    );
  }),
  holdout("readiness", "duplicate-dates-survive-refresh", () => {
    const t = holiday();
    t.days.splice(2, 0, { ...t.days[1], activity: "Meet friends in Tokyo" });
    const refreshed = update(t, { policyStart: feb(2), policyEnd: feb(8) });
    assert.deepEqual(
      refreshed.days.filter((d) => d.date === feb(4)).map((d) => d.activity),
      ["Visit Ueno Park", "Meet friends in Tokyo"],
    );
    assert.equal(level(refreshed, "row-order"), "issue");
    assert.equal(daysComplete(refreshed.days), false);
  }),
];
