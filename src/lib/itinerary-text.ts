// Deterministic text helpers for the Japan visa itinerary (Schedule of Stay).
// They select, trim and reorder words already present in a traveler's plan.
// They never add a place, time, hotel, contact or booking detail.

export const activityLimit = 120;

export function tidy(text: string) {
  return text.normalize("NFKC").replace(/\s+/gu, " ").trim();
}

// Alternatives, uncertainty and questions do not belong on an embassy
// itinerary. "or" is the most common: "Tsukiji or Toyosu Market".
const hedges =
  /\b(?:or|either|maybe|perhaps|possibly|optional(?:ly)?|if|unless|consider|alternatively|depending|depends|might|could|whichever|ideally|preferably|e\.g|etc|such as|for example)\b|[?~…]/i;
const hypeWords =
  "stunning|iconic|breathtaking|must[- ](?:see|visit|try)|unforgettable|magical|charming|hidden gems?|vibrant|bustling|picturesque|world[- ]famous|amazing|incredible|spectacular|delightful|quintessential|unmissable|awe[- ]inspiring|enchanting|gorgeous|memorable";
const hype = new RegExp("\\b(?:" + hypeWords + ")\\b|!", "i");
const links =
  /(?:[a-z][a-z0-9+.-]*:\/\/|www\.|\]\s*\(|\b(?:mailto|javascript|data):)/i;

/** True when the text offers no alternatives, hedging or promotional tone. */
export function definite(text: string) {
  return !hedges.test(text) && !hype.test(text);
}

const word = /[\p{L}\p{N}][\p{L}\p{M}\p{N}'’.-]*/gu;
const dayLabel = /^day\s*\d+\s*[:.·–—-]\s*/i;
const timeLabel =
  /^(?:(?:early|late|mid)[- ]?)?(?:morning|afternoon|evening|night|midday|noon|daytime)(?:\s*(?:\/|&|and|to|-)\s*(?:(?:early|late)\s+)?(?:morning|afternoon|evening|night))?\s*[:–—-]\s*/i;
// Tips and reminders are not activities.
const advice =
  /^(?:book|reserve|wear|bring|pack|avoid|note|tip|try|remember|allow|plan to|aim to|expect|budget|buy tickets|go early|check (?:opening|times|the weather|availability))\b/i;
// A first clause describing a journey leads the line on a single-city day.
const movement =
  /^(?:arrive|arrival|land|fly|depart|departure|leave|check[- ]out|transfer|travel|head|return|take (?:the )?(?:train|shinkansen|ferry|bus|flight))\b/i;

function withoutAsides(text: string) {
  let out = text;
  let previous;
  do {
    previous = out;
    out = out.replace(/\s*[([][^()[\]]*[)\]]/g, "");
  } while (out !== previous);
  return out.replace(/[()[\]]/g, " ");
}

function dehype(text: string) {
  return text
    .replace(new RegExp("\\b(?:" + hypeWords + ")\\b\\s*", "gi"), "")
    .replace(/!/g, ".")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function capitalize(text: string) {
  return text.replace(/^\p{Ll}/u, (ch) => ch.toUpperCase());
}

const name = "\\p{Lu}[\\p{L}\\p{M}\\p{N}'’.-]*";
const nameRun = name + "(?:\\s+(?:" + name + "|of|no|de))*";
// "or Toyosu Market" or "or Asakusa side streets": a named alternative and
// the lowercase words that belong to it. A preposition starts the shared rest
// of the clause ("... for street food") and is kept.
const namedAlternative = new RegExp(
  ",?\\s+or\\s+(?:the\\s+)?" +
    nameRun +
    "(?:\\s+(?!(?:for|in|at|to|with|near|on|by|from|and|then|before|after)\\b)\\p{Ll}[\\p{L}\\p{M}'’-]*)*",
  "gu",
);
const adjectives = new Set(
  "central casual local quiet traditional specialty small modern mid-range budget cheap nearby cosy cozy simple modest light late early final last short long popular".split(
    " ",
  ),
);

const heads = new Set(
  "shop stall restaurant café cafe bar counter spot area district street market temple shrine garden park museum house tour walk lunch dinner breakfast visit brewery village town lane alley hall gallery".split(
    " ",
  ),
);
const sharedNoun = (word: string) =>
  heads.has(word) ||
  heads.has(word.replace(/ies$/, "y")) ||
  heads.has(word.replace(/s$/, ""));

// Keep the first concrete option of each alternative.
function withoutAlternatives(text: string) {
  const named = text
    // "if time allows" and "weather permitting" qualify a plan; keep the plan.
    .replace(/^(?:if|when)\s+[^,]{1,40},\s*/i, "")
    .replace(
      /,?\s+(?:if|unless|depending on|weather permitting|time permitting|ideally|preferably)\b[^,.;]*/gi,
      "",
    )
    .replace(/\b(?:maybe|perhaps|possibly|optionally)\s+/gi, "")
    .replace(/\beither\s+/gi, "")
    .replace(namedAlternative, "")
    .trim();
  const [first, second] = named.split(/,?\s+or\s+/i);
  // "a ramen or tempura shop" shares its noun: keep "a ramen shop".
  const shared = /^\p{Ll}[\p{L}'’-]*\s+(\p{Ll}+)$/u.exec(second ?? "");
  const ownNoun = sharedNoun(first.split(" ").at(-1)?.toLowerCase() ?? "");
  if (shared && sharedNoun(shared[1]) && !ownNoun && !first.endsWith(shared[1]))
    return (first + " " + shared[1]).trim();
  // "in a central or Shibuya-area hotel" leaves "in a central": drop that.
  const dangling =
    /\s+(?:in|at|on|near|to|for|with|of|into)\s+(?:(?:a|an|the)\s+)?(\S+)$/i.exec(
      first,
    );
  return (
    dangling && adjectives.has(dangling[1].toLowerCase())
      ? first.slice(0, dangling.index)
      : first
  )
    .replace(/[\s,]+$/, "")
    .trim();
}

function clauses(text: string) {
  return (
    tidy(withoutAsides(text))
      // "Option 1: ... Option 2: ..." is a choice: keep the first option.
      .split(/\b(?:option|alternative)\s*(?:[2-9]|two|three|b)\b/i)[0]
      .replace(/\b(?:option|alternative)\s*(?:1|one|a)\s*[:.)-]?\s*/gi, "")
      .replace(/\s*[—–]\s*/g, ", ")
      .split(/(?<=[.!?;])\s+|\s*;\s*/)
      .flatMap((sentence) =>
        sentence.split(
          /\s+(?=(?:(?:early|late)\s+)?(?:morning|afternoon|evening|night)\b[^.:]{0,24}:)/i,
        ),
      )
      .map((clause) =>
        clause
          .replace(dayLabel, "")
          .replace(timeLabel, "")
          .replace(/^[\s,.:;]+|[\s,.:;]+$/g, "")
          .trim(),
      )
      .filter(Boolean)
  );
}

// Capitalized words that start sentences or describe a trip generically.
// They are never treated as a named place.
const generic = new Set(
  (
    "a an the and of to in at on by via for from with near into onto over around along through " +
    "then next after before back first last final full half early late light quiet local easy short long " +
    "arrive arrival arriving land depart departure departing leave leaving check check-in check-out " +
    "visit visiting explore exploring wander stroll walk walking take head return travel transfer " +
    "rest relax settle enjoy spend see try shop shopping browse sample savor savour taste soak hike climb " +
    "discover experience admire continue start begin end finish go catch ride hop board pick collect " +
    "stop grab have eat drink dine meet join watch learn include including guided self-guided pack " +
    "free optional option alternatively consider if or day days trip morning afternoon evening night " +
    "midday noon lunch dinner breakfast brunch coffee tea overnight stay sightseeing tour time leisure " +
    "traditional historic beautiful famous scenic peaceful relaxed it this that these " +
    "those your you we our my i japan japanese please here there plus " +
    "january february march april may june july august september october november december " +
    "jan feb mar apr jun jul aug sep sept oct nov dec " +
    "monday tuesday wednesday thursday friday saturday sunday"
  ).split(" "),
);
// Single words that only name a kind of place.
const kinds = new Set(
  "hotel ryokan inn hostel station airport temple shrine market park museum garden gardens castle district area city town street river lake island port bay beach jr pass".split(
    " ",
  ),
);
const transport =
  /\b(?:Shinkansen|Limited Express|Express|Nozomi|Hikari|Kodama|Thunderbird|Haruka|Skyliner|Romancecar|Kagayaki|Hakutaka|Tsubasa|Hayabusa)\b/;
const journeyWords = new Set(
  "take the a to from via by depart departure leave arrive arrival travel transfer head return back catch ride board train bullet ferry bus flight plane shinkansen express limited local then and direct directly journey rail line".split(
    " ",
  ),
);
// "Limited Express Thunderbird to Kyoto" opens with the journey itself.
const transportLead =
  /^(?:(?:the|a)\s+)?(?:\p{Lu}[\p{L}'’-]*\s+){0,3}(?:[Ss]hinkansen|[Ee]xpress|[Tt]rain|[Ff]erry|[Bb]us|[Ff]light|[Pp]lane)\b/u;
// Japanese place suffixes mark a name even at the start of a sentence.
const placeSuffix =
  /-(?:ji|dera|en|in|machi|cho|dori|gawa|yama|san|jinja|taisha|gu|jo|zaka|kyo)$/i;

function key(text: string) {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/['’]s$/u, "")
    .replace(/[.'’-]+$/u, "");
}

function containsWords(text: string, phrase: string) {
  const words = (value: string) =>
    " " +
    value
      .toLowerCase()
      .replace(/['’]s\b/gu, "")
      .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
      .trim() +
    " ";
  const needle = words(phrase);
  return needle.trim() !== "" && words(text).includes(needle);
}

// The text names the place itself: "Arrive in Tokyo", not just a longer
// name that contains it ("Nara Park", "Kyoto Station").
function mentionsPlace(text: string, place: string) {
  if (!place) return true;
  const escaped = place.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(
    "(?<![\\p{L}\\p{N}])" + escaped + "(?![\\p{L}\\p{N}])",
    "giu",
  );
  for (const match of text.matchAll(pattern)) {
    const after = text.slice(match.index + match[0].length);
    if (!/^\s+\p{Lu}/u.test(after)) return true;
  }
  return false;
}

// Words written with a capital somewhere other than a sentence start.
function properWords(text: string) {
  const found = new Set<string>();
  for (const match of text.matchAll(word)) {
    const before = text.slice(0, match.index).trimEnd();
    const initial = !before || /[.!?:;—–(\[]$/.test(before);
    if (!initial && /^\p{Lu}/u.test(match[0])) found.add(key(match[0]));
  }
  return found;
}

// Runs of capitalized words, e.g. "Senso-ji Temple", "Philosopher's Path".
function namesIn(clause: string, proper: Set<string>) {
  const tokens = [...clause.matchAll(word)].map((match, i, all) => ({
    raw: match[0],
    gap: clause.slice(
      i ? all[i - 1].index + all[i - 1][0].length : 0,
      match.index,
    ),
  }));
  const runs: string[] = [];
  let run: string[] = [];
  let start = -1;
  const close = () => {
    let first = start;
    while (run.length && generic.has(key(run[0]))) {
      run.shift();
      first++;
    }
    while (run.length && /^(?:of|no|de)$/.test(run.at(-1)!)) run.pop();
    // A single capitalized word that only starts the sentence ("Izakaya
    // dinner") is not evidence of a name.
    const lone =
      run.length === 1 &&
      (first === 0 || /[.:;!?]/.test(tokens[first]?.gap ?? "")) &&
      !placeSuffix.test(run[0]) &&
      !proper.has(key(run[0]));
    if (run.length && !lone) runs.push(run.join(" "));
    run = [];
    start = -1;
  };
  tokens.forEach((token, i) => {
    const abbreviation = /^(?:St|Mt|Jr|Dr)\.$/i.test(token.raw);
    const text = token.raw.replace(/\.+$/, "");
    if (run.length && token.gap !== " ") close();
    const capital = /^\p{Lu}/u.test(text);
    const connector = run.length > 0 && /^(?:of|no|de)$/.test(text);
    if (!capital && !connector) return close();
    if (start < 0) start = i;
    const next = tokens[i + 1];
    const continues = !!next && next.gap === " " && /^\p{Lu}/u.test(next.raw);
    if (/['’]s$/u.test(text) && !continues) {
      // "Asakusa's quiet backstreets" names Asakusa.
      run.push(text.replace(/['’]s$/u, ""));
      if (run.length === 1 && start === 0) proper.add(key(run[0]));
      return close();
    }
    run.push(text);
    if (/\.$/.test(token.raw) && !abbreviation) close();
  });
  close();
  return runs;
}

function extract(texts: string[], skip: string, proper: Set<string>) {
  const names: string[] = [];
  let by = "";
  for (const text of texts)
    for (const found of namesIn(text, proper)) {
      if (transport.test(found)) {
        by ||= found;
        continue;
      }
      if (kinds.has(key(found)) || generic.has(key(found))) continue;
      if (containsWords(skip, found)) continue;
      if (names.some((known) => containsWords(known, found))) continue;
      const broader = names.findIndex((known) => containsWords(found, known));
      if (broader >= 0) names[broader] = found;
      else names.push(found);
    }
  return { names, by };
}

function cut(text: string, budget: number) {
  if (text.length <= budget) return text;
  const slice = text.slice(0, budget + 1);
  const space = slice.lastIndexOf(" ");
  return (space > budget / 2 ? slice.slice(0, space) : text.slice(0, budget))
    .replace(/[\s,;:—–-]+$/u, "")
    .trim();
}

// Join items while they fit. The first item is cut at a word boundary if it
// is longer than the budget, so the result is never empty.
function fit(items: string[], separator: string, budget: number) {
  let out = "";
  for (const item of items) {
    const next = out ? out + separator + item : item;
    if (next.length <= budget) out = next;
    else if (!out) out = cut(item, budget);
    else break;
  }
  return out;
}

function heading(place: string) {
  // "Kyoto to Osaka or Kyoto to Tokyo return" keeps its first option whole.
  return (
    tidy(withoutAsides(place))
      .replace(dayLabel, "")
      .split(/,?\s+or\s+/i)[0]
      // "Tokyo—Yanaka & Ueno" keeps one dash for the line: "Tokyo, Yanaka".
      .replace(/\s*[—–]\s*/g, ", ")
      .replace(/[\s.,;:]+$/, "")
  );
}

function overnight(base?: string) {
  const value = heading(base ?? "");
  if (!value || value.length > 40) return "";
  // "Overnight train", "Departure" or "Tokyo/Kyoto transit" is not one
  // place to sleep.
  if (
    /\b(?:train|flight|plane|bus|ferry|overnight|airport|home|depart(?:ure)?|transit|travel|en route|none|n\/a)\b|[/,&]|\bor\b/i.test(
      value,
    )
  )
    return "";
  return value;
}

function sentence(text: string) {
  return /[.!?]$/.test(text) ? text : text + ".";
}

/**
 * One definite line of about 120 characters or fewer for a Schedule of Stay
 * row, built only from the plan's own words: "Tokyo — Asakusa, Senso-ji
 * Temple, Ueno Park". Alternatives keep their first option, hedged and
 * advisory clauses are dropped and asides in parentheses are removed. An
 * overnight base that the line does not mention is added at the end.
 */
export function conciseActivity(
  place: string,
  activity: string,
  options: { base?: string; previousBase?: string; limit?: number } = {},
) {
  const limit = options.limit ?? activityLimit;
  const head = cut(heading(place), limit);
  const text = tidy(activity);
  const base = overnight(options.base);
  const previous = overnight(options.previousBase);
  const suffix =
    base && !containsWords(head, base)
      ? (previous.toLowerCase() === base.toLowerCase()
          ? "Return to "
          : "Overnight in ") +
        base +
        "."
      : "";
  const finish = (line: string) => {
    if (!line) return cut(head || text, limit);
    if (!suffix || containsWords(line, base)) return cut(line, limit);
    return cut(sentence(line) + " " + suffix, limit);
  };
  const budget = limit - (suffix ? suffix.length + 2 : 0);
  const join = (lead: string, rest: string) =>
    lead && rest ? lead + " — " + rest : lead || rest;

  // Already short and definite: keep the plan's own wording.
  if (text && definite(text) && !links.test(text)) {
    const line = mentionsPlace(text, head) ? text : join(head, text);
    if (line.length <= budget) return finish(line);
  }

  const proper = properWords(text + " " + head);
  const kept = clauses(text)
    .map(withoutAlternatives)
    .map(dehype)
    .filter((clause) => clause && definite(clause) && !advice.test(clause));
  const travel = /\bto\b/i.test(head) && !/^(?:back|return)\b/i.test(head);
  let lead = "";
  if (!travel && kept[0] && movement.test(kept[0]))
    lead = capitalize(kept.shift()!);
  // On a travel day ("Tokyo to Kanazawa") a "Take the Shinkansen to
  // Kanazawa (via Nagoya)" clause only restates the route: it supplies the
  // transport, origin and stop, and is never mined for sights.
  // "Tokyo to Kanazawa by Shinkansen", but not "Kyoto to Tokyo, then
  // depart for Delhi by Shinkansen".
  const route =
    travel && /^[^,;]+\bto\b[^,;]+$/.test(head) && head.split(" ").length <= 6;
  const point = (clause: string, word: string) =>
    new RegExp(
      "\\b" + word + "\\s+(" + name + "(?:\\s+" + name + ")*)",
      "u",
    ).exec(clause)?.[1] ?? "";
  const isJourney = (clause: string) => {
    if (!movement.test(clause) && !transportLead.test(clause)) return false;
    const points = [point(clause, "via"), point(clause, "from")];
    const found = namesIn(clause, new Set(proper));
    if (
      !found.every(
        (n) =>
          transport.test(n) ||
          containsWords(head, n) ||
          points.some((p) => p && containsWords(p, n)),
      )
    )
      return false;
    // "Arrive Tokyo early morning, 4 April" says more than the route.
    let rest = " " + clause.toLowerCase() + " ";
    for (const n of found) rest = rest.replace(n.toLowerCase(), " ");
    return !rest
      .split(/[^\p{L}\p{N}]+/u)
      .some((w) => w && !journeyWords.has(w) && !containsWords(head, w));
  };
  // Only a plain "A to B" title can carry the journey's transport and stop.
  const journey = route ? (kept.find(isJourney) ?? "") : "";
  // Later journeys on a single-city day are not sights.
  const moves = travel ? [] : kept.filter((clause) => movement.test(clause));
  const sights = travel
    ? kept.filter((clause) => !route || !isJourney(clause))
    : kept.filter((clause) => !movement.test(clause));
  const via = point(journey, "via");
  const origin = point(journey, "from");
  const found = extract(sights, [head, lead, journey].join(" "), proper);
  const names = found.names;
  const by =
    (journey &&
      (namesIn(journey, proper).find((n) => transport.test(n)) ||
        /\b(bullet train|train|ferry|bus|flight|plane)\b/i
          .exec(journey)?.[1]
          .toLowerCase())) ||
    found.by ||
    "";
  // "Travel to Kyoto" + "from Takayama" reads "Travel from Takayama to Kyoto".
  const from =
    origin && route && !containsWords(head, origin)
      ? head.replace(
          /^(travel|journey|transfer|move)\s+to\b/i,
          "$1 from " + origin + " to",
        )
      : head;
  const title = !head
    ? head
    : [
        from,
        route && by && !containsWords(head, by) ? "by " + by : "",
        route && via && !containsWords(from, via) ? "via " + via : "",
      ]
        .filter(Boolean)
        .join(" ");
  const prefix = lead
    ? mentionsPlace(lead, head)
      ? lead
      : title + " — " + lead
    : title;
  const sentences = sights.map((clause) => sentence(capitalize(clause)));
  const ending =
    !suffix && moves.length ? sentence(capitalize(moves.at(-1)!)) : "";

  let line: string;
  if (names.length) {
    const room =
      budget -
      (prefix ? prefix.length + 3 : 0) -
      (ending ? ending.length + 2 : 0);
    const list = room > 8 ? fit(names, ", ", room) : "";
    line = !list
      ? prefix
      : !prefix
        ? list
        : prefix + (prefix.includes(" — ") ? "; " : " — ") + list;
    if (ending && line.length + ending.length + 2 <= budget)
      line = sentence(line) + " " + ending;
  } else {
    const own =
      !title || (lead ? prefix === lead : mentionsPlace(sights[0] ?? "", head));
    const body = fit(
      [
        ...(lead ? [sentence(lead)] : []),
        ...sentences,
        ...(ending ? [ending] : []),
      ],
      " ",
      Math.max(budget - (own ? 0 : title.length + 3), 20),
    );
    line = own ? body : join(title, body);
  }
  return finish(line);
}

/**
 * Removes alternatives and promotional words from an already short line,
 * sentence by sentence, keeping each first option: "Tsukiji Outer Market
 * or Toyosu Market" becomes "Tsukiji Outer Market". Sentences that stay
 * hedged ("if time allows") are dropped.
 */
export function settle(text: string) {
  return tidy(text)
    .split(/(?<=[.;!])\s+/)
    .map((part) => {
      const end = /[.;!]$/.test(part) ? "." : "";
      return dehype(withoutAlternatives(part.replace(/[.;!]+$/, ""))) + end;
    })
    .filter((part) => part.replace(/\.$/, "") && definite(part))
    .join(" ")
    .trim();
}

/**
 * The fallback clean-up for an existing schedule row when the AI rewrite is
 * unavailable. Rows created by the earlier plan conversion read
 * "Place: paragraph"; that place becomes the heading.
 */
export function cleanupActivity(activity: string, limit = activityLimit) {
  const text = tidy(activity);
  if (!text || (definite(text) && text.length <= limit)) return text;
  const labelled = /^([^:.;!?\d]{2,60}):\s+(\S.*)$/u.exec(text);
  if (labelled && !timeLabel.test(labelled[1] + ": "))
    return conciseActivity(labelled[1], labelled[2], { limit });
  return conciseActivity("", text, { limit });
}

// Words a rewrite may introduce without them appearing in the day's text:
// sentence starters and generic travel vocabulary.
const allowed = new Set([...generic, ...kinds, "same", "above", "out", "up"]);

function vocabulary(text: string) {
  const words = new Set<string>();
  for (const match of tidy(text).matchAll(word)) {
    const value = key(match[0]);
    words.add(value);
    for (const part of value.split(/[-'’.]/)) if (part) words.add(part);
  }
  return words;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// "to Takayama via Nagoya" must never come back as "from Takayama to
// Nagoya": a place the original only travels to cannot become the start.
function reversedRoute(original: string, proposed: string) {
  const text = tidy(original);
  const pattern = new RegExp(
    "(?:\\bfrom\\s+|^|[.;—–]\\s*)(" + name + ")\\s+to\\s+" + name,
    "gu",
  );
  for (const match of tidy(proposed).matchAll(pattern)) {
    const start = escape(match[1]);
    const arrives = new RegExp("\\bto\\s+" + start + "\\b", "iu").test(text);
    const departs =
      new RegExp("\\bfrom\\s+" + start + "\\b", "iu").test(text) ||
      new RegExp("(?:^|[.;:—–]\\s*)" + start + "\\s+to\\b", "iu").test(text);
    if (arrives && !departs) return true;
  }
  return false;
}

/**
 * Checks a proposed rewrite of one day against that day's original text.
 * Returns a reason when it must not be offered: too long, hedged, linked, or
 * naming a place, number or time that the original does not contain.
 */
export function rewriteProblem(original: string, proposed: string) {
  const text = tidy(proposed);
  if (!text) return "empty";
  if (text.length > 150) return "long";
  if (links.test(text)) return "link";
  if (!definite(text)) return "hedged";
  if (reversedRoute(original, text)) return "reversed";
  const known = vocabulary(original);
  for (const match of text.matchAll(word)) {
    const value = key(match[0]);
    const named = /\d/.test(value) || /^\p{Lu}/u.test(match[0]);
    if (!named || !value || allowed.has(value) || known.has(value)) continue;
    const parts = value.split(/[-'’.]/).filter(Boolean);
    if (parts.length && parts.every((p) => known.has(p) || allowed.has(p)))
      continue;
    return "ungrounded";
  }
}
