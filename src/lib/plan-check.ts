import { count } from "./planning-count";
import type { PlanningContext, PlanningPlan } from "./planning";
import {
  cities,
  cityByName,
  cityPhrases,
  dayTrips,
  distanceKm,
  places,
  railHubs,
  type City,
  type Place,
} from "./japan-places";

// A deterministic check of a provisional outline against a small gazetteer.
// It finds contradictions that are cheap to detect (a temple in the wrong
// city, a ferry island "on the way", a summary that mentions a day trip the
// days don't contain, a booking claim) so one targeted repair can fix them.
// It does not verify opening times, prices, availability or suitability.

export type PlanIssue = {
  kind:
    | "base"
    | "place"
    | "route"
    | "summary"
    | "length"
    | "booking"
    | "repeat"
    | "mobility"
    | "diet";
  day?: number;
  expectedDays?: number;
  // A precise instruction for the repair request.
  detail: string;
  // A short note for the traveler if the repair does not resolve it.
  caution: string;
};

export type CheckInput = {
  request: string;
  context?: PlanningContext;
  refining?: boolean;
};

type Day = PlanningPlan["days"][number];
type Entry =
  | { type: "city"; name: string; city: City }
  | { type: "place"; name: string; place: Place };
type Match = { entry: Entry; start: number; end: number };

export function normalizeText(text: string) {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[’‘`´]/g, "'")
    .replace(/[‐‑‒–—―]/g, "-");
}

function aliasPattern(alias: string) {
  const body = normalizeText(alias)
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/'/g, "'?")
    // "Kofuku-ji", "Kofukuji" and "Kofuku ji" are one temple.
    .replace(/(?:\\-|\s)+/g, "[\\s-]*");
  return body;
}

const entries = [
  ...cities.flatMap((city) =>
    [city.name, ...(city.aliases ?? [])].map((alias) => ({
      entry: { type: "city", name: city.name, city } as Entry,
      alias,
    })),
  ),
  ...places.flatMap((place) =>
    [place.name, ...(place.aliases ?? [])].map((alias) => ({
      entry: { type: "place", name: place.name, place } as Entry,
      alias,
    })),
  ),
].map(({ entry, alias }) => ({
  entry,
  // A cheap prefilter: the alias's first letters must appear in the text.
  needle: normalizeText(alias).replace(/[^a-z0-9]/g, "").slice(0, 4),
  regex: new RegExp(`(?<![a-z0-9])${aliasPattern(alias)}(?![a-z0-9])`, "g"),
}));

// One-word names for the spelling check, with the cities they belong to.
const spellings = [
  ...cities.flatMap((city) =>
    [city.name, ...(city.aliases ?? [])].map((alias) => ({
      name: city.name,
      alias: normalizeText(alias),
      cities: [city.name],
    })),
  ),
  ...places.flatMap((place) =>
    [place.name, ...(place.aliases ?? [])].map((alias) => ({
      name: place.name,
      alias: normalizeText(alias),
      cities: place.cities,
    })),
  ),
].filter((item) => /^[a-z]{5,}$/.test(item.alias));

// Common Japanese words and names in plans that are not places, so they
// are never "corrected" to a place with a similar spelling.
const notPlaces = new Set(
  "kusama yayoi tadao kengo hokusai hiroshige basho murakami ghibli totoro pokemon nintendo gundam sanrio uniqlo benesse nozomi hikari kodama haruka kintetsu hankyu keihan odakyu seibu keisei shojin kaiseki yudofu ryokan onsen izakaya kissaten machiya torii sakura momiji matcha wagashi mochi dango taiyaki takoyaki okonomiyaki yakitori tempura ramen sushi sashimi bento ekiben konbini suica pasmo icoca shinkansen kimono yukata geisha maiko samurai ninja zazen shodo ikebana gassho zukuri mingei omiyage kawaii tatami futon yokocho shotengai sando onigiri tamagoyaki yakiniku sukiyaki kushikatsu gyoza karaage tonkatsu unagi kaisendon donburi omakase teishoku kombu dashi bonito katsuobushi umami sakura hanami koyo".split(
    " ",
  ),
);

function editDistance(a: string, b: string) {
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const kept = row[j];
      row[j] = Math.min(
        row[j] + 1,
        row[j - 1] + 1,
        previous + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      previous = kept;
    }
  }
  return row[b.length];
}

// Longest matches win, so "Ohara Museum of Art" (Kurashiki) is not Kyoto's
// Ohara, and "Kobe beef" or "Hiroshima-style" is not a visit to that city.
export function findPlaces(text: string): Match[] {
  const value = normalizeText(text);
  const compact = value.replace(/[^a-z0-9]/g, "");
  const masked: [number, number][] = [];
  for (const phrase of value.matchAll(cityPhrases))
    masked.push([phrase.index, phrase.index + phrase[0].length]);
  const found: Match[] = [];
  for (const { entry, needle, regex } of entries) {
    if (!compact.includes(needle)) continue;
    for (const match of value.matchAll(regex))
      found.push({
        entry,
        start: match.index,
        end: match.index + match[0].length,
      });
  }
  found.sort((a, b) => a.start - b.start || b.end - a.end);
  const kept: Match[] = [];
  for (const item of found) {
    if (masked.some(([from, to]) => item.start < to && item.end > from))
      continue;
    if (kept.some((other) => item.start < other.end && item.end > other.start))
      continue;
    kept.push(item);
  }
  return kept;
}

function entryCities(entry: Entry) {
  return entry.type === "city" ? [entry.name] : entry.place.cities;
}

const departing =
  /\b(?:depart(?:ure)?|fly (?:home|back|out)|flight (?:home|back|out)|leave japan|leaving japan|head(?:ing)? home|to the airport|airport transfer|go(?:ing)? home|return flight|fly to (?:new )?delhi|journey home)\b/i;
const tripWords =
  /\b(?:day trip|day-trip|excursion|side trip|head(?:ing)? (?:out )?to|travel(?:ling|ing)? to|go(?:ing)? to|train to|ferry to|bus to|journey to|trip to|hop over to|out to)\b/i;

export function isDepartureDay(day: Pick<Day, "place" | "activity">) {
  return departing.test(`${day.place} ${day.activity}`);
}

// The one city a base names, or undefined for "Kyoto or Osaka".
export function canonicalBase(base?: string) {
  const value = base?.replace(/\([^)]*\)/g, " ").trim();
  if (!value) return undefined;
  if (/\bor\b|\//i.test(value)) return undefined;
  const direct = cityByName(value);
  if (direct) return direct.name;
  const named = findPlaces(value).filter((match) => match.entry.type === "city");
  const set = [...new Set(named.map((match) => match.entry.name))];
  return set.length === 1 ? set[0] : value.split(/[,–—-]/)[0].trim() || undefined;
}

function cityOf(name?: string) {
  return name ? cityByName(name) : undefined;
}

// Order a place's possible cities by distance from the day's base, so a
// shared temple name resolves to the nearby one (Kofuku-ji: Nara, not Nagasaki).
function nearest(homes: string[], from?: string) {
  const origin = cityOf(from);
  if (!origin || homes.length < 2) return homes;
  return [...homes].sort((a, b) => {
    const left = cityOf(a);
    const right = cityOf(b);
    return (left ? distanceKm(origin, left) : 1e9) - (right ? distanceKm(origin, right) : 1e9);
  });
}

function detour(a: City, via: City, b: City) {
  const direct = distanceKm(a, b);
  return { direct, ratio: (distanceKm(a, via) + distanceKm(via, b)) / direct };
}

// "Quieter than Kyoto's shrines", "no need to route through Kyoto" and
// "skip Takayama" mention a city without going there.
const dismissive =
  /\b(?:not|no|never|without|skip\w*|instead of|rather than|avoid\w*|unlike|than|like|compared (?:to|with)|similar to|reminiscent of|rival\w*|no need to)\b[^.;!?]*$/;
function dismissed(text: string, start: number) {
  return dismissive.test(text.slice(Math.max(0, start - 40), start));
}

function where(place: Place) {
  const text = place.where ?? place.areas?.[0] ?? place.cities[0];
  return /^(?:on|in|at|near) /.test(text) ? text : `in ${text}`;
}

function sentences(text: string) {
  return text
    .split(/(?<=[.!?;])\s+|\n+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

function list(names: string[]) {
  return names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

function durationDays(value: string) {
  const match = value.trim().toLowerCase().match(
    /^(?:about |around |roughly |approx\.? )?(\d{1,3}|[a-z]+)[\s-]*(day|week)s?\b(?!\s*(?:or|to|and)\s)/,
  );
  if (!match) return null;
  const n = count(match[1]);
  return n ? n * (match[2] === "week" ? 7 : 1) : null;
}

const lowWalking =
  /\b(?:not (?:too |that )?much walking|less walking|minimal walking|limited walking|low walking|little walking|no long walks|avoid (?:long )?walk|easy on (?:the )?(?:legs|knees)|mobility|wheelchair|walking (?:stick|aid)|cane|bad knees?|knee (?:pain|problems?|issues?)|can'?t walk (?:much|far)|elderly|seniors?|in (?:their|his|her) (?:7|8)0s|aged? (?:7|8)\d)\b/i;
const vegetarian =
  /\b(?:vegetarian|vegan|veg only|pure veg|plant[- ]based|no meat|no fish|meat[- ]free|eggless|jain)\b/i;
const vegQualifier =
  /\b(?:vegetarian|vegan|veg|veggie|plant[- ]based|meat[- ]free|shojin|jain|tofu|yuba|without (?:fish|meat|dashi|bonito)|kombu|kelp|no dashi|vegetable)\b/i;
const nonVegDish =
  /\b(?:wagyu|kobe beef|yakiniku|yakitori|sushi|sashimi|takoyaki|tonkatsu|unagi|kaisendon|kaiseki|ramen|okonomiyaki|monjayaki|kushikatsu|gyoza|karaage|tempura|oden|shabu[- ]?shabu|sukiyaki|motsunabe|seafood|fish market|tuna|crab|oysters?|fugu|eel|katsu|beef|pork|chicken)\b/i;
const dashiTip =
  /\b(?:dashi|bonito|katsuobushi|fish[- ](?:based )?(?:stock|broth|sauce|flakes))\b/i;
const jainTip = /\b(?:jain|onion|garlic|root vegetables?)\b/i;

const bookingVerbs =
  /\b(?:(?:is|are|has been|have been|was|were|already|you'?ve|you have|we'?ve|we have|i'?ve|i have|it'?s)\s+(?:been\s+)?(?:booked|reserved|confirmed|secured|prepaid|pre-paid|paid for|held)|(?:your|the)\s+(?:booked|reserved|confirmed|prepaid)\s+(?!seats?\b|cars?\b)[a-z]+|booked for you|reserved for you|in your name)\b/i;
const bookingNouns =
  /\b(?:booking|reservation|hotel|ryokan|room|stay|ticket|seat|table|tour|flight|accommodation|inn|night|dinner)s?\b/i;
const negated =
  /\b(?:not|nothing|no|never|nor|isn'?t|aren'?t|without|until|unless|if|once|before|to be)\b[^.]{0,40}\b(?:booked|reserved|confirmed|secured|held)\b/i;

export function bookingClaim(text: string) {
  return sentences(text).find((sentence) => {
    const value = normalizeText(sentence);
    if (!bookingVerbs.test(value) || negated.test(value)) return false;
    // "Confirmed" alone can describe a traveler's choice; it is a booking
    // claim only next to something that can be booked.
    if (/\b(?:confirmed|secured|held)\b/.test(value) && !/\b(?:booked|reserved|prepaid)\b/.test(value))
      return bookingNouns.test(value);
    return true;
  });
}

function dayText(day: Day) {
  return `${day.place}. ${day.activity}`;
}

/** Find contradictions in a normalized outline. Returns issues in day order. */
export function checkPlan(plan: PlanningPlan, input: CheckInput): PlanIssue[] {
  const issues: PlanIssue[] = [];
  const days = plan.days;
  const last = days.length - 1;
  const bases = days.map((day) => canonicalBase(day.base));
  const request = `${input.request} ${Object.values(input.context ?? {}).join(" ")}`;
  const departure = cityOf(canonicalBase(input.context?.departure))?.name;
  const dayMatches = days.map((day) => findPlaces(dayText(day)));
  const dayCities = days.map((day, index) => {
    const set = new Set<string>();
    if (bases[index]) set.add(bases[index]!);
    for (const match of dayMatches[index])
      for (const city of entryCities(match.entry)) set.add(city);
    return set;
  });

  // 1. Overnight bases.
  days.forEach((day, index) => {
    if (index === last && isDepartureDay(day)) return;
    if (!day.base?.trim())
      issues.push({
        kind: "base",
        day: day.day,
        detail: `Day ${day.day} has no overnight base. Set base to the one town where the traveler sleeps that night.`,
        caution: `Day ${day.day}: choose where you'll sleep that night.`,
      });
    else if (!bases[index])
      issues.push({
        kind: "base",
        day: day.day,
        detail: `Day ${day.day}'s base "${day.base}" names more than one place. Choose the one town where the traveler sleeps that night.`,
        caution: `Day ${day.day}: choose one place to sleep that night.`,
      });
  });

  // 2. Places in the right city, ferry islands and routes.
  days.forEach((day, index) => {
    const base = bases[index];
    const previous = index > 0 ? bases[index - 1] : undefined;
    const placeCities = new Set(
      findPlaces(day.place).flatMap((match) =>
        match.entry.type === "city" || match.entry.place.cities.length === 1
          ? entryCities(match.entry)
          : [],
      ),
    );
    const anchors = [previous, base, ...placeCities].filter(
      (name): name is string => !!name,
    );
    if (!anchors.length) return;
    // A base outside this small gazetteer (a ryokan town, a small island)
    // means the day's geography is unknown here: stay silent rather than guess.
    const unknownBase = [previous, base].some((name) => name && !cityOf(name));
    const leaving = index === last && isDepartureDay(day);
    const allowed = new Set(anchors);
    for (const anchor of [base, previous])
      if (anchor) for (const trip of dayTrips.get(anchor) ?? []) allowed.add(trip);
    const from = cityOf(previous);
    const to = cityOf(base);
    const onRoute = new Set<string>();
    // Known transfer towns for either end of a travel day.
    const hubs = new Set(
      from && to && from !== to
        ? [...(railHubs[from.name] ?? []), ...(railHubs[to.name] ?? [])]
        : [],
    );
    for (const hub of hubs) {
      allowed.add(hub);
      onRoute.add(hub);
    }
    if (from && to && from !== to)
      for (const city of cities) {
        const route = detour(from, city, to);
        // A town close to either end (Nara beside Osaka) is a side trip,
        // not a stop on the way, and must be named as one.
        if (
          route.ratio <= 1.3 &&
          distanceKm(city, from) >= 40 &&
          distanceKm(city, to) >= 40
        ) {
          allowed.add(city.name);
          onRoute.add(city.name);
        }
      }
    const text = normalizeText(dayText(day));
    const named = new Set(
      dayMatches[index]
        .filter((match) => match.entry.type === "city")
        .map((match) => match.entry.name),
    );
    const reported = new Set<string>();
    for (const match of dayMatches[index]) {
      const { entry } = match;
      if (entry.type === "place" && entry.place.kind === "hub") continue;
      if (dismissed(text, match.start)) continue;
      const homes = nearest(entryCities(entry), base ?? previous);
      if (reported.has(entry.name)) continue;
      const island = homes.map(cityOf).find((city) => city?.ferry);
      if (island && reported.has(island.name)) continue;
      if (island?.ferry && base !== island.name && previous !== island.name) {
        const ends = anchors
          .filter((name) => name !== island.name)
          .map(cityOf)
          .filter((city): city is City => !!city);
        const gateways = island.ferry.gateways
          .map(cityOf)
          .filter((city): city is City => !!city);
        if (
          ends.length &&
          !ends.some((end) =>
            gateways.some((gateway) => distanceKm(end, gateway) <= 45),
          )
        ) {
          reported.add(entry.name);
          reported.add(island.name);
          issues.push({
            kind: "route",
            day: day.day,
            detail: `Day ${day.day} includes ${entry.name} between ${list([...new Set(ends.map((end) => end.name))])}. ${island.ferry.note}, so it cannot be a stop on that day. Base the traveler in a ferry town (or on the island) for that visit, or remove it.`,
            caution: `Day ${day.day}: ${island.ferry.note}, so this route needs rethinking.`,
          });
          continue;
        }
      }
      if (
        !homes.some((home) => allowed.has(home)) &&
        !unknownBase &&
        // A final day can head to any airport city.
        !(leaving && entry.type === "city")
      ) {
        reported.add(entry.name);
        const stay = base ?? previous;
        issues.push(
          entry.type === "city"
            ? {
                kind: "place",
                day: day.day,
                detail: `Day ${day.day} sleeps in ${stay} but also goes to ${entry.name}, which isn't a realistic day trip from ${stay}. Make it a travel day that ends in ${entry.name} (set base to ${entry.name}), or keep the day in and around ${stay}.`,
                caution: `Day ${day.day}: ${entry.name} isn't a day trip from ${stay}; pick one place to sleep.`,
              }
            : {
                kind: "place",
                day: day.day,
                detail: `Day ${day.day} sleeps in ${stay} but includes ${entry.name}, which is in ${homes[0]} and isn't a realistic day trip from there. Move it to a day based nearby or replace it with something in or near ${stay}.`,
                caution: `Day ${day.day}: ${entry.name} is in ${homes[0]}, not near ${stay}.`,
              },
        );
        continue;
      }
      // A sight outside the base must say which town it is in: Kofuku-ji
      // listed under an Osaka day is in Nara.
      if (
        !unknownBase &&
        entry.type === "place" &&
        !homes.some((home) => home === base || home === previous) &&
        !homes.some((home) => named.has(home) || onRoute.has(home)) &&
        !tripWords.test(text)
      ) {
        const label = [...placeCities][0] ?? base ?? previous;
        if (label && !homes.includes(label)) {
          reported.add(entry.name);
          issues.push({
            kind: "place",
            day: day.day,
            detail: `Day ${day.day} lists ${entry.name} under ${label}, but ${entry.name} is in ${homes[0]}. Make it an explicit ${homes[0]} day trip from ${label} or replace it.`,
            caution: `Day ${day.day}: ${entry.name} is in ${homes[0]}, not ${label}.`,
          });
        }
      }
    }

    // A café or shop placed in the wrong neighbourhood.
    for (const venue of dayMatches[index]) {
      if (venue.entry.type !== "place" || !venue.entry.place.areas) continue;
      const valid = new Set(venue.entry.place.areas.map((area) => area.toLowerCase()));
      for (const area of dayMatches[index]) {
        if (
          area.entry.type !== "place" ||
          !["area", "destination", "sight"].includes(area.entry.place.kind) ||
          valid.has(area.entry.name.toLowerCase())
        )
          continue;
        const [first, second] =
          venue.start < area.start ? [venue, area] : [area, venue];
        // "Café Bibliotic Hello!" ends with its own exclamation mark.
        const gap = text.slice(first.end, second.start).replace(/^!/, "");
        if (gap.length > 60 || /[.;!?]/.test(gap)) continue;
        if (/\b(?:then|later|after|afterwards|before|next|followed|head|walk|train|move|hop|over to|and)\b/.test(gap))
          continue;
        const linked =
          first === venue
            ? /^[\s,]*(?:\([^)]*)?\b(?:in|on|at|along|near|beside|off|by|just off)\b/.test(gap)
            : /\b(?:in|around|on|along|at|near)\b/.test(text.slice(Math.max(0, first.start - 12), first.start)) ||
              /^'?s\b/.test(gap);
        if (!linked) continue;
        issues.push({
          kind: "place",
          day: day.day,
          detail: `Day ${day.day} places ${venue.entry.name} at ${area.entry.name}, but it is ${where(venue.entry.place)}. Correct the location, or suggest a café near ${area.entry.name} without naming one you are unsure of.`,
          caution: `Day ${day.day}: ${venue.entry.name} is ${where(venue.entry.place)}, not at ${area.entry.name}.`,
        });
        break;
      }
    }

    // A travel day that passes through a city beyond its destination:
    // "Kyoto to Hakone: Shinkansen to Tokyo, then back to Hakone".
    if (from && to && from !== to && distanceKm(from, to) > 100) {
      const passed = new Set<string>();
      for (const match of dayMatches[index]) {
        if (match.entry.type !== "city" || passed.has(match.entry.name)) continue;
        const city = match.entry.city;
        if (city === from || city === to || hubs.has(city.name)) continue;
        if (distanceKm(city, from) < 30 || distanceKm(city, to) < 30) continue;
        if (dismissed(text, match.start) || /\bor\s*$/.test(text.slice(0, match.start))) continue;
        const route = detour(from, city, to);
        if (route.ratio <= 1.45) continue;
        passed.add(city.name);
        issues.push({
          kind: "route",
          day: day.day,
          detail: `Day ${day.day} travels from ${from.name} to ${to.name} but goes through ${city.name}, which doubles back. Route it directly (for example ${from.name} to ${to.name} without ${city.name}).`,
          caution: `Day ${day.day}: going through ${city.name} doubles back between ${from.name} and ${to.name}.`,
        });
      }
    }

    // A near-miss spelling of a nearby place ("Kurama/Kibibe" for Kibune).
    // Only places that belong to this day's area are candidates, so a real
    // town missing from the gazetteer (Hikone) is never "corrected" to a
    // distant one (Hakone).
    const area = new Set(allowed);
    const spans = dayMatches[index];
    const original = dayText(day);
    for (const word of original.matchAll(/\b[A-Z][a-z]{4,}\b/g)) {
      const start = word.index;
      if (spans.some((match) => start < match.end && start + word[0].length > match.start)) continue;
      const token = normalizeText(word[0]);
      if (notPlaces.has(token)) continue;
      let best: { name: string; distance: number } | undefined;
      for (const candidate of spellings) {
        if (!candidate.cities.some((home) => area.has(home))) continue;
        const alias = candidate.alias;
        if (alias[0] !== token[0] || Math.abs(alias.length - token.length) > 2) continue;
        if (alias.startsWith(token) || token.startsWith(alias)) continue;
        const distance = editDistance(token, alias);
        const limit = token.length >= 6 ? 2 : 1;
        if (distance > limit) continue;
        if (!best || distance < best.distance) best = { name: candidate.name, distance };
      }
      if (!best) continue;
      issues.push({
        kind: "place",
        day: day.day,
        detail: `Day ${day.day} writes "${word[0]}", which looks like a misspelling of ${best.name}. Use the correct name, or name the place you meant.`,
        caution: `Day ${day.day}: "${word[0]}" is probably ${best.name}.`,
      });
    }

    // "A to B via C" that doubles back.
    for (const via of text.matchAll(/\bvia\b/g)) {
      const cityMatches = dayMatches[index].filter((match) => match.entry.type === "city");
      const after = cityMatches.find((match) => match.start > via.index);
      const before = cityMatches.filter((match) => match.end <= via.index);
      if (!after) continue;
      const a = before[0] ? cityOf(before[0].entry.name) : from;
      let b = before.length > 1 ? cityOf(before.at(-1)!.entry.name) : undefined;
      if (!b) {
        const beyond = cityMatches.find((match) => match.start > after.end);
        b = beyond ? cityOf(beyond.entry.name) : to;
      }
      const c = cityOf(after.entry.name);
      if (!a || !b || !c || a === b || c === a || c === b) continue;
      const route = detour(a, c, b);
      if (route.direct > 80 && route.ratio > 1.6)
        issues.push({
          kind: "route",
          day: day.day,
          detail: `Day ${day.day} goes from ${a.name} to ${b.name} via ${c.name}, which doubles back. Use a direct route or reorder the bases.`,
          caution: `Day ${day.day}: going from ${a.name} to ${b.name} via ${c.name} doubles back.`,
        });
    }
  });

  // 3. The summary must describe the days.
  const everywhere = new Set(dayCities.flatMap((set) => [...set]));
  const missing = new Set<string>();
  for (const sentence of sentences(`${plan.title}. ${plan.summary}`)) {
    const value = normalizeText(sentence);
    for (const match of findPlaces(sentence)) {
      if (match.entry.type === "place" && match.entry.place.kind === "hub") continue;
      // "We dropped Takayama", "instead of Hiroshima", "fly into Osaka".
      const before = value.slice(Math.max(0, match.start - 36), match.start);
      if (
        /\b(?:skip|skipped|skipping|drop|dropped|without|instead of|rather than|replac\w*|no longer|remov\w*|exclud\w*|except|avoid\w*|not|no|fly into|fly out of|flying into|flying out of|airport|land in|arrive (?:in|at|into)|arriving (?:in|at|into)|depart\w* from|leave from|return flight)\b[^.]*$/.test(
          before,
        )
      )
        continue;
      const homes = entryCities(match.entry);
      if (homes.some((home) => everywhere.has(home) || home === departure)) continue;
      missing.add(match.entry.type === "city" ? match.entry.name : `${match.entry.name} (${homes[0]})`);
    }
  }
  if (missing.size)
    issues.push({
      kind: "summary",
      detail: `The summary or title mentions ${list([...missing])}, which no day includes. Rewrite the summary from the days, mentioning only places they contain.`,
      caution: `The summary mentions ${list([...missing])}, which isn't in the days.`,
    });

  // 4. Trip length: the brief's length up to the 21-day draft limit.
  // A refinement's latest change is its final paragraph.
  const latest = input.refining
    ? (input.request.split(/\n\s*\n/).at(-1) ?? input.request)
    : "";
  const changesLength =
    input.refining &&
    /\b\d+\s*(?:days?|nights?|weeks?)\b|\b(?:shorter|longer|extend|cut|fewer days|more days|add (?:a|one) day|remove (?:a|one) day|drop (?:a|one) day)\b/i.test(
      latest,
    );
  const revised = latest.match(/^(?:please )?(?:make (?:it|this|the trip)|(?:extend|shorten|change|cut)(?: it| the trip)? to)\s+(.+)$/i);
  const wanted = (revised && durationDays(revised[1])) ||
    (!changesLength && durationDays(input.context?.duration ?? ""));
  if (wanted) {
    const expected = Math.min(wanted, 21);
    if (days.length !== expected)
      issues.push({
        kind: "length",
        expectedDays: expected,
        detail: `The brief asks for ${wanted} days, so the outline needs ${expected} numbered days${wanted > 21 ? " (the first 21 days, with that limit disclosed)" : ""}, but it has ${days.length}. Add or remove days to match.`,
        caution: `This draft has ${days.length} days, but your brief says ${wanted}.`,
      });
    for (const field of [plan.title, plan.summary]) {
      // "A 10-day trip" or "(10 days)" in a title, not "Tokyo (4 days)".
      const value = normalizeText(field);
      const claims = [
        ...value.matchAll(
          /\b(\d{1,2})[- ]days?[- ](?:trip|journey|itinerary|holiday|vacation|plan|outline|tour|adventure|getaway|escape|loop|route|draft)\b/g,
        ),
        ...value.matchAll(/\b(\d{1,2}) days? (?:in|across|through|around|of) japan\b/g),
        ...(field === plan.title ? value.matchAll(/^.*\((\d{1,2}) days?\)\s*$/g) : []),
      ];
      for (const claim of claims) {
        const n = Number(claim[1]);
        if (n !== days.length && n !== wanted && n !== expected) {
          issues.push({
            kind: "length",
            detail: `The title or summary calls this a ${n}-day trip, but the outline has ${days.length} days for a ${wanted}-day brief. Correct the number.`,
            caution: `The summary says ${n} days; the outline has ${days.length}.`,
          });
          break;
        }
      }
    }
  }

  // 5. Booking claims anywhere in the outline.
  const fields: [string, number | undefined][] = [
    [plan.title, undefined],
    [plan.summary, undefined],
    ...plan.assumptions.map((text): [string, undefined] => [text, undefined]),
    ...days.map((day): [string, number] => [dayText(day), day.day]),
    [plan.transport ?? "", undefined],
    ...(plan.tips ?? []).map((text): [string, undefined] => [text, undefined]),
  ];
  for (const [text, day] of fields) {
    const claim = bookingClaim(text);
    if (claim)
      issues.push({
        kind: "booking",
        day,
        detail: `${day ? `Day ${day}` : "The outline"} says "${claim.slice(0, 160)}", which presents something as booked or confirmed. Nothing is booked; rewrite it as a suggestion.`,
        caution: `${day ? `Day ${day}` : "This plan"}: nothing has been booked; treat this as a suggestion.`,
      });
  }

  // 6. The same sight or destination on two days.
  if (!/\b(?:again|twice|return to|revisit|second visit|go back)\b/i.test(request)) {
    const seen = new Map<string, number>();
    days.forEach((day, index) => {
      // Kamakura's and Nara's Great Buddhas are different sights: key each
      // place by the city it resolves to on that day.
      const named = new Set(
        dayMatches[index].flatMap((match) =>
          match.entry.type === "city" || match.entry.place.cities.length === 1
            ? entryCities(match.entry)
            : [],
        ),
      );
      const names = new Map<string, string>();
      for (const match of dayMatches[index]) {
        if (
          match.entry.type !== "place" ||
          !["sight", "venue", "market", "destination"].includes(match.entry.place.kind)
        )
          continue;
        const homes = match.entry.place.cities;
        const city =
          homes.length === 1
            ? homes[0]
            : (homes.find((home) => named.has(home) && home !== bases[index]) ??
              nearest(homes, bases[index])[0]);
        names.set(`${match.entry.name}@${city}`, match.entry.name);
      }
      for (const [key, name] of names) {
        const first = seen.get(key);
        if (first === undefined) seen.set(key, day.day);
        else
          issues.push({
            kind: "repeat",
            day: day.day,
            detail: `${name} appears on Day ${first} and again on Day ${day.day}. Replace the repeat on Day ${day.day} with something new nearby.`,
            caution: `Day ${day.day} repeats ${name} from Day ${first}.`,
          });
      }
    });
  }

  // 7. Mobility and diet.
  if (lowWalking.test(request))
    days.forEach((day, index) => {
      for (const match of dayMatches[index]) {
        if (match.entry.type !== "place" || !match.entry.place.effort) continue;
        const effort = match.entry.place.effort;
        const sentence =
          sentences(dayText(day)).find((part) =>
            findPlaces(part).some((item) => item.entry.name === match.entry.name),
          ) ?? "";
        if (effort.caveat.test(sentence)) continue;
        issues.push({
          kind: "mobility",
          day: day.day,
          detail: `The traveler wants limited walking, but Day ${day.day} includes ${match.entry.name}. ${effort.note}. Replace it, or keep only an easy part and say so.`,
          caution: `Day ${day.day}: ${effort.note}.`,
        });
      }
    });
  if (vegetarian.test(request))
    days.forEach((day) => {
      for (const sentence of sentences(day.activity)) {
        const dish = sentence.match(nonVegDish);
        if (!dish || vegQualifier.test(sentence)) continue;
        issues.push({
          kind: "diet",
          day: day.day,
          detail: `The traveler is vegetarian, but Day ${day.day} suggests ${dish[0]} ("${sentence.slice(0, 120)}"). Suggest a vegetarian option instead or say how to order it vegetarian.`,
          caution: `Day ${day.day}: ${dish[0]} is usually not vegetarian; ask for a vegetarian version.`,
        });
        break;
      }
    });

  // 8. Airports with no international flights. Osaka Itami (ITM) serves only
  // domestic routes, so the flight home to India can't leave from it. A
  // domestic hop from Itami that connects at Haneda or Narita is fine.
  days.forEach((day) => {
    const sentence = sentences(dayText(day)).find(
      (part) =>
        /\bitami\b/i.test(part) &&
        /\b(?:home|india|delhi|mumbai|bengaluru|bangalore|chennai|kolkata|hyderabad|international flight|fly back)\b/i.test(part) &&
        !/\b(?:haneda|narita|connect(?:ion|ing)?|transfer)\b/i.test(part),
    );
    if (sentence)
      issues.push({
        kind: "route",
        day: day.day,
        detail: `Day ${day.day} suggests Osaka Itami for the flight home ("${sentence.slice(0, 120)}"), but Itami has only domestic flights. Flights to India leave from Kansai International (KIX) near Osaka, or Narita and Haneda in Tokyo. Name the right airport.`,
        caution: `Day ${day.day}: Osaka Itami has no international flights; flights to India leave from Kansai International (KIX).`,
      });
  });

  return issues.sort((a, b) => (a.day ?? 0) - (b.day ?? 0));
}

// ---------------------------------------------------------------------------
// Deterministic tidying that never needs the model.

const questionAsks: [keyof PlanningContext, RegExp][] = [
  ["duration", /\bhow (?:long|many (?:days|nights)|much time)\b|\btrip length\b|\bnumber of days\b/i],
  ["timing", /\bwhen (?:are|will|do|would|might) you\b|\bwhich (?:month|dates?|season)\b|\btravel dates\b|\bwhat dates\b|\btime of year\b/i],
  ["party", /\bwho (?:are|will|is|else)\b|\btravel(?:l)?ing with\b|\bhow many (?:people|travel(?:l)?ers|guests|of you)\b|\bgroup size\b|\bcompanions?\b/i],
  ["departure", /\b(?:where|which city|what city) (?:are|will|do|would) you (?:be )?(?:fly(?:ing)?|depart(?:ing)?|travel(?:l)?ing|start(?:ing)?|leav(?:e|ing))\b|\bdeparture city\b|\bflying (?:in )?from\b|\bhome city\b/i],
  ["budget", /\b(?:what(?:'s| is) your budget|budget range|how much (?:do|would|can|are) you (?:want to |plan to |like to )?spend)\b/i],
  ["pace", /\bwhat pace\b|\bhow (?:busy|packed|fast)\b|\bpreferred pace\b/i],
  ["interests", /^what (?:do you|would you) (?:most )?(?:enjoy|like)\b|\bwhat are your interests\b/i],
];
const supplied = (context: PlanningContext | undefined, key: keyof PlanningContext) => {
  const value = context?.[key]?.trim() ?? "";
  return !!value && !/^(?:not sure yet|flexible)$/i.test(value);
};
// The app cannot book or check anything, so it must not offer to.
const impossibleOffer =
  /\b(?:book(?:ing)?|reserve|reservation|check (?:the )?availability|availability|hold a room|secure a)\b/i;

const vegetarianTip =
  "Vegetarian? Dashi (fish stock) and bonito flakes hide in many broths, sauces and even vegetable dishes. Ask for no dashi, or look for shojin ryori (Buddhist temple food).";
const jainAdvice =
  "Jain? Most dishes use onion, garlic, root vegetables or fish stock. Carry ready-to-eat food and a printed note in Japanese, and look for shojin ryori.";
export const eSimTip =
  "On a Japan eVISA, you show the visa notice live on your phone at check-in and immigration (screenshots aren't accepted), so keep mobile data on with roaming or an eSIM.";
const eSimPattern = /\b(?:e-?sim|roaming|pocket wi-?fi|mobile data|e-?visa)\b/i;

function stripSentences(text: string, drop: (sentence: string) => boolean) {
  const kept = sentences(text).filter((sentence) => !drop(sentence));
  return kept.join(" ");
}

/**
 * Safe fixes that need no model: drop questions about details the traveler
 * already gave or offers to book; tidy bases; add the vetted diet and eVISA
 * tips when relevant tips are missing. Returns a new plan.
 */
export function tidyPlan(plan: PlanningPlan, input: CheckInput): PlanningPlan {
  const request = `${input.request} ${Object.values(input.context ?? {}).join(" ")}`;
  const days = plan.days.map((day, index, all) => {
    const next = { ...day };
    const canonical = canonicalBase(day.base);
    if (canonical && canonical !== day.base) next.base = canonical.slice(0, 80);
    if (!day.base?.trim()) {
      const inferred = inferBase(day, index > 0 ? all[index - 1] : undefined);
      if (inferred && !(index === all.length - 1 && isDepartureDay(day)))
        next.base = inferred;
    }
    // No night in Japan after a departure on the final day.
    if (index === all.length - 1 && isDepartureDay(day)) delete next.base;
    return next;
  });
  // Bases inferred from the previous day need the previous day's own result.
  for (let index = 1; index < days.length; index++)
    if (!days[index].base && /\bday[- ]trip\b/i.test(days[index].place) && days[index - 1].base)
      if (!(index === days.length - 1 && isDepartureDay(days[index])))
        days[index].base = days[index - 1].base;
  const questions = plan.questions.filter(
    (question) =>
      !impossibleOffer.test(question) &&
      !questionAsks.some(([key, pattern]) => supplied(input.context, key) && pattern.test(question)),
  );
  let tips = [...(plan.tips ?? [])];
  const everything = [plan.summary, plan.transport ?? "", ...tips, ...plan.days.map((day) => day.activity)].join(" ");
  const add = (tip: string, priority: boolean) => {
    if (tips.length < 4) tips.push(tip);
    else if (priority) tips[tips.length - 1] = tip;
  };
  if (/\bjain\b/i.test(request) && !jainTip.test(tips.join(" "))) add(jainAdvice, true);
  else if (vegetarian.test(request) && !dashiTip.test(everything)) add(vegetarianTip, true);
  if (!eSimPattern.test(tips.join(" "))) add(eSimTip, false);
  tips = [...new Set(tips)].slice(0, 4);
  return {
    ...plan,
    days,
    questions,
    ...(tips.length ? { tips } : {}),
  };
}

function inferBase(day: Day, previous?: Day) {
  if (/\bday[- ]trip\b|\bexcursion\b/i.test(day.place)) return previous?.base;
  if (/\bor\b|\//i.test(day.place)) return undefined;
  const named = findPlaces(day.place).filter((match) => match.entry.type === "city");
  if (!named.length) {
    const homes = new Set(
      findPlaces(day.place).flatMap((match) =>
        match.entry.type === "place" && match.entry.place.cities.length === 1
          ? match.entry.place.cities
          : [],
      ),
    );
    return homes.size === 1 ? [...homes][0] : undefined;
  }
  // "Tokyo to Kyoto" sleeps in Kyoto.
  return named.at(-1)!.entry.name;
}

/**
 * After a failed or skipped repair: remove what can safely be removed and
 * flag what can't, so a known contradiction is never shown unmarked.
 */
export function flagRemaining(plan: PlanningPlan, issues: PlanIssue[]): PlanningPlan {
  if (!issues.length) return plan;
  let summary = plan.summary;
  let assumptions = [...plan.assumptions];
  let tips = plan.tips ? [...plan.tips] : undefined;
  let transport = plan.transport;
  const notes: string[] = [];
  const dayNotes = new Map<number, string[]>();
  for (const issue of issues) {
    if (issue.kind === "summary") {
      const names = [...issue.detail.matchAll(/mentions (.+?), which no day/g)][0]?.[1] ?? "";
      const words = names
        .split(/, | and /)
        .map((name) => name.replace(/ \(.*\)$/, "").trim())
        .filter(Boolean);
      const next = stripSentences(summary, (sentence) =>
        words.some((word) => normalizeText(sentence).includes(normalizeText(word))),
      );
      if (next.trim()) summary = next;
      else notes.push(issue.caution);
      continue;
    }
    if (issue.kind === "booking" && !issue.day) {
      summary = stripSentences(summary, (sentence) => !!bookingClaim(sentence)) || summary;
      assumptions = assumptions.filter((item) => !bookingClaim(item));
      tips = tips?.filter((item) => !bookingClaim(item));
      if (transport && bookingClaim(transport)) transport = undefined;
      continue;
    }
    if (issue.day) {
      const list = dayNotes.get(issue.day) ?? [];
      list.push(issue.caution.replace(/^Day \d+: /, ""));
      dayNotes.set(issue.day, list);
    } else notes.push(issue.caution);
  }
  const days = plan.days.map((day) => {
    const extra = dayNotes.get(day.day);
    if (!extra) return day;
    const note = ` Check: ${[...new Set(extra)].join(" ")}`;
    const room = 500 - note.length;
    const activity =
      day.activity.length <= room ? day.activity : clipToRoom(day.activity, room);
    return { ...day, activity: `${activity}${note}`.slice(0, 500) };
  });
  if (notes.length)
    assumptions = [...notes.map((note) => `Check: ${note}`.slice(0, 240)), ...assumptions].slice(0, 6);
  const next: PlanningPlan = { ...plan, summary, assumptions, days };
  if (tips) next.tips = tips;
  if (transport) next.transport = transport;
  else delete next.transport;
  return next;
}

function clipToRoom(text: string, room: number) {
  if (room <= 20) return text.slice(0, Math.max(0, room));
  const cut = text.slice(0, room - 1);
  const sentence = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("; "));
  if (sentence > room * 0.6) return cut.slice(0, sentence + 1);
  const space = cut.lastIndexOf(" ");
  return `${cut.slice(0, space > 0 ? space : cut.length).replace(/[,;:\s]+$/, "")}…`;
}
