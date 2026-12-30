import { count } from "./planning-count";
import type { PlanningContext } from "./planning";
import { formatTripDates, localToday, parseTripDates } from "./planning-dates";
import { dollarRange, dollars, legacyInrPerUsd } from "./money";

// Short display labels for a trip brief, for example
// ["3–13 Apr 2027", "11 days", "You + partner", "From Delhi"].
// Display text only: never feed these labels back to the planner or treat
// them as confirmed facts. Missing or unanswered fields are left out.
// Owned by the planner-engine work stream (natural dates and tidy party
// labels); other callers should only import it.
export function briefChips(
  context?: Partial<PlanningContext> | null,
  today = localToday(),
) {
  const value = (key: keyof PlanningContext) => context?.[key]?.trim() ?? "";
  return [
    timingChip(value("timing"), today),
    durationChip(value("duration")),
    partyChip(value("party")),
    departureChip(value("departure")),
    interestsChip(value("interests")),
    budgetChip(value("budget")),
    paceChip(value("pace")),
  ].filter((chip): chip is string => !!chip);
}

const unsure = /^(?:not sure(?: yet)?|unsure|undecided|don'?t know(?: yet)?|no idea|tbd|tbc|later)$/i;
const flexible = /^(?:flexible|any ?time|whenever|open|not fixed)$/i;
const monthWords =
  /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|spring|summer|autumn|fall|winter|diwali|holi|christmas|new year)\b/gi;

function capitalize(text: string) {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

// Keep a label to one line: cut at a word boundary and mark the cut.
function clip(text: string, max = 32) {
  const value = text.replace(/\s+/g, " ").replace(/[.;:,\s]+$/, "").trim();
  if (value.length <= max) return value;
  const cut = value.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.5 ? cut.slice(0, space) : cut).replace(/[\s,;:·–-]+$/, "")}…`;
}

function timingChip(timing: string, today: string) {
  if (!timing) return "";
  if (unsure.test(timing)) return "Dates open";
  if (flexible.test(timing)) return "Flexible dates";
  const dates = parseTripDates(timing, today);
  if (dates) return formatTripDates(dates);
  // A month or season stays in the traveler's words, tidied: "april 2027"
  // becomes "April 2027" and "early april" becomes "Early April".
  return clip(
    capitalize(
      timing.replace(monthWords, (word) =>
        word.length <= 4 ? capitalize(word) : capitalize(word.toLowerCase()),
      ),
    ),
  );
}

function durationChip(duration: string) {
  if (!duration) return "";
  if (unsure.test(duration)) return "Length open";
  const text = duration.toLowerCase().replace(/[–—]/g, "-");
  const range = text.match(
    /^(?:about |around |roughly )?(\d+|[a-z]+)\s*(?:-|to)\s*(\d+|[a-z]+)\s*(day|night|week)s?$/,
  );
  if (range && count(range[1]) && count(range[2]))
    return `${count(range[1])}–${count(range[2])} ${range[3]}s`;
  const single = text.match(
    /^(?:about |around |roughly |approx\.? )?(\d+|[a-z]+)[\s-]*(day|night|week)s?(?:\s+in japan)?$/,
  );
  if (single && count(single[1])) {
    const n = count(single[1]);
    const about = /^(?:about|around|roughly|approx)/.test(text) ? "~" : "";
    return `${about}${n} ${single[2]}${n === 1 ? "" : "s"}`;
  }
  return clip(capitalize(duration));
}

function partyChip(party: string) {
  if (!party) return "";
  // The question screen stores "Partner: our honeymoon" style answers.
  const [base, ...rest] = party.split(/:\s+/);
  const detail = rest.join(": ");
  const text = party.toLowerCase();
  if (unsure.test(party) || /^not sure yet\b/i.test(base))
    return "Group not decided";
  const ages = text.match(/\b(?:in (?:their|his|her) )?([4-9]0)['’]?s\b/);
  const age = ages ? ` (${ages[1]}s)` : "";
  if (/^solo$/i.test(base) || /\b(?:solo|just me|alone|by myself|on my own)\b/.test(text))
    return "Solo";
  const adults = text.match(/\b(\d+|one|two|three|four|five|six)\s+adults?\b/);
  const kids = text.match(
    /\b(\d+|one|two|three|four|five|six)\s+(?:kids?|children|child|toddlers?|teens?|teenagers?)\b/,
  );
  // "My sister and her husband" is not the traveler's partner.
  const partner =
    /^(?:partner|girlfriend|boyfriend|wife|husband|spouse|fianc[ée]e?)$/i.test(base) ||
    /\b(?:my|our|with)\s+(?:girlfriend|boyfriend|partner|wife|husband|spouse|fianc[ée]e?|better half|other half)\b/.test(
      text,
    ) ||
    /\b(?:honeymoon|as a couple|the two of us|two of us)\b/.test(text);
  if (adults || kids) {
    const parts = [];
    if (adults) {
      const n = count(adults[1]);
      parts.push(`${n} adult${n === 1 ? "" : "s"}`);
    } else if (partner) parts.push("You + partner");
    if (kids) {
      const n = count(kids[1]);
      parts.push(`${n} ${n === 1 ? "child" : "children"}`);
    }
    return parts.join(" + ");
  }
  const family = text.match(/\bfamily of (\d+|[a-z]+)\b/);
  if (family && count(family[1])) return `Family of ${count(family[1])}`;
  if (/\bparents\b|\bmo(?:m|ther) and (?:dad|father)\b|\bmum and dad\b|\bmummy and papa\b/.test(text))
    return `You + parents${age}`;
  if (/\b(?:mom|mum|mother|dad|father|mummy|papa)\b/.test(text))
    return `You + parent${age}`;
  if (partner) return "You + partner";
  if (/^friends$/i.test(base) || /\bfriends?\b/.test(text)) {
    const friends = text.match(/\b(\d+|two|three|four|five|six|seven|eight)\s+(?:close\s+)?friends\b/);
    return friends ? `You + ${count(friends[1])} friends` : "With friends";
  }
  if (/^family$/i.test(base) || /\b(?:family|kids|children|son|daughter)\b/.test(text))
    return /\b(?:kids|children|son|daughter|child)\b/.test(text)
      ? "Family with children"
      : "Family";
  const group = text.match(/\bgroup of (\d+|[a-z]+)\b/);
  if (group && count(group[1])) return `Group of ${count(group[1])}`;
  const own = (detail || party).match(/^(?:me\s+and\s+|with\s+)?my\s+(.+)$/i);
  return clip(own ? `You + ${own[1]}` : capitalize(detail || party));
}

function departureChip(departure: string) {
  if (!departure || unsure.test(departure)) return "";
  const place = departure.replace(/^(?:from|leaving from|starting from|flying from)\s+/i, "");
  return clip(`From ${capitalize(place)}`);
}

function interestsChip(interests: string) {
  if (!interests || unsure.test(interests)) return "";
  const negative = /^(?:not|no|avoid|skip|hate|dislike|nothing|without)\b/i;
  let phrases = interests
    .split(/\s*(?:[,;.]|\s\/\s)\s*/)
    .map((item) => item.trim())
    .filter((item) => item.length > 1 && !negative.test(item));
  // "food, anime and photography" lists three interests, not two.
  phrases = phrases
    .flatMap((item) => item.split(/\s+and\s+/i))
    .map((item) => item.trim())
    .filter((item) => item.length > 1 && !negative.test(item));
  if (!phrases.length) return "";
  // Add whole interests while the label stays short, then count the rest.
  const shown: string[] = [];
  for (const phrase of phrases) {
    const next = [...shown, capitalize(phrase.toLowerCase())].join(" · ");
    if (shown.length && (shown.length >= 3 || next.length > 42)) break;
    shown.push(capitalize(phrase.toLowerCase()));
  }
  const more = phrases.length - shown.length;
  return clip(`${shown.join(" · ")}${more > 0 ? ` +${more}` : ""}`, 46);
}

// Budgets typed in rupees (lakh, ₹, Rs, INR) are shown in US dollars
// (GL-060), rounded to a readable figure. The planner still reads the
// traveler's own words; the chip is display text only.
function readableDollars(rupees: number) {
  const usd = rupees / legacyInrPerUsd;
  const step = usd >= 1_000 ? 100 : usd >= 100 ? 10 : 1;
  return Math.round(usd / step) * step;
}

function rupeeChip(
  low: number,
  high: number | null,
  under: string,
  plus: string,
  suffix: string,
) {
  const from = readableDollars(low);
  const amount =
    high === null ? dollars(from) : dollarRange(from, readableDollars(high));
  return `${under || plus ? under : "≈ "}${amount}${plus}${suffix}`;
}

function budgetChip(budget: string) {
  if (!budget || unsure.test(budget)) return "";
  const text = budget.toLowerCase().replace(/[–—]/g, "-");
  const perPerson =
    /\b(?:each|per person|per head|pp|a head|per traveller|per traveler)\b/.test(text);
  const total = /\b(?:total|for (?:both|two|us|all)|combined|together)\b/.test(text);
  const suffix = perPerson ? " per person" : total ? " total" : "";
  const under = /\b(?:under|below|less than|max(?:imum)?|up ?to|within)\b/.test(text)
    ? "Under "
    : "";
  const over = /\b(?:over|above|more than|at least)\b/.test(text);
  const plus = (sign?: string) => (sign || over ? "+" : "");
  const rupee = /₹|\brs\b\.?|\binr\b|\brupees?\b/.test(text);
  const dollar = /\$|\busd\b|\bdollars?\b/.test(text);
  const yen = /¥|\byen\b|\bjpy\b/.test(text);
  // Parse both bounds before any single-amount shorthand can swallow one.
  if (/\d.*(?:-|\bto\b).*\d/.test(text)) {
    const range = text.match(
      /^(?:₹|rs\.?|inr|\$|usd)?\s*([\d,]+(?:\.\d+)?)\s*(k|lakhs?|lacs?)?\s*(?:-|to)\s*(?:₹|rs\.?|inr|\$|usd)?\s*([\d,]+(?:\.\d+)?)\s*(k|lakhs?|lacs?)?(?=\s|$)/,
    );
    if (!range || yen || under || over) return budget;
    const [, first, lowUnit, second, highUnit] = range;
    const inRupees = rupee || /lac|lakh/.test(text);
    if (inRupees === dollar || (lowUnit && !highUnit)) return budget;
    const value = (digits: string, unit?: string) =>
      Number(digits.replace(/,/g, "")) * (!unit ? 1 : unit === "k" ? 1_000 : 100_000);
    const low = value(first, lowUnit ?? highUnit);
    const high = value(second, highUnit);
    if (!(low > 0 && high >= low) || !Number.isFinite(high)) return budget;
    return inRupees
      ? rupeeChip(low, high, "", "", suffix)
      : dollarRange(low, high) + suffix;
  }
  const lakh = text.match(/(\d+(?:\.\d+)?)\s*(?:lakhs?|lacs?)\b(\+)?/);
  if (lakh)
    return rupeeChip(
      Number(lakh[1]) * 100_000,
      null,
      under,
      plus(lakh[2]),
      suffix,
    );
  const thousand = text.match(/(\d+(?:\.\d+)?)\s*(?:k|thousand)\b(\+)?/);
  if (thousand) {
    if (rupee && !dollar)
      return rupeeChip(Number(thousand[1]) * 1_000, null, under, plus(thousand[2]), suffix);
    // A bare "50k" names no currency, so the chip names none either.
    const symbol = dollar ? "$" : yen ? "¥" : "";
    return `${under}${symbol}${thousand[1]}k${plus(thousand[2])}${suffix}`;
  }
  const amount = text.match(
    /(₹|\brs\b\.?|\binr\b|\$|\busd\b|¥|\byen\b|\bjpy\b)\s*([\d,]+)(\+)?|([\d,]{4,})(\+)?\s*(₹|\brs\b\.?|\binr\b|\brupees?\b|\busd\b|\bdollars?\b|\byen\b|\bjpy\b)/,
  );
  if (amount) {
    const digits = Number((amount[2] ?? amount[4]).replace(/,/g, ""));
    const unit = amount[1] ?? amount[6];
    const sign = amount[3] ?? amount[5];
    if (Number.isFinite(digits) && digits > 0) {
      if (/^(?:₹|rs\.?|inr|rupees?)$/.test(unit))
        return rupeeChip(digits, null, under, plus(sign), suffix);
      const symbol = /^(?:¥|yen|jpy)$/.test(unit) ? "¥" : "$";
      return `${under}${symbol}${digits.toLocaleString("en-US")}${plus(sign)}${suffix}`;
    }
  }
  const style = text.match(
    /\b(budget|backpacker|shoestring|mid-?range|moderate|comfortable|premium|luxury|splurge)\b/,
  );
  if (style) {
    const word = style[1].replace("midrange", "mid-range");
    return word === "budget" ? "Budget-minded" : `${capitalize(word)} budget`;
  }
  return clip(capitalize(budget));
}

function paceChip(pace: string) {
  if (!pace || unsure.test(pace)) return "";
  if (/^(?:relaxed|slow|easy|balanced|moderate|packed|fast|busy|intense|active)$/i.test(pace))
    return `${capitalize(pace.toLowerCase())} pace`;
  return clip(capitalize(pace));
}
