// A closed event vocabulary. No dimensions, free text, IDs or individual timings.
export const events = [
  "opened",
  "returning",
  "first_under_60s",
  "first_later",
  "schedule",
  "review_under_5m",
  "review_later",
  "reviewed_pdf",
  "checklist",
  "filing",
  "saved",
  "draft_error",
  "guided_fix",
] as const;
export type Metric = (typeof events)[number];
