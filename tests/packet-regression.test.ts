import assert from "node:assert/strict";
import test from "node:test";
import type { Facts, Trip } from "../src/lib/types";
import { checklist, daysComplete, findings, validDate } from "../src/lib/rules";

// Labeled inputs v1. Dates represent printed local dates, not timestamps.
// These test deterministic review after extraction, never model accuracy.
function trip(start = "2027-01-12", nights = 3, overnight = true): Trip {
  const date = (delta: number) =>
    new Date(Date.parse(start) + delta * 86_400_000).toISOString().slice(0, 10);
  const hotel = "Willow House, Tokyo";
  const contact = "+81 3 0000 0000";
  const facts = {
    departure: date(overnight ? -1 : 0),
    arrival: start,
    returnDate: date(nights),
    checkIn: start,
    checkOut: date(nights),
    hotel,
    contact,
  };
  return {
    id: "synthetic",
    title: "Synthetic stay",
    version: 1,
    sources: [],
    facts,
    origins: {},
    days: Array.from({ length: nights + 1 }, (_, i) => ({
      date: date(i),
      activity:
        i === 0
          ? "Arrive in Japan"
          : i === nights
            ? "Return to Delhi"
            : "Walk in Ueno Park",
      contact: i === nights ? "" : contact,
      accommodation: i === nights ? "" : hotel,
    })),
    people: [{ id: "a", name: "A", previousPassport: "no", checked: [] }],
    filings: [],
    lastPrint: [],
    reviewed: false,
    response: "",
    requestDone: false,
    scopeConfirmed: true,
  };
}

type Group = "clean" | "conflict" | "incomplete";
type Fixture = {
  group: Group;
  label: string;
  expected: string[];
  make: () => Trip;
};

function ok(
  label: string,
  start: string,
  nights: number,
  overnight = true,
  facts: Facts = {},
): Fixture {
  return {
    group: "clean",
    label,
    expected: [],
    make() {
      const t = trip(start, nights, overnight);
      Object.assign(t.facts, facts);
      return t;
    },
  };
}

function alter(
  group: Exclude<Group, "clean">,
  label: string,
  expected: string[],
  facts: Facts = {},
  edit?: (t: Trip) => void,
): Fixture {
  return {
    group,
    label,
    expected,
    make() {
      const t = trip();
      Object.assign(t.facts, facts);
      edit?.(t);
      return t;
    },
  };
}

const cases: Fixture[] = [
  ok("overnight outbound", "2027-01-12", 3),
  ok("same local day", "2027-01-12", 3, false),
  ok("one hotel night", "2027-01-12", 1),
  ok("February rollover", "2027-02-27", 3),
  ok("leap year", "2028-02-27", 3),
  ok("first of month", "2028-03-01", 5),
  ok("new year", "2027-12-31", 6),
  ok("multi-page", "2027-09-20", 29),
  ok("maximum pilot rows", "2027-08-10", 89),
  ok("local policy span", "2027-04-10", 2, true, {
    policyStart: "2027-04-10",
    policyEnd: "2027-04-12",
  }),
  ok("wider policy span", "2027-03-01", 2, false, {
    policyStart: "2027-02-28",
    policyEnd: "2027-03-04",
  }),
  ok("matching original dates", "2027-12-10", 4, true, {
    draftArrival: "2027-12-10",
    draftReturn: "2027-12-14",
  }),
  ok("property punctuation", "2027-11-11", 4, true, {
    draftHotel: "willow house Tokyo",
  }),
  alter("conflict", "flight reversal", ["issue:outbound"], {
    departure: "2027-01-13",
  }),
  alter("conflict", "extra first night", ["issue:first-night"], {
    checkIn: "2027-01-13",
  }),
  alter("conflict", "intentional earlier room", ["question:first-night"], {
    checkIn: "2027-01-11",
  }),
  alter("conflict", "early checkout", ["issue:last-night"], {
    checkOut: "2027-01-14",
  }),
  alter("conflict", "late checkout", ["question:last-night"], {
    checkOut: "2027-01-16",
  }),
  alter("conflict", "draft departure", ["issue:draftReturn"], {
    draftReturn: "2027-01-14",
  }),
  alter("conflict", "draft arrival", ["issue:draftArrival"], {
    draftArrival: "2027-01-11",
  }),
  alter("conflict", "hotel spelling", ["issue:draftHotel"], {
    draftHotel: "Birch House",
  }),
  alter("conflict", "start of policy", ["question:policy"], {
    policyStart: "2027-01-13",
    policyEnd: "2027-01-15",
  }),
  alter("conflict", "end of policy", ["question:policy"], {
    policyStart: "2027-01-12",
    policyEnd: "2027-01-14",
  }),
  alter("conflict", "one stale property", ["question:row-hotel"], {}, (t) => {
    t.days[1].accommodation = "Birch Inn";
  }),
  alter("conflict", "draft missing day", ["issue:row-order"], {}, (t) => {
    t.days.splice(1, 1);
  }),
  alter("conflict", "duplicate day", ["issue:row-order"], {}, (t) => {
    t.days[1].date = t.days[0].date;
  }),
  alter("incomplete", "unknown return", ["question:journey"], {
    returnDate: "",
  }),
  alter("incomplete", "empty arrival", ["question:journey"], {
    arrival: "   ",
  }),
  alter("incomplete", "ambiguous month", ["issue:date-format"], {
    arrival: "03/04/27",
  }),
  alter("incomplete", "nonexistent day", ["issue:date-format"], {
    checkOut: "2027-02-29",
  }),
  alter("incomplete", "unverified deadline", ["issue:date-format"], {
    deadline: "tomorrow",
  }),
  alter("incomplete", "no lodging dates", ["question:hotel-dates"], {
    checkIn: "",
    checkOut: "",
  }),
  alter("incomplete", "missing phone", ["question:row-gaps"], {}, (t) => {
    t.days[0].contact = "";
  }),
  alter("incomplete", "missing lodging", ["question:row-gaps"], {}, (t) => {
    t.days[1].accommodation = "";
  }),
  alter("incomplete", "missing activity", ["question:row-gaps"], {}, (t) => {
    t.days[0].activity = "";
  }),
  alter("incomplete", "placeholder", ["question:row-gaps"], {}, (t) => {
    t.days[0].activity = "TBD";
  }),
  alter("incomplete", "no schedule", ["question:no-rows"], {}, (t) => {
    t.days = [];
  }),
  alter("incomplete", "one policy date", ["question:policy"], {
    policyStart: "2027-01-12",
  }),
  alter("incomplete", "invalid day row", ["issue:row-order"], {}, (t) => {
    t.days[1].date = "2027-13-01";
  }),
  alter("incomplete", "hidden override", ["issue:row-text"], {}, (t) => {
    t.days[0].activity += "\u202e";
  }),
];

function run(set: string, fixtures: Fixture[]) {
  for (const { group, label, expected, make } of fixtures) {
    test(set + " · " + group + " · " + label, () => {
      const t = make();
      const before = structuredClone(t);
      const result = findings(t);
      assert.deepEqual(t, before);
      assert.deepEqual(findings(t), result);
      const actual = result
        .filter((f) => f.level !== "match")
        .map((f) => f.level + ":" + f.id);
      assert.deepEqual(actual.sort(), [...expected].sort());
      assert.equal(new Set(result.map((f) => f.id)).size, result.length);
      if (group === "clean") {
        assert.ok(daysComplete(t.days));
        assert.ok(result.some((f) => f.id === "stay" && f.level === "match"));
        assert.ok(result.some((f) => f.id === "rows" && f.level === "match"));
      }
      for (const finding of result)
        assert.doesNotMatch(
          finding.detail,
          /visa approved|guaranteed|permission to enter/i,
        );
    });
  }
}
run("v1 development", cases);

// Reserved for the first run after the v1 rule and export checks stabilized.
// Like any fixed regression sample, these are now known examples.
const holdout: Fixture[] = [
  ok("short month to next month", "2027-04-30", 2, false),
  ok("leap day departure in India", "2028-03-01", 8, true),
  ok("January after a December departure", "2028-01-01", 1),
  ok("November weekday overlap", "2027-11-06", 6, true, {
    draftArrival: "2027-11-06",
  }),
  ok("intervening calendar change", "2027-12-26", 16, false, {
    draftReturn: "2028-01-11",
  }),
  ok("exact policy and itinerary across leap day", "2028-02-28", 2, true, {
    policyStart: "2028-02-28",
    policyEnd: "2028-03-01",
    draftArrival: "2028-02-28",
    draftReturn: "2028-03-01",
  }),
  ok("exact long form property", "2027-05-31", 14, false, {
    draftHotel: "Willow House, Tokyo",
  }),
  alter("conflict", "checkout before arrival", ["issue:stay"], {
    checkOut: "2027-01-11",
  }),
  alter("conflict", "two-day outbound", ["question:outbound"], {
    departure: "2027-01-10",
  }),
  alter("conflict", "inverted route", ["issue:return", "issue:row-dates"], {
    returnDate: "2027-01-09",
  }),
  alter(
    "conflict",
    "draft dates transposed",
    ["issue:draft-order", "issue:draftReturn", "issue:draftArrival"],
    { draftArrival: "2027-01-15", draftReturn: "2027-01-12" },
  ),
  alter(
    "conflict",
    "two missing nights",
    ["issue:first-night", "issue:last-night"],
    { checkIn: "2027-01-13", checkOut: "2027-01-14" },
  ),
  alter("conflict", "policy starts and ends inside stay", ["question:policy"], {
    policyStart: "2027-01-13",
    policyEnd: "2027-01-14",
  }),
  alter(
    "conflict",
    "replacement return changes two documents",
    ["issue:last-night", "issue:row-dates", "issue:draftReturn"],
    { returnDate: "2027-01-16", draftReturn: "2027-01-15" },
  ),
  alter("incomplete", "missing check-in", ["question:hotel-dates"], {
    checkIn: "",
  }),
  alter("incomplete", "only policy end", ["question:policy"], {
    policyEnd: "2027-01-15",
  }),
  alter("incomplete", "missing final row", ["issue:row-dates"], {}, (t) => {
    t.days.pop();
  }),
  alter("incomplete", "whitespace contact", ["question:row-gaps"], {}, (t) => {
    t.days[2].contact = "   ";
  }),
  alter("incomplete", "blank year", ["issue:date-format"], {
    draftReturn: "01-15",
  }),
  alter(
    "incomplete",
    "multiple rows lack plans",
    ["question:row-gaps"],
    {},
    (t) => {
      t.days[0].activity = "";
      t.days[1].activity = "";
    },
  ),
];
run("v1 holdout", holdout);

test("fixture balance", () => {
  assert.equal(cases.length, 40);
  assert.equal(holdout.length, 20);
  for (const group of ["clean", "conflict", "incomplete"]) {
    assert.equal(
      [...cases, ...holdout].filter((row) => row.group === group).length,
      20,
    );
  }
});

test("passport history changes only the applicable follow-up", () => {
  const p = trip().people[0];
  for (const previousPassport of ["yes", "no", "unknown"] as const) {
    const list = checklist({ ...p, previousPassport });
    assert.equal(
      list.some((f) => f.id === "history"),
      previousPassport === "unknown",
    );
    assert.equal(
      list.some((f) => f.id === "previous"),
      previousPassport === "yes",
    );
    assert.equal(
      list.some((f) => /insurance/i.test(f.title)),
      false,
    );
    for (const item of list)
      assert.match(
        item.url,
        /^https:\/\/www\.(vfsglobal\.com|in\.emb-japan\.go\.jp)\//,
      );
  }
});

test("malformed dates must not silently roll over into another month", () => {
  for (const value of [
    "2027-02-29",
    "2027-00-01",
    "2027-01-00",
    "2027-02-30",
    "2027-02-28T23:10Z",
  ]) {
    assert.equal(validDate(value), false);
  }
  assert.ok(validDate("2028-02-29"));
});
