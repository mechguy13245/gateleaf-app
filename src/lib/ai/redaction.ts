// Shared by the local note preview and the server. Only assist with specific
// identifiers. A financial record or passport scan must be removed wholesale.
export const sensitiveMessage =
  "Use a redacted travel document. Remove passport details, identity numbers, bank records and financial statements first.";

const record =
  /(?:^\s*(?:bank statement|statement of account|income tax return)\b(?!\s+(?:is\s+)?(?:required|requested|needed)\b)|\b(?:closing balance|opening balance|taxable income)\s*[:₹$£\d]|\bP<[A-Z]{3}[A-Z<]{20,})/im;
const identifier =
  /\b(?:passport|visa|aadhaar|aadhar|account|card)\s*(?:(?:no\.?|number|#|:)\s*[:#-]?\s*)?[A-Z]{0,3}(?:[ -]?\d){6,}|\b[A-Z]{5}\d{4}[A-Z]\b|\b[A-Z]\d{7}\b|\b(?:\d[ -]?){14,18}\d\b/gi;
const reference =
  /\b(?:pnr|(?:booking|reservation|confirmation|ticket)\s*(?:id|code|ref(?:erence)?\.?|number|no\.?|#))\s*[:#-]?\s*[A-Z0-9][A-Z0-9-]{4,}\b/gi;
// Avoid matching hotel and agency contacts, which are useful travel evidence.
const personal =
  /\b(?:(?:passenger|travell?er|guest|applicant)(?:[ \t]+(?:name|email|phone))?|date of birth|dob)[ \t]*:[ \t]*(?!\[hidden\])[^|;\r\n]+/gi;

export function checkPrivacy(text: string) {
  if (record.test(text)) return { removeRecord: true, count: 0, masked: text };
  let count = 0;
  const hide = () => {
    count++;
    return "[hidden]";
  };
  const masked = text
    .replace(identifier, hide)
    .replace(reference, hide)
    .replace(personal, hide);
  return { removeRecord: false, count, masked };
}
