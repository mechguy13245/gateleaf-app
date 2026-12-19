// A small curated gazetteer of places that trip planners commonly suggest,
// used only to check a provisional outline for obvious location mistakes.
// It is not a complete map and never adds places to a plan. Coordinates are
// approximate town centres, good for "is this on the way?" comparisons only.

export type City = {
  name: string;
  aliases?: string[];
  lat: number;
  lon: number;
  // Islands that need a ferry, and the ports or towns a ferry day starts from.
  ferry?: { gateways: string[]; note: string };
};

export type PlaceKind =
  | "sight"
  | "venue"
  | "market"
  | "area"
  | "destination"
  | "hub";

export type Place = {
  name: string;
  aliases?: string[];
  // Every city the name can refer to (some temples share a name).
  cities: string[];
  kind: PlaceKind;
  // For cafés and shops: the neighbourhoods where the place actually is,
  // and how to describe that location in a correction.
  areas?: string[];
  where?: string;
  // A stair climb or steep walk that needs a caveat for limited walking.
  effort?: { note: string; caveat: RegExp };
};

export const cities: City[] = [
  { name: "Tokyo", lat: 35.68, lon: 139.77 },
  { name: "Yokohama", lat: 35.44, lon: 139.64 },
  { name: "Kamakura", lat: 35.32, lon: 139.55 },
  { name: "Enoshima", lat: 35.3, lon: 139.48 },
  { name: "Hakone", aliases: ["Hakone-Yumoto", "Gora"], lat: 35.23, lon: 139.1 },
  { name: "Odawara", lat: 35.26, lon: 139.16 },
  { name: "Atami", lat: 35.1, lon: 139.07 },
  {
    name: "Kawaguchiko",
    aliases: [
      "Lake Kawaguchi",
      "Kawaguchi-ko",
      "Fujikawaguchiko",
      "Fuji Five Lakes",
      "Fujiyoshida",
    ],
    lat: 35.5,
    lon: 138.76,
  },
  { name: "Nikko", lat: 36.75, lon: 139.6 },
  { name: "Kawagoe", lat: 35.92, lon: 139.49 },
  { name: "Karuizawa", lat: 36.35, lon: 138.6 },
  { name: "Kusatsu", aliases: ["Kusatsu Onsen"], lat: 36.62, lon: 138.6 },
  { name: "Matsumoto", lat: 36.24, lon: 137.97 },
  { name: "Nagano", lat: 36.65, lon: 138.18 },
  { name: "Yudanaka", aliases: ["Shibu Onsen"], lat: 36.74, lon: 138.42 },
  { name: "Takayama", lat: 36.14, lon: 137.25 },
  {
    name: "Shirakawa-go",
    aliases: ["Shirakawago", "Shirakawa go", "Ogimachi"],
    lat: 36.26,
    lon: 136.91,
  },
  { name: "Kanazawa", lat: 36.56, lon: 136.65 },
  {
    name: "Kaga Onsen",
    aliases: ["Yamashiro Onsen", "Yamanaka Onsen", "Awazu Onsen", "Katayamazu Onsen"],
    lat: 36.3,
    lon: 136.36,
  },
  { name: "Toyama", lat: 36.7, lon: 137.21 },
  { name: "Nagoya", lat: 35.17, lon: 136.88 },
  { name: "Tsuruga", lat: 35.65, lon: 136.07 },
  { name: "Hikone", lat: 35.27, lon: 136.26 },
  { name: "Utsunomiya", lat: 36.56, lon: 139.88 },
  { name: "Inuyama", lat: 35.39, lon: 136.94 },
  { name: "Ise", lat: 34.49, lon: 136.71 },
  { name: "Gero", aliases: ["Gero Onsen"], lat: 35.81, lon: 137.24 },
  {
    name: "Kiso Valley",
    aliases: ["Magome", "Tsumago", "Kiso"],
    lat: 35.57,
    lon: 137.6,
  },
  { name: "Kyoto", lat: 35.01, lon: 135.77 },
  { name: "Uji", lat: 34.89, lon: 135.8 },
  { name: "Nara", lat: 34.68, lon: 135.83 },
  { name: "Osaka", lat: 34.69, lon: 135.5 },
  { name: "Kobe", lat: 34.69, lon: 135.2 },
  { name: "Arima Onsen", aliases: ["Arima"], lat: 34.8, lon: 135.25 },
  { name: "Himeji", lat: 34.83, lon: 134.69 },
  {
    name: "Koyasan",
    aliases: ["Mount Koya", "Mt Koya", "Mt. Koya", "Koya-san", "Koya"],
    lat: 34.21,
    lon: 135.59,
  },
  { name: "Wakayama", lat: 34.23, lon: 135.17 },
  { name: "Kinosaki", aliases: ["Kinosaki Onsen"], lat: 35.62, lon: 134.81 },
  { name: "Amanohashidate", lat: 35.57, lon: 135.19 },
  { name: "Okayama", lat: 34.66, lon: 133.92 },
  { name: "Kurashiki", lat: 34.6, lon: 133.77 },
  { name: "Uno", aliases: ["Uno Port", "Tamano"], lat: 34.49, lon: 133.95 },
  {
    name: "Naoshima",
    lat: 34.46,
    lon: 133.99,
    ferry: {
      gateways: ["Uno", "Takamatsu", "Okayama", "Kurashiki", "Teshima"],
      note: "Naoshima is an island reached by ferry from Uno (Okayama) or Takamatsu",
    },
  },
  {
    name: "Teshima",
    lat: 34.49,
    lon: 134.09,
    ferry: {
      gateways: ["Uno", "Takamatsu", "Naoshima", "Okayama"],
      note: "Teshima is an island reached by ferry from Uno, Takamatsu or Naoshima",
    },
  },
  {
    name: "Shodoshima",
    aliases: ["Shodo Island"],
    lat: 34.49,
    lon: 134.24,
    ferry: {
      gateways: ["Takamatsu", "Okayama", "Himeji", "Kobe"],
      note: "Shodoshima is an island reached by ferry from Takamatsu, Okayama or Himeji",
    },
  },
  { name: "Takamatsu", lat: 34.34, lon: 134.05 },
  { name: "Kotohira", lat: 34.19, lon: 133.82 },
  { name: "Matsuyama", lat: 33.84, lon: 132.77 },
  { name: "Onomichi", lat: 34.41, lon: 133.2 },
  { name: "Hiroshima", lat: 34.39, lon: 132.46 },
  {
    name: "Miyajima",
    aliases: ["Itsukushima"],
    lat: 34.3,
    lon: 132.32,
    ferry: {
      gateways: ["Hiroshima", "Iwakuni"],
      note: "Miyajima is an island reached by ferry from Miyajimaguchi or Hiroshima",
    },
  },
  { name: "Iwakuni", lat: 34.17, lon: 132.22 },
  { name: "Fukuoka", aliases: ["Hakata"], lat: 33.59, lon: 130.4 },
  { name: "Dazaifu", lat: 33.52, lon: 130.53 },
  { name: "Nagasaki", lat: 32.75, lon: 129.87 },
  { name: "Beppu", lat: 33.28, lon: 131.49 },
  { name: "Yufuin", aliases: ["Yufu"], lat: 33.27, lon: 131.37 },
  { name: "Kumamoto", lat: 32.8, lon: 130.71 },
  { name: "Kagoshima", lat: 31.6, lon: 130.56 },
  { name: "Sapporo", lat: 43.06, lon: 141.35 },
  { name: "Otaru", lat: 43.19, lon: 141.0 },
  { name: "Noboribetsu", lat: 42.46, lon: 141.17 },
  { name: "Furano", lat: 43.34, lon: 142.38 },
  { name: "Niseko", lat: 42.86, lon: 140.69 },
  { name: "Hakodate", lat: 41.77, lon: 140.73 },
  { name: "Sendai", lat: 38.27, lon: 140.87 },
  { name: "Matsushima", lat: 38.37, lon: 141.06 },
  { name: "Okinawa", aliases: ["Naha"], lat: 26.21, lon: 127.68 },
];

// Realistic return day trips. The list is symmetric when it is read, so
// each pair appears once. Long but common trips (Hiroshima from Osaka or
// Kyoto by Shinkansen) are included; a cross-country hop is not.
const dayTripPairs: Record<string, string[]> = {
  Tokyo: [
    "Yokohama",
    "Kamakura",
    "Enoshima",
    "Hakone",
    "Odawara",
    "Atami",
    "Kawaguchiko",
    "Nikko",
    "Kawagoe",
    "Karuizawa",
  ],
  Yokohama: ["Kamakura", "Enoshima", "Hakone", "Odawara"],
  Kamakura: ["Enoshima"],
  Hakone: ["Odawara", "Atami", "Kawaguchiko"],
  Kyoto: [
    "Nara",
    "Osaka",
    "Uji",
    "Kobe",
    "Himeji",
    "Nagoya",
    "Arima Onsen",
    "Okayama",
    "Amanohashidate",
    "Hiroshima",
    "Ise",
    "Hikone",
  ],
  Osaka: [
    "Nara",
    "Kobe",
    "Himeji",
    "Uji",
    "Koyasan",
    "Wakayama",
    "Arima Onsen",
    "Okayama",
    "Kurashiki",
    "Hiroshima",
    "Ise",
  ],
  Nara: ["Uji"],
  Hikone: ["Nagoya"],
  Kobe: ["Himeji", "Arima Onsen", "Okayama"],
  Himeji: ["Okayama", "Kurashiki"],
  Okayama: [
    "Kurashiki",
    "Naoshima",
    "Teshima",
    "Uno",
    "Takamatsu",
    "Hiroshima",
    "Onomichi",
    "Shodoshima",
    "Kotohira",
  ],
  Kurashiki: ["Naoshima", "Uno", "Onomichi"],
  Takamatsu: ["Naoshima", "Teshima", "Shodoshima", "Kotohira"],
  Naoshima: ["Teshima", "Uno"],
  Hiroshima: ["Miyajima", "Iwakuni", "Onomichi", "Fukuoka"],
  Kanazawa: ["Shirakawa-go", "Toyama", "Takayama", "Kaga Onsen"],
  Takayama: ["Shirakawa-go", "Gero"],
  Nagoya: ["Inuyama", "Ise", "Kiso Valley", "Gero"],
  Matsumoto: ["Kiso Valley", "Nagano"],
  Nagano: ["Yudanaka", "Karuizawa"],
  Fukuoka: ["Dazaifu", "Kumamoto", "Nagasaki", "Beppu", "Yufuin"],
  Beppu: ["Yufuin"],
  Sapporo: ["Otaru", "Noboribetsu", "Furano"],
  Sendai: ["Matsushima"],
};

// Where rail or bus travel to a town normally changes, for towns that
// straight-line geometry misjudges (the Japan Alps, Hokuriku, islands and
// branch lines): Tokyo to Takayama goes via Nagoya or Toyama. A hub here is
// accepted on a travel day to or from that town. Tokyo is deliberately not a
// hub for Hakone: from Kyoto, going through Tokyo doubles back.
export const railHubs: Record<string, string[]> = {
  Takayama: ["Nagoya", "Toyama", "Gero"],
  "Shirakawa-go": ["Kanazawa", "Takayama", "Toyama", "Nagoya"],
  Gero: ["Nagoya", "Takayama"],
  "Kiso Valley": ["Nagoya", "Matsumoto"],
  Matsumoto: ["Nagoya", "Nagano"],
  Kanazawa: ["Toyama", "Nagano", "Nagoya", "Tsuruga"],
  "Kaga Onsen": ["Tsuruga"],
  Toyama: ["Kanazawa", "Nagano", "Takayama"],
  Nagano: ["Matsumoto", "Karuizawa"],
  Yudanaka: ["Nagano"],
  Karuizawa: ["Nagano"],
  Hakone: ["Odawara"],
  Atami: ["Odawara"],
  Kawaguchiko: ["Tokyo"],
  Nikko: ["Tokyo", "Utsunomiya"],
  Koyasan: ["Osaka", "Wakayama"],
  Kinosaki: ["Kyoto", "Osaka", "Himeji"],
  Amanohashidate: ["Kyoto", "Osaka"],
  Ise: ["Nagoya", "Osaka", "Kyoto"],
  Naoshima: ["Okayama", "Uno", "Takamatsu"],
  Teshima: ["Okayama", "Uno", "Takamatsu"],
  Shodoshima: ["Takamatsu", "Okayama"],
  Uno: ["Okayama"],
  Kurashiki: ["Okayama"],
  Kotohira: ["Takamatsu", "Okayama"],
  Onomichi: ["Okayama", "Hiroshima"],
  Miyajima: ["Hiroshima"],
  Iwakuni: ["Hiroshima"],
  Dazaifu: ["Fukuoka"],
  Yufuin: ["Fukuoka", "Beppu"],
  Beppu: ["Fukuoka"],
  Otaru: ["Sapporo"],
  Noboribetsu: ["Sapporo"],
  Furano: ["Sapporo"],
  Niseko: ["Sapporo"],
  Matsushima: ["Sendai"],
};

export const dayTrips = new Map<string, Set<string>>();
for (const [from, list] of Object.entries(dayTripPairs))
  for (const to of list) {
    for (const [a, b] of [
      [from, to],
      [to, from],
    ]) {
      if (!dayTrips.has(a)) dayTrips.set(a, new Set());
      dayTrips.get(a)!.add(b);
    }
  }

const stairs = (note: string, caveat: RegExp) => ({ note, caveat });
const alsoIn: Record<string, string> = {
  Higashiyama: "Kanazawa",
  Teramachi: "Kanazawa",
  Fushimi: "Nagoya",
  Okazaki: "Nagoya",
  Gion: "Fukuoka",
};

export const places: Place[] = [
  // Tokyo neighbourhoods
  ...(
    [
      ["Shinjuku"],
      ["Shibuya"],
      ["Harajuku"],
      ["Omotesando", "Jingumae"],
      ["Aoyama", "Minami-Aoyama", "Kita-Aoyama"],
      ["Ginza"],
      ["Asakusa"],
      ["Ueno"],
      ["Yanaka", "Yanesen", "Yanaka Ginza", "Sendagi", "Nezu"],
      ["Akihabara", "Akiba"],
      ["Ikebukuro"],
      ["Shimokitazawa", "Shimokita"],
      ["Nakameguro", "Naka-Meguro"],
      ["Daikanyama"],
      ["Ebisu"],
      ["Roppongi", "Azabudai"],
      ["Azabu-Juban", "Azabu Juban"],
      ["Odaiba"],
      ["Tsukiji"],
      ["Toyosu"],
      ["Nihonbashi"],
      ["Marunouchi"],
      ["Yurakucho"],
      ["Kagurazaka"],
      ["Koenji"],
      ["Kichijoji"],
      ["Kiyosumi-Shirakawa", "Kiyosumi Shirakawa", "Kiyosumi"],
      ["Sangenjaya"],
      ["Jiyugaoka"],
      ["Nakano"],
      ["Mitaka"],
      ["Ryogoku"],
      ["Kuramae"],
      ["Oshiage"],
      ["Jimbocho", "Jinbocho"],
      ["Tomigaya"],
      // Wards that plans often name.
      ["Chiyoda"],
      ["Bunkyo"],
      ["Taito"],
      ["Sumida"],
      ["Setagaya"],
      ["Meguro"],
      ["Shinagawa"],
      ["Suginami"],
      ["Toshima"],
      ["Nerima"],
      ["Katsushika", "Shibamata"],
      ["Edogawa"],
      ["Itabashi"],
    ] as string[][]
  ).map(
    ([name, ...aliases]): Place => ({
      name,
      aliases,
      cities: ["Tokyo"],
      kind: "area",
    }),
  ),
  // Tokyo sights and venues
  { name: "Senso-ji", aliases: ["Sensoji", "Asakusa Kannon"], cities: ["Tokyo"], kind: "sight" },
  { name: "Nakamise", cities: ["Tokyo"], kind: "sight" },
  { name: "Meiji Shrine", aliases: ["Meiji Jingu", "Meiji-jingu"], cities: ["Tokyo"], kind: "sight" },
  { name: "Yoyogi Park", cities: ["Tokyo"], kind: "sight" },
  { name: "Takeshita Street", aliases: ["Takeshita-dori"], cities: ["Tokyo"], kind: "sight" },
  { name: "Shibuya Crossing", aliases: ["Scramble Crossing"], cities: ["Tokyo"], kind: "sight" },
  { name: "Shibuya Sky", cities: ["Tokyo"], kind: "sight" },
  { name: "Tokyo Skytree", aliases: ["Skytree"], cities: ["Tokyo"], kind: "sight" },
  { name: "Tokyo Tower", cities: ["Tokyo"], kind: "sight" },
  { name: "teamLab Planets", cities: ["Tokyo"], kind: "sight" },
  { name: "teamLab Borderless", cities: ["Tokyo"], kind: "sight" },
  { name: "Tsukiji Outer Market", aliases: ["Tsukiji Market"], cities: ["Tokyo"], kind: "market" },
  { name: "Toyosu Market", cities: ["Tokyo"], kind: "market" },
  { name: "Ueno Park", cities: ["Tokyo"], kind: "sight" },
  { name: "Tokyo National Museum", cities: ["Tokyo"], kind: "sight" },
  { name: "Ameyoko", aliases: ["Ameya-Yokocho"], cities: ["Tokyo"], kind: "market" },
  { name: "Imperial Palace East Gardens", aliases: ["East Gardens"], cities: ["Tokyo"], kind: "sight" },
  { name: "Shinjuku Gyoen", cities: ["Tokyo"], kind: "sight" },
  { name: "Ghibli Museum", cities: ["Tokyo"], kind: "sight" },
  { name: "Inokashira Park", cities: ["Tokyo"], kind: "sight" },
  { name: "Nakano Broadway", cities: ["Tokyo"], kind: "sight" },
  { name: "Mori Art Museum", cities: ["Tokyo"], kind: "sight" },
  { name: "Nezu Museum", cities: ["Tokyo"], kind: "sight" },
  { name: "Golden Gai", cities: ["Tokyo"], kind: "sight" },
  { name: "Omoide Yokocho", cities: ["Tokyo"], kind: "sight" },
  { name: "Rikugien", cities: ["Tokyo"], kind: "sight" },
  { name: "Hamarikyu", aliases: ["Hama-rikyu"], cities: ["Tokyo"], kind: "sight" },
  { name: "Gotokuji", aliases: ["Gotoku-ji"], cities: ["Tokyo"], kind: "sight" },
  {
    name: "Mount Takao",
    aliases: ["Mt Takao", "Mt. Takao", "Takaosan", "Takao-san"],
    cities: ["Tokyo"],
    kind: "sight",
    effort: stairs(
      "Mount Takao is a hill walk with steep sections",
      /cable car|chairlift|lift|short|skip/i,
    ),
  },
  {
    name: "Koffee Mameya",
    cities: ["Tokyo"],
    kind: "venue",
    areas: ["Omotesando", "Aoyama", "Harajuku", "Kiyosumi-Shirakawa"],
    where: "Omotesando (its Kakeru shop is in Kiyosumi-Shirakawa)",
  },
  { name: "Bear Pond Espresso", cities: ["Tokyo"], kind: "venue", areas: ["Shimokitazawa"], where: "Shimokitazawa" },
  { name: "Onibus Coffee", cities: ["Tokyo"], kind: "venue", areas: ["Nakameguro"], where: "Nakameguro" },
  { name: "Glitch Coffee", cities: ["Tokyo"], kind: "venue", areas: ["Jimbocho", "Ginza"], where: "Jimbocho" },
  { name: "About Life Coffee", cities: ["Tokyo"], kind: "venue", areas: ["Shibuya"], where: "Shibuya" },
  { name: "Tokyo Station", cities: ["Tokyo"], kind: "hub" },
  { name: "Shinjuku Station", cities: ["Tokyo"], kind: "hub" },
  { name: "Narita", aliases: ["Narita Airport"], cities: ["Tokyo"], kind: "hub" },
  { name: "Haneda", aliases: ["Haneda Airport"], cities: ["Tokyo"], kind: "hub" },

  // Kyoto neighbourhoods
  ...(
    [
      ["Gion", "Hanamikoji"],
      ["Higashiyama"],
      ["Pontocho"],
      ["Kawaramachi"],
      ["Arashiyama", "Sagano"],
      ["Fushimi"],
      ["Okazaki"],
      ["Nijo-dori", "Nijo dori", "Nijo Street"],
      ["Teramachi"],
      ["Karasuma"],
      ["Demachiyanagi"],
      ["Ohara"],
      ["Kurama"],
      ["Kibune", "Kifune"],
      ["Nishijin"],
      ["Kiyamachi"],
      ["Sannenzaka", "Sanneizaka", "Ninenzaka"],
      ["Nakagyo", "Nakagyo-ku"],
      ["Shimogyo", "Shimogyo-ku"],
      ["Kamigyo", "Kamigyo-ku"],
      ["Sakyo", "Sakyo-ku"],
      ["Ukyo", "Ukyo-ku"],
      ["Yamashina"],
    ] as string[][]
  ).map(
    ([name, ...aliases]): Place => ({
      name,
      aliases,
      // Kanazawa also has Higashiyama and Teramachi districts; Nagoya has
      // Fushimi and the city of Okazaki; Fukuoka has a Gion near Hakata.
      cities: alsoIn[name] ? ["Kyoto", alsoIn[name]] : ["Kyoto"],
      kind: name === "Arashiyama" || name === "Ohara" ? "destination" : "area",
    }),
  ),
  {
    name: "Fushimi Inari",
    aliases: ["Fushimi Inari Taisha", "Fushimi Inari Shrine", "Inari Shrine"],
    cities: ["Kyoto"],
    kind: "sight",
    effort: stairs(
      "Fushimi Inari's full walk climbs thousands of stone steps up Mount Inari",
      /lower|first (?:few |stretch of )?(?:torii|gates)|main (?:shrine|hall|gate)|entrance|near the (?:station|base)|base of|short (?:section|loop|stretch|walk)|only the|skip the (?:climb|hike|summit|upper)|not the (?:full|whole)|without (?:the )?climb/i,
    ),
  },
  {
    name: "Kiyomizu-dera",
    aliases: ["Kiyomizudera", "Kiyomizu Temple"],
    cities: ["Kyoto"],
    kind: "sight",
    effort: stairs(
      "Kiyomizu-dera sits at the top of steep, crowded lanes with steps",
      /taxi|drop[- ]?off|by car|slow|short|gentle pace|rest/i,
    ),
  },
  { name: "Kinkaku-ji", aliases: ["Kinkakuji", "Golden Pavilion"], cities: ["Kyoto"], kind: "sight" },
  { name: "Ginkaku-ji", aliases: ["Ginkakuji", "Silver Pavilion"], cities: ["Kyoto"], kind: "sight" },
  {
    name: "Philosopher's Path",
    aliases: ["Philosophers Path", "Philosopher's Walk", "Philosophers Walk", "Tetsugaku no Michi"],
    cities: ["Kyoto"],
    kind: "sight",
  },
  { name: "Nanzen-ji", aliases: ["Nanzenji"], cities: ["Kyoto"], kind: "sight" },
  { name: "Eikan-do", aliases: ["Eikando"], cities: ["Kyoto"], kind: "sight" },
  { name: "Ryoan-ji", aliases: ["Ryoanji"], cities: ["Kyoto"], kind: "sight" },
  { name: "Tenryu-ji", aliases: ["Tenryuji"], cities: ["Kyoto"], kind: "sight" },
  {
    name: "Arashiyama Bamboo Grove",
    aliases: ["Arashiyama Bamboo Forest", "Sagano Bamboo Forest", "Sagano Bamboo Grove"],
    cities: ["Kyoto"],
    kind: "sight",
  },
  { name: "Okochi Sanso", cities: ["Kyoto"], kind: "sight" },
  { name: "Togetsukyo", aliases: ["Togetsukyo Bridge"], cities: ["Kyoto"], kind: "sight" },
  {
    name: "Iwatayama Monkey Park",
    aliases: ["Monkey Park Iwatayama", "Arashiyama Monkey Park"],
    cities: ["Kyoto"],
    kind: "sight",
    effort: stairs("The monkey park is a steep 20-minute climb", /skip|instead/i),
  },
  { name: "Jojakko-ji", aliases: ["Jojakkoji"], cities: ["Kyoto"], kind: "sight" },
  { name: "Yasaka Shrine", aliases: ["Yasaka Jinja"], cities: ["Kyoto"], kind: "sight" },
  { name: "Maruyama Park", cities: ["Kyoto"], kind: "sight" },
  { name: "Kodai-ji", aliases: ["Kodaiji"], cities: ["Kyoto"], kind: "sight" },
  { name: "Sanjusangen-do", aliases: ["Sanjusangendo"], cities: ["Kyoto"], kind: "sight" },
  { name: "Tofuku-ji", aliases: ["Tofukuji"], cities: ["Kyoto"], kind: "sight" },
  { name: "Nijo Castle", aliases: ["Nijo-jo", "Nijojo"], cities: ["Kyoto"], kind: "sight" },
  { name: "Kyoto Imperial Palace", cities: ["Kyoto"], kind: "sight" },
  { name: "Nishiki Market", aliases: ["Nishiki"], cities: ["Kyoto"], kind: "market" },
  { name: "To-ji", aliases: ["Toji Temple"], cities: ["Kyoto"], kind: "sight" },
  { name: "Daitoku-ji", aliases: ["Daitokuji"], cities: ["Kyoto"], kind: "sight" },
  {
    name: "Kurama-dera",
    aliases: ["Kuramadera"],
    cities: ["Kyoto"],
    kind: "sight",
    effort: stairs(
      "Kurama-dera is reached by steep paths and steps",
      /cable car|short|skip/i,
    ),
  },
  { name: "Kibune Shrine", aliases: ["Kifune Shrine"], cities: ["Kyoto"], kind: "sight" },
  { name: "Sanzen-in", aliases: ["Sanzenin"], cities: ["Kyoto"], kind: "sight" },
  { name: "Shimogamo Shrine", cities: ["Kyoto"], kind: "sight" },
  { name: "Heian Shrine", cities: ["Kyoto"], kind: "sight" },
  {
    name: "Cafe Bibliotic Hello",
    aliases: ["Bibliotic Hello", "Café Bibliotic Hello"],
    cities: ["Kyoto"],
    kind: "venue",
    areas: ["Nijo-dori", "Teramachi", "Karasuma", "Kawaramachi"],
    where: "on Nijo-dori in central Kyoto",
  },
  { name: "Kitano Tenmangu", aliases: ["Kitano Tenman-gu"], cities: ["Kyoto"], kind: "sight" },
  // Gion's Shirakawa canal, or Tokyo's Kiyosumi-Shirakawa; never Shirakawa-go.
  { name: "Shirakawa", aliases: ["Shirakawa Canal", "Shirakawa-minami-dori"], cities: ["Kyoto", "Tokyo"], kind: "area" },
  { name: "Kyoto Station", cities: ["Kyoto"], kind: "hub" },

  // Osaka
  ...(
    [
      ["Namba"],
      ["Dotonbori"],
      ["Shinsaibashi"],
      ["Amerikamura", "Amemura"],
      ["Umeda"],
      ["Shinsekai"],
      ["Tennoji"],
      ["Nakazakicho"],
      ["Tenma", "Tenjinbashisuji", "Tenjinbashi-suji"],
      ["Nakanoshima"],
      ["Horie"],
      ["Tsuruhashi"],
      ["Den Den Town", "Nipponbashi", "Nippombashi"],
    ] as string[][]
  ).map(
    ([name, ...aliases]): Place => ({
      name,
      aliases,
      cities: ["Osaka"],
      kind: "area",
    }),
  ),
  { name: "Osaka Castle", cities: ["Osaka"], kind: "sight" },
  { name: "Kuromon Market", aliases: ["Kuromon Ichiba", "Kuromon"], cities: ["Osaka"], kind: "market" },
  { name: "Tsutenkaku", cities: ["Osaka"], kind: "sight" },
  { name: "Umeda Sky Building", cities: ["Osaka"], kind: "sight" },
  { name: "Universal Studios Japan", aliases: ["USJ", "Universal Studios"], cities: ["Osaka"], kind: "sight" },
  { name: "Kaiyukan", aliases: ["Osaka Aquarium"], cities: ["Osaka"], kind: "sight" },
  { name: "Shitenno-ji", aliases: ["Shitennoji"], cities: ["Osaka"], kind: "sight" },
  { name: "Sumiyoshi Taisha", cities: ["Osaka"], kind: "sight" },
  { name: "Hozen-ji", aliases: ["Hozenji", "Hozenji Yokocho"], cities: ["Osaka"], kind: "sight" },
  { name: "Abeno Harukas", cities: ["Osaka"], kind: "sight" },
  { name: "Kansai Airport", aliases: ["Kansai International Airport", "KIX"], cities: ["Osaka"], kind: "hub" },

  // Nara and Uji
  { name: "Todai-ji", aliases: ["Todaiji", "Daibutsuden"], cities: ["Nara"], kind: "sight" },
  // Nagasaki has its own Kofuku-ji.
  { name: "Kofuku-ji", aliases: ["Kofukuji"], cities: ["Nara", "Nagasaki"], kind: "sight" },
  { name: "Kasuga Taisha", aliases: ["Kasuga Grand Shrine", "Kasuga Shrine"], cities: ["Nara"], kind: "sight" },
  { name: "Nara Park", aliases: ["Nara Deer Park"], cities: ["Nara"], kind: "destination" },
  { name: "Naramachi", cities: ["Nara"], kind: "area" },
  { name: "Isuien", aliases: ["Isui-en"], cities: ["Nara"], kind: "sight" },
  { name: "Horyu-ji", aliases: ["Horyuji"], cities: ["Nara"], kind: "sight" },
  { name: "Great Buddha", aliases: ["Daibutsu"], cities: ["Nara", "Kamakura"], kind: "sight" },
  { name: "Byodo-in", aliases: ["Byodoin"], cities: ["Uji"], kind: "sight" },

  // Kansai beyond Kyoto, Osaka and Nara
  { name: "Himeji Castle", cities: ["Himeji"], kind: "sight" },
  { name: "Kitano Ijinkan", aliases: ["Kitano-cho", "Kitanocho"], cities: ["Kobe"], kind: "area" },
  { name: "Nankinmachi", cities: ["Kobe"], kind: "area" },
  { name: "Okunoin", aliases: ["Okuno-in"], cities: ["Koyasan"], kind: "sight" },

  // Setouchi and Chugoku
  { name: "Chichu Art Museum", aliases: ["Chichu"], cities: ["Naoshima"], kind: "sight" },
  { name: "Benesse House", cities: ["Naoshima"], kind: "sight" },
  { name: "Lee Ufan Museum", cities: ["Naoshima"], kind: "sight" },
  { name: "Art House Project", cities: ["Naoshima"], kind: "sight" },
  { name: "Teshima Art Museum", cities: ["Teshima"], kind: "sight" },
  { name: "Korakuen", aliases: ["Koraku-en"], cities: ["Okayama"], kind: "sight" },
  { name: "Bikan Historical Quarter", aliases: ["Bikan"], cities: ["Kurashiki"], kind: "area" },
  { name: "Ohara Museum of Art", aliases: ["Ohara Museum"], cities: ["Kurashiki"], kind: "sight" },
  { name: "Ritsurin Garden", aliases: ["Ritsurin"], cities: ["Takamatsu"], kind: "sight" },
  {
    name: "Kotohira-gu",
    aliases: ["Kotohiragu", "Konpira", "Konpira-san", "Kompira"],
    cities: ["Kotohira"],
    kind: "sight",
    effort: stairs(
      "Kotohira-gu is reached by about 785 stone steps",
      /palanquin|skip|lower|first/i,
    ),
  },
  { name: "Peace Memorial Park", aliases: ["Hiroshima Peace Memorial", "Peace Memorial Museum"], cities: ["Hiroshima"], kind: "sight" },
  { name: "Atomic Bomb Dome", aliases: ["A-Bomb Dome", "Genbaku Dome"], cities: ["Hiroshima"], kind: "sight" },
  { name: "Shukkei-en", aliases: ["Shukkeien"], cities: ["Hiroshima"], kind: "sight" },
  { name: "Hiroshima Castle", cities: ["Hiroshima"], kind: "sight" },
  { name: "Itsukushima Shrine", aliases: ["Floating Torii"], cities: ["Miyajima"], kind: "sight" },
  {
    name: "Mount Misen",
    aliases: ["Mt Misen", "Mt. Misen", "Misen"],
    cities: ["Miyajima"],
    kind: "sight",
    effort: stairs("Mount Misen's summit trail is steep", /ropeway|skip/i),
  },
  { name: "Kintaikyo", aliases: ["Kintai Bridge", "Kintaikyo Bridge"], cities: ["Iwakuni"], kind: "sight" },

  // Central Japan
  { name: "Kenroku-en", aliases: ["Kenrokuen"], cities: ["Kanazawa"], kind: "sight" },
  {
    name: "Higashi Chaya",
    aliases: ["Higashi Chaya District", "Higashi Chayagai", "Higashi-Chaya"],
    cities: ["Kanazawa"],
    kind: "area",
  },
  { name: "Nishi Chaya", aliases: ["Nishi-Chaya"], cities: ["Kanazawa"], kind: "area" },
  { name: "Kazuemachi", aliases: ["Kazue-machi"], cities: ["Kanazawa"], kind: "area" },
  { name: "Omicho Market", aliases: ["Omi-cho Market", "Omicho"], cities: ["Kanazawa"], kind: "market" },
  { name: "21st Century Museum", cities: ["Kanazawa"], kind: "sight" },
  { name: "Nagamachi", cities: ["Kanazawa"], kind: "area" },
  { name: "Kanazawa Castle", cities: ["Kanazawa"], kind: "sight" },
  { name: "D.T. Suzuki Museum", aliases: ["DT Suzuki Museum"], cities: ["Kanazawa"], kind: "sight" },
  { name: "Myoryu-ji", aliases: ["Ninja Temple"], cities: ["Kanazawa"], kind: "sight" },
  { name: "Sanmachi Suji", aliases: ["Sanmachi"], cities: ["Takayama"], kind: "area" },
  { name: "Takayama Jinya", cities: ["Takayama"], kind: "sight" },
  { name: "Miyagawa Morning Market", aliases: ["Miyagawa Market"], cities: ["Takayama"], kind: "market" },
  { name: "Hida Folk Village", aliases: ["Hida no Sato"], cities: ["Takayama"], kind: "sight" },
  { name: "Matsumoto Castle", cities: ["Matsumoto"], kind: "sight" },
  { name: "Zenko-ji", aliases: ["Zenkoji"], cities: ["Nagano"], kind: "sight" },
  {
    name: "Jigokudani Monkey Park",
    aliases: ["Jigokudani", "Snow Monkey Park", "Snow Monkeys"],
    cities: ["Yudanaka"],
    kind: "sight",
    effort: stairs("The snow monkey park is a 1.6 km forest walk each way", /skip|short/i),
  },
  { name: "Nagoya Castle", cities: ["Nagoya"], kind: "sight" },
  { name: "Atsuta Shrine", cities: ["Nagoya"], kind: "sight" },
  { name: "Ise Grand Shrine", aliases: ["Ise Jingu", "Naiku", "Geku"], cities: ["Ise"], kind: "sight" },
  { name: "Inuyama Castle", cities: ["Inuyama"], kind: "sight" },

  // Around Tokyo
  { name: "Hakone Open-Air Museum", aliases: ["Open-Air Museum"], cities: ["Hakone"], kind: "sight" },
  { name: "Owakudani", cities: ["Hakone"], kind: "sight" },
  { name: "Lake Ashi", aliases: ["Ashinoko"], cities: ["Hakone"], kind: "sight" },
  { name: "Hakone Shrine", cities: ["Hakone"], kind: "sight" },
  { name: "Toshogu", aliases: ["Tosho-gu", "Nikko Toshogu"], cities: ["Nikko"], kind: "sight" },
  { name: "Kegon Falls", cities: ["Nikko"], kind: "sight" },
  { name: "Lake Chuzenji", aliases: ["Chuzenji"], cities: ["Nikko"], kind: "sight" },
  { name: "Kotoku-in", aliases: ["Kotokuin", "Kamakura Daibutsu"], cities: ["Kamakura"], kind: "sight" },
  { name: "Hase-dera", aliases: ["Hasedera"], cities: ["Kamakura"], kind: "sight" },
  { name: "Tsurugaoka Hachimangu", cities: ["Kamakura"], kind: "sight" },
  { name: "Hokoku-ji", aliases: ["Hokokuji"], cities: ["Kamakura"], kind: "sight" },
  {
    name: "Chureito Pagoda",
    aliases: ["Chureito", "Arakurayama Sengen Park"],
    cities: ["Kawaguchiko"],
    kind: "sight",
    effort: stairs(
      "Chureito Pagoda is reached by about 400 steps",
      /skip|from below|instead|base|slope road/i,
    ),
  },
  { name: "Oishi Park", cities: ["Kawaguchiko"], kind: "sight" },
  { name: "Minato Mirai", cities: ["Yokohama"], kind: "area" },
  { name: "Sankeien", aliases: ["Sankei-en"], cities: ["Yokohama"], kind: "sight" },
  { name: "Yokohama Chinatown", cities: ["Yokohama"], kind: "area" },

  // Kyushu and Hokkaido
  { name: "Dazaifu Tenmangu", cities: ["Dazaifu"], kind: "sight" },
  { name: "Nakasu", cities: ["Fukuoka"], kind: "area" },
  { name: "Ohori Park", cities: ["Fukuoka"], kind: "sight" },
  { name: "Canal City", cities: ["Fukuoka"], kind: "sight" },
  { name: "Glover Garden", cities: ["Nagasaki"], kind: "sight" },
  { name: "Dejima", cities: ["Nagasaki"], kind: "sight" },
  { name: "Gunkanjima", aliases: ["Battleship Island", "Hashima"], cities: ["Nagasaki"], kind: "sight" },
  { name: "Kumamoto Castle", cities: ["Kumamoto"], kind: "sight" },
  { name: "Odori Park", cities: ["Sapporo"], kind: "sight" },
  { name: "Susukino", cities: ["Sapporo"], kind: "area" },
  { name: "Nijo Market", cities: ["Sapporo"], kind: "market" },
  { name: "Otaru Canal", cities: ["Otaru"], kind: "sight" },
  { name: "Goryokaku", cities: ["Hakodate"], kind: "sight" },
];

// Food and phrases that contain a city name without being a visit there:
// "Kobe beef" in Tokyo or "Hiroshima-style okonomiyaki" in Osaka.
export const cityPhrases =
  /\b(?:kobe beef|hakata ramen|uji matcha|uji tea|kyoto[- ]style|osaka[- ]style|hiroshima[- ]style|nagoya[- ]style|tokyo[- ]style|kyoto[- ]inspired|sapporo beer|nagasaki champon|kanazawa gold leaf|okinawa[- ]style)\b/gi;

export function cityByName(name: string) {
  const key = name.trim().toLowerCase();
  return cities.find(
    (city) =>
      city.name.toLowerCase() === key ||
      city.aliases?.some((alias) => alias.toLowerCase() === key),
  );
}

// Straight-line distance in kilometres; enough to notice a route doubling back.
export function distanceKm(a: City, b: City) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}
