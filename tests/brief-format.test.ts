import assert from "node:assert/strict";
import { test } from "node:test";
import { briefChips } from "../src/lib/brief-format";

const today = "2026-12-19";

test("brief chips tidy the traveler's words for the loader and review", () => {
  assert.deepEqual(
    briefChips(
      {
        timing: "3 to 13 april 2027",
        duration: "11 days",
        party: "me and my girlfriend",
        interests: "food, anime and photography",
        budget: "around 2 lakh each",
      },
      today,
    ),
    ["3–13 Apr 2027", "11 days", "You + partner", "Food · Anime · Photography", "≈ $2,200 per person"],
  );
  assert.deepEqual(
    briefChips(
      {
        timing: "april",
        duration: "10 days",
        party: "my boyfriend",
        departure: "New Delhi",
        budget: "comfortable, around 2.5 lakh per person including flights",
        pace: "Relaxed",
      },
      today,
    ),
    ["April", "10 days", "You + partner", "From New Delhi", "≈ $2,700 per person", "Relaxed pace"],
  );
  assert.deepEqual(
    briefChips(
      {
        timing: "november",
        duration: "7 days",
        party: "my parents, 60s",
        interests: "vegetarian, autumn leaves",
        pace: "not too much walking",
      },
      today,
    ),
    ["November", "7 days", "You + parents (60s)", "Vegetarian · Autumn leaves", "Not too much walking"],
  );
});

test("partner, family and group descriptions get short neutral labels", () => {
  const party = (value: string) => briefChips({ party: value }, today)[0];
  assert.equal(party("Partner"), "You + partner");
  assert.equal(party("Partner: our honeymoon"), "You + partner");
  assert.equal(party("with my wife"), "You + partner");
  assert.equal(party("my husband"), "You + partner");
  assert.equal(party("Solo"), "Solo");
  assert.equal(party("just me"), "Solo");
  assert.equal(party("Family: two adults and one child"), "2 adults + 1 child");
  assert.equal(party("my wife and 2 kids"), "You + partner + 2 children");
  assert.equal(party("family of 4"), "Family of 4");
  assert.equal(party("with 3 friends"), "You + 3 friends");
  assert.equal(party("my mum"), "You + parent");
  // Someone else's husband is not the traveler's partner.
  assert.equal(party("my sister and her husband"), "You + sister and her husband");
  assert.equal(party("Not sure yet"), "Group not decided");
});

test("open answers, dates, lengths and budgets stay honest and short", () => {
  assert.deepEqual(
    briefChips({ timing: "Flexible", duration: "Not sure yet", party: "Not sure yet" }, today),
    ["Flexible dates", "Length open", "Group not decided"],
  );
  const chip = (key: string, value: string) => briefChips({ [key]: value }, today)[0];
  assert.equal(chip("timing", "28 March to 5 April 2027"), "28 Mar – 5 Apr 2027");
  assert.equal(chip("timing", "early april"), "Early April");
  assert.equal(chip("duration", "a week"), "1 week");
  assert.equal(chip("duration", "10-12 days"), "10–12 days");
  assert.equal(chip("duration", "about 10 days"), "~10 days");
  // The budget choices are dollars; rupee budgets typed or saved earlier read
  // as rounded dollars at the fixed rate (GL-060).
  assert.equal(chip("budget", "Under $1,000 per person, including flights"), "Under $1,000 per person");
  assert.equal(chip("budget", "$1,000–2,000 per person, including flights"), "$1,000–2,000 per person");
  assert.equal(chip("budget", "$3,000+ per person, including flights"), "$3,000+ per person");
  assert.equal(chip("budget", "2500 dollars each"), "$2,500 per person");
  assert.equal(chip("budget", "Under ₹1 lakh per person, including flights"), "Under $1,100 per person");
  assert.equal(chip("budget", "₹1–2 lakh per person, including flights"), "≈ $1,100–2,200 per person");
  assert.equal(chip("budget", "₹3 lakh+ per person, including flights"), "$3,200+ per person");
  assert.equal(chip("budget", "150000 INR total"), "≈ $1,600 total");
  assert.equal(chip("budget", "Rs 50,000 each"), "≈ $540 per person");
  // A bare amount names no currency, so the chip names none either.
  assert.equal(chip("budget", "50k each"), "50k per person");
  assert.equal(chip("budget", "mid-range"), "Mid-range budget");
  assert.equal(chip("departure", "from mumbai"), "From Mumbai");
  // Optional answers left unsure are omitted rather than shown as a chip.
  assert.deepEqual(briefChips({ budget: "Not sure yet", pace: "Not sure yet" }, today), []);
  assert.deepEqual(briefChips(undefined, today), []);
  for (const label of briefChips(
    { interests: "street food and izakayas, good coffee, design and architecture, quiet old neighbourhoods, one night at an onsen ryokan. not into clubbing" },
    today,
  )) {
    assert.ok(label.length <= 46, label);
    assert.doesNotMatch(label, /clubbing/);
  }
});

test("range budgets preserve both endpoints and the unit of spend", () => {
  for (const budget of ["₹80,000–₹1,20,000 total", "₹80k–₹120k total"])
    assert.deepEqual(briefChips({ budget }), ["≈ $870–1,300 total"]);
  assert.deepEqual(briefChips({ budget: "$1.5k–$2k per person" }), ["$1,500–2,000 per person"]);
  assert.deepEqual(briefChips({ budget: "₹1 lakh to $2k total" }), ["₹1 lakh to $2k total"]);
});
