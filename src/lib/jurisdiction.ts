// Which Japanese mission in India handles a tourist visa, by the state or
// union territory where the applicant lives. Gateleaf's paperwork checklist
// follows the VFS Global New Delhi list, so it applies only to the Embassy's
// jurisdiction. Everyone else is pointed to their own mission and VFS centre.
//
// Sources, checked 19–20 December 2026. The mission websites returned HTTP 403
// to our network on those days, so the Internet Archive copies of the official
// pages were read (copy dates in brackets). VFS Global pages were read live.
// - Embassy of Japan in India, "インドにおける日本国大使館・総領事館の管轄区域"
//   (jurisdiction of the Embassy and Consulates-General of Japan in India),
//   https://www.in.emb-japan.go.jp/files/100711235.pdf, linked as
//   「管轄区域のご案内」 from https://www.in.emb-japan.go.jp/itpr_ja/Consular_info.html
//   [PDF 10 Oct 2024 and 6 Aug 2025; page 21 May 2026]. The Embassy covers
//   India except the four consulates' areas, which it lists as below.
// - Kolkata, About Us §5 "Jurisdiction": West Bengal, Jharkhand, Bihar, Odisha.
//   https://www.kolkata.in.emb-japan.go.jp/itpr_en/about_us.html [9 Jun 2026].
//   VFS Kolkata "Documents Required" repeats the same four states (live).
// - Chennai, Visa §7: Tamil Nadu, Andhra Pradesh, Telangana, Kerala, Puducherry.
//   https://www.chennai.in.emb-japan.go.jp/itpr_en/japanese_visa_for_indian.html
//   [15 Sep 2025, page dated 11 Mar 2025].
// - Bengaluru, "Area of jurisdiction": Karnataka.
//   https://www.bengaluru.in.emb-japan.go.jp/itpr_en/20180109_1.html [22 Oct 2026].
// - Mumbai, Visa §7(b): Gujarat, Madhya Pradesh, Chhattisgarh, Maharashtra, Goa,
//   U.T. of Daman, Diu, Dadra and Nagar Haveli.
//   https://www.mumbai.in.emb-japan.go.jp/itpr_en/visa_information.html [16 Jun 2025].
// - VFS Global Japan in India centre groups (live): New Delhi with drop-off
//   offices in Gurugram, Chandigarh, Lucknow and Guwahati; Mumbai, Pune,
//   Ahmedabad and Goa; Chennai, Hyderabad, Puducherry and Cochin.
//
// Recheck these pages before changing this list. A state marked "check" would
// show the official links instead of a routing answer; none needs it today.

export const jurisdictionCheckedOn = "2026-12-20";

export type OfficeId =
  "new-delhi" | "mumbai" | "chennai" | "bengaluru" | "kolkata";

export type Office = {
  id: OfficeId;
  mission: string;
  city: string;
  // VFS Global centres named on VFS's own page for this office. Where VFS
  // didn't list a group, only the main city is named.
  centres: string[];
  missionUrl: string;
  vfsUrl: string;
};

export const offices: Record<OfficeId, Office> = {
  "new-delhi": {
    id: "new-delhi",
    mission: "Embassy of Japan in India, New Delhi",
    city: "New Delhi",
    centres: ["New Delhi", "Gurugram", "Chandigarh", "Lucknow", "Guwahati"],
    missionUrl: "https://www.in.emb-japan.go.jp/itpr_en/Visa.html",
    vfsUrl: "https://visa.vfsglobal.com/ind/en/jpn/delhi",
  },
  mumbai: {
    id: "mumbai",
    mission: "Consulate-General of Japan in Mumbai",
    city: "Mumbai",
    centres: ["Mumbai", "Pune", "Ahmedabad", "Goa"],
    missionUrl:
      "https://www.mumbai.in.emb-japan.go.jp/itpr_en/visa_information.html",
    vfsUrl: "https://visa.vfsglobal.com/ind/en/jpn/mumbai",
  },
  chennai: {
    id: "chennai",
    mission: "Consulate-General of Japan in Chennai",
    city: "Chennai",
    centres: ["Chennai", "Hyderabad", "Puducherry", "Cochin"],
    missionUrl:
      "https://www.chennai.in.emb-japan.go.jp/itpr_en/japanese_visa_for_indian.html",
    vfsUrl: "https://visa.vfsglobal.com/ind/en/jpn/chennai",
  },
  bengaluru: {
    id: "bengaluru",
    mission: "Consulate-General of Japan in Bengaluru",
    city: "Bengaluru",
    centres: ["Bengaluru"],
    missionUrl:
      "https://www.bengaluru.in.emb-japan.go.jp/itpr_en/20180109_2.html",
    vfsUrl: "https://visa.vfsglobal.com/ind/en/jpn/bengaluru",
  },
  kolkata: {
    id: "kolkata",
    mission: "Consulate-General of Japan in Kolkata",
    city: "Kolkata",
    centres: ["Kolkata"],
    missionUrl:
      "https://www.kolkata.in.emb-japan.go.jp/itpr_en/information.html",
    vfsUrl: "https://visa.vfsglobal.com/ind/en/jpn/kolkata",
  },
};

// The official notice of every mission's area, for people who want to check.
export const jurisdictionSource =
  "https://www.in.emb-japan.go.jp/files/100711235.pdf";
// Japanese missions worldwide, for applicants who live outside India.
export const missionsAbroad =
  "https://www.mofa.go.jp/about/emb_cons/mofaserv.html";

export type Region = {
  // Stable storage key. Never shown.
  code: string;
  name: string;
  kind: "State" | "Union territory";
  // "check" means the official pages didn't settle it: show the links instead.
  office: OfficeId | "check";
  // Other names people type, e.g. older spellings or abbreviations.
  aliases?: string[];
};

const state = (
  code: string,
  name: string,
  office: Region["office"],
  aliases?: string[],
): Region => ({ code, name, kind: "State", office, aliases });
const territory = (
  code: string,
  name: string,
  office: Region["office"],
  aliases?: string[],
): Region => ({ code, name, kind: "Union territory", office, aliases });

// All 28 states and 8 union territories, alphabetical.
export const regions: Region[] = [
  territory("andaman-nicobar", "Andaman and Nicobar Islands", "new-delhi", [
    "Andaman",
    "Nicobar",
    "Port Blair",
  ]),
  state("andhra-pradesh", "Andhra Pradesh", "chennai", ["AP"]),
  state("arunachal-pradesh", "Arunachal Pradesh", "new-delhi"),
  state("assam", "Assam", "new-delhi", ["Guwahati"]),
  state("bihar", "Bihar", "kolkata", ["Patna"]),
  territory("chandigarh", "Chandigarh", "new-delhi"),
  state("chhattisgarh", "Chhattisgarh", "mumbai", ["Raipur"]),
  territory(
    "dadra-nagar-haveli-daman-diu",
    "Dadra and Nagar Haveli and Daman and Diu",
    "mumbai",
    ["Daman", "Diu", "Silvassa", "DNH"],
  ),
  territory("delhi", "Delhi", "new-delhi", [
    "New Delhi",
    "NCT of Delhi",
    "Delhi NCR",
  ]),
  state("goa", "Goa", "mumbai"),
  state("gujarat", "Gujarat", "mumbai", ["Ahmedabad"]),
  state("haryana", "Haryana", "new-delhi", [
    "Gurugram",
    "Gurgaon",
    "Faridabad",
  ]),
  state("himachal-pradesh", "Himachal Pradesh", "new-delhi", ["HP", "Shimla"]),
  territory("jammu-kashmir", "Jammu and Kashmir", "new-delhi", [
    "J&K",
    "Jammu",
    "Kashmir",
    "Srinagar",
  ]),
  state("jharkhand", "Jharkhand", "kolkata", ["Ranchi"]),
  state("karnataka", "Karnataka", "bengaluru", ["Bangalore", "Bengaluru"]),
  state("kerala", "Kerala", "chennai", ["Kochi", "Cochin"]),
  territory("ladakh", "Ladakh", "new-delhi", ["Leh"]),
  territory("lakshadweep", "Lakshadweep", "new-delhi"),
  state("madhya-pradesh", "Madhya Pradesh", "mumbai", [
    "MP",
    "Bhopal",
    "Indore",
  ]),
  state("maharashtra", "Maharashtra", "mumbai", ["Mumbai", "Pune", "Bombay"]),
  state("manipur", "Manipur", "new-delhi"),
  state("meghalaya", "Meghalaya", "new-delhi", ["Shillong"]),
  state("mizoram", "Mizoram", "new-delhi"),
  state("nagaland", "Nagaland", "new-delhi"),
  state("odisha", "Odisha", "kolkata", ["Orissa", "Bhubaneswar"]),
  territory("puducherry", "Puducherry", "chennai", ["Pondicherry"]),
  state("punjab", "Punjab", "new-delhi", ["Amritsar", "Ludhiana"]),
  state("rajasthan", "Rajasthan", "new-delhi", ["Jaipur"]),
  state("sikkim", "Sikkim", "new-delhi", ["Gangtok"]),
  state("tamil-nadu", "Tamil Nadu", "chennai", ["TN", "Chennai", "Madras"]),
  state("telangana", "Telangana", "chennai", ["Hyderabad"]),
  state("tripura", "Tripura", "new-delhi"),
  state("uttar-pradesh", "Uttar Pradesh", "new-delhi", [
    "UP",
    "Lucknow",
    "Noida",
    "Ghaziabad",
  ]),
  state("uttarakhand", "Uttarakhand", "new-delhi", ["Uttaranchal", "Dehradun"]),
  state("west-bengal", "West Bengal", "kolkata", ["WB", "Kolkata", "Calcutta"]),
];

// Someone filing from another country. Not a region of India.
export const outsideIndia = "outside-india";

export function regionFor(code?: string) {
  return regions.find((r) => r.code === code);
}

export function officeFor(code?: string) {
  const office = regionFor(code)?.office;
  return office && office !== "check" ? offices[office] : undefined;
}

// The only office whose list Gateleaf's checklist follows.
export function supportedResidence(code?: string) {
  return regionFor(code)?.office === "new-delhi";
}

const fold = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

// Search names and common alternatives. Matches at the start of the name rank
// first, so "pun" offers Punjab before Maharashtra (which lists Pune).
export function searchRegions(query: string) {
  const q = fold(query);
  if (!q) return regions;
  const score = (r: Region) => {
    const names = [r.name, ...(r.aliases ?? [])].map(fold);
    if (names[0] === q) return 0;
    if (names[0].startsWith(q)) return 1;
    if (names.some((n) => n.startsWith(q))) return 2;
    if (names.some((n) => n.split(" ").some((w) => w.startsWith(q)))) return 3;
    return names.some((n) => n.includes(q)) ? 4 : -1;
  };
  return regions
    .map((r) => [r, score(r)] as const)
    .filter(([, s]) => s >= 0)
    .sort((a, b) => a[1] - b[1])
    .map(([r]) => r);
}
