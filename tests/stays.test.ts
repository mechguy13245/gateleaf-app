import { test } from "node:test";
import assert from "node:assert/strict";
import {
  staysFor,
  staySummary,
  withStays,
  primaryStay,
  splitStays,
} from "../src/lib/stays";
import { newTrip, applyEvidence, removeSource } from "../src/lib/trip";
import { findings } from "../src/lib/rules";
import { stayKeys, tripSchema, type Source, type Stay } from "../src/lib/types";
const dates = { arrival: "2027-02-10", returnDate: "2027-02-18" };
const place = (hotel: string, start: number, end: number) =>
  primaryStay({
    hotel,
    checkIn: "2027-02-" + start,
    checkOut: "2027-02-" + end,
    contact: hotel + "@example.org",
  });
const tokyo = place("Tokyo", 10, 13),
  kyoto = place("Kyoto", 13, 16),
  hiro = place("Hiroshima", 16, 18);
function tripWith(...stays: Stay[]) {
  const result = withStays(dates, {}, stays);
  return applyEvidence(
    newTrip(),
    result.facts,
    result.origins,
    [],
    false,
    result.additionalStays,
  );
}
function source(s: Stay): Source {
  return {
    id: s.hotel,
    name: s.hotel + ".pdf",
    kind: "hotel",
    warnings: [],
    days: [],
    addedAt: "2026-12-19",
    fields: stayKeys.map((key) => ({
      key,
      value: s[key],
      evidence: s[key],
      page: 1,
    })),
  };
}
test("check out in one city and check in to another with no missing night", () => {
  const t = tripWith(hiro, tokyo, kyoto);
  assert.equal(staySummary(staysFor(t), dates).covered, 8);
  assert.deepEqual(
    t.days.map((d) => d.accommodation),
    [
      "Tokyo",
      "Tokyo",
      "Tokyo",
      "Kyoto",
      "Kyoto",
      "Kyoto",
      "Hiroshima",
      "Hiroshima",
      "",
    ],
  );
  assert.equal(t.days[3].contact, kyoto.contact);
  assert.equal(t.days.at(-1)?.contact, "");
  assert.ok(findings(t).some((f) => f.id === "stay" && f.level === "match"));
  assert.deepEqual(tripSchema.parse(t), t);
});
for (const [start, night, issue] of [
  [12, 12, "stay-overlap"],
  [14, 13, "stay-gap"],
] as const) {
  test(
    issue +
      " identifies the actual night and leaves hotel and contact unassigned",
    () => {
      const t = tripWith(tokyo, place("Kyoto", start, 16), hiro);
      const d = t.days[night - 10];
      assert.equal(d.accommodation, "");
      assert.equal(d.contact, "");
      assert.ok(
        findings(t).some(
          (f) =>
            f.id === issue &&
            f.level === "issue" &&
            f.detail.includes(night + " Feb"),
        ),
      );
    },
  );
}
test("rebooking a stay keeps manually edited cells and replaces old autofill", () => {
  const t = tripWith(tokyo, kyoto, hiro);
  t.days[3].activity = "Visit Gion";
  t.days[3].contact = "Custom contact";
  const result = withStays(dates, {}, [tokyo, place("Osaka", 13, 16), hiro]);
  const next = applyEvidence(
    t,
    result.facts,
    result.origins,
    [],
    false,
    result.additionalStays,
  );
  assert.equal(next.days[3].activity, "Visit Gion");
  assert.equal(next.days[3].accommodation, "Osaka");
  assert.equal(next.days[3].contact, "Custom contact");
  assert.equal(next.days[4].contact, "Osaka@example.org");
  assert.equal(next.days[6].contact, hiro.contact);
});
test("keep voucher fields together, deduplicate and promote remaining stay after removal", () => {
  const src = [source(kyoto), source(tokyo), source(hiro)];
  const stays = splitStays(newTrip(), [...src, source(kyoto)])!;
  assert.equal(stays.length, 3);
  const t = { ...tripWith(...stays), sources: src };
  assert.equal(t.origins.hotel, "Tokyo");
  assert.equal(t.additionalStays?.[0].origins.contact, "Kyoto");
  assert.equal(
    splitStays(t, [{ ...src[1], fields: [], kind: "request" }]),
    null,
  );
  const next = removeSource(t, "Tokyo");
  assert.equal(next.origins.hotel, "Kyoto");
  assert.equal(next.facts.hotel, "Kyoto");
  assert.equal(staysFor(next).length, 2);
  assert.equal(next.days[0].accommodation, "Tokyo");
  assert.equal(staySummary(staysFor(next), dates).gaps.length, 3);
});

test("warn about a departure line left behind after date correction without flagging a domestic transfer", () => {
  const t = tripWith(tokyo, kyoto, hiro);
  t.days[3].activity = "Depart Tokyo for Kyoto";
  assert.ok(!findings(t).some((f) => f.id === "row-departure"));
  t.days[7].activity = "Depart Japan from Tokyo";
  assert.ok(
    findings(t).some(
      (f) => f.id === "row-departure" && f.title.includes("17 Feb"),
    ),
  );
  t.facts.draftReturn = "2027-02-17";
  assert.ok(!findings(t).some((f) => f.id === "row-departure"));
  assert.ok(findings(t).some((f) => f.id === "draftReturn"));
});
