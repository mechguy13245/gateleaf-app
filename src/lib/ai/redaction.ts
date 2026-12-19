// Shared by the local note preview and the server. Only assist with specific
// identifiers. A financial record or passport scan must be removed wholesale.
export const sensitiveMessage =
  "Use a redacted travel document. Remove passport details, identity numbers, bank records and financial statements first.";

const record =
  /(?:^\s*(?:bank statement|statement of account|income tax return)\b(?!\s+(?:is\s+)?(?:required|requested|needed)\b)|\b(?:closing balance|opening balance|taxable income)\s*[:₹$£\d]|\bP<[A-Z]{3}[A-Z<]{20,})/im;
const identifier =
  /\b(?:passport|visa|aadhaar|aadhar|account|card)\s*(?:(?:no\.?|number|#|:)\s*[:#-]?\s*)?[A-Z]{0,3}(?:[ -]?\d){6,}|\b[A-Z]{5}\d{4}[A-Z]\b|\b[A-Z]\d{7}\b|\b(?:\d[ -]?){14,18}\d\b/gi;
const reference =
  /\b(?:pnr(?:[ \t]+(?:number|no\.?|code|ref(?:erence)?))?|(?:booking|reservation|confirmation|ticket)[ \t]*(?:id|code|ref(?:erence)?(?:[ \t]+(?:no\.?|number))?\.?|number|no\.?|#))(?=[ \t:#-])(?:[ \t]*[:#-][ \t]*|[ \t]+(?!and\b|from\b|before\b|with\b|must\b|will\b|number\b|code\b|only\b|should\b|required\b))[A-Z0-9][A-Z0-9/_-]{3,}\b/gi;
// Avoid matching hotel and agency contacts, which are useful travel evidence.
const personal =
  /\b(?:(?:passengers?|travell?ers?|guests?|applicants?)(?:[ \t]+(?:names?|email|(?:contact|phone)(?:[ \t]+(?:number|no\.?))?))?|date of birth|dob)[ \t]*:[ \t]*(?!\[hidden\])[^|;\r\n]+/gi;

// Occupancy is a common voucher field. Exempt only an entire count-only
// value, so a name or phone after a number still requires masking.
const occupancy =
  /^(?:guests?|passengers?|travell?ers?|applicants?)\s*:\s*\d{1,2}(?:\s+(?:adults?|guests?|people|persons?|pax)(?:\s*(?:,|\+|and)\s*\d{1,2}\s+(?:child(?:ren)?|infants?))?)?\s*$/i;

export function checkPrivacy(text: string) {
  if (record.test(text)) return { removeRecord: true, count: 0, masked: text };
  let count = 0;
  const hide = () => {
    count++;
    return "[hidden]";
  };
  const masked = text
    .replace(reference, hide)
    .replace(identifier, hide)
    .replace(personal, (value) => (occupancy.test(value) ? value : hide()));
  return { removeRecord: false, count, masked };
}
