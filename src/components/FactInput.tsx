import type { FieldKey } from "@/lib/types";
import { labels, isDate } from "@/lib/trip";

export const groups: [string, FieldKey[]][] = [
  ["Journey", ["departure", "arrival", "returnDate"]],
  ["Stay", ["checkIn", "checkOut", "hotel", "contact"]],
  [
    "Existing schedule (optional)",
    ["draftArrival", "draftReturn", "draftHotel"],
  ],
  ["Optional policy dates", ["policyStart", "policyEnd"]],
  ["Document request (optional)", ["deadline", "request"]],
];
export function FactInput({
  id,
  field,
  value,
  change,
}: {
  id?: string;
  field: FieldKey;
  value: string;
  change: (s: string) => void;
}) {
  const props = {
    id,
    "aria-label": labels[field],
    value,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      change(e.target.value),
  };
  return field === "request" ? (
    <textarea {...props} rows={4} maxLength={2000} />
  ) : (
    <input {...props} type={isDate(field) ? "date" : "text"} maxLength={500} />
  );
}
